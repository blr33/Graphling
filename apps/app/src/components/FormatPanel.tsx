import { useState } from "react";
import { IconMenu } from "./IconMenu";
import { GRAPH_TYPES, GraphThumb, typeName } from "./GraphTypes";
import { LegendSettings, LogOptions, SCALES, SeparatorOptions, ValueLabelOptions, withScale } from "./ObjectOptions";
import { baseKind, fitGroupedWidth, mmToPt, ptToMm, type GraphSize, COLORBLIND_SAFE, DEFAULT_HEATMAP, PALETTES, STYLES, type HeatmapOptions, paletteSwatches, presetName, seriesColor, type StyleName, type Analysis, type DataTable, type ErrorKind, type GraphKind, type GraphSpec, type ScaleName, type SeriesFormat } from "@graphling/plot";

type GraphUpdate = (fn: (g: GraphSpec) => GraphSpec, coalesce?: string) => void;

const toMm = (pt: number) => Number(ptToMm(pt).toFixed(1));

export function NumField(props: { label: string; value: number | null; onChange: (v: number | null) => void; placeholder?: string; step?: number }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        type="text"
        inputMode="decimal"
        placeholder={props.placeholder ?? "Auto"}
        value={draft ?? (props.value === null ? "" : String(props.value))}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft === null) return;
          const t = draft.trim();
          const v = t === "" ? null : Number(t);
          props.onChange(v === null || Number.isFinite(v) ? v : props.value);
          setDraft(null);
        }}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
    </label>
  );
}

