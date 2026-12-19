import { useEffect, useMemo, useRef, useState } from "react";
import { renderGraph, type Bracket, type DataTable, type FitCurve, type GraphSpec } from "@graphling/plot";

type GraphUpdate = (fn: (g: GraphSpec) => GraphSpec, coalesce?: string) => void;

interface Props {
  spec: GraphSpec;
  table: DataTable;
  brackets: Bracket[];
  fits: FitCurve[];
  selected: string[];
  setSelected: (ids: string[]) => void;
  update: GraphUpdate;
  zoom: number;
}

/** Screen pixels per point at 100% zoom: journal-size graphs are small, so they are shown larger. */
const baseScale = (g: GraphSpec) => (g.styleName === "Classic" ? 1.6 : 2.6);

export function GraphView(p: Props) {
  const { spec, table } = p;
  const rendered = useMemo(() => renderGraph(spec, table, { brackets: p.brackets, fits: p.fits }), [spec, table, p.brackets, p.fits]);
  const { layout } = rendered;
  const k = baseScale(spec) * p.zoom;
  const wrap = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const allIds = layout.groups.map((g) => g.seriesId);

  // Keyboard: Ctrl/Cmd+A selects every group; Escape clears.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        p.setSelected(allIds);
      } else if (e.key === "Escape") p.setSelected([]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [allIds.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  const toPt = (e: { clientX: number; clientY: number }) => {
    const r = wrap.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
  };

  const onClick = (e: React.MouseEvent) => {
    const el = (e.target as Element).closest("[data-series]");
    const id = el?.getAttribute("data-series");
    if (!id) {
      p.setSelected([]);
      return;
    }
    if (e.shiftKey || e.metaKey || e.ctrlKey) p.setSelected(p.selected.includes(id) ? p.selected.filter((s) => s !== id) : [...p.selected, id]);
    else p.setSelected([id]);
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if ((e.target as Element).closest("[data-series]")) p.setSelected(allIds);
  };

  /** Starts a drag on a handle; `apply` receives the pointer position in points. */
  const drag = (name: string, apply: (pt: { x: number; y: number }) => void) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    setDragging(name);
    const move = (ev: PointerEvent) => apply(toPt(ev));
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      setDragging(null);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  const plot = layout.plot;
  const columnGraph = table.kind === "column";
  const showHandles = hover || dragging !== null;

  // Dragging any bar's edge sets one shared width, so every bar changes together.
  const barDrag = (cx: number) =>
    drag("bar", (pt) => {
      const half = Math.abs(pt.x - cx);
      const w = Math.min(1, Math.max(0.08, (2 * half) / layout.slot));
      p.update((g) => ({ ...g, barWidth: Math.round(w * 100) / 100 }), "barWidth");
    });

  const cornerDrag = () => {
    return drag("corner", (pt) => {
      const w = Math.max(60, Math.round(pt.x - plot.x));
      const h = Math.max(60, Math.round(pt.y - plot.y));
      p.update((g) => ({ ...g, plotWidth: w, plotHeight: h }), "size");
    });
  };

  // Dragging the Y axis stretches it: the value under the pointer follows the pointer.
  const yAxisDrag = (e: React.PointerEvent) => {
    const start = toPt(e);
    const ax = layout.yAxis;
    const t0 = (plot.y + plot.h - start.y) / plot.h;
    if (t0 <= 0.05) return;
    const v0 = ax.log ? Math.log10(ax.min) + t0 * (Math.log10(ax.max) - Math.log10(ax.min)) : ax.min + t0 * (ax.max - ax.min);
    const lo = ax.log ? Math.log10(ax.min) : ax.min;
    drag("yaxis", (pt) => {
      const t = Math.max(0.05, (plot.y + plot.h - pt.y) / plot.h);
      const hi = lo + (v0 - lo) / t;
      const max = ax.log ? Math.pow(10, hi) : hi;
      p.update((g) => ({ ...g, yAxis: { ...g.yAxis, min: ax.min, max: Number(max.toPrecision(3)) } }), "yaxis");
    })(e);
  };

  const xAxisDrag = (e: React.PointerEvent) => {
    const ax = layout.xAxis;
    if (!ax) return;
    const start = toPt(e);
    const t0 = (start.x - plot.x) / plot.w;
    if (t0 <= 0.05) return;
    const lo = ax.log ? Math.log10(ax.min) : ax.min;
    const v0 = lo + t0 * ((ax.log ? Math.log10(ax.max) : ax.max) - lo);
    drag("xaxis", (pt) => {
      const t = Math.max(0.05, (pt.x - plot.x) / plot.w);
      const hi = lo + (v0 - lo) / t;
      const max = ax.log ? Math.pow(10, hi) : hi;
      p.update((g) => ({ ...g, xAxis: { ...g.xAxis, min: ax.min, max: Number(max.toPrecision(3)) } }), "xaxis");
    })(e);
  };

  return (
    <div className="graph-stage" onClick={(e) => e.target === e.currentTarget && p.setSelected([])}>
      <div
        ref={wrap}
        className={`graph-paper ${dragging ? "is-dragging" : ""}`}
        style={{ width: layout.width * k, height: layout.height * k }}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
      >
        <div className="graph-svg" onClick={onClick} onDoubleClick={onDoubleClick} dangerouslySetInnerHTML={{ __html: rendered.svg.replace(/width="[\d.]+pt" height="[\d.]+pt"/, `width="${layout.width * k}" height="${layout.height * k}"`) }} />
        <div className="graph-overlay">
          {layout.groups
            .filter((g) => p.selected.includes(g.seriesId))
            .map((g) => (
              <div key={g.seriesId} className="sel-box" style={{ left: (g.bounds.x - 3) * k, top: (g.bounds.y - 3) * k, width: (g.bounds.w + 6) * k, height: (g.bounds.h + 6) * k }} />
            ))}
          <div className="axis-grab y" title="Drag to rescale the Y axis" style={{ left: layout.yAxis.region.x * k, top: plot.y * k, width: (plot.x - layout.yAxis.region.x + 4) * k, height: plot.h * k }} onPointerDown={yAxisDrag} />
          {layout.xAxis && (
            <div className="axis-grab x" title="Drag to rescale the X axis" style={{ left: plot.x * k, top: (plot.y + plot.h - 4) * k, width: plot.w * k, height: 26 * k }} onPointerDown={xAxisDrag} />
          )}
          {columnGraph &&
            showHandles &&
            layout.groups.map((g) => (
              <div
                key={g.seriesId}
                className={`bar-handle ${dragging === "bar" ? "active" : ""}`}
                title="Drag to change the width of every bar"
                style={{ left: (g.cx + g.halfWidth) * k - 5, top: (g.bounds.y + g.bounds.h / 2) * k - 10 }}
                onPointerDown={barDrag(g.cx)}
              />
            ))}
          {showHandles && (
            <div className="corner-handle" title="Drag to resize the graph" style={{ left: (plot.x + plot.w) * k - 6, top: (plot.y + plot.h) * k - 6 }} onPointerDown={cornerDrag()} />
          )}
        </div>
      </div>
      <div className="graph-caption">
        {dragging === "bar" && `Bar width ${Math.round(spec.barWidth * 100)}% of each slot`}
        {dragging === "corner" && `Plot area ${(spec.plotWidth / 2.835).toFixed(0)} × ${(spec.plotHeight / 2.835).toFixed(0)} mm`}
        {dragging === "yaxis" && `Y axis ${layout.yAxis.min} to ${spec.yAxis.max}`}
        {dragging === "xaxis" && `X axis ${layout.xAxis?.min} to ${spec.xAxis.max}`}
        {!dragging && "Click a group to select it, Shift-click to add more, double-click or Ctrl/⌘+A to select all. Drag bar edges, the axes or the corner."}
      </div>
    </div>
  );
}

export function useRendered(spec: GraphSpec, table: DataTable, brackets: Bracket[], fits: FitCurve[]) {
  return useMemo(() => renderGraph(spec, table, { brackets, fits }), [spec, table, brackets, fits]);
}
