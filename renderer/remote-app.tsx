import { type RefObject, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  waitForNimiShell,
  type NimiAppScope,
  type NimiShellElement,
  type NimiShellEvents,
} from '@nimiplatform/app-shell';
import { createRemoteTransport } from './remote-transport.js';
import {
  createRemoteSessionController,
  type RemoteDraft,
  type RemoteViewState,
} from './remote-session.js';
import { mountInspector } from '../jev_ultrafast/static/app.js';
import inspectorHtml from 'virtual:jev-inspector';
import './web.css';

const iconUrl = new URL('../assets/app-icon.png', import.meta.url).href;
const inspectorMarkup = { __html: inspectorHtml };
type SaveTrace = (text: string) => Promise<void>;

function Workspace({
  scope,
  retained,
  shellRef,
  saveTrace,
  readDraft,
  saveDraft,
}: {
  scope: NimiAppScope | null;
  retained: boolean;
  shellRef: RefObject<NimiShellElement | null>;
  saveTrace?: SaveTrace;
  readDraft: () => RemoteDraft | null;
  saveDraft: (draft: RemoteDraft) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [issue, setIssue] = useState('');
  const [attempt, setAttempt] = useState(0);

  function rememberDraft() {
    if (!scope && !retained) return;
    const root = host.current!;
    saveDraft({
      scenario: root.querySelector<HTMLSelectElement>('#scenario')!.value,
      goal: root.querySelector<HTMLTextAreaElement>('#goal')!.value,
      url: root.querySelector<HTMLInputElement>('#start-url')!.value,
    });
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
          readDraft,
          shell: shellRef.current,
        });
        setReady(true);
      })
      .catch((error) => unavailable(error instanceof Error ? error.message : String(error)));
    return () => {
      current = false;
      dispose?.();
      disableActions();
    };
  }, [scope, attempt, saveTrace, readDraft, shellRef]);

  return (
    <>
      <header className="jev-account">
        <img src={iconUrl} alt="" width="32" height="32" />
        <strong>Jev Ultrafast</strong>
      </header>
      {retained && !scope && (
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

function RemoteJevShell({ saveTrace }: { saveTrace?: SaveTrace }) {
  const controllerRef = useRef<ReturnType<typeof createRemoteSessionController> | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createRemoteSessionController();
  }
  const sessionController = controllerRef.current;
  const shellRef = useRef<NimiShellElement | null>(null);
  const [view, setView] = useState<RemoteViewState>(() => sessionController.getState());

  useEffect(() => {
    const controller = new AbortController();
    let cleanup: (() => void) | undefined;

    void waitForNimiShell({ signal: controller.signal })
      .then((shell) => {
        if (controller.signal.aborted) return;
        shellRef.current = shell;
        const apply = (next: RemoteViewState) => {
          setView((prev) =>
            prev.scope === next.scope
            && prev.viewKey === next.viewKey
            && prev.retained === next.retained
            && prev.revoked === next.revoked
              ? prev
              : next,
          );
        };
        const sync = () => {
          apply(sessionController.syncSnapshot(shell.snapshot, shell.scope, shell.bootstrap?.carrier));
        };
        const onScopeChange = (event: NimiShellEvents['nimi:scope-change']) => {
          apply(sessionController.onScopeChange(event.detail, shell.snapshot, shell.bootstrap?.carrier));
        };
        const onRevoked = () => {
          apply(sessionController.onRevoked());
        };
        sync();
        shell.addEventListener('nimi:ready', sync);
        shell.addEventListener('nimi:scope-change', onScopeChange);
        shell.addEventListener('nimi:state-change', sync);
        shell.addEventListener('nimi:revoked', onRevoked);
        cleanup = () => {
          shell.removeEventListener('nimi:ready', sync);
          shell.removeEventListener('nimi:scope-change', onScopeChange);
          shell.removeEventListener('nimi:state-change', sync);
          shell.removeEventListener('nimi:revoked', onRevoked);
        };
      })
      .catch(() => undefined);

    return () => {
      controller.abort();
      cleanup?.();
    };
  }, [sessionController]);

  return (
    <Workspace
      key={view.viewKey}
      scope={view.scope}
      retained={view.retained}
      shellRef={shellRef}
      saveTrace={saveTrace}
      readDraft={sessionController.readDraft}
      saveDraft={sessionController.saveDraft}
    />
  );
}

export function mountRemoteJev(saveTrace?: SaveTrace) {
  const root = createRoot(document.getElementById('web-root')!);
  root.render(<RemoteJevShell saveTrace={saveTrace} />);
  return () => {
    root.unmount();
  };
}
