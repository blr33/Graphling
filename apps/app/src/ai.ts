// Optional AI assistant for imports. Off by default. When the user turns it on with
// their own Anthropic API key, it sends a description of the file (column names and
// sample names, plus data values only if the user allows it) and the current recipe,
// and gets back an edited recipe. The reply is data in a fixed shape, never code, and
// it is checked before use. Nothing is sent until the user presses Send.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { recipeText, summarize, type ImportRecipe, type SourceFile } from "@graphling/plot";

const KEY = "graphling-ai";
export const AI_MODEL = "claude-opus-5-5";

export interface AiSettings {
  enabled: boolean;
  apiKey: string;
  /** Also send up to 20 rows of numbers. Off by default: only names are sent. */
  sendValues: boolean;
}

export function loadAi(): AiSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<AiSettings>;
    return { enabled: !!s.enabled && !!s.apiKey, apiKey: s.apiKey ?? "", sendValues: !!s.sendValues };
  } catch {
    return { enabled: false, apiKey: "", sendValues: false };
  }
}

export function saveAi(s: AiSettings) {
  if (!s.apiKey) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, JSON.stringify(s));
}

/** Exactly what will be sent, so it can be shown to the user before sending. */
export function buildPayload(src: SourceFile, recipe: ImportRecipe, groups: string[], request: string, sendValues: boolean) {
  const sum = summarize(recipeText(src, recipe), !!recipe.transpose);
  const labels = sum.labelColumn === undefined ? [] : [...new Set(sum.rows.map((r) => r[sum.labelColumn!] ?? ""))].slice(0, 200);
  return {
    file: src.name,
    columns: sum.columns.map((c) => ({ index: c.index, header: c.header, numeric: c.numeric })),
    sampleNames: labels,
    ...(sendValues ? { firstRows: sum.rows.slice(0, 20) } : {}),
    currentRecipe: recipe,
    currentGroups: groups,
    request,
  };
}

const Recipe = z.object({
  explanation: z.string().describe("One or two plain sentences telling the user what you changed."),
  shape: z.enum(["columns", "rows", "xy"]),
  valueColumns: z.array(z.number().int()),
  labelColumn: z.number().int().nullable(),
  xColumn: z.number().int().nullable(),
  mergeReplicates: z.boolean(),
  cleanLabels: z.boolean(),
  renames: z.array(z.object({ find: z.string(), replace: z.string() })),
  exclude: z.array(z.string()),
  order: z.array(z.string()),
  control: z.string().nullable(),
  controlColor: z.string().nullable().describe("Hex colour such as #888888, or null."),
  graphKind: z.enum(["scatter", "bar", "box", "violin", "heatmap", "xy"]),
  yTitle: z.string().nullable(),
  xTitle: z.string().nullable(),
  stats: z.enum(["auto", "none"]),
});

const SYSTEM = `You edit an import recipe for Graphling, a graphing app for lab scientists. The recipe turns an untouched CSV file into a data table and graph. Return the complete edited recipe.

Recipe fields:
- shape: "columns" (each numeric column is a group), "rows" (each row is a sample; labelColumn names it; valueColumns[0] is the measurement), or "xy" (xColumn is X; valueColumns are Y data sets).
- valueColumns, labelColumn, xColumn: column indexes from the column list.
- mergeReplicates: pool samples whose names differ only by a trailing replicate number.
- cleanLabels: automatic tidying (drops .fcs and similar extensions, "Specimen_001_" prefixes, underscores, words shared by every name).
- renames: find/replace steps applied in order to group names after cleaning. Wrap find in slashes for a regular expression, for example "/_\\d+$/".
- exclude: group names (as shown in currentGroups after renames) to leave out.
- order: group names in the order to draw them. The control is always drawn first.
- control: the group used as the control: drawn first, separated by a dashed line, and used as the reference for statistics. Use a name exactly as it will appear after renames.
- controlColor: a hex colour for the control, or null to use the palette.
- graphKind: "scatter" (dot plot with mean and error bars), "bar", "box", "violin", "heatmap" (columns shape with labelColumn as row titles), or "xy".
- yTitle, xTitle: axis titles, or null.
- stats: "auto" runs a test against the control (or between two groups); "none" runs none.

Change only what the request asks for and keep everything else as it is. If the request cannot be done with these fields, leave the recipe unchanged and say so in explanation.`;

export type AiResult = { recipe: ImportRecipe; explanation: string };

/** Sends the request and returns the edited recipe, checked against the file's columns. */
export async function askAssistant(settings: AiSettings, src: SourceFile, recipe: ImportRecipe, groups: string[], request: string): Promise<AiResult> {
  const client = new Anthropic({
    apiKey: settings.apiKey,
    // The key belongs to the user and stays on their computer; requests go straight to Anthropic.
    dangerouslyAllowBrowser: true,
  });
  const payload = buildPayload(src, recipe, groups, request, settings.sendValues);
  const response = await client.beta.messages.parse({
    model: AI_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: betaZodOutputFormat(Recipe) },
    system: SYSTEM,
    messages: [{ role: "user", content: JSON.stringify(payload, null, 1) }],
  });
  if (response.stop_reason === "refusal") throw new Error("The assistant declined this request.");
  if (response.stop_reason === "max_tokens") throw new Error("The assistant's reply was cut off. Try a shorter request.");
  const out = response.parsed_output;
  if (!out) throw new Error("The assistant's reply could not be read.");
  return { recipe: checkRecipe(out, src, recipe, request), explanation: out.explanation };
}

/** Keeps only column indexes that exist and colours that are hex codes; records the request. */
function checkRecipe(o: z.infer<typeof Recipe>, src: SourceFile, prev: ImportRecipe, request: string): ImportRecipe {
  const n = summarize(recipeText(src, prev), !!prev.transpose).columns.length;
  const ok = (i: number | null | undefined) => (typeof i === "number" && i >= 0 && i < n ? i : undefined);
  const cols = o.valueColumns.filter((i) => ok(i) !== undefined);
  return {
    shape: o.shape,
    transpose: prev.transpose,
    valueColumns: cols.length ? cols : prev.valueColumns,
    labelColumn: ok(o.labelColumn) ?? prev.labelColumn,
    xColumn: ok(o.xColumn) ?? prev.xColumn,
    mergeReplicates: o.mergeReplicates,
    cleanLabels: o.cleanLabels,
    renames: o.renames.slice(0, 50),
    exclude: o.exclude.slice(0, 500),
    order: o.order.slice(0, 500),
    control: o.control ?? undefined,
    controlColor: o.controlColor && /^#[0-9a-fA-F]{3,8}$/.test(o.controlColor) ? o.controlColor : undefined,
    graphKind: o.graphKind,
    yTitle: o.yTitle ?? undefined,
    xTitle: o.xTitle ?? undefined,
    stats: o.stats,
    notes: [...(prev.notes ?? []), request].slice(-20),
  };
}
