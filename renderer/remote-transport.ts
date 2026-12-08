import type { NimiAppScope } from '@nimiplatform/app-shell';
import type { JevTransport, WorkerState, TransportError } from './transport.js';
import { INTEGRATION_ID, commandDescriptors } from './remote-contract.mjs';
function until<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () =>
      reject(
        Object.assign(
          new Error(
            'PC connection ended. Reconnect to read the original task; no action was repeated.',
          ),
          { code: 'canceled' },
        ),
      );
    if (signal.aborted) {
      void promise.catch(() => undefined);
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    void promise.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', abort);
        reject(error);
      },
    );
  });
}
const pause = (signal: AbortSignal) =>
  until(new Promise<void>((resolve) => setTimeout(resolve, 1000)), signal);
const fail = (message: string, code = 'remote_workspace_error'): TransportError =>
  Object.assign(new Error(message), { code });
const unwrap = (reply: any): WorkerState => {
  if (reply?.ok === true && reply.state && typeof reply.state === 'object') return reply.state;
  if (reply?.ok === false)
    throw fail(reply.error?.message || 'The PC task failed.', reply.error?.code);
  throw fail('The PC App returned an invalid worker result.');
};
// @nimi-authority: rule.nimi.runtime.integration.uncertain-effect
export async function createRemoteTransport(
  scope: NimiAppScope,
  onObservationError?: (message: string) => void,
): Promise<JevTransport> {
  const api = scope.client.integration;
  const targets = (await until(api.listCatalog(), scope.signal)).filter(
    (row) =>
      row.integrationId === INTEGRATION_ID &&
      row.available &&
      row.permittedOperations.includes('state'),
  );
  if (targets.length !== 1)
    throw fail(
      targets.length
        ? 'Keep only the intended Jev PC workspace permitted in Home.'
        : 'Open Jev Ultrafast on your PC, then allow this source to use “Jev Ultrafast PC browser workspace” in Home → Integrations.',
    );
  const targetRef = targets[0]!.targetRef;
  async function raw(operation: string, input: unknown, signal: AbortSignal): Promise<any> {
    signal.throwIfAborted();
    let result = await until(
      api.invoke({ targetRef, operation, inputJson: JSON.stringify(input) }),
      signal,
    );
    while (result.status === 'accepted') {
      await until(new Promise<void>((resolve) => setTimeout(resolve, 200)), signal);
      result = await until(api.getCall({ callId: result.callId }), signal);
    }
    if (result.status !== 'completed')
      throw fail(
        `PC ${operation} was not confirmed (${result.errorCode || result.status}). Read the workspace before deciding what to do; it was not resubmitted.`,
      );
    const envelope = JSON.parse(result.resultJson);
    if (envelope.ok !== true)
      throw fail(envelope.error || 'The PC workspace rejected this request.');
    return envelope;
  }
  async function call<T>(operation: string, input: unknown): Promise<T> {
    const signal = AbortSignal.any([scope.signal, AbortSignal.timeout(60_000)]);
    const envelope = await raw(operation, input, signal);
    if (!envelope.transfer) return envelope.value;
    const { id, size } = envelope.transfer;
    if (typeof id !== 'string' || !Number.isSafeInteger(size) || size < 1 || size > 8 * 1024 * 1024)
      throw fail('Invalid workspace response size.');
    const bytes = new Uint8Array(size);
    let offset = 0;
    while (offset < size) {
      const part = (await raw('response.read', { id, offset }, signal)).value;
      const chunk = Uint8Array.from(atob(part.data), (value) => value.charCodeAt(0));
      if (
        part.size !== size ||
        part.offset !== offset ||
        !chunk.length ||
        chunk.length > 65536 ||
        part.nextOffset !== offset + chunk.length ||
        part.nextOffset > size
      )
        throw fail('The workspace response was incomplete.');
      bytes.set(chunk, offset);
      offset = part.nextOffset;
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  }
  return {
    permittedOperations: targets[0]!.permittedOperations,
    async command(name, body = {}) {
      if (name === 'state' || name === 'stop') return unwrap(await call(name, {}));
      if (!commandDescriptors.some((item) => item.name === name))
        throw fail('This command is not available from the Web console.');
      const requestId = crypto.randomUUID();
      const ack = await call<{ requestId: string }>(name, { requestId, body });
      if (ack.requestId !== requestId)
        throw fail('The command acknowledgment did not match. Do not repeat the action.');
      while (true) {
        const outcome = await call<{ phase: string; reply?: unknown }>('command.read', {
          requestId,
        });
        if (outcome.phase === 'completed') return unwrap(outcome.reply);
        if (outcome.phase !== 'running')
          throw fail(
            'The original command outcome is unknown. Inspect the existing workspace; do not repeat a browser mutation.',
          );
        await pause(scope.signal);
      }
    },
    onState(listener) {
      let stopped = false;
      void (async () => {
        try {
          while (!stopped) {
            const state = unwrap(await call('state', {}));
            if (stopped) return;
            listener(state);
            await pause(scope.signal);
          }
        } catch (error) {
          if (!stopped && !scope.signal.aborted)
            onObservationError?.(
              `The PC workspace could not be read. An active task may still be running. Restore its permission or availability, then reconnect to read the original task. ${error instanceof Error ? error.message : String(error)}`,
            );
        }
      })();
      return () => {
        stopped = true;
      };
    },
  };
}
