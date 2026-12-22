// The project data model shared by the app, the renderer and saved files.
// A saved project is this object written as JSON.
import type { ScaleName, TickFormat } from "./scale";

export type Cell = number | null;

/**
 * A value left out of graphs and analyses without deleting it. The value stays in the
 * table (shown struck through) and the record keeps when and why it was excluded.
 * key: "columnId:row" in column tables, "datasetId:replicate:row" in XY and grouped tables.
 */
export interface Exclusion {
  key: string;
  reason?: string;
  at: string;
}

export interface ColumnTable {
  id: string;
  kind: "column";
  name: string;
  /** One column per group; each holds that group's values. */
  columns: { id: string; name: string; values: Cell[] }[];
  /** Id of the column marked as the control group, if any. */
  controlId?: string;
  /** Optional row titles (genes, conditions, wells). Heat maps use them as row labels. */
  rowNames?: string[];
  /** Values left out of graphs and analyses (kept in the table). */
  excluded?: Exclusion[];
  /** Set when the table is built from an imported file by a saved recipe. */
  import?: TableImport;
  /** Set when the table is a converted copy of another table (made so a graph type can use it). */
  derived?: TableDerivation;
}

/** Records which table a converted table was made from, and how, so it can be rebuilt or changed. */
export interface TableDerivation {
  fromId: string;
  layout: ConvertLayout;
  at: string;
}

/**
 * How a table is rearranged into the other kind of table.
 * XY to column: "datasetsAsGroups" (one group per data set), "xAsGroups" (one group per X value),
 * "xAsRows" (row titles from X, one column per data set, replicate means in the cells).
 * Column to XY: "groupsAsX" (each group is one X position), "columnsAsDatasets" (each group is a data set, X = row number).
 * Column to grouped: "rowsAsCategories" (row titles along X, columns in the legend), "splitFirst" and "splitLast"
 * (names such as "WT drug" split in two, with the first or last part along X), "oneCategory" (all groups side by side).
 * XY to grouped: "xAsCategories" (each X value is a category).
 * Grouped to column: "cellsAsGroups" (one group per cell), "datasetsAsGroups" and "xAsRows" as for XY.
 * Grouped to XY: "rowsAsX" (row titles as X if they are numbers, else 1, 2, 3).
 */
export type ConvertLayout =
  | "datasetsAsGroups" | "xAsGroups" | "xAsRows" | "groupsAsX" | "columnsAsDatasets"
  | "rowsAsCategories" | "splitFirst" | "splitLast" | "oneCategory" | "xAsCategories" | "cellsAsGroups" | "rowsAsX";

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
  /** Values left out of graphs and analyses (kept in the table). */
  excluded?: Exclusion[];
  import?: TableImport;
  derived?: TableDerivation;
}

/** Two grouping variables: rows are categories along the X axis, data sets are the groups named in the legend. */
export interface GroupedTable {
  id: string;
  kind: "grouped";
  name: string;
  /** Category names, one per row. */
  rowNames: string[];
  /** Number of replicate values per data set and row. */
  replicates: number;
  /** Each data set holds `replicates` sub-columns of values, aligned with rowNames. */
  datasets: { id: string; name: string; values: Cell[][] }[];
  /** Values left out of graphs and analyses (kept in the table). */
  excluded?: Exclusion[];
  import?: TableImport;
  derived?: TableDerivation;
}

/** An imported file, kept exactly as it was read. Tables are rebuilt from it by their recipe. */
export interface SourceFile {
  id: string;
  name: string;
  text: string;
  importedAt: string;
}

/** Links a table to the original file and the recipe that turns the file into the table. */
export interface TableImport {
  sourceId: string;
  recipe: ImportRecipe;
}

