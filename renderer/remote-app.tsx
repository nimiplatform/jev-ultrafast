import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { createWebNimiAppSession } from '@nimiplatform/kit/auth/app/web';
import {
  NimiAppSessionProvider,
  NimiAppAccessGate,
  NimiAccountControl,
  useNimiAppSession,
  type NimiAppScope,
} from '@nimiplatform/kit/auth/app';
import {
  NimiThemeProvider,
  TooltipProvider,
  Popover,
  PopoverTrigger,
  PopoverContent,
  Button,
} from '@nimiplatform/kit/ui';
import { createRemoteTransport } from './remote-transport.js';
import { mountInspector } from '../jev_ultrafast/static/app.js';
import inspectorHtml from 'virtual:jev-inspector';
import './web.css';
type SaveTrace = (text: string) => Promise<void>;
function Inspector({ scope, saveTrace }: { scope: NimiAppScope; saveTrace?: SaveTrace }) {
  const container = useRef<HTMLDivElement>(null);
  const [issue, setIssue] = useState('');
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    let dispose: (() => void) | undefined;
    setIssue('');
    setReady(false);
    void createRemoteTransport(scope, (message) => {
      if (current) {
        setIssue(message);
        setReady(false);
      }
    })
      .then((transport) => {
        if (!current || !container.current) return;
        dispose = mountInspector(container.current, transport, { saveTrace });
        setReady(true);
      })
      .catch((error) => {
        if (current) setIssue(error instanceof Error ? error.message : String(error));
      });
    return () => {
      current = false;
      dispose?.();
    };
  }, [scope, attempt, saveTrace]);
  return (
    <>
      {!ready && (
        <section className="jev-connection">
          <h1>Connect your PC browser workspace</h1>
          <p>{issue || 'Opening Jev Ultrafast on the connected PC…'}</p>
          {issue && (
            <button onClick={() => setAttempt((value) => value + 1)}>Check PC workspace</button>
          )}
        </section>
      )}
      <div
        key={attempt}
        ref={container}
        className="jev-inspector"
        hidden={!ready}
        dangerouslySetInnerHTML={{ __html: inspectorHtml }}
      />
    </>
  );
}
function Account() {
  const { snapshot } = useNimiAppSession();
  return snapshot.identity.status === 'signed-in' ? (
    <Popover>
      <PopoverTrigger asChild>
        <Button tone="secondary" size="sm" aria-label="Account and connection">
          {snapshot.identity.user?.displayName || 'Nimi account'}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] p-4">
        <NimiAccountControl language="en" />
      </PopoverContent>
    </Popover>
  ) : null;
}
function Content({ saveTrace }: { saveTrace?: SaveTrace }) {
  const { snapshot } = useNimiAppSession();
  const scope = snapshot.runtime.status === 'connected' ? snapshot.runtime.scope : undefined;
  return (
    <NimiAppAccessGate title="Jev Ultrafast" language="en" externalAccountControl>
      {() => (scope ? <Inspector key={scope.viewKey} scope={scope} saveTrace={saveTrace} /> : null)}
    </NimiAppAccessGate>
  );
}
export function mountRemoteJev(session: ReturnType<typeof createWebNimiAppSession>, saveTrace?: SaveTrace) {
const root = createRoot(document.getElementById('web-root')!);
root.render(
  <NimiThemeProvider accentPack="nimi-accent">
    <TooltipProvider>
      <NimiAppSessionProvider session={session}>
        <header className="jev-account">
          <strong>Jev Ultrafast</strong>
          <span>PC browser workspace</span>
          <Account />
        </header>
        <p className="jev-notice">
          Keep Jev Ultrafast and Nimi Home running on your PC. This console controls the App’s
          dedicated Chrome, including page content and entered values. Disconnecting does not stop
          an active task.
        </p>
        <Content saveTrace={saveTrace} />
      </NimiAppSessionProvider>
    </TooltipProvider>
  </NimiThemeProvider>,
);
void session.start();
return () => { root.unmount(); session.dispose(); };
}
