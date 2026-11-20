import { registerPlugin } from '@capacitor/core';
import { createMobileNimiAppSession } from '@nimiplatform/kit/auth/app/mobile';
import type { NimiRemoteAppConfig } from '@nimiplatform/kit/core/app-session';
import { mountRemoteJev } from './remote-app.js';
import { saveMobileTrace, type TraceFiles } from './mobile-export.js';
import './mobile.css';

declare const __NIMI_APP_MOBILE_CONFIG__: Omit<NimiRemoteAppConfig, 'fetch'>;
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
    status.textContent = failure.code === 'JEV_EXPORT_CANCELED'
      ? 'Saving was canceled. The PC task is unchanged.'
      : failure.message || 'The trace could not be saved. Check the selected destination.';
  } finally { exporting = false; }
};
const dispose = mountRemoteJev(createMobileNimiAppSession(__NIMI_APP_MOBILE_CONFIG__), saveTrace);
if (import.meta.hot) import.meta.hot.dispose(() => { dispose(); status.remove(); });
