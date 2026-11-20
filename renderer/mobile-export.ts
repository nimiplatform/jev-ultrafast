export type TraceFiles = {
  beginExport(input: { name: string }): Promise<{ id: string }>;
  appendExport(input: { id: string; offset: number; data: string }): Promise<{ received: number }>;
  saveExport(input: { id: string }): Promise<{ name: string; bytesWritten: number }>;
  abortExport(input: { id: string }): Promise<void>;
};
// PC state is bounded at 8 MiB; allow pretty-print expansion while keeping
// native staging bounded and every bridge message below 128 KiB.
export const MAX_TRACE_BYTES = 64 * 1024 * 1024;
export async function saveMobileTrace(files: TraceFiles, text: string) {
  const bytes = new TextEncoder().encode(text);
  if (!bytes.length || bytes.length > MAX_TRACE_BYTES) throw new Error('The trace exceeds the 64 MiB export limit.');
  const { id } = await files.beginExport({ name: 'jev-browser-trace.json' });
  try {
    for (let offset = 0; offset < bytes.length; offset += 65536) {
      const chunk = bytes.subarray(offset, offset + 65536);
      let binary = '';
      for (let position = 0; position < chunk.length; position += 8192)
        binary += String.fromCharCode(...chunk.subarray(position, position + 8192));
      const result = await files.appendExport({ id, offset, data: btoa(binary) });
      if (result.received !== offset + chunk.length) throw new Error('The trace transfer was incomplete.');
    }
    const saved = await files.saveExport({ id });
    if (saved.bytesWritten !== bytes.length) throw new Error('The file was not completely saved. Check the selected destination.');
    return saved;
  } finally {
    await files.abortExport({ id }).catch(() => undefined);
  }
}
