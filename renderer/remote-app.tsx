import { type RefObject, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { waitForNimiShell, type NimiAppScope, type NimiShellElement } from '@nimiplatform/app-shell';
import { createRemoteTransport } from './remote-transport.js';
import { mountInspector } from '../jev_ultrafast/static/app.js';
import inspectorHtml from 'virtual:jev-inspector';
import './web.css';

const iconUrl = new URL('../assets/app-icon.png', import.meta.url).href;
const inspectorMarkup = { __html: inspectorHtml };
type SaveTrace = (text: string) => Promise<void>;
type Draft = { scenario: string; goal: string; url: string };

function Workspace({
  scope,
  shellRef,
  saveTrace,
  draft,
}: {
  scope: NimiAppScope | null;
  shellRef: RefObject<NimiShellElement | null>;
  saveTrace?: SaveTrace;
  draft: RefObject<Draft | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [issue, setIssue] = useState('');
  const [attempt, setAttempt] = useState(0);

  function rememberDraft() {
    const root = host.current!;
    draft.current = {
      scenario: root.querySelector<HTMLSelectElement>('#scenario')!.value,
      goal: root.querySelector<HTMLTextAreaElement>('#goal')!.value,
      url: root.querySelector<HTMLInputElement>('#start-url')!.value,
    };
  }

  useEffect(() => {
    const root = host.current!;
    let current = true;
    let dispose: (() => void) | undefined;
    const disableActions = () => {
      for (const id of ['start', 'choose', 'execute', 'auto', 'stop']) {
        root.querySelector<HTMLButtonElement>('#' + id)!.disabled = true;
      }
    };
    setIssue('');
    setReady(false);
    disableActions();
    if (!scope) return;
    function unavailable(message: string) {
      if (!current) return;
      dispose?.();
      disableActions();
      setReady(false);
      setIssue(message);
    }
    void createRemoteTransport(scope, unavailable)
      .then((transport) => {
        if (!current) return;
        dispose = mountInspector(root, transport, {
          saveTrace,
          readDraft: () => draft.current,
          onModelConfig: () => shellRef.current?.openModelDrawer('decide'),
        });
        setReady(true);
      })
      .catch((error) => unavailable(error instanceof Error ? error.message : String(error)));
    return () => {
      current = false;
      dispose?.();
      disableActions();
    };
  }, [scope, attempt, saveTrace, draft, shellRef]);

  return (
    <>
      <header className="jev-account">
        <img src={iconUrl} alt="" width="32" height="32" />
        <strong>Jev Ultrafast</strong>
        <div className="jev-account-controls">
          <nimi-model-pill slot-id="decide" />
          <nimi-model-pill slot-id="main" />
          <nimi-status-pill variant="pill" align="end" />
        </div>
      </header>
      {!scope && (
        <p className="jev-notice" role="status">
          PC connection paused. Your goal stays here while Jev reconnects.
        </p>
      )}
      <section>
        {!ready && scope && (
          <div className="jev-connection" role="status">
            <strong>{issue ? 'PC workspace unavailable' : 'Connecting to your PC workspace…'}</strong>
            {issue && (
              <>
                <p>{issue}</p>
                <button onClick={() => setAttempt((value) => value + 1)}>Check PC workspace</button>
              </>
            )}
          </div>
        )}
        <div
          ref={host}
          className="jev-inspector"
          onChange={rememberDraft}
          onInput={rememberDraft}
          onSubmitCapture={(event) => {
            if (!ready || !scope) event.preventDefault();
          }}
          dangerouslySetInnerHTML={inspectorMarkup}
        />
      </section>
    </>
  );
}

const REVOCATION_REASON_CODES = new Set([
  'RUNTIME_CLIENT_SOURCE_PAUSED',
  'RUNTIME_CLIENT_NOT_ADMITTED',
  'SOURCE_NOT_ALLOWED',
  'RUNTIME_CLIENT_CONTEXT_INVALID',
  'PRIMARY_RUNTIME_BINDING_CHANGED',
  'RUNTIME_CLIENT_SOURCE_CHANGED',
]);

function RemoteJevShell({ saveTrace }: { saveTrace?: SaveTrace }) {
  const draft = useRef<Draft | null>(null);
  const shellRef = useRef<NimiShellElement | null>(null);
  const [scope, setScope] = useState<NimiAppScope | null>(null);
  const [viewKey, setViewKey] = useState('signed-out-0');

  useEffect(() => {
    const controller = new AbortController();
    let cleanup: (() => void) | undefined;
    let resetSeq = 0;
    let activeViewKey: string | null = null;

    void waitForNimiShell({ signal: controller.signal })
      .then((shell) => {
        if (controller.signal.aborted) return;
        shellRef.current = shell;
        const resetView = () => {
          activeViewKey = null;
          draft.current = null;
          setScope(null);
          setViewKey((prev) => (prev.startsWith('signed-out-') ? prev : `signed-out-${++resetSeq}`));
        };
        const sync = () => {
          const snap = shell.snapshot;
          const isMobile = shell.bootstrap?.carrier === 'mobile';
          const revoked = Boolean(snap?.pendingRevocation)
            || REVOCATION_REASON_CODES.has(snap?.issue?.reasonCode ?? '')
            || snap?.identity?.status !== 'signed-in'
            || (isMobile && snap?.runtime?.status === 'unavailable');

          if (revoked) {
            resetView();
            return;
          }

          const nextViewKey = isMobile
            ? snap.identity.viewKey
            : (snap.webView?.viewKey ?? null);

          if (!nextViewKey) {
            resetView();
            return;
          }

          if (activeViewKey && activeViewKey !== nextViewKey) {
            draft.current = null;
          }
          activeViewKey = nextViewKey;

          const nextScope = snap.runtime.status === 'connected'
            ? (shell.scope ?? snap.runtime.scope)
            : (snap.webView?.scope ?? null);
          setScope(nextScope);
          setViewKey(nextViewKey);
        };
        sync();
        shell.addEventListener('nimi:ready', sync);
        shell.addEventListener('nimi:scope-change', sync);
        shell.addEventListener('nimi:state-change', sync);
        shell.addEventListener('nimi:revoked', resetView);
        cleanup = () => {
          shell.removeEventListener('nimi:ready', sync);
          shell.removeEventListener('nimi:scope-change', sync);
          shell.removeEventListener('nimi:state-change', sync);
          shell.removeEventListener('nimi:revoked', resetView);
        };
      })
      .catch(() => undefined);

    return () => {
      controller.abort();
      cleanup?.();
    };
  }, []);

  return <Workspace key={viewKey} draft={draft} scope={scope} shellRef={shellRef} saveTrace={saveTrace} />;
}

export function mountRemoteJev(saveTrace?: SaveTrace) {
  const root = createRoot(document.getElementById('web-root')!);
  root.render(<RemoteJevShell saveTrace={saveTrace} />);
  return () => {
    root.unmount();
  };
}
