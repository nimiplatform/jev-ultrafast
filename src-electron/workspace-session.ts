import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import type { WorkspaceFailure, WorkspaceStatus } from '../renderer/workspace-status.js';
import { workspaceFailure } from './workspace-errors.mjs';
export type ProviderState = { phase: 'ready' | 'unavailable'; failure?: WorkspaceFailure };
type Provider = { readonly ready: Promise<void>; close(): void };
export function assertWorkspaceRequest(payload: unknown): void {
  if (payload == null) return;
  if (typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).length !== 0)
    throw new Error('The workspace connection command takes no fields.');
}
type Options = {
  prepareSession(signal: AbortSignal): Promise<void>;
  createProvider(services: NimiElectronAppBusinessServices, changed: (value: ProviderState) => void): Provider;
  changed(value: WorkspaceStatus): void;
  diagnose(stage: string, failure?: WorkspaceFailure): void;
};

// This owner manages connection readiness only. It has no worker command,
// browser mutation or saved task to retry.
export class WorkspaceSession {
  #options: Options;
  #services?: NimiElectronAppBusinessServices;
  #provider?: Provider;
  #providerGeneration = 0;
  #pending?: Promise<WorkspaceStatus>;
  #closed = false;
  #lifetime = new AbortController();
  #state: WorkspaceStatus = { session: 'preparing', provider: 'preparing', preparing: false, lastFailure: null };
  constructor(options: Options) { this.#options = options; }
  snapshot(): WorkspaceStatus { return { ...this.#state, lastFailure: this.#state.lastFailure && { ...this.#state.lastFailure } }; }
  #update(patch: Partial<WorkspaceStatus>) {
    if (this.#closed) return;
    this.#state = { ...this.#state, ...patch };
    this.#options.changed(this.snapshot());
  }
  #startProvider() {
    if (!this.#services || this.#closed) return;
    this.#provider?.close();
    const generation = ++this.#providerGeneration;
    this.#update({ provider: 'preparing' });
    this.#options.diagnose('provider-registering');
    this.#provider = this.#options.createProvider(this.#services, value => {
      if (this.#closed || generation !== this.#providerGeneration) return;
      this.#update({ provider: value.phase, ...(value.failure ? { lastFailure: value.failure } : {}) });
      this.#options.diagnose(value.phase === 'ready' ? 'provider-ready' : 'provider-unavailable', value.failure);
    });
  }
  sessionReady(services: NimiElectronAppBusinessServices) {
    if (this.#closed) return;
    this.#services = services;
    this.#update({ session: 'ready' });
    this.#options.diagnose('session-ready');
    this.#startProvider();
  }
  invalidated() {
    if (this.#closed) return;
    ++this.#providerGeneration;
    this.#provider?.close();
    this.#provider = undefined;
    this.#services = undefined;
    this.#update({ session: 'unavailable', provider: 'unavailable' });
    this.#options.diagnose('session-invalidated');
  }
  prepare(): Promise<WorkspaceStatus> {
    if (this.#closed) return Promise.reject(new Error('The workspace Host closed.'));
    if (this.#pending) return this.#pending;
    this.#pending = this.#prepare().finally(() => { this.#pending = undefined; });
    return this.#pending;
  }
  async #prepare(): Promise<WorkspaceStatus> {
    const providerGeneration = this.#providerGeneration;
    this.#update({ session: 'preparing', preparing: true });
    this.#options.diagnose('session-preparing');
    let prepared = false;
    try {
      await this.#options.prepareSession(this.#lifetime.signal);
      this.#lifetime.signal.throwIfAborted();
      prepared = true;
      this.#update({ session: 'ready' });
      if (!this.#provider || (this.#state.provider === 'unavailable' && providerGeneration === this.#providerGeneration))
        this.#startProvider();
      if (!this.#provider) throw Object.assign(new Error('No ready provider session'), { reasonCode: 'provider-session-not-ready' });
      await this.#provider.ready;
    } catch (error) {
      if (!this.#closed) {
        const failure = workspaceFailure(prepared ? 'provider-register' : 'session-prepare', error);
        this.#update({
          ...(!prepared && this.#state.session !== 'ready' ? { session: 'unavailable' as const, provider: 'unavailable' as const } : {}),
          lastFailure: failure,
        });
        this.#options.diagnose('prepare-failed', failure);
      }
    } finally { this.#update({ preparing: false }); }
    return this.snapshot();
  }
  close() {
    this.#closed = true;
    ++this.#providerGeneration;
    this.#lifetime.abort();
    this.#provider?.close();
  }
}
