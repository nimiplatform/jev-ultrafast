import { randomUUID } from 'node:crypto';
import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import type { WorkerHost, WorkerReply } from './worker-host.js';
import { descriptors, commandDescriptors, INTEGRATION_ID } from '../renderer/remote-contract.mjs';
import type { ProviderState } from './workspace-session.js';
import { workspaceFailure } from './workspace-errors.mjs';
type Operation = { owner: string; touched: number; bytes: number; reply?: WorkerReply };
type Response = { owner: string; touched: number; bytes: Buffer };
// @nimi-authority: rule.nimi.runtime.integration.provider-lifetime
export class RemoteBrowserProvider {
  #services: NimiElectronAppBusinessServices;
  #host: WorkerHost;
  #closed = false;
  #commands = new Map<string, Operation>();
  #responses = new Map<string, Response>();
  readonly ready: Promise<void>;
  #changed: (state: ProviderState) => void;
  constructor(services: NimiElectronAppBusinessServices, host: WorkerHost, changed: (state: ProviderState) => void = () => {}) {
    this.#services = services;
    this.#host = host;
    this.#changed = changed;
    this.ready = this.#register();
    void this.ready.then(() => this.#run()).catch(error => this.#unavailable('provider-register', error));
  }
  close() {
    this.#closed = true;
    this.#commands.clear();
    this.#responses.clear();
  }
  async #register() {
      await this.#services.integration.registerProvider({
        integrationId: INTEGRATION_ID,
        displayName: 'Jev Ultrafast PC browser workspace',
        skill:
          'Control this App’s dedicated PC Chrome through explicit browser-task commands. Read existing state after a reconnect; never repeat an uncertain action. Page observations and results are shared workspace content. Only the App owns the browser process, model calls, action loop and verification.',
        operations: descriptors,
      });
      if (!this.#closed) this.#changed({ phase: 'ready' });
  }
  #unavailable(stage: string, error: unknown) {
    if (this.#closed) return;
    const failure = workspaceFailure(stage, error);
    this.#changed({ phase: 'unavailable', failure });
    console.warn('[jev-ultrafast] Remote workspace unavailable:', failure.reasonCode);
  }
  async #run() {
    try {
      while (!this.#closed) {
        const batch = await this.#services.integration.pollProvider({ waitMs: 25000 });
        for (const call of batch.calls) {
          if (this.#closed) return;
          let resultJson;
          try {
            resultJson = JSON.stringify(
              this.#response(
                call.consumerRef,
                await this.#dispatch(call.consumerRef, call.operation, JSON.parse(call.inputJson)),
              ),
            );
          } catch (error) {
            resultJson = JSON.stringify({
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            });
          }
          if (this.#closed) return;
          try {
            await this.#services.integration.completeProvider({
              callId: call.callId,
              resultJson,
              errorCode: '',
            });
          } catch (error) {
            if (!this.#closed)
              console.warn(
                '[jev-ultrafast] Remote delivery unconfirmed:',
                error instanceof Error ? error.message : String(error),
              );
          }
        }
      }
    } catch (error) {
      this.#unavailable('provider-poll', error);
    }
  }
  #clean() {
    const before = Date.now() - 30 * 60_000;
    for (const [id, item] of this.#commands)
      if (item.reply && item.touched < before) this.#commands.delete(id);
    for (const [id, item] of this.#responses) if (item.touched < before) this.#responses.delete(id);
  }
  #finish(record: Operation, reply: WorkerReply) {
    if (this.#closed) return;
    record.reply = reply;
    record.touched = Date.now();
    record.bytes = Buffer.byteLength(JSON.stringify(reply));
    let retained = [...this.#commands.values()].reduce((sum, item) => sum + item.bytes, 0);
    for (const [id, item] of this.#commands) {
      if (retained <= 64 * 1024 * 1024) break;
      if (item.reply && item !== record) {
        this.#commands.delete(id);
        retained -= item.bytes;
      }
    }
  }
  #response(owner: string, value: unknown) {
    if (this.#closed) throw new Error('The PC browser workspace closed.');
    const bytes = Buffer.from(JSON.stringify(value));
    if (bytes.length <= 128 * 1024) return { ok: true, value };
    this.#clean();
    if (
      bytes.length > 8 * 1024 * 1024 ||
      [...this.#responses.values()].reduce((sum, item) => sum + item.bytes.length, 0) +
        bytes.length >
        64 * 1024 * 1024
    )
      throw new Error(
        'The browser workspace response exceeds the transfer limit. Inspect the PC App.',
      );
    const id = randomUUID();
    this.#responses.set(id, { owner, bytes, touched: Date.now() });
    return { ok: true, transfer: { id, size: bytes.length } };
  }
  async #dispatch(
    owner: string,
    operation: string,
    input: Record<string, unknown>,
  ): Promise<unknown> {
    if (this.#closed || !owner) throw new Error('The PC browser workspace is unavailable.');
    if (operation === 'state' || operation === 'stop')
      return this.#host.command({ name: operation, body: {} });
    if (operation === 'response.read') {
      const record = this.#responses.get(input.id as string),
        offset = input.offset as number;
      if (
        !record ||
        record.owner !== owner ||
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        offset >= record.bytes.length
      )
        throw new Error(
          'This response is unavailable. Read the current workspace without repeating its actions.',
        );
      const end = Math.min(offset + 65536, record.bytes.length);
      record.touched = Date.now();
      if (end === record.bytes.length) this.#responses.delete(input.id as string);
      return {
        data: record.bytes.subarray(offset, end).toString('base64'),
        offset,
        nextOffset: end,
        size: record.bytes.length,
      };
    }
    const requestId = input.requestId as string;
    if (operation === 'command.read') {
      const record = this.#commands.get(requestId);
      if (!record || record.owner !== owner) return { phase: 'unknown' };
      record.touched = Date.now();
      return record.reply ? { phase: 'completed', reply: record.reply } : { phase: 'running' };
    }
    if (!commandDescriptors.some((item) => item.name === operation))
      throw new Error('This browser command is not exposed.');
    this.#clean();
    if (this.#commands.has(requestId))
      throw new Error('This command ID already exists; read its original outcome.');
    if (this.#commands.size >= 256)
      throw new Error('Too many retained commands. Wait for completed records to expire.');
    const record: Operation = { owner, touched: Date.now(), bytes: 0 };
    this.#commands.set(requestId, record);
    // Return the admission acknowledgment promptly. WorkerHost owns the command,
    // its model requests and browser mutation; Integration never owns its loop.
    void this.#host.command({ name: operation, body: input.body }).then(
      (reply) => this.#finish(record, reply),
      (error) =>
        this.#finish(record, {
          ok: false,
          error: {
            code: 'host_error',
            message: error instanceof Error ? error.message : String(error),
          },
        }),
    );
    return { requestId };
  }
}
