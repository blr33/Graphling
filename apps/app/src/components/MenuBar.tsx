import { useEffect, useRef, useState } from "react";

export interface MenuItem {
  label: string;
  run: () => void;
  shortcut?: string;
  disabled?: boolean;
  checked?: boolean;
}
export type MenuEntry = MenuItem | "sep" | { heading: string };
export interface Menu {
  label: string;
  items: MenuEntry[];
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
/** Shows "Mod+S" as ⌘S on a Mac and Ctrl+S elsewhere. */
export const keys = (s: string) => (isMac ? s.replace(/Mod\+/g, "⌘").replace(/Shift\+/g, "⇧").replace(/Alt\+/g, "⌥") : s.replace(/Mod\+/g, "Ctrl+"));

/**
 * A desktop-style menu bar (File, Edit, View…). Click a title to open it; while one is open,
 * moving over another title opens that one, as in Adobe and Office apps. Escape or a click outside closes it.
 */
export function MenuBar({ menus }: { menus: Menu[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open === null) return;
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(null);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div className="menubar" ref={root} role="menubar">
      {menus.map((m, i) => (
        <div key={m.label} className={`menu ${open === i ? "open" : ""}`}>
          <button role="menuitem" aria-haspopup="true" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)} onMouseEnter={() => open !== null && setOpen(i)}>
            {m.label}
          </button>
          {open === i && (
            <div className="menu-list" role="menu" aria-label={m.label}>
              {m.items.map((it, k) =>
                it === "sep" ? (
                  <div key={k} className="menu-sep" role="separator" />
                ) : "heading" in it ? (
                  <div key={k} className="menu-heading">{it.heading}</div>
                ) : (
                  <button
                    key={k}
                    role="menuitem"
                    disabled={it.disabled}
                    onClick={() => {
                      setOpen(null);
                      it.run();
                    }}
                  >
                    <span className="menu-check">{it.checked ? "✓" : ""}</span>
                    <span className="menu-label">{it.label}</span>
                    {it.shortcut && <kbd>{keys(it.shortcut)}</kbd>}
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
