import { useEffect, useMemo, useRef, useState } from "react";
import { journalIssues, mmToPt, pageJournal, pageOverflow, presetName, ptToMm, PT_PER_MM as MM, type GraphSize, PAGE_SIZES, panelLetters, readingOrder, renderPage, snapMove, styleFor, uid, type Annotation, type SnapGuide, type GraphSpec, type LayoutItem, type LayoutPage, type PlacedSource, type Rect } from "@graphling/plot";
import { AnnotationHandles, annotationTitle, makeAnnotation, moveAnnotation, type InsertKind } from "./AnnotationHandles";
import { round1, startDrag, type Pt } from "./drag";
import { Icon } from "./Icons";
import { IconMenu } from "./IconMenu";
import { InsertTools } from "./InsertTools";
import { AnnotationOptions, Popover } from "./ObjectOptions";
import { SizeLine } from "./SizeLine";

/** Screen pixels per point on a layout page before zooming. */
export const PAGE_SCALE = 1.6;

type PageUpdate = (fn: (p: LayoutPage) => LayoutPage, coalesce?: string) => void;

interface Props {
  page: LayoutPage;
  graphs: GraphSpec[];
  sources: Map<string, PlacedSource>;
  update: PageUpdate;
  selected: string[];
  setSelected: (ids: string[]) => void;
  onOpenGraph: (graphId: string) => void;
  /** Changes a graph's own size; its text keeps its size. */
  onResizeGraph: (graphId: string, size: GraphSize, coalesce?: string) => void;
  /** Turns graphs that an older version scaled (text and all) into resized graphs with full-size text. */
  onRestoreText: () => void;
  /** Sets each graph's panel letter (graph id → letter). */
  onPanelLetters: (letters: Map<string, string>) => void;
  zoom: number;
}

/** Dragging the page edge moves in whole millimetres. */
const wholeMm = (pt: number) => mmToPt(Math.max(25, Math.round(ptToMm(pt))));

const intersects = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Next free spot for a new graph: to the right of the last one if it fits, else on a new row. */
export function nextSlot(page: LayoutPage, sources: Map<string, PlacedSource>, w: number): Pt {
  const graphs = page.items.filter((i) => i.kind === "graph");
  if (!graphs.length) return { x: 8, y: 8 };
  const boxes = graphs.map((g) => ({ g, w: (sources.get(g.graphId)?.width ?? 100) * g.scale, h: (sources.get(g.graphId)?.height ?? 80) * g.scale }));
  const rowY = Math.max(...boxes.map((b) => b.g.y));
  const row = boxes.filter((b) => Math.abs(b.g.y - rowY) < 1);
  const right = Math.max(...row.map((b) => b.g.x + b.w));
  if (right + 4 + w <= page.width) return { x: right + 4, y: rowY };
  return { x: 8, y: Math.max(...boxes.map((b) => b.g.y + b.h)) + 4 };
}

/** Places every graph on the page in reading order, left to right, top to bottom. */
export function arrange(page: LayoutPage, sources: Map<string, PlacedSource>): LayoutPage {
  let out: LayoutPage = { ...page, items: page.items.filter((i) => i.kind !== "graph") };
  for (const it of page.items) {
    if (it.kind !== "graph") continue;
    const w = (sources.get(it.graphId)?.width ?? 100) * it.scale;
    const at = nextSlot(out, sources, w);
    out = { ...out, items: [...out.items, { ...it, x: round1(at.x), y: round1(at.y) }] };
  }
  return out;
}

