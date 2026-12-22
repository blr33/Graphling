// Copy one graph's formatting onto others, so the panels of a figure match.
// Data, titles, axis ranges, reference lines and annotations are not copied.
// Idea from SigCurve's one-click style copy (github.com/jameshyojaelee/SigCurve, MIT).

import type { AxisSpec, DataTable, GraphSpec, SeriesFormat } from "./model";

type AxisStyle = Pick<AxisSpec, "scale" | "tickFormat" | "minorTicks" | "tickLength" | "tickLabelSize" | "labelAngle">;

export interface CopiedStyle {
  from: string;
  look: Pick<GraphSpec, "plotWidth" | "plotHeight" | "errorBars" | "barWidth" | "showPoints" | "symbolSize" | "lineWidth" | "fontSize" | "palette" | "styleName" | "controlSeparator" | "showBrackets" | "valueLabels" | "separator" | "heatmap" | "legend">;
  xAxis: AxisStyle;
  yAxis: AxisStyle;
  /** Group formats in drawing order, applied to the target's groups by position. */
  series: (SeriesFormat | undefined)[];
}

const seriesIds = (t: DataTable | undefined) => (!t ? [] : t.kind === "column" ? t.columns.map((c) => c.id) : t.datasets.map((d) => d.id));
const axisStyle = (a: AxisSpec): AxisStyle => ({ scale: a.scale, tickFormat: a.tickFormat, minorTicks: a.minorTicks, tickLength: a.tickLength, tickLabelSize: a.tickLabelSize, labelAngle: a.labelAngle });
const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

export function copyStyle(g: GraphSpec, table: DataTable | undefined): CopiedStyle {
  return clone({
    from: g.name,
    look: {
      plotWidth: g.plotWidth,
      plotHeight: g.plotHeight,
      errorBars: g.errorBars,
      barWidth: g.barWidth,
      showPoints: g.showPoints,
      symbolSize: g.symbolSize,
      lineWidth: g.lineWidth,
      fontSize: g.fontSize,
      palette: g.palette,
      styleName: g.styleName,
      controlSeparator: g.controlSeparator,
      showBrackets: g.showBrackets,
      valueLabels: g.valueLabels,
      separator: g.separator,
      heatmap: g.heatmap,
      legend: g.legend,
    },
    xAxis: axisStyle(g.xAxis),
    yAxis: axisStyle(g.yAxis),
    series: seriesIds(table).map((id) => g.series[id]),
  });
}

export function pasteStyle(g: GraphSpec, style: CopiedStyle, table: DataTable | undefined): GraphSpec {
  const s = clone(style);
  const ids = seriesIds(table);
  const series = { ...g.series };
  ids.forEach((id, i) => {
    const f = s.series[i];
    if (f) series[id] = f;
    else delete series[id];
  });
  const look = Object.fromEntries(Object.entries(s.look).filter(([, v]) => v !== undefined));
  // Heat map settings only make sense between heat maps.
  if (g.kind !== "heatmap") delete look.heatmap;
  return { ...g, ...look, xAxis: { ...g.xAxis, ...s.xAxis }, yAxis: { ...g.yAxis, ...s.yAxis }, series };
}