/** Linear or log scale for one axis, with the log settings below it. */
function ScaleSelect(props: { axis: "x" | "y"; spec: GraphSpec; table: DataTable; update: GraphUpdate }) {
  const key = props.axis === "y" ? "yAxis" : "xAxis";
  return (
    <>
      <label className="field wide">
        <span>Scale</span>
        <select aria-label={`${props.axis.toUpperCase()} axis scale`} value={props.spec[key].scale} onChange={(e) => props.update((g) => ({ ...g, [key]: withScale(g[key], e.target.value as ScaleName) }))}>
          {SCALES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
      <LogOptions {...props} />
    </>
  );
}

export function FormatPanel(props: { spec: GraphSpec; table: DataTable; analyses: Analysis[]; selected: string[]; setSelected: (ids: string[]) => void; update: GraphUpdate; /** Size of the whole graph, in points. */ overall: { width: number; height: number }; onResize: (size: GraphSize) => void; onGallery: () => void; onPickKind: (k: GraphKind) => void }) {
  const { spec, table, update } = props;
  const [more, setMore] = useState(false);
  const ids = table.kind === "column" ? table.columns.map((c) => c.id) : table.datasets.map((d) => d.id);
  const names = table.kind === "column" ? table.columns.map((c) => c.name) : table.datasets.map((d) => d.name);
  const targets = props.selected.length ? props.selected : ids;
  const firstIndex = Math.max(0, ids.indexOf(targets[0]));
  const currentColor = seriesColor(spec.palette, firstIndex, ids.length, spec.series[targets[0]]?.color);
  const setSeries = (patch: SeriesFormat, key: string) =>
    update((g) => {
      const series = { ...g.series };
      for (const id of targets) series[id] = { ...series[id], ...patch };
      return { ...g, series };
    }, key);
  /** Categories along X, as on every graph except XY. */
  const isColumn = table.kind !== "xy";
  const kind = baseKind(spec.kind);
  const heat = spec.kind === "heatmap";
  const hm = { ...DEFAULT_HEATMAP, ...spec.heatmap };
  const setHm = (patch: Partial<HeatmapOptions>) => update((g) => ({ ...g, heatmap: { ...DEFAULT_HEATMAP, ...g.heatmap, ...patch } }));
  const tableAnalyses = props.analyses.filter((a) => a.tableId === table.id && (table.kind === "grouped" ? ["ttest", "mannwhitney"] : isColumn ? ["ttest", "mannwhitney", "anova"].includes(a.type) : ["linear", "fourpl"].includes(a.type)));

  return (
    <aside className="format">
      <h3>Format graph</h3>

      <section>
        <h4>Graph type</h4>
        <div className="type-strip" role="group" aria-label="Graph type">
          {GRAPH_TYPES.map((t) => (
            <button key={t.kind} className={`${spec.kind === t.kind ? "on" : ""}${t.table !== table.kind ? " other-table" : ""}`} title={t.table === table.kind ? t.name : `${t.name} (converts your table; the original stays as it is)`} aria-label={t.name} onClick={() => props.onPickKind(t.kind)}>
              <GraphThumb kind={t.kind} size={40} />
            </button>
          ))}
          <button className="link" onClick={props.onGallery}>All types…</button>
        </div>
        <p className="note">{typeName(spec.kind)}</p>
      </section>

      {heat && (
        <section>
          <h4>Heat map cells</h4>
          <label className="check"><input type="checkbox" checked={hm.showValues} onChange={(e) => setHm({ showValues: e.target.checked })} /> Show the value</label>
          <label className="field wide">
            <span>Second line</span>
            <select value={hm.second} onChange={(e) => setHm({ second: e.target.value as HeatmapOptions["second"] })}>
              <option value="none">None</option>
              <option value="pctCol">Percent of column total</option>
              <option value="pctRow">Percent of row total</option>
              <option value="pctTotal">Percent of grand total</option>
              <option value="foldControl" disabled={!(table.kind === "column" && table.controlId)}>Fold change vs. control column</option>
              <option value="foldFirstRow">Fold change vs. first row</option>
            </select>
          </label>
          <div className="pair">
            <NumField label="Decimals" value={hm.decimals} onChange={(v) => v !== null && setHm({ decimals: Math.max(0, Math.min(6, Math.round(v))) })} placeholder="" />
            <label className="field">
              <span>Colour by</span>
              <select value={hm.colorBy} onChange={(e) => setHm({ colorBy: e.target.value as HeatmapOptions["colorBy"] })} disabled={hm.second === "none"}>
                <option value="value">Value</option>
                <option value="second">Second line</option>
              </select>
            </label>
          </div>
          <div className="pair">
            <NumField label="Colour scale min" value={hm.min} onChange={(v) => setHm({ min: v })} />
            <NumField label="Colour scale max" value={hm.max} onChange={(v) => setHm({ max: v })} />
          </div>
          <label className="check"><input type="checkbox" checked={hm.showLegend} onChange={(e) => setHm({ showLegend: e.target.checked })} /> Colour bar</label>
          <p className="note">Row labels come from the “Row title” column in the data table. Pick a continuous palette (Viridis, Yellow-green-blue) under Colors.</p>
        </section>
      )}

      <section>
        <h4>Style</h4>
        <select
          value={presetName(spec.styleName)}
          onChange={(e) => {
            const name = e.target.value as StyleName;
            const st = STYLES[name];
            const [w, h] = table.kind === "column" ? st.column : st.xy;
            update((g) => {
              const next = { ...g, styleName: name, fontSize: st.fontSize, lineWidth: st.lineWidth, symbolSize: st.symbolSize, plotWidth: w, plotHeight: h };
              return table.kind === "grouped" ? fitGroupedWidth(next, table) : next;
            });
          }}
        >
          {(Object.keys(STYLES) as StyleName[]).map((n) => (
            <option key={n} value={n}>{STYLES[n].label}</option>
          ))}
        </select>
        <p className="note">{STYLES[presetName(spec.styleName)].note}</p>
        <label className="field wide" style={{ marginTop: 8 }}>
          <span>Panel letter</span>
          <input value={spec.panelLabel ?? ""} maxLength={3} placeholder="None" onChange={(e) => update((g) => ({ ...g, panelLabel: e.target.value }), "panel")} />
        </label>
      </section>

      <section>
        <h4>Colors</h4>
        <IconMenu
          label="Colour palette"
          className="grow palette-menu"
          icon={<Swatches name={spec.palette} />}
          text={spec.palette}
          items={PALETTES.map((pal) => ({
            label: pal.name,
            icon: <Swatches name={pal.name} />,
            checked: spec.palette === pal.name,
            hint: COLORBLIND_SAFE.has(pal.name) ? "Colour-blind safe: these colours stay distinguishable for people with each common type of colour blindness (checked by simulation)" : undefined,
            note: COLORBLIND_SAFE.has(pal.name) ? "colour-blind safe" : undefined,
            run: () => update((g) => ({ ...g, palette: pal.name, series: Object.fromEntries(Object.entries(g.series).map(([k, v]) => [k, { ...v, color: undefined }])) })),
          }))}
        />
        <div className="color-row">
          <input type="color" value={currentColor} onChange={(e) => setSeries({ color: e.target.value }, "color")} aria-label="Color" />
          <IconMenu
            label="Groups to colour"
            className="grow"
            text={props.selected.length === 0 || props.selected.length === ids.length ? "All groups" : props.selected.map((id) => names[ids.indexOf(id)]).filter(Boolean).join(", ")}
            items={[
              { label: "All groups", checked: props.selected.length === 0, run: () => props.setSelected([]) },
              "sep",
              ...ids.map((id, i) => ({
                label: names[i] || `Group ${i + 1}`,
                checked: props.selected.includes(id),
                stay: true,
                run: () => props.setSelected(props.selected.includes(id) ? props.selected.filter((x) => x !== id) : [...props.selected, id]),
              })),
            ]}
          />
        </div>
        {isColumn && !heat && (
          <div className="color-row">
            <input type="color" value={spec.series[targets[0]]?.pointColor ?? (kind === "scatter" ? currentColor : "#ffffff")} onChange={(e) => setSeries({ pointColor: e.target.value }, "pcolor")} aria-label="Point colour" />
            <span>Point colour{targets.some((t) => spec.series[t]?.pointColor) && <> · <button className="link" onClick={() => setSeries({ pointColor: undefined }, "pcolor-reset")}>default</button></>}</span>
          </div>
        )}
      </section>

      {!heat && <section>
        <h4>Error bars</h4>
        <select value={spec.errorBars} onChange={(e) => update((g) => ({ ...g, errorBars: e.target.value as ErrorKind }))} disabled={spec.kind === "box"}>
          <option value="SD">Mean ± SD</option>
          <option value="SEM">Mean ± SEM</option>
          <option value="CI95">Mean with 95% CI</option>
          <option value="range">Mean with range</option>
          <option value="none">None</option>
        </select>
      </section>}

      <section>
        <h4>Y axis</h4>
        <label className="field wide">
          <span>Title</span>
          <input value={spec.yAxis.title} onChange={(e) => update((g) => ({ ...g, yAxis: { ...g.yAxis, title: e.target.value } }), "ytitle")} />
        </label>
        {!heat && <><ScaleSelect axis="y" spec={spec} table={table} update={update} />
        <div className="pair">
          <NumField label="Minimum" value={spec.yAxis.min} onChange={(v) => update((g) => ({ ...g, yAxis: { ...g.yAxis, min: v } }))} />
          <NumField label="Maximum" value={spec.yAxis.max} onChange={(v) => update((g) => ({ ...g, yAxis: { ...g.yAxis, max: v } }))} />
        </div>
        {(spec.yAxis.min !== null || spec.yAxis.max !== null) && (
          <button className="link" onClick={() => update((g) => ({ ...g, yAxis: { ...g.yAxis, min: null, max: null } }))}>Reset to automatic range</button>
        )}</>}
      </section>

      <section>
        <h4>X axis</h4>
        <label className="field wide">
          <span>Title</span>
          <input value={spec.xAxis.title} placeholder={table.kind === "xy" ? table.xTitle : ""} onChange={(e) => update((g) => ({ ...g, xAxis: { ...g.xAxis, title: e.target.value } }), "xtitle")} />
        </label>
        {isColumn && (
          <label className="field wide">
            <span>Group label angle</span>
            <select value={String(spec.xAxis.labelAngle ?? "auto")} onChange={(e) => update((g) => ({ ...g, xAxis: { ...g.xAxis, labelAngle: e.target.value === "auto" ? "auto" : (Number(e.target.value) as 0 | 45 | 90) } }))}>
              <option value="auto">Automatic (angle long names)</option>
              <option value="0">Flat</option>
              <option value="45">45°</option>
              <option value="90">90° (vertical)</option>
            </select>
          </label>
        )}
        {!isColumn && <ScaleSelect axis="x" spec={spec} table={table} update={update} />}
        <p className="note">Double-click an axis on the graph for ticks and reference lines.</p>
        {!isColumn && (
          <div className="pair">
            <NumField label="Minimum" value={spec.xAxis.min} onChange={(v) => update((g) => ({ ...g, xAxis: { ...g.xAxis, min: v } }))} />
            <NumField label="Maximum" value={spec.xAxis.max} onChange={(v) => update((g) => ({ ...g, xAxis: { ...g.xAxis, max: v } }))} />
          </div>
        )}
      </section>

      <section>
        <h4>Size</h4>
        <div className="pair">
          <NumField label="Whole width (mm)" value={toMm(props.overall.width)} onChange={(v) => v && props.onResize({ width: mmToPt(v) })} placeholder="" />
          <NumField label="Whole height (mm)" value={toMm(props.overall.height)} onChange={(v) => v && props.onResize({ height: mmToPt(v) })} placeholder="" />
        </div>
        <div className="pair">
          <NumField label="Axes width (mm)" value={toMm(spec.plotWidth)} onChange={(v) => v && props.onResize({ plotWidth: mmToPt(v) })} placeholder="" />
          <NumField label="Axes height (mm)" value={toMm(spec.plotHeight)} onChange={(v) => v && props.onResize({ plotHeight: mmToPt(v) })} placeholder="" />
        </div>
        <p className="note">Printed size. Resizing never changes text size.</p>
        {isColumn && !heat && (
          <label className="field wide">
            <span>{kind === "scatter" ? "Mean line width" : spec.kind === "violin" ? "Violin width" : spec.kind === "box" ? "Box width" : "Bar width"}: {Math.round(spec.barWidth * 100)}%</span>
            <input type="range" min={10} max={100} value={Math.round(spec.barWidth * 100)} onChange={(e) => update((g) => ({ ...g, barWidth: Number(e.target.value) / 100 }), "barWidth")} />
          </label>
        )}
      </section>

      {isColumn && !heat && (
        <section>
          <h4>Groups</h4>
          {kind !== "scatter" && (
            <label className="check">
              <input type="checkbox" checked={spec.showPoints} onChange={(e) => update((g) => ({ ...g, showPoints: e.target.checked }))} /> Show individual points
            </label>
          )}
          {table.kind === "column" && (
            <>
              <label className="check" title={!table.controlId ? "Mark a control column in the data table first." : ""}>
                <input type="checkbox" disabled={!table.controlId} checked={spec.controlSeparator} onChange={(e) => update((g) => ({ ...g, controlSeparator: e.target.checked }))} /> Line after the control group
              </label>
              {!table.controlId && <p className="note">Tick “Control” above a column in the data table to enable this.</p>}
              {spec.controlSeparator && <SeparatorOptions spec={spec} update={update} />}
            </>
          )}
          <ValueLabelOptions spec={spec} update={update} />
        </section>
      )}

      {!heat && (
        <section>
          <h4>Legend</h4>
          <LegendSettings spec={spec} byDefault={table.kind !== "column" && ids.length > 1} update={update} />
        </section>
      )}

      {!heat && <section>
        <h4>{isColumn ? "Significance" : "Fitted curve"}</h4>
        <select value={spec.analysisId ?? ""} onChange={(e) => update((g) => ({ ...g, analysisId: e.target.value || undefined }))}>
          <option value="">{tableAnalyses.length ? "None" : "No analysis yet — use Analyze"}</option>
          {tableAnalyses.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
        {isColumn && spec.analysisId && (
          <>
          <label className="check">
            <input type="checkbox" checked={spec.showBrackets} onChange={(e) => update((g) => ({ ...g, showBrackets: e.target.checked }))} /> Show significance brackets
          </label>
          {spec.showBrackets && (
            <label className="field">
              <span>Bracket labels</span>
              <select value={spec.bracketLabel ?? "stars"} onChange={(e) => update((g) => ({ ...g, bracketLabel: e.target.value as "stars" | "p" | "both" }))}>
                <option value="stars">Asterisks (* P &lt; 0.05, ** &lt; 0.01, *** &lt; 0.001, **** &lt; 0.0001)</option>
                <option value="p">Exact P values</option>
                <option value="both">Exact P values and asterisks</option>
              </select>
            </label>
          )}
          </>
        )}
      </section>}

      <button className="more-toggle" onClick={() => setMore(!more)}>{more ? "▾ Fewer options" : "▸ More options"}</button>
      {more && (
        <section>
          <label className="field wide">
            <span>Graph title</span>
            <input value={spec.title} onChange={(e) => update((g) => ({ ...g, title: e.target.value }), "title")} />
          </label>
          <div className="pair">
            <NumField label="Font size (pt)" value={spec.fontSize} onChange={(v) => v && update((g) => ({ ...g, fontSize: Math.max(5, Math.min(36, v)) }))} placeholder="" />
            <NumField label="Symbol size (pt)" value={spec.symbolSize} onChange={(v) => v && update((g) => ({ ...g, symbolSize: Math.max(1, Math.min(20, v)) }))} placeholder="" />
          </div>
          <div className="pair">
            <NumField label="Line width (pt)" value={spec.lineWidth} onChange={(v) => v && update((g) => ({ ...g, lineWidth: Math.max(0.25, Math.min(5, v)) }))} placeholder="" />
            <label className="field">
              <span>Symbol shape</span>
              <select value={spec.series[targets[0]]?.symbol ?? ""} onChange={(e) => setSeries({ symbol: (e.target.value || undefined) as SeriesFormat["symbol"] }, "symbol")}>
                <option value="">Default</option>
                <option value="circle">Circle</option>
                <option value="square">Square</option>
                <option value="triangle">Triangle</option>
                <option value="diamond">Diamond</option>
              </select>
            </label>
          </div>
        </section>
      )}
    </aside>
  );
}

function Swatches({ name }: { name: string }) {
  return (
    <span className="swatches">
      {paletteSwatches(name, 6).map((c, i) => (
        <i key={i} style={{ background: c }} />
      ))}
    </span>
  );
}
