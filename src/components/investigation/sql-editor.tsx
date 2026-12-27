"use client";

import { useEffect, useRef } from "react";
import { basicSetup } from "codemirror";
import { sql } from "@codemirror/lang-sql";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { oneDark } from "@codemirror/theme-one-dark";

export interface SqlEditorHandle {
  getValue(): string;
  setValue(value: string): void;
  focus(): void;
}

interface SqlEditorProps {
  editorRef: React.RefObject<SqlEditorHandle | null>;
  initialValue: string;
  schema: Record<string, string[]>;
  onRun: () => void;
  onClear: () => void;
}

export function SqlEditor({
  editorRef,
  initialValue,
  schema,
  onRun,
  onClear,
}: SqlEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const textSnapshot = useRef(initialValue);
  const initialSchema = useRef(schema);
  const schemaConfig = useRef(new Compartment());
  const callbacks = useRef({ onRun, onClear });
  useEffect(() => {
    callbacks.current = { onRun, onClear };
  }, [onRun, onClear]);

  useEffect(() => {
    if (!host.current) return;
    const compartment = schemaConfig.current;
    const previousText = textSnapshot.current;
    view.current?.destroy();
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: previousText,
        extensions: [
          basicSetup,
          EditorView.lineWrapping,
          oneDark,
          compartment.of(sql({ schema: initialSchema.current })),
          Prec.high(
            keymap.of([
              {
                key: "Mod-Enter",
                run: () => {
                  callbacks.current.onRun();
                  return true;
                },
              },
              {
                key: "Shift-Enter",
                run: () => {
                  callbacks.current.onRun();
                  return true;
                },
              },
              {
                key: "Mod-Shift-k",
                run: () => {
                  callbacks.current.onClear();
                  return true;
                },
              },
            ]),
          ),
          EditorView.theme({
            "&": {
              backgroundColor: "#11191d",
              color: "#e9ebe6",
              fontSize: "13px",
            },
            ".cm-content": {
              fontFamily: "var(--mono)",
              minHeight: "210px",
              padding: "16px 0",
            },
            ".cm-gutters": {
              backgroundColor: "#182126",
              color: "#819092",
              borderRight: "1px solid #ffffff16",
            },
            ".cm-activeLine": { backgroundColor: "#ffffff0a" },
            ".cm-activeLineGutter": {
              backgroundColor: "#ffffff11",
              color: "#d8ba85",
            },
            ".cm-cursor": { borderLeftColor: "#e3b56c" },
            ".cm-selectionBackground": {
              backgroundColor: "#e3b56c35 !important",
            },
            ".cm-scroller": { overflow: "auto" },
          }),
        ],
      }),
    });
    view.current = editor;
    editorRef.current = {
      getValue: () => editor.state.doc.toString(),
      setValue: (value) => {
        editor.dispatch({
          changes: { from: 0, to: editor.state.doc.length, insert: value },
        });
        editor.focus();
      },
      focus: () => editor.focus(),
    };
    return () => {
      textSnapshot.current = editor.state.doc.toString();
      editor.destroy();
      if (view.current === editor) view.current = null;
      editorRef.current = null;
    };
  }, [editorRef]);

  useEffect(() => {
    view.current?.dispatch({
      effects: schemaConfig.current.reconfigure(sql({ schema })),
    });
  }, [schema]);

  return (
    <div ref={host} className="sql-editor-host" aria-label="SQL query editor" />
  );
}
