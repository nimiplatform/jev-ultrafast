import { mountRemoteJev } from './remote-app.js';

const dispose = mountRemoteJev();
if (import.meta.hot) import.meta.hot.dispose(dispose);
