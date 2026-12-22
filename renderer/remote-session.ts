import type {
  NimiAppScope,
  NimiAppSessionSnapshot,
  NimiScopeChangeReason,
  NimiShellCarrier,
} from '@nimiplatform/app-shell';

export type RemoteDraft = {
  scenario: string;
  goal: string;
  url: string;
};

export type RemoteScopeChangeDetail = {
  readonly scope: NimiAppScope | null;
  readonly viewKey: string | null;
  readonly retained: boolean;
  readonly reason: NimiScopeChangeReason;
};

export type RemoteViewState = {
  readonly scope: NimiAppScope | null;
  readonly viewKey: string;
  readonly retained: boolean;
  readonly revoked: boolean;
};

export const REVOCATION_REASON_CODES = new Set([
  'RUNTIME_CLIENT_SOURCE_PAUSED',
  'RUNTIME_CLIENT_NOT_ADMITTED',
  'SOURCE_NOT_ALLOWED',
  'RUNTIME_CLIENT_CONTEXT_INVALID',
  'PRIMARY_RUNTIME_BINDING_CHANGED',
  'RUNTIME_CLIENT_SOURCE_CHANGED',
]);

function isSnapshotRevoked(snapshot: NimiAppSessionSnapshot | null | undefined): boolean {
  return Boolean(snapshot?.pendingRevocation)
    || REVOCATION_REASON_CODES.has(snapshot?.issue?.reasonCode ?? '');
}

function isExplicitSignedOut(snapshot: NimiAppSessionSnapshot | null | undefined): boolean {
  return snapshot?.identity?.status === 'signed-out'
    && snapshot?.runtime?.status === 'disconnected'
    && snapshot?.runtime?.reason === 'signed-out'
    && !snapshot.pendingRevocation;
}

function snapshotAccountId(snapshot: NimiAppSessionSnapshot | null | undefined): string | null {
  return snapshot?.identity?.status === 'signed-in'
    ? (snapshot.identity.user?.accountId ?? null)
    : null;
}

