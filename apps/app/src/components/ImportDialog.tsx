import { useMemo, useState } from "react";
import { Icon } from "./Icons";
import { applyRecipe, findPlates, newGraph, proposeRecipes, recipeText, renderGraph, summarize, type ImportRecipe, type SourceFile } from "@graphling/plot";
import type { AiSettings } from "../ai";
import { AssistantDock } from "./AssistantDock";
import { runAnalysis } from "../analysis";
import { graphFromRecipe } from "../importer";

const KINDS: [ImportRecipe["graphKind"], string][] = [["scatter", "Dot plot"], ["bar", "Bar"], ["box", "Box"], ["violin", "Violin"], ["heatmap", "Heat map"]];
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Draws the graph a recipe would make, for the previews. */
export function Preview({ src, recipe, style }: { src: SourceFile; recipe: ImportRecipe; style?: string }) {
  const svg = useMemo(() => {
    try {
      const { table } = applyRecipe(src, recipe, "preview", "Preview");
      const g = graphFromRecipe(newGraph(table.id, table.kind === "xy" ? "xy" : "scatter", "Preview", recipe.yTitle ?? "", (style as never) ?? undefined), table, recipe);
      let brackets: ReturnType<typeof runAnalysis>["brackets"] = [];
      if (recipe.stats === "auto" && table.kind === "column" && table.columns.length >= 2) {
        const type = table.columns.length === 2 ? "ttest" : "anova";
        const out = runAnalysis({ id: "p", name: "p", tableId: table.id, type, options: type === "ttest" ? { columnA: table.columns[0].id, columnB: table.columns[1].id } : { posthoc: table.controlId ? "Dunnett" : "Tukey" } }, table);
        brackets = out.brackets;
      }
      return renderGraph(g, table, { brackets }).svg;
    } catch (e) {
      return `<p class="error">${e instanceof Error ? e.message.replace(/</g, "&lt;") : "Could not draw this."}</p>`;
    }
  }, [src, recipe, style]);
  return <div className="thumb import-thumb" dangerouslySetInnerHTML={{ __html: svg }} />;
}

interface Props {
  source: SourceFile;
  /** When editing an existing version, its current recipe. */
  initial?: ImportRecipe;
  /** Which suggestion to start from (chosen in the file view), or "custom". */
  pick?: number | "custom";
  style?: string;
  ai: AiSettings;
  onAiSettings: () => void;
  assistantOpen: boolean;
  setAssistantOpen: (v: boolean) => void;
  onApply: (r: ImportRecipe) => void;
  onCancel: () => void;
}

/**
 * The import window: the app's proposals side by side, each a live preview. The chosen
 * one can be changed by hand (graph type, measurement, names, control, order) or by
 * asking the assistant, with undo for every step. Nothing changes the original file.
 */
