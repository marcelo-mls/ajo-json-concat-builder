import { useLayoutEffect, useRef } from 'react';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { json } from '@codemirror/lang-json';
import { bracketMatching, HighlightStyle, indentOnInput, indentUnit, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { Annotation, Compartment, EditorState, StateEffect, StateField, Transaction } from '@codemirror/state';
import { Decoration, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, placeholder } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import type { Diagnostic } from './engine/model';
import { scanReference, type ReferenceContinuation } from './engine/reference';
import type { EditorSide } from './workspace';

const externalChange = Annotation.define<boolean>();
const showError = StateEffect.define<Diagnostic | null>();
const underline = Decoration.mark({ class: 'cm-builder-error' });

const diagnosticMark = StateField.define({
  create: () => Decoration.none,
  update(marks, transaction) {
    marks = marks.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(showError)) continue;
      const issue = effect.value;
      const length = transaction.state.doc.length;
      const from = Math.min(issue?.offset ?? length, Math.max(0, length - 1));
      const to = Math.min(length, Math.max(from + 1, issue?.end ?? 0));
      marks = issue && from < to ? Decoration.set([underline.range(from, to)]) : Decoration.none;
    }
    return marks;
  },
  provide: field => EditorView.decorations.from(field),
});

const concatLanguage = StreamLanguage.define({
  startState: () => ({ inString: false, reference: undefined as ReferenceContinuation | undefined }),
  languageData: { closeBrackets: { brackets: ['(', '[', '{', '"'] } },
  token(stream, state) {
    if (state.inString) {
      if (stream.match(/\\(?:u[0-9a-fA-F]{0,4}|.)?/)) return 'escape';
      if (stream.eat('"')) {
        state.inString = false;
        return 'string';
      }
      stream.eatWhile(/[^"\\]/);
      return 'string';
    }
    if (stream.eatSpace()) return null;
    const reference = state.reference
      ? scanReference('\n' + stream.string, 0, state.reference)
      : scanReference(stream.string, stream.pos);
    if (reference) {
      const end = reference.end - (state.reference ? 1 : 0);
      state.reference = reference.kind === 'unfinished' ? reference.continuation : undefined;
      if (end > stream.pos) {
        stream.pos = end;
        return 'variableName';
      }
    }
    if (stream.match(/\bconcat\b/)) return 'keyword';
    if (stream.eat('"')) {
      state.inString = true;
      return 'string';
    }
    stream.next();
    return 'punctuation';
  },
});

const colors = HighlightStyle.define([
  { tag: tags.propertyName, color: 'var(--code-key)' },
  { tag: tags.string, color: 'var(--code-string)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--code-number)' },
  { tag: tags.keyword, color: 'var(--code-function)', fontWeight: '600' },
  { tag: tags.variableName, color: 'var(--code-reference)', fontWeight: '500' },
  { tag: tags.escape, color: 'var(--code-escape)' },
  { tag: tags.punctuation, color: 'var(--code-punctuation)' },
]);

const editorTheme = EditorView.theme({
  '&': { height: '100%' },
  '.cm-scroller': { overflow: 'auto' },
  '.cm-content, .cm-gutter': { minHeight: '100%' },
});

type Props = {
  side: EditorSide;
  text: string;
  wrap: boolean;
  diagnostic: Diagnostic | null;
  onChange: (value: string) => void;
};

export function CodeEditor({ side, text, wrap, diagnostic, onChange }: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const wrapping = useRef(new Compartment());
  const change = useRef(onChange);
  change.current = onChange;

  useLayoutEffect(() => {
    if (!mount.current) return;
    const label = side === 'json' ? 'Editor JSON' : 'Editor CONCAT';
    const editor = new EditorView({
      parent: mount.current,
      state: EditorState.create({
        doc: text,
        extensions: [
          history(), lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(),
          bracketMatching(), closeBrackets(), indentOnInput(), indentUnit.of('  '),
          keymap.of([...closeBracketsKeymap, ...historyKeymap, ...defaultKeymap, indentWithTab]),
          side === 'json' ? json() : concatLanguage,
          syntaxHighlighting(colors), diagnosticMark, editorTheme,
          wrapping.current.of(wrap ? EditorView.lineWrapping : []),
          placeholder(side === 'json' ? 'Digite ou cole um JSON…' : 'Digite ou cole um concat([...])…'),
          EditorView.contentAttributes.of({ 'aria-label': label, spellcheck: 'false', autocapitalize: 'off' }),
          EditorView.updateListener.of(update => {
            if (update.docChanged && update.transactions.some(transaction => !transaction.annotation(externalChange))) {
              change.current(update.state.doc.toString());
            }
          }),
        ],
      }),
    });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
    };
  }, [side]);

  useLayoutEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const current = editor.state.doc.toString();
    if (current === text) return;

    // Leave unchanged ranges intact so selection and editor history can be mapped.
    let from = 0;
    while (from < text.length && from < current.length && text[from] === current[from]) from++;
    let oldEnd = current.length;
    let newEnd = text.length;
    while (oldEnd > from && newEnd > from && current[oldEnd - 1] === text[newEnd - 1]) {
      oldEnd--;
      newEnd--;
    }
    editor.dispatch({
      changes: { from, to: oldEnd, insert: text.slice(from, newEnd) },
      annotations: [externalChange.of(true), Transaction.addToHistory.of(false)],
    });
  }, [text]);

  useLayoutEffect(() => {
    view.current?.dispatch({ effects: wrapping.current.reconfigure(wrap ? EditorView.lineWrapping : []) });
  }, [wrap]);

  useLayoutEffect(() => {
    view.current?.dispatch({ effects: showError.of(diagnostic) });
  }, [diagnostic]);

  return <div className={'editor-mount editor-' + side} ref={mount} />;
}