/** How to turn an imported file into a data table and graph. Every step is recorded, so it can be edited later. */
export interface ImportRecipe {
  /**
   * "columns": each numeric column is a group.
   * "rows": rows are samples; each row's label names its group and one numeric column gives the value.
   * "xy": one numeric column is X and the others are Y data sets.
   */
  shape: "columns" | "rows" | "xy";
  /** Plate-reader files: which plate grid (read) in the file to use, counting from 0. */
  plateRead?: number;
  /** Swap rows and columns before reading (for files laid out sideways, such as one row of well values). */
  transpose?: boolean;
  /** columns: the groups; rows: one value column; xy: the Y columns (indexes into the file's columns). */
  valueColumns: number[];
  /** rows: the column holding each sample's label. */
  labelColumn?: number;
  /** xy: the X column. */
  xColumn?: number;
  /** rows: put samples whose names differ only by a replicate number (WT_1, WT_2) in one group. */
  mergeReplicates: boolean;
  /** Tidy labels automatically: drop file extensions such as .fcs, FlowJo "Specimen_001_" prefixes, underscores and shared prefixes. */
  cleanLabels: boolean;
  /** Find-and-replace steps applied to group names after cleaning, in order. */
  renames: { find: string; replace: string }[];
  /** Group names (after cleaning and renaming) to leave out. */
  exclude: string[];
  /** Group order; groups not listed keep their place after these. */
  order: string[];
  /** Group name used as the control (drawn first, separated, and used by statistics). */
  control?: string;
  /** Colour for the control group, if it should stand out. */
  controlColor?: string;
  graphKind: "scatter" | "bar" | "box" | "violin" | "heatmap" | "xy";
  yTitle?: string;
  xTitle?: string;
  /** Run a test against the control (or between two groups) when the graph is made. */
  stats: "auto" | "none";
  /** Plain-English instructions that produced this recipe, newest last (from the user or the assistant). */
  notes?: string[];
}

export type DataTable = ColumnTable | XYTable | GroupedTable;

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
    /** Curve fits: the model id from the stats package (default: four-parameter log(agonist) vs. response). */
    model?: string;
    /** Curve fits: weighting of each point. */
    weighting?: "none" | "1/Y" | "1/Y2";
    /** Curve fits: parameters held at a constant value, by name. */
    fixed?: Record<string, number>;
    /** Curve fits: "profile" (default) or "asymptotic" confidence intervals. */
    ci?: "profile" | "asymptotic";
    /** Curve fits: parameters shared by all data sets (a global fit). */
    shared?: string[];
    /** Curve fits: test whether these parameters differ between data sets (extra-sum-of-squares F test). */
    compareParams?: string[];
    /** Curve fits: also fit this second model and compare the two (F test if nested, and AICc). */
    compareModel?: string;
  };
}

export type ColumnGraphKind = "scatter" | "bar" | "box" | "violin" | "heatmap";
/** Drawn from a grouped table: groups side by side within each category. */
export type GroupedGraphKind = "groupedDot" | "groupedBar";
export type GraphKind = ColumnGraphKind | GroupedGraphKind | "xy";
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
  scale: ScaleName;
  /** How tick labels are written on a log axis; absent means automatic. */
  tickFormat?: TickFormat;
  /** Minor ticks on a log 10 axis; absent means shown. */
  minorTicks?: boolean;
  /** Distance between major ticks (linear axes); null or absent means automatic. */
  tickInterval?: number | null;
  /** Tick mark length in points; absent means the style's default. */
  tickLength?: number | null;
  /** Tick label size in points; absent means the style's default. */
  tickLabelSize?: number | null;
  /** Category label angle on column graphs: "auto" turns labels 45° only when they do not fit. */
  labelAngle?: "auto" | 0 | 45 | 90;
  refLines?: RefLine[];
  /** Y axis in two segments with a gap between them; absent or null means one continuous axis. */
  gap?: AxisGap | null;
}

/** A break in an axis: values between `from` and `to` are left out. */
export interface AxisGap {
  from: number;
  to: number;
  /** How the ends of the two segments are drawn: plain ends, or short slanted marks. */
  style: "straight" | "slash" | "backslash";
  /** The lower segment's share of the axis length, in percent (10 to 90). */
  lowerPercent: number;
}

