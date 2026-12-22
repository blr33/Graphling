// Saving and opening files. In the desktop app this uses native dialogs through
// Tauri; in a browser it falls back to downloads and a file picker.

// The desktop app shows the native dialog itself and only touches the file the user
// picked: the page never passes a path to the native side.
interface TauriGlobal {
  core: { invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T> };
  event: { listen: (event: string, handler: () => void) => Promise<() => void> };
}

function tauri(): TauriGlobal | null {
  return (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__ ?? null;
}

export const isDesktop = () => tauri() !== null;

/** Saves a file and returns the name it was given, or null if the user cancelled. */
export async function saveFile(name: string, data: Uint8Array | string, ext: string, kind: string): Promise<string | null> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const t = tauri();
  if (t) {
    return t.core.invoke<string | null>("save_file", { name, ext, kind, data: Array.from(bytes) });
  }
  const blob = new Blob([bytes as BlobPart]);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

export async function openTextFile(exts: string[], kind: string): Promise<{ name: string; text: string } | null> {
  const t = tauri();
  if (t) {
    const r = await t.core.invoke<[string, string] | null>("open_text_file", { exts, kind });
    return r ? { name: r[0], text: r[1] } : null;
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = exts.map((e) => "." + e).join(",");
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? { name: f.name, text: await f.text() } : null);
    };
    input.click();
  });
}

export interface OpenedFile {
  name: string;
  text: string | null;
  error: string | null;
}

/** Project files opened from Finder or Explorer that the page has not collected yet. Always empty in a browser. */
export async function takeOpenedFiles(): Promise<OpenedFile[]> {
  return (await tauri()?.core.invoke<OpenedFile[]>("take_opened_files")) ?? [];
}

/** Calls back when a project file is opened from Finder while the app is already running. Returns a function that stops listening. */
export function onFilesOpened(callback: () => void): () => void {
  const stop = tauri()?.event.listen("files-opened", callback);
  return () => void stop?.then((f) => f());
}
