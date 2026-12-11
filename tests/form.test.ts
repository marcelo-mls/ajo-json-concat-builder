import { expect, it } from 'vitest';
import { generateConcat, parseConcat } from '../src/engine/concat';
import { generateJson, parseJson } from '../src/engine/json';
import { property, setProperty, type JsonObject } from '../src/engine/model';
import { bodyParameterCount } from '../src/engine/payload';
import { textNode } from '../src/engine/reference';
import { addBody, changeParameters, newTextParameter, setComponent } from '../src/formModel';

it('cria body antes dos botões e preserva componentes e propriedades desconhecidos', () => {
  const original = '{"extra":{"precision":9007199254740995},"components":[{"type":"header"},{"type":"button","buttonIndex":4,"parameters":[{"type":"payload","payload":"ok"}]},{"type":"custom","data":true}]}';
  const parsed = parseJson(original);
  if (!parsed.ok || parsed.value.kind !== 'object') throw new Error('Fixture inválida');
  const updated = addBody(parsed.value);
  const components = property(updated, 'components');
  const before = property(parsed.value, 'components');
  if (components?.kind !== 'array' || before?.kind !== 'array') throw new Error('Fixture inválida');
  expect(components.items[0]).toBe(before.items[0]);
  expect(components.items[2]).toBe(before.items[1]);
  expect(components.items[3]).toBe(before.items[2]);
  expect(property(updated, 'extra')).toBe(property(parsed.value, 'extra'));
  expect(addBody(updated)).toBe(updated);
});

it('adiciona, edita, duplica, reposiciona e remove parâmetros no array real', () => {
  const parsed = parseJson('{"components":[{"type":"body","parameters":[{"type":"text","text":"CCA","metadata":true},{"type":"other","field":"preservar"}]},{"type":"button","buttonIndex":2,"parameters":[{"type":"payload","payload":"Trocar plano"}]}]}');
  if (!parsed.ok || parsed.value.kind !== 'object') throw new Error('Fixture inválida');
  const components = property(parsed.value, 'components');
  if (components?.kind !== 'array') throw new Error('Fixture inválida');
  const body = components.items[0] as JsonObject;

  const added = newTextParameter();
  let current = changeParameters(body, { type: 'add', parameter: added });
  expect(property(added, 'text')).toEqual({ kind: 'string', value: '' });
  current = changeParameters(current, { type: 'replace', index: 2, parameter: setProperty(added, 'text', textNode('@event{E.x}')) });
  current = changeParameters(current, { type: 'duplicate', index: 0 });
  current = changeParameters(current, { type: 'move', index: 3, direction: -1 });
  current = changeParameters(current, { type: 'remove', index: 0 });
  const updated = setComponent(parsed.value, 0, current);

  expect(bodyParameterCount(updated)).toBe(3);
  expect(generateJson(current, false)).toBe('{"type":"body","parameters":[{"type":"text","text":"CCA","metadata":true},{"type":"text","text":"@event{E.x}"},{"type":"other","field":"preservar"}]}');
  expect((property(updated, 'components') as typeof components).items[1]).toBe(components.items[1]);
  expect(parseConcat(generateConcat(updated))).toEqual({ ok: true, value: updated });
});
