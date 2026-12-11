import type { JsonNode } from './model';

const prefixes = ['@event{', '#{', '@action{'];
const closingDelimiter: Readonly<Record<string, string | undefined>> = { '{': '}', '[': ']', '(': ')' };

export type ReferenceContinuation = {
  delimiters: string[];
  quote: string;
  path: 'empty' | 'field' | 'lineBreak' | 'options';
};

type ReferenceScan =
  | { kind: 'complete' | 'invalid'; end: number }
  | { kind: 'unfinished'; end: number; continuation: ReferenceContinuation };

// Only scan the boundaries of the reference. AJO evaluates the expressions inside it.
export function scanReference(
  source: string,
  start = 0,
  previous?: ReferenceContinuation,
): ReferenceScan | undefined {
  const prefix = previous ? '' : prefixes.find(value => source.startsWith(value, start));
  if (prefix === undefined) return;

  const state: ReferenceContinuation = previous
    ? { ...previous, delimiters: previous.delimiters.slice() }
    : { delimiters: ['}'], quote: '', path: 'empty' };

  for (let cursor = start + prefix.length; cursor < source.length; cursor++) {
    const char = source[cursor];
    const end = cursor + 1;
    if (char === '\r' || char === '\n') {
      if (state.quote) return { kind: 'invalid', end };
      if (state.delimiters.length === 1 && state.path === 'field') state.path = 'lineBreak';
      continue;
    }

    if (state.quote) {
      if (char === '\\') {
        const escaped = source[end];
        if (!escaped || escaped === '\r' || escaped === '\n') return { kind: 'invalid', end };
        cursor++;
      } else if (char === state.quote) {
        state.quote = '';
      }
      continue;
    }

    if (state.delimiters.length === 1 && state.path !== 'options') {
      if (/\s/.test(char)) continue;
      if (char === ',') {
        if (state.path === 'empty') return { kind: 'invalid', end };
        state.path = 'options';
        continue;
      }
      if (char !== '}') {
        if (char === '{' || state.path === 'lineBreak') return { kind: 'invalid', end };
        state.path = 'field';
      }
    }

    const close = closingDelimiter[char];
    if (char === '"' || char === "'") {
      state.quote = char;
    } else if (close) {
      state.delimiters.push(close);
    } else if (char === '}' || char === ']' || char === ')') {
      if (state.delimiters.pop() !== char) return { kind: 'invalid', end };
      if (!state.delimiters.length) return { kind: state.path === 'empty' ? 'invalid' : 'complete', end };
    }
  }
  return { kind: 'unfinished', end: source.length, continuation: state };
}

export function classifyReference(value: string): 'dynamic' | 'static' | 'incomplete' {
  const reference = scanReference(value);
  if (!reference) return 'static';
  if (reference.kind !== 'complete') return 'incomplete';
  return reference.end === value.length ? 'dynamic' : 'static';
}

export function textNode(value: string): JsonNode {
  return classifyReference(value) === 'dynamic' ? { kind: 'dynamic', expression: value } : { kind: 'string', value };
}

export const incompleteReference = 'Referência dinâmica incompleta ou inválida. Confira o campo, as chaves e as aspas de @event{…}, #{…} ou @action{…}.';
