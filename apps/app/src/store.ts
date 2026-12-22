import { useCallback, useRef, useState } from "react";
import { emptyProject, uid, type Project } from "@graphling/plot";

interface History {
  past: Project[];
  present: Project;
  future: Project[];
}

export type Kind = "table" | "analysis" | "graph" | "layout" | "source";
export type Sel = { type: Kind; id: string } | null;

/** One open project: its data and undo history, and where the user was in it. Each is a tab. */
export interface Doc {
  id: string;
  /** The file name without its extension, or "Untitled" until saved. */
  name: string;
  history: History;
  /** The project as last saved or opened. Anything else has unsaved changes. */
  saved: Project | null;
  sel: Sel;
  /** The item last viewed in each section. */
  lastOf: Partial<Record<Kind, string>>;
  // Graphs and layout pages keep separate zoom levels, so "actual size" on one does not shrink the other.
  zooms: { graph: number; layout: number };
}

export interface NewDoc {
  name: string;
  project: Project;
  /** True if the project is exactly what a file on disk holds. */
  saved: boolean;
  /** What to show first; the first graph if left out. */
  sel?: Sel;
}

export const isBlank = (d: Doc) => !d.history.present.tables.length && !d.history.present.sources?.length && !d.history.present.layouts?.length && !d.history.past.length;
export const isUnsaved = (d: Doc) => !isBlank(d) && d.history.present !== d.saved;

const firstItem = (p: Project): Sel =>
  p.graphs[0] ? { type: "graph", id: p.graphs[0].id } : p.tables[0] ? { type: "table", id: p.tables[0].id } : p.sources?.[0] ? { type: "source", id: p.sources[0].id } : null;

const makeDoc = (d: NewDoc): Doc => ({
  id: uid("d"),
  name: d.name,
  history: { past: [], present: d.project, future: [] },
  saved: d.saved ? d.project : null,
  sel: d.sel === undefined ? firstItem(d.project) : d.sel,
  lastOf: {},
  zooms: { graph: 1, layout: 1 },
});
const blankDoc = () => makeDoc({ name: "Untitled", project: emptyProject(), saved: false });

/**
 * The open projects, each with its own undo and redo. There is always at least one; before
 * anything is opened it is blank, and the first project opened takes its place.
 * Changes go to the project that was in front when the action began, even if it finishes
 * (a save, a file being read) after the user has moved to another tab.
 */
export function useProjects() {
  const [w, setW] = useState(() => {
    const d = blankDoc();
    return { docs: [d], activeId: d.id };
  });
  const last = useRef<{ key: string; at: number } | null>(null);
  const doc = w.docs.find((d) => d.id === w.activeId) ?? w.docs[0];
  const id = doc.id;

  const patch = useCallback((fn: (d: Doc) => Doc) => setW((cur) => ({ ...cur, docs: cur.docs.map((d) => (d.id === id ? fn(d) : d)) })), [id]);
  const setHistory = useCallback((fn: (h: History) => History) => patch((d) => ({ ...d, history: fn(d.history) })), [patch]);

  /** Updates that share a coalesce key within a second (for example, the steps of one drag) become a single undo step. */
  const update = useCallback(
    (fn: (p: Project) => Project, coalesceKey?: string) => {
      const key = coalesceKey && `${id}:${coalesceKey}`;
      setHistory((cur) => {
        const next = fn(cur.present);
        if (next === cur.present) return cur;
        const now = Date.now();
        const merge = key && last.current && last.current.key === key && now - last.current.at < 1000;
        last.current = key ? { key, at: now } : null;
        return {
          past: merge ? cur.past : [...cur.past.slice(-199), cur.present],
          present: next,
          future: [],
        };
      });
    },
    [id, setHistory],
  );
  const undo = useCallback(() => setHistory((c) => (c.past.length ? { past: c.past.slice(0, -1), present: c.past[c.past.length - 1], future: [c.present, ...c.future] } : c)), [setHistory]);
  const redo = useCallback(() => setHistory((c) => (c.future.length ? { past: [...c.past, c.present], present: c.future[0], future: c.future.slice(1) } : c)), [setHistory]);

  /** Opens a project in a new tab, in front, and returns the tab's id. */
  const openDoc = useCallback((d: NewDoc): string => {
    const added = makeDoc(d);
    setW((cur) => ({ docs: [...cur.docs.filter((x) => !isBlank(x)), added], activeId: added.id }));
    return added.id;
  }, []);
  /** Closes a tab without asking. The tab to its right comes forward, or the one to its left. */
  const closeDoc = useCallback(
    (closing: string) =>
      setW((cur) => {
        const at = cur.docs.findIndex((d) => d.id === closing);
        if (at < 0) return cur;
        const docs = cur.docs.filter((d) => d.id !== closing);
        if (!docs.length) docs.push(blankDoc());
        return { docs, activeId: cur.activeId === closing ? docs[Math.min(at, docs.length - 1)].id : cur.activeId };
      }),
    [],
  );
  const activate = useCallback((next: string) => setW((cur) => (cur.docs.some((d) => d.id === next) ? { ...cur, activeId: next } : cur)), []);

  return { docs: w.docs, doc, project: doc.history.present, patch, update, undo, redo, canUndo: doc.history.past.length > 0, canRedo: doc.history.future.length > 0, openDoc, closeDoc, activate };
}
