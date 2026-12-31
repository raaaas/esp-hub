// SPDX-License-Identifier: Apache-2.0
// CodeMirror 6 editor configured for ESPHub Studio (touch-friendly on phones).

import {useEffect, useRef} from 'react';
import {EditorState, Compartment, StateEffect, StateField} from '@codemirror/state';
import {
  EditorView,
  Decoration,
  type DecorationSet,
  GutterMarker,
  gutter,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
} from '@codemirror/view';
import {defaultKeymap, history, historyKeymap, indentWithTab} from '@codemirror/commands';
import {
  bracketMatching,
  indentOnInput,
  syntaxHighlighting,
  HighlightStyle,
} from '@codemirror/language';
import {tags as t} from '@lezer/highlight';
import {python} from '@codemirror/lang-python';
import {cpp} from '@codemirror/lang-cpp';
import type {ProjectLanguage} from '../utils/projectFormat';

export interface CodeMirrorEditorProps {
  value: string;
  language: ProjectLanguage;
  readOnly?: boolean;
  onChange?: (next: string) => void;
  ariaLabel?: string;
  minHeight?: string;
  /** 1-indexed source line highlighted by the live hardware data debugger */
  highlightedLine?: number | null;
}

const setDebugLineEffect = StateEffect.define<number | null>();

const debugLineDecoration = Decoration.line({
  attributes: {class: 'cm-esphub-debug-line'},
});

class DebugArrowMarker extends GutterMarker {
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-esphub-debug-arrow';
    el.textContent = '▶';
    el.setAttribute('aria-hidden', 'true');
    return el;
  }
}

const debugArrowMarker = new DebugArrowMarker();

const debugLineField = StateField.define<number | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setDebugLineEffect)) return effect.value;
    }
    return value;
  },
});

const debugLineDecorations = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    let targetLine = tr.state.field(debugLineField);
    if (tr.docChanged) return Decoration.none;
    let changed = false;
    for (const effect of tr.effects) {
      if (effect.is(setDebugLineEffect)) {
        targetLine = effect.value;
        changed = true;
      }
    }
    if (!changed) return deco;
    if (!targetLine || targetLine < 1 || targetLine > tr.state.doc.lines) {
      return Decoration.none;
    }
    const line = tr.state.doc.line(targetLine);
    return Decoration.set([debugLineDecoration.range(line.from)]);
  },
  provide: (f) => EditorView.decorations.from(f),
});

const debugArrowGutter = gutter({
  class: 'cm-esphub-debug-gutter',
  lineMarker: (view, line) => {
    const targetLine = view.state.field(debugLineField);
    if (!targetLine || targetLine < 1 || targetLine > view.state.doc.lines) {
      return null;
    }
    const lineNo = view.state.doc.lineAt(line.from).number;
    return lineNo === targetLine ? debugArrowMarker : null;
  },
  lineMarkerChange: (update) =>
    update.transactions.some((tr) => tr.effects.some((e) => e.is(setDebugLineEffect))),
  initialSpacer: () => debugArrowMarker,
});

