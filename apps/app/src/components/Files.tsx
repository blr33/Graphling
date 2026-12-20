import { useMemo, useRef, useState } from "react";
import { summarize, type DataTable, type SourceFile } from "@graphling/plot";
import { AI_MODEL, saveAi, type AiSettings } from "../ai";

/** Reads dropped or chosen files as text. Only CSV, TSV and TXT are accepted; others are reported. */
export async function readDataFiles(files: FileList | File[]): Promise<{ ok: { name: string; text: string }[]; skipped: string[] }> {
  const ok: { name: string; text: string }[] = [];
  const skipped: string[] = [];
  for (const f of Array.from(files)) {
    if (!/\.(csv|tsv|txt)$/i.test(f.name)) skipped.push(f.name);
    else if (f.size > 50 * 1024 * 1024) skipped.push(`${f.name} (larger than 50 MB)`);
    else ok.push({ name: f.name, text: await f.text() });
  }
  return { ok, skipped };
}

/** The drop box at the top of the Files panel: drag files onto it or click to choose. */
export function DropBox(props: { onFiles: (files: FileList) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className={`drop-box ${over ? "over" : ""}`}
      role="button"
      tabIndex={0}
      title="Drop CSV files here, or click to choose"
      onClick={() => input.current?.click()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        if (e.dataTransfer.files.length) props.onFiles(e.dataTransfer.files);
      }}
    >
      <span className="plus">+</span>
      <span>Drop CSV files</span>
      <input ref={input} type="file" accept=".csv,.tsv,.txt" multiple hidden onChange={(e) => e.target.files?.length && (props.onFiles(e.target.files), (e.target.value = ""))} />
    </div>
  );
}

/** The original file, read only, with the versions (tables) made from it. */
export function SourceView(props: { source: SourceFile; versions: DataTable[]; onOpen: (tableId: string) => void; onNewVersion: () => void }) {
  const { source } = props;
  const sum = useMemo(() => summarize(source.text), [source]);
  const shown = sum.rows.slice(0, 200);
  return (
    <div className="source-view">
      <div className="main-head">
        <h2>{source.name}</h2>
        <span className="tag">original, unchanged</span>
        <button className="primary" onClick={props.onNewVersion}>New version…</button>
      </div>
      <p className="note">Imported {new Date(source.importedAt).toLocaleString()}. Each version below is a different way of reading this file. Edit a version's import to change it; the file itself never changes.</p>
      <h4>Versions</h4>
      <ul className="versions">
        {props.versions.map((t) => (
          <li key={t.id}>
            <button className="link" onClick={() => props.onOpen(t.id)}>{t.name}</button>
            <span className="note"> {describe(t)}</span>
          </li>
        ))}
        {!props.versions.length && <li className="note">None yet.</li>}
      </ul>
      <h4>File contents{sum.rows.length > shown.length ? ` (first ${shown.length} of ${sum.rows.length} rows)` : ""}</h4>
      <div className="grid-wrap">
        <table className="grid raw">
          <thead>
            <tr>{sum.columns.map((c) => <th key={c.index} className={c.numeric ? "numeric" : ""} title={c.numeric ? "Numbers" : "Text"}>{c.header}</th>)}</tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={i}>{sum.columns.map((c) => <td key={c.index}>{r[c.index] ?? ""}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function describe(t: DataTable) {
  const r = t.import?.recipe;
  if (!r) return "";
  const n = t.kind === "column" ? t.columns.length : t.datasets.length;
  const how = r.shape === "rows" ? "rows grouped by sample name" : r.shape === "xy" ? "X and Y columns" : "one group per column";
  return `· ${how}, ${n} ${t.kind === "column" ? "groups" : "data sets"}${r.notes?.length ? `, ${r.notes.length} request${r.notes.length > 1 ? "s" : ""} applied` : ""}`;
}

/** Turning the assistant on or off, with what it sends spelled out. */
export function AiSettingsDialog(props: { settings: AiSettings; onClose: (s: AiSettings) => void }) {
  const [s, setS] = useState(props.settings);
  const [show, setShow] = useState(false);
  const done = () => {
    const next = { ...s, enabled: s.enabled && !!s.apiKey.trim(), apiKey: s.apiKey.trim() };
    saveAi(next);
    props.onClose(next);
  };
  return (
    <div className="modal-backdrop top-layer" onMouseDown={(e) => e.target === e.currentTarget && props.onClose(props.settings)}>
      <div className="modal" role="dialog" aria-label="AI assistant settings">
        <h2>AI assistant</h2>
        <p>The assistant turns a plain-English request into changes to an import (renaming, grouping, picking the control, colours, graph type). It is off unless you turn it on here.</p>
        <ul className="privacy">
          <li><strong>What is sent:</strong> the file name, column headers, sample names, the current import settings and your request. Numbers from the file are sent only if you tick the box below.</li>
          <li><strong>Where it goes:</strong> directly from this computer to Anthropic's API (model {AI_MODEL}), billed to your own API key. Nothing goes to Graphling's developers.</li>
          <li><strong>When:</strong> only when you press Send. Each import window shows exactly what will be sent.</li>
          <li><strong>Your key</strong> is stored only in this app on this computer. Remove it here at any time.</li>
        </ul>
        <label className="check"><input type="checkbox" checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} /> Turn on the assistant</label>
        <label className="field wide">
          <span>Anthropic API key (from console.anthropic.com → API keys)</span>
          <div className="key-row">
            <input type={show ? "text" : "password"} value={s.apiKey} autoComplete="off" spellCheck={false} placeholder="sk-ant-…" onChange={(e) => setS({ ...s, apiKey: e.target.value })} />
            <button onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</button>
          </div>
        </label>
        <label className="check"><input type="checkbox" checked={s.sendValues} onChange={(e) => setS({ ...s, sendValues: e.target.checked })} /> Also send up to 20 rows of numbers (helps with some requests; off keeps your data values private)</label>
        {s.enabled && !s.apiKey.trim() && <p className="error">Enter an API key to turn the assistant on.</p>}
        <div className="modal-actions">
          {props.settings.apiKey && <button className="link danger-link" onClick={() => setS({ enabled: false, apiKey: "", sendValues: false })}>Remove key</button>}
          <span className="spacer" />
          <button onClick={() => props.onClose(props.settings)}>Cancel</button>
          <button className="primary" onClick={done}>Save</button>
        </div>
      </div>
    </div>
  );
}
