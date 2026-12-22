import { useEffect, useRef, type ReactNode } from "react";
import { baseKind, DEFAULT_LEGEND, type LegendOptions, DEFAULT_SEPARATOR, DEFAULT_VALUE_LABELS, hiddenByLog, isCallout, isOpenShape, suggestGap, uid, type AxisGap, type Annotation, type AxisSpec, type DataTable, type GraphSpec, type LineDash, type RefLine, type ScaleName, type SeriesFormat, type TickFormat } from "@graphling/plot";
import { NumField } from "./FormatPanel";

type GraphUpdate = (fn: (g: GraphSpec) => GraphSpec, coalesce?: string) => void;

/**
 * A small floating options card that opens where the user double-clicked.
 * It does not block the rest of the window: changes apply as you type, and
 * clicking elsewhere or pressing Escape closes it.
 */
export function Popover(props: { at: { x: number; y: number }; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    const onDown = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && props.onClose();
    window.addEventListener("keydown", onKey);
    // Delay so the double-click that opened the card does not close it.
    const t = setTimeout(() => window.addEventListener("pointerdown", onDown), 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [props.onClose]); // eslint-disable-line react-hooks/exhaustive-deps
  const w = 300;
  const left = Math.max(8, Math.min(props.at.x + 12, window.innerWidth - w - 8));
  const top = Math.max(8, Math.min(props.at.y - 20, window.innerHeight - 460));
  return (
    <div ref={ref} className="popover" role="dialog" aria-label={props.title} style={{ left, top, width: w }}>
      <div className="popover-head">
        <strong>{props.title}</strong>
        <button className="icon" onClick={props.onClose} aria-label="Close">×</button>
      </div>
      <div className="popover-body">{props.children}</div>
    </div>
  );
}

const DASHES: [LineDash, string][] = [["solid", "Solid"], ["dashed", "Dashed"], ["dotted", "Dotted"]];

/** Axis scales, with the short name used on buttons and the full name used in menus. */
export const SCALES: { id: ScaleName; short: string; label: string }[] = [
  { id: "linear", short: "Linear", label: "Linear" },
  { id: "log2", short: "Log 2", label: "Log 2" },
  { id: "log10", short: "Log 10", label: "Log 10" },
  { id: "ln", short: "Ln", label: "Natural log (ln)" },
];

/** Changing the scale clears the typed range, which rarely suits the new scale. */
export const withScale = (ax: AxisSpec, scale: ScaleName): AxisSpec => ({ ...ax, scale, min: null, max: null, tickInterval: null });

const TICK_EXAMPLES: Record<Exclude<ScaleName, "linear">, [string, string, string]> = {
  log10: ["10, 100, 1000", "10¹, 10², 10³", "1, 2, 3"],
  log2: ["2, 4, 8", "2¹, 2², 2³", "1, 2, 3"],
  ln: ["2.718, 7.389, 20.09", "e¹, e², e³", "1, 2, 3"],
};

/** Settings that only a log axis has, and a note when some values cannot be shown on it. */
export function LogOptions(props: { spec: GraphSpec; table: DataTable; axis: "x" | "y"; update: GraphUpdate }) {
  const { spec, axis } = props;
  const key = axis === "y" ? "yAxis" : "xAxis";
  const ax = spec[key];
  if (ax.scale === "linear") return null;
  const [num, pow, exp] = TICK_EXAMPLES[ax.scale];
  const set = (patch: Partial<AxisSpec>) => props.update((g) => ({ ...g, [key]: { ...g[key], ...patch } }));
  const hidden = hiddenByLog(spec, props.table)[axis];
  return (
    <>
      <label className="field wide">
        <span>Tick labels</span>
        <select aria-label={`${axis.toUpperCase()} tick labels`} value={ax.tickFormat ?? "auto"} onChange={(e) => set({ tickFormat: e.target.value as TickFormat })}>
          <option value="auto">Automatic</option>
          <option value="number">Values ({num})</option>
          <option value="power">Powers ({pow})</option>
          <option value="exponent">Exponents only ({exp})</option>
        </select>
      </label>
      {ax.scale === "log10" && (
        <label className="check">
          <input type="checkbox" checked={ax.minorTicks !== false} onChange={(e) => set({ minorTicks: e.target.checked })} /> Minor ticks
        </label>
      )}
      {hidden > 0 && (
        <p className="note" data-role="log-hidden">
          {hidden === 1 ? `1 ${axis.toUpperCase()} value is` : `${hidden} ${axis.toUpperCase()} values are`} zero or negative and cannot be drawn on a log axis.
          {axis === "y" ? " Means and error bars still include them." : " If your X values are already logarithms, keep this axis linear."}
        </p>
      )}
      {((ax.min !== null && ax.min <= 0) || (ax.max !== null && ax.max <= 0)) && <p className="note">A log axis needs limits above zero, so the zero or negative limit is ignored.</p>}
    </>
  );
}

/** Axis options, as in Prism's Format Axes dialog: scale, range, ticks and reference lines. */
export function AxisOptions(props: { spec: GraphSpec; table: DataTable; axis: "x" | "y"; update: GraphUpdate }) {
  const { spec, axis, update } = props;
  const key = axis === "y" ? "yAxis" : "xAxis";
  const ax: AxisSpec = spec[key];
  const set = (patch: Partial<AxisSpec>, c?: string) => update((g) => ({ ...g, [key]: { ...g[key], ...patch } }), c);
  const categorical = axis === "x" && props.table.kind !== "xy";
  const refs = ax.refLines ?? [];
  const setRef = (id: string, patch: Partial<RefLine>, c?: string) => set({ refLines: refs.map((r) => (r.id === id ? { ...r, ...patch } : r)) }, c);
  return (
    <>
      <label className="field wide">
        <span>Title</span>
        <input value={ax.title} placeholder={axis === "x" && props.table.kind === "xy" ? props.table.xTitle : ""} onChange={(e) => set({ title: e.target.value }, `${axis}title`)} />
      </label>
      {!categorical && (
        <>
          <div className="seg small" role="group" aria-label="Scale">
            {SCALES.map((s) => (
              <button key={s.id} className={ax.scale === s.id ? "on" : ""} title={s.label} onClick={() => set(withScale(ax, s.id))}>
                {s.short}
              </button>
            ))}
          </div>
          <LogOptions spec={spec} table={props.table} axis={axis} update={update} />
          <div className="pair">
            <NumField label="Minimum" value={ax.min} onChange={(v) => set({ min: v })} />
            <NumField label="Maximum" value={ax.max} onChange={(v) => set({ max: v })} />
          </div>
          {ax.scale === "linear" && <NumField label="Major tick interval" value={ax.tickInterval ?? null} onChange={(v) => set({ tickInterval: v && v > 0 ? v : null })} />}
        </>
      )}
      <div className="pair">
        <NumField label="Tick length (pt)" value={ax.tickLength ?? null} placeholder="Style default" onChange={(v) => set({ tickLength: v === null ? null : Math.max(0, Math.min(20, v)) })} />
        <NumField label="Tick label size (pt)" value={ax.tickLabelSize ?? null} placeholder="Style default" onChange={(v) => set({ tickLabelSize: v === null ? null : Math.max(4, Math.min(36, v)) })} />
      </div>
      {categorical && (
        <label className="field wide">
          <span>Group label angle</span>
          <div className="seg small" role="group" aria-label="Label angle">
            {(["auto", 0, 45, 90] as const).map((a) => (
              <button key={a} className={(ax.labelAngle ?? "auto") === a ? "on" : ""} onClick={() => set({ labelAngle: a })}>
                {a === "auto" ? "Auto" : a === 0 ? "Flat" : `${a}°`}
              </button>
            ))}
          </div>
        </label>
      )}
      {axis === "y" && ax.scale === "linear" && <GapOptions ax={ax} table={props.table} set={set} />}
      {(ax.min !== null || ax.max !== null || ax.tickInterval) && (
        <button className="link" onClick={() => set({ min: null, max: null, tickInterval: null })}>Reset to automatic range and ticks</button>
      )}
      {!categorical && (
        <div className="ref-lines">
          <h4>Reference lines</h4>
          {refs.map((r) => (
            <div key={r.id} className="ref-line-row">
              <NumField label="At" value={r.value} onChange={(v) => v !== null && setRef(r.id, { value: v })} placeholder="" />
              <label className="field">
                <span>Line</span>
                <select value={r.dash} onChange={(e) => setRef(r.id, { dash: e.target.value as LineDash })}>
                  {DASHES.map(([d, l]) => <option key={d} value={d}>{l}</option>)}
                </select>
              </label>
              <label className="field narrow">
                <span>Color</span>
                <input type="color" value={r.color} onChange={(e) => setRef(r.id, { color: e.target.value }, `ref-${r.id}-color`)} />
              </label>
              <NumField label="Width" value={r.width} onChange={(v) => v && setRef(r.id, { width: Math.max(0.1, Math.min(6, v)) })} placeholder="" />
              <button className="icon" title="Remove this line" onClick={() => set({ refLines: refs.filter((x) => x.id !== r.id) })}>×</button>
              <label className="field wide label-in">
                <input value={r.label ?? ""} placeholder="Label (optional)" onChange={(e) => setRef(r.id, { label: e.target.value }, `ref-${r.id}-label`)} />
              </label>
            </div>
          ))}
          <button
            onClick={() => {
              const v = refDefault(spec, axis);
              set({ refLines: [...refs, { id: uid("r"), value: v, dash: "dashed", color: "#000000", width: 0.5 }] });
            }}
          >
            + Add line
          </button>
          <p className="note">Drag a line on the graph to move it.</p>
        </div>
      )}
    </>
  );
}

/** A sensible first value for a new reference line: the middle of the visible range. */
const GAP_CHOICES: [string, string][] = [
  ["none", "One continuous axis"],
  ["straight", "Two segments, plain gap"],
  ["slash", "Two segments, / marks"],
  ["backslash", "Two segments, \\ marks"],
];

/** Largest value in each group (column graphs) or data set (XY graphs). */
function groupMaxima(table: DataTable): number[] {
  const nums = (cells: unknown[]) => cells.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (table.kind === "column") return table.columns.map((c) => Math.max(...nums(c.values)));
  return table.datasets.map((d) => Math.max(...nums(d.values.flat())));
}

/** Gaps: split the Y axis into two segments so very different values fit on one graph. */
function GapOptions(props: { ax: AxisSpec; table: DataTable; set: (patch: Partial<AxisSpec>, c?: string) => void }) {
  const { ax, set } = props;
  const g = ax.gap ?? null;
  const setGap = (patch: Partial<AxisGap>) => g && set({ gap: { ...g, ...patch } });
  const bad = g && !(g.to > g.from);
  return (
    <div className="gap-options">
      <label className="field wide">
        <span>Gaps</span>
        <select
          aria-label="Gaps"
          value={g ? g.style : "none"}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "none") return set({ gap: null });
            set({ gap: { ...(g ?? { ...suggestGap(groupMaxima(props.table)), lowerPercent: 50 }), style: v as AxisGap["style"] } });
          }}
        >
          {GAP_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      {g && (
        <>
          <div className="pair">
            <NumField label="Gap from" value={g.from} placeholder="" onChange={(v) => v !== null && setGap({ from: v })} />
            <NumField label="Gap to" value={g.to} placeholder="" onChange={(v) => v !== null && setGap({ to: v })} />
          </div>
          <NumField label="Lower segment (% of height)" value={g.lowerPercent} placeholder="50" onChange={(v) => setGap({ lowerPercent: v === null ? 50 : Math.max(10, Math.min(90, v)) })} />
          <p className="note">{bad ? "\"Gap to\" must be larger than \"Gap from\"." : "Values between the two numbers are left out. The axis needs data above \"Gap to\"."}</p>
        </>
      )}
    </div>
  );
}

