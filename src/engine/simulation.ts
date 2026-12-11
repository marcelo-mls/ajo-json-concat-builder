import { parseJson } from './json';
import type { ConcatToken, Diagnostic } from './model';

export type SimulationResult = { text: string; diagnostic?: Diagnostic };

export function simulateConcat(tokens: readonly ConcatToken[], values: Readonly<Record<string, string>>): SimulationResult {
  const text = tokens.map(token => token.kind === 'literal' ? token.value : values[token.value] ?? '').join('');
  const parsed = parseJson(text, { literalReferences: true });
  return parsed.ok ? { text } : { text, diagnostic: parsed.diagnostic };
}
