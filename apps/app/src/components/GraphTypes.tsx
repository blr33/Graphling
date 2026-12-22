import { useMemo, useState } from "react";
import { DEFAULT_HEATMAP, TABLE_WORD, aTable, convertOptions, convertTable, layoutLabel, layoutNeeds, layoutsFrom, sameContent, newColumnTable, newGraph, newGroupedTable, newXYTable, renderGraph, tableKindFor, type Cell, type ColumnTable, type ConvertLayout, type DataTable, type GraphKind, type GraphSpec, type StyleName } from "@graphling/plot";

export interface GraphType {
  kind: GraphKind;
  name: string;
  blurb: string;
  table: DataTable["kind"];
}

/** Every graph type, in the order the gallery shows them. */
export const GRAPH_TYPES: GraphType[] = [
  { kind: "scatter", name: "Dot plot", blurb: "Every value as a point, with the mean and error bars. The usual choice in recent papers.", table: "column" },
  { kind: "bar", name: "Bar graph", blurb: "Mean as a bar, with error bars and, optionally, each value as a point.", table: "column" },
  { kind: "box", name: "Box and whiskers", blurb: "Median, quartiles and range. Good for larger groups.", table: "column" },
  { kind: "violin", name: "Violin plot", blurb: "The shape of each group's distribution, with the median and quartiles.", table: "column" },
  { kind: "groupedDot", name: "Grouped dot plot", blurb: "Groups side by side within each category, every value as a point, with a legend. For example, genotype by treatment.", table: "grouped" },
  { kind: "groupedBar", name: "Grouped bar graph", blurb: "Bars side by side within each category, with each value as a point and a legend.", table: "grouped" },
  { kind: "heatmap", name: "Heat map", blurb: "A grid of coloured cells: columns across, row titles down. Each cell can show its value and a percent or fold change beneath it.", table: "column" },
  { kind: "xy", name: "XY points", blurb: "Points with error bars against a numeric X, with a fitted line or curve.", table: "xy" },
];

/** Graph types that are planned but not built yet, listed so people know they are coming. */
export const PLANNED_TYPES = ["Survival (Kaplan-Meier) curves", "Stacked bars", "Volcano plots", "Before-after (paired) plots", "Histograms"];

export const typeName = (k: GraphKind) => GRAPH_TYPES.find((t) => t.kind === k)?.name ?? k;

/** A small cartoon of a graph type, drawn by the real renderer with labels stripped. */
export function GraphThumb({ kind, style, size = 72 }: { kind: GraphKind; style?: StyleName; size?: number }) {
  const svg = useMemo(() => {
    let t: DataTable;
    if (kind === "xy") {
      const xy = newXYTable("t", true);
      xy.xTitle = "";
      xy.datasets = xy.datasets.slice(0, 1);
      t = xy;
    } else if (kind === "groupedDot" || kind === "groupedBar") {
      const gr = newGroupedTable("t", true);
      gr.rowNames = gr.rowNames.map(() => "\u00a0");
      t = gr;
    } else if (kind === "heatmap") {
      const c: ColumnTable = newColumnTable("t", true);
      c.columns = c.columns.map((col, i) => ({ ...col, name: " ", values: [3, 8, 5, 1].map((v, r) => ((v + i * 3 + r * 2) % 9) + 1) }));
      c.rowNames = [" ", " ", " ", " "];
      t = c;
    } else {
      const c = newColumnTable("t", true);
      c.columns = c.columns.slice(0, 3).map((col) => ({ ...col, name: " " }));
      t = c;
    }
    const g = newGraph(t.id, kind, "g", "", style);
    g.plotWidth = 80;
    g.plotHeight = 60;
    g.yAxis.tickLabelSize = 0.01;
    g.xAxis.tickLabelSize = 0.01;
    g.symbolSize = 2.5;
    g.legend = { position: "right", show: false };
    if (g.heatmap) g.heatmap = { ...g.heatmap, showValues: false, showLegend: false };
    return renderGraph(g, t).svg;
  }, [kind, style]);
  return <span className="graph-thumb" style={{ width: size }} aria-hidden dangerouslySetInnerHTML={{ __html: svg }} />;
}

/**
 * A gallery of every graph type, with a cartoon for each. Every type can be picked: types that
 * need a different kind of table say so, and picking one opens the conversion prompt.
 */
