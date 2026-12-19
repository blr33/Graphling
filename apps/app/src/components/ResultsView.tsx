import type { AnalysisOutput } from "../analysis";

export function ResultsView({ out }: { out: AnalysisOutput }) {
  return (
    <div className="results">
      <h2>{out.title}</h2>
      {out.error ? (
        <p className="error">{out.error}</p>
      ) : (
        <>
          <p className="summary">{out.summary}</p>
          {out.assumptions.length > 0 && (
            <details className="assumptions" open>
              <summary>What this test assumes</summary>
              <ul>{out.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
            </details>
          )}
          <table className="result-table">
            <tbody>
              {out.rows.map((r, i) =>
                r.heading ? (
                  <tr key={i} className="heading"><th colSpan={2}>{r.label}</th></tr>
                ) : (
                  <tr key={i}><td>{r.label}</td><td>{r.value}</td></tr>
                ),
              )}
            </tbody>
          </table>
          <p className="hint">Results update automatically when the data change. Asterisks: * P &lt; 0.05, ** P &lt; 0.01, *** P &lt; 0.001, **** P &lt; 0.0001.</p>
        </>
      )}
    </div>
  );
}
