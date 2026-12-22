import { useMemo, useState } from "react";
import { DEFAULT_STYLE, STYLES, newColumnTable, newGraph, newGroupedTable, newXYTable, renderGraph, type GraphKind, type StyleName } from "@graphling/plot";
import brand from "../../../../brand.json";
import pkg from "../../package.json";

export type TableKind = "column" | "xy" | "grouped";

export interface StartChoice {
  table: TableKind;
  graph: GraphKind;
  data: "starter" | "empty";
  replicates: number;
  style: StyleName;
}

type AnyKind = TableKind | "contingency" | "survival" | "parts" | "multivar" | "nested";

interface TableType {
  kind: AnyKind;
  name: string;
  /** One sentence describing how the table is laid out, shown as the heading. */
  heading: string;
  /** What the table is usually used for. */
  use: string;
  available: boolean;
  /** A miniature of the table's layout. */
  diagram: { head: string[]; sub?: string[]; rows: string[][] };
}

const TABLE_TYPES: TableType[] = [
  {
    kind: "xy",
    name: "XY",
    heading: "XY tables: each point has an X value and a Y value",
    use: "Dose-response curves, standard curves, time courses. Fit lines and curves, or interpolate unknowns.",
    available: true,
    diagram: { head: ["X", "Group A", "Group B"], rows: [["0.1", "12", "10"], ["1", "35", "22"], ["10", "81", "47"]] },
  },
  {
    kind: "column",
    name: "Column",
    heading: "Column tables have one grouping variable: each group is a column",
    use: "Control against one or more treatments. Compare groups with t tests, ANOVA or nonparametric tests.",
    available: true,
    diagram: { head: ["Control", "Drug 1", "Drug 2"], rows: [["4.1", "6.3", "7.9"], ["3.8", "5.9", "8.4"], ["4.4", "6.8", "7.2"]] },
  },
  {
    kind: "grouped",
    name: "Grouped",
    heading: "Grouped tables have two grouping variables: one in the columns, one in the rows",
    use: "Genotype by treatment, or several readouts per condition. Rows go along the X axis; columns are coloured groups named in a legend.",
    available: true,
    diagram: { head: ["", "Wild type", "Knockout"], sub: ["", "Y1 Y2", "Y1 Y2"], rows: [["Vehicle", "· ·", "· ·"], ["Drug", "· ·", "· ·"]] },
  },
  {
    kind: "contingency",
    name: "Contingency",
    heading: "Contingency tables count subjects in each combination of categories",
    use: "Responders against non-responders. Analyzed with chi-square or Fisher's exact test.",
    available: false,
    diagram: { head: ["", "Responded", "Did not"], rows: [["Drug", "18", "7"], ["Placebo", "9", "16"]] },
  },
  {
    kind: "survival",
    name: "Survival",
    heading: "Survival tables hold the time to an event for each subject",
    use: "Kaplan-Meier curves and the log-rank test. 1 means the event happened, 0 means the subject was censored.",
    available: false,
    diagram: { head: ["Days", "Treated", "Control"], rows: [["12", "1", ""], ["30", "", "0"], ["41", "1", ""]] },
  },
  {
    kind: "parts",
    name: "Parts of whole",
    heading: "Parts-of-whole tables hold values that add up to a total",
    use: "Fractions of a population, shown as pie charts or stacked bars.",
    available: false,
    diagram: { head: ["", "Value"], rows: [["G1", "52"], ["S", "31"], ["G2/M", "17"]] },
  },
  {
    kind: "multivar",
    name: "Multiple variables",
    heading: "Multiple-variable tables have one row per subject and one column per variable",
    use: "Correlation matrices and multiple regression.",
    available: false,
    diagram: { head: ["Age", "Weight", "Dose"], rows: [["34", "71", "2"], ["51", "80", "4"], ["28", "62", "2"]] },
  },
  {
    kind: "nested",
    name: "Nested",
    heading: "Nested tables split each group into subgroups",
    use: "Several measurements from each animal or each culture, analyzed with nested t tests or nested ANOVA.",
    available: false,
    diagram: { head: ["Control", "Treated"], sub: ["Mouse 1 Mouse 2", "Mouse 3 Mouse 4"], rows: [["· ·", "· ·"], ["· ·", "· ·"]] },
  },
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
  grouped: [
    { kind: "groupedDot", name: "Grouped dot plot" },
    { kind: "groupedBar", name: "Grouped bars with points" },
  ],
};

