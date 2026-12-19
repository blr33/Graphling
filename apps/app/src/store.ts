import { useCallback, useRef, useState } from "react";
import type { Project } from "@graphling/plot";

interface History {
  past: Project[];
  present: Project;
  future: Project[];
}

/**
 * Project state with undo and redo. Updates that share a coalesce key within a
 * second (for example, the steps of one drag) become a single undo step.
 */
export function useProject(initial: Project) {
  const [h, setH] = useState<History>({ past: [], present: initial, future: [] });
  const last = useRef<{ key: string; at: number } | null>(null);

  const update = useCallback((fn: (p: Project) => Project, coalesceKey?: string) => {
    setH((cur) => {
      const next = fn(cur.present);
      if (next === cur.present) return cur;
      const now = Date.now();
      const merge = coalesceKey && last.current && last.current.key === coalesceKey && now - last.current.at < 1000;
      last.current = coalesceKey ? { key: coalesceKey, at: now } : null;
      return {
        past: merge ? cur.past : [...cur.past.slice(-199), cur.present],
        present: next,
        future: [],
      };
    });
  }, []);

  const replace = useCallback((p: Project) => setH({ past: [], present: p, future: [] }), []);
  const undo = useCallback(() => setH((c) => (c.past.length ? { past: c.past.slice(0, -1), present: c.past[c.past.length - 1], future: [c.present, ...c.future] } : c)), []);
  const redo = useCallback(() => setH((c) => (c.future.length ? { past: [...c.past, c.present], present: c.future[0], future: c.future.slice(1) } : c)), []);

  return { project: h.present, update, replace, undo, redo, canUndo: h.past.length > 0, canRedo: h.future.length > 0 };
}
