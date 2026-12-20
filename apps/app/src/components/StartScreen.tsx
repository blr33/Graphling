import { useMemo, useState } from "react";
import { DEFAULT_STYLE, STYLES, newColumnTable, newGraph, newXYTable, renderGraph, type GraphKind, type StyleName } from "@graphling/plot";
import brand from "../../../../brand.json";

export type TableKind = "column" | "xy";

export interface StartChoice {
  table: TableKind;
  graph: GraphKind;
  data: "starter" | "empty";
  replicates: number;
  style: StyleName;
}

interface TableType {
  kind: TableKind | "grouped" | "survival" | "contingency";
  name: string;
  blurb: string;
  example: string;
  available: boolean;
}

const TABLE_TYPES: TableType[] = [
  { kind: "column", name: "Column", blurb: "Each column is a group. Compare groups with t tests or ANOVA.", example: "Control vs. three drugs", available: true },
  { kind: "xy", name: "XY", blurb: "Each row has an X value and one or more Y values. Fit lines and curves.", example: "Dose-response, standard curves", available: true },
  { kind: "grouped", name: "Grouped", blurb: "Two grouping variables, analyzed with two-way ANOVA.", example: "Genotype × treatment", available: false },
  { kind: "survival", name: "Survival", blurb: "Time to an event, shown as Kaplan-Meier curves.", example: "Survival after treatment", available: false },
  { kind: "contingency", name: "Contingency", blurb: "Counts in categories, analyzed with chi-square or Fisher's test.", example: "Responders vs. non-responders", available: false },
];

const GRAPHS: Record<TableKind, { kind: GraphKind; name: string }[]> = {
  column: [
    { kind: "scatter", name: "Scatter dot plot" },
    { kind: "bar", name: "Bar graph with points" },
    { kind: "box", name: "Box and whiskers" },
    { kind: "violin", name: "Violin plot" },
    { kind: "heatmap", name: "Heat map" },
  ],
  xy: [{ kind: "xy", name: "Points with error bars" }],
};

function Thumbnail({ table, graph, style }: { table: TableKind; graph: GraphKind; style: StyleName }) {
  const svg = useMemo(() => {
    const t = table === "column" ? newColumnTable("t", true) : newXYTable("t", true);
    const g = newGraph(t.id, graph, "g", "", style);
    if (t.kind === "column") t.columns.forEach((c) => (c.name = ""));
    if (t.kind === "column" && graph === "heatmap") {
      t.columns.forEach((c, i) => (c.values = [3, 8, 5, 1].map((v, r) => ((v + i * 3 + r * 2) % 9) + 1)));
      t.rowNames = [" ", " ", " ", " "];
    }
    if (t.kind === "xy") {
      t.xTitle = "";
      t.datasets = t.datasets.slice(0, 1);
    }
    return renderGraph(g, t).svg;
  }, [table, graph, style]);
  return <div className="thumb" dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function StartScreen(props: { onCreate: (c: StartChoice) => void; onOpen: () => void; onExamples: () => void; onCancel?: () => void; cancelLabel?: string }) {
  const [table, setTable] = useState<TableKind>("column");
  const [graph, setGraph] = useState<GraphKind>("scatter");
  const [data, setData] = useState<"starter" | "empty">("starter");
  const [replicates, setReplicates] = useState(3);
  const [style, setStyle] = useState<StyleName>(DEFAULT_STYLE);
  const choice = (g: GraphKind = graph): StartChoice => ({ table, graph: g, data, replicates, style });

  const chooseTable = (k: TableKind) => {
    setTable(k);
    setGraph(GRAPHS[k][0].kind);
  };

  return (
    <div className="start-backdrop">
      <div className="start" role="dialog" aria-label="New project">
        <header className="start-head">
          <div>
            <h1>{brand.name}</h1>
            <p>{brand.tagline}</p>
          </div>
          <div className="start-head-actions">
            <button className="link" onClick={props.onExamples}>Browse full examples…</button>
            <button className="link" onClick={props.onOpen}>Open a project…</button>
            {props.onCancel && <button className="link" onClick={props.onCancel}>{props.cancelLabel ?? "Cancel"}</button>}
          </div>
        </header>

        <section className="start-step">
          <h2><span className="step">1</span> What kind of data do you have?</h2>
          <div className="type-grid">
            {TABLE_TYPES.map((t) => (
              <button
                key={t.kind}
                className={`type-card ${table === t.kind ? "selected" : ""}`}
                disabled={!t.available}
                onClick={() => t.available && chooseTable(t.kind as TableKind)}
              >
                <strong>{t.name}</strong>
                <span>{t.blurb}</span>
                <em>{t.available ? t.example : "Coming in a later version"}</em>
              </button>
            ))}
          </div>
        </section>

        <section className="start-step">
          <h2><span className="step">2</span> How do you want to graph it?</h2>
          <div className="graph-grid">
            {GRAPHS[table].map((g) => (
              <button key={g.kind} className={`graph-card ${graph === g.kind ? "selected" : ""}`} onClick={() => setGraph(g.kind)} onDoubleClick={() => props.onCreate(choice(g.kind))}>
                <Thumbnail table={table} graph={g.kind} style={style} />
                <span>{g.name}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="start-step">
          <h2><span className="step">3</span> Which journal style?</h2>
          <div className="style-grid">
            {(Object.keys(STYLES) as StyleName[]).map((n) => (
              <button key={n} className={`style-card ${style === n ? "selected" : ""}`} onClick={() => setStyle(n)}>
                <strong>{STYLES[n].label}</strong>
                <span>{STYLES[n].note}</span>
              </button>
            ))}
          </div>
        </section>

        <footer className="start-foot">
          <label className="radio">
            <input type="radio" checked={data === "starter"} onChange={() => setData("starter")} /> A few starter values
          </label>
          <label className="radio">
            <input type="radio" checked={data === "empty"} onChange={() => setData("empty")} /> Empty table
          </label>
          {table === "xy" && (
            <label className="inline">
              Replicate Y values per row
              <input type="number" min={1} max={10} value={replicates} onChange={(e) => setReplicates(Math.max(1, Math.min(10, Number(e.target.value) || 1)))} />
            </label>
          )}
          <span className="spacer" />
          <button className="primary" onClick={() => props.onCreate(choice())}>Create</button>
        </footer>
      </div>
    </div>
  );
}
