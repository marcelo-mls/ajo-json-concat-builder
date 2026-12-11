import { describe, expect, it } from 'vitest';
import { generateConcat, generateConcatTokens, parseConcat, tokenizeConcat } from '../src/engine/concat';
import { generateJson, parseJson } from '../src/engine/json';
import type { Result } from '../src/engine/model';
import { validatePayload } from '../src/engine/payload';
import { exampleJson } from '../src/example';

const unwrap = <T,>(result: Result<T>): T => {
  if (!result.ok) throw new Error(result.diagnostic.message);
  return result.value;
};
const concat = (...tokens: string[]) => 'concat([' + tokens.join(',') + '])';
const staticConcat = (...values: string[]) => concat(...values.map(value => JSON.stringify(value)));

describe('JSON → CONCAT → JSON', () => {
  it.each([
    '{}', '[]', '""', 'false', 'null', '-0', '9.123E+400',
    '{"2": [{}, [], "", true, false, null], "1": 9999999999999999999999999999}',
    '{"unknown":[{"text":"@event{Evento.atributo}"}, "@event{Evento.atributo}"]}',
    JSON.stringify({ text: 'Residencial "Bela Vista", \\ []{}\t\n\r olá 😀 \u0000', ref: 'Exemplo de referência: @event{E.x}', prefix: '@event{E.x} é um exemplo' }),
    '{"raw":"\\ud800","x":"@event{Eventos.\"foo\",😀}"}'.replace('."foo"', '.\\"foo\\"'),
    exampleJson,
  ])('preserva o modelo de %s', source => {
    const model = unwrap(parseJson(source));
    for (const format of ['compact', 'multiline'] as const) {
      const reconstructed = unwrap(parseConcat(generateConcat(model, format)));
      expect(reconstructed).toEqual(model);
      expect(unwrap(parseJson(generateJson(reconstructed)))).toEqual(model);
    }
  });

  it('gera a expressão canônica do exemplo pré-carregado', () => {
    const model = unwrap(parseJson(exampleJson));
    const expected = concat(
      JSON.stringify('{"templateName":"example_template","namespaceId":"example_namespace","attachedBot":"ExampleBot","botNumber":"000000000000","userNumber":"'),
      '@event{unitary_event._tenant.contact.phone}',
      JSON.stringify('","components":[{"type":"body","parameters":[{"type":"text","text":"'),
      '@event{unitary_event._tenant.object.field}',
      JSON.stringify('"},{"type":"text","text":"'),
      '@event{unitary_event._tenant.object.label}',
      JSON.stringify('"}]},{"type":"button","buttonIndex":0,"buttonSubtype":"quick_reply","parameters":[{"type":"payload","payload":"Resposta de exemplo"}]}]}'),
    );
    expect(generateConcat(model)).toBe(expected);
    expect(generateConcatTokens(model).map(token => token.kind)).toEqual([
      'literal', 'expression', 'literal', 'expression', 'literal', 'expression', 'literal',
    ]);
    expect(generateJson(model)).toBe(exampleJson);
    expect(validatePayload(model)).toEqual([]);
  });

  it('agrupa JSON estático em um único literal', () => {
    expect(generateConcat(unwrap(parseJson('{ "components": [] }')))).toBe('concat(["{\\"components\\":[]}"])');
  });

  it.each(['{"x":"@event{"}', '["@event{  }"]', '["@event{a{b}}"]', '{"x":"@event{a\\nb}"}'])(
    'diagnostica uma referência incompleta em %s', source => {
      expect(parseJson(source)).toMatchObject({ ok: false, diagnostic: { category: 'syntax', message: expect.stringContaining('@event') } });
    },
  );

  it('diagnostica chaves duplicadas após decodificação', () => {
    expect(parseJson('{\r\n  "x": 1,\r\n  "\\u0078": 2\r\n}')).toMatchObject({
      ok: false, diagnostic: { category: 'syntax', line: 3, column: 3, message: expect.stringContaining('duplicada') },
    });
  });

  it.each(['01', '[1e]', '[1,]', '{ "x" : 1, }', 'true false', '"abc', '"\\q"', '"\\u0xyz"'])(
    'rejeita JSON inválido %s', source => expect(parseJson(source).ok).toBe(false),
  );
});

