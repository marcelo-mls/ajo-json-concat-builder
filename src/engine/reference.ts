import type { JsonNode } from './model';

const reference = /^@event\{([^{}\r\n]+)\}/;

export function classifyReference(value: string): 'dynamic' | 'static' | 'incomplete' {
  if (!value.startsWith('@event{')) return 'static';
  const match = reference.exec(value);
  if (!match?.[1].trim()) return 'incomplete';
  return match[0] === value ? 'dynamic' : 'static';
}

export function textNode(value: string): JsonNode {
  return classifyReference(value) === 'dynamic' ? { kind: 'dynamic', expression: value } : { kind: 'string', value };
}

export const incompleteReference = 'Referência @event incompleta ou inválida. Preencha o conteúdo entre as chaves.';
