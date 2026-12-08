import { registerPlugin } from '@capacitor/core';
import {
  createMobileNimiAppSession,
  ensureNimiShellMounted,
  registerNimiShellElements,
  type NimiRemoteAppConfig,
} from '@nimiplatform/app-shell/mobile';
import { mountRemoteJev } from './remote-app.js';
import { saveMobileTrace, type TraceFiles } from './mobile-export.js';
import './mobile.css';

declare const __NIMI_APP_MOBILE_CONFIG__: Omit<NimiRemoteAppConfig, 'fetch'>;

if (typeof document !== 'undefined' && !document.getElementById('nimi-shell-bootstrap')) {
  const script = document.createElement('script');
  script.type = 'application/json';
  script.id = 'nimi-shell-bootstrap';
  script.textContent = JSON.stringify({
    appId: __NIMI_APP_MOBILE_CONFIG__.appId,
    displayName: 'Jev Ultrafast',
    surfaceTone: 'light',
    accessMode: 'auth-required',
    carrier: 'mobile',
    aiSlots: [
      {
        slotId: 'decide',
        capabilityContract: 'text.decide',
        label: 'Action Decision Model',
        description: 'Ranks numbered page controls and chooses the next browser action.',
        required: true,
      },
      {
        slotId: 'main',
        capabilityContract: 'text.generate',
        label: 'Field Writer Model',
        description: 'Writes text for form fields when the agent types into a page.',
        required: true,
      },
    ],
  });
  document.head.appendChild(script);
}

registerNimiShellElements();
const shell = ensureNimiShellMounted(document);
const session = createMobileNimiAppSession(__NIMI_APP_MOBILE_CONFIG__);
shell?.attachSession(session, { autoStart: true });

const files = registerPlugin<TraceFiles>('JevFiles');
const status = document.createElement('p');
status.className = 'jev-export-status';
status.setAttribute('role', 'status');
status.hidden = true;
document.body.append(status);
let exporting = false;
const saveTrace = async (text: string) => {
  if (exporting) return;
  exporting = true;
  status.hidden = false;
  status.textContent = 'Preparing trace. Choose a location in the system Save screen.';
  try {
    const result = await saveMobileTrace(files, text);
    status.textContent = `Saved ${result.name} (${result.bytesWritten.toLocaleString()} bytes).`;
  } catch (error) {
    const failure = error as { code?: string; message?: string };
    status.textContent =
      failure.code === 'JEV_EXPORT_CANCELED'
        ? 'Saving was canceled. The PC task is unchanged.'
        : failure.message || 'The trace could not be saved. Check the selected destination.';
  } finally {
    exporting = false;
  }
};
const dispose = mountRemoteJev(saveTrace);
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    dispose();
    session.dispose();
    status.remove();
  });
}
