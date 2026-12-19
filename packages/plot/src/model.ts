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

export type LineDash = "solid" | "dashed" | "dotted";

/** A horizontal (Y axis) or vertical (X axis) line drawn across the plot at a data value. */
export interface RefLine {
  id: string;
  value: number;
  dash: LineDash;
  color: string;
  width: number;
  label?: string;
}

export interface AxisSpec {
  title: string;
  /** null means automatic. */
  min: number | null;
  max: number | null;
  scale: "linear" | "log10";
  /** Distance between major ticks (linear axes); null or absent means automatic. */
  tickInterval?: number | null;
  /** Tick mark length in points; absent means the style's default. */
  tickLength?: number | null;
  /** Tick label size in points; absent means the style's default. */
  tickLabelSize?: number | null;
  /** Category label angle on column graphs: "auto" turns labels 45° only when they do not fit. */
  labelAngle?: "auto" | 0 | 45 | 90;
  refLines?: RefLine[];
}

/** A free text box, arrow or line placed on a graph or a layout page, in points. */
export interface Annotation {
  id: string;
  kind: "text" | "arrow" | "line";
  x: number;
  y: number;
  /** End point for arrows and lines. */
  x2?: number;
  y2?: number;
  text?: string;
  fontSize?: number;
  bold?: boolean;
  color: string;
  width?: number;
  dash?: LineDash;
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
  /** How far the title has been dragged from its default spot, in points. */
  titleOffset?: { dx: number; dy: number };
  /** Text boxes, arrows and lines drawn on top of the graph, in graph points. */
  annotations?: Annotation[];
}

/** A graph placed on a layout page. Its size is the graph's own size times `scale`. */
export interface LayoutGraph {
  id: string;
  kind: "graph";
  graphId: string;
  x: number;
  y: number;
  scale: number;
}

export type LayoutItem = LayoutGraph | Annotation;

/** A page that arranges several graphs, text and arrows into a figure. Sizes in points. */
export interface LayoutPage {
  id: string;
  name: string;
  width: number;
  height: number;
  items: LayoutItem[];
}

export interface Project {
  format: "graphling-project";
  version: 1;
  name: string;
  tables: DataTable[];
  analyses: Analysis[];
  graphs: GraphSpec[];
  layouts?: LayoutPage[];
}
