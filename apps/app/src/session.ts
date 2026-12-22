// Keeps a copy of every open project in the browser's storage, so work survives a crash or a
// closed window. One entry per tab, so a change rewrites only the project it was made in.
import { parseProject, type Project } from "@graphling/plot";
import { isBlank, isUnsaved, type Doc, type NewDoc } from "./store";

const INDEX = "graphling-tabs";
const TAB = "graphling-tab-";
/** Where versions before tabs kept their single project. */
const OLD = "graphling-autosave";

export interface Session {
  docs: NewDoc[];
  /** Position of the tab that was in front. */
  front: number;
}

function read<T>(key: string, parse: (raw: string) => T): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? null : parse(raw);
  } catch {
    return null;
  }
}

/** The projects that were open last time. */
export function loadSession(): Session {
  const index = read(INDEX, (raw) => JSON.parse(raw) as { ids: string[]; front: string });
  if (!index || !Array.isArray(index.ids)) {
    const project = read(OLD, parseProject);
    return { docs: project?.tables.length ? [{ name: project.name, project, saved: false }] : [], front: 0 };
  }
  const docs: NewDoc[] = [];
  let front = 0;
  for (const id of index.ids) {
    const d = read(TAB + id, (raw) => {
      const x = JSON.parse(raw) as { name: unknown; saved: unknown; project: unknown };
      return { name: typeof x.name === "string" ? x.name : "Untitled", saved: x.saved === true, project: parseProject(JSON.stringify(x.project)) };
    });
    if (!d) continue;
    if (id === index.front) front = docs.length;
    docs.push(d);
  }
  return { docs, front };
}

/** Returns a function that stores the open projects, and returns false if one did not fit. */
export function sessionWriter(): (docs: Doc[], activeId: string) => boolean {
  const written = new Map<string, { project: Project; name: string; saved: boolean }>();
  let used = false;
  return (docs, activeId) => {
    const open = docs.filter((d) => !isBlank(d));
    // Until something is opened, last time's projects stay available to continue.
    used ||= open.length > 0;
    if (!used) return true;
    const ids = open.map((d) => d.id);
    let ok = true;
    try {
      for (const key of Object.keys(localStorage)) if (key === OLD || key === `${OLD}-unsaved` || (key.startsWith(TAB) && !ids.includes(key.slice(TAB.length)))) localStorage.removeItem(key);
      localStorage.setItem(INDEX, JSON.stringify({ ids, front: activeId }));
    } catch {
      ok = false;
    }
    for (const d of open) {
      const now = { project: d.history.present, name: d.name, saved: !isUnsaved(d) };
      const was = written.get(d.id);
      if (was && was.project === now.project && was.name === now.name && was.saved === now.saved) continue;
      written.set(d.id, now);
      try {
        localStorage.setItem(TAB + d.id, JSON.stringify(now));
      } catch {
        // Storage is full. The previous copy, if any, stays.
        ok = false;
      }
    }
    return ok;
  };
}
