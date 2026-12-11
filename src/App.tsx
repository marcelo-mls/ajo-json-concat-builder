import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react';
import { CodeEditor } from './CodeEditor';
import { Documentation } from './Documentation';
import { exampleJson } from './example';
import { bodyParameterCount, validatePayload } from './engine/payload';
import type { ConcatToken } from './engine/model';
import { simulateConcat, type SimulationResult } from './engine/simulation';
import { Icon } from './Icons';
import { PayloadForm } from './PayloadForm';
import { createWorkspace, dirtySources, type EditorSide, type Source, type Workspace } from './workspace';
import { loadSavedWorkspace, saveWorkspace } from './workspaceStorage';

const editorName = { json: 'JSON', concat: 'CONCAT', form: 'Formulário' };
const themeInitial = () => matchMedia('(prefers-color-scheme: dark)').matches;

async function copyText(text: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Clipboard access can be restricted by the embedding page.
    }
  }
  const focused = document.activeElement;
  const input = document.createElement('textarea');
  input.value = text;
  input.style.cssText = 'position:fixed;left:-10000px;top:0';
  document.body.append(input);
  input.select();
  try {
    if (!document.execCommand('copy')) throw new Error('Clipboard indisponível');
  } finally {
    input.remove();
    if (focused instanceof HTMLElement) focused.focus();
  }
}

function editorStatus(state: Workspace, side: EditorSide): { label: string; tone: string; detail?: string } {
  const draft = state[side];
  const sources = dirtySources(state);
  if (state.pending?.source === side) return { label: 'Processando…', tone: 'pending' };
  if (draft.diagnostic) {
    const unsupported = draft.diagnostic.category === 'unsupported';
    const { line, column, message } = draft.diagnostic;
    return {
      label: (unsupported ? 'Construção não suportada' : editorName[side] + ' inválido')
        + (line ? ' · linha ' + line + ', coluna ' + column : ''),
      tone: unsupported ? 'warning' : 'error',
      detail: message,
    };
  }
  if (draft.dirty) return { label: 'Rascunho preservado', tone: 'warning' };
  if (sources.length) return { label: state.model ? 'Exibindo última versão válida.' : 'Aguardando uma versão válida.', tone: 'warning' };
  if (!state.model) return { label: 'Editor vazio', tone: 'neutral' };
  return { label: side === 'json' ? 'JSON válido' : 'CONCAT sincronizado', tone: 'success' };
}

function Simulation({ tokens, onClose }: { tokens: ConcatToken[]; onClose: () => void }) {
  const refs = [...new Set(tokens.filter(token => token.kind === 'expression').map(token => token.value))];
  const dialog = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [result, setResult] = useState<SimulationResult | null>(null);
  useLayoutEffect(() => { dialog.current?.showModal(); }, []);

  return <dialog className="simulator" ref={dialog} onClose={onClose}>
    <div className="dialog-header">
      <h2>Simular valores</h2>
      <button className="icon-button" aria-label="Fechar simulador" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
    </div>
    <p>Os valores de teste entram diretamente na concatenação, com os caracteres que você digitar.</p>
    <form onSubmit={event => { event.preventDefault(); setResult(simulateConcat(tokens, values)); }}>
      {refs.map(reference => <label key={reference} className="simulation-field">
        <span>{reference}</span>
        <textarea rows={2} value={values[reference] ?? ''} onChange={event => {
          const value = event.currentTarget.value;
          setValues(previous => ({ ...previous, [reference]: value }));
          setResult(null);
        }} />
      </label>)}
      <button className="button primary" type="submit">Concatenar</button>
    </form>
    {result && <div className="simulation-result">
      <p className={result.diagnostic ? 'diagnostic error' : 'diagnostic success'} role="status">
        {result.diagnostic
          ? 'JSON inválido · linha ' + result.diagnostic.line + ', coluna ' + result.diagnostic.column + '. ' + result.diagnostic.message
          : 'JSON válido na simulação local.'}
      </p>
      <pre aria-label="Resultado da simulação">{result.text}</pre>
    </div>}
  </dialog>;
}

