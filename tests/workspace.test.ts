import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateConcat, parseConcat } from '../src/engine/concat';
import { parseJson } from '../src/engine/json';
import { exampleJson } from '../src/example';
import { createWorkspace, dirtySources, restoreWorkspace, snapshotWorkspace } from '../src/workspace';

afterEach(() => vi.useRealTimers());

describe('workspace', () => {
  it('preserva os editores quando um literal salvo passa a coincidir com uma referência dinâmica', () => {
    const json = JSON.stringify({ temperatura: '#{Clima.Agora.temperatura}' });
    const concat = 'concat([' + JSON.stringify(json) + '])';
    const restored = restoreWorkspace({
      json, concat, jsonDirty: false, concatDirty: false, lastValidConcat: '', format: 'compact',
    });

    expect(restored.json.text).toBe(json);
    expect(restored.concat.text).toBe(concat);
    expect(dirtySources(restored)).toEqual(['json', 'concat']);
    expect(restored.concat.diagnostic?.category).toBe('unsupported');
    expect(createWorkspace(restored).send({ type: 'resolve', source: 'json' }).concat.text)
      .toContain(',#{Clima.Agora.temperatura},');
  });

  it('processa a edição salva antes de terminar o debounce ao reabrir', () => {
    vi.useFakeTimers();
    const workspace = createWorkspace('{}');
    workspace.send({ type: 'edit', source: 'json', text: '{"n":9007199254740993}' });

    const restored = restoreWorkspace(snapshotWorkspace(workspace.getSnapshot()));
    expect(restored?.json.text).toBe('{"n":9007199254740993}');
    expect(restored?.concat.text).toContain('\\"n\\":9007199254740993');
    expect(restored?.pending).toBeNull();
  });

  it('recupera o último modelo válido quando os dois editores tinham rascunhos concorrentes', () => {
    vi.useFakeTimers();
    const workspace = createWorkspace('{"base":true}');
    const original = workspace.getSnapshot();
    workspace.send({ type: 'edit', source: 'json', text: '{' });
    workspace.send({ type: 'edit', source: 'concat', text: 'concat(["[false]"])' });

    const restored = restoreWorkspace(snapshotWorkspace(workspace.getSnapshot()))!;
    expect(restored.model).toEqual(original.model);
    expect(dirtySources(restored)).toEqual(['json', 'concat']);
    expect(restored.json.text).toBe('{');
    expect(restored.json.diagnostic?.category).toBe('syntax');
    expect(restored.concat.text).toBe('concat(["[false]"])');
    expect(restored.concat.diagnostic).toBeNull();
  });

  it('converte somente a revisão recente com debounce e mantém o texto de origem', () => {
    vi.useFakeTimers();
    const workspace = createWorkspace('{}');
    workspace.send({ type: 'edit', source: 'json', text: '{' });
    const outdated = workspace.getSnapshot().revision;
    vi.advanceTimersByTime(125);
    workspace.send({ type: 'edit', source: 'json', text: '{ "x" : 1 }' });
    workspace.send({ type: 'process', revision: outdated });
    vi.advanceTimersByTime(249);
    expect(workspace.getSnapshot().concat.text).toBe('concat([\n  "{}"\n])');
    vi.advanceTimersByTime(1);
    const state = workspace.getSnapshot();
    expect(state.json.text).toBe('{ "x" : 1 }');
    expect(state.concat.text).toContain('\\"x\\":1');
    expect(dirtySources(state)).toEqual([]);
    expect(state.pending).toBe(null);
  });

  it('converte CONCAT colado e preserva seu texto ao formatar JSON', () => {
    const workspace = createWorkspace();
    const source = '  concat ( ["{\\"a\\":1}"] ) ';
    workspace.send({ type: 'edit', source: 'concat', text: source });
    const state = workspace.flush();
    expect(state.json.text).toBe('{\n  "a": 1\n}');
    expect(state.concat.text).toBe(source);
    expect(workspace.send({ type: 'prettify' }).concat.text).toBe(source);
    expect(parseConcat(state.concat.text)).toEqual(parseJson(state.json.text));
  });

  it('preserva o último resultado válido durante erro transitório e se recupera', () => {
    const workspace = createWorkspace(exampleJson);
    const original = workspace.getSnapshot();
    workspace.send({ type: 'edit', source: 'json', text: '{"x":' });
    const invalid = workspace.flush();
    expect(invalid.model).toBe(original.model);
    expect(invalid.concat.text).toBe(original.concat.text);
    expect(invalid.json.diagnostic?.category).toBe('syntax');
    workspace.send({ type: 'edit', source: 'json', text: '{"x": true}' });
    const recovered = workspace.flush();
    expect(recovered.json.diagnostic).toBe(null);
    expect(recovered.concat.text).toContain('\\"x\\":true');
  });

  it('preserva rascunhos até a escolha explícita de uma versão válida', () => {
    const workspace = createWorkspace('{}');
    workspace.send({ type: 'edit', source: 'json', text: '{' });
    workspace.flush();
    workspace.send({ type: 'edit', source: 'concat', text: 'concat(["[1]"])' });
    const conflict = workspace.flush();
    expect(dirtySources(conflict)).toEqual(['json', 'concat']);
    expect(conflict.json.text).toBe('{');
    expect(conflict.concat.text).toBe('concat(["[1]"])');
    expect(workspace.send({ type: 'resolve', source: 'json' }).concat).toEqual(conflict.concat);
    const result = workspace.send({ type: 'resolve', source: 'concat' });
    expect(dirtySources(result)).toEqual([]);
    expect(result.json.text).toBe('[\n  1\n]');
  });

  it('conserva edições simultâneas ainda pendentes', () => {
    const workspace = createWorkspace('{}');
    workspace.send({ type: 'edit', source: 'json', text: '[1]' });
    workspace.send({ type: 'edit', source: 'concat', text: 'concat(["[2]"])' });
    expect(dirtySources(workspace.flush())).toEqual(['json', 'concat']);
    expect(workspace.send({ type: 'resolve', source: 'json' }).concat.text).toContain('[1]');
  });

  it('preserva rascunho do formulário com referência incompleta e recupera sincronização', () => {
    const workspace = createWorkspace('{}');
    const pending = workspace.send({ type: 'form', model: { kind: 'string', value: '@event{' } });
    expect(pending.formError?.message).toContain('@event');
    expect(pending.json.text).toBe('{}');
    const synchronized = workspace.send({ type: 'form', model: { kind: 'dynamic', expression: '@event{E.x}' } });
    expect(synchronized.concat.text).toBe(generateConcat(synchronized.model!, 'multiline'));
    expect(synchronized.json.text).toBe('"@event{E.x}"');
    expect(synchronized.formDraft).toBe(null);
  });

  it('limpar revoga revisão pendente e elimina diagnósticos', () => {
    vi.useFakeTimers();
    const workspace = createWorkspace(exampleJson);
    workspace.send({ type: 'edit', source: 'concat', text: 'concat(' });
    workspace.send({ type: 'load', json: '' });
    vi.runAllTimers();
    expect(workspace.getSnapshot()).toMatchObject({ json: { text: '' }, concat: { text: '' }, model: null, pending: null });
  });
});
