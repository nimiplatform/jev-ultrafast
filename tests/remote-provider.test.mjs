import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RemoteBrowserProvider } from '../src-electron/remote-provider.ts';

// Isolated provider protocol checks; no real browser, Runtime admission or AI.
function harness(command) {
  const queue = [],
    waiting = new Map();
  let wake,
    sequence = 0;
  const services = {
    integration: {
      registerProvider: async () => {},
      pollProvider: async () => {
        if (!queue.length)
          await new Promise((resolve) => {
            wake = resolve;
          });
        return { calls: queue.splice(0) };
      },
      completeProvider: async (result) => {
        waiting.get(result.callId)(JSON.parse(result.resultJson));
        waiting.delete(result.callId);
      },
    },
  };
  const provider = new RemoteBrowserProvider(services, { command });
  return {
    call(operation, input = {}, consumerRef = 'client-a') {
      const callId = String(++sequence);
      const response = new Promise((resolve) => waiting.set(callId, resolve));
      queue.push({ operation, inputJson: JSON.stringify(input), consumerRef, callId });
      wake?.();
      return response;
    },
    close() {
      provider.close();
      wake?.();
    },
  };
}
test('long browser work returns an acknowledgment and still accepts stop; no mutation is replayed', async () => {
  let finish;
  const calls = [];
  const h = harness(async (payload) => {
    calls.push(payload.name);
    if (payload.name === 'auto')
      return new Promise((resolve) => {
        finish = resolve;
      });
    if (payload.name === 'stop') {
      finish({ ok: false, error: { code: 'stopped', message: 'Stopped' } });
      return { ok: true, state: { status: 'stopped' } };
    }
    return { ok: true, state: { status: 'ready' } };
  });
  try {
    assert.deepEqual((await h.call('auto', { requestId: 'run-a', body: {} })).value, {
      requestId: 'run-a',
    });
    assert.deepEqual((await h.call('command.read', { requestId: 'run-a' })).value, {
      phase: 'running',
    });
    assert.deepEqual((await h.call('command.read', { requestId: 'run-a' }, 'client-b')).value, {
      phase: 'unknown',
    });
    await h.call('stop');
    const result = (await h.call('command.read', { requestId: 'run-a' })).value;
    assert.equal(result.phase, 'completed');
    assert.equal(result.reply.error.code, 'stopped');
    assert.equal((await h.call('auto', { requestId: 'run-a', body: {} })).ok, false);
    assert.deepEqual(calls, ['auto', 'stop']);
  } finally {
    h.close();
  }
});
test('large original snapshots are chunked and isolated from another consumer', async () => {
  const state = { status: 'ready', page: { screenshot: 'a'.repeat(180000) } };
  const h = harness(async () => ({ ok: true, state }));
  try {
    const result = await h.call('state');
    assert.ok(result.transfer);
    assert.equal(
      (await h.call('response.read', { id: result.transfer.id, offset: 0 }, 'client-b')).ok,
      false,
    );
    const chunks = [];
    let offset = 0;
    while (offset < result.transfer.size) {
      const part = (await h.call('response.read', { id: result.transfer.id, offset })).value;
      chunks.push(Buffer.from(part.data, 'base64'));
      offset = part.nextOffset;
    }
    assert.deepEqual(JSON.parse(Buffer.concat(chunks).toString('utf8')), { ok: true, state });
    assert.equal((await h.call('response.read', { id: result.transfer.id, offset: 0 })).ok, false);
  } finally {
    h.close();
  }
});

test('completed snapshot retention is bounded; expired results remain unknown without replay', async () => {
  let invocations = 0;
  const state = { status: 'ready', page: { screenshot: 'b'.repeat(4 * 1024 * 1024 - 1000) } };
  const h = harness(async () => {
    invocations++;
    return { ok: true, state };
  });
  try {
    for (let i = 0; i < 17; i++) await h.call('predict', { requestId: `bounded-${i}`, body: {} });
    assert.deepEqual((await h.call('command.read', { requestId: 'bounded-0' })).value, {
      phase: 'unknown',
    });
    assert.ok((await h.call('command.read', { requestId: 'bounded-16' })).transfer);
    assert.equal(invocations, 17);
  } finally {
    h.close();
  }
});
