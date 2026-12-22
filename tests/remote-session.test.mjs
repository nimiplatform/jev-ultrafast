import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRemoteSessionController } from '../renderer/remote-session.ts';

function fakeScope(viewKey = 'conn-1') {
  const controller = new AbortController();
  return {
    controller,
    scope: {
      client: {},
      features: {},
      signal: controller.signal,
      viewKey,
    },
  };
}

function signedInSnapshot({
  accountId = 'acct-a',
  identityViewKey = 'identity-1',
  runtime = { status: 'disconnected' },
  webView = null,
  pendingRevocation = false,
  issue = null,
} = {}) {
  return {
    identity: {
      status: 'signed-in',
      user: { displayName: accountId, accountId },
      viewKey: identityViewKey,
      signal: new AbortController().signal,
    },
    runtime,
    busy: 'none',
    issue,
    pendingRevocation,
    webView,
  };
}

function signedOutSnapshot({ reason, pendingRevocation = false, issue = null } = {}) {
  return {
    identity: { status: 'signed-out' },
    runtime: { status: 'disconnected', ...(reason ? { reason } : {}) },
    busy: 'none',
    issue,
    pendingRevocation,
    webView: null,
  };
}

test('transient disconnect retains viewKey and draft; reconnect keeps them intact', () => {
  const session = createRemoteSessionController();
  const { scope: scope1 } = fakeScope('conn-1');
  const { scope: scope2 } = fakeScope('conn-2');

  // Signed-out guest cannot store a draft or acquire scope.
  session.saveDraft({ scenario: 'custom', goal: 'guest edit', url: 'https://example.com/' });
  assert.equal(session.readDraft(), null);
  assert.equal(session.getState().scope, null);
  assert.equal(session.getState().retained, false);

  const connectedSnap = signedInSnapshot({
    runtime: { status: 'connected', scope: scope1 },
    webView: { viewKey: 'web-1-1', scope: scope1 },
  });
  let view = session.onScopeChange(
    { scope: scope1, viewKey: 'web-1-1', retained: false, reason: 'connected' },
    connectedSnap,
    'hosted-web',
  );
  assert.equal(view.scope, scope1);
  assert.equal(view.viewKey, 'web-1-1');
  assert.equal(view.retained, false);

  session.saveDraft({ scenario: 'research', goal: 'Inspect the local reading room', url: '' });

  // Transient disconnect retains viewKey and unsubmitted draft.
  const recoveringSnap = signedInSnapshot({
    runtime: { status: 'recovering' },
    webView: { viewKey: 'web-1-1', scope: null },
  });
  view = session.onScopeChange(
    { scope: null, viewKey: 'web-1-1', retained: true, reason: 'transient-disconnect' },
    recoveringSnap,
    'hosted-web',
  );
  assert.equal(view.scope, null);
  assert.equal(view.viewKey, 'web-1-1');
  assert.equal(view.retained, true);
  assert.deepEqual(session.readDraft(), { scenario: 'research', goal: 'Inspect the local reading room', url: '' });

  // Subsequent state-change during recovery preserves retained state and draft.
  view = session.syncSnapshot(recoveringSnap, null, 'hosted-web');
  assert.equal(view.retained, true);
  assert.equal(view.viewKey, 'web-1-1');

  // Reconnect on the same viewKey restores live scope and preserves draft.
  const reconnectedSnap = signedInSnapshot({
    runtime: { status: 'connected', scope: scope2 },
    webView: { viewKey: 'web-1-1', scope: scope2 },
  });
  view = session.onScopeChange(
    { scope: scope2, viewKey: 'web-1-1', retained: true, reason: 'connected' },
    reconnectedSnap,
    'hosted-web',
  );
  assert.equal(view.scope, scope2);
  assert.equal(view.viewKey, 'web-1-1');
  assert.equal(view.retained, false);
  assert.deepEqual(session.readDraft(), { scenario: 'research', goal: 'Inspect the local reading room', url: '' });
});

test('explicit signed-out clears revocation lock and discards private drafts', () => {
  const session = createRemoteSessionController();
  const { scope: scope1 } = fakeScope('conn-1');
  const connectedSnap = signedInSnapshot({
    runtime: { status: 'connected', scope: scope1 },
    webView: { viewKey: 'web-1-1', scope: scope1 },
  });
  session.onScopeChange(
    { scope: scope1, viewKey: 'web-1-1', retained: false, reason: 'connected' },
    connectedSnap,
    'hosted-web',
  );
  session.saveDraft({ scenario: 'custom', goal: 'private task', url: 'https://example.com/' });

  // Revocation clears draft, resets viewKey, and sets revoked lock.
  let view = session.onRevoked();
  assert.equal(view.scope, null);
  assert.equal(view.retained, false);
  assert.equal(view.revoked, true);
  assert.match(view.viewKey, /^signed-out-/);
  assert.equal(session.readDraft(), null);

  // Stale disconnected signed-in snapshot cannot clear revocation lock.
  const staleSnap = signedInSnapshot({
    runtime: { status: 'recovering' },
    webView: { viewKey: 'web-1-1', scope: null },
  });
  view = session.syncSnapshot(staleSnap, null, 'hosted-web');
  assert.equal(view.revoked, true);
  assert.equal(view.scope, null);

  // Explicit sign-out with pendingRevocation still true keeps revocation locked.
  view = session.onScopeChange(
    { scope: null, viewKey: null, retained: false, reason: 'signed-out' },
    signedOutSnapshot({ reason: 'signed-out', pendingRevocation: true }),
    'hosted-web',
  );
  assert.equal(view.revoked, true);

  // Once server-confirmed explicit signed-out completes, revocation lock clears.
  view = session.syncSnapshot(
    signedOutSnapshot({ reason: 'signed-out', pendingRevocation: false }),
    null,
    'hosted-web',
  );
  assert.equal(view.revoked, false);
  assert.equal(view.scope, null);
  assert.equal(view.retained, false);
  assert.equal(session.readDraft(), null);
});

