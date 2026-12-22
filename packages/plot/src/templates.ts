import { DEFAULT_HEATMAP, type Analysis, type ColumnTable, type GraphKind, type GraphSpec, type GroupedTable, type Project, type XYTable } from "./model";
import { DEFAULT_PALETTE, DEFAULT_STYLE, STYLES, type StyleName } from "./style";
import { mmToPt } from "./units";

let counter = 0;
export function uid(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function emptyProject(name = "Untitled"): Project {
  return { format: "graphling-project", version: 1, name, tables: [], analyses: [], graphs: [] };
}

const blank = (n: number) => Array.from({ length: n }, () => null);

/** "starter" gives a few values to show the layout; full datasets live in examples.ts. */
export type StartData = "starter" | "empty";

export function newColumnTable(name: string, sample: boolean | StartData): ColumnTable {
  if (sample === "starter") {
    return {
      id: uid("t"),
      kind: "column",
      name,
      columns: [
        { id: uid("c"), name: "Control", values: [1.0, 1.1, 0.92] },
        { id: uid("c"), name: "Treated", values: [1.6, 1.45, 1.72] },
      ],
    };
  }
  if (sample === true) {
    return {
      id: uid("t"),
      kind: "column",
      name,
      columns: [
        { id: uid("c"), name: "Control", values: [34.1, 38.5, 31.2, 36.8, 40.3, 33.9] },
        { id: uid("c"), name: "Drug A", values: [45.2, 51.7, 48.9, 43.1, 55.0, 49.4] },
        { id: uid("c"), name: "Drug B", values: [61.8, 57.3, 66.2, 59.9, 63.5, 70.1] },
        { id: uid("c"), name: "Drug C", values: [37.5, 41.9, 35.0, 44.2, 39.1, 36.6] },
      ],
    };
  }
  return {
    id: uid("t"),
    kind: "column",
    name,
    columns: ["Group A", "Group B", "Group C"].map((n) => ({ id: uid("c"), name: n, values: blank(8) })),
  };
}

export function newXYTable(name: string, sample: boolean | StartData, replicates = 3): XYTable {
  if (sample === "starter") {
    const x = [-9, -8, -7, -6, -5];
    const base = [3, 12, 48, 88, 98];
    const jitter = [0, 3, -2, 2, -3, 1];
    return {
      id: uid("t"),
      kind: "xy",
      name,
      xTitle: "log[compound] (M)",
      x,
      replicates,
      datasets: [{ id: uid("d"), name: "Compound", values: Array.from({ length: replicates }, (_, r) => base.map((b, i) => b + jitter[(i + r) % jitter.length])) }],
    };
  }
  if (sample === true) {
    const x = [-9, -8.5, -8, -7.5, -7, -6.5, -6, -5.5, -5];
    const curve = (v: number, top: number, logec: number) => 4 + (top - 4) / (1 + Math.pow(10, (logec - v) * 1.1));
    const noise = [0.8, -1.5, 2.1, -0.4, 1.2, -2.3, 0.5, 1.7, -0.9, 2.4, -1.1, 0.3, -1.8, 1.4, -0.6, 0.9, -2.0, 1.0];
    let k = 0;
    const mk = (top: number, logec: number) =>
      Array.from({ length: replicates }, () => x.map((v) => Math.round((curve(v, top, logec) + noise[k++ % noise.length] * 1.5) * 10) / 10));
    return {
      id: uid("t"),
      kind: "xy",
      name,
      xTitle: "log[Agonist], M",
      x,
      replicates,
      datasets: [
        { id: uid("d"), name: "Wild type", values: mk(100, -7.2) },
        { id: uid("d"), name: "Mutant", values: mk(80, -6.3) },
      ],
    };
  }
  return {
    id: uid("t"),
    kind: "xy",
    name,
    xTitle: "X",
    x: blank(10),
    replicates,
    datasets: [{ id: uid("d"), name: "Data set A", values: Array.from({ length: replicates }, () => blank(10)) }],
  };
}

/** A grouped table: conditions down the side (the X axis), groups across the top (the legend). */
export function newGroupedTable(name: string, sample: boolean | StartData, replicates = 3): GroupedTable {
  const make = (rowNames: string[], sets: [string, number[]][]): GroupedTable => {
    const jitter = [0, 0.09, -0.07, 0.05, -0.1, 0.03, 0.08, -0.04];
    return {
      id: uid("t"),
      kind: "grouped",
      name,
      rowNames,
      replicates,
      datasets: sets.map(([n, means], s) => ({
        id: uid("d"),
        name: n,
        values: Array.from({ length: replicates }, (_, k) => means.map((m, r) => Math.round(m * (1 + jitter[(k + r * 2 + s * 3) % jitter.length]) * 100) / 100)),
      })),
    };
  };
  if (sample === "starter") return make(["Vehicle", "Drug"], [["Wild type", [1, 2.4]], ["Knockout", [0.9, 1.2]]]);
  if (sample === true) return make(["Vehicle", "Drug A", "Drug B"], [["Wild type", [1, 2.4, 3.1]], ["Knockout", [0.9, 1.2, 2.2]]]);
  return { id: uid("t"), kind: "grouped", name, rowNames: [], replicates, datasets: ["Group A", "Group B"].map((n) => ({ id: uid("d"), name: n, values: Array.from({ length: replicates }, () => blank(6)) })) };
}

export function newGraph(tableId: string, kind: GraphKind, name: string, yTitle = "", styleName: StyleName = DEFAULT_STYLE): GraphSpec {
  const xy = kind === "xy";
  const grouped = kind === "groupedDot" || kind === "groupedBar";
  const st = STYLES[styleName];
  return {
    id: uid("g"),
    name,
    tableId,
    kind,
    title: "",
    plotWidth: xy || grouped ? st.xy[0] : st.column[0],
    plotHeight: xy ? st.xy[1] : st.column[1],
    xAxis: { title: "", min: null, max: null, scale: "linear" },
    yAxis: { title: yTitle, min: null, max: null, scale: "linear" },
    errorBars: kind === "box" || kind === "violin" || kind === "heatmap" ? "none" : "SD",
    barWidth: kind === "scatter" ? 0.5 : kind === "groupedDot" ? 0.7 : kind === "groupedBar" ? 0.9 : kind === "violin" ? 0.8 : 0.7,
    showPoints: kind === "bar" || kind === "groupedBar",
    symbolSize: st.symbolSize,
    lineWidth: st.lineWidth,
    fontSize: st.fontSize,
    palette: DEFAULT_PALETTE,
    styleName,
    series: {},
    controlSeparator: false,
    showBrackets: true,
    bracketLabel: "p",
    ...(kind === "heatmap" ? { heatmap: { ...DEFAULT_HEATMAP } } : {}),
  };
}

export function newAnalysis(tableId: string, type: Analysis["type"], name: string, options: Analysis["options"] = {}): Analysis {
  return { id: uid("a"), name, tableId, type, options };
}

export function newLayout(name: string, width = mmToPt(183), height = mmToPt(120)): import("./model").LayoutPage {
  return { id: uid("l"), name, width, height, items: [] };
}
