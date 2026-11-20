export type WorkspaceFailure = { stage: string; reasonCode: string; retryable: boolean };
export type WorkspaceStatus = {
  session: 'preparing' | 'ready' | 'unavailable';
  provider: 'preparing' | 'ready' | 'unavailable';
  preparing: boolean;
  lastFailure: WorkspaceFailure | null;
};
