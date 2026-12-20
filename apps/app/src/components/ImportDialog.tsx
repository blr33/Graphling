import { useMemo, useState } from "react";
import { applyRecipe, newGraph, proposeRecipes, renderGraph, summarize, type ImportRecipe, type SourceFile } from "@graphling/plot";
import { askAssistant, buildPayload, type AiSettings } from "../ai";
import { runAnalysis } from "../analysis";
import { graphFromRecipe } from "../importer";

const KINDS: [ImportRecipe["graphKind"], string][] = [["scatter", "Dot plot"], ["bar", "Bar"], ["box", "Box"]];
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Draws the graph a recipe would make, for the previews. */
function Preview({ src, recipe, style }: { src: SourceFile; recipe: ImportRecipe; style?: string }) {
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
  style?: string;
  ai: AiSettings;
  onAiSettings: () => void;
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
  const sum = useMemo(() => summarize(source.text), [source]);
  const proposals = useMemo(() => proposeRecipes(source), [source]);
  const [picked, setPicked] = useState<number | "custom">(p.initial ? "custom" : 0);
  const [history, setHistory] = useState<ImportRecipe[]>([p.initial ?? proposals[0]?.recipe ?? fallback(sum)]);
  const [at, setAt] = useState(0);
  const recipe = history[at];
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState(false);
  const [aiMsg, setAiMsg] = useState<string | null>(null);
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
    set({ ...proposals[i].recipe, graphKind: proposals[i].recipe.shape === "xy" ? "xy" : recipe.graphKind === "xy" ? "scatter" : recipe.graphKind });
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

  const send = async () => {
    if (!ask.trim()) return;
    setBusy(true);
    setAiMsg(null);
    try {
      const out = await askAssistant(p.ai, source, recipe, groups, ask.trim());
      set(out.recipe);
      setPicked("custom");
      setAiMsg(out.explanation);
      setAsk("");
    } catch (e) {
      setAiMsg(`Could not reach the assistant: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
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
            <button onClick={() => setAt(Math.max(0, at - 1))} disabled={at === 0} title="Undo the last change in this window">Undo</button>
            <button onClick={() => setAt(Math.min(history.length - 1, at + 1))} disabled={at >= history.length - 1}>Redo</button>
          </div>
        </div>

        {!numeric.length && <p className="error">No numeric columns were found in this file, so there is nothing to graph.</p>}

        <div className="proposal-row">
          {proposals.map((pr, i) => (
            <button key={i} className={`proposal ${picked === i ? "selected" : ""}`} onClick={() => pick(i)}>
              <Preview src={source} recipe={picked === i ? recipe : { ...pr.recipe, graphKind: pr.recipe.shape === "xy" ? "xy" : recipe.graphKind === "xy" ? "scatter" : recipe.graphKind }} style={p.style} />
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

          <section className="ai-box">
            <h4>Describe the changes you want</h4>
            {p.ai.enabled ? (
              <>
                <textarea
                  rows={3}
                  value={ask}
                  placeholder="For example: remove the underscores, make Beads the control in grey, and leave out Unstained."
                  onChange={(e) => setAsk(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && send()}
                />
                <div className="ai-actions">
                  <button className="primary" onClick={send} disabled={busy || !ask.trim()}>{busy ? "Working…" : "Send"}</button>
                  <button className="link" onClick={p.onAiSettings}>Assistant settings</button>
                </div>
                {aiMsg && <p className="ai-reply">{aiMsg}</p>}
                <details>
                  <summary>What will be sent to Anthropic</summary>
                  <pre>{JSON.stringify(buildPayload(source, recipe, groups, ask || "(your request)", p.ai.sendValues), null, 1)}</pre>
                </details>
              </>
            ) : (
              <>
                <p className="note">The AI assistant is off. It can rename, regroup, choose the control and more from a plain-English request. It sends the file's column and sample names to Anthropic using your own API key, and only when you press Send.</p>
                <button onClick={p.onAiSettings}>Turn on the assistant…</button>
              </>
            )}
            {recipe.notes?.length ? <p className="note">Earlier requests: {recipe.notes.join(" · ")}</p> : null}
          </section>
        </div>

        <div className="modal-actions">
          <button onClick={p.onCancel}>Cancel</button>
          <button className="primary" onClick={() => p.onApply(recipe)} disabled={!groups.length}>{p.initial ? "Update graph" : "Create graph"}</button>
        </div>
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
