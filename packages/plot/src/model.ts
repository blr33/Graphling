// The project data model shared by the app, the renderer and saved files.
// A saved project is this object written as JSON.

export type Cell = number | null;

export interface ColumnTable {
  id: string;
  kind: "column";
  name: string;
  /** One column per group; each holds that group's values. */
  columns: { id: string; name: string; values: Cell[] }[];
  /** Id of the column marked as the control group, if any. */
  controlId?: string;
}

export interface XYTable {
  id: string;
  kind: "xy";
  name: string;
  xTitle: string;
  x: Cell[];
  /** Number of replicate Y values per data set and row. */
  replicates: number;
  /** Each data set holds `replicates` sub-columns of Y values, aligned with x. */
  datasets: { id: string; name: string; values: Cell[][] }[];
}

export type DataTable = ColumnTable | XYTable;

export type AnalysisType = "descriptive" | "ttest" | "mannwhitney" | "anova" | "linear" | "fourpl";

export interface Analysis {
  id: string;
  name: string;
  tableId: string;
  type: AnalysisType;
  options: {
    /** Columns compared by two-group tests (column ids). */
    columnA?: string;
    columnB?: string;
    paired?: boolean;
    welch?: boolean;
    posthoc?: "Tukey" | "Dunnett" | "none";
  };
}

export type ColumnGraphKind = "scatter" | "bar" | "box";
export type GraphKind = ColumnGraphKind | "xy";
export type ErrorKind = "SD" | "SEM" | "CI95" | "range" | "none";

export interface AxisSpec {
  title: string;
  /** null means automatic. */
  min: number | null;
  max: number | null;
  scale: "linear" | "log10";
}

export interface SeriesFormat {
  color?: string;
  symbol?: "circle" | "square" | "triangle" | "diamond";
}

export interface GraphSpec {
  id: string;
  name: string;
  tableId: string;
  kind: GraphKind;
  title: string;
  /** Size of the area inside the axes, in points (1/72 inch). */
  plotWidth: number;
  plotHeight: number;
  xAxis: AxisSpec;
  yAxis: AxisSpec;
  errorBars: ErrorKind;
  /** Bar or mean-line width as a fraction of each group's slot (0.1 to 1). */
  barWidth: number;
  showPoints: boolean;
  symbolSize: number;
  lineWidth: number;
  fontSize: number;
  palette: string;
  /** Preset: "Nature" (the default), "Science", "Cell" or "Classic". Older files may say "Journal", read as Nature. */
  styleName?: string;
  /** Panel letter drawn at the top left, such as "a" or "B". Empty for none. */
  panelLabel?: string;
  /** Per-series overrides, keyed by column or data set id. */
  series: Record<string, SeriesFormat>;
  /** Draw a vertical line after the control group. */
  controlSeparator: boolean;
  /** Analysis whose comparisons are drawn as significance brackets (column graphs) or whose fit is drawn (XY). */
  analysisId?: string;
  showBrackets: boolean;
}

export interface Project {
  format: "graphling-project";
  version: 1;
  name: string;
  tables: DataTable[];
  analyses: Analysis[];
  graphs: GraphSpec[];
}
