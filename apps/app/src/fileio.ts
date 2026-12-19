// Saving and opening files. In the desktop app this uses native dialogs through
// Tauri; in a browser it falls back to downloads and a file picker.

interface TauriGlobal {
  core: { invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T> };
  dialog: {
    save: (o: { defaultPath?: string; filters?: { name: string; extensions: string[] }[] }) => Promise<string | null>;
    open: (o: { multiple?: boolean; filters?: { name: string; extensions: string[] }[] }) => Promise<string | string[] | null>;
  };
}

function tauri(): TauriGlobal | null {
  return (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__ ?? null;
}

export const isDesktop = () => tauri() !== null;

export async function saveFile(name: string, data: Uint8Array | string, ext: string, kind: string): Promise<boolean> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const t = tauri();
  if (t) {
    const path = await t.dialog.save({ defaultPath: name, filters: [{ name: kind, extensions: [ext] }] });
    if (!path) return false;
    await t.core.invoke("write_file", { path, data: Array.from(bytes) });
    return true;
  }
  const blob = new Blob([bytes as BlobPart]);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export async function openTextFile(exts: string[], kind: string): Promise<{ name: string; text: string } | null> {
  const t = tauri();
  if (t) {
    const path = await t.dialog.open({ multiple: false, filters: [{ name: kind, extensions: exts }] });
    if (!path || Array.isArray(path)) return null;
    const text = await t.core.invoke<string>("read_text_file", { path });
    return { name: path.split(/[\\/]/).pop() ?? path, text };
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
