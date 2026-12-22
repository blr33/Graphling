// On a Mac desktop build, the menus go in the system menu bar at the top of the screen, as in
// every Mac app. Elsewhere (Windows, Linux, the web version) they stay in the window.
import { useEffect, useRef, useState } from "react";
import type { Menu, MenuItem } from "./components/MenuBar";
import brand from "../../../brand.json";

type Item = { close?: () => Promise<void> };
interface TauriMenuApi {
  Menu: { new: (o: { items: Item[] }) => Promise<Item & { setAsAppMenu: () => Promise<unknown> }> };
  Submenu: { new: (o: { text: string; items: Item[] }) => Promise<Item> };
  MenuItem: { new: (o: { id?: string; text: string; enabled?: boolean; accelerator?: string; action?: () => void }) => Promise<Item> };
  CheckMenuItem: { new: (o: { id?: string; text: string; enabled?: boolean; checked?: boolean; action?: () => void }) => Promise<Item> };
  PredefinedMenuItem: { new: (o: { item: string | Record<string, unknown>; text?: string }) => Promise<Item> };
}

function menuApi(): TauriMenuApi | null {
  const t = (window as unknown as { __TAURI__?: { menu?: TauriMenuApi } }).__TAURI__;
  const mac = /Mac/i.test(navigator.platform || navigator.userAgent);
  return mac && t?.menu ? t.menu : null;
}

/**
 * Keyboard shortcuts that also work in text fields (copy, undo, select all) are left to the
 * page, so typing in a cell behaves normally; only the app's own shortcuts are given to the menu.
 */
const MENU_SHORTCUTS = new Set(["Mod+K", "Mod+O", "Mod+S", "Mod+W"]);
const accel = (s?: string) => (s && MENU_SHORTCUTS.has(s) ? s.replace("Mod+", "CmdOrCtrl+") : undefined);

/** Builds the native menu from the same list the in-window menu bar uses. Returns true when it is in use. */
export function useNativeMenu(menus: Menu[]): boolean {
  const api = useRef(menuApi());
  const actions = useRef(new Map<string, () => void>());
  const [active, setActive] = useState(false);

  // Actions change every render; the menu calls them by id so it never runs a stale one.
  actions.current.clear();
  menus.forEach((m, i) => m.items.forEach((it, k) => typeof it === "object" && "run" in it && actions.current.set(`m${i}-${k}`, it.run)));

  // Rebuild only when what the menu shows changes (labels, enabled, ticks).
  const signature = JSON.stringify(menus.map((m) => [m.label, m.items.map((it) => (typeof it === "object" && "run" in it ? [it.label, !!it.disabled, !!it.checked] : it))]));

  useEffect(() => {
    const t = api.current;
    if (!t) return;
    let cancelled = false;
    (async () => {
      const run = (id: string) => () => actions.current.get(id)?.();
      const app = await t.Submenu.new({
        text: brand.name,
        items: await Promise.all([
          t.PredefinedMenuItem.new({ item: { About: { name: brand.name } } }),
          t.PredefinedMenuItem.new({ item: "Separator" }),
          t.PredefinedMenuItem.new({ item: "Services" }),
          t.PredefinedMenuItem.new({ item: "Separator" }),
          t.PredefinedMenuItem.new({ item: "Hide" }),
          t.PredefinedMenuItem.new({ item: "HideOthers" }),
          t.PredefinedMenuItem.new({ item: "ShowAll" }),
          t.PredefinedMenuItem.new({ item: "Separator" }),
          t.PredefinedMenuItem.new({ item: "Quit" }),
        ]),
      });
      const subs = await Promise.all(
        menus.map(async (m, i) => {
          const items: Item[] = [];
          for (const [k, it] of m.items.entries()) {
            if (it === "sep") items.push(await t.PredefinedMenuItem.new({ item: "Separator" }));
            else if ("heading" in it) items.push(await t.MenuItem.new({ text: it.heading, enabled: false }));
            else {
              const mi = it as MenuItem;
              const id = `m${i}-${k}`;
              items.push(
                mi.checked !== undefined
                  ? await t.CheckMenuItem.new({ id, text: mi.label, enabled: !mi.disabled, checked: mi.checked, action: run(id) })
                  : await t.MenuItem.new({ id, text: mi.label, enabled: !mi.disabled, accelerator: accel(mi.shortcut), action: run(id) }),
              );
            }
          }
          // Text fields need the standard editing commands in the Edit menu to cut, copy and paste.
          if (m.label === "Edit")
            items.push(
              await t.PredefinedMenuItem.new({ item: "Separator" }),
              await t.PredefinedMenuItem.new({ item: "Cut", text: "Cut text" }),
              await t.PredefinedMenuItem.new({ item: "Copy", text: "Copy text" }),
              await t.PredefinedMenuItem.new({ item: "Paste", text: "Paste text" }),
              await t.PredefinedMenuItem.new({ item: "SelectAll", text: "Select all text" }),
            );
          if (m.label === "Window") items.push(await t.PredefinedMenuItem.new({ item: "Separator" }), await t.PredefinedMenuItem.new({ item: "Minimize" }), await t.PredefinedMenuItem.new({ item: "Fullscreen" }));
          return t.Submenu.new({ text: m.label, items });
        }),
      );
      if (cancelled) return;
      const menu = await t.Menu.new({ items: [app, ...subs] });
      await menu.setAsAppMenu();
      if (!cancelled) setActive(true);
    })().catch((e) => {
      console.warn("Native menu unavailable; using the in-window menu.", e);
      setActive(false);
    });
    return () => {
      cancelled = true;
    };
  }, [signature]); // eslint-disable-line react-hooks/exhaustive-deps

  return active;
}
