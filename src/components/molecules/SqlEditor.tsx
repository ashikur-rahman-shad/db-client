"use client";
import { autocompletion } from "@codemirror/autocomplete";
import { MariaSQL, MySQL, PLSQL, PostgreSQL, sql } from "@codemirror/lang-sql";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { Compartment, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { basicSetup } from "codemirror";
import { useEffect, useRef } from "react";
import { copyText } from "@/lib/clipboard";
import type { DbType } from "@/lib/types";
import { openMenu } from "@/stores/overlay";

const DIALECT = { postgres: PostgreSQL, mysql: MySQL, doris: MySQL, mariadb: MariaSQL, oracle: PLSQL };
const colors = HighlightStyle.define([
  { tag: t.keyword, color: "light-dark(#7a3e9d, #cfa1ea)" }, { tag: [t.string, t.special(t.string)], color: "light-dark(#8a4b08, #e8b27a)" },
  { tag: [t.number, t.bool, t.null], color: "light-dark(#0b5cad, #86b9f0)" }, { tag: t.comment, color: "var(--faint)", fontStyle: "italic" },
  { tag: [t.typeName, t.standard(t.name)], color: "var(--accent)" },
]);
const theme = EditorView.theme({
  "&": { color: "var(--ink)" }, ".cm-content": { caretColor: "var(--ink)" }, ".cm-cursor": { borderLeftColor: "var(--ink)" },
  ".cm-gutters": { background: "var(--panel)", color: "var(--faint)", borderRight: "1px solid var(--line)" },
  ".cm-activeLine, .cm-activeLineGutter": { background: "color-mix(in srgb, var(--hover) 50%, transparent)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": { background: "var(--accent-soft)" },
  ".cm-tooltip": { background: "var(--raised)", border: "1px solid var(--line)", color: "var(--ink)" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { background: "var(--accent)", color: "var(--accent-ink)" },
});

/** `onRun` gets the selected text, or everything when nothing is selected. */
export default function SqlEditor({ type, initial, tables, onChange, onRun, runRef }: {
  type: DbType; initial: string; tables: string[]; onChange: (s: string) => void; onRun: (sql: string) => void; runRef: React.RefObject<(() => void) | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  const lang = useRef(new Compartment());
  const cb = useRef({ onChange, onRun });
  cb.current = { onChange, onRun };
  const names = tables.join("\0");

  useEffect(() => {
    const run = () => {
      const s = view.current!.state, sel = s.selection.main;
      cb.current.onRun(sel.empty ? s.doc.toString() : s.sliceDoc(sel.from, sel.to));
      return true;
    };
    view.current = new EditorView({
      parent: host.current!, doc: initial,
      extensions: [
        Prec.highest(keymap.of([{ key: "Mod-Enter", run }])), basicSetup, autocompletion(), lang.current.of([]), syntaxHighlighting(colors), theme,
        EditorView.contentAttributes.of({ "aria-label": "SQL" }), EditorView.updateListener.of((u) => { if (u.docChanged) cb.current.onChange(u.state.doc.toString()); }),
      ],
    });
    runRef.current = run;
    view.current.focus();
    return () => { view.current?.destroy(); view.current = null; };
    // The editor owns its text after mounting.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    view.current?.dispatch({ effects: lang.current.reconfigure(sql({ dialect: DIALECT[type], upperCaseKeywords: true, schema: Object.fromEntries((names ? names.split("\0") : []).map((n) => [n.replace(/\./g, "\\."), []])) })) });
  }, [names, type]);
  const menu = (e: React.MouseEvent) => {
    const v = view.current;
    if (!v || (e.shiftKey && e.button === 2)) return;
    e.preventDefault(); e.stopPropagation();
    const sel = v.state.selection.main, text = v.state.sliceDoc(sel.from, sel.to);
    const put = (insert: string) => { const s = v.state.selection.main; v.dispatch({ changes: { from: s.from, to: s.to, insert }, selection: { anchor: s.from + insert.length } }); v.focus(); };
    openMenu(e.clientX, e.clientY, "SQL", [
      { label: text ? "Run selection" : "Run all", hint: "⌘/Ctrl+Enter", onSelect: () => runRef.current?.() }, "-",
      { label: "Cut", disabled: !text, onSelect: () => { void copyText(text); put(""); } }, { label: "Copy", disabled: !text, onSelect: () => copyText(text) },
      // Reading the clipboard needs HTTPS or localhost. Ctrl/Cmd+V always works.
      { label: "Paste", disabled: !navigator.clipboard?.readText, onSelect: () => navigator.clipboard.readText().then(put, () => v.focus()) },
      { label: "Select all", onSelect: () => { v.dispatch({ selection: { anchor: 0, head: v.state.doc.length } }); v.focus(); } },
    ]);
  };
  // macOS selects the word under a right-click, which would turn "Run all" into running that word.
  const keepSelection = (e: React.MouseEvent) => { if (e.button === 2 || (e.button === 0 && e.ctrlKey && /Mac/.test(navigator.platform))) { e.preventDefault(); e.stopPropagation(); view.current?.focus(); } };
  return <div ref={host} onMouseDownCapture={keepSelection} onContextMenuCapture={menu} className="h-full min-h-0" />;
}
