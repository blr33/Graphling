import { useEffect, useMemo, useRef, useState } from "react";
import { baseKind, journalIssues, presetName, ptToMm, PT_PER_MM as MM, renderGraph, resizeGraph, seriesColor, seriesIds, uid, type Annotation, type Bracket, type DataTable, type FitCurve, type GraphSpec } from "@graphling/plot";
import { AnnotationHandles, annotationTitle, makeAnnotation, moveAnnotation, type InsertKind } from "./AnnotationHandles";
import { round1, startDrag } from "./drag";
import { NumField } from "./FormatPanel";
import { InsertTools } from "./InsertTools";
import { SizeLine } from "./SizeLine";
import { AnnotationOptions, AxisOptions, GroupOptions, LegendCard, Popover, SeparatorOptions, TitleOptions } from "./ObjectOptions";

type Pop = { at: { x: number; y: number } } & ({ kind: "axis"; axis: "x" | "y" } | { kind: "group"; id: string } | { kind: "title" } | { kind: "ann"; id: string } | { kind: "width" } | { kind: "separator" } | { kind: "legend" });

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

/** Screen pixels per point before zooming: journal-size graphs are small, so they start larger than they print. */
export const baseScale = (g: GraphSpec) => (g.styleName === "Classic" ? 1.6 : 2.6);

