import { locate, ParseError, type JsonEntry, type JsonNode, type Result } from './model';
import { classifyReference, incompleteReference } from './reference';
import { readString } from './stringLiteral';

const numberPattern = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
const whitespace = /[ \t\r\n]$/;

type ParseOptions = { dynamicAt?: ReadonlyMap<number, string>; literalReferences?: boolean };

export function parseJson(source: string, { dynamicAt, literalReferences }: ParseOptions = {}): Result<JsonNode> {
  let cursor = 0;
  const fail = (offset: number, message: string, category?: 'syntax' | 'unsupported', end?: number): never => {
    throw new ParseError(locate(source, offset, message, category, end));
  };

  function rejectDynamic(offset: number): void {
    if (dynamicAt?.has(offset)) fail(offset, 'A referência precisa ocupar todo o conteúdo de um valor string JSON.', 'unsupported');
  }

  function skipSpace(): void {
    while (whitespace.test(source[cursor] ?? '')) cursor++;
  }

  function expect(char: string): void {
    if (source[cursor] !== char) {
      rejectDynamic(cursor);
      fail(cursor, 'Esperado ' + char + '.');
    }
    cursor++;
  }

  function readText(): JsonNode {
    const start = cursor;
    const expression = dynamicAt?.get(start + 1);
    if (expression !== undefined) {
      if (source[start + 2] !== '"') rejectDynamic(start + 1);
      cursor += 3;
      return { kind: 'dynamic', expression };
    }

    const parsed = readString(source, cursor, fail, rejectDynamic);
    cursor = parsed.end;
    if (literalReferences) return { kind: 'string', value: parsed.value };

    const referenceKind = classifyReference(parsed.value);
    if (dynamicAt && referenceKind !== 'static') {
      fail(start, 'Esta string literal coincide com a sintaxe de uma referência dinâmica no editor JSON.', 'unsupported', cursor);
    }
    if (referenceKind === 'dynamic') return { kind: 'dynamic', expression: parsed.value };
    if (referenceKind === 'incomplete') fail(start, incompleteReference, 'syntax', cursor);
    return { kind: 'string', value: parsed.value };
  }

  function readObject(): JsonNode {
    cursor++;
    skipSpace();
    const entries: JsonEntry[] = [];
    const keys = new Set<string>();
    if (source[cursor] !== '}') {
      while (true) {
        const keyStart = cursor;
        rejectDynamic(cursor);
        if (source[cursor] !== '"') fail(cursor, 'Esperada uma chave JSON entre aspas duplas.');
        const { value: key, end } = readString(source, cursor, fail, offset => {
          if (dynamicAt?.has(offset)) fail(offset, 'Referências dinâmicas em chaves JSON não são suportadas.', 'unsupported');
        });
        cursor = end;
        if (keys.has(key)) fail(keyStart, 'Propriedade duplicada ' + JSON.stringify(key) + '.', 'syntax', cursor);
        keys.add(key);
        skipSpace();
        expect(':');
        entries.push({ key, value: readValue() });
        skipSpace();
        if (source[cursor] !== ',') break;
        cursor++;
        skipSpace();
      }
    }
    expect('}');
    return { kind: 'object', entries };
  }

  function readArray(): JsonNode {
    cursor++;
    skipSpace();
    const items: JsonNode[] = [];
    if (source[cursor] !== ']') {
      while (true) {
        items.push(readValue());
        skipSpace();
        if (source[cursor] !== ',') break;
        cursor++;
      }
    }
    expect(']');
    return { kind: 'array', items };
  }

  function readValue(): JsonNode {
    skipSpace();
    rejectDynamic(cursor);
    switch (source[cursor]) {
      case '{': return readObject();
      case '[': return readArray();
      case '"': return readText();
    }

    for (const keyword of ['true', 'false', 'null'] as const) {
      if (source.startsWith(keyword, cursor)) {
        cursor += keyword.length;
        return keyword === 'null' ? { kind: 'null' } : { kind: 'boolean', value: keyword === 'true' };
      }
    }
    numberPattern.lastIndex = cursor;
    const number = numberPattern.exec(source);
    if (number) {
      cursor = numberPattern.lastIndex;
      if (/[.eE0-9]/.test(source[cursor] ?? '')) fail(cursor, 'Número JSON inválido.');
      return { kind: 'number', raw: number[0] };
    }
    return fail(cursor, 'Esperado um valor JSON.');
  }

  try {
    const value = readValue();
    skipSpace();
    rejectDynamic(cursor);
    if (cursor !== source.length) fail(cursor, 'Conteúdo adicional após o valor JSON.');
    return { ok: true, value };
  } catch (error) {
    if (error instanceof ParseError) return { ok: false, diagnostic: error.diagnostic };
    if (error instanceof RangeError) return { ok: false, diagnostic: locate(source, cursor, 'O documento excede o limite de aninhamento do editor.') };
    throw error;
  }
}

export function writeJson(
  model: JsonNode,
  append: (part: string) => void,
  dynamic: (reference: string) => void,
  pretty: boolean,
): void {
  function line(depth: number): void {
    if (pretty) append('\n' + '  '.repeat(depth));
  }

  function emit(node: JsonNode, depth: number): void {
    switch (node.kind) {
      case 'object':
        append('{');
        node.entries.forEach(({ key, value }, index) => {
          if (index) append(',');
          line(depth + 1);
          append(JSON.stringify(key));
          append(pretty ? ': ' : ':');
          emit(value, depth + 1);
        });
        if (node.entries.length) line(depth);
        append('}');
        break;
      case 'array':
        append('[');
        node.items.forEach((value, index) => {
          if (index) append(',');
          line(depth + 1);
          emit(value, depth + 1);
        });
        if (node.items.length) line(depth);
        append(']');
        break;
      case 'string': append(JSON.stringify(node.value)); break;
      case 'dynamic': dynamic(node.expression); break;
      case 'number': append(node.raw); break;
      case 'boolean': append(node.value ? 'true' : 'false'); break;
      case 'null': append('null'); break;
    }
  }
  emit(model, 0);
}

export function generateJson(model: JsonNode, pretty = true): string {
  const parts: string[] = [];
  writeJson(model, part => parts.push(part), expression => parts.push(JSON.stringify(expression)), pretty);
  return parts.join('');
}