const esphubHighlight = HighlightStyle.define([
  {tag: t.comment, color: '#568c96', fontStyle: 'italic'},
  {tag: [t.keyword, t.controlKeyword, t.moduleKeyword], color: '#ff8a65'},
  {tag: [t.string, t.special(t.string)], color: '#86efac'},
  {tag: [t.number, t.bool, t.null], color: '#fde047'},
  {tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#67e8f9'},
  {tag: [t.className, t.typeName, t.definition(t.variableName)], color: '#c4b5fd'},
  {tag: [t.operator, t.punctuation], color: '#94cbd4'},
  {tag: t.variableName, color: '#d8f8fc'},
  {tag: t.propertyName, color: '#a5f3fc'},
]);

const esphubEditorTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: '#02080a',
      color: '#d8f8fc',
      fontSize: '13px',
      fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
      height: '100%',
    },
    '.cm-scroller': {
      overflow: 'auto',
      fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
      lineHeight: '1.58',
    },
    '.cm-content': {
      padding: '12px 0',
      caretColor: '#28e5f5',
    },
    '.cm-gutters': {
      backgroundColor: '#030d10',
      color: '#4e8a94',
      borderRight: '1px solid rgba(40, 229, 245, 0.18)',
      userSelect: 'none',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(40, 229, 245, 0.065)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'rgba(40, 229, 245, 0.11)',
      color: '#8df4ff',
    },
    '&.cm-focused .cm-selectionBackground, ::selection': {
      backgroundColor: 'rgba(40, 229, 245, 0.24)',
    },
    '.cm-cursor': {
      borderLeftColor: '#28e5f5',
      borderLeftWidth: '2px',
    },
    '.cm-esphub-debug-line': {
      backgroundColor: 'rgba(255, 122, 61, 0.2)',
      boxShadow: 'inset 2px 0 0 #ff7a3d',
    },
    '.cm-esphub-debug-gutter': {
      width: '16px',
      backgroundColor: '#030d10',
      color: '#ff9d6b',
      fontSize: '10px',
    },
    '.cm-esphub-debug-gutter .cm-gutterElement': {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    },
    '.cm-esphub-debug-arrow': {
      color: '#ff7a3d',
      fontSize: '10px',
      lineHeight: '1',
    },
  },
  {dark: true},
);

export function CodeMirrorEditor({
  value,
  language,
  readOnly = false,
  onChange,
  ariaLabel = 'Code editor',
  minHeight = '320px',
  highlightedLine = null,
}: CodeMirrorEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const langCompartment = useRef(new Compartment());
  const readOnlyCompartment = useRef(new Compartment());
  const updatingFromProps = useRef(false);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const parent = hostRef.current;
    if (!parent) return;

    const state = EditorState.create({
      doc: value,
      extensions: [
        debugLineField,
        debugLineDecorations,
        debugArrowGutter,
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        drawSelection(),
        bracketMatching(),
        indentOnInput(),
        syntaxHighlighting(esphubHighlight),
        esphubEditorTheme,
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({'aria-label': ariaLabel}),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        langCompartment.current.of(language === 'cpp' ? cpp() : python()),
        readOnlyCompartment.current.of(EditorState.readOnly.of(readOnly)),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !updatingFromProps.current) {
            onChangeRef.current?.(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({state, parent});
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external value updates (e.g. loading a starter, remix, or #project link)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === value) return;
    updatingFromProps.current = true;
    view.dispatch({
      changes: {from: 0, to: current.length, insert: value},
    });
    updatingFromProps.current = false;
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: langCompartment.current.reconfigure(language === 'cpp' ? cpp() : python()),
    });
  }, [language]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompartment.current.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }, [readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const valid =
      typeof highlightedLine === 'number' &&
      highlightedLine >= 1 &&
      highlightedLine <= view.state.doc.lines
        ? highlightedLine
        : null;
    const effects: StateEffect<unknown>[] = [setDebugLineEffect.of(valid)];
    view.dispatch({effects});
    if (valid !== null) {
      const line = view.state.doc.line(valid);
      const block = view.lineBlockAt(line.from);
      const scroller = view.scrollDOM;
      const targetTop = block.top + block.height / 2 - scroller.clientHeight / 2;
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const clampedTop = Math.max(0, Math.min(maxScroll, targetTop));
      if (Math.abs(scroller.scrollTop - clampedTop) > 1) {
        scroller.scrollTop = clampedTop;
      }
    }
  }, [highlightedLine]);

  return (
    <div
      ref={hostRef}
      data-testid="codemirror-editor"
      data-debug-line={highlightedLine ?? ''}
      style={{minHeight}}
      className="h-full w-full overflow-hidden bg-[#02080a]"
    />
  );
}