export function ImportDialog(p: Props) {
  const { source } = p;
  const sum0 = useMemo(() => summarize(source.text), [source]);
  const proposals = useMemo(() => proposeRecipes(source), [source]);
  const startAt = p.initial ? "custom" : p.pick ?? 0;
  const [picked, setPicked] = useState<number | "custom">(startAt);
  const [history, setHistory] = useState<ImportRecipe[]>([p.initial ?? (typeof startAt === "number" ? proposals[startAt]?.recipe : undefined) ?? proposals[0]?.recipe ?? fallback(sum0)]);
  const [at, setAt] = useState(0);
  const recipe = history[at];
  const sum = useMemo(() => summarize(recipeText(source, recipe), !!recipe.transpose), [source, recipe.transpose, recipe.plateRead]);
  const plateReads = useMemo(() => findPlates(source.text).reads, [source]);
  const built = useMemo(() => {
    try {
      return applyRecipe(source, recipe, "preview", "Preview");
    } catch {
      return null;
    }
  }, [source, recipe]);
  const groups = built?.groups ?? [];

  /** Every change is a new step, so Undo and Redo walk back and forth through them. */
  const set = (next: ImportRecipe) => {
    setHistory([...history.slice(0, at + 1), next]);
    setAt(at + 1);
  };
  const patch = (x: Partial<ImportRecipe>) => set({ ...recipe, ...x });
  const pick = (i: number) => {
    setPicked(i);
    set(proposals[i].recipe);
  };

  const rename = (from: string, to: string) => {
    const t = to.trim();
    if (!t || t === from) return;
    const r = recipe.renames.filter((x) => x.find !== `/^${escapeRe(from)}$/`);
    patch({ renames: [...r, { find: `/^${escapeRe(from)}$/`, replace: t }], control: recipe.control === from ? t : recipe.control });
  };
  const move = (name: string, dir: -1 | 1) => {
    const order = [...groups];
    const i = order.indexOf(name);
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    patch({ order });
  };

  const numeric = sum.columns.filter((c) => c.numeric);
  const textCols = sum.columns.filter((c) => !c.numeric);
  const excluded = recipe.exclude;

  return (
    <div className="modal-backdrop import-backdrop">
      <div className="modal import-modal" role="dialog" aria-label="Import data">
        <div className="import-head">
          <div>
            <h2>{p.initial ? "Edit import" : "Import"}: {source.name}</h2>
            <p className="note">
              {sum.rows.length} rows, {numeric.length} numeric column{numeric.length === 1 ? "" : "s"}
              {sum.labelColumn !== undefined ? `, sample names in “${sum.columns[sum.labelColumn].header || "column 1"}”` : ""}. The original file is kept unchanged; these choices are saved and can be edited later.
            </p>
          </div>
          <div className="undo-pair">
            <button onClick={() => setAt(Math.max(0, at - 1))} disabled={at === 0} className="icon-btn" title="Undo the last change in this window" aria-label="Undo in this window"><Icon name="undo" /></button>
            <button onClick={() => setAt(Math.min(history.length - 1, at + 1))} disabled={at >= history.length - 1} className="icon-btn" title="Redo" aria-label="Redo in this window"><Icon name="redo" /></button>
          </div>
        </div>

        {!numeric.length && <p className="error">No numeric columns were found in this file, so there is nothing to graph.</p>}

        <div className="proposal-row">
          {proposals.map((pr, i) => (
            <button key={i} className={`proposal ${picked === i ? "selected" : ""}`} onClick={() => pick(i)}>
              <Preview src={source} recipe={picked === i ? recipe : pr.recipe} style={p.style} />
              <strong>{proposals.length > 1 ? `${i + 1}. ` : ""}{pr.title}</strong>
              <span>{pr.why}</span>
            </button>
          ))}
          <button className={`proposal custom ${picked === "custom" ? "selected" : ""}`} onClick={() => setPicked("custom")}>
            {picked === "custom" ? <Preview src={source} recipe={recipe} style={p.style} /> : <div className="thumb custom-thumb">✎</div>}
            <strong>{proposals.length ? "None of these: set it up myself" : "Set it up myself"}</strong>
            <span>Choose which columns hold names and values, or describe what you want below.</span>
          </button>
        </div>

        <div className="import-edit">
          {plateReads.length > 1 && recipe.plateRead !== undefined && (
            <section>
              <h4>Plate read</h4>
              <select value={recipe.plateRead} onChange={(e) => patch({ plateRead: Number(e.target.value), renames: [], exclude: [], order: [], control: undefined })} aria-label="Plate read">
                {plateReads.map((r, i) => (
                  <option key={i} value={i}>{r.name}</option>
                ))}
              </select>
            </section>
          )}
          <section>
            <h4>Graph type</h4>
            <div className="seg small">
              {recipe.shape === "xy" ? (
                <button className="on">XY</button>
              ) : (
                KINDS.map(([k, l]) => (
                  <button key={k} className={recipe.graphKind === k ? "on" : ""} onClick={() => patch({ graphKind: k })}>{l}</button>
                ))
              )}
            </div>

            <h4>Read the file as</h4>
            <select value={recipe.shape} onChange={(e) => {
              const shape = e.target.value as ImportRecipe["shape"];
              setPicked("custom");
              patch({
                shape,
                graphKind: shape === "xy" ? "xy" : recipe.graphKind === "xy" ? "scatter" : recipe.graphKind,
                valueColumns: shape === "rows" ? [numeric[0]?.index ?? 0] : shape === "xy" ? numeric.slice(1).map((c) => c.index) : numeric.map((c) => c.index),
                labelColumn: shape === "rows" ? recipe.labelColumn ?? sum.labelColumn ?? textCols[0]?.index ?? 0 : recipe.labelColumn,
                xColumn: shape === "xy" ? numeric[0]?.index : recipe.xColumn,
              });
            }}>
              <option value="rows">Rows are samples (names in one column)</option>
              <option value="columns">Each column is a group</option>
              <option value="xy">X and Y columns</option>
            </select>
            <label className="check" title="For files that list samples across the columns, such as one row of well values">
              <input
                type="checkbox"
                checked={!!recipe.transpose}
                onChange={(e) => {
                  const t = e.target.checked;
                  const s2 = summarize(recipeText(source, recipe), t);
                  setPicked("custom");
                  patch({
                    transpose: t,
                    shape: s2.labelColumn !== undefined ? "rows" : "columns",
                    labelColumn: s2.labelColumn,
                    valueColumns: s2.labelColumn !== undefined ? s2.numericColumns.slice(0, 1) : s2.numericColumns,
                    xColumn: undefined,
                    graphKind: recipe.graphKind === "xy" ? "scatter" : recipe.graphKind,
                    yTitle: s2.labelColumn !== undefined && s2.numericColumns.length ? s2.columns[s2.numericColumns[0]].label : recipe.yTitle,
                  });
                }}
              />{" "}
              Transpose (swap rows and columns, for samples listed across the columns)
            </label>

            {recipe.shape === "rows" && (
              <>
                <label className="field wide"><span>Sample names from</span>
                  <select value={recipe.labelColumn ?? ""} onChange={(e) => (setPicked("custom"), patch({ labelColumn: Number(e.target.value) }))}>
                    {sum.columns.map((c) => <option key={c.index} value={c.index}>{c.header || `Column ${c.index + 1}`}</option>)}
                  </select>
                </label>
                <label className="field wide"><span>Measurement to plot</span>
                  <select value={recipe.valueColumns[0]} onChange={(e) => {
                    const v = Number(e.target.value);
                    patch({ valueColumns: [v], yTitle: sum.columns[v].label });
                  }}>
                    {numeric.map((c) => <option key={c.index} value={c.index}>{c.label}</option>)}
                  </select>
                </label>
              </>
            )}
            {recipe.shape !== "rows" && (
              <div className="col-picks">
                <span className="note">{recipe.shape === "xy" ? "Y columns" : "Columns to include"}</span>
                {recipe.shape === "xy" && (
                  <label className="field wide"><span>X column</span>
                    <select value={recipe.xColumn ?? ""} onChange={(e) => patch({ xColumn: Number(e.target.value), valueColumns: recipe.valueColumns.filter((i) => i !== Number(e.target.value)) })}>
                      {numeric.map((c) => <option key={c.index} value={c.index}>{c.label}</option>)}
                    </select>
                  </label>
                )}
                {numeric.filter((c) => c.index !== recipe.xColumn || recipe.shape !== "xy").map((c) => (
                  <label key={c.index} className="check">
                    <input type="checkbox" checked={recipe.valueColumns.includes(c.index)} onChange={(e) => (setPicked("custom"), patch({ valueColumns: e.target.checked ? [...recipe.valueColumns, c.index].sort((a, b) => a - b) : recipe.valueColumns.filter((i) => i !== c.index) }))} /> {c.label}
                  </label>
                ))}
              </div>
            )}

            <label className="check"><input type="checkbox" checked={recipe.cleanLabels} onChange={(e) => patch({ cleanLabels: e.target.checked })} /> Tidy names (drop .fcs, specimen numbers, underscores)</label>
            {recipe.shape === "rows" && <label className="check"><input type="checkbox" checked={recipe.mergeReplicates} onChange={(e) => patch({ mergeReplicates: e.target.checked })} /> Pool replicates (WT_1, WT_2 → WT)</label>}
            {recipe.shape !== "xy" && <label className="check"><input type="checkbox" checked={recipe.stats === "auto"} onChange={(e) => patch({ stats: e.target.checked ? "auto" : "none" })} /> Test against the control (or between two groups)</label>}
            <label className="field wide"><span>Y axis title</span>
              <input value={recipe.yTitle ?? ""} onChange={(e) => {
                // Typing edits the latest step rather than adding one per letter.
                const next = { ...recipe, yTitle: e.target.value };
                setHistory([...history.slice(0, at), next]);
              }} />
            </label>
          </section>

          <section className="group-list">
            <h4>{recipe.shape === "xy" ? "Data sets" : "Groups"} <span className="note">(type to rename; the dot marks the control)</span></h4>
            <ul>
              {groups.map((g, i) => (
                <li key={g}>
                  {recipe.shape !== "xy" && (
                    <input type="radio" name="control" title="Use as the control" checked={recipe.control === g} onChange={() => patch({ control: g })} />
                  )}
                  <GroupName name={g} onRename={(to) => rename(g, to)} />
                  {recipe.control === g && <span className="tag">control</span>}
                  <button className="icon" title="Move up" disabled={i === 0 || recipe.control === g} onClick={() => move(g, -1)}>↑</button>
                  <button className="icon" title="Move down" disabled={i === groups.length - 1} onClick={() => move(g, 1)}>↓</button>
                  <button className="icon" title="Leave out" onClick={() => patch({ exclude: [...excluded, g] })}>×</button>
                </li>
              ))}
            </ul>
            {excluded.length > 0 && (
              <p className="note">
                Left out: {excluded.map((g) => (
                  <button key={g} className="link" onClick={() => patch({ exclude: excluded.filter((x) => x !== g) })} title="Put it back">{g} ↺</button>
                ))}
              </p>
            )}
            {recipe.shape !== "xy" && (
              <div className="control-row">
                <button className="link" onClick={() => patch({ control: undefined })} disabled={!recipe.control}>No control</button>
                <label className="check">
                  <input type="checkbox" checked={!!recipe.controlColor} disabled={!recipe.control} onChange={(e) => patch({ controlColor: e.target.checked ? "#9e9e9e" : undefined })} /> Colour the control differently
                </label>
                {recipe.controlColor && <input type="color" value={recipe.controlColor} onChange={(e) => patch({ controlColor: e.target.value })} aria-label="Control colour" />}
              </div>
            )}
          </section>

          {recipe.notes?.length ? <p className="note">Assistant requests so far: {recipe.notes.join(" · ")}</p> : null}
        </div>

        <div className="modal-actions">
          <button onClick={p.onCancel}>Cancel</button>
          <button className="primary" onClick={() => p.onApply(recipe)} disabled={!groups.length}>{p.initial ? "Update graph" : "Create graph"}</button>
        </div>
        <AssistantDock
          ai={p.ai}
          onSettings={p.onAiSettings}
          open={p.assistantOpen}
          setOpen={p.setAssistantOpen}
          target={{ label: `Changes this import of ${source.name}`, source, recipe, groups, apply: (r) => (set(r), setPicked("custom")) }}
        />
      </div>
    </div>
  );
}

/** A group name that renames on Enter or when focus leaves. */
function GroupName({ name, onRename }: { name: string; onRename: (to: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      className="group-name"
      value={draft ?? name}
      aria-label={`Rename ${name}`}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null) onRename(draft);
        setDraft(null);
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

function fallback(sum: ReturnType<typeof summarize>): ImportRecipe {
  return { shape: "columns", valueColumns: sum.numericColumns, mergeReplicates: true, cleanLabels: true, renames: [], exclude: [], order: [], graphKind: "scatter", stats: "auto" };
}
