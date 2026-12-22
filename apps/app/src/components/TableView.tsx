import { useEffect, useRef, useState } from "react";
import { columnKey, describeExclusion, groupedRows, isExcluded, parseGroupedBlock, setExclusionReason, toggleExclusion, uid, xyKey, type Cell, type ColumnTable, type DataTable, type Exclusion, type GroupedTable, type XYTable } from "@graphling/plot";

type Update = (fn: (t: DataTable) => DataTable, coalesce?: string) => void;

function parseCell(s: string): Cell {
  const t = s.trim().replace(/,/g, "");
  if (t === "") return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

function show(v: Cell | undefined): string {
  return v === null || v === undefined ? "" : String(v);
}

/** One editable number cell. Commits on blur or Enter; pasting a block of cells fills the grid. */
function NumCell(props: { value: Cell | undefined; onCommit: (v: Cell) => void; onPaste: (rows: string[][]) => void; col: number; row: number; excluded?: Exclusion; onToggleExclude?: () => void }) {
  const [draft, setDraft] = useState(show(props.value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(show(props.value));
  }, [props.value]);
  const move = (dr: number, dc: number, el: HTMLInputElement) => {
    const next = el.closest("table")?.querySelector<HTMLInputElement>(`input[data-cell="${props.col + dc}:${props.row + dr}"]`);
    next?.focus();
    next?.select();
  };
  const ex = props.excluded;
  return (
    <td className={`num${ex ? " excluded" : ""}`} title={ex ? `Excluded${ex.reason ? `: ${ex.reason}` : ""}. Left out of graphs and analyses. Right-click or Ctrl/⌘+E to put it back.` : undefined}>
      <input
        data-cell={`${props.col}:${props.row}`}
        value={draft}
        onContextMenu={(e) => {
          if (!props.onToggleExclude || props.value === null || props.value === undefined) return;
          e.preventDefault();
          props.onToggleExclude();
        }}
        inputMode="decimal"
        onFocus={(e) => {
          focused.current = true;
          e.currentTarget.select();
        }}
        onChange={(e) => {
          focused.current = true;
          setDraft(e.target.value);
        }}
        onBlur={() => {
          focused.current = false;
          const v = parseCell(draft);
          if (v !== (props.value ?? null)) props.onCommit(v);
          setDraft(show(v));
        }}
        onKeyDown={(e) => {
          const el = e.currentTarget;
          if (e.key === "Enter" || e.key === "ArrowDown") {
            e.preventDefault();
            el.blur();
            move(e.shiftKey && e.key === "Enter" ? -1 : 1, 0, el);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            el.blur();
            move(-1, 0, el);
          } else if (e.key === "Escape") {
            setDraft(show(props.value));
          } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "e" && props.onToggleExclude && props.value !== null && props.value !== undefined) {
            e.preventDefault();
            props.onToggleExclude();
          }
        }}
        onPaste={(e) => {
          const block = pastedBlock(e.clipboardData.getData("text/plain"));
          if (!block) return;
          e.preventDefault();
          // Show the pasted value here too; otherwise leaving the cell would put its old text back.
          focused.current = false;
          setDraft(show(props.value));
          props.onPaste(block);
        }}
      />
    </td>
  );
}

/** Splits pasted spreadsheet text into rows of cells, or null when it is a single value. */
const pastedBlock = (text: string) => (/[\t\n]/.test(text.trim()) ? text.replace(/\r/g, "").replace(/\n$/, "").split("\n").map((l) => l.split("\t")) : null);

const ensureLen = (arr: Cell[], n: number) => (arr.length >= n ? arr : [...arr, ...Array.from({ length: n - arr.length }, () => null)]);

/** `fixed`: a read-only view of imported data, showing only the rows and columns that hold data. */
export function TableView(props: { table: DataTable; update: Update; fixed?: boolean }) {
  return props.table.kind === "column" ? <ColumnGrid table={props.table} update={props.update} fixed={props.fixed} /> : <ReplicateGrid table={props.table} update={props.update} fixed={props.fixed} />;
}

/** Index after the last row that holds a value or a row title. */
const usedRows = (cols: Cell[][], titles: string[] = []) => {
  let n = Math.max(0, ...cols.map((v) => v.length), titles.length);
  while (n > 0 && cols.every((v) => v[n - 1] === null || v[n - 1] === undefined) && !titles[n - 1]) n--;
  return n;
};

