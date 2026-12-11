import { locate, ParseError, type ConcatToken, type JsonNode, type Result } from './model';
import { parseJson, writeJson } from './json';
import { incompleteReference, scanReference } from './reference';
import { readString } from './stringLiteral';

export type ConcatFormat = 'compact' | 'multiline';
type LocatedToken = ConcatToken & { start: number; end: number };

export function tokenizeConcat(source: string): Result<LocatedToken[]> {
  let cursor = 0;
  const tokens: LocatedToken[] = [];
  const fail = (offset: number, message: string, category?: 'syntax' | 'unsupported', end?: number): never => {
    throw new ParseError(locate(source, offset, message, category, end));
  };

  function skipSpace(): void {
    while (/\s/.test(source[cursor] ?? '')) cursor++;
  }
  function expect(text: string): void {
    skipSpace();
    if (!source.startsWith(text, cursor)) fail(cursor, 'Esperado ' + text + ' na expressão CONCAT.');
    cursor += text.length;
  }
  function readToken(): LocatedToken {
    skipSpace();
    const start = cursor;
    if (source[cursor] === '"') {
      const literal = readString(source, cursor, fail);
      cursor = literal.end;
      return { kind: 'literal', value: literal.value, start, end: cursor };
    }

    const reference = scanReference(source, start);
    if (reference) {
      if (reference.kind !== 'complete') fail(start, incompleteReference, 'syntax', reference.end);
      cursor = reference.end;
      return { kind: 'expression', value: source.slice(start, cursor), start, end: cursor };
    }
    if (source.startsWith('@event', start) || source.startsWith('@action', start) || source[start] === '#') {
      fail(start, incompleteReference);
    }
    if (/['@A-Za-z_$0-9+\-!]/.test(source[start] ?? '')) {
      return fail(start, 'A lista aceita literais com aspas duplas e referências dinâmicas @event{…}, #{…} ou @action{…}.', 'unsupported');
    }
    return fail(start, 'Esperado um literal de string ou uma referência dinâmica.');
  }

  try {
    expect('concat');
    expect('(');
    expect('[');
    skipSpace();
    if (source[cursor] !== ']') {
      while (true) {
        tokens.push(readToken());
        skipSpace();
        if (source[cursor] !== ',') {
          if (/[+\-*/?:=!&|]/.test(source[cursor] ?? '')) {
            fail(cursor, 'Operadores dentro da lista CONCAT não são suportados.', 'unsupported');
          }
          break;
        }
        cursor++;
      }
    }
    expect(']');
    expect(')');
    skipSpace();
    if (cursor !== source.length) fail(cursor, 'Conteúdo adicional após o fechamento da expressão CONCAT.');
    return { ok: true, value: tokens };
  } catch (error) {
    if (error instanceof ParseError) return { ok: false, diagnostic: error.diagnostic };
    throw error;
  }
}

function literalOffset(source: string, token: LocatedToken, decodedOffset: number): number {
  let cursor = token.start + 1;
  for (let count = 0; count < decodedOffset; count++) {
    cursor += source[cursor] !== '\\' ? 1 : source[cursor + 1] === 'u' ? 6 : 2;
  }
  return cursor;
}

export function parseConcatDocument(source: string): Result<{ model: JsonNode; tokens: ConcatToken[] }> {
  const tokenized = tokenizeConcat(source);
  if (!tokenized.ok) return tokenized;

  const dynamicAt = new Map<number, string>();
  const fragments: string[] = [];
  const starts: number[] = [];
  let length = 0;

  for (const token of tokenized.value) {
    // The offset map is authoritative. Literal content can't impersonate a dynamic token.
    const fragment = token.kind === 'expression' ? '\0' : token.value;
    if (token.kind === 'expression') dynamicAt.set(length, token.value);
    starts.push(length);
    fragments.push(fragment);
    length += fragment.length;
  }

  const parsed = parseJson(fragments.join(''), { dynamicAt });
  if (parsed.ok) return { ok: true, value: { model: parsed.value, tokens: tokenized.value } };

  const offset = parsed.diagnostic.offset ?? 0;
  const fragmentIndex = fragments.findIndex((fragment, index) => offset < starts[index] + fragment.length);
  const token = tokenized.value[fragmentIndex];
  const position = token
    ? token.kind === 'expression' ? token.start : literalOffset(source, token, offset - starts[fragmentIndex])
    : tokenized.value.at(-1)?.end ?? source.indexOf('[') + 1;
  const message = parsed.diagnostic.category === 'syntax'
    ? 'JSON reconstruído: ' + parsed.diagnostic.message
    : parsed.diagnostic.message;
  return {
    ok: false,
    diagnostic: locate(source, position, message, parsed.diagnostic.category === 'unsupported' ? 'unsupported' : 'syntax',
      token?.kind === 'expression' ? token.end : position + 1),
  };
}

export function parseConcat(source: string): Result<JsonNode> {
  const parsed = parseConcatDocument(source);
  return parsed.ok ? { ok: true, value: parsed.value.model } : parsed;
}

export function generateConcatTokens(model: JsonNode): ConcatToken[] {
  const tokens: ConcatToken[] = [];
  let buffer: string[] = [];
  const flush = () => {
    if (!buffer.length) return;
    tokens.push({ kind: 'literal', value: buffer.join('') });
    buffer = [];
  };

  writeJson(model, part => buffer.push(part), expression => {
    buffer.push('"');
    flush();
    tokens.push({ kind: 'expression', value: expression });
    buffer.push('"');
  }, false);
  flush();
  return tokens;
}

export function renderConcat(tokens: readonly ConcatToken[], format: ConcatFormat = 'compact'): string {
  const rendered = tokens.map(token => token.kind === 'expression' ? token.value : JSON.stringify(token.value));
  return format === 'multiline' && rendered.length
    ? 'concat([\n  ' + rendered.join(',\n  ') + '\n])'
    : 'concat([' + rendered.join(',') + '])';
}

export function generateConcat(model: JsonNode, format?: ConcatFormat): string {
  return renderConcat(generateConcatTokens(model), format);
}
