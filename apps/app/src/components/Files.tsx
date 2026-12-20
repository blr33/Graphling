import { useMemo, useRef, useState } from "react";
import { findPlates, parseDelimited, plateCsv, proposeRecipes, summarize, toNumber, type DataTable, type SourceFile } from "@graphling/plot";
import { Preview } from "./ImportDialog";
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
      <input ref={input} type="file" accept=".csv,.tsv,.txt,.pzfx,.prism" multiple hidden onChange={(e) => e.target.files?.length && (props.onFiles(e.target.files), (e.target.value = ""))} />
    </div>
  );
}

const fmt = (v: number) => (Math.abs(v) >= 1e5 || (v !== 0 && Math.abs(v) < 1e-3) ? v.toExponential(2) : String(Math.round(v * 1000) / 1000));

/**
 * A dropped file, opened as a table to inspect before any graph is made: the cleaned
 * data block, what each column holds, what was left out, and suggested graphs to start from.
 */
export function SourceView(props: { source: SourceFile; versions: DataTable[]; style?: string; onOpen: (tableId: string) => void; onMakeGraph: (pick: number | "custom") => void }) {
  const { source } = props;
  const proposals = useMemo(() => proposeRecipes(source), [source]);
  const sideways = !!proposals[0]?.recipe.transpose;
  const [turned, setTurned] = useState(sideways);
  const [raw, setRaw] = useState(false);
  // Plate-reader files show their first plate grid as the table to inspect.
  const plates = useMemo(() => findPlates(source.text), [source]);
  const sum = useMemo(() => summarize(plates.reads.length ? plateCsv(plates.reads[0]) : source.text, turned), [source, turned, plates]);
  const rawRows = useMemo(() => (raw ? parseDelimited(source.text).slice(0, 300) : []), [raw, source]);
  const shown = sum.rows.slice(0, 500);
  const r = sum.report;
  const left: string[] = [];
  if (r.preambleRows) left.push(`${r.preambleRows} line${r.preambleRows > 1 ? "s" : ""} above the table`);
  if (r.footerRows) left.push(`${r.footerRows} line${r.footerRows > 1 ? "s" : ""} below it`);
  if (r.emptyColumns) left.push(`${r.emptyColumns} empty column${r.emptyColumns > 1 ? "s" : ""}`);
  if (r.summaryRows) left.push(`${r.summaryRows} summary row${r.summaryRows > 1 ? "s" : ""} (mean, SD)`);
  const colInfo = (i: number) => {
    const c = sum.columns[i];
    const vals = sum.rows.map((row) => toNumber(row[i])).filter((v): v is number => v !== null);
    const empty = sum.rows.filter((row) => !(row[i] ?? "").trim()).length;
    if (c.numeric && vals.length) return `numbers, ${vals.length} values, ${fmt(Math.min(...vals))} to ${fmt(Math.max(...vals))}${empty ? `, ${empty} blank` : ""}`;
    const distinct = new Set(sum.rows.map((row) => (row[i] ?? "").trim()).filter(Boolean)).size;
    return `text, ${distinct} different${empty ? `, ${empty} blank` : ""}`;
  };
  return (
    <div className="source-view">
      <div className="main-head">
        <h2>{source.name}</h2>
        <span className="tag">original, unchanged</span>
      </div>
      <p className="note">
        {sum.rows.length} row{sum.rows.length === 1 ? "" : "s"} × {sum.columns.length} column{sum.columns.length === 1 ? "" : "s"}, {sum.numericColumns.length} with numbers
        {sum.labelColumn !== undefined ? `; sample names in “${sum.columns[sum.labelColumn].header}”` : ""}.
        {left.length && !plates.reads.length ? ` Left out: ${left.join(", ")}.` : ""}
        {plates.reads.length
          ? ` ${plates.instrument ?? "Plate-reader"} file with ${plates.reads.length} plate read${plates.reads.length > 1 ? "s" : ""} (${plates.reads.map((r) => r.name).join("; ")}); the first is shown.${plates.reads.some((r) => r.overflow.length) ? ` Overflow wells are blank: ${plates.reads.flatMap((r) => r.overflow.map((w) => `${w} in ${r.name}`)).join(", ")}.` : ""}`
          : ""}{" "}
        Check the table below, then pick a graph to start from. Nothing is graphed until you choose.
      </p>

      <h4>Suggested graphs</h4>
      <div className="proposal-row suggestions">
        {proposals.map((p, i) => (
          <button key={i} className="proposal" onClick={() => props.onMakeGraph(i)}>
            <Preview src={source} recipe={p.recipe} style={props.style} />
            <strong>{p.title}</strong>
            <span>{p.why}</span>
          </button>
        ))}
        <button className="proposal custom" onClick={() => props.onMakeGraph("custom")}>
          <div className="thumb custom-thumb">✎</div>
          <strong>{proposals.length ? "Something else" : "Set it up myself"}</strong>
          <span>Choose the columns, graph type and groups yourself.</span>
        </button>
        {!proposals.length && <p className="error">No column in this file holds numbers, so there is nothing to graph yet.</p>}
      </div>

      {props.versions.length > 0 && (
        <>
          <h4>Graphs made from this file</h4>
          <ul className="versions">
            {props.versions.map((t) => (
              <li key={t.id}>
                <button className="link" onClick={() => props.onOpen(t.id)}>{t.name}</button>
                <span className="note"> {describe(t)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="data-head">
        <h4>Data{sum.rows.length > shown.length ? ` (first ${shown.length} of ${sum.rows.length} rows)` : ""}</h4>
        <label className="check"><input type="checkbox" checked={turned} onChange={(e) => setTurned(e.target.checked)} /> Transpose (swap rows and columns)</label>
        <label className="check"><input type="checkbox" checked={raw} onChange={(e) => setRaw(e.target.checked)} /> Show the file exactly as written</label>
      </div>
      {raw ? (
        <div className="grid-wrap">
          <table className="grid raw">
            <tbody>
              {rawRows.map((row, i) => (
                <tr key={i}><td className="rownum">{i + 1}</td>{row.map((c, j) => <td key={j}>{c}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid-wrap">
          <table className="grid raw inspect">
            <thead>
              <tr>
                <th className="rownum" />
                {sum.columns.map((c) => <th key={c.index} className={c.numeric ? "numeric" : "text"}>{c.label}</th>)}
              </tr>
              <tr className="col-types">
                <th className="rownum" />
                {sum.columns.map((c) => <th key={c.index} className={c.numeric ? "numeric" : "text"}>{colInfo(c.index)}</th>)}
              </tr>
            </thead>
            <tbody>
              {shown.map((row, i) => (
                <tr key={i}>
                  <td className="rownum">{i + 1}</td>
                  {sum.columns.map((c) => <td key={c.index} className={c.numeric ? "num" : ""}>{row[c.index] ?? ""}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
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