export function createRemoteSessionController() {
  let resetSeq = 0;
  let activeViewKey: string | null = null;
  let admittedAccountId: string | null = null;
  let draft: RemoteDraft | null = null;
  let state: RemoteViewState = {
    scope: null,
    viewKey: 'signed-out-0',
    retained: false,
    revoked: false,
  };

  function resetView(nextRevoked: boolean): RemoteViewState {
    const shouldAdvanceKey = activeViewKey !== null
      || draft !== null
      || !state.viewKey.startsWith('signed-out-');
    activeViewKey = null;
    draft = null;
    const nextViewKey = shouldAdvanceKey ? `signed-out-${++resetSeq}` : state.viewKey;
    state = {
      scope: null,
      viewKey: nextViewKey,
      retained: false,
      revoked: nextRevoked,
    };
    return state;
  }

  function applyAdmittedView(
    nextViewKey: string,
    nextScope: NimiAppScope | null,
    nextRetained: boolean,
    accountId: string | null,
  ): RemoteViewState {
    const accountSwitched = Boolean(admittedAccountId && accountId && admittedAccountId !== accountId);
    const viewSwitched = Boolean(activeViewKey && activeViewKey !== nextViewKey);
    if (accountSwitched || viewSwitched) {
      draft = null;
    }
    if (accountId) {
      admittedAccountId = accountId;
    }
    const resolvedViewKey = accountSwitched && activeViewKey === nextViewKey
      ? `${nextViewKey}-acct-${++resetSeq}`
      : nextViewKey;
    activeViewKey = resolvedViewKey;
    state = {
      scope: nextScope,
      viewKey: resolvedViewKey,
      retained: nextRetained,
      revoked: false,
    };
    return state;
  }

  function onRevoked(): RemoteViewState {
    return resetView(true);
  }

  function onScopeChange(
    detail: RemoteScopeChangeDetail,
    snapshot: NimiAppSessionSnapshot | null | undefined,
    carrier?: NimiShellCarrier,
  ): RemoteViewState {
    const accountId = snapshotAccountId(snapshot);

    if (detail.reason === 'signed-out') {
      // Explicit sign-out clears revocation lock (unless server revocation is still pending)
      // and discards all private working drafts.
      return resetView(Boolean(snapshot?.pendingRevocation));
    }

    if (detail.reason === 'revoked') {
      return resetView(true);
    }

    if (detail.reason === 'manual-disconnect') {
      return resetView(false);
    }

    if (detail.reason === 'transient-disconnect') {
      if (state.revoked || isSnapshotRevoked(snapshot)) {
        return resetView(true);
      }
      if (!detail.retained || !detail.viewKey) {
        return resetView(false);
      }
      if (admittedAccountId && accountId && admittedAccountId !== accountId) {
        return resetView(false);
      }
      return applyAdmittedView(detail.viewKey, null, true, accountId);
    }

    if (detail.reason === 'session-changed') {
      if (state.revoked || isSnapshotRevoked(snapshot)) {
        return resetView(true);
      }
      if (detail.retained && detail.viewKey) {
        if (admittedAccountId && accountId && admittedAccountId !== accountId) {
          return resetView(false);
        }
        return applyAdmittedView(detail.viewKey, null, true, accountId);
      }
      if (
        carrier === 'mobile'
        && snapshot?.identity.status === 'signed-in'
        && snapshot.runtime.status === 'disconnected'
        && !snapshot.runtime.reason
        && activeViewKey === snapshot.identity.viewKey
      ) {
        return applyAdmittedView(snapshot.identity.viewKey, null, true, accountId);
      }
      return resetView(false);
    }

    // detail.reason === 'connected'
    if (isSnapshotRevoked(snapshot)) {
      return resetView(true);
    }
    const liveScope = detail.scope && !detail.scope.signal.aborted ? detail.scope : null;
    if (!liveScope) {
      return resetView(false);
    }
    const nextViewKey = carrier === 'mobile' && snapshot?.identity.status === 'signed-in'
      ? snapshot.identity.viewKey
      : (detail.viewKey ?? snapshot?.webView?.viewKey ?? liveScope.viewKey);
    return applyAdmittedView(nextViewKey, liveScope, false, accountId);
  }

  function syncSnapshot(
    snapshot: NimiAppSessionSnapshot | null | undefined,
    shellScope: NimiAppScope | null | undefined,
    carrier?: NimiShellCarrier,
  ): RemoteViewState {
    if (isExplicitSignedOut(snapshot)) {
      return resetView(false);
    }

    if (isSnapshotRevoked(snapshot)) {
      return resetView(true);
    }

    if (!snapshot || snapshot.identity.status !== 'signed-in') {
      return resetView(state.revoked);
    }

    if (snapshot.runtime.status === 'disconnected' && snapshot.runtime.reason === 'manual-disconnect') {
      return resetView(false);
    }

    const isMobile = carrier === 'mobile';
    if (isMobile && snapshot.runtime.status === 'unavailable') {
      return resetView(false);
    }

    const rawScope = snapshot.runtime.status === 'connected'
      ? (shellScope ?? snapshot.runtime.scope)
      : (snapshot.webView?.scope ?? null);
    const liveScope = rawScope && !rawScope.signal.aborted ? rawScope : null;

    if (state.revoked && !liveScope) {
      return resetView(true);
    }

    let nextViewKey: string | null;
    if (isMobile) {
      if (liveScope) {
        nextViewKey = snapshot.identity.viewKey;
      } else if (
        activeViewKey === snapshot.identity.viewKey
        && (
          (snapshot.runtime.status === 'disconnected' && !snapshot.runtime.reason)
          || snapshot.runtime.status === 'connecting'
          || snapshot.runtime.status === 'recovering'
        )
      ) {
        nextViewKey = snapshot.identity.viewKey;
      } else {
        nextViewKey = null;
      }
    } else {
      nextViewKey = snapshot.webView?.viewKey ?? (liveScope ? liveScope.viewKey : null);
    }

    if (!nextViewKey) {
      return resetView(false);
    }

    const accountId = snapshotAccountId(snapshot);
    const nextRetained = liveScope === null;
    if (nextRetained && admittedAccountId && accountId && admittedAccountId !== accountId) {
      return resetView(false);
    }

    return applyAdmittedView(nextViewKey, liveScope, nextRetained, accountId);
  }

  return {
    getState: (): RemoteViewState => state,
    readDraft: (): RemoteDraft | null => draft,
    saveDraft(next: RemoteDraft): void {
      if (!state.scope && !state.retained) return;
      draft = { ...next };
    },
    onRevoked,
    onScopeChange,
    syncSnapshot,
  };
}
