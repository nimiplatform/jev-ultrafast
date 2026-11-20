import { invoke, listenShell } from '@nimiplatform/kit/shell/renderer/bridge';
import { createJevTransport } from './transport.js';
import { mountInspector } from '../jev_ultrafast/static/app.js';
import '../jev_ultrafast/static/style.css';
const dispose = mountInspector(document.body, createJevTransport({invoke, listen:listenShell}));
if (import.meta.hot) import.meta.hot.dispose(dispose);
