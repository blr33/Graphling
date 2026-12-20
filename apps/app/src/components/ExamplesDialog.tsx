import { useMemo, useState } from "react";
import { DEFAULT_STYLE, EXAMPLES, STYLES, renderGraph, type StyleName } from "@graphling/plot";
import { runAnalysis } from "../analysis";

function Preview({ id, style }: { id: string; style: StyleName }) {
  const svg = useMemo(() => {
    const b = EXAMPLES.find((e) => e.id === id)!.build(style);
    const out = b.analyses[0] ? runAnalysis(b.analyses[0], b.tables[0]) : { brackets: [], fits: [] };
    return renderGraph(b.graphs[0], b.tables[0], { brackets: out.brackets, fits: out.fits }).svg;
  }, [id, style]);
  return <div className="thumb" dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** A gallery of complete example datasets, each opened in the chosen journal style. */
export function ExamplesDialog(props: { onOpen: (id: string, style: StyleName) => void; onClose: () => void }) {
  const [style, setStyle] = useState<StyleName>(DEFAULT_STYLE);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal wide" role="dialog" aria-label="Examples">
        <div className="examples-head">
          <h2>Example data</h2>
          <div className="seg small" role="group" aria-label="Journal style">
            {(Object.keys(STYLES) as StyleName[]).map((n) => (
              <button key={n} className={style === n ? "on" : ""} onClick={() => setStyle(n)}>{STYLES[n].label}</button>
            ))}
          </div>
        </div>
        <p className="note">Synthetic data shaped like common chemical biology figures. Each opens as its own data table, analysis and graph in the style chosen above.</p>
        <div className="example-grid">
          {EXAMPLES.map((ex) => (
            <button key={ex.id} className="example-card" onClick={() => props.onOpen(ex.id, style)}>
              <Preview id={ex.id} style={style} />
              <strong>{ex.title}</strong>
              <span>{ex.description}</span>
            </button>
          ))}
        </div>
        <div className="modal-actions">
          <button onClick={props.onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
