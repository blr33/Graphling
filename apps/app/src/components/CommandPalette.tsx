import { useEffect, useMemo, useRef, useState } from "react";

export interface Command {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
}

/** Press Ctrl/⌘+K and type to find any action or setting. */
export function CommandPalette(props: { commands: Command[]; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return props.commands.filter((c) => words.every((w) => (c.label + " " + (c.hint ?? "")).toLowerCase().includes(w))).slice(0, 12);
  }, [q, props.commands]);
  const pick = (c: Command | undefined) => {
    if (!c) return;
    props.onClose();
    c.run();
  };
  return (
    <div className="modal-backdrop top" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="palette-box" role="dialog" aria-label="Search commands">
        <input
          ref={input}
          placeholder="Search for an action or setting, e.g. “error bars”, “log”, “export”"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setI(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") setI((v) => Math.min(list.length - 1, v + 1));
            else if (e.key === "ArrowUp") setI((v) => Math.max(0, v - 1));
            else if (e.key === "Enter") pick(list[i]);
            else if (e.key === "Escape") props.onClose();
          }}
        />
        <ul>
          {list.map((c, k) => (
            <li key={c.id} className={k === i ? "on" : ""} onMouseEnter={() => setI(k)} onMouseDown={() => pick(c)}>
              <span>{c.label}</span>
              {c.hint && <em>{c.hint}</em>}
            </li>
          ))}
          {!list.length && <li className="empty">Nothing matches.</li>}
        </ul>
      </div>
    </div>
  );
}