function refDefault(spec: GraphSpec, axis: "x" | "y") {
  const ax = axis === "y" ? spec.yAxis : spec.xAxis;
  if (ax.min !== null && ax.max !== null) return Number(((ax.min + ax.max) / 2).toPrecision(3));
  return axis === "y" ? (ax.scale === "linear" ? 50 : 1) : ax.scale === "linear" ? 0 : 1;
}

export function AnnotationOptions(props: { a: Annotation; onChange: (patch: Partial<Annotation>, coalesce?: string) => void; onDelete: () => void }) {
  const { a, onChange } = props;
  const open = isOpenShape(a.shape);
  return (
    <>
      {a.kind === "shape" && !open && (
        <>
          <label className="field wide">
            <span>Text inside</span>
            <textarea rows={2} value={a.text ?? ""} onChange={(e) => onChange({ text: e.target.value }, `${a.id}-text`)} />
          </label>
          <div className="pair">
            <NumField label="Text size (pt)" value={a.fontSize ?? 7} onChange={(v) => v && onChange({ fontSize: Math.max(4, Math.min(72, v)) })} placeholder="" />
            <label className="field narrow">
              <span>Fill</span>
              <input type="color" value={a.fillColor ?? "#ffffff"} onChange={(e) => onChange({ fillColor: e.target.value }, `${a.id}-fill`)} />
            </label>
          </div>
          <label className="check">
            <input type="checkbox" checked={!a.fillColor} onChange={(e) => onChange({ fillColor: e.target.checked ? undefined : "#ffffff" })} /> No fill
          </label>
        </>
      )}
      {a.kind === "text" ? (
        <>
          <label className="field wide">
            <span>Text</span>
            <textarea rows={2} value={a.text ?? ""} autoFocus onChange={(e) => onChange({ text: e.target.value }, `${a.id}-text`)} />
          </label>
          <div className="pair">
            <NumField label="Size (pt)" value={a.fontSize ?? 7} onChange={(v) => v && onChange({ fontSize: Math.max(4, Math.min(72, v)) })} placeholder="" />
            <label className="field narrow">
              <span>Color</span>
              <input type="color" value={a.color} onChange={(e) => onChange({ color: e.target.value }, `${a.id}-color`)} />
            </label>
          </div>
          <label className="check">
            <input type="checkbox" checked={!!a.bold} onChange={(e) => onChange({ bold: e.target.checked })} /> Bold
          </label>
        </>
      ) : (
        <>
          {a.kind !== "shape" && (
            <label className="field wide">
              <span>Ends</span>
              <select value={a.kind === "line" ? "none" : a.bothEnds ? "both" : "end"} onChange={(e) => onChange({ kind: e.target.value === "none" ? "line" : "arrow", bothEnds: e.target.value === "both" || undefined })}>
                <option value="none">Plain line</option>
                <option value="end">Arrowhead at one end</option>
                <option value="both">Arrowheads at both ends</option>
              </select>
            </label>
          )}
          <div className="pair">
            <label className="field">
              <span>Style</span>
              <select value={a.dash ?? "solid"} onChange={(e) => onChange({ dash: e.target.value as LineDash })}>
                {DASHES.map(([d, l]) => <option key={d} value={d}>{l}</option>)}
              </select>
            </label>
            <NumField label="Width (pt)" value={a.width ?? 0.75} onChange={(v) => v && onChange({ width: Math.max(0.1, Math.min(8, v)) })} placeholder="" />
            <label className="field narrow">
              <span>Color</span>
              <input type="color" value={a.color} onChange={(e) => onChange({ color: e.target.value }, `${a.id}-color`)} />
            </label>
          </div>
          <p className="note">{a.kind === "shape" ? `Drag a corner to resize it. Hold Shift for equal sides.${isCallout(a.shape) ? " Drag the point of the tail to aim it." : ""}` : "Drag either end to aim it. Hold Shift to keep it straight or at 45°."}</p>
        </>
      )}
      <button className="danger-link link" onClick={props.onDelete}>Delete</button>
    </>
  );
}

