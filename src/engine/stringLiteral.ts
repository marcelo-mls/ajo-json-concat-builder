export type StringError = (offset: number, message: string) => never;
const escapes = new Set(['"', '\\', '/', 'b', 'f', 'n', 'r', 't']);

// Consume precisely one JSON string. JSON.parse is used only on the validated literal.
export function readString(
  source: string,
  start: number,
  fail: StringError,
  atCharacter?: (offset: number) => void,
): { value: string; end: number } {
  let cursor = start + 1;
  while (cursor < source.length) {
    atCharacter?.(cursor);
    const char = source[cursor++];
    if (char === '"') return { value: JSON.parse(source.slice(start, cursor)), end: cursor };
    if (char === '\\') {
      atCharacter?.(cursor);
      const escape = source[cursor++];
      if (escape === 'u') {
        for (let digit = 0; digit < 4; digit++, cursor++) {
          atCharacter?.(cursor);
          if (!/[0-9a-f]/i.test(source[cursor] ?? '')) fail(cursor, 'Escape Unicode inválido. São esperados quatro dígitos hexadecimais.');
        }
      } else if (!escape || !escapes.has(escape)) {
        fail(escape ? cursor - 1 : cursor, 'Sequência de escape inválida.');
      }
    } else if (char < ' ') {
      fail(cursor - 1, 'Caractere de controle precisa ser escapado na string.');
    }
  }
  return fail(source.length, 'String sem aspas de fechamento.');
}