export function GraphView(p: Props) {
  const { spec, table } = p;
  const rendered = useMemo(() => renderGraph(spec, table, { brackets: p.brackets, fits: p.fits }), [spec, table, p.brackets, p.fits]);
  const { layout } = rendered;
  const k = baseScale(spec) * p.zoom;
  const wrap = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [pop, setPop] = useState<Pop | null>(null);
  const [selAnn, setSelAnn] = useState<string[]>([]);
  // On a grouped graph each group is drawn once per category.
  const allIds = [...new Set(layout.groups.map((g) => g.seriesId))];
  const kind = baseKind(spec.kind);
  const anns = spec.annotations ?? [];
  const setAnns = (fn: (a: Annotation[]) => Annotation[], c?: string) => p.update((g) => ({ ...g, annotations: fn(g.annotations ?? []) }), c);
  useEffect(() => {
    setPop(null);
    setSelAnn([]);
  }, [spec.id]);

  // Keyboard: Ctrl/Cmd+A selects every group; Escape clears.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        p.setSelected(allIds);
      } else if (e.key === "Escape") {
        p.setSelected([]);
        setSelAnn([]);
      } else if ((e.key === "Delete" || e.key === "Backspace") && selAnn.length) {
        e.preventDefault();
        setAnns((a) => a.filter((x) => !selAnn.includes(x.id)));
        setSelAnn([]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [allIds.join("|"), selAnn.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  const toPt = (e: { clientX: number; clientY: number }) => {
    const r = wrap.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
  };

  const onClick = (e: React.MouseEvent) => {
    const el = (e.target as Element).closest("[data-series]");
    const id = el?.getAttribute("data-series");
    setSelAnn([]);
    if (!id) {
      p.setSelected([]);
      return;
    }
    if (e.shiftKey || e.metaKey || e.ctrlKey) p.setSelected(p.selected.includes(id) ? p.selected.filter((s) => s !== id) : [...p.selected, id]);
    else p.setSelected([id]);
  };

  // Double-click any object to open its options.
  const onDoubleClick = (e: React.MouseEvent) => {
    const id = (e.target as Element).closest("[data-series]")?.getAttribute("data-series");
    if (id) {
      p.setSelected([id]);
      setPop({ kind: "group", id, at: { x: e.clientX, y: e.clientY } });
    }
  };
  const openAxis = (axis: "x" | "y") => (e: React.MouseEvent) => (e.stopPropagation(), setPop({ kind: "axis", axis, at: { x: e.clientX, y: e.clientY } }));

  const addAnnotation = (kind: InsertKind, text?: string) => {
    const a = makeAnnotation(kind, uid("a"), { x: plot.x + plot.w / 2, y: plot.y + plot.h * 0.15 + (anns.length % 6) * spec.fontSize * 1.8 }, spec.fontSize, text);
    setAnns((list) => [...list, a]);
    setSelAnn([a.id]);
    p.setSelected([]);
  };

  /** Adds a character to the selected text, or as a new text box when no text is selected. */
  const addSymbol = (ch: string) => {
    const target = selAnn.length === 1 ? anns.find((a) => a.id === selAnn[0] && a.text) : undefined;
    if (target) setAnns((list) => list.map((a) => (a.id === target.id ? { ...a, text: (a.text ?? "") + ch } : a)));
    else addAnnotation("text", ch);
  };

  /** Data value at a position along an axis, rounded to 3 significant figures. */
  const valueAt = (axis: "x" | "y", pos: number) => {
    const ax = axis === "y" ? layout.yAxis : layout.xAxis!;
    const t = axis === "y" ? (plot.y + plot.h - pos) / plot.h : (pos - plot.x) / plot.w;
    const g = axis === "y" ? layout.yAxis.gap : undefined;
    if (g) {
      // Two-segment axis: each segment is linear on its own.
      const v = t <= g.t0 ? ax.min + (t / g.t0) * (g.from - ax.min) : t >= g.t1 ? g.to + ((t - g.t1) / (1 - g.t1)) * (ax.max - g.to) : g.from;
      return Number(v.toPrecision(3));
    }
    const v = ax.log ? Math.pow(10, Math.log10(ax.min) + t * (Math.log10(ax.max) - Math.log10(ax.min))) : ax.min + t * (ax.max - ax.min);
    return Number(v.toPrecision(3));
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
  const groupName = (id: string) => (table.kind === "column" ? table.columns.find((c) => c.id === id)?.name : table.datasets.find((d) => d.id === id)?.name) ?? "";
  const columnGraph = table.kind !== "xy";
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
      p.update((g) => resizeGraph(g, table, { brackets: p.brackets, fits: p.fits }, { plotWidth: w, plotHeight: h }), "size");
    });
  };

  // Dragging the Y axis stretches it: the value under the pointer follows the pointer.
  const yAxisDrag = (e: React.PointerEvent) => {
    const start = toPt(e);
    const ax = layout.yAxis;
    const t0 = (plot.y + plot.h - start.y) / plot.h;
    if (t0 <= 0.05) return;
    const g = ax.gap;
    if (g) {
      // On a two-segment axis, dragging the upper segment stretches that segment only.
      if (t0 <= g.t1 + 0.02) return;
      const v0 = g.to + ((t0 - g.t1) / (1 - g.t1)) * (ax.max - g.to);
      drag("yaxis", (pt) => {
        const t = Math.max(g.t1 + 0.02, (plot.y + plot.h - pt.y) / plot.h);
        const max = g.to + ((v0 - g.to) * (1 - g.t1)) / (t - g.t1);
        p.update((s) => ({ ...s, yAxis: { ...s.yAxis, max: Number(max.toPrecision(3)) } }), "yaxis");
      })(e);
      return;
    }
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
    <div className="graph-stage" onClick={(e) => e.target === e.currentTarget && (p.setSelected([]), setSelAnn([]))}>
      <div className="icon-bar draw-tools" role="toolbar" aria-label="Add to graph">
        <InsertTools onInsert={(kind) => addAnnotation(kind)} onSymbol={addSymbol} onTitle={spec.title ? null : () => p.update((g) => ({ ...g, title: g.name }))} />
      </div>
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
            .map((g, i) => (
              <div key={`${g.seriesId}-${i}`} className="sel-box" style={{ left: (g.bounds.x - 3) * k, top: (g.bounds.y - 3) * k, width: (g.bounds.w + 6) * k, height: (g.bounds.h + 6) * k }} />
            ))}
          <div className="axis-grab y" title="Drag to rescale the Y axis. Double-click for options." style={{ left: layout.yAxis.region.x * k, top: plot.y * k, width: (plot.x - layout.yAxis.region.x + 4) * k, height: plot.h * k }} onPointerDown={yAxisDrag} onDoubleClick={openAxis("y")} />
          {layout.xAxis && (
            <div className="axis-grab x" title="Drag to rescale the X axis. Double-click for options." style={{ left: plot.x * k, top: (plot.y + plot.h - 4) * k, width: plot.w * k, height: 26 * k }} onPointerDown={xAxisDrag} onDoubleClick={openAxis("x")} />
          )}
          {!layout.xAxis && (
            <div className="axis-grab xcat" title="Double-click for X axis options" style={{ left: plot.x * k, top: (plot.y + plot.h + 1) * k, width: plot.w * k, height: (layout.height - plot.y - plot.h - 2) * k }} onDoubleClick={openAxis("x")} />
          )}
          {columnGraph &&
            spec.kind !== "heatmap" &&
            showHandles &&
            layout.groups.map((g, i) => (
              <div
                key={`${g.seriesId}-${i}`}
                className={`bar-handle ${dragging === "bar" ? "active" : ""}`}
                title="Drag to change the width of every bar. Double-click to type a width."
                style={{ left: (g.cx + g.halfWidth) * k - 5, top: (g.bounds.y + g.bounds.h / 2) * k - 10 }}
                onPointerDown={barDrag(g.cx)}
                onDoubleClick={(e) => (e.stopPropagation(), setPop({ kind: "width", at: { x: e.clientX, y: e.clientY } }))}
              />
            ))}
          {(layout.separators ?? []).map((sp, i) => (
            <div
              key={`sep-${i}`}
              className="sep-grab"
              title="Control separator. Double-click for its style."
              style={{ left: sp.x * k - 4, top: sp.y1 * k, width: 8, height: Math.max(4, (sp.y2 - sp.y1) * k) }}
              onDoubleClick={(e) => (e.stopPropagation(), setPop({ kind: "separator", at: { x: e.clientX, y: e.clientY } }))}
            />
          ))}
          {layout.refLines.map((r) => (
            <div
              key={r.id}
              className={`ref-grab ${r.axis}`}
              title="Drag to move this line. Double-click for axis options."
              style={r.axis === "y" ? { left: plot.x * k, top: r.pos * k - 4, width: plot.w * k, height: 8 } : { left: r.pos * k - 4, top: plot.y * k, width: 8, height: plot.h * k }}
              onPointerDown={(e) => {
                setDragging("ref");
                startDrag(
                  e,
                  toPt,
                  (pt) => {
                    const v = valueAt(r.axis, r.axis === "y" ? pt.y : pt.x);
                    const key = r.axis === "y" ? "yAxis" : "xAxis";
                    p.update((g) => ({ ...g, [key]: { ...g[key], refLines: (g[key].refLines ?? []).map((x) => (x.id === r.id ? { ...x, value: v } : x)) } }), `ref-${r.id}`);
                  },
                  () => setDragging(null),
                );
              }}
              onDoubleClick={openAxis(r.axis)}
            />
          ))}
          {layout.title && (
            <div
              className="title-grab"
              title="Drag to move the title. Double-click to edit."
              style={{ left: (layout.title.x - 2) * k, top: (layout.title.y - 2) * k, width: (layout.title.w + 4) * k, height: (layout.title.h + 4) * k }}
              onPointerDown={(e) => {
                const o = spec.titleOffset ?? { dx: 0, dy: 0 };
                startDrag(e, toPt, (pt, s0) => p.update((g) => ({ ...g, titleOffset: { dx: round1(o.dx + pt.x - s0.x), dy: round1(o.dy + pt.y - s0.y) } }), "title-move"));
              }}
              onDoubleClick={(e) => (e.stopPropagation(), setPop({ kind: "title", at: { x: e.clientX, y: e.clientY } }))}
            />
          )}
          {layout.legend && (
            <div
              className="title-grab legend-grab"
              title="Drag to move the legend. Double-click for colours, symbols and position."
              style={{ left: (layout.legend.x - 2) * k, top: (layout.legend.y - 2) * k, width: (layout.legend.w + 4) * k, height: (layout.legend.h + 4) * k }}
              onPointerDown={(e) => {
                // Measured from the plot, so the legend stays put if the margins around the plot change.
                const from = { x: layout.legend!.x - plot.x, y: layout.legend!.y - plot.y };
                startDrag(e, toPt, (pt, s0) => p.update((g) => ({ ...g, legend: { ...g.legend, position: "free", x: round1(from.x + pt.x - s0.x), y: round1(from.y + pt.y - s0.y) } }), "legend-move"));
              }}
              onDoubleClick={(e) => (e.stopPropagation(), setPop({ kind: "legend", at: { x: e.clientX, y: e.clientY } }))}
            />
          )}
          <AnnotationHandles
            annotations={anns}
            bounds={layout.annotations}
            k={k}
            selected={selAnn}
            toPt={toPt}
            onSelect={(id, add) => {
              p.setSelected([]);
              setSelAnn((cur) => (add ? (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]) : [id]));
            }}
            onMove={(ids, dx, dy) => setAnns((list) => list.map((a) => (ids.includes(a.id) ? moveAnnotation(a, dx, dy) : a)), "ann-move")}
            onChange={(id, patch, c) => setAnns((list) => list.map((a) => (a.id === id ? { ...a, ...patch } : a)), c)}
            onOpen={(id, at) => setPop({ kind: "ann", id, at })}
          />
          {showHandles && (
            <div className="corner-handle" title="Drag to resize the graph. Text keeps its size." style={{ left: (plot.x + plot.w) * k - 6, top: (plot.y + plot.h) * k - 6 }} onPointerDown={cornerDrag()} />
          )}
        </div>
      </div>
      <div className="graph-caption">
        {dragging === "bar" && `Bar width ${Math.round(spec.barWidth * 100)}% of each slot`}
        {dragging === "corner" && `Plot area ${ptToMm(spec.plotWidth).toFixed(1)} × ${ptToMm(spec.plotHeight).toFixed(1)} mm. Text keeps its size.`}
        {dragging === "yaxis" && `Y axis ${layout.yAxis.min} to ${spec.yAxis.max}`}
        {dragging === "xaxis" && `X axis ${layout.xAxis?.min} to ${spec.xAxis.max}`}
        {dragging === "ref" && "Moving reference line"}
      </div>
      <SizeLine svg={rendered.svg} journal={presetName(spec.styleName)} issues={(m) => journalIssues(m, presetName(spec.styleName), false)} />
      {pop && (
        <Popover
          at={pop.at}
          title={pop.kind === "axis" ? `${pop.axis.toUpperCase()} axis` : pop.kind === "group" ? `Group: ${groupName(pop.id)}` : pop.kind === "title" ? "Title" : pop.kind === "separator" ? "Control separator" : pop.kind === "legend" ? "Legend" : pop.kind === "width" ? (kind === "scatter" ? "Mean line width" : kind === "violin" ? "Violin width" : kind === "box" ? "Box width" : "Bar width") : annotationTitle(anns.find((a) => a.id === pop.id))}
          onClose={() => setPop(null)}
        >
          {pop.kind === "axis" && <AxisOptions spec={spec} table={table} axis={pop.axis} update={p.update} />}
          {pop.kind === "title" && <TitleOptions spec={spec} update={p.update} />}
          {pop.kind === "separator" && <SeparatorOptions spec={spec} update={p.update} />}
          {pop.kind === "legend" && (
            <LegendCard spec={spec} byDefault={table.kind !== "column"} update={p.update} groups={seriesIds(table).map((id, i, all) => ({ id, name: groupName(id), color: seriesColor(spec.palette, i, all.length, spec.series[id]?.color) }))} />
          )}
          {pop.kind === "width" && <WidthOptions spec={spec} slot={layout.slot} update={p.update} />}
          {pop.kind === "group" && (
            <GroupOptions spec={spec} ids={allIds} names={allIds.map(groupName)} id={pop.id} color={seriesColor(spec.palette, Math.max(0, allIds.indexOf(pop.id)), allIds.length, spec.series[pop.id]?.color)} update={p.update} />
          )}
          {pop.kind === "ann" && anns.find((a) => a.id === pop.id) && (
            <AnnotationOptions
              a={anns.find((a) => a.id === pop.id)!}
              onChange={(patch, c) => setAnns((list) => list.map((a) => (a.id === pop.id ? { ...a, ...patch } : a)), c)}
              onDelete={() => {
                setAnns((list) => list.filter((a) => a.id !== pop.id));
                setPop(null);
              }}
            />
          )}
        </Popover>
      )}
    </div>
  );
}

/** Type an exact bar width: as a percent of each group's slot (kept when the graph is resized) or in millimetres. */
function WidthOptions({ spec, slot, update }: { spec: GraphSpec; slot: number; update: (fn: (g: GraphSpec) => GraphSpec, coalesce?: string) => void }) {
  const set = (w: number) => update((g) => ({ ...g, barWidth: Math.round(Math.min(1, Math.max(0.05, w)) * 1000) / 1000 }));
  return (
    <div className="width-options">
      <div className="pair">
        <NumField label="Percent of slot" value={Math.round(spec.barWidth * 1000) / 10} onChange={(v) => v !== null && set(v / 100)} placeholder="" />
        <NumField label="Width (mm)" value={Math.round(((spec.barWidth * slot) / MM) * 100) / 100} onChange={(v) => v !== null && set((v * MM) / slot)} placeholder="" />
      </div>
      <p className="note">Percent keeps bars in proportion when the graph is resized. Millimetres are the printed width. Every bar changes together.</p>
    </div>
  );
}

export function useRendered(spec: GraphSpec, table: DataTable, brackets: Bracket[], fits: FitCurve[]) {
  return useMemo(() => renderGraph(spec, table, { brackets, fits }), [spec, table, brackets, fits]);
}
