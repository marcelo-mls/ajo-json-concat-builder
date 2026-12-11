export type JsonNode =
  | { kind: 'object'; entries: JsonEntry[] }
  | { kind: 'array'; items: JsonNode[] }
  | { kind: 'string'; value: string }
  | { kind: 'dynamic'; expression: string }
  | { kind: 'number'; raw: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'null' };

export type JsonEntry = { key: string; value: JsonNode };
export type JsonObject = Extract<JsonNode, { kind: 'object' }>;

export type ConcatToken = {
  kind: 'literal' | 'expression';
  value: string;
};

export type Diagnostic = {
  category: 'syntax' | 'unsupported' | 'structure';
  message: string;
  offset?: number;
  end?: number;
  line?: number;
  column?: number;
  path?: string;
};

export type Result<T> = { ok: true; value: T } | { ok: false; diagnostic: Diagnostic };

export function property(node: JsonNode, key: string): JsonNode | undefined {
  return node.kind === 'object' ? node.entries.find(entry => entry.key === key)?.value : undefined;
}

export function textValue(node?: JsonNode): string | undefined {
  if (node?.kind === 'string') return node.value;
  if (node?.kind === 'dynamic') return node.expression;
}

export function setProperty(node: JsonObject, key: string, value: JsonNode): JsonObject {
  const index = node.entries.findIndex(entry => entry.key === key);
  const entries = node.entries.slice();
  entries[index < 0 ? entries.length : index] = { key, value };
  return { kind: 'object', entries };
}

export function locate(
  source: string,
  offset: number,
  message: string,
  category: 'syntax' | 'unsupported' = 'syntax',
  end = offset + 1,
): Diagnostic {
  const lines = source.slice(0, offset).split(/\r\n|\r|\n/);
  return { category, message, offset, end, line: lines.length, column: lines.at(-1)!.length + 1 };
}

export class ParseError extends Error {
  constructor(readonly diagnostic: Diagnostic) {
    super(diagnostic.message);
  }
}
