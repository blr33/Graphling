import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export interface ToolItem {
  label: string;
  icon?: ReactNode;
  run?: () => void;
  checked?: boolean;
  disabled?: boolean;
  /** Extra words shown when the pointer rests on the item. */
  hint?: string;
  /** Small grey words at the right of the item. */
  note?: string;
  /** Keeps the menu open after a click, for lists where several items can be ticked. */
  stay?: boolean;
  /** A submenu. */
  items?: ToolEntry[];
}
export type ToolEntry = "sep" | { heading: string } | { grid: { label: string; show: string; run: () => void }[] } | { custom: ReactNode } | ToolItem;

interface Props {
  /** Names the button for the tooltip and screen readers. */
  label: string;
  icon?: ReactNode;
  /** Visible text beside the icon, only where the current value matters (zoom, palette). */
  text?: ReactNode;
  items: ToolEntry[];
  className?: string;
  /** Hides the small down arrow. */
  plain?: boolean;
}

/**
 * A small icon button that opens a menu. The menu is drawn at the end of the page, so scrolling
 * panels do not cut it off. Arrow keys move, Enter chooses, Escape closes.
 */
export function IconMenu({ label, icon, text, items, className = "", plain }: Props) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState({ left: 0, top: 0 });
  const button = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !button.current || !popup.current) return;
    const b = button.current.getBoundingClientRect();
    const m = popup.current.getBoundingClientRect();
    const below = b.bottom + 4;
    setAt({
      left: Math.max(8, Math.min(b.left, window.innerWidth - m.width - 8)),
      top: below + m.height > window.innerHeight - 8 ? Math.max(8, Math.min(b.top - m.height - 4, window.innerHeight - m.height - 8)) : below,
    });
    popup.current.querySelector<HTMLElement>("button:not(:disabled), input")?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const inside = (e: Event) => popup.current?.contains(e.target as Node) || button.current?.contains(e.target as Node);
    const outside = (e: Event) => !inside(e) && setOpen(false);
    const close = () => setOpen(false);
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("scroll", outside, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("scroll", outside, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    } else if (e.key === "Tab") setOpen(false);
  };

  return (
    // React events from the menu would otherwise reach whatever the button sits in, such as a sidebar row.
    <span className={`tool-menu ${className}`} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button
        ref={button}
        type="button"
        className={`tool-btn ${open ? "open" : ""}`}
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => e.key === "ArrowDown" && !open && (e.preventDefault(), e.stopPropagation(), setOpen(true))}
      >
        {icon}
        {text !== undefined && <span className="tool-text">{text}</span>}
        {!plain && <span className="tool-caret" aria-hidden="true" />}
      </button>
      {open &&
        createPortal(
          <div ref={popup} className="tool-popup" style={at} onKeyDown={onKey}>
            <ToolList label={label} items={items} close={() => setOpen(false)} />
          </div>,
          document.body,
        )}
    </span>
  );
}

function ToolList({ label, items, close, back }: { label: string; items: ToolEntry[]; close: () => void; back?: () => void }) {
  const [sub, setSub] = useState<number | null>(null);
  const [flip, setFlip] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const focusSub = useRef(false);
  const nested = items.some((i) => typeof i === "object" && "items" in i && i.items);

  // A submenu that would leave the window opens to the left instead.
  useLayoutEffect(() => {
    if (back && list.current) setFlip(list.current.getBoundingClientRect().right > window.innerWidth - 8);
  }, [back !== undefined]);

  /** The buttons of this list only, not those of an open submenu. */
  const own = () => [...(list.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])].filter((b) => b.closest(".tool-list") === list.current);

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    const all = own();
    const i = all.indexOf(document.activeElement as HTMLElement);
    const inGrid = !!document.activeElement?.closest(".tool-grid");
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : inGrid && e.key === "ArrowRight" ? 1 : inGrid && e.key === "ArrowLeft" ? -1 : 0;
    if (step && all.length) all[(i + step + all.length) % all.length].focus();
    else if (e.key === "ArrowRight" && all[i]?.dataset.sub) {
      focusSub.current = true;
      setSub(Number(all[i].dataset.sub));
    } else if (e.key === "ArrowLeft" && back) back();
    else if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div ref={list} className={`tool-list ${back ? "sub" : ""} ${flip ? "flip" : ""} ${nested ? "" : "scrolls"}`} role="menu" aria-label={label} onKeyDown={onKey}>
      {items.map((it, k) => {
        if (it === "sep") return <div key={k} className="menu-sep" role="separator" />;
        if ("heading" in it) return <div key={k} className="tool-heading">{it.heading}</div>;
        if ("custom" in it) return <div key={k} className="tool-custom">{it.custom}</div>;
        if ("grid" in it)
          return (
            <div key={k} className="tool-grid">
              {it.grid.map((g) => (
                <button key={g.label} type="button" role="menuitem" title={g.label} aria-label={g.label} onClick={() => (close(), g.run())}>{g.show}</button>
              ))}
            </div>
          );
        const checkable = it.checked !== undefined;
        return (
          <div key={k} className="tool-row" onMouseEnter={() => setSub(it.items ? k : null)}>
            <button
              type="button"
              role={checkable ? "menuitemcheckbox" : "menuitem"}
              aria-checked={checkable ? it.checked : undefined}
              aria-haspopup={it.items ? "menu" : undefined}
              aria-expanded={it.items ? sub === k : undefined}
              data-sub={it.items ? k : undefined}
              disabled={it.disabled}
              title={it.hint}
              onClick={(e) => {
                if (it.items) {
                  // Enter or Space on the keyboard reports no click count; then move into the submenu.
                  focusSub.current = e.detail === 0;
                  setSub(k);
                  return;
                }
                if (!it.stay) close();
                it.run?.();
              }}
            >
              {it.icon && <span className="tool-icon">{it.icon}</span>}
              <span className="menu-label">{it.label}</span>
              {it.note && <span className="tool-note">{it.note}</span>}
              {it.checked && <span className="tool-tick" aria-hidden="true">✓</span>}
              {it.items && <span className="tool-more" aria-hidden="true" />}
            </button>
            {it.items && sub === k && (
              <SubFocus on={focusSub.current}>
                <ToolList
                  label={it.label}
                  items={it.items}
                  close={close}
                  back={() => {
                    setSub(null);
                    own().find((b) => b.dataset.sub === String(k))?.focus();
                  }}
                />
              </SubFocus>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Moves the keyboard focus to the first item of a submenu opened from the keyboard. */
function SubFocus({ on, children }: { on: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (on) ref.current?.querySelector<HTMLElement>("button")?.focus();
  }, [on]);
  return <div ref={ref}>{children}</div>;
}
