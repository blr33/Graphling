import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  buildExample,
  convertTable,
  needsConversion,
  rebuildConverted,
  baseKind,
  DEFAULT_LEGEND,
  fitGroupedWidth,
  newGroupedTable,
  refitGroupedWidth,
  seriesIds,
  tableKindFor,
  type ConvertLayout,
  emptyProject,
  newAnalysis,
  newColumnTable,
  newGraph,
  newLayout,
  newXYTable,
  PALETTES,
  STYLES,
  copyStyle,
  measureSvg,
  ptToMm,
  resizeGraph,
  type GraphSize,
  feColorMatrix,
  importPrism,
  VISION_MODES,
  type VisionMode,
  pasteStyle,
  type CopiedStyle,
  importPzfx,
  renderGraph,
  applyRecipe,
  type Analysis,
  type AnalysisType,
  type DataTable,
  type GraphKind,
  type GraphSpec,
  type LayoutPage,
  type PlacedSource,
  type Project,
  type StyleName,
} from "@graphling/plot";
import brand from "../../../brand.json";
import { runAnalysis, type AnalysisOutput } from "./analysis";
import { AnalyzeDialog } from "./components/AnalyzeDialog";
import { ExamplesDialog } from "./components/ExamplesDialog";
import { CommandPalette, type Command } from "./components/CommandPalette";
import { FormatPanel } from "./components/FormatPanel";
import { GraphView, baseScale } from "./components/GraphView";
import { LayoutView, PAGE_SCALE, arrange } from "./components/LayoutView";
import { AiSettingsDialog, DropBox, SourceView, readDataFiles } from "./components/Files";
import { Icon, type IconName } from "./components/Icons";
import { IconMenu } from "./components/IconMenu";
import { insertOnCanvas } from "./components/InsertTools";
import { ImportDialog } from "./components/ImportDialog";
import { loadAi, type AiSettings } from "./ai";
import { addVersion, updateVersion } from "./importer";
import { ResultsView } from "./components/ResultsView";
import { StartScreen, type StartChoice } from "./components/StartScreen";
import { TableView } from "./components/TableView";
import { copyGraph, exportPdf, exportPng, exportSvg } from "./export";
import { parseProject, renderPage, uid, type ImportRecipe, type SourceFile } from "@graphling/plot";
import { isDesktop, onFilesOpened, openTextFile, saveFile, takeOpenedFiles } from "./fileio";
import { isBlank, isUnsaved, useProjects, type Kind, type Sel } from "./store";
import { loadSession, sessionWriter } from "./session";
import { ProjectTabs } from "./components/ProjectTabs";
import { AssistantDock, type AssistantTarget } from "./components/AssistantDock";
import { ConvertDialog, DerivedBanner, GRAPH_TYPES, GraphGallery, switchKind } from "./components/GraphTypes";
import { SCALES, withScale } from "./components/ObjectOptions";
import { MenuBar, keys, type Menu } from "./components/MenuBar";
import { useNativeMenu } from "./nativeMenu";

/** The axes of a graph that hold numbers, and so can be linear or logarithmic. */
const logAxes = (g: GraphSpec): { key: "xAxis" | "yAxis"; name: string }[] =>
  g.kind === "heatmap" ? [] : g.kind === "xy" ? [{ key: "yAxis", name: "Y" }, { key: "xAxis", name: "X" }] : [{ key: "yAxis", name: "Y" }];

/** A grouped graph is made as wide as its groups need. */
const sized = (t: DataTable, g: GraphSpec) => (t.kind === "grouped" ? fitGroupedWidth(g, t) : g);
/** Applies a journal preset: its text, line and symbol sizes, and its usual plot size. */
const restyle = (g: GraphSpec, n: StyleName, t: DataTable | undefined): GraphSpec => {
  const st = STYLES[n];
  const [plotWidth, plotHeight] = g.kind === "xy" || t?.kind === "grouped" ? st.xy : st.column;
  const next = { ...g, styleName: n, fontSize: st.fontSize, lineWidth: st.lineWidth, symbolSize: st.symbolSize, plotWidth, plotHeight };
  return t ? sized(t, next) : next;
};
const TABLE_ICON: Record<DataTable["kind"], string> = { column: "▥", xy: "XY", grouped: "▤" };

const TABS: [Kind, string][] = [["table", "Data"], ["graph", "Graph"], ["analysis", "Analysis"], ["layout", "Layout"]];
/** "89 × 70 mm": the size of a drawing on paper. */
const printedSize = (svg: string) => {
  const m = measureSvg(svg);
  return `${Number(ptToMm(m.width).toFixed(1))} × ${Number(ptToMm(m.height).toFixed(1))} mm`;
};

/** A file name without its extension. */
const projectName = (fileName: string) => fileName.replace(/\.[^.]+$/, "") || "Untitled";

