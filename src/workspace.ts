import { generateConcatTokens, parseConcatDocument, renderConcat, type ConcatFormat } from './engine/concat';
import { generateJson, parseJson } from './engine/json';
import type { ConcatToken, Diagnostic, JsonNode } from './engine/model';
import { validateFormDraft } from './engine/payload';

export type EditorSide = 'json' | 'concat';
export type Source = EditorSide | 'form';
type Draft = { text: string; dirty: boolean; diagnostic: Diagnostic | null };
type Pending = { source: EditorSide; revision: number };

export type WorkspaceSnapshot = {
  json: string;
  concat: string;
  jsonDirty: boolean;
  concatDirty: boolean;
  lastValidConcat: string;
  format: ConcatFormat;
};

export type Workspace = {
  json: Draft;
  concat: Draft;
  model: JsonNode | null;
  tokens: ConcatToken[];
  formDraft: JsonNode | null;
  formError: Diagnostic | null;
  format: ConcatFormat;
  pending: Pending | null;
  revision: number;
};

export type Action =
  | { type: 'edit'; source: EditorSide; text: string }
  | { type: 'process'; revision: number }
  | { type: 'form'; model: JsonNode }
  | { type: 'resolve'; source: Source }
  | { type: 'discard' }
  | { type: 'load'; json: string }
  | { type: 'prettify' }
  | { type: 'format'; format: ConcatFormat };

const draft = (text = ''): Draft => ({ text, dirty: false, diagnostic: null });

export function dirtySources(state: Workspace): Source[] {
  const sources: Source[] = [];
  if (state.json.dirty) sources.push('json');
  if (state.concat.dirty) sources.push('concat');
  if (state.formDraft) sources.push('form');
  return sources;
}

export function createWorkspaceState(): Workspace {
  return {
    json: draft(), concat: draft(), model: null, tokens: [], formDraft: null, formError: null,
    format: 'multiline', pending: null, revision: 0,
  };
}

function commit(state: Workspace, model: JsonNode, source?: EditorSide, sourceTokens?: ConcatToken[]): Workspace {
  const tokens = sourceTokens ?? generateConcatTokens(model);
  return {
    ...state, model, tokens, pending: null, formDraft: null, formError: null,
    format: source === 'concat' ? (/\r|\n/.test(state.concat.text.trim()) ? 'multiline' : 'compact') : state.format,
    json: draft(source === 'json' ? state.json.text : generateJson(model)),
    concat: draft(source === 'concat' ? state.concat.text : renderConcat(tokens, state.format)),
  };
}

function convert(state: Workspace, source: Source, resolve: boolean): Workspace {
  const next = { ...state, pending: null };
  const conflict = !resolve && dirtySources(state).length > 1;
  if (source === 'form') {
    if (!state.formDraft) return next;
    const diagnostic = validateFormDraft(state.formDraft);
    if (diagnostic) return { ...next, formError: diagnostic };
    if (conflict) return { ...next, formError: null };
    return commit(next, state.formDraft);
  }

  const current = state[source];
  if (!current.dirty) return next;
  const parsed = source === 'concat'
    ? parseConcatDocument(current.text)
    : (() => {
        const json = parseJson(current.text);
        return json.ok ? { ok: true as const, value: { model: json.value, tokens: undefined } } : json;
      })();
  if (!parsed.ok) return { ...next, [source]: { ...current, diagnostic: parsed.diagnostic } };
  if (conflict) return { ...next, [source]: { ...current, diagnostic: null } };
  return commit(next, parsed.value.model, source, parsed.value.tokens);
}

export function workspaceReducer(state: Workspace, action: Action): Workspace {
  switch (action.type) {
    case 'edit': {
      if (action.text === state[action.source].text) return state;
      const revision = state.revision + 1;
      return {
        ...state, revision, pending: { source: action.source, revision },
        [action.source]: { text: action.text, dirty: true, diagnostic: null },
      };
    }
    case 'process':
      return action.revision === state.pending?.revision ? convert(state, state.pending.source, false) : state;
    case 'form': {
      const next = { ...state, revision: state.revision + 1, pending: null, formDraft: action.model };
      return convert(next, 'form', false);
    }
    case 'resolve':
      return convert({ ...state, revision: state.revision + 1 }, action.source, true);
    case 'discard':
      return state.model
        ? commit({ ...state, revision: state.revision + 1 }, state.model, undefined, state.tokens)
        : { ...createWorkspaceState(), format: state.format, revision: state.revision + 1 };
    case 'load': {
      const next = { ...createWorkspaceState(), format: state.format, revision: state.revision + 1 };
      if (action.json === '') return next;
      const parsed = parseJson(action.json);
      return parsed.ok ? commit(next, parsed.value) : {
        ...next, json: { text: action.json, dirty: true, diagnostic: parsed.diagnostic },
      };
    }
    case 'prettify':
      return state.model && !dirtySources(state).length
        ? { ...state, json: draft(generateJson(state.model)) }
        : state;
    case 'format':
      return !dirtySources(state).length
        ? { ...state, format: action.format, concat: draft(state.model ? renderConcat(state.tokens, action.format) : '') }
        : state;
  }
}

export function snapshotWorkspace(state: Workspace): WorkspaceSnapshot {
  return {
    json: state.json.text,
    concat: state.concat.text,
    jsonDirty: state.json.dirty,
    concatDirty: state.concat.dirty,
    lastValidConcat: state.concat.dirty && state.model ? renderConcat(state.tokens, state.format) : '',
    format: state.format,
  };
}

export function restoreWorkspace(snapshot: WorkspaceSnapshot): Workspace {
  const state = createWorkspaceState();
  state.json = { ...draft(snapshot.json), dirty: snapshot.jsonDirty };
  state.concat = { ...draft(snapshot.concat), dirty: snapshot.concatDirty };
  state.format = snapshot.format;
  const validConcat = snapshot.concatDirty ? snapshot.lastValidConcat : snapshot.concat;
  if (validConcat) {
    const parsed = parseConcatDocument(validConcat);
    if (parsed.ok) {
      state.model = parsed.value.model;
      state.tokens = parsed.value.tokens;
    } else {
      // Older snapshots can contain literals that are now reserved as dynamic references.
      if (state.json.text) state.json.dirty = true;
      state.concat.dirty = true;
    }
  }

  return dirtySources(state).reduce((current, source) => convert(current, source, false), state);
}

export function createWorkspace(initial: string | Workspace = '', delay = 250) {
  let state = typeof initial === 'string'
    ? workspaceReducer(createWorkspaceState(), { type: 'load', json: initial })
    : initial;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  function send(action: Action): Workspace {
    const next = workspaceReducer(state, action);
    if (state === next) return state;
    if (state.pending !== next.pending) {
      clearTimeout(timer);
      const revision = next.pending?.revision;
      timer = revision === undefined
        ? undefined
        : setTimeout(() => send({ type: 'process', revision }), delay);
    }
    state = next;
    listeners.forEach(listener => listener());
    return state;
  }

  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    send,
    flush() {
      if (state.pending) send({ type: 'process', revision: state.pending.revision });
      return state;
    },
  };
}
