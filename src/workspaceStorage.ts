import { restoreWorkspace, snapshotWorkspace, type Workspace, type WorkspaceSnapshot } from './workspace';

const key = 'ajo-payload-builder.workspace.v1';

function isSnapshot(value: unknown): value is WorkspaceSnapshot {
  return typeof value === 'object' && value !== null
    && 'json' in value && typeof value.json === 'string'
    && 'concat' in value && typeof value.concat === 'string'
    && 'jsonDirty' in value && typeof value.jsonDirty === 'boolean'
    && 'concatDirty' in value && typeof value.concatDirty === 'boolean'
    && 'lastValidConcat' in value && typeof value.lastValidConcat === 'string'
    && 'format' in value && (value.format === 'compact' || value.format === 'multiline');
}

export function loadSavedWorkspace(): Workspace | null {
  try {
    const stored = window.localStorage.getItem(key);
    const snapshot: unknown = stored === null ? null : JSON.parse(stored);
    return isSnapshot(snapshot) ? restoreWorkspace(snapshot) : null;
  } catch {
    return null;
  }
}

export function saveWorkspace(state: Workspace): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(snapshotWorkspace(state)));
    return true;
  } catch {
    return false;
  }
}
