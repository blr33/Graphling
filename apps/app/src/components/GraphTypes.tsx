import { useMemo } from "react";
import { DEFAULT_HEATMAP, newColumnTable, newGraph, newXYTable, renderGraph, type ColumnTable, type DataTable, type GraphKind, type GraphSpec, type StyleName } from "@graphling/plot";

export interface GraphType {
  kind: GraphKind;
  name: string;
  blurb: string;
  table: "column" | "xy";
}

/** Every graph type, in the order the gallery shows them. */
export const GRAPH_TYPES: GraphType[] = [
  { kind: "scatter", name: "Dot plot", blurb: "Every value as a point, with the mean and error bars. The usual choice in recent papers.", table: "column" },
  { kind: "bar", name: "Bar graph", blurb: "Mean as a bar, with error bars and, optionally, each value as a point.", table: "column" },
  { kind: "box", name: "Box and whiskers", blurb: "Median, quartiles and range. Good for larger groups.", table: "column" },
  { kind: "violin", name: "Violin plot", blurb: "The shape of each group's distribution, with the median and quartiles.", table: "column" },
  { kind: "heatmap", name: "Heat map", blurb: "A grid of coloured cells: columns across, row titles down. Each cell can show its value and a percent or fold change beneath it.", table: "column" },
  { kind: "xy", name: "XY points", blurb: "Points with error bars against a numeric X, with a fitted line or curve.", table: "xy" },
];

/** Graph types that are planned but not built yet, listed so people know they are coming. */
export const PLANNED_TYPES = ["Survival (Kaplan-Meier) curves", "Grouped and stacked bars", "Volcano plots", "Before-after (paired) plots", "Histograms"];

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
    if (g.heatmap) g.heatmap = { ...g.heatmap, showValues: false, showLegend: false };
    return renderGraph(g, t).svg;
  }, [kind, style]);
  return <span className="graph-thumb" style={{ width: size }} aria-hidden dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** A gallery of every graph type, with a cartoon for each. Types that need a different kind of table are shown but disabled. */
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
              <button key={t.kind} className={`gallery-card ${props.current === t.kind ? "selected" : ""}`} disabled={!ok} onClick={() => props.onPick(t.kind)} title={ok ? "" : `Needs ${t.table === "xy" ? "an XY" : "a column"} table`}>
                <GraphThumb kind={t.kind} size={120} />
                <strong>{t.name}</strong>
                <span>{ok ? t.blurb : `Needs ${t.table === "xy" ? "an XY" : "a column"} table.`}</span>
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

/** Changes a graph's type, adjusting the settings that only make sense for some types. */
export function switchKind(g: GraphSpec, k: GraphKind): GraphSpec {
  const noErr = k === "box" || k === "violin" || k === "heatmap";
  return {
    ...g,
    kind: k,
    errorBars: noErr ? "none" : g.errorBars === "none" ? "SD" : g.errorBars,
    heatmap: k === "heatmap" ? g.heatmap ?? { ...DEFAULT_HEATMAP } : g.heatmap,
    barWidth: k === "violin" && g.barWidth < 0.6 ? 0.8 : g.barWidth,
  };
}