export function App() {
  const { docs, doc, project, patch, update, undo, redo, canUndo, canRedo, openDoc, closeDoc, activate } = useProjects();
  const { sel, lastOf, zooms } = doc;
  const setSel = (next: Sel) => patch((d) => ({ ...d, sel: next }));
  // The desktop app may have been launched by double-clicking a project, so it checks for one before showing the welcome window.
  const [launching, setLaunching] = useState(isDesktop);
  const [start, setStart] = useState<"project" | "table" | null>(() => (isDesktop() ? null : "project"));
  // A tab the user asked to close while it has unsaved changes.
  const [closing, setClosing] = useState<string | null>(null);
  const [analyzeFor, setAnalyzeFor] = useState<string | null>(null);
  const [palette, setPalette] = useState(false);
  const [examples, setExamples] = useState(false);
  const [selectedSeries, setSelectedSeries] = useState<string[]>([]);
  const [layoutSel, setLayoutSel] = useState<string[]>([]);
  // Import window: a file (new or already in the project), and the version being edited, if any.
  const [importing, setImporting] = useState<{ source: SourceFile; tableId?: string; queue: SourceFile[]; pick?: number | "custom" } | null>(null);
  const [ai, setAi] = useState<AiSettings>(loadAi);
  const [aiSettings, setAiSettings] = useState(false);
  const [dragging, setDragging] = useState(false);
  const zoomView = sel?.type === "layout" ? "layout" : "graph";
  const zoom = zooms[zoomView];
  const setZoom = (z: number) => patch((d) => ({ ...d, zooms: { ...d.zooms, [zoomView]: z } }));
  // Graph type gallery: change the current graph's type, or pick a type for a new graph of a table.
  const [gallery, setGallery] = useState<{ mode: "change" } | { mode: "new"; tableId: string } | null>(null);
  // Conversion prompt: a graph type was picked that needs the other kind of table.
  const [converting, setConverting] = useState<{ tableId: string; kind: GraphKind; graphId?: string } | null>(null);
  const [assistantOpen, setAssistantOpenRaw] = useState(() => localStorage.getItem("graphling-assistant-open") === "1");
  const setAssistantOpen = (v: boolean) => (setAssistantOpenRaw(v), localStorage.setItem("graphling-assistant-open", v ? "1" : "0"));
  const [navMode, setNavModeRaw] = useState<"family" | "type">(() => (localStorage.getItem("graphling-nav") === "type" ? "type" : "family"));
  const setNavMode = (v: "family" | "type") => (setNavModeRaw(v), localStorage.setItem("graphling-nav", v));
  const [showFormat, setShowFormat] = useState(true);
  const [tips, setTips] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Last time's projects, offered on the welcome window until something is opened.
  const [lastSession] = useState(loadSession);
  const [storeSession] = useState(sessionWriter);
  const storageWarned = useRef(false);

  useEffect(() => {
    if (storeSession(docs, doc.id) || storageWarned.current) return;
    storageWarned.current = true;
    setMessage("The open projects are too large to keep a recovery copy. Save them to files to be safe.");
  }, [docs, doc.id, storeSession]);

  // Panels and selections belong to the project they were opened over.
  useEffect(() => {
    setPalette(false);
    setImporting(null);
    setAnalyzeFor(null);
    setGallery(null);
    setConverting(null);
    setClosing((id) => (id === doc.id ? id : null));
  }, [doc.id]);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 3500);
    return () => clearTimeout(t);
  }, [message]);

  const outputs = useMemo(() => {
    const m = new Map<string, AnalysisOutput>();
    for (const a of project.analyses) m.set(a.id, runAnalysis(a, project.tables.find((t) => t.id === a.tableId)));
    return m;
  }, [project.analyses, project.tables]);

  const table = (id: string | undefined) => project.tables.find((t) => t.id === id);
  const currentGraph = sel?.type === "graph" ? project.graphs.find((g) => g.id === sel.id) : undefined;
  const currentTable = sel?.type === "table" ? table(sel.id) : currentGraph ? table(currentGraph.tableId) : sel?.type === "analysis" ? table(project.analyses.find((a) => a.id === sel.id)?.tableId) : undefined;

  const showsLegend = currentGraph?.legend?.show ?? (!!currentTable && currentTable.kind !== "column" && currentTable.datasets.length > 1);

  const updateTable = useCallback(
    (id: string) => (fn: (t: DataTable) => DataTable, key?: string) => update((p) => {
        const before = p.tables.find((t) => t.id === id);
        if (!before) return p;
        const after = fn(before);
        return { ...p, tables: p.tables.map((t) => (t.id === id ? after : t)), graphs: after.kind === "grouped" ? p.graphs.map((g) => refitGroupedWidth(g, before, after)) : p.graphs };
      }, key ? `${id}-${key}` : undefined),
    [update],
  );
  const updateLayout = useCallback(
    (id: string) => (fn: (l: LayoutPage) => LayoutPage, key?: string) => update((p) => ({ ...p, layouts: (p.layouts ?? []).map((l) => (l.id === id ? fn(l) : l)) }), key ? `${id}-${key}` : undefined),
    [update],
  );
  const updateGraph = useCallback(
    (id: string) => (fn: (g: GraphSpec) => GraphSpec, key?: string) => update((p) => ({ ...p, graphs: p.graphs.map((g) => (g.id === id ? fn(g) : g)) }), key ? `${id}-${key}` : undefined),
    [update],
  );

  /** "Untitled", "Untitled 2"… for a project that has no file yet. */
  const untitled = () => {
    const taken = new Set(docs.filter((d) => !isBlank(d)).map((d) => d.name));
    let name = "Untitled";
    for (let n = 2; taken.has(name); n++) name = `Untitled ${n}`;
    return name;
  };
  /** Shows a changed project: in a new tab if the user is starting a project, otherwise as an undoable step in this one. */
  const place = (next: Project, show: Sel) => {
    if (start === "project") openDoc({ name: untitled(), project: next, saved: false, sel: show });
    else {
      update(() => next);
      setSel(show);
    }
    setStart(null);
  };

  const create = (c: StartChoice) => {
    const base = start === "table" ? project : emptyProject();
    const n = base.tables.length + 1;
    const t = c.table === "column" ? newColumnTable(`Data ${n}`, c.data) : c.table === "grouped" ? newGroupedTable(`Data ${n}`, c.data, c.replicates) : newXYTable(`Data ${n}`, c.data, c.replicates);
    if (t.kind === "column" && c.graph === "heatmap") t.rowNames = c.data === "starter" ? ["Gene A", "Gene B", "Gene C"] : undefined;
    const g = sized(t, newGraph(t.id, c.graph, `Graph ${n}`, c.data === "starter" && c.graph !== "heatmap" ? (c.table === "xy" ? "Response (%)" : "Fold change") : "", c.style));
    const next: Project = { ...base, tables: [...base.tables, t], graphs: [...base.graphs, g] };
    place(next, c.data === "starter" ? { type: "graph", id: g.id } : { type: "table", id: t.id });
  };

  const openExample = (id: string, style: StyleName) => {
    const b = buildExample(id, style);
    const keep = start === "project" ? emptyProject() : project;
    const taken = new Set(keep.graphs.map((g) => g.name));
    b.graphs.forEach((g) => {
      let name = g.name;
      for (let k = 2; taken.has(name); k++) name = `${g.name} ${k}`;
      taken.add((g.name = name));
    });
    const next: Project = { ...keep, tables: [...keep.tables, ...b.tables], analyses: [...keep.analyses, ...b.analyses], graphs: [...keep.graphs, ...b.graphs] };
    place(next, { type: "graph", id: b.graphs[0].id });
    setExamples(false);
  };

  const addGraph = (t: DataTable, kind?: GraphKind) => {
    const n = project.graphs.length + 1;
    const g = sized(t, newGraph(t.id, kind ?? (t.kind === "column" ? "scatter" : t.kind === "grouped" ? "groupedDot" : "xy"), `Graph ${n}`));
    update((p) => ({ ...p, graphs: [...p.graphs, g] }));
    setSel({ type: "graph", id: g.id });
  };

  /**
   * Picks a graph type for a new graph of a table, or for an existing graph. If the table cannot be
   * drawn as that type, the conversion prompt opens instead of blocking the choice.
   */
  const pickKind = (k: GraphKind, t: DataTable, graphId?: string) => {
    if (needsConversion(t, k)) return setConverting({ tableId: t.id, kind: k, graphId });
    if (graphId) updateGraph(graphId)((g) => switchKind(g, k));
    else addGraph(t, k);
  };

  /** Makes (or reuses) a converted copy of a table and points a new or existing graph at it, as one undoable step. */
  const convertAndGraph = (c: { tableId: string; kind: GraphKind; graphId?: string }, layout: ConvertLayout) => {
    const original = table(c.tableId);
    if (!original) return;
    const reuse = project.tables.find((t) => t.derived?.fromId === original.id && t.derived.layout === layout && t.kind === tableKindFor(c.kind));
    const target = reuse ?? convertTable(original, layout);
    const old = c.graphId ? project.graphs.find((g) => g.id === c.graphId) : undefined;
    let g: GraphSpec;
    if (old) {
      // Same graph (so layouts that use it keep it), redrawn from the new table with its name and titles kept.
      g = { ...sized(target, newGraph(target.id, c.kind, old.name, old.yAxis.title, old.styleName && old.styleName in STYLES ? (old.styleName as StyleName) : undefined)), id: old.id, title: old.title };
    } else g = sized(target, newGraph(target.id, c.kind, `Graph ${project.graphs.length + 1}`));
    update((p) => ({
      ...p,
      tables: reuse ? p.tables : [...p.tables, target],
      graphs: old ? p.graphs.map((x) => (x.id === old.id ? g : x)) : [...p.graphs, g],
    }));
    setSel({ type: "graph", id: g.id });
    setConverting(null);
    setMessage(reuse ? `Drawn from “${target.name}”, made earlier from this table.` : `Made “${target.name}”. The original table is unchanged.`);
  };

  const runNew = (tableId: string, type: AnalysisType, name: string, options: Analysis["options"]) => {
    const a = newAnalysis(tableId, type, name, options);
    update((p) => ({
      ...p,
      analyses: [...p.analyses, a],
      // Graphs of this table with no linked analysis start showing this one.
      graphs: p.graphs.map((g) => (g.tableId === tableId && !g.analysisId && type !== "descriptive" ? { ...g, analysisId: a.id } : g)),
    }));
    setAnalyzeFor(null);
    setSel({ type: "analysis", id: a.id });
  };

  const remove = (s: NonNullable<Sel>) => {
    update((p) => {
      if (s.type === "table") {
        return {
          ...p,
          tables: p.tables.filter((t) => t.id !== s.id),
          analyses: p.analyses.filter((a) => a.tableId !== s.id),
          graphs: p.graphs.filter((g) => g.tableId !== s.id),
        };
      }
      if (s.type === "analysis") return { ...p, analyses: p.analyses.filter((a) => a.id !== s.id), graphs: p.graphs.map((g) => (g.analysisId === s.id ? { ...g, analysisId: undefined } : g)) };
      if (s.type === "layout") return { ...p, layouts: (p.layouts ?? []).filter((l) => l.id !== s.id) };
      // Removing a file keeps the tables made from it; they just stop being linked to it.
      if (s.type === "source") return { ...p, sources: (p.sources ?? []).filter((x) => x.id !== s.id), tables: p.tables.map((t) => (t.import?.sourceId === s.id ? { ...t, import: undefined } : t)) };
      return { ...p, graphs: p.graphs.filter((g) => g.id !== s.id), layouts: (p.layouts ?? []).map((l) => ({ ...l, items: l.items.filter((i) => i.kind !== "graph" || i.graphId !== s.id) })) };
    });
    setSel(null);
  };

  const rename = (s: NonNullable<Sel>, name: string) =>
    update(
      (p) =>
        s.type === "table"
          ? { ...p, tables: p.tables.map((t) => (t.id === s.id ? { ...t, name } : t)) }
          : s.type === "analysis"
            ? { ...p, analyses: p.analyses.map((a) => (a.id === s.id ? { ...a, name } : a)) }
            : s.type === "layout"
              ? { ...p, layouts: (p.layouts ?? []).map((l) => (l.id === s.id ? { ...l, name } : l)) }
              : s.type === "source"
                ? { ...p, sources: (p.sources ?? []).map((x) => (x.id === s.id ? { ...x, name } : x)) }
              : { ...p, graphs: p.graphs.map((g) => (g.id === s.id ? { ...g, name } : g)) },
      `rename-${s.id}`,
    );

  const save = async () => {
    const name = await saveFile(`${doc.name}.${brand.fileExtension}`, JSON.stringify({ ...project, name: doc.name }, null, 1), brand.fileExtension, `${brand.name} project`);
    if (name === null) return false;
    patch((d) => ({ ...d, name: projectName(name), saved: project }));
    setMessage("Project saved.");
    return true;
  };

  /** Opens the text of a project file in its own tab, or brings its tab forward if it is already open. */
  const openProjectText = (fileName: string, text: string) => {
    try {
      const name = projectName(fileName);
      const p = { ...parseProject(text), name };
      const contents = JSON.stringify(p);
      const already = docs.find((d) => d.name === name && d.saved && JSON.stringify({ ...parseProject(JSON.stringify(d.saved)), name }) === contents);
      if (already) activate(already.id);
      else openDoc({ name, project: p, saved: true });
      setStart(null);
      setExamples(false);
      setTips(false);
      return true;
    } catch (e) {
      setMessage(`Could not open ${fileName}: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  };

  const continueSession = () => {
    const ids = lastSession.docs.map(openDoc);
    activate(ids[lastSession.front] ?? ids[0]);
    setStart(null);
  };

  const closeNow = (id: string) => {
    setClosing(null);
    closeDoc(id);
    if (docs.length === 1) setStart("project");
  };
  /** Closes a tab, asking first if it has unsaved changes. */
  const close = (id: string) => {
    const d = docs.find((x) => x.id === id);
    if (!d || isBlank(d)) return;
    if (!isUnsaved(d)) return closeNow(id);
    // Bring it forward, so the question is about what is on screen.
    activate(id);
    setClosing(id);
  };
  const stepTab = (by: number) => activate(docs[(docs.indexOf(doc) + by + docs.length) % docs.length].id);

  const open = async () => {
    try {
      const f = await openTextFile([brand.fileExtension, "json"], `${brand.name} project`);
      if (f) openProjectText(f.name, f.text);
    } catch (e) {
      setMessage(`Could not open the file: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  /** Opens a project double-clicked in Finder or Explorer. At launch, the welcome window shows only if there is none. */
  const openFromSystem = async (atLaunch: boolean) => {
    let opened = false;
    try {
      const files = await takeOpenedFiles();
      // The file takes the place of the welcome window, so unsaved work from last time comes back in tabs behind it.
      if (atLaunch && files.some((f) => f.text !== null)) lastSession.docs.filter((d) => !d.saved).forEach(openDoc);
      for (const f of files) {
        if (f.text !== null) opened = openProjectText(f.name, f.text) || opened;
        else setMessage(f.error ?? `Could not open ${f.name}.`);
      }
    } catch (e) {
      setMessage(`Could not open the file: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!atLaunch) return;
    if (!opened && docs.every(isBlank)) setStart((s) => s ?? "project");
    setLaunching(false);
  };
  const openFromSystemNow = useRef(openFromSystem);
  openFromSystemNow.current = openFromSystem;
  useEffect(() => {
    if (!isDesktop()) return;
    const stop = onFilesOpened(() => openFromSystemNow.current(false));
    openFromSystemNow.current(true);
    return stop;
  }, []);

  const graphExtras = (g: GraphSpec) => {
    const out = g.analysisId ? outputs.get(g.analysisId) : undefined;
    return { brackets: out?.brackets ?? [], fits: out?.fits ?? [] };
  };
  const extras = useMemo(() => (currentGraph ? graphExtras(currentGraph) : { brackets: [], fits: [] }), [currentGraph, outputs]); // eslint-disable-line react-hooks/exhaustive-deps

  const currentLayout = sel?.type === "layout" ? project.layouts?.find((l) => l.id === sel.id) : undefined;
  // Every graph drawn once, for placing on layout pages.
  const sources = useMemo(() => {
    const m = new Map<string, PlacedSource>();
    if (!currentLayout && sel?.type !== "layout") return m;
    for (const g of project.graphs) {
      const t = table(g.tableId);
      if (!t) continue;
      const r = renderGraph(g, t, graphExtras(g));
      m.set(g.id, { svg: r.svg, width: r.layout.width, height: r.layout.height });
    }
    return m;
  }, [project.graphs, project.tables, outputs, sel?.type]); // eslint-disable-line react-hooks/exhaustive-deps

  // Screen size relative to paper: a screen pixel is 1/96 inch and a point is 1/72 inch.
  const viewScale = (currentGraph ? baseScale(currentGraph) : PAGE_SCALE) / (96 / 72);
  const zoomLevel = zoom * viewScale;
  const setLevel = (level: number) => setZoom(Math.min(6, Math.max(0.25, level)) / viewScale);
  const actualSize = () => setLevel(1);
  // Steps land on round numbers: 100%, 125%, 150%…
  const zoomIn = () => setLevel(Math.floor(zoomLevel * 4 + 1.01) / 4);
  const zoomOut = () => setLevel(Math.ceil(zoomLevel * 4 - 1.01) / 4);

  /** Resizes a graph everywhere it appears. Its text, lines and symbols keep their size. */
  const resize = (id: string) => (size: GraphSize, key?: string) =>
    updateGraph(id)((g) => {
      const t = table(g.tableId);
      return t ? resizeGraph(g, t, graphExtras(g), size) : g;
    }, key);
  /** Older versions scaled graphs on a layout, text included. Moves that scale into each graph's own size instead. */
  const restoreText = () => {
    const page = currentLayout;
    if (!page) return;
    update((p) => {
      const scale = new Map(page.items.flatMap((i) => (i.kind === "graph" && i.scale !== 1 ? [[i.graphId, i.scale] as const] : [])));
      return {
        ...p,
        graphs: p.graphs.map((g) => {
          const s = scale.get(g.id);
          const t = p.tables.find((x) => x.id === g.tableId);
          const now = s && t && renderGraph(g, t, graphExtras(g)).layout;
          return now ? resizeGraph(g, t!, graphExtras(g), { width: now.width * s, height: now.height * s }) : g;
        }),
        layouts: (p.layouts ?? []).map((l) => (l.id === page.id ? { ...l, items: l.items.map((i) => (i.kind === "graph" ? { ...i, scale: 1 } : i)) } : l)),
      };
    });
    setMessage("Text is back to full size; the graphs keep their place and size. Undo reverses it.");
  };

  /** What Copy and Export act on: the current graph, or the current layout page (or its selection). */
  const target = (): { svg: string; name: string } | null => {
    if (currentLayout) return { svg: renderPage(currentLayout, sources, layoutSel.length ? layoutSel : undefined).svg, name: currentLayout.name };
    if (currentGraph && currentTable) return { svg: renderGraph(currentGraph, currentTable, extras).svg, name: currentGraph.name };
    return null;
  };

  const doExport = async (fmt: "svg" | "png" | "pdf", dpi = 300) => {
    const t = target();
    if (!t) {
      setMessage("Select a graph or layout to export.");
      return;
    }
    const { svg, name } = t;
    try {
      const ok = fmt === "svg" ? await exportSvg(svg, name) : fmt === "png" ? await exportPng(svg, name, dpi) : await exportPdf(svg, name);
      if (ok) setMessage(`Exported ${name} as ${fmt.toUpperCase()}, ${printedSize(svg)}.`);
    } catch (e) {
      setMessage(`Export failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  // Copy style / Paste style: formatting from one graph onto others (the current graph, or graphs selected on a layout).
  const [copiedStyle, setCopiedStyle] = useState<CopiedStyle | null>(null);
  // Colour-vision preview: changes only what is shown on screen, never the file or exports.
  const [vision, setVision] = useState<VisionMode>("normal");
  const styleTargets = (): string[] => {
    if (currentGraph) return [currentGraph.id];
    if (currentLayout) return currentLayout.items.filter((i) => i.kind === "graph" && layoutSel.includes(i.id)).map((i) => (i as { graphId: string }).graphId);
    return [];
  };
  const copyGraphStyle = () => {
    const id = styleTargets()[0];
    const g = project.graphs.find((x) => x.id === id);
    if (!g) return setMessage("Select a graph to copy its style.");
    setCopiedStyle(copyStyle(g, table(g.tableId)));
    setMessage(`Copied the style of “${g.name}”. Select other graphs and choose Edit → Paste style.`);
  };
  const pasteGraphStyle = () => {
    const ids = styleTargets();
    if (!copiedStyle || !ids.length) return setMessage(copiedStyle ? "Select a graph (or graphs on a layout) to paste the style onto." : "Copy a graph's style first (Edit → Copy style).");
    update((p) => ({ ...p, graphs: p.graphs.map((g) => (ids.includes(g.id) ? pasteStyle(g, copiedStyle, p.tables.find((t) => t.id === g.tableId)) : g)) }));
    setMessage(`Pasted the style of “${copiedStyle.from}” onto ${ids.length} graph${ids.length === 1 ? "" : "s"}. Undo reverses it.`);
  };

  const doCopy = async () => {
    const t = target();
    if (!t) return;
    try {
      const how = await copyGraph(t.svg);
      setMessage(how === "vector" ? `Copied as vector artwork, ${printedSize(t.svg)}.` : `Copied as a picture. Browsers drop its size, so set it to ${printedSize(t.svg)} after pasting, or use the desktop app.`);
    } catch (e) {
      setMessage(`Copy failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  /** Files dropped or chosen are added under Files and opened as tables to inspect. No graph is made until one is chosen. */
  const importFiles = async (files0: FileList | File[]) => {
    // Prism files become data tables straight away; everything else goes through the CSV inspector.
    const dropped = Array.from(files0);
    const isProject = (f: File) => f.name.toLowerCase().endsWith(`.${brand.fileExtension}`);
    const projectFiles = dropped.filter(isProject);
    for (const f of projectFiles) {
      if (f.size > 50 * 1024 * 1024) setMessage(`${f.name} is too large to open.`);
      else openProjectText(f.name, await f.text());
    }
    const all = dropped.filter((f) => !isProject(f));
    if (projectFiles.length) {
      if (all.length) setMessage("Opened the project. Drop the data files again to add them to it.");
      return;
    }
    const prismFiles = all.filter((f) => /\.(pzfx|prism)$/i.test(f.name));
    const files = all.filter((f) => !prismFiles.includes(f));
    let next = start === "project" ? emptyProject() : project;
    let show: Sel = null;
    if (prismFiles.length) {
      const tables: DataTable[] = [];
      const graphs: GraphSpec[] = [];
      const analyses: Analysis[] = [];
      const notes: string[] = [];
      for (const f of prismFiles) {
        try {
          if (f.size > 100 * 1024 * 1024) throw new Error("larger than 100 MB");
          const r = /\.pzfx$/i.test(f.name) ? importPzfx(await f.text()) : importPrism(new Uint8Array(await f.arrayBuffer()));
          tables.push(...r.tables);
          graphs.push(...(r.graphs ?? []));
          analyses.push(...(r.analyses ?? []));
          notes.push(...r.warnings.map((w) => `${f.name}: ${w}`));
        } catch (e) {
          notes.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      if (tables.length) {
        // A graph of a table with an imported t test shows its bracket.
        for (const g of graphs) {
          const a = analyses.find((x) => x.tableId === g.tableId);
          if (a) g.analysisId = a.id;
        }
        next = { ...next, tables: [...next.tables, ...tables], graphs: [...next.graphs, ...graphs], analyses: [...next.analyses, ...analyses] };
        show = graphs[0] ? { type: "graph", id: graphs[0].id } : { type: "table", id: tables[0].id };
      }
      const parts = [`${tables.length} table${tables.length === 1 ? "" : "s"}`, graphs.length && `${graphs.length} graph${graphs.length === 1 ? "" : "s"}`, analyses.length && `${analyses.length} analys${analyses.length === 1 ? "is" : "es"}`].filter(Boolean) as string[];
      const opened = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
      setMessage(`Opened ${opened} from Prism.${notes.length ? " " + notes.join(" ") : ""}`);
    }
    const { ok, skipped } = await readDataFiles(files);
    if (skipped.length) setMessage(`Skipped ${skipped.join(", ")}: Graphling imports CSV, TSV and TXT files and Prism .pzfx and .prism files. Export FCS data from FlowJo or similar as CSV first.`);
    const added: SourceFile[] = ok.map((f) => ({ id: uid("s"), name: f.name, text: f.text, importedAt: new Date().toISOString() }));
    if (added.length) {
      next = { ...next, sources: [...(next.sources ?? []), ...added] };
      show = { type: "source", id: added[0].id };
    }
    if (show) place(next, show);
    if (added.length > 1) setMessage(`Added ${added.length} files under Files. Each opens as a table to check before graphing.`);
  };

  const applyImport = (r: ImportRecipe) => {
    if (!importing) return;
    const { source, tableId, queue } = importing;
    if (tableId) {
      update((p) => updateVersion(p, tableId, r));
      const g = project.graphs.find((x) => x.tableId === tableId);
      if (g) setSel({ type: "graph", id: g.id });
    } else {
      const out = addVersion(project, source, r, uid("t"));
      update(() => out.project);
      setSel({ type: "graph", id: out.graphId });
      setStart(null);
    }
    setImporting(queue.length ? { source: queue[0], queue: queue.slice(1) } : null);
  };

  const editImport = (t: DataTable) => {
    const src = project.sources?.find((x) => x.id === t.import?.sourceId);
    if (src && t.import) setImporting({ source: src, tableId: t.id, queue: [] });
  };

  // Files can be dropped anywhere in the window, not only on the drop box.
  // The "drop here" overlay shows only while files are being dragged over the window: it hides
  // after any drop (the drop box stops the drop event, so this listens in the capture phase),
  // when the drag ends or leaves, and on its own if no drag event arrives for a moment.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
    const hide = () => {
      if (timer) clearTimeout(timer);
      setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setDragging(false), 400);
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) hide();
    };
    const dropCapture = () => hide();
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer?.files.length) importFiles(e.dataTransfer.files);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragend", hide);
    window.addEventListener("drop", dropCapture, true);
    window.addEventListener("drop", drop);
    window.addEventListener("pointermove", hide);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragend", hide);
      window.removeEventListener("drop", dropCapture, true);
      window.removeEventListener("drop", drop);
      window.removeEventListener("pointermove", hide);
    };
  });

  const commands: Command[] = useMemo(() => {
    const c: Command[] = [
      { id: "new-table", label: "New data table and graph", hint: "add create", run: () => setStart("table") },
      { id: "new-project", label: "New project", hint: "start over", run: () => setStart("project") },
      { id: "open", label: "Open project…", hint: "file load", run: open },
      { id: "examples", label: "Open example data…", hint: "sample demo nature science cell", run: () => setExamples(true) },
      { id: "import", label: "Import a CSV file…", hint: "drop data file flow cytometry fcs flowjo", run: () => document.querySelector<HTMLElement>(".drop-box")?.click() },
      { id: "import-prism", label: "Open a Prism file (.pzfx or .prism)…", hint: "graphpad prism pzfx import data tables", run: () => document.querySelector<HTMLElement>(".drop-box")?.click() },
      { id: "copy-style", label: "Copy style of this graph", hint: "format match panels magic", run: () => copyGraphStyle() },
      { id: "paste-style", label: "Paste style onto this graph", hint: "format match panels magic apply", run: () => pasteGraphStyle() },
      { id: "ai", label: "AI assistant settings…", hint: "api key anthropic claude", run: () => setAiSettings(true) },
      ...docs.filter((d) => d !== doc).map((d) => ({ id: `tab-${d.id}`, label: `Go to project: ${d.name}`, hint: "switch tab open", run: () => activate(d.id) })),
      { id: "close", label: "Close project", hint: "tab", run: () => close(doc.id) },
      { id: "save", label: "Save project…", hint: "file", run: save },
      { id: "layout", label: "New layout page", hint: "figure arrange panels page", run: () => newLayoutPage() },
      { id: "undo", label: "Undo", run: undo },
      { id: "redo", label: "Redo", run: redo },
    ];
    if (currentTable) {
      c.push({ id: "analyze", label: `Analyze ${currentTable.name}…`, hint: "statistics test t test anova regression fit", run: () => setAnalyzeFor(currentTable.id) });
      c.push({ id: "graph", label: `New graph of ${currentTable.name}`, hint: "add", run: () => addGraph(currentTable) });
    }
    if (currentGraph) {
      const ug = updateGraph(currentGraph.id);
      c.push(
        { id: "copy", label: "Copy graph (paste into Illustrator as vectors)", hint: "clipboard copy vector illustrator powerpoint", run: doCopy },
        { id: "exp-svg", label: "Export graph as SVG", hint: "vector save", run: () => doExport("svg") },
        { id: "exp-pdf", label: "Export graph as PDF", hint: "vector save", run: () => doExport("pdf") },
        { id: "exp-png", label: "Export graph as PNG (300 dpi)", hint: "image save", run: () => doExport("png") },
        ...logAxes(currentGraph).flatMap(({ key, name }) =>
          SCALES.filter((s) => s.id !== currentGraph[key].scale).map((s) => ({ id: `scale-${key}-${s.id}`, label: `${name} axis: ${s.label} scale`, hint: "log logarithmic log2 log10 ln linear axis scale", run: () => ug((g) => ({ ...g, [key]: withScale(g[key], s.id) })) })),
        ),
        { id: "auto-y", label: "Automatic Y axis range", hint: "reset rescale", run: () => ug((g) => ({ ...g, yAxis: { ...g.yAxis, min: null, max: null } })) },
        { id: "brackets", label: currentGraph.showBrackets ? "Hide significance brackets" : "Show significance brackets", hint: "asterisks stars p value", run: () => ug((g) => ({ ...g, showBrackets: !g.showBrackets })) },
        { id: "sep", label: currentGraph.controlSeparator ? "Hide control separator line" : "Show control separator line", hint: "vertical line control", run: () => ug((g) => ({ ...g, controlSeparator: !g.controlSeparator })) },
        { id: "points", label: currentGraph.showPoints ? "Hide individual points" : "Show individual points", hint: "dots", run: () => ug((g) => ({ ...g, showPoints: !g.showPoints })) },
        { id: "selall", label: "Select all groups", hint: "color", run: () => setSelectedSeries(currentGraph && currentTable ? seriesIds(currentTable) : []) },
      );
      for (const e of [["SD", "Mean ± SD"], ["SEM", "Mean ± SEM"], ["CI95", "Mean with 95% CI"], ["none", "No error bars"]] as const)
        c.push({ id: `err-${e[0]}`, label: `Error bars: ${e[1]}`, hint: "error bars", run: () => ug((g) => ({ ...g, errorBars: e[0] })) });
      c.push({ id: "gallery", label: "Change graph type…", hint: "kind gallery heat map violin", run: () => setGallery({ mode: "change" }) });
      for (const t of GRAPH_TYPES)
        if (currentTable) c.push({ id: `kind-${t.kind}`, label: `Graph type: ${t.name.toLowerCase()}`, hint: currentTable.kind === t.table ? "change" : "change convert table", run: () => pickKind(t.kind, currentTable, currentGraph.id) });
      for (const n of Object.keys(STYLES) as StyleName[]) {
        const st = STYLES[n];
        c.push({ id: `style-${n}`, label: `Style: ${st.label}`, hint: "journal preset font size", run: () => ug((g) => restyle(g, n, currentTable)) });
      }
      for (const p of PALETTES) c.push({ id: `pal-${p.name}`, label: `Colors: ${p.name}`, hint: "palette color scheme", run: () => ug((g) => ({ ...g, palette: p.name, series: {} })) });
    }
    return c;
  }, [docs, currentGraph, currentTable, project, copiedStyle, currentLayout, layoutSel]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      // In a browser these two belong to the browser's own tabs and do not reach the page.
      if (e.ctrlKey && key === "tab") {
        e.preventDefault();
        if (!start && !closing) stepTab(e.shiftKey ? -1 : 1);
        return;
      }
      if (key === "w" && isDesktop()) {
        e.preventDefault();
        if (!start) close(doc.id);
        return;
      }
      const inField = (e.target as HTMLElement).closest("input, textarea, select");
      if (e.altKey && !inField && (e.code === "KeyC" || e.code === "KeyV")) {
        e.preventDefault();
        if (e.code === "KeyC") copyGraphStyle();
        else pasteGraphStyle();
        return;
      }
      if (key === "c" && !inField && (currentGraph || currentLayout) && !window.getSelection()?.toString()) {
        e.preventDefault();
        doCopy();
        return;
      }
      if (key === "k") {
        e.preventDefault();
        setPalette(true);
      } else if (key === "s") {
        e.preventDefault();
        save();
      } else if (key === "o") {
        e.preventDefault();
        open();
      } else if (key === "z" && !inField) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (key === "y" && !inField) {
        e.preventDefault();
        redo();
      }
    };
    // The Mac menu's Edit > Copy sends a copy event instead of a key press; copy the graph then too.
    const onCopy = (e: ClipboardEvent) => {
      const inField = (document.activeElement as HTMLElement | null)?.closest("input, textarea, select");
      if (inField || window.getSelection()?.toString() || !(currentGraph || currentLayout)) return;
      e.preventDefault();
      doCopy();
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("copy", onCopy);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("copy", onCopy);
    };
  });

  useEffect(() => {
    setSelectedSeries([]);
    setLayoutSel([]);
    if (sel) patch((d) => ({ ...d, lastOf: { ...d.lastOf, [sel.type]: sel.id } }));
  }, [doc.id, sel?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const newLayoutPage = () => {
    const n = (project.layouts?.length ?? 0) + 1;
    let page = newLayout(`Layout ${n}`);
    // Start with every graph of the project laid out in rows.
    page = { ...page, items: project.graphs.map((g) => ({ id: `i-${g.id}-${Date.now()}`, kind: "graph" as const, graphId: g.id, x: 0, y: 0, scale: 1 })) };
    const placed = arrange(page, sources.size ? sources : renderAll());
    update((p) => ({ ...p, layouts: [...(p.layouts ?? []), placed] }));
    setSel({ type: "layout", id: placed.id });
  };
  const renderAll = () => {
    const m = new Map<string, PlacedSource>();
    for (const g of project.graphs) {
      const t = table(g.tableId);
      if (!t) continue;
      const r = renderGraph(g, t, graphExtras(g));
      m.set(g.id, { svg: r.svg, width: r.layout.width, height: r.layout.height });
    }
    return m;
  };

  /** Switching tabs reopens the item last viewed in that tab, or the first one. */
  const openTab = (kind: Kind) => {
    const list: { id: string }[] = kind === "table" ? project.tables : kind === "graph" ? project.graphs : kind === "analysis" ? project.analyses : project.layouts ?? [];
    const remembered = lastOf[kind];
    const id = list.find((x) => x.id === remembered)?.id ?? (kind === "graph" && currentTable ? project.graphs.find((g) => g.tableId === currentTable.id)?.id : undefined) ?? list[0]?.id;
    if (id) setSel({ type: kind, id });
    else if (kind === "layout" && project.graphs.length) newLayoutPage();
    else if (kind === "analysis" && currentTable) setAnalyzeFor(currentTable.id);
    else setMessage(kind === "layout" ? "Make a graph first, then add it to a layout." : kind === "analysis" ? "Choose a data table, then click Analyze." : "Nothing here yet.");
  };

  // The "family" of the current item: its data table plus every result and graph made from it.
  const familyOf = (s: NonNullable<Sel>) =>
    s.type === "table" ? s.id : s.type === "analysis" ? project.analyses.find((a) => a.id === s.id)?.tableId : s.type === "graph" ? project.graphs.find((g) => g.id === s.id)?.tableId : undefined;
  const navItem = (s: NonNullable<Sel>, name: string, icon: string, child = false) => (
    <li key={s.id} className={`${sel?.id === s.id ? "on" : ""} ${currentTable && familyOf(s) === currentTable.id ? "family" : ""} ${child ? "child" : ""}`} onClick={() => setSel(s)} title={currentTable && familyOf(s) === currentTable.id ? `Linked to ${currentTable.name}` : undefined}>
      <span className="nav-icon">{icon}</span>
      <input className="nav-name" value={name} onChange={(e) => rename(s, e.target.value)} onFocus={() => setSel(s)} aria-label="Name" />
      {s.type === "table" && (
        <IconMenu
          label={`Add to ${name}`}
          plain
          icon={<Icon name="plus" />}
          items={[
            { label: "New graph…", icon: <Icon name="graph" />, run: () => setGallery({ mode: "new", tableId: s.id }) },
            { label: "New analysis…", icon: <Icon name="analysis" />, run: () => setAnalyzeFor(s.id) },
          ]}
        />
      )}
      <button className="icon" title="Delete" onClick={(e) => (e.stopPropagation(), remove(s))}>×</button>
    </li>
  );

  const analysis = sel?.type === "analysis" ? project.analyses.find((a) => a.id === sel.id) : undefined;

  const hasArt = !!(currentGraph || currentLayout);
  const menus: Menu[] = [
    {
      label: "File",
      items: [
        { label: "New project…", run: () => setStart("project") },
        { label: "New data table…", run: () => setStart("table") },
        { label: "Import CSV file…", run: () => document.querySelector<HTMLElement>(".drop-box")?.click() },
        { label: "Open Prism file (.pzfx, .prism)…", run: () => document.querySelector<HTMLElement>(".drop-box")?.click() },
        "sep",
        { label: "Open…", run: open, shortcut: "Mod+O" },
        { label: "Open example data…", run: () => setExamples(true) },
        "sep",
        { label: "Save…", run: save, shortcut: "Mod+S", disabled: isBlank(doc) },
        { label: "Close project", run: () => close(doc.id), shortcut: isDesktop() ? "Mod+W" : undefined, disabled: isBlank(doc) },
        "sep",
        { heading: currentLayout ? "Export this layout" : "Export this graph" },
        { label: "PDF (vector)", run: () => doExport("pdf"), disabled: !hasArt },
        { label: "SVG (vector)", run: () => doExport("svg"), disabled: !hasArt },
        { label: "PNG (300 dpi)", run: () => doExport("png"), disabled: !hasArt },
        { label: "PNG (600 dpi)", run: () => doExport("png", 600), disabled: !hasArt },
      ],
    },
    {
      label: "Edit",
      items: [
        { label: "Undo", run: undo, shortcut: "Mod+Z", disabled: !canUndo },
        { label: "Redo", run: redo, shortcut: "Mod+Shift+Z", disabled: !canRedo },
        "sep",
        { label: currentLayout && layoutSel.length ? "Copy selection" : currentLayout ? "Copy layout" : "Copy graph", run: doCopy, shortcut: "Mod+C", disabled: !hasArt },
        { label: "Copy style", run: copyGraphStyle, shortcut: "Mod+Alt+C", disabled: !styleTargets().length },
        { label: copiedStyle ? `Paste style of “${copiedStyle.from}”` : "Paste style", run: pasteGraphStyle, shortcut: "Mod+Alt+V", disabled: !copiedStyle || !styleTargets().length },
        { label: "Select all groups", run: () => currentTable && setSelectedSeries(seriesIds(currentTable)), shortcut: "Mod+A", disabled: !currentGraph },
        "sep",
        { label: "Rename or delete: use the list on the left", run: () => undefined, disabled: true },
      ],
    },
    {
      label: "View",
      items: [
        { label: "Zoom in", run: zoomIn },
        { label: "Zoom out", run: zoomOut },
        { label: "Actual size (as printed)", run: actualSize },
        "sep",
        { label: "Sidebar grouped by family", run: () => setNavMode("family"), checked: navMode === "family" },
        { label: "Sidebar grouped by type", run: () => setNavMode("type"), checked: navMode === "type" },
        { label: "Format panel", run: () => setShowFormat(!showFormat), checked: showFormat },
        "sep",
        { heading: "Preview colours as seen with" },
        ...VISION_MODES.map((v) => ({ label: v.label, run: () => setVision(v.mode), checked: vision === v.mode })),
      ],
    },
    {
      label: "Insert",
      items: [
        { label: "Data table…", run: () => setStart("table") },
        { label: "Data from a CSV file…", run: () => document.querySelector<HTMLElement>(".drop-box")?.click() },
        { label: "Graph of this table…", run: () => currentTable && setGallery({ mode: "new", tableId: currentTable.id }), disabled: !currentTable },
        { label: "Analysis of this table…", run: () => currentTable && setAnalyzeFor(currentTable.id), disabled: !currentTable },
        { label: "Layout page", run: () => newLayoutPage(), disabled: !project.graphs.length },
        "sep",
        { label: "Text box", run: () => insertOnCanvas("text"), disabled: !hasArt },
        { label: "Arrow", run: () => insertOnCanvas("arrow"), disabled: !hasArt },
        { label: "Line", run: () => insertOnCanvas("line"), disabled: !hasArt },
        { label: "Rectangle", run: () => insertOnCanvas("rect"), disabled: !hasArt },
        { label: "Ellipse", run: () => insertOnCanvas("ellipse"), disabled: !hasArt },
        { label: "Callout", run: () => insertOnCanvas("calloutRound"), disabled: !hasArt },
        { label: "Graph title", run: () => currentGraph && updateGraph(currentGraph.id)((g) => ({ ...g, title: g.title || g.name })), disabled: !currentGraph },
      ],
    },
    {
      label: "Format",
      items: currentGraph
        ? [
            { label: "Graph type…", run: () => setGallery({ mode: "change" }) },
            "sep",
            { heading: "Journal style" },
            ...(Object.keys(STYLES) as StyleName[]).map((n) => ({
              label: STYLES[n].label,
              checked: (currentGraph.styleName ?? "Nature") === n,
              run: () => {
                updateGraph(currentGraph.id)((g) => restyle(g, n, currentTable));
              },
            })),
            "sep",
            ...logAxes(currentGraph).flatMap(({ key, name }) => [
              { heading: `${name} axis scale` },
              ...SCALES.map((s) => ({ label: s.label, checked: currentGraph[key].scale === s.id, run: () => updateGraph(currentGraph.id)((g) => ({ ...g, [key]: withScale(g[key], s.id) })) })),
            ]),
            "sep",
            { label: "Automatic axis range", run: () => updateGraph(currentGraph.id)((g) => ({ ...g, yAxis: { ...g.yAxis, min: null, max: null }, xAxis: { ...g.xAxis, min: null, max: null } })) },
            { label: "Line after the control group", checked: currentGraph.controlSeparator, run: () => updateGraph(currentGraph.id)((g) => ({ ...g, controlSeparator: !g.controlSeparator })), disabled: !(currentTable?.kind === "column" && currentTable.controlId) },
            { label: "Show legend", checked: showsLegend, run: () => updateGraph(currentGraph.id)((g) => ({ ...g, legend: { ...DEFAULT_LEGEND, ...g.legend, show: !showsLegend } })), disabled: currentGraph.kind === "heatmap" },
            { label: "Show individual points", checked: currentGraph.showPoints || baseKind(currentGraph.kind) === "scatter", run: () => updateGraph(currentGraph.id)((g) => ({ ...g, showPoints: !g.showPoints })), disabled: baseKind(currentGraph.kind) === "scatter" || currentGraph.kind === "heatmap" },
          ]
        : [{ label: "Select a graph to format it", run: () => undefined, disabled: true }],
    },
    {
      label: "Analyze",
      items: [
        { label: "Analyze this table…", run: () => currentTable && setAnalyzeFor(currentTable.id), disabled: !currentTable },
        { label: "Show the results", run: () => openTab("analysis"), disabled: !project.analyses.length },
        "sep",
        { label: currentGraph?.showBrackets ? "Hide significance brackets" : "Show significance brackets", run: () => currentGraph && updateGraph(currentGraph.id)((g) => ({ ...g, showBrackets: !g.showBrackets })), disabled: !currentGraph?.analysisId },
      ],
    },
    {
      label: "Window",
      items: [
        ...TABS.map(([kind, label]) => ({ label, run: () => openTab(kind), checked: sel?.type === kind })),
        "sep" as const,
        { label: "Assistant", run: () => setAssistantOpen(!assistantOpen), checked: assistantOpen },
        ...(isBlank(doc)
          ? []
          : [
              "sep" as const,
              { heading: "Open projects" },
              ...docs.map((d) => ({ label: d.name, run: () => activate(d.id), checked: d === doc })),
              { label: "Next project", run: () => stepTab(1), shortcut: isDesktop() ? "Ctrl+Tab" : undefined, disabled: docs.length < 2 },
            ]),
      ],
    },
    {
      label: "Help",
      items: [
        { label: "Search actions…", run: () => setPalette(true), shortcut: "Mod+K" },
        { label: "Mouse and keyboard tips…", run: () => setTips(true) },
        { label: "Assistant settings…", run: () => setAiSettings(true) },
        "sep",

      ],
    },
  ];

  const zoomMenu = (
    <IconMenu
      label="Zoom"
      className="zoom"
      icon={<Icon name="zoom" />}
      text={`${Math.round(zoomLevel * 100)}%`}
      items={[
        { label: "Zoom in", icon: <Icon name="plus" />, stay: true, disabled: zoomLevel >= 5.99, run: zoomIn },
        { label: "Zoom out", icon: <Icon name="minus" />, stay: true, disabled: zoomLevel <= 0.26, run: zoomOut },
        "sep",
        ...[0.5, 0.75, 1, 1.5, 2, 3].map((z) => ({ label: z === 1 ? "100% (actual size)" : `${z * 100}%`, checked: Math.abs(zoomLevel - z) < 0.005, hint: z === 1 ? "As large as it prints, on a standard 96 dpi screen. Zoom never changes the printed size." : undefined, run: () => setLevel(z) })),
      ]}
    />
  );

  /** A sidebar heading with its small icon buttons at the right. */
  const navHead = (title: string, tools: ReactNode) => (
    <div className="nav-head">
      <h4>{title}</h4>
      {tools}
    </div>
  );
  const addButton = (label: string, run: () => void, disabled = false) => (
    <button className="tool-btn" title={label} aria-label={label} onClick={run} disabled={disabled}>
      <Icon name="plus" />
    </button>
  );
  const navModeMenu = (
    <IconMenu
      label="Group the list"
      className="nav-mode"
      icon={<Icon name={navMode === "family" ? "tree" : "list"} />}
      items={(
        [
          ["family", "By family", "tree", "Each data table with the analyses and graphs made from it"],
          ["type", "By type", "list", "Tables, analyses, graphs and layouts in separate lists, as in Prism"],
        ] as ["family" | "type", string, IconName, string][]
      ).map(([mode, label, icon, hint]) => ({ label, hint, icon: <Icon name={icon} />, checked: navMode === mode, run: () => setNavMode(mode) }))}
    />
  );

  // On a Mac desktop build the menus live in the system menu bar; elsewhere, in the window.
  const nativeMenu = useNativeMenu(menus);

  // The assistant edits imported data: the version shown now, if it came from a file.
  const assistantTarget: AssistantTarget | null = (() => {
    const t = currentTable;
    const src = t?.import && project.sources?.find((x) => x.id === t.import!.sourceId);
    if (!t || !t.import || !src) return null;
    let groups: string[] = [];
    try {
      groups = applyRecipe(src, t.import.recipe, t.id, t.name).groups;
    } catch {
      /* the preview shows the error */
    }
    return { label: `Changes ${t.name}`, source: src, recipe: t.import.recipe, groups, apply: (r) => update((p) => updateVersion(p, t.id, r)) };
  })();

  return (
    <div className="app">
      <header className="toolbar">
        <strong className="brand">{brand.name}</strong>
        {!nativeMenu && (
          <>
            <MenuBar menus={menus} />
            <span className="sep" />
          </>
        )}
        <button className="icon-btn" onClick={undo} disabled={!canUndo} title={`Undo (${keys("Mod+Z")})`} aria-label="Undo"><Icon name="undo" /></button>
        <button className="icon-btn" onClick={redo} disabled={!canRedo} title={`Redo (${keys("Mod+Shift+Z")})`} aria-label="Redo"><Icon name="redo" /></button>
        <span className="sep" />
        <button className="primary-outline" onClick={doCopy} disabled={!currentGraph && !currentLayout} title={`Copy (${keys("Mod+C")}) and paste into Illustrator as editable vectors. Export is in the File menu.`}>{currentLayout ? (layoutSel.length ? "Copy selection" : "Copy layout") : "Copy graph"}</button>
        <span className="spacer" />
        <button className="search" onClick={() => setPalette(true)}>Search actions <kbd>{keys("Mod+K")}</kbd></button>
      </header>

      {!isBlank(doc) && <ProjectTabs docs={docs} activeId={doc.id} onActivate={activate} onClose={close} onNew={() => setStart("project")} />}

      <nav className="tabs" aria-label="Sections">
        {TABS.map(([kind, label]) => (
          <button key={kind} className={sel?.type === kind ? "on" : ""} onClick={() => openTab(kind)}>{label}</button>
        ))}
      </nav>

      <div className="body" key={doc.id}>
        <nav className="navigator">
          <h4>Files</h4>
          <DropBox onFiles={importFiles} />
          <ul>
            {(project.sources ?? []).map((src) => (
              <Fragment key={src.id}>
                {navItem({ type: "source", id: src.id }, src.name, "▤")}
                {project.tables
                  .filter((t) => t.import?.sourceId === src.id)
                  .map((t) => (
                    <li key={`v-${t.id}`} className={`version ${sel?.id === t.id ? "on" : ""}`} onClick={() => setSel({ type: "table", id: t.id })} title="A version: this file read by a saved recipe">
                      <span className="nav-icon">↳</span>
                      <span className="nav-name">{t.name}</span>
                    </li>
                  ))}
              </Fragment>
            ))}
          </ul>
          {navMode === "family" ? (
            <>
              {navHead("Data and its graphs", <>{navModeMenu}{addButton("New data table", () => setStart("table"))}</>)}
              <ul className="families">
                {project.tables.map((t) => (
                  <Fragment key={t.id}>
                    {navItem({ type: "table", id: t.id }, t.name, TABLE_ICON[t.kind])}
                    {project.analyses.filter((a) => a.tableId === t.id).map((a) => navItem({ type: "analysis", id: a.id }, a.name, "Σ", true))}
                    {project.graphs.filter((g) => g.tableId === t.id).map((g) => navItem({ type: "graph", id: g.id }, g.name, "◫", true))}
                  </Fragment>
                ))}
              </ul>
            </>
          ) : (
            <>
              {navHead("Data tables", <>{navModeMenu}{addButton("New data table", () => setStart("table"))}</>)}
              <ul>
                {project.tables.map((t) => navItem({ type: "table", id: t.id }, t.name, TABLE_ICON[t.kind]))}
              </ul>
              {navHead("Analysis", addButton("New analysis", () => currentTable && setAnalyzeFor(currentTable.id), !currentTable))}
              <ul>
                {project.analyses.map((a) => navItem({ type: "analysis", id: a.id }, a.name, "Σ"))}
              </ul>
              {navHead("Graphs", addButton("New graph", () => currentTable && setGallery({ mode: "new", tableId: currentTable.id }), !currentTable))}
              <ul>
                {project.graphs.map((g) => navItem({ type: "graph", id: g.id }, g.name, "◫"))}
              </ul>
            </>
          )}
          {navHead("Layouts", addButton("New layout", newLayoutPage, !project.graphs.length))}
          <ul>
            {(project.layouts ?? []).map((l) => navItem({ type: "layout", id: l.id }, l.name, "▦"))}
          </ul>
        </nav>

        <main className={`main vision-${vision}`}>
          <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
            {VISION_MODES.filter((v) => v.mode !== "normal").map((v) => (
              <filter key={v.mode} id={`vision-${v.mode}`}>
                <feColorMatrix type="matrix" values={feColorMatrix(v.mode as Exclude<VisionMode, "normal">)} />
              </filter>
            ))}
          </svg>
          {vision !== "normal" && (
            <div className="vision-banner">
              Previewing as {VISION_MODES.find((v) => v.mode === vision)?.label.toLowerCase()}. Files and exports are unchanged.{" "}
              <button className="link" onClick={() => setVision("normal")}>Back to normal</button>
            </div>
          )}
          {sel?.type === "table" && currentTable && (
            <>
              <div className="main-head">
                <h2>{currentTable.name}</h2>
                <button className="primary" onClick={() => setAnalyzeFor(currentTable.id)}>Analyze</button>
                <button onClick={() => addGraph(currentTable)}>New graph</button>
              </div>
              {currentTable.derived && (
                <DerivedBanner
                  table={currentTable}
                  original={table(currentTable.derived.fromId)}
                  onOpenOriginal={(id) => setSel({ type: "table", id })}
                  onRebuild={(layout) => {
                    const orig = table(currentTable.derived!.fromId);
                    if (!orig) return;
                    updateTable(currentTable.id)((t) => rebuildConverted(t, orig, layout));
                    setMessage(layout === currentTable.derived!.layout ? "Rebuilt from the original table. Undo brings back the previous values." : "Rearranged. Undo brings back the previous arrangement.");
                  }}
                  onDetach={() => updateTable(currentTable.id)((t) => ({ ...t, derived: undefined }))}
                />
              )}
              {currentTable.import ? (
                <>
                  <div className="import-banner">
                    <span>
                      Built from <button className="link" onClick={() => setSel({ type: "source", id: currentTable.import!.sourceId })}>{project.sources?.find((x) => x.id === currentTable.import!.sourceId)?.name ?? "a file"}</button> by a saved recipe. The original file is unchanged.
                    </span>
                    <button className="primary" onClick={() => editImport(currentTable)}>Edit import…</button>
                    <button onClick={() => updateTable(currentTable.id)((t) => ({ ...t, import: undefined }))} title="Stop rebuilding from the file so the values can be edited by hand">Detach to edit values</button>
                  </div>
                  <fieldset className="readonly-grid" disabled>
                    <TableView table={currentTable} update={updateTable(currentTable.id)} fixed />
                  </fieldset>
                </>
              ) : (
                <TableView table={currentTable} update={updateTable(currentTable.id)} />
              )}
            </>
          )}
          {analysis && outputs.get(analysis.id) && <ResultsView out={outputs.get(analysis.id)!} />}
          {currentGraph && currentTable && (
            <>
              <div className="main-head">
                <h2>{currentGraph.name}</h2>
                {zoomMenu}
              </div>
              <GraphView spec={currentGraph} table={currentTable} brackets={extras.brackets} fits={extras.fits} selected={selectedSeries} setSelected={setSelectedSeries} update={updateGraph(currentGraph.id)} zoom={zoom} />
            </>
          )}
          {sel?.type === "source" && project.sources?.find((x) => x.id === sel.id) && (
            <SourceView
              key={sel.id}
              source={project.sources!.find((x) => x.id === sel.id)!}
              versions={project.tables.filter((t) => t.import?.sourceId === sel.id)}
              onOpen={(id) => setSel({ type: "table", id })}
              onMakeGraph={(pick) => setImporting({ source: project.sources!.find((x) => x.id === sel.id)!, queue: [], pick })}
            />
          )}
          {currentLayout && (
            <>
              <div className="main-head">
                <h2>{currentLayout.name}</h2>
                {zoomMenu}
              </div>
              <LayoutView
                page={currentLayout}
                graphs={project.graphs}
                sources={sources}
                update={updateLayout(currentLayout.id)}
                selected={layoutSel}
                setSelected={setLayoutSel}
                onOpenGraph={(id) => setSel({ type: "graph", id })}
                onResizeGraph={(id, size, key) => resize(id)(size, key)}
                onRestoreText={restoreText}
                onPanelLetters={(letters) => update((p) => ({ ...p, graphs: p.graphs.map((g) => (letters.has(g.id) ? { ...g, panelLabel: letters.get(g.id) } : g)) }))}
                zoom={zoom}
              />
            </>
          )}
          {!sel && !start && !launching && <p className="empty-main">Choose a table, analysis, graph or layout on the left, or press ⌘K to search for an action.</p>}
        </main>

        {currentGraph && currentTable && showFormat && (
          <FormatPanel overall={measureSvg(renderGraph(currentGraph, currentTable, extras).svg)} onResize={resize(currentGraph.id)} onGallery={() => setGallery({ mode: "change" })} onPickKind={(k) => pickKind(k, currentTable, currentGraph.id)} spec={currentGraph} table={currentTable} analyses={project.analyses} selected={selectedSeries} setSelected={setSelectedSeries} update={updateGraph(currentGraph.id)} />
        )}
      </div>

      {start && (
        <StartScreen
          onCreate={create}
          onOpen={open}
          onExamples={() => setExamples(true)}
          onTips={() => setTips(true)}
          onCancel={!isBlank(doc) ? () => setStart(null) : lastSession.docs.length ? continueSession : undefined}
          cancelLabel={!isBlank(doc) ? "Cancel" : lastSession.docs.length > 1 ? `Continue last ${lastSession.docs.length} projects` : "Continue last project"}
        />
      )}
      {closing === doc.id && (
        <div className="modal-backdrop top-layer">
          <div className="modal" role="dialog" aria-label="Unsaved changes" onKeyDown={(e) => e.key === "Escape" && setClosing(null)}>
            <h2>Save changes to “{doc.name}” before closing?</h2>
            <div className="modal-actions">
              <button onClick={() => setClosing(null)}>Cancel</button>
              <button onClick={() => closeNow(doc.id)}>Don’t save</button>
              <button className="primary" autoFocus onClick={async () => (await save()) && closeNow(doc.id)}>Save…</button>
            </div>
          </div>
        </div>
      )}
      {analyzeFor && table(analyzeFor) && (
        <AnalyzeDialog table={table(analyzeFor)!} onClose={() => setAnalyzeFor(null)} onRun={(type, name, opts) => runNew(analyzeFor, type, name, opts)} />
      )}
      {examples && <ExamplesDialog onOpen={openExample} onClose={() => setExamples(false)} />}
      {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
      {importing && (
        <ImportDialog
          key={importing.source.id + (importing.tableId ?? "")}
          source={importing.source}
          initial={importing.tableId ? project.tables.find((t) => t.id === importing.tableId)?.import?.recipe : undefined}
          pick={importing.pick}
          ai={ai}
          onAiSettings={() => setAiSettings(true)}
          assistantOpen={assistantOpen}
          setAssistantOpen={setAssistantOpen}
          onApply={applyImport}
          onCancel={() => setImporting(importing.queue.length ? { source: importing.queue[0], queue: importing.queue.slice(1) } : null)}
        />
      )}
      {gallery && (
        <GraphGallery
          current={gallery.mode === "change" ? currentGraph?.kind : undefined}
          table={gallery.mode === "change" ? currentTable : table(gallery.tableId)}
          onPick={(k) => {
            setGallery(null);
            if (gallery.mode === "change" && currentGraph && currentTable) pickKind(k, currentTable, currentGraph.id);
            else if (gallery.mode === "new" && table(gallery.tableId)) pickKind(k, table(gallery.tableId)!);
          }}
          onClose={() => setGallery(null)}
        />
      )}
      {converting && table(converting.tableId) && (
        <ConvertDialog table={table(converting.tableId)!} kind={converting.kind} onConvert={(layout) => convertAndGraph(converting, layout)} onCancel={() => setConverting(null)} />
      )}
      {tips && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setTips(false)}>
          <div className="modal tips" role="dialog" aria-label="Mouse and keyboard tips">
            <h2>Mouse and keyboard tips</h2>
            <ul>
              <li><b>Click</b> a group to select it; <b>Shift-click</b> adds more; <b>{keys("Mod+A")}</b> selects all groups.</li>
              <li><b>Double-click</b> an axis, a group, the title, a text box, a bar edge or the control line for its options.</li>
              <li><b>Drag</b> a bar's edge to resize every bar, an axis to rescale it, a reference line to move it, or the bottom-right corner to resize the graph.</li>
              <li><b>{keys("Mod+C")}</b> copies the graph as vectors for Illustrator, PowerPoint or Keynote.</li>
              <li><b>{keys("Mod+Z")}</b> undoes and <b>{keys("Mod+Shift+Z")}</b> redoes.</li>
              <li><b>{keys("Mod+K")}</b> searches every action by name.</li>
              <li>On a <b>layout page</b>: drag on empty space to draw a selection rectangle, then {keys("Mod+C")} copies just the selection. Drag items to move them, the blue corner to resize a graph, and the grey corner to resize the page. Double-click a graph to edit it.</li>
              <li>Drop CSV files anywhere in the window to import them.</li>
            </ul>
            <div className="modal-actions"><button className="primary" onClick={() => setTips(false)}>Close</button></div>
          </div>
        </div>
      )}
      {!importing && !start && <AssistantDock ai={ai} onSettings={() => setAiSettings(true)} open={assistantOpen} setOpen={setAssistantOpen} target={assistantTarget} />}
      {aiSettings && <AiSettingsDialog settings={ai} onClose={(s) => (setAi(s), setAiSettings(false))} />}
      {dragging && !importing && <div className="drop-overlay"><div>Drop CSV files to import, or a project to open</div></div>}
      {message && <div className="toast">{message}</div>}
    </div>
  );
}