describe('CONCAT → JSON → CONCAT', () => {
  it.each([
    '#{ExperiencePlatform.ProfileFieldGroup.profile.personalEmail.address}',
    "@event{Clima.precipitacao.'3h'}",
    '#{Clima.Agora.chuva."acumulado } em mm"}',
    String.raw`@event{Pedido.status, defaultValue: "Sem \"status\" }"}`,
    "@event{Pedido.identityMap.entry('Email').first().id}",
    "#{ExperiencePlatform.Grupo.assinantes.entry('clube').firstEntryKey()}",
    '#{ExperiencePlatform.Grupo.assinantes.keys()}',
    '#{ExperiencePlatform.Grupo.filas.at(1).codigo}',
    '#{ExperiencePlatform.Grupo.horario, defaultValue: (now())}',
    '@action{BuscarPedido.response.status, defaultValue: @event{Pedido.status}}',
    '@action{BuscarPedido.response.itens.all(\n  currentActionField.status == "confirmado"\n)}',
    '#{Weather.main.temperature, params: {\n  location: #{GPS.main.coordinates, params: {city: @event{Profile.address.city}}}\n}}',
  ])('preserva a referência %s nos dois editores', expression => {
    const json = JSON.stringify(expression);
    const model = { kind: 'dynamic', expression };
    const source = concat(JSON.stringify('"'), expression, JSON.stringify('"'));

    expect(unwrap(parseJson(json))).toEqual(model);
    expect(unwrap(tokenizeConcat(source)).map(({ value }) => value)).toEqual(['"', expression, '"']);
    expect(generateJson(unwrap(parseConcat(source)))).toBe(json);
    expect(generateConcat(unwrap(parseJson(json)))).toBe(source);
  });

  it.each([
    '#{Weather.main.temperature, params: {city: @event{Profile.city}}',
    '#{Weather.main.temperature, params: {city: @event{Profile.city})}}',
    '@action{Consultar.response.status, defaultValue: "não encontrado}',
    '#{   }',
  ])('sinaliza a referência incompleta ou inválida %s', expression => {
    const invalid = { ok: false, diagnostic: { category: 'syntax', message: expect.stringContaining('Referência dinâmica') } };
    expect(parseJson(JSON.stringify(expression))).toMatchObject(invalid);
    expect(parseConcat(concat(JSON.stringify('"'), expression, JSON.stringify('"')))).toMatchObject(invalid);
  });

  it('mantém referências com texto ao redor como literais', () => {
    const values = ['Temperatura de #{Clima.Agora.temperatura}', '@action{Busca.status} (exemplo)'];
    const model = unwrap(parseJson(JSON.stringify(values)));
    expect(generateConcatTokens(model)).toEqual([{ kind: 'literal', value: JSON.stringify(values) }]);
    expect(parseConcat(staticConcat(JSON.stringify(values)))).toEqual({ ok: true, value: model });
    expect(parseConcat(staticConcat(JSON.stringify('#{Clima.Agora.temperatura}'))))
      .toMatchObject({ ok: false, diagnostic: { category: 'unsupported' } });
  });

  it('aceita espaços, literais consecutivos e vazios, incluindo escapes partidos', () => {
    const source = '  concat (\r\n  [ ' + [
      '{"x":"C:', '\\\\', 'pasta, \\"Olá\\" 😀","literal":"\\u00', 'E1"}', '',
    ].map(value => JSON.stringify(value)).join(',\r\n') + '\r\n] ) ';
    const model = unwrap(parseConcat(source));
    expect(generateJson(model)).toBe(JSON.stringify({ x: 'C:\\pasta, "Olá" 😀', literal: 'á' }, null, 2));
    expect(unwrap(parseConcat(generateConcat(model)))).toEqual(model);
  });

  it('rastreia ocorrências dinâmicas sem confundir sequências parecidas com marcadores', () => {
    const source = concat(
      JSON.stringify('["\\u005f_AJO_DYNAMIC_0__", "\\u0000", "__AJO_DYNAMIC_0__", "'),
      '@event{E.x, y}',
      JSON.stringify('", "'),
      '@event{E.x, y}',
      JSON.stringify('"]'),
    );
    const model = unwrap(parseConcat(source));
    expect(model).toEqual({
      kind: 'array', items: [
        { kind: 'string', value: '__AJO_DYNAMIC_0__' },
        { kind: 'string', value: '\u0000' },
        { kind: 'string', value: '__AJO_DYNAMIC_0__' },
        { kind: 'dynamic', expression: '@event{E.x, y}' },
        { kind: 'dynamic', expression: '@event{E.x, y}' },
      ],
    });
    expect(unwrap(parseConcat(generateConcat(unwrap(parseJson(generateJson(model))), 'multiline')))).toEqual(model);
  });

  it.each([
    [concat('string(@event{E.x})'), 'unsupported'],
    [concat('"{" + "}"'), 'unsupported'],
    [concat(JSON.stringify('{"x":"Olá '), '@event{E.x}', JSON.stringify('!"}')), 'unsupported'],
    [concat(JSON.stringify('"'), '@event{E.x}', '@event{E.y}', JSON.stringify('"')), 'unsupported'],
    [concat(JSON.stringify('{"'), '@event{E.x}', JSON.stringify('":42}')), 'unsupported'],
    [concat(JSON.stringify('{"x":'), '@event{E.x}', JSON.stringify('}')), 'unsupported'],
    [concat(JSON.stringify('"\\'), '@event{E.x}', JSON.stringify('"')), 'unsupported'],
    [staticConcat('{"x":"@event{E.x}"}'), 'unsupported'],
    [staticConcat('{"x":"\\u0040event{E.x}"}'), 'unsupported'],
    [staticConcat('{"x":"@event{"}'), 'unsupported'],
    [staticConcat('{"x":1,"x":2}'), 'syntax'],
    [staticConcat('{"x": }'), 'syntax'],
    [concat('@event{E.x'), 'syntax'],
    [concat('@event{   }'), 'syntax'],
    ['concat(["{}"]', 'syntax'],
    ['concat(["{}"]) extra', 'syntax'],
    ['concat(["\\uozzz"])', 'syntax'],
    ['concat(["{}",])', 'syntax'],
    ['concat([])', 'syntax'],
  ])('diagnostica %s como %s', (source, category) => {
    expect(parseConcat(source)).toMatchObject({ ok: false, diagnostic: { category, line: 1, column: expect.any(Number) } });
  });

  it('aponta a posição CONCAT real quando a referência está fora de um valor string', () => {
    const source = 'concat([\n  "{\\"x\\":",\n  @event{E.x},\n  "}"\n])';
    expect(parseConcat(source)).toMatchObject({ ok: false, diagnostic: { category: 'unsupported', line: 3, column: 3 } });
  });

  it('distingue conteúdo decodificado de sintaxe externa', () => {
    expect(unwrap(tokenizeConcat(concat(JSON.stringify('{"x":"Oi, \\"Olá\\""}'))))[0].value).toBe('{"x":"Oi, \\"Olá\\""}');
  });

  it('preserva chaves literais com a forma de uma referência', () => {
    const model = unwrap(parseConcat(staticConcat('{"@event{E.x}":"estático"}')));
    expect(unwrap(parseJson(generateJson(model)))).toEqual(model);
  });
});

describe('avisos estruturais', () => {
  it('distingue campos faltantes, tipos incompatíveis e valores vazios', () => {
    const model = unwrap(parseJson('{"templateName":"","components":[{"type":"body","parameters":{}},{"type":"button","buttonIndex":-1.5,"buttonSubtype":"quick_reply"}]}'));
    expect(validatePayload(model).map(warning => warning.path)).toEqual(expect.arrayContaining([
      'templateName', 'namespaceId', 'components[0].parameters', 'components[1].buttonIndex', 'components[1].parameters',
    ]));
  });

  it('aceita JSON genérico, inclusive objetos e arrays sem campos de template', () => {
    expect(validatePayload(unwrap(parseJson('{"custom":["text", false, 42]}')))).toEqual([]);
    expect(validatePayload(unwrap(parseJson('[1, 2, 3]')))).toEqual([]);
  });
});