function ColumnGrid({ table, update, fixed }: { table: ColumnTable; update: Update; fixed?: boolean }) {
  const rows = fixed ? Math.max(1, usedRows(table.columns.map((c) => c.values), table.rowNames)) : Math.max(10, ...table.columns.map((c) => c.values.length)) + 1;
  const showTitles = !fixed || !!table.rowNames?.some(Boolean);
  const set = (ci: number, ri: number, v: Cell) =>
    update((t) => {
      const tt = t as ColumnTable;
      return { ...tt, columns: tt.columns.map((c, i) => (i === ci ? { ...c, values: ensureLen(c.values, ri + 1).map((x, k) => (k === ri ? v : x)) } : c)) };
    });
  const paste = (ci: number, ri: number, block: string[][]) =>
    update((t) => {
      const tt = t as ColumnTable;
      const cols = [...tt.columns];
      const width = Math.max(...block.map((r) => r.length));
      while (cols.length < ci + width) cols.push({ id: uid("c"), name: `Group ${String.fromCharCode(65 + cols.length)}`, values: [] });
      // A first row of text is treated as column titles.
      let data = block;
      if (block.length > 1 && block[0].some((s) => s.trim() !== "" && parseCell(s) === null)) {
        block[0].forEach((s, k) => s.trim() && (cols[ci + k] = { ...cols[ci + k], name: s.trim() }));
        data = block.slice(1);
      }
      for (let k = 0; k < width; k++) {
        const c = cols[ci + k];
        const vals = ensureLen([...c.values], ri + data.length);
        data.forEach((r, j) => (vals[ri + j] = parseCell(r[k] ?? "")));
        cols[ci + k] = { ...c, values: vals };
      }
      return { ...tt, columns: cols };
    });
  const rename = (ci: number, name: string) =>
    update((t) => ({ ...(t as ColumnTable), columns: (t as ColumnTable).columns.map((c, i) => (i === ci ? { ...c, name } : c)) }), `rename-${ci}`);
  const remove = (ci: number) =>
    update((t) => {
      const tt = t as ColumnTable;
      const gone = tt.columns[ci];
      return { ...tt, columns: tt.columns.filter((_, i) => i !== ci), controlId: tt.controlId === gone.id ? undefined : tt.controlId };
    });
  const add = () => update((t) => ({ ...(t as ColumnTable), columns: [...(t as ColumnTable).columns, { id: uid("c"), name: `Group ${String.fromCharCode(65 + (t as ColumnTable).columns.length)}`, values: [] }] }));
  const setRowName = (ri: number, name: string) =>
    update((t) => {
      const tt = t as ColumnTable;
      const names = [...(tt.rowNames ?? [])];
      while (names.length <= ri) names.push("");
      names[ri] = name;
      while (names.length && !names[names.length - 1]) names.pop();
      return { ...tt, rowNames: names.length ? names : undefined };
    }, `rowname-${ri}`);
  const toggleControl = (id: string) => update((t) => ({ ...(t as ColumnTable), controlId: (t as ColumnTable).controlId === id ? undefined : id }));

  return (
    <div className="grid-wrap">
      <table className="grid">
        <thead>
          <tr>
            <th className="rownum" />
            {showTitles && <th className="rowtitle" title="Optional row titles. Heat maps use them as row labels.">Row title</th>}
            {table.columns.map((c, ci) => (
              <th key={c.id} className={table.controlId === c.id ? "control" : ""}>
                <div className="colhead">
                  <input className="colname" value={c.name} onChange={(e) => rename(ci, e.target.value)} aria-label="Column title" />
                  <button className="icon" title="Delete column" onClick={() => remove(ci)}>×</button>
                </div>
                <label className="control-toggle" title="Mark this group as the control. Graphs can draw a separator after it, and Dunnett's test compares every group with it.">
                  <input type="checkbox" checked={table.controlId === c.id} onChange={() => toggleControl(c.id)} /> Control
                </label>
              </th>
            ))}
            <th className="addcol">
              {!fixed && <button onClick={add}>+ Column</button>}
            </th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, ri) => (
            <tr key={ri}>
              <td className="rownum">{ri + 1}</td>
              {showTitles && <td className="rowtitle"><input value={table.rowNames?.[ri] ?? ""} onChange={(e) => setRowName(ri, e.target.value)} aria-label={`Row ${ri + 1} title`} /></td>}
              {table.columns.map((c, ci) => (
                <NumCell key={c.id} col={ci} row={ri} value={c.values[ri]} onCommit={(v) => set(ci, ri, v)} onPaste={(b) => paste(ci, ri, b)} excluded={isExcluded(table, columnKey(c.id, ri))} onToggleExclude={() => update((t) => toggleExclusion(t, columnKey(c.id, ri)))} />
              ))}
              <td />
            </tr>
          ))}
        </tbody>
      </table>
      <ExclusionLog table={table} update={update} />
      {!fixed && <p className="hint">Type or paste values (from Excel too). Paste a block with a title row to name the columns. Tick “Control” to mark the control group. Right-click a value (or press Ctrl/⌘+E) to exclude it without deleting it.</p>}
    </div>
  );
}