export function App() {
  const [workspace] = useState(() => createWorkspace(loadSavedWorkspace() ?? exampleJson));
  const state = useSyncExternalStore(workspace.subscribe, workspace.getSnapshot);
  const [storageError, setStorageError] = useState('');
  const [mode, setMode] = useState<'json' | 'form'>('json');
  const [editorVersion, setEditorVersion] = useState(0);
  const [dark, setDark] = useState(themeInitial);
  const [wrap, setWrap] = useState(true);
  const [split, setSplit] = useState(50);
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState<EditorSide>();
  const [simulation, setSimulation] = useState<ConcatToken[] | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout>>();
  const workspaceElement = useRef<HTMLDivElement>(null);
  const sources = dirtySources(state);
  const conflict = sources.length > 1;
  const formModel = state.formDraft ?? state.model;
  const warnings = useMemo(() => state.model ? validatePayload(state.model) : [], [state.model]);
  const referenceCount = state.tokens.filter(token => token.kind === 'expression').length;
  const parameterCount = state.model ? bodyParameterCount(state.model) : 0;
  const jsonState = editorStatus(state, 'json');
  const concatState = editorStatus(state, 'concat');

  useLayoutEffect(() => workspace.subscribe(() => {
    setStorageError(saveWorkspace(workspace.getSnapshot()) ? '' : 'O navegador não conseguiu salvar o workspace.');
  }), [workspace]);

  let globalStatus = 'Workspace vazio';
  let globalTone = 'neutral';
  if (conflict) { globalStatus = 'Rascunhos em conflito'; globalTone = 'warning'; }
  else if (state.pending) { globalStatus = 'Processando…'; globalTone = 'pending'; }
  else if (sources.length) {
    const issue = state.json.diagnostic ?? state.concat.diagnostic ?? state.formError;
    globalStatus = issue?.category === 'unsupported' ? 'Construção não suportada' : 'Revisão inválida';
    globalTone = issue?.category === 'unsupported' ? 'warning' : 'error';
  } else if (state.model) { globalStatus = 'Sincronizado'; globalTone = 'success'; }

  function replaceWorkspace(json: string) {
    setNotice('');
    setCopied(undefined);
    setMode('json');
    setEditorVersion(version => version + 1);
    workspace.send({ type: 'load', json });
  }

  function edit(side: EditorSide, text: string) {
    setNotice('');
    setCopied(undefined);
    workspace.send({ type: 'edit', source: side, text });
  }

  function showForm() {
    const current = workspace.flush();
    if (current.formDraft || (current.model && !dirtySources(current).length)) {
      setNotice('');
      setMode('form');
    } else {
      setNotice(current.model || dirtySources(current).length
        ? 'Resolva o rascunho atual para abrir o formulário.'
        : 'Digite um JSON ou preencha com o exemplo para abrir o formulário.');
    }
  }

  function showJson() {
    workspace.flush();
    workspace.send({ type: 'prettify' });
    setMode('json');
    setNotice('');
  }

  function operate(action: Parameters<typeof workspace.send>[0], message: string) {
    const current = workspace.flush();
    if (!current.model || dirtySources(current).length) {
      setNotice(message);
      return;
    }
    setNotice('');
    workspace.send(action);
  }

  async function copy(side: EditorSide) {
    const current = workspace.flush();
    if (!current.model || dirtySources(current).length) {
      setNotice(current.model || dirtySources(current).length
        ? 'Corrija o rascunho para copiar a versão sincronizada.'
        : 'Adicione conteúdo antes de copiar.');
      return;
    }

    setNotice('');
    try {
      await copyText(current[side].text);
      setCopied(side);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(undefined), 1800);
    } catch {
      setNotice('O navegador bloqueou o acesso à área de transferência.');
    }
  }

  function resolve(source: Source) {
    setNotice('');
    const next = workspace.send({ type: 'resolve', source });
    if (dirtySources(next).length && source === 'json') setMode('json');
    if (dirtySources(next).length && source === 'form') setMode('form');
  }

  function resize(event: PointerEvent<HTMLDivElement>) {
    const rect = workspaceElement.current?.getBoundingClientRect();
    if (!rect) return;
    setSplit(Math.max(30, Math.min(70, (event.clientX - rect.left) / rect.width * 100)));
  }

  function resizeKey(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    setSplit(value => event.key === 'Home' ? 30 : event.key === 'End' ? 70
      : Math.max(30, Math.min(70, value + (event.key === 'ArrowLeft' ? -2 : 2))));
  }

  function copyButton(side: EditorSide) {
    return <button className={'button copy-button' + (copied === side ? ' copied' : '')}
      aria-label={copied === side ? editorName[side] + ' copiado' : 'Copiar ' + editorName[side]}
      title={'Copiar ' + editorName[side]} onClick={() => { void copy(side); }}>
      <Icon name={copied === side ? 'check' : 'copy'} /> <span>{copied === side ? 'Copiado' : 'Copiar'}</span>
    </button>;
  }

  return (
    <div className="app" data-theme={dark ? 'dark' : 'light'}>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-icon" aria-hidden="true">{'{ }'}</span>
            <h1>AJO | API Payload Builder</h1>
          </div>
          <div className="global-status" role="status" data-tone={globalTone}><span className="dot" />{globalStatus}</div>
          <div className="header-actions">
            <button className="button example-button" onClick={() => replaceWorkspace(exampleJson)}>
              <Icon name="example" /> <span>Preencher com exemplo</span>
            </button>
            <button className="button" aria-label="Limpar workspace" onClick={() => replaceWorkspace('')} title="Limpar workspace">
              <Icon name="trash" /> <span>Limpar</span>
            </button>
            <Documentation />
            <button className="icon-button theme-button" aria-label={dark ? 'Usar tema claro' : 'Usar tema escuro'}
              title={dark ? 'Tema claro' : 'Tema escuro'} onClick={() => setDark(!dark)}>
              <Icon name={dark ? 'sun' : 'moon'} size={17} />
            </button>
          </div>
        </div>
      </header>

      <main className="shell">
        {storageError && <div className="message-bar storage-error" role="status">
          <Icon name="warning" /> {storageError}
        </div>}
        {conflict && <div className="message-bar conflict-bar">
          <Icon name="warning" />
          <span>Escolha qual rascunho deve atualizar o workspace.</span>
          <div className="message-actions">{sources.map(source => <button className="button" key={source} onClick={() => resolve(source)}>
            Usar {editorName[source]}
          </button>)}</div>
        </div>}

        <div className="workspace" ref={workspaceElement} style={{ gridTemplateColumns: 'minmax(0, ' + split + 'fr) 12px minmax(0, ' + (100 - split) + 'fr)' }}>
          <section className="pane" aria-label="JSON e formulário">
            <div className="pane-toolbar">
              <div className="segmented" aria-label="Visualização do payload">
                <button className={mode === 'json' ? 'selected' : ''} aria-pressed={mode === 'json'} onClick={() => { if (mode !== 'json') showJson(); }}>JSON</button>
                <button className={mode === 'form' ? 'selected' : ''} aria-pressed={mode === 'form'} onClick={showForm}>Formulário</button>
              </div>
              <div className="pane-actions" hidden={mode !== 'json'}>
                <button className="button prettify" aria-label="Prettify" title="Formatar JSON com 2 espaços"
                  onClick={() => operate({ type: 'prettify' }, 'Adicione um JSON válido e sincronizado para formatar.')}>
                  <Icon name="format" /> <span>Prettify</span>
                </button>
                {copyButton('json')}
              </div>
            </div>
            <div className="pane-body" hidden={mode !== 'json'}>
              <CodeEditor key={editorVersion} side="json" text={state.json.text} wrap diagnostic={state.json.diagnostic} onChange={text => edit('json', text)} />
            </div>
            {mode === 'form' && <div className="pane-body">
              {formModel ? <PayloadForm model={formModel} onChange={model => {
                setNotice('');
                workspace.send({ type: 'form', model });
              }} onShowJson={showJson} disabled={!state.formDraft && (state.json.dirty || state.concat.dirty)} error={state.formError} />
                : <div className="form-empty">Adicione um JSON válido para editar o formulário.</div>}
            </div>}
            <div className="pane-footer">
              <div className="status-row">
                <span className="status-chip" data-tone={state.formError && mode === 'form' ? 'error' : jsonState.tone}>
                  <span className="dot" />{mode === 'form' && state.formError ? 'Formulário inválido' : jsonState.label}
                </span>
                {!sources.length && parameterCount > 0 && <span className="count">{parameterCount} {parameterCount === 1 ? 'parâmetro' : 'parâmetros'} no body</span>}
              </div>
              {jsonState.detail && mode === 'json' && <p className="diagnostic" data-tone={jsonState.tone}>{jsonState.detail}</p>}
            </div>
          </section>
          <div className="splitter" role="separator" aria-label="Redimensionar painéis" aria-orientation="vertical"
            aria-valuemin={30} aria-valuemax={70} aria-valuenow={Math.round(split)} tabIndex={0} onKeyDown={resizeKey}
            onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); resize(event); }}
            onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) resize(event); }}><span /></div>
          <section className="pane" aria-label="Expressão CONCAT">
            <div className="pane-toolbar concat-toolbar">
              <h2><span className="function-mark" aria-hidden="true">ƒ</span> CONCAT</h2>
              <div className="pane-actions">
                <div className="segmented format-toggle" aria-label="Formato do CONCAT">
                  <button className={state.format === 'compact' ? 'selected' : ''} aria-pressed={state.format === 'compact'}
                    onClick={() => operate({ type: 'format', format: 'compact' }, 'Adicione um CONCAT válido e sincronizado para formatar.')}>Compacto</button>
                  <button className={state.format === 'multiline' ? 'selected' : ''} aria-pressed={state.format === 'multiline'}
                    onClick={() => operate({ type: 'format', format: 'multiline' }, 'Adicione um CONCAT válido e sincronizado para formatar.')}>Multilinha</button>
                </div>
                <button className="icon-button" aria-label="Quebra visual de linhas" aria-pressed={wrap} title="Quebra visual de linhas" onClick={() => setWrap(!wrap)}><Icon name="wrap" /></button>
                {copyButton('concat')}
              </div>
            </div>
            <div className="pane-body">
              <CodeEditor key={editorVersion} side="concat" text={state.concat.text} wrap={wrap} diagnostic={state.concat.diagnostic} onChange={text => edit('concat', text)} />
            </div>
            <div className="pane-footer">
              <div className="status-row">
                <span className="status-chip" data-tone={concatState.tone}><span className="dot" />{concatState.label}</span>
                {!sources.length && state.model && <span className="count">
                  {state.tokens.length} {state.tokens.length === 1 ? 'elemento' : 'elementos'} · {referenceCount} {referenceCount === 1 ? 'referência dinâmica' : 'referências dinâmicas'}
                </span>}
              </div>
              {concatState.detail && <p className="diagnostic" data-tone={concatState.tone}>{concatState.detail}</p>}
            </div>
          </section>
        </div>

        {(notice || (sources.length === 1 && !state.pending)) && <div className="message-bar draft-bar" role="status">
          <Icon name="info" />
          <span>{notice || 'O rascunho atual está preservado.'}</span>
          {sources.length === 1 && !state.pending && <button className="text-button" onClick={() => {
            setNotice('');
            workspace.send({ type: 'discard' });
          }}>Descartar rascunho</button>}
          {notice && <button className="icon-button tiny" aria-label="Fechar aviso" onClick={() => setNotice('')}><Icon name="close" size={15} /></button>}
        </div>}

        {!sources.length && warnings.length > 0 && <details className="warnings">
          <summary><Icon name="warning" /> {warnings.length} {warnings.length === 1 ? 'aviso de estrutura' : 'avisos de estrutura'}</summary>
          <ul>{warnings.map(({ path, message }) => <li key={path + message}><code>{path}</code> <span>{message}</span></li>)}</ul>
        </details>}

        {referenceCount > 0 && <div className="runtime-note">
          <Icon name="info" size={17} />
          <p>Aspas, barras invertidas e quebras de linha em valores dinâmicos podem invalidar o JSON em execução.</p>
          <button className="text-button" onClick={() => {
            const current = workspace.flush();
            if (dirtySources(current).length) setNotice('Resolva o rascunho antes de simular.');
            else setSimulation(current.tokens);
          }}>Simular valores <Icon name="arrow" size={15} /></button>
        </div>}
      </main>
      {simulation && <Simulation tokens={simulation} onClose={() => setSimulation(null)} />}
    </div>
  );
}
