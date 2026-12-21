// Graphling's own small line icons, drawn on an 18 × 18 grid in the current text colour.
const PATHS = {
  text: "M4 13 8 4l4 9M5.4 10h5.2M14.5 4v10M13.3 4h2.4M13.3 14h2.4",
  title: "M3 4.5h12M5.5 4.5V3M12.5 4.5V3M3 8h12v7H3z",
  shapes: "M6.5 2.8 11 10H2zM11.8 7.6a3.9 3.9 0 1 1-2.6 6.9",
  lines: "M4.6 13.4 7.6 8l3.4 2.6 2.6-5.2M5.2 14.6a1.3 1.3 0 1 1-2.6 0 1.3 1.3 0 0 1 2.6 0M15.6 4a1.3 1.3 0 1 1-2.6 0 1.3 1.3 0 0 1 2.6 0",
  symbols: "M3 14.5h3.7v-1.6A5 5 0 0 1 4 8.5a5 5 0 0 1 10 0 5 5 0 0 1-2.7 4.4v1.6H15",
  line: "M3 14 15 4",
  dashed: "M3 14l2.6-2.2M7.7 10.1l2.6-2.2M12.4 6.2 15 4",
  arrow: "M3 14 14.6 4.4M9.8 4h5.2v5.2",
  arrow2: "M4 13.5 14 4.5M10 4h4.6v4.6M8 14H3.4V9.4",
  bracket: "M3 12V6h12v6",
  rect: "M3 5h12v8H3z",
  round: "M6 5h6a3 3 0 0 1 3 3v2a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z",
  ellipse: "M15.5 9c0 2.5-2.9 4.5-6.5 4.5S2.5 11.5 2.5 9 5.4 4.5 9 4.5 15.5 6.5 15.5 9z",
  triangle: "M9 3.5 15.5 14h-13z",
  diamond: "M9 2.5 15.5 9 9 15.5 2.5 9z",
  blockRight: "M2.5 7H9V4l6.5 5L9 14v-3H2.5z",
  blockLeft: "M15.5 7H9V4L2.5 9 9 14v-3h6.5z",
  blockUp: "M7 15.5V9H4l5-6.5L14 9h-3v6.5z",
  blockDown: "M7 2.5V9H4l5 6.5L14 9h-3V2.5z",
  blockBoth: "M2 9l4-4v2.5h6V5l4 4-4 4v-2.5H6V13z",
  callout: "M3 3.5h12v8H9.5L5.5 15v-3.5H3z",
  calloutRound: "M5.5 3.5h7a2.5 2.5 0 0 1 2.5 2.5v3a2.5 2.5 0 0 1-2.5 2.5h-3L5.8 15v-3.5h-.3A2.5 2.5 0 0 1 3 9V6a2.5 2.5 0 0 1 2.5-2.5z",
  calloutOval: "M6.2 11.2 4.5 15l4.8-3.2c3.4 0 6.2-1.8 6.2-4.3S12.7 3 9 3 2.5 5 2.5 7.5c0 1.6 1.5 3 3.7 3.7z",
  addGraph: "M3 3v12h7M6 12V9M9 12V6M12 9V7.5M13.5 11.5v5M11 14h5",
  arrange: "M3 3.5h5v4.5H3zM10 3.5h5v4.5h-5zM3 10.5h5V15H3zM10 10.5h5V15h-5z",
  letters: "M2.5 11 5 4.5 7.5 11M3.4 8.8h3.2M10.5 4.5V11M10.5 7.5h2a1.7 1.7 0 0 1 0 3.5h-2M3 14.5h12",
  page: "M5 2.5h8v13H5zM2.5 2.5v13M1.5 2.5h2M1.5 15.5h2",
  zoom: "M11.5 7.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0M10.5 10.5 15 15",
  plus: "M9 4v10M4 9h10",
  minus: "M4 9h10",
  tree: "M3 3.5h5M5 3.5v10h3M5 8.5h3M10 8.5h5M10 13.5h5",
  list: "M3 4.5h1M3 9h1M3 13.5h1M7 4.5h8M7 9h8M7 13.5h8",
  table: "M3 4h12v10H3zM3 7.5h12M8 4v10",
  graph: "M3 3v12h12M6.5 12V9M9.5 12V5.5M12.5 12V7.5",
  analysis: "M13.5 4H5l4.5 5L5 14h8.5",
  undo: "M6.5 4 3 7.5 6.5 11M3.5 7.5H11a3.5 3.5 0 0 1 0 7H8",
  redo: "M11.5 4 15 7.5 11.5 11M14.5 7.5H7a3.5 3.5 0 0 0 0 7h3",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="line-icon" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