/**
 * The grid for tables with replicates side by side: XY tables, whose first column is the number X,
 * and grouped tables, whose first column holds category names.
 */
function ReplicateGrid({ table, update, fixed }: { table: XYTable | GroupedTable; update: Update; fixed?: boolean }) {
  type T = XYTable | GroupedTable;
  const grouped = table.kind === "grouped";
  const lead = table.kind === "xy" ? table.x.length : table.rowNames.length;
  const what = grouped ? "Group" : "Data set";
  const rows = fixed ? Math.max(1, table.kind === "grouped" ? groupedRows(table) : usedRows([table.x, ...table.datasets.flatMap((d) => d.values)])) : Math.max(10, lead, ...table.datasets.flatMap((d) => d.values.map((v) => v.length))) + 1;
  const R = table.replicates;
  // Flattened columns: 0 is X, then each data set's replicates.
  const get = (col: number, row: number): Cell | undefined => {
    if (col === 0) return table.kind === "xy" ? table.x[row] : null;
    const d = Math.floor((col - 1) / R);
    return table.datasets[d]?.values[(col - 1) % R]?.[row];
  };
  const write = (t: T, col: number, row: number, v: Cell): T => {
    if (col === 0) return t.kind === "grouped" ? t : { ...t, x: ensureLen([...t.x], row + 1).map((x, k) => (k === row ? v : x)) };
    const d = Math.floor((col - 1) / R);
    const datasets = [...t.datasets];
    while (datasets.length <= d) datasets.push({ id: uid("d"), name: `${what} ${String.fromCharCode(65 + datasets.length)}`, values: Array.from({ length: R }, () => []) });
    const ds = datasets[d];
    const values = ds.values.map((sub, r) => (r === (col - 1) % R ? ensureLen([...sub], row + 1).map((x, k) => (k === row ? v : x)) : sub));
    datasets[d] = { ...ds, values };
    return { ...t, datasets };
  };
  const set = (col: number, row: number, v: Cell) => update((t) => write(t as T, col, row, v));
  const writeName = (t: GroupedTable, row: number, name: string): GroupedTable => {
    const rowNames = [...t.rowNames];
    while (rowNames.length <= row) rowNames.push("");
    rowNames[row] = name;
    while (rowNames.length && !rowNames[rowNames.length - 1]) rowNames.pop();
    return { ...t, rowNames };
  };
  const paste = (col: number, row: number, block: string[][]) =>
    update((t) => {
      let tt = t as T;
      // A whole grouped table (with its titles) pasted at the top left replaces this one.
      const whole = tt.kind === "grouped" && col === 0 && row === 0 ? parseGroupedBlock(block) : null;
      if (whole && tt.kind === "grouped") {
        const old = tt.datasets;
        return { ...tt, rowNames: whole.rowNames, replicates: whole.replicates, datasets: whole.datasets.map((d, i) => ({ id: old[i]?.id ?? uid("d"), ...d })), excluded: undefined };
      }
      block.forEach((r, j) =>
        r.forEach((s, k) => {
          tt = tt.kind === "grouped" && col + k === 0 ? writeName(tt, row + j, s.trim()) : write(tt, col + k, row + j, parseCell(s));
        }),
      );
      return tt;
    });
  // Replicate columns can be added at any time, but not removed while they hold values.
  const usedReplicates = Math.max(1, ...table.datasets.map((d) => usedRows([d.values.map((v) => (v.some((x) => x !== null) ? 1 : null))])));
  const setReplicates = (n: number) =>
    update((t) => {
      const tt = t as T;
      const r = Math.max(usedReplicates, Math.min(50, Math.round(n) || 1));
      return { ...tt, replicates: r, datasets: tt.datasets.map((d) => ({ ...d, values: Array.from({ length: r }, (_, k) => d.values[k] ?? []) })) };
    });
  const renameDs = (d: number, name: string) => update((t) => ({ ...(t as T), datasets: (t as T).datasets.map((x, i) => (i === d ? { ...x, name } : x)) }), `ds-${d}`);
  const addDs = () => update((t) => ({ ...(t as T), datasets: [...(t as T).datasets, { id: uid("d"), name: `${what} ${String.fromCharCode(65 + (t as T).datasets.length)}`, values: Array.from({ length: R }, () => []) }] }));
  const removeDs = (d: number) => update((t) => ({ ...(t as T), datasets: (t as T).datasets.filter((_, i) => i !== d) }));
  const cols = 1 + table.datasets.length * R;
  const cellKey = (col: number, row: number) => {
    const d = table.datasets[Math.floor((col - 1) / R)];
    return d ? xyKey(d.id, (col - 1) % R, row) : "";
  };

  return (
    <div className="grid-wrap">
      <table className="grid">
        <thead>
          <tr>
            <th className="rownum" rowSpan={2} />
            <th rowSpan={2}>
              {table.kind === "grouped" ? <div className="sub">Category (X axis)</div> : <><input className="colname" value={table.xTitle} onChange={(e) => update((t) => ({ ...(t as XYTable), xTitle: e.target.value }), "xtitle")} aria-label="X title" />
              <div className="sub">X</div></>}
            </th>
            {table.datasets.map((d, di) => (
              <th key={d.id} colSpan={R}>
                <div className="colhead">
                  <input className="colname" value={d.name} onChange={(e) => renameDs(di, e.target.value)} aria-label={`${what} title`} />
                  <button className="icon" title={`Delete ${what.toLowerCase()}`} onClick={() => removeDs(di)}>×</button>
                </div>
              </th>
            ))}
            <th className="addcol" rowSpan={2}>
              {!fixed && (
                <>
                  <button onClick={addDs}>+ {what}</button>
                  <label className="replicates" title={usedReplicates > 1 ? "Clear a replicate column before removing it." : undefined}>
                    Replicates <input type="number" aria-label="Replicates per group" min={usedReplicates} max={50} value={R} onChange={(e) => setReplicates(Number(e.target.value))} />
                  </label>
                </>
              )}
            </th>
          </tr>
          <tr>
            {table.datasets.flatMap((d) => Array.from({ length: R }, (_, r) => <th key={`${d.id}-${r}`} className="sub">Y{r + 1}</th>))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, ri) => (
            <tr key={ri}>
              <td className="rownum">{ri + 1}</td>
              {Array.from({ length: cols }, (_, ci) => ci === 0 && table.kind === "grouped" ? (
                <td key={ci} className="rowtitle">
                  <input
                    data-cell={`0:${ri}`}
                    value={table.rowNames[ri] ?? ""}
                    aria-label={`Category ${ri + 1}`}
                    onChange={(e) => update((t) => writeName(t as GroupedTable, ri, e.target.value), `category-${ri}`)}
                    onKeyDown={(e) => {
                      const dr = e.key === "Enter" || e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
                      if (!dr) return;
                      e.preventDefault();
                      e.currentTarget.closest("table")?.querySelector<HTMLInputElement>(`input[data-cell="0:${ri + dr}"]`)?.focus();
                    }}
                    onPaste={(e) => {
                      const block = pastedBlock(e.clipboardData.getData("text/plain"));
                      if (!block) return;
                      e.preventDefault();
                      paste(0, ri, block);
                    }}
                  />
                </td>
              ) : (
                <NumCell key={ci} col={ci} row={ri} value={get(ci, ri)} onCommit={(v) => set(ci, ri, v)} onPaste={(b) => paste(ci, ri, b)} excluded={ci > 0 ? isExcluded(table, cellKey(ci, ri)) : undefined} onToggleExclude={ci > 0 && cellKey(ci, ri) ? () => update((t) => toggleExclusion(t, cellKey(ci, ri))) : undefined} />
              ))}
              <td />
            </tr>
          ))}
        </tbody>
      </table>
      <ExclusionLog table={table} update={update} />
      {!fixed && grouped && <p className="hint">Each row is a category on the X axis; each group gets its own colour and a line in the legend. Replicates go side by side. To fill the whole table at once, copy it from a spreadsheet with its titles and paste into the first category cell: either a grid (repeat or merge a group’s title over its replicates) or a list of category, group and value. Right-click a value (or press Ctrl/⌘+E) to exclude it without deleting it.</p>}
      {!fixed && !grouped && <p className="hint">X values for dose-response curves should be log10 of concentration (for example −7 for 100 nM). Replicates go side by side. Right-click a Y value (or press Ctrl/⌘+E) to exclude it without deleting it.</p>}
    </div>
  );
}

/** Lists every excluded value with when and why, so exclusions are never silent. */
function ExclusionLog({ table, update }: { table: DataTable; update: Update }) {
  if (!table.excluded?.length) return null;
  return (
    <div className="exclusion-log">
      <strong>Excluded values ({table.excluded.length})</strong> <span className="note">kept in the table, left out of graphs and analyses</span>
      <table>
        <tbody>
          {table.excluded.map((e) => {
            const d = describeExclusion(table, e.key);
            return (
              <tr key={e.key}>
                <td>{d.where}</td>
                <td className="num">{d.value ?? ""}</td>
                <td>{e.at ? new Date(e.at).toLocaleString() : ""}</td>
                <td>
                  <input placeholder="Reason (optional)" value={e.reason ?? ""} onChange={(ev) => update((t) => setExclusionReason(t, e.key, ev.target.value), `reason-${e.key}`)} aria-label="Reason for excluding" />
                </td>
                <td>
                  <button className="link" onClick={() => update((t) => toggleExclusion(t, e.key))}>Put back</button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
