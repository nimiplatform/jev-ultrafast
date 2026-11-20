import { createWebNimiAppSession, type NimiRemoteAppConfig } from '@nimiplatform/kit/auth/app/web';
import { mountRemoteJev } from './remote-app.js';
declare const __NIMI_APP_WEB_CONFIG__: NimiRemoteAppConfig;
const dispose = mountRemoteJev(createWebNimiAppSession(__NIMI_APP_WEB_CONFIG__));
if (import.meta.hot) import.meta.hot.dispose(dispose);