function Thumbnail({ table, graph, style }: { table: TableKind; graph: GraphKind; style: StyleName }) {
  const svg = useMemo(() => {
    const t = table === "column" ? newColumnTable("t", true) : table === "grouped" ? newGroupedTable("t", true) : newXYTable("t", true);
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

/** A miniature of how the data table is laid out. */
function FormatDiagram({ t, replicates }: { t: TableType; replicates: number }) {
  const d = t.diagram;
  const xyReps = (t.kind === "xy" && replicates > 1) || t.kind === "grouped";
  return (
    <table className="format-diagram" aria-label={`${t.name} table layout`}>
      <thead>
        <tr>
          {d.head.map((h, i) => (
            <th key={i}>{h}</th>
          ))}
        </tr>
        {(d.sub || xyReps) && (
          <tr className="sub">
            {d.head.map((_, i) => (
              <th key={i}>{xyReps ? (i === 0 ? "" : Array.from({ length: Math.min(replicates, 3) }, (_, k) => `Y${k + 1}`).join(" ") + (replicates > 3 ? " …" : "")) : d.sub![i]}</th>
            ))}
          </tr>
        )}
      </thead>
      <tbody>
        {d.rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j}>{xyReps && j > 0 ? "· ".repeat(Math.min(replicates, 3)).trim() : c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const TableIcon = () => (
  <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
    <rect x="0.5" y="0.5" width="15" height="13" rx="2" fill="none" stroke="currentColor" />
    <path d="M0.5 4.5H15.5M5.5 0.5V13.5M10.5 0.5V13.5" stroke="currentColor" fill="none" />
  </svg>
);

const FolderIcon = () => (
  <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
    <path d="M0.75 12V2.25a1 1 0 0 1 1-1H5.5L7.25 3.25H14.25a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H1.75a1 1 0 0 1-1-1ZM0.75 5.75H15.25" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
  </svg>
);

/**
 * The welcome window: opening a saved project and table types down the left, and on the right a description of the
 * chosen table with a picture of its layout, the starting data and the options for it.
 */
export function StartScreen(props: { onCreate: (c: StartChoice) => void; onOpen: () => void; onExamples: () => void; onTips?: () => void; onCancel?: () => void; cancelLabel?: string }) {
  const [kind, setKind] = useState<AnyKind>("column");
  const [graph, setGraph] = useState<GraphKind>("scatter");
  const [data, setData] = useState<"starter" | "empty">("starter");
  const [xyMode, setXyMode] = useState<"single" | "replicates">("replicates");
  const [replicates, setReplicates] = useState(3);
  const [style, setStyle] = useState<StyleName>(DEFAULT_STYLE);
  const t = TABLE_TYPES.find((x) => x.kind === kind)!;
  const table: TableKind | null = t.available ? (t.kind as TableKind) : null;
  const reps = kind === "xy" && xyMode === "single" ? 1 : replicates;
  const choice = (g: GraphKind = graph): StartChoice | null => (table ? { table, graph: g, data, replicates: reps, style } : null);
  const create = (g?: GraphKind) => {
    const c = choice(g);
    if (c) props.onCreate(c);
  };

  const chooseTable = (k: AnyKind) => {
    setKind(k);
    if (k in GRAPHS) setGraph(GRAPHS[k as TableKind][0].kind);
  };

  return (
    <div className="start-backdrop">
      <div className="start welcome" role="dialog" aria-label="Welcome">
        <nav className="welcome-side" aria-label="Start">
          <div className="welcome-brand">
            <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={34} height={34} />
            <div>
              <strong>{brand.name}</strong>
              <span>Version {pkg.version}</span>
            </div>
          </div>
          <button className="welcome-open" onClick={props.onOpen} title={`Open a saved .${brand.fileExtension} project`}>
            <FolderIcon />
            <span>Open existing file…</span>
          </button>
          <button className="welcome-link" onClick={props.onExamples}>Example datasets…</button>
          <h3>New table and graph</h3>
          <ul>
            {TABLE_TYPES.map((x) => (
              <li key={x.kind}>
                <button className={`welcome-type ${kind === x.kind ? "selected" : ""} ${x.available ? "" : "later"}`} onClick={() => chooseTable(x.kind)} aria-pressed={kind === x.kind}>
                  <TableIcon />
                  <span>{x.name}</span>
                  {!x.available && <em>later</em>}
                </button>
              </li>
            ))}
          </ul>
          <h3>Learn</h3>
          <ul>
            {props.onTips && (
              <li>
                <button className="welcome-link" onClick={props.onTips}>Mouse and keyboard tips</button>
              </li>
            )}
            <li>
              <a className="welcome-link" href="https://github.com/blr33/Graphling#readme" target="_blank" rel="noreferrer">
                Read the guide
              </a>
            </li>
          </ul>
        </nav>

        <section className="welcome-main">
          <h2>{t.heading}</h2>
          <p className="welcome-use">{t.use}</p>
          <div className="welcome-picture">
            <div>
              <span className="caption">Table layout</span>
              <FormatDiagram t={t} replicates={reps} />
            </div>
            {table && (
              <div>
                <span className="caption">First graph</span>
                <Thumbnail table={table} graph={graph} style={style} />
              </div>
            )}
          </div>

          {!table ? (
            <p className="welcome-later">This table type is planned for a later version. XY, Column and Grouped tables are available now.</p>
          ) : (
            <>
              <fieldset>
                <legend>Data table</legend>
                <label className="radio">
                  <input type="radio" name="start-data" checked={data === "empty"} onChange={() => setData("empty")} /> Enter or import data into a new, empty table
                </label>
                <label className="radio">
                  <input type="radio" name="start-data" checked={data === "starter"} onChange={() => setData("starter")} /> Start with a few sample values to try things out
                </label>
                <button className="link" onClick={props.onExamples}>Or open a complete example dataset…</button>
              </fieldset>

              <fieldset>
                <legend>Options</legend>
                {table === "xy" ? (
                  <>
                    <span className="opt-label">Y values:</span>
                    <label className="radio">
                      <input type="radio" name="start-y" checked={xyMode === "single"} onChange={() => setXyMode("single")} /> Enter one Y value for each point
                    </label>
                    <label className="radio">
                      <input type="radio" name="start-y" checked={xyMode === "replicates"} onChange={() => setXyMode("replicates")} /> Enter
                      <input
                        type="number"
                        aria-label="Replicate Y values per row"
                        min={2}
                        max={10}
                        value={replicates}
                        onFocus={() => setXyMode("replicates")}
                        onChange={(e) => setReplicates(Math.max(2, Math.min(10, Number(e.target.value) || 2)))}
                      />
                      replicate values in side-by-side subcolumns
                    </label>
                  </>
                ) : table === "grouped" ? (
                  <label className="radio">
                    <span className="opt-label">Values:</span> Enter
                    <input type="number" aria-label="Replicate values per group" min={1} max={50} value={replicates} onChange={(e) => setReplicates(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} />
                    replicate values in side-by-side subcolumns. You can change this later.
                  </label>
                ) : (
                  <p className="opt-note">Enter replicate values stacked down each column. Mean, error bars and tests are calculated for you.</p>
                )}
                <div className="opt-row">
                  <span className="opt-label">Graph:</span>
                  <div className="welcome-graphs">
                    {GRAPHS[table].map((g) => (
                      <button key={g.kind} className={`graph-chip ${graph === g.kind ? "selected" : ""}`} onClick={() => setGraph(g.kind)} onDoubleClick={() => create(g.kind)}>
                        {g.name}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="opt-row">
                  <span className="opt-label">Style:</span>
                  <select aria-label="Journal style" value={style} onChange={(e) => setStyle(e.target.value as StyleName)}>
                    {(Object.keys(STYLES) as StyleName[]).map((n) => (
                      <option key={n} value={n}>
                        {STYLES[n].label}: {STYLES[n].note}
                      </option>
                    ))}
                  </select>
                </label>
              </fieldset>
            </>
          )}

          <footer className="start-foot">
            {props.onTips && (
              <button onClick={props.onTips} title="Mouse and keyboard tips">
                Tips
              </button>
            )}
            <span className="spacer" />
            {props.onCancel && <button onClick={props.onCancel}>{props.cancelLabel ?? "Cancel"}</button>}
            <button className="primary" disabled={!table} onClick={() => create()}>
              Create
            </button>
          </footer>
        </section>
      </div>
    </div>
  );
}