export type ShapeKind =
  | "rect" | "round" | "ellipse" | "triangle" | "diamond"
  | "blockRight" | "blockLeft" | "blockUp" | "blockDown" | "blockBoth"
  | "callout" | "calloutRound" | "calloutOval"
  | "bracket";

/** A free text box, arrow, line or shape placed on a graph or a layout page, in points. */
export interface Annotation {
  id: string;
  kind: "text" | "arrow" | "line" | "shape";
  /** Outline to draw when kind is "shape". */
  shape?: ShapeKind;
  x: number;
  y: number;
  /** End point for arrows and lines; the opposite corner for shapes. */
  x2?: number;
  y2?: number;
  /** Arrows: a head on both ends. */
  bothEnds?: boolean;
  /** Callouts: where the tail points. */
  tipX?: number;
  tipY?: number;
  /** Shapes: the inside colour. Absent: no fill. */
  fillColor?: string;
  text?: string;
  fontSize?: number;
  bold?: boolean;
  color: string;
  width?: number;
  dash?: LineDash;
}

export interface SeriesFormat {
  color?: string;
  /** Fill of the data points (symbols). Absent: the group colour on dot plots, white on bars, boxes and violins. */
  pointColor?: string;
  symbol?: "circle" | "square" | "triangle" | "diamond";
}

/** Numbers printed above each group (the mean, or the median on box plots). */
export interface ValueLabels {
  show: boolean;
  decimals: number;
  /** Points; null means the tick label size. */
  fontSize: number | null;
  angle: 0 | 45 | 90;
}

export const DEFAULT_VALUE_LABELS: ValueLabels = { show: false, decimals: 1, fontSize: null, angle: 0 };

/** The key that names each group beside its symbol. */
export interface LegendOptions {
  /** Absent: shown on grouped and XY graphs with two or more data sets, hidden on column graphs. */
  show?: boolean;
  /** Beside the plot, above it, or at a point chosen by dragging. */
  position: "right" | "top" | "free";
  /** For "free": the legend's top left corner, in points from the plot's top left corner. */
  x?: number;
  y?: number;
}

export const DEFAULT_LEGEND: LegendOptions = { position: "right" };

/** The line that separates the control group from the others. */
export interface SeparatorStyle {
  dash: LineDash;
  width: number | null;
  color: string;
  /** Stop below significance brackets (true) or run the full height of the plot. */
  belowBrackets: boolean;
}

export const DEFAULT_SEPARATOR: SeparatorStyle = { dash: "dashed", width: null, color: "#000000", belowBrackets: true };

/** What each heat map cell shows: the value, and optionally a second line beneath it. */
export interface HeatmapOptions {
  showValues: boolean;
  /**
   * Second line under the value:
   * pctRow / pctCol / pctTotal: the value as a percent of its row, column or grand total;
   * foldControl: fold change against the control column in the same row;
   * foldFirstRow: fold change against the first row in the same column.
   */
  second: "none" | "pctRow" | "pctCol" | "pctTotal" | "foldControl" | "foldFirstRow";
  decimals: number;
  /** Colour by the value itself, or by the second line's number. */
  colorBy: "value" | "second";
  /** Colour scale limits; null means the data's range. */
  min: number | null;
  max: number | null;
  showLegend: boolean;
}

export const DEFAULT_HEATMAP: HeatmapOptions = { showValues: true, second: "none", decimals: 1, colorBy: "value", min: null, max: null, showLegend: true };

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
  /** Bracket labels: asterisks (absent means this), exact P values, or both. */
  bracketLabel?: "stars" | "p" | "both";
  /** How far the title has been dragged from its default spot, in points. */
  titleOffset?: { dx: number; dy: number };
  /** Text boxes, arrows and lines drawn on top of the graph, in graph points. */
  annotations?: Annotation[];
  /** Heat map cell contents and colour scale. */
  heatmap?: HeatmapOptions;
  /** Numbers above bars and points. */
  valueLabels?: ValueLabels;
  /** The key naming each group. */
  legend?: LegendOptions;
  /** Style of the control separator line. */
  separator?: SeparatorStyle;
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
  /** Imported files, unchanged. */
  sources?: SourceFile[];
}
