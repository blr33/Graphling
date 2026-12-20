import { useEffect, useRef, useState } from "react";
import type { ImportRecipe, SourceFile } from "@graphling/plot";
import { askAssistant, buildPayload, type AiSettings } from "../ai";

/** What the assistant can change right now: an import recipe, either in the import window or a saved version. */
export interface AssistantTarget {
  label: string;
  source: SourceFile;
  recipe: ImportRecipe;
  groups: string[];
  apply: (r: ImportRecipe) => void;
}

interface Turn {
  who: "you" | "assistant";
  text: string;
}

/**
 * A small chat button at the bottom right. It opens into a panel and minimises back to the button.
 * It never sends anything until the person turns it on, adds their own key and presses Send.
 */
export function AssistantDock(p: { ai: AiSettings; onSettings: () => void; open: boolean; setOpen: (v: boolean) => void; target: AssistantTarget | null }) {
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => log.current?.scrollTo(0, log.current.scrollHeight), [turns]);

  const send = async () => {
    const t = p.target;
    const q = ask.trim();
    if (!t || !q) return;
    setBusy(true);
    setTurns((x) => [...x, { who: "you", text: q }]);
    setAsk("");
    try {
      const out = await askAssistant(p.ai, t.source, t.recipe, t.groups, q);
      t.apply(out.recipe);
      setTurns((x) => [...x, { who: "assistant", text: `${out.explanation} (Undo reverses this.)` }]);
    } catch (e) {
      setTurns((x) => [...x, { who: "assistant", text: `Could not reach the assistant: ${e instanceof Error ? e.message : String(e)}` }]);
    } finally {
      setBusy(false);
    }
  };

  if (!p.open)
    return (
      <button className="assistant-fab" onClick={() => p.setOpen(true)} title="Assistant: describe changes in plain English" aria-label="Open the assistant">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.2 3.6c-.5.4-1.3.1-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z" fill="currentColor" />
          <circle cx="9" cy="9.5" r="1.2" fill="#16213E" />
          <circle cx="12" cy="9.5" r="1.2" fill="#16213E" />
          <circle cx="15" cy="9.5" r="1.2" fill="#16213E" />
        </svg>
      </button>
    );

  return (
    <section className="assistant-panel" role="dialog" aria-label="Assistant">
      <header>
        <strong>Assistant</strong>
        <span className="note">{p.target ? p.target.label : "Nothing to change here yet"}</span>
        <button className="icon" title="Settings" onClick={p.onSettings} aria-label="Assistant settings">⚙</button>
        <button className="icon" title="Minimise" onClick={() => p.setOpen(false)} aria-label="Minimise the assistant">–</button>
      </header>
      {!p.ai.enabled ? (
        <div className="assistant-body">
          <p className="note">The assistant is off. It can rename, regroup, reorder, leave out groups, choose the control and change the graph type from a plain-English request.</p>
          <p className="note">It uses your own Anthropic API key and sends the file name, column names and sample names (and, only if you allow it, the first 20 rows) when you press Send. Nothing is sent otherwise.</p>
          <button className="primary" onClick={p.onSettings}>Turn on the assistant…</button>
        </div>
      ) : (
        <>
          <div className="assistant-log" ref={log}>
            {!turns.length && (
              <p className="note">
                {p.target
                  ? "For example: remove the underscores, make Beads the control in grey with a dotted line, and leave out Unstained."
                  : "Drop a CSV file, or open a table made from one, and describe the changes you want here."}
              </p>
            )}
            {turns.map((t, i) => (
              <p key={i} className={`turn ${t.who}`}>{t.text}</p>
            ))}
          </div>
          <textarea
            rows={3}
            value={ask}
            disabled={!p.target}
            placeholder={p.target ? "Describe a change…" : "No imported data selected"}
            onChange={(e) => setAsk(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), send())}
          />
          <div className="ai-actions">
            <button className="primary" onClick={send} disabled={busy || !ask.trim() || !p.target}>{busy ? "Working…" : "Send"}</button>
            <span className="note">Enter sends; Shift+Enter adds a line.</span>
          </div>
          {p.target && (
            <details>
              <summary>What will be sent to Anthropic</summary>
              <pre>{JSON.stringify(buildPayload(p.target.source, p.target.recipe, p.target.groups, ask || "(your request)", p.ai.sendValues), null, 1)}</pre>
            </details>
          )}
        </>
      )}
    </section>
  );
}