export function GroupOptions(props: { spec: GraphSpec; ids: string[]; names: string[]; id: string; color: string; update: GraphUpdate }) {
  const pointDefault = baseKind(props.spec.kind) === "scatter" ? props.color : "#ffffff";
  const { spec, id, update } = props;
  const setFor = (targets: string[], patch: SeriesFormat, c?: string) =>
    update((g) => {
      const series = { ...g.series };
      for (const t of targets) series[t] = { ...series[t], ...patch };
      return { ...g, series };
    }, c);
  return (
    <>
      <div className="pair">
        <label className="field narrow">
          <span>Color</span>
          <input type="color" value={props.color} onChange={(e) => setFor([id], { color: e.target.value }, `${id}-gcolor`)} />
        </label>
        <label className="field">
          <span>Symbol</span>
          <select value={spec.series[id]?.symbol ?? ""} onChange={(e) => setFor([id], { symbol: (e.target.value || undefined) as SeriesFormat["symbol"] })}>
            <option value="">Default</option>
            <option value="circle">Circle</option>
            <option value="square">Square</option>
            <option value="triangle">Triangle</option>
            <option value="diamond">Diamond</option>
          </select>
        </label>
      </div>
      <div className="pair">
        <label className="field narrow">
          <span>Point colour</span>
          <input type="color" value={spec.series[id]?.pointColor ?? pointDefault} onChange={(e) => setFor([id], { pointColor: e.target.value }, `${id}-pcolor`)} />
        </label>
        {spec.series[id]?.pointColor && <button className="link" onClick={() => setFor([id], { pointColor: undefined })}>Default point colour</button>}
      </div>
      <button onClick={() => setFor(props.ids, { color: props.color, symbol: spec.series[id]?.symbol, pointColor: spec.series[id]?.pointColor })}>Apply to all groups</button>
      <ValueLabelOptions spec={spec} update={update} />
    </>
  );
}

