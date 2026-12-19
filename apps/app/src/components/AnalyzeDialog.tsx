import { useState } from "react";
import type { Analysis, AnalysisType, DataTable } from "@graphling/plot";
import { COLUMN_ANALYSES, XY_ANALYSES } from "../analysis";

export function AnalyzeDialog(props: { table: DataTable; onRun: (type: AnalysisType, name: string, options: Analysis["options"]) => void; onClose: () => void }) {
  const { table } = props;
  const choices = table.kind === "column" ? COLUMN_ANALYSES : XY_ANALYSES;
  const [type, setType] = useState<AnalysisType>(table.kind === "column" ? (table.columns.length > 2 ? "anova" : "ttest") : "fourpl");
  const cols = table.kind === "column" ? table.columns : [];
  const [a, setA] = useState(cols[0]?.id ?? "");
  const [b, setB] = useState(cols[1]?.id ?? "");
  const [kind, setKind] = useState<"unpaired" | "welch" | "paired">("unpaired");
  const [posthoc, setPosthoc] = useState<"Tukey" | "Dunnett" | "none">(table.kind === "column" && table.controlId ? "Dunnett" : "Tukey");
  const label = choices.find((c) => c.type === type)!.label;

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
