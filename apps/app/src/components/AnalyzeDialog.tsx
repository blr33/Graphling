import { useState } from "react";
import { groupedCells, type Analysis, type AnalysisType, type DataTable } from "@graphling/plot";
import { COLUMN_ANALYSES, CURVE_MODEL_LIST, GROUPED_ANALYSES, XY_ANALYSES } from "../analysis";

export function AnalyzeDialog(props: { table: DataTable; onRun: (type: AnalysisType, name: string, options: Analysis["options"]) => void; onClose: () => void }) {
  const { table } = props;
  const choices = table.kind === "column" ? COLUMN_ANALYSES : table.kind === "grouped" ? GROUPED_ANALYSES : XY_ANALYSES;
  const [type, setType] = useState<AnalysisType>(table.kind === "column" ? (table.columns.length > 2 ? "anova" : "ttest") : table.kind === "grouped" ? "ttest" : "fourpl");
  const cols = table.kind === "column" ? table.columns : table.kind === "grouped" ? groupedCells(table).columns : [];
  const [a, setA] = useState(cols[0]?.id ?? "");
  const [b, setB] = useState(cols[1]?.id ?? "");
  const [kind, setKind] = useState<"unpaired" | "welch" | "paired">("unpaired");
  const [posthoc, setPosthoc] = useState<"Tukey" | "Dunnett" | "none">(table.kind === "column" && table.controlId ? "Dunnett" : "Tukey");
  const label = choices.find((c) => c.type === type)!.label;
  // Curve-fit options.
  const nSets = table.kind === "xy" ? table.datasets.length : 0;
  const [modelId, setModelId] = useState(CURVE_MODEL_LIST[0].id);
  const model = CURVE_MODEL_LIST.find((m) => m.id === modelId)!;
  const [weighting, setWeighting] = useState<"none" | "1/Y" | "1/Y2">("none");
  const [ci, setCi] = useState<"profile" | "asymptotic">("profile");
  const [fixed, setFixed] = useState<Record<string, string>>({});
  const [shared, setShared] = useState<string[]>([]);
  const [compareParams, setCompareParams] = useState<string[]>([]);
  const [compareModel, setCompareModel] = useState("");
  const groups = [...new Set(CURVE_MODEL_LIST.map((m) => m.group))];
  const toggle = (list: string[], set: (v: string[]) => void, p: string) => set(list.includes(p) ? list.filter((x) => x !== p) : [...list, p]);

  const run = () => {
    const opts: Analysis["options"] = {};
    let name = label.replace(/ \(.*\)$/, "");
    if (type === "ttest" || type === "mannwhitney") {
      opts.columnA = a;
      opts.columnB = b;
      if (type === "ttest") {
        opts.paired = kind === "paired";
        opts.welch = kind === "welch";
        name = kind === "paired" ? "Paired t test" : kind === "welch" ? "Welch's t test" : "Unpaired t test";
      }
      const na = cols.find((c) => c.id === a)?.name;
      const nb = cols.find((c) => c.id === b)?.name;
      name += ` (${na} vs. ${nb})`;
    }
    if (type === "fourpl") {
      opts.model = modelId;
      opts.weighting = weighting;
      opts.ci = ci;
      const fx: Record<string, number> = {};
      for (const [k, v] of Object.entries(fixed)) if (model.params.includes(k) && v.trim() !== "" && Number.isFinite(Number(v))) fx[k] = Number(v);
      opts.fixed = fx;
      opts.shared = shared.filter((p) => model.params.includes(p) && !(p in fx));
      opts.compareParams = compareParams.filter((p) => model.params.includes(p) && !(p in fx));
      if (compareModel) opts.compareModel = compareModel;
      name = `Curve fit: ${model.name.replace(/ \(.*\)$/, "")}`;
    }
    if (type === "anova") {
      opts.posthoc = posthoc;
      name = `One-way ANOVA${posthoc === "none" ? "" : ` with ${posthoc}`}`;
    }
    props.onRun(type, name, opts);
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal" role="dialog" aria-label="Analyze">
        <h2>Analyze {table.name}</h2>
        <div className="choice-list">
          {choices.map((c) => (
            <label key={c.type} className={`choice ${type === c.type ? "on" : ""}`}>
              <input type="radio" checked={type === c.type} onChange={() => setType(c.type)} />
              <div>
                <strong>{c.label}</strong>
                <span>{c.description}</span>
              </div>
            </label>
          ))}
        </div>
        {(type === "ttest" || type === "mannwhitney") && (
          <div className="opts">
            <label className="field">
              <span>First group</span>
              <select value={a} onChange={(e) => setA(e.target.value)}>{cols.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            </label>
            <label className="field">
              <span>Second group</span>
              <select value={b} onChange={(e) => setB(e.target.value)}>{cols.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            </label>
            {type === "ttest" && (
              <label className="field">
                <span>Design</span>
                <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
                  <option value="unpaired">Unpaired, equal SDs (standard)</option>
                  <option value="welch">Unpaired, unequal SDs (Welch)</option>
                  <option value="paired">Paired (same subjects)</option>
                </select>
              </label>
            )}
          </div>
        )}
        {type === "fourpl" && (
          <div className="opts single">
            <label className="field">
              <span>Model</span>
              <select value={modelId} onChange={(e) => { setModelId(e.target.value); setFixed({}); setShared([]); setCompareParams([]); }}>
                {groups.map((g) => (
                  <optgroup key={g} label={g}>
                    {CURVE_MODEL_LIST.filter((m) => m.group === g).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <p className="note">{model.description}<br /><code>{model.equation}</code>{model.xIsLog ? <><br />X must be log10 of concentration.</> : null}</p>
            <details>
              <summary>More fitting options</summary>
              <label className="field">
                <span>Confidence intervals</span>
                <select value={ci} onChange={(e) => setCi(e.target.value as typeof ci)}>
                  <option value="profile">Profile likelihood (asymmetric, recommended)</option>
                  <option value="asymptotic">Asymptotic (value ± t × SE)</option>
                </select>
              </label>
              <label className="field">
                <span>Weighting</span>
                <select value={weighting} onChange={(e) => setWeighting(e.target.value as typeof weighting)}>
                  <option value="none">None (equal scatter everywhere)</option>
                  <option value="1/Y2">1/Y² (scatter proportional to Y)</option>
                  <option value="1/Y">1/Y (Poisson-like scatter)</option>
                </select>
              </label>
              <div className="field">
                <span>Hold a parameter constant</span>
                <div className="param-grid">
                  {model.params.map((p) => (
                    <label key={p} className="param-fixed">
                      {p} = <input type="number" placeholder="fit" value={fixed[p] ?? ""} onChange={(e) => setFixed({ ...fixed, [p]: e.target.value })} />
                    </label>
                  ))}
                </div>
              </div>
              {nSets > 1 && (
                <>
                  <div className="field">
                    <span>Share between all {nSets} data sets (global fit)</span>
                    <div className="param-grid">
                      {model.params.map((p) => (
                        <label key={p}><input type="checkbox" checked={shared.includes(p)} onChange={() => toggle(shared, setShared, p)} /> {p}</label>
                      ))}
                    </div>
                  </div>
                  <div className="field">
                    <span>Test whether it differs between data sets</span>
                    <div className="param-grid">
                      {model.params.map((p) => (
                        <label key={p}><input type="checkbox" checked={compareParams.includes(p)} onChange={() => toggle(compareParams, setCompareParams, p)} /> {p}</label>
                      ))}
                    </div>
                  </div>
                </>
              )}
              <label className="field">
                <span>Compare with another model</span>
                <select value={compareModel} onChange={(e) => setCompareModel(e.target.value)}>
                  <option value="">No comparison</option>
                  {CURVE_MODEL_LIST.filter((m) => m.id !== modelId).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
            </details>
          </div>
        )}
        {type === "anova" && (
          <div className="opts">
            <label className="field">
              <span>Multiple comparisons</span>
              <select value={posthoc} onChange={(e) => setPosthoc(e.target.value as typeof posthoc)}>
                <option value="Tukey">Compare every pair of groups (Tukey)</option>
                <option value="Dunnett">Compare every group with the control (Dunnett)</option>
                <option value="none">None</option>
              </select>
            </label>
            {posthoc === "Dunnett" && table.kind === "column" && !table.controlId && <p className="note">No control is marked, so the first column will be the control.</p>}
          </div>
        )}
        <div className="modal-actions">
          <button onClick={props.onClose}>Cancel</button>
          <button className="primary" onClick={run} disabled={(type === "ttest" || type === "mannwhitney") && a === b}>Analyze</button>
        </div>
      </div>
    </div>
  );
}