test('manual disconnect clears draft and resets view on both web and mobile', () => {
  for (const carrier of ['hosted-web', 'mobile']) {
    const session = createRemoteSessionController();
    const { scope } = fakeScope('conn-1');
    const snap = signedInSnapshot({
      runtime: { status: 'connected', scope },
      webView: carrier === 'hosted-web' ? { viewKey: 'web-1-1', scope } : null,
    });
    session.onScopeChange(
      { scope, viewKey: carrier === 'hosted-web' ? 'web-1-1' : 'conn-1', retained: false, reason: 'connected' },
      snap,
      carrier,
    );
    session.saveDraft({ scenario: 'travel', goal: 'Book nothing', url: '' });
    assert.ok(session.readDraft());

    const manualSnap = signedInSnapshot({
      runtime: { status: 'disconnected', reason: 'manual-disconnect' },
      webView: null,
    });
    let view = session.onScopeChange(
      { scope: null, viewKey: null, retained: false, reason: 'manual-disconnect' },
      manualSnap,
      carrier,
    );
    assert.equal(view.scope, null);
    assert.equal(view.retained, false);
    assert.match(view.viewKey, /^signed-out-/);
    assert.equal(session.readDraft(), null);

    // Follow-up state-change must not re-open the view on mobile either.
    view = session.syncSnapshot(manualSnap, null, carrier);
    assert.equal(view.scope, null);
    assert.equal(view.retained, false);
    assert.match(view.viewKey, /^signed-out-/);
  }
});

test('cross-account or new viewKey clears previous draft and remounts cleanly', () => {
  const session = createRemoteSessionController();
  const { scope: scopeA } = fakeScope('conn-a');
  const { scope: scopeB } = fakeScope('conn-b');

  session.onScopeChange(
    { scope: scopeA, viewKey: 'web-1-1', retained: false, reason: 'connected' },
    signedInSnapshot({
      accountId: 'acct-a',
      runtime: { status: 'connected', scope: scopeA },
      webView: { viewKey: 'web-1-1', scope: scopeA },
    }),
    'hosted-web',
  );
  session.saveDraft({ scenario: 'custom', goal: 'Account A secret goal', url: 'https://a.example/' });

  // Direct transition to Account B (or new admission viewKey) wipes Account A's draft.
  const viewB = session.onScopeChange(
    { scope: scopeB, viewKey: 'web-2-1', retained: false, reason: 'connected' },
    signedInSnapshot({
      accountId: 'acct-b',
      identityViewKey: 'identity-2',
      runtime: { status: 'connected', scope: scopeB },
      webView: { viewKey: 'web-2-1', scope: scopeB },
    }),
    'hosted-web',
  );
  assert.equal(viewB.scope, scopeB);
  assert.equal(viewB.viewKey, 'web-2-1');
  assert.equal(session.readDraft(), null);
});

test('mobile background suspend preserves draft while mobile unavailable resets view', () => {
  const session = createRemoteSessionController();
  const { scope } = fakeScope('conn-1');
  session.onScopeChange(
    { scope, viewKey: 'conn-1', retained: false, reason: 'connected' },
    signedInSnapshot({ runtime: { status: 'connected', scope } }),
    'mobile',
  );
  session.saveDraft({ scenario: 'research', goal: 'Continue reading', url: '' });

  const suspendedSnap = signedInSnapshot({ runtime: { status: 'disconnected' } });
  let view = session.onScopeChange(
    { scope: null, viewKey: null, retained: false, reason: 'session-changed' },
    suspendedSnap,
    'mobile',
  );
  assert.equal(view.scope, null);
  assert.equal(view.retained, true);
  assert.equal(view.viewKey, 'identity-1');
  assert.deepEqual(session.readDraft(), { scenario: 'research', goal: 'Continue reading', url: '' });

  const unavailableSnap = signedInSnapshot({ runtime: { status: 'unavailable' } });
  view = session.syncSnapshot(unavailableSnap, null, 'mobile');
  assert.equal(view.scope, null);
  assert.equal(view.retained, false);
  assert.match(view.viewKey, /^signed-out-/);
  assert.equal(session.readDraft(), null);
});
