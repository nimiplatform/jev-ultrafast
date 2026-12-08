import { ensureNimiShellMounted, invokeBridge, listenShell } from '@nimiplatform/app-shell/runtime';
import { createJevTransport } from './transport.js';
import { mountInspector } from '../jev_ultrafast/static/app.js';
import './web.css';
const shell = ensureNimiShellMounted(document);
const dispose = mountInspector(document.body, createJevTransport({ invoke: invokeBridge, listen: listenShell }), {
  onModelConfig: () => shell?.openModelDrawer('decide'),
});
if (import.meta.hot) import.meta.hot.dispose(dispose);
