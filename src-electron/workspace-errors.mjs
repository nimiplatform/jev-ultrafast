// Only the public static reason reaches the status/log projection. Never copy
// error messages, stacks, inputs or carrier credentials into this diagnostic.
export function workspaceFailure(stage, error) {
  const value = error && typeof error === 'object' ? error : {};
  const reason = [value.reasonCode, value.code].find(item =>
    typeof item === 'string' && /^[A-Za-z0-9._:-]{1,160}$/.test(item));
  return { stage, reasonCode: typeof reason === 'string' ? reason : 'workspace-unavailable', retryable: value.retryable === true };
}
