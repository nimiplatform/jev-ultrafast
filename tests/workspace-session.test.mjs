import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WorkspaceSession, assertWorkspaceRequest } from '../src-electron/workspace-session.ts';
import { workspaceFailure } from '../src-electron/workspace-errors.mjs';

test('fixed readiness commands accept Kit empty payloads and reject business or SDK inputs', () => {
  assert.doesNotThrow(() => assertWorkspaceRequest({}));
  assert.doesNotThrow(() => assertWorkspaceRequest(undefined));
  for (const payload of [{ command: 'start' }, { method: 'ai.text.generate' }, [], 'status'])
    assert.throws(() => assertWorkspaceRequest(payload), /no fields/);
});

test('a failed session is visible and explicit preparation recovers without a worker command', async () => {
  let attempts = 0, providers = 0, session;
  const logs = [];
  session = new WorkspaceSession({
    prepareSession: async () => {
      if (++attempts === 1) throw { reasonCode: 'RUNTIME_SERVICE_UNAVAILABLE', retryable: true, message: 'must not enter static log' };
      session.sessionReady({});
    },
    createProvider: (_, changed) => {
      providers++;
      const ready = Promise.resolve().then(() => changed({ phase: 'ready' }));
      return { ready, close() {} };
    },
    changed() {}, diagnose: (stage, failure) => logs.push({ stage, failure }),
  });
  const failed = await session.prepare();
  assert.equal(failed.session, 'unavailable');
  assert.equal(failed.lastFailure.reasonCode, 'RUNTIME_SERVICE_UNAVAILABLE');
  assert.equal(providers, 0);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(attempts, 1, 'there is no automatic retry');
  const recovered = await session.prepare();
  assert.equal(recovered.session, 'ready');
  assert.equal(recovered.provider, 'ready');
  assert.equal(recovered.lastFailure.reasonCode, 'RUNTIME_SERVICE_UNAVAILABLE');
  assert.equal(providers, 1);
  assert.equal(JSON.stringify(logs).includes('must not enter'), false);
  session.close();
});

test('provider failure needs an explicit retry and old provider completion cannot revive a retired session', async () => {
  let session, attempts = 0, created = 0;
  const callbacks = [], closed = [];
  session = new WorkspaceSession({
    prepareSession: async () => { if (++attempts === 1) session.sessionReady({}); },
    createProvider: (_, changed) => {
      const id = ++created;
      callbacks.push(changed);
      const ready = Promise.resolve().then(() => {
        if (id === 1) {
          const error = { reasonCode: 'INTEGRATION_PROVIDER_UNAVAILABLE' };
          changed({ phase: 'unavailable', failure: workspaceFailure('provider-register', error) });
          throw error;
        }
        changed({ phase: 'ready' });
      });
      ready.catch(() => {});
      return { ready, close() { closed.push(id); } };
    },
    changed() {}, diagnose() {},
  });
  assert.equal((await session.prepare()).provider, 'unavailable');
  assert.equal(created, 1);
  assert.equal((await session.prepare()).provider, 'ready');
  assert.equal(created, 2);
  assert.deepEqual(closed, [1]);
  session.invalidated();
  callbacks[1]({ phase: 'ready' });
  assert.equal(session.snapshot().session, 'unavailable');
  assert.equal(session.snapshot().provider, 'unavailable');
  session.close();
});

test('simultaneous explicit preparation shares one pending connection, never duplicate registration', async () => {
  let release, calls = 0, session;
  session = new WorkspaceSession({
    prepareSession: async () => { calls++; await new Promise(resolve => { release = resolve; }); session.sessionReady({}); },
    createProvider: (_, changed) => ({ ready: Promise.resolve().then(() => changed({ phase: 'ready' })), close() {} }),
    changed() {}, diagnose() {},
  });
  const first = session.prepare(), second = session.prepare();
  assert.equal(first, second);
  assert.equal(calls, 1);
  release();
  await first;
  assert.equal(session.snapshot().provider, 'ready');
  session.close();
});
