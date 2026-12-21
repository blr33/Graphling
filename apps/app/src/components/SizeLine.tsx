import { measureSvg, ptToMm, rangeText, type Measured } from "@graphling/plot";
import { useMemo, type ReactNode } from "react";

const mm = (pt: number) => String(Number(ptToMm(pt).toFixed(1)));

/**
 * The size the drawing will have on paper, read back from the drawing itself, with anything that
 * breaks the journal's limits. Exports and copies use the same drawing, so they have this size.
 */
export function SizeLine(props: { svg: string; journal: string; issues: (m: Measured) => ReactNode[] }) {
  const m = useMemo(() => measureSvg(props.svg), [props.svg]);
  const issues = props.issues(m);
  return (
    <div className="size-line" role="status" aria-label="Printed size">
      <p title="Exported files and copies have exactly this size. The zoom level does not change it.">
        Prints at <b>{mm(m.width)} × {mm(m.height)} mm</b>
        {m.text && <> · text {rangeText(m.text)} pt</>}
        {m.lines && <> · lines {rangeText(m.lines, 2)} pt</>}
        {!issues.length && props.journal !== "Classic" && <span className="ok"> · ✓ within {props.journal}'s limits</span>}
      </p>
      {issues.length > 0 && (
        <ul>
          {issues.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