export function LayoutView(p: Props) {
  const { page, sources } = p;
  const k = PAGE_SCALE * p.zoom;
  const wrap = useRef<HTMLDivElement>(null);
  const rendered = useMemo(() => renderPage(page, sources), [page, sources]);
  const boundsOf = new Map(rendered.bounds.map((b) => [b.id, b.bounds]));
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [pop, setPop] = useState<{ id: string; at: Pt } | null>(null);
  const anns = page.items.filter((i): i is Annotation => i.kind !== "graph");
  const [guides, setGuides] = useState<SnapGuide[]>([]);
  // Holding Alt (Option) while dragging turns snapping off.
  const alt = useRef(false);
  useEffect(() => {
    const on = (e: KeyboardEvent) => (alt.current = e.altKey);
    window.addEventListener("keydown", on);
    window.addEventListener("keyup", on);
    return () => (window.removeEventListener("keydown", on), window.removeEventListener("keyup", on));
  }, []);
  const union = (ids: string[]) => {
    const bs = ids.map((id) => boundsOf.get(id)).filter((b): b is Rect => !!b);
    if (!bs.length) return null;
    const x = Math.min(...bs.map((b) => b.x));
    const y = Math.min(...bs.map((b) => b.y));
    return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
  };
  const letterPanels = () => {
    const graphs = page.items.filter((i): i is Extract<LayoutItem, { kind: "graph" }> => i.kind === "graph");
    const ordered = readingOrder(graphs, (g) => boundsOf.get(g.id) ?? { x: g.x, y: g.y, w: 1, h: 1 });
    const upper = styleFor(p.graphs.find((g) => g.id === ordered[0]?.graphId)?.styleName).panelLabelUpper;
    const letters = panelLetters(ordered.length, upper);
    p.onPanelLetters(new Map(ordered.map((g, i) => [g.graphId, letters[i]])));
  };

  const toPt = (e: { clientX: number; clientY: number }) => {
    const r = wrap.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
  };
  const moveItems = (ids: string[], dx: number, dy: number, key = "move") =>
    p.update(
      (pg) => ({
        ...pg,
        items: pg.items.map((i) =>
          !ids.includes(i.id)
            ? i
            : i.kind === "graph"
              ? { ...i, x: round1(i.x + dx), y: round1(i.y + dy) }
              : moveAnnotation(i, dx, dy),
        ),
      }),
      key,
    );
  const add = (item: LayoutItem) => {
    p.update((pg) => ({ ...pg, items: [...pg.items, item] }));
    p.setSelected([item.id]);
  };
  const insert = (kind: InsertKind, text?: string) => add(makeAnnotation(kind, uid("a"), { x: page.width / 2, y: (kind === "text" ? 20 : page.height / 2) + (anns.length % 6) * 14 }, 7, text));
  /** Adds a character to the selected text, or as a new text box when no text is selected. */
  const addSymbol = (ch: string) => {
    const target = p.selected.length === 1 ? anns.find((a) => a.id === p.selected[0] && a.text) : undefined;
    if (target) p.update((pg) => ({ ...pg, items: pg.items.map((i) => (i.id === target.id && i.kind !== "graph" ? { ...i, text: (i.text ?? "") + ch } : i)) }));
    else insert("text", ch);
  };
  const select = (id: string, additive: boolean) => p.setSelected(additive ? (p.selected.includes(id) ? p.selected.filter((x) => x !== id) : [...p.selected, id]) : [id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        p.setSelected(page.items.map((i) => i.id));
      } else if (e.key === "Escape") p.setSelected([]);
      else if ((e.key === "Delete" || e.key === "Backspace") && p.selected.length) {
        e.preventDefault();
        p.update((pg) => ({ ...pg, items: pg.items.filter((i) => !p.selected.includes(i.id)) }));
        p.setSelected([]);
      } else if (e.key.startsWith("Arrow") && p.selected.length) {
        e.preventDefault();
        const d = e.shiftKey ? 10 : 1;
        const [dx, dy] = e.key === "ArrowLeft" ? [-d, 0] : e.key === "ArrowRight" ? [d, 0] : e.key === "ArrowUp" ? [0, -d] : [0, d];
        moveItems(p.selected, dx, dy, "nudge");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Dragging on empty page space draws a selection rectangle.
  const onBackgroundDown = (e: React.PointerEvent) => {
    if (e.target !== e.currentTarget) return;
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    const before = additive ? p.selected : [];
    if (!additive) p.setSelected([]);
    startDrag(
      e,
      toPt,
      (pt, s) => {
        const r = { x: Math.min(pt.x, s.x), y: Math.min(pt.y, s.y), w: Math.abs(pt.x - s.x), h: Math.abs(pt.y - s.y) };
        setMarquee(r);
        const hit = rendered.bounds.filter((b) => intersects(r, b.bounds)).map((b) => b.id);
        p.setSelected([...new Set([...before, ...hit])]);
      },
      () => setMarquee(null),
    );
  };

  const placeGraph = (graphId: string) => {
    const src = sources.get(graphId);
    if (!src) return;
    // Always placed at its own size. If it is wider than the page, the size line below says so.
    const at = nextSlot(page, sources, src.width);
    add({ id: uid("i"), kind: "graph", graphId, x: round1(at.x), y: round1(at.y), scale: 1 });
  };
  const sizeName = PAGE_SIZES.find((s) => Math.abs(s.width - page.width) < 0.1 && Math.abs(s.height - page.height) < 0.1)?.name ?? "";
  const journal = pageJournal(page, presetName(p.graphs.find((g) => page.items.some((i) => i.kind === "graph" && i.graphId === g.id))?.styleName));
  const graphOf = (itemId: string) => {
    const it = page.items.find((i) => i.id === itemId);
    return it?.kind === "graph" ? p.graphs.find((g) => g.id === it.graphId) : undefined;
  };
  const overflow = pageOverflow(page, sources);
  const scaled = page.items.filter((i) => i.kind === "graph" && Math.abs(i.scale - 1) > 0.001);
  const chosen = p.selected.length === 1 ? graphOf(p.selected[0]) : undefined;
  const chosenSize = chosen && sources.get(chosen.id);
  const popItem = pop ? anns.find((a) => a.id === pop.id) : undefined;

  return (
    <div className="layout-view">
      <div className="icon-bar layout-tools" role="toolbar" aria-label="Layout tools">
        <IconMenu
          label="Add a graph"
          icon={<Icon name="addGraph" />}
          items={p.graphs.length ? p.graphs.map((g) => ({ label: g.name, icon: <Icon name="graph" />, run: () => placeGraph(g.id) })) : [{ label: "No graphs yet", disabled: true }]}
        />
        <span className="sep" />
        <InsertTools onInsert={(kind) => insert(kind)} onSymbol={addSymbol} />
        <span className="sep" />
        <IconMenu
          label="Arrange"
          icon={<Icon name="arrange" />}
          items={[
            { label: "Line up in rows", icon: <Icon name="arrange" />, run: () => p.update((pg) => arrange(pg, sources)) },
            { label: "Letter the panels", icon: <Icon name="letters" />, hint: "Letter the graphs a, b, c… (or A, B, C… for Science and Cell styles) in reading order", run: letterPanels },
          ]}
        />
        <IconMenu
          label="Page size"
          icon={<Icon name="page" />}
          items={[
            ...PAGE_SIZES.map((s) => ({ label: s.name, checked: s.name === sizeName, run: () => p.update((pg) => ({ ...pg, width: s.width, height: s.height })) })),
            "sep",
            {
              custom: (
                <>
                  <MmInput label="Page width (mm)" value={page.width} onChange={(v) => p.update((pg) => ({ ...pg, width: v }))} />
                  ×
                  <MmInput label="Page height (mm)" value={page.height} onChange={(v) => p.update((pg) => ({ ...pg, height: v }))} />
                  mm
                </>
              ),
            },
          ]}
        />
      </div>
      <div className="page-stage">
        <div className="ruler-frame">
        <Ruler length={page.width} k={k} axis="x" />
        <Ruler length={page.height} k={k} axis="y" />
        <div ref={wrap} className="page-paper" style={{ width: page.width * k, height: page.height * k }}>
          <div className="graph-svg" dangerouslySetInnerHTML={{ __html: rendered.svg.replace(/width="[\d.]+pt" height="[\d.]+pt"/, `width="${page.width * k}" height="${page.height * k}"`) }} />
          <div className="graph-overlay" onPointerDown={onBackgroundDown}>
            {page.items.map((it) => {
              if (it.kind !== "graph") return null;
              const b = boundsOf.get(it.id);
              if (!b) return null;
              const on = p.selected.includes(it.id);
              return (
                <div key={it.id}>
                  <div
                    className={`item-hit ${on ? "on" : ""}`}
                    data-item-hit={it.id}
                    title="Drag to move. Double-click to edit this graph."
                    style={{ left: b.x * k, top: b.y * k, width: b.w * k, height: b.h * k }}
                    onPointerDown={(e) => {
                      const additive = e.shiftKey || e.metaKey || e.ctrlKey;
                      if (!on || additive) select(it.id, additive);
                      const ids = on && !additive ? p.selected : [it.id];
                      const box0 = union(ids);
                      const others = rendered.bounds.filter((b) => !ids.includes(b.id) && page.items.find((i) => i.id === b.id)?.kind === "graph").map((b) => b.bounds);
                      let last = { x: 0, y: 0 };
                      startDrag(
                        e,
                        toPt,
                        (pt, s) => {
                          let dx = pt.x - s.x;
                          let dy = pt.y - s.y;
                          if (box0 && !alt.current) {
                            const snapped = snapMove(box0, dx, dy, others, page, 5 / k);
                            dx = snapped.dx;
                            dy = snapped.dy;
                            setGuides(snapped.guides);
                          } else setGuides([]);
                          dx = round1(dx);
                          dy = round1(dy);
                          moveItems(ids, dx - last.x, dy - last.y);
                          last = { x: dx, y: dy };
                        },
                        () => setGuides([]),
                      );
                    }}
                    onDoubleClick={() => p.onOpenGraph(it.graphId)}
                  />
                  {on && (
                    <div
                      className="item-corner"
                      title="Drag to resize this graph. Text keeps its size. Hold Shift to keep the proportions."
                      style={{ left: (b.x + b.w) * k - 6, top: (b.y + b.h) * k - 6 }}
                      onPointerDown={(e) => {
                        const g0 = p.graphs.find((g) => g.id === it.graphId);
                        if (!g0) return;
                        const shift = e.shiftKey;
                        startDrag(e, toPt, (pt, s) => {
                          const plotWidth = g0.plotWidth + (pt.x - s.x) / it.scale;
                          const plotHeight = shift ? (g0.plotHeight * plotWidth) / g0.plotWidth : g0.plotHeight + (pt.y - s.y) / it.scale;
                          p.onResizeGraph(it.graphId, { plotWidth, plotHeight }, "size");
                        });
                      }}
                    />
                  )}
                </div>
              );
            })}
            <AnnotationHandles
              annotations={anns}
              bounds={rendered.bounds.filter((b) => anns.some((a) => a.id === b.id))}
              k={k}
              selected={p.selected}
              toPt={toPt}
              onSelect={select}
              onMove={(ids, dx, dy) => moveItems(ids, dx, dy)}
              onChange={(id, patch, c) => p.update((pg) => ({ ...pg, items: pg.items.map((i) => (i.id === id ? ({ ...i, ...patch } as LayoutItem) : i)) }), c)}
              onOpen={(id, at) => setPop({ id, at })}
            />
            <div
              className="page-corner"
              title="Drag to resize the page"
              style={{ left: page.width * k - 6, top: page.height * k - 6 }}
              onPointerDown={(e) =>
                startDrag(e, toPt, (pt) => p.update((pg) => ({ ...pg, width: wholeMm(pt.x), height: wholeMm(pt.y) }), "page-size"))
              }
            />
            {marquee && <div className="marquee" style={{ left: marquee.x * k, top: marquee.y * k, width: marquee.w * k, height: marquee.h * k }} />}
            {guides.map((g, i) => (
              <div key={i} className={`snap-guide ${g.axis}`} style={g.axis === "x" ? { left: g.at * k } : { top: g.at * k }} />
            ))}
          </div>
        </div>
        </div>
      </div>
      <SizeLine
        svg={rendered.svg}
        journal={journal}
        issues={(m) => [
          ...(scaled.length ? [<>{scaled.length === 1 ? "One graph was" : `${scaled.length} graphs were`} scaled in an older version, text included. <button className="link" onClick={p.onRestoreText}>Restore text size</button></>] : []),
          ...overflow.map((o) => `“${graphOf(o.id)?.name ?? "A text box or line"}” runs ${ptToMm(o.by).toFixed(1)} mm past the page edge and will be cut off.`),
          ...journalIssues(m, journal, true),
        ]}
      />
      {chosen && chosenSize && (
        <div className="item-size">
          <b>{chosen.name}</b>
          <MmInput label="Graph width (mm)" value={chosenSize.width} onChange={(v) => p.onResizeGraph(chosen.id, { width: v })} min={10} />
          ×
          <MmInput label="Graph height (mm)" value={chosenSize.height} onChange={(v) => p.onResizeGraph(chosen.id, { height: v })} min={10} />
          mm. Text keeps its size.
        </div>
      )}
      <p className="hint layout-hint">Graphs snap to each other's edges and centres, to a 3 mm gap, and to the page. Hold Alt (Option) while dragging to place freely.</p>
      {pop && popItem && (
        <Popover at={pop.at} title={annotationTitle(popItem)} onClose={() => setPop(null)}>
          <AnnotationOptions
            a={popItem}
            onChange={(patch, c) => p.update((pg) => ({ ...pg, items: pg.items.map((i) => (i.id === pop.id ? ({ ...i, ...patch } as LayoutItem) : i)) }), c)}
            onDelete={() => {
              p.update((pg) => ({ ...pg, items: pg.items.filter((i) => i.id !== pop.id) }));
              setPop(null);
            }}
          />
        </Popover>
      )}
    </div>
  );
}

function MmInput(props: { label: string; value: number; onChange: (pt: number) => void; min?: number }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      className="mm"
      aria-label={props.label}
      title={props.label}
      inputMode="decimal"
      value={draft ?? String(Number(ptToMm(props.value).toFixed(1)))}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const v = Number(draft);
        if (draft !== null && Number.isFinite(v) && v >= (props.min ?? 25) && v <= 1000) props.onChange(mmToPt(v));
        setDraft(null);
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

/** Millimetre ruler along the top (x) or left (y) of the page: a tick every mm, longer every 5, numbered every 10. */
function Ruler({ length, k, axis }: { length: number; k: number; axis: "x" | "y" }) {
  const mm = Math.floor(length / MM);
  const pxPerMm = MM * k;
  const every = pxPerMm < 2 ? 5 : 1;
  const ticks = [];
  for (let i = 0; i <= mm; i += every) {
    const len = i % 10 === 0 ? 10 : i % 5 === 0 ? 6 : 3;
    const pos = i * pxPerMm;
    ticks.push(
      <div key={i} className="tick" style={axis === "x" ? { left: pos, height: len } : { top: pos, width: len }}>
        {i % 10 === 0 && i > 0 && <span>{i}</span>}
      </div>,
    );
  }
  return (
    <div className={`ruler ruler-${axis}`} style={axis === "x" ? { width: length * k } : { height: length * k }} aria-hidden="true">
      {ticks}
    </div>
  );
}
