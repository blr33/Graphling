import { useEffect, useRef } from "react";
import type { InsertKind } from "./AnnotationHandles";
import { Icon, type IconName } from "./Icons";
import { IconMenu, type ToolEntry } from "./IconMenu";

const INSERT_EVENT = "graphling:insert";
/** Lets the menu bar add an item to whichever graph or layout page is open. */
export const insertOnCanvas = (kind: InsertKind) => window.dispatchEvent(new CustomEvent(INSERT_EVENT, { detail: kind }));

const SYMBOLS: [string, string][] = [
  ["α", "alpha"], ["β", "beta"], ["γ", "gamma"], ["δ", "delta"], ["ε", "epsilon"], ["κ", "kappa"], ["λ", "lambda"], ["µ", "micro"],
  ["π", "pi"], ["σ", "sigma"], ["τ", "tau"], ["φ", "phi"], ["ω", "omega"], ["Δ", "capital delta"], ["Σ", "sum"], ["Ω", "ohm"],
  ["±", "plus or minus"], ["×", "times"], ["÷", "divided by"], ["·", "middle dot"], ["≤", "at most"], ["≥", "at least"], ["≈", "about equal"], ["≠", "not equal"],
  ["°", "degree"], ["√", "square root"], ["∞", "infinity"], ["→", "right arrow"], ["↑", "up arrow"], ["↓", "down arrow"], ["†", "dagger"], ["‡", "double dagger"],
];

interface Props {
  onInsert: (kind: InsertKind) => void;
  /** Adds a character to the selected text box, or as a new text box. */
  onSymbol: (symbol: string) => void;
  /** Adds the graph title. Leave out where there is none; null when the title is already there. */
  onTitle?: (() => void) | null;
}

/** The Text, Shapes, Lines and Symbols menus shared by graphs and layout pages. */
export function InsertTools(p: Props) {
  const insert = useRef(p.onInsert);
  insert.current = p.onInsert;
  useEffect(() => {
    const on = (e: Event) => insert.current((e as CustomEvent<InsertKind>).detail);
    window.addEventListener(INSERT_EVENT, on);
    return () => window.removeEventListener(INSERT_EVENT, on);
  }, []);
  const item = (kind: InsertKind, label: string, icon: IconName): ToolEntry => ({ label, icon: <Icon name={icon} />, run: () => p.onInsert(kind) });
  return (
    <>
      <IconMenu
        label="Text"
        icon={<Icon name="text" />}
        items={[item("text", "Text box", "text"), ...(p.onTitle !== undefined ? [{ label: "Graph title", icon: <Icon name="title" />, run: p.onTitle ?? undefined, disabled: !p.onTitle }] : [])]}
      />
      <IconMenu
        label="Shapes"
        icon={<Icon name="shapes" />}
        items={[
          { label: "Shapes", icon: <Icon name="diamond" />, items: [item("rect", "Rectangle", "rect"), item("round", "Rounded rectangle", "round"), item("ellipse", "Ellipse", "ellipse"), item("triangle", "Triangle", "triangle"), item("diamond", "Diamond", "diamond")] },
          { label: "Block arrows", icon: <Icon name="blockRight" />, items: [item("blockRight", "Right", "blockRight"), item("blockLeft", "Left", "blockLeft"), item("blockUp", "Up", "blockUp"), item("blockDown", "Down", "blockDown"), item("blockBoth", "Left and right", "blockBoth")] },
          { label: "Callouts", icon: <Icon name="calloutRound" />, items: [item("callout", "Rectangle", "callout"), item("calloutRound", "Rounded", "calloutRound"), item("calloutOval", "Oval", "calloutOval")] },
        ]}
      />
      <IconMenu
        label="Lines"
        icon={<Icon name="lines" />}
        items={[item("line", "Line", "line"), item("dashed", "Dashed line", "dashed"), item("arrow", "Arrow", "arrow"), item("arrow2", "Double-headed arrow", "arrow2"), item("bracket", "Bracket", "bracket")]}
      />
      <IconMenu label="Symbols" icon={<Icon name="symbols" />} items={[{ heading: "Greek and maths" }, { grid: SYMBOLS.map(([show, label]) => ({ show, label, run: () => p.onSymbol(show) })) }]} />
    </>
  );
}