export function TitleOptions(props: { spec: GraphSpec; update: GraphUpdate }) {
  const { spec, update } = props;
  return (
    <>
      <label className="field wide">
        <span>Title</span>
        <input value={spec.title} autoFocus onChange={(e) => update((g) => ({ ...g, title: e.target.value }), "title")} />
      </label>
      {spec.titleOffset && (spec.titleOffset.dx || spec.titleOffset.dy) ? (
        <button className="link" onClick={() => update((g) => ({ ...g, titleOffset: undefined }))}>Move back to the centre</button>
      ) : (
        <p className="note">Drag the title on the graph to move it.</p>
      )}
    </>
  );
}

/** Numbers above each group: on or off, decimals, size and angle. */
export function ValueLabelOptions(props: { spec: GraphSpec; update: GraphUpdate }) {
  const vl = { ...DEFAULT_VALUE_LABELS, ...props.spec.valueLabels };
  const set = (p: Partial<typeof vl>) => props.update((g) => ({ ...g, valueLabels: { ...DEFAULT_VALUE_LABELS, ...g.valueLabels, ...p } }));
  return (
    <div className="value-labels">
      <label className="check">
        <input type="checkbox" checked={vl.show} onChange={(e) => set({ show: e.target.checked })} /> Show values above {baseKind(props.spec.kind) === "bar" ? "bars" : "groups"} ({props.spec.kind === "box" || props.spec.kind === "violin" ? "median" : "mean"})
      </label>
      {vl.show && (
        <>
          <div className="pair">
            <NumField label="Decimals" value={vl.decimals} onChange={(v) => v !== null && set({ decimals: Math.max(0, Math.min(6, Math.round(v))) })} placeholder="" />
            <NumField label="Font size (pt)" value={vl.fontSize} onChange={(v) => set({ fontSize: v === null ? null : Math.max(4, Math.min(36, v)) })} placeholder="Auto" />
          </div>
          <div className="seg small" role="group" aria-label="Value label angle">
            {([0, 45, 90] as const).map((a) => (
              <button key={a} className={vl.angle === a ? "on" : ""} onClick={() => set({ angle: a })}>{a === 0 ? "Flat" : `${a}°`}</button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

const LEGEND_PLACES = [["right", "Beside"], ["top", "Above"]] as const;

/** The legend: shown or hidden, and where. `byDefault` is whether this graph shows one until told otherwise. */
export function LegendSettings(props: { spec: GraphSpec; byDefault: boolean; update: GraphUpdate }) {
  const l = { ...DEFAULT_LEGEND, ...props.spec.legend };
  const show = l.show ?? props.byDefault;
  const set = (p: Partial<LegendOptions>) => props.update((g) => ({ ...g, legend: { ...DEFAULT_LEGEND, ...g.legend, ...p } }));
  return (
    <div className="legend-settings">
      <label className="check"><input type="checkbox" checked={show} onChange={(e) => set({ show: e.target.checked })} /> Show legend</label>
      {show && (
        <>
          <div className="seg small" role="group" aria-label="Legend position">
            {LEGEND_PLACES.map(([v, label]) => (
              <button key={v} className={l.position === v ? "on" : ""} onClick={() => set({ position: v, x: undefined, y: undefined })}>{label}</button>
            ))}
          </div>
          <p className="note">Or drag the legend anywhere on the graph. Names come from the data table.</p>
        </>
      )}
    </div>
  );
}

/** The legend's own card: colour and symbol of every group in one place, then where the legend sits. */
export function LegendCard(props: { spec: GraphSpec; groups: { id: string; name: string; color: string }[]; byDefault: boolean; update: GraphUpdate }) {
  const set = (id: string, patch: SeriesFormat, c?: string) => props.update((g) => ({ ...g, series: { ...g.series, [id]: { ...g.series[id], ...patch } } }), c);
  const points = props.spec.kind === "xy" || baseKind(props.spec.kind) === "scatter" || props.spec.showPoints;
  return (
    <>
      <div className="legend-rows">
        {props.groups.map((g) => (
          <div key={g.id} className="color-row">
            <input type="color" value={g.color} aria-label={`Colour of ${g.name}`} onChange={(e) => set(g.id, { color: e.target.value }, `${g.id}-gcolor`)} />
            <span className="legend-name">{g.name}</span>
            {points && (
              <select aria-label={`Symbol of ${g.name}`} value={props.spec.series[g.id]?.symbol ?? ""} onChange={(e) => set(g.id, { symbol: (e.target.value || undefined) as SeriesFormat["symbol"] })}>
                <option value="">Default</option>
                <option value="circle">Circle</option>
                <option value="square">Square</option>
                <option value="triangle">Triangle</option>
                <option value="diamond">Diamond</option>
              </select>
            )}
          </div>
        ))}
      </div>
      <LegendSettings spec={props.spec} byDefault={props.byDefault} update={props.update} />
    </>
  );
}

/** The control separator line: style, width, colour and how high it runs. */
export function SeparatorOptions(props: { spec: GraphSpec; update: GraphUpdate }) {
  const sp = { ...DEFAULT_SEPARATOR, ...props.spec.separator };
  const set = (p: Partial<typeof sp>, c?: string) => props.update((g) => ({ ...g, separator: { ...DEFAULT_SEPARATOR, ...g.separator, ...p } }), c);
  return (
    <div className="separator-options">
      <div className="seg small" role="group" aria-label="Line style">
        {(["solid", "dashed", "dotted"] as const).map((d) => (
          <button key={d} className={sp.dash === d ? "on" : ""} onClick={() => set({ dash: d })}>{d[0].toUpperCase() + d.slice(1)}</button>
        ))}
      </div>
      <div className="pair">
        <NumField label="Width (pt)" value={sp.width} onChange={(v) => set({ width: v === null ? null : Math.max(0.1, Math.min(5, v)) })} placeholder="Axis width" />
        <label className="field narrow">
          <span>Colour</span>
          <input type="color" value={sp.color} aria-label="Separator colour" onChange={(e) => set({ color: e.target.value }, "sep-color")} />
        </label>
      </div>
      <label className="check"><input type="checkbox" checked={sp.belowBrackets} onChange={(e) => set({ belowBrackets: e.target.checked })} /> Stop below significance brackets</label>
      <button className="link danger-link" onClick={() => props.update((g) => ({ ...g, controlSeparator: false }))}>Remove the line</button>
    </div>
  );
}