export function GraphGallery(props: { current?: GraphKind; table?: DataTable; onPick: (k: GraphKind) => void; onClose: () => void }) {
  const tableKind = props.table?.kind;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal wide gallery" role="dialog" aria-label="Choose a graph type">
        <h2>Graph type</h2>
        <div className="gallery-grid">
          {GRAPH_TYPES.map((t) => {
            const ok = !tableKind || tableKind === t.table;
            return (
              <button key={t.kind} className={`gallery-card ${props.current === t.kind ? "selected" : ""}`} onClick={() => props.onPick(t.kind)} title={ok ? "" : `Uses ${aTable(t.table)}. Graphling will offer to make one from your data; your table stays as it is.`}>
                <GraphThumb kind={t.kind} size={120} />
                <strong>{t.name}</strong>
                <span>{t.blurb}</span>
                {!ok && <em className="convert-tag">Converts your table</em>}
              </button>
            );
          })}
        </div>
        <p className="note">Coming later: {PLANNED_TYPES.join(", ")}.</p>
        <div className="modal-actions">
          <button onClick={props.onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

/** A few rows of a table, read-only, for previews. */
export function TablePreview({ table, rows = 6, cols = 6 }: { table: DataTable; rows?: number; cols?: number }) {
  const f = (v: Cell | undefined) => (v === null || v === undefined ? "" : String(+v.toPrecision(4)));
  if (table.kind === "column") {
    const n = Math.max(0, ...table.columns.map((c) => c.values.length));
    const shown = table.columns.slice(0, cols);
    return (
      <table className="mini-table">
        <thead>
          <tr>
            {table.rowNames && <th />}
            {shown.map((c) => <th key={c.id}>{c.name}</th>)}
            {table.columns.length > cols && <th>…</th>}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: Math.min(n, rows) }, (_, r) => (
            <tr key={r}>
              {table.rowNames && <th>{table.rowNames[r] ?? ""}</th>}
              {shown.map((c) => <td key={c.id}>{f(c.values[r])}</td>)}
              {table.columns.length > cols && <td />}
            </tr>
          ))}
          {n > rows && <tr><td colSpan={shown.length + 2} className="more">{n - rows} more rows</td></tr>}
        </tbody>
      </table>
    );
  }
  const heads: (Cell | string)[] = table.kind === "xy" ? table.x : table.rowNames;
  const subs = table.datasets.flatMap((d) => d.values.map((v, k) => ({ key: `${d.id}-${k}`, head: table.replicates > 1 ? `${d.name} Y${k + 1}` : d.name, v })));
  const shown = subs.slice(0, cols);
  return (
    <table className="mini-table">
      <thead>
        <tr>
          <th>{table.kind === "grouped" ? "" : `X${table.xTitle ? `: ${table.xTitle}` : ""}`}</th>
          {shown.map((s) => <th key={s.key}>{s.head}</th>)}
          {subs.length > cols && <th>…</th>}
        </tr>
      </thead>
      <tbody>
        {heads.slice(0, rows).map((x, r) => (
          <tr key={r}>
            <th>{typeof x === "string" ? x : f(x)}</th>
            {shown.map((s) => <td key={s.key}>{f(s.v[r])}</td>)}
            {subs.length > cols && <td />}
          </tr>
        ))}
        {heads.length > rows && <tr><td colSpan={shown.length + 2} className="more">{heads.length - rows} more rows</td></tr>}
      </tbody>
    </table>
  );
}

/**
 * Shown when a graph type needs a different kind of table. Explains what the graph needs, offers
 * each way of rearranging the data with a live preview, and makes a new linked table on request.
 */
export function ConvertDialog(props: { table: DataTable; kind: GraphKind; onConvert: (layout: ConvertLayout) => void; onCancel: () => void }) {
  const options = useMemo(() => convertOptions(props.table, props.kind), [props.table, props.kind]);
  const [layout, setLayout] = useState<ConvertLayout | undefined>(options[0]?.layout);
  const preview = useMemo(() => (layout ? convertTable(props.table, layout, { keepId: "preview" }) : undefined), [props.table, layout]);
  const svg = useMemo(() => {
    if (!preview) return "";
    const g = newGraph(preview.id, props.kind, "preview");
    g.plotWidth = preview.kind === "grouped" ? 190 : 150;
    g.plotHeight = 110;
    return renderGraph(g, preview).svg;
  }, [preview, props.kind]);
  const to = tableKindFor(props.kind);
  return (
    <div className="modal-backdrop top-layer" onMouseDown={(e) => e.target === e.currentTarget && props.onCancel()}>
      <div className="modal wide convert-modal" role="dialog" aria-label="Convert the table for this graph">
        <h2>{typeName(props.kind)} needs {aTable(to)}</h2>
        <p>
          {layoutNeeds(props.kind)} “{props.table.name}” is {aTable(props.table.kind)}. Graphling can copy your data into a new {TABLE_WORD[to]}, linked to the original, and draw the graph from that. <strong>Your original table stays as it is.</strong>
        </p>
        <div className="convert-body">
          <fieldset className="convert-options">
            <legend>How should the data be arranged?</legend>
            {options.map((o) => (
              <label key={o.layout} className={layout === o.layout ? "selected" : ""}>
                <input type="radio" name="layout" checked={layout === o.layout} onChange={() => setLayout(o.layout)} />
                <span>
                  <strong>{o.label}</strong>
                  <span className="note">{o.detail}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="convert-preview" aria-live="polite">
            <strong>Preview</strong>
            {preview && <TablePreview table={preview} />}
            <span className="graph-thumb" aria-label={`Preview of the ${typeName(props.kind)}`} dangerouslySetInnerHTML={{ __html: svg }} />
          </div>
        </div>
        <p className="note">You can change the arrangement later from the new table, rebuild it after editing the original, or undo with {navigator.platform.includes("Mac") ? "⌘Z" : "Ctrl+Z"}.</p>
        <div className="modal-actions">
          <button onClick={props.onCancel}>Cancel</button>
          <button className="primary" disabled={!layout} onClick={() => layout && props.onConvert(layout)}>Convert and draw graph</button>
        </div>
      </div>
    </div>
  );
}

/** Banner above a converted table: where it came from, and ways to rearrange, rebuild or detach it. */
export function DerivedBanner(props: { table: DataTable; original?: DataTable; onOpenOriginal: (id: string) => void; onRebuild: (layout: ConvertLayout) => void; onDetach: () => void }) {
  const d = props.table.derived!;
  const o = props.original;
  const stale = useMemo(() => !!o && !sameContent(convertTable(o, d.layout, { keepId: "x" }), props.table), [o, d.layout, props.table]);
  if (!o)
    return (
      <div className="import-banner">
        <span>Converted from a table that has since been deleted. The values here are kept.</span>
        <button onClick={props.onDetach}>Remove this note</button>
      </div>
    );
  return (
    <div className="import-banner">
      <span>
        Converted from <button className="link" onClick={() => props.onOpenOriginal(o.id)}>{o.name}</button>, arranged as{" "}
        <select aria-label="Arrangement" value={d.layout} onChange={(e) => props.onRebuild(e.target.value as ConvertLayout)}>
          {layoutsFrom(o, d.layout).map((l) => <option key={l} value={l}>{layoutLabel(l)}</option>)}
        </select>
        . The original is unchanged.{stale && <strong> This table no longer matches the original.</strong>}
      </span>
      <button className={stale ? "primary" : ""} onClick={() => props.onRebuild(d.layout)} title="Copy the original's current values again. Edits made here are replaced; undo brings them back.">Rebuild from original</button>
      <button onClick={props.onDetach} title="Stop treating this as a copy of the original">Unlink</button>
    </div>
  );
}

/** Changes a graph's type, adjusting the settings that only make sense for some types. */
export function switchKind(g: GraphSpec, k: GraphKind): GraphSpec {
  const noErr = k === "box" || k === "violin" || k === "heatmap";
  return {
    ...g,
    kind: k,
    // Bars hide the values unless points are drawn on them.
    showPoints: k === "groupedBar" ? true : g.showPoints,
    errorBars: noErr ? "none" : g.errorBars === "none" ? "SD" : g.errorBars,
    heatmap: k === "heatmap" ? g.heatmap ?? { ...DEFAULT_HEATMAP } : g.heatmap,
    barWidth: k === "violin" && g.barWidth < 0.6 ? 0.8 : g.barWidth,
  };
}
