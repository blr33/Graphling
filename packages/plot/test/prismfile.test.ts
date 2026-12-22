import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { importPrism, importPzfx, parseXml, withoutExcluded, type ColumnTable, type GroupedTable, type XYTable } from "../src";

const PZFX = `<?xml version="1.0" encoding="UTF-8"?>
<GraphPadPrismFile PrismXMLVersion="5.00">
<Created><OriginalVersion CreatedByProgram="GraphPad Prism" CreatedByVersion="9.5.1"/></Created>
<TableSequence><Ref ID="Table0" Selected="1"/></TableSequence>
<Table ID="Table0" XFormat="numbers" YFormat="replicates" Replicates="2" TableType="XY" EVFormat="AsteriskAfterNumber">
<Title>Dose &amp; response</Title>
<XColumn Width="81" Subcolumns="1" Decimals="1"><Title>log[Agonist], M</Title><Subcolumn><d>-9</d><d>-8</d><d>-7</d></Subcolumn></XColumn>
<YColumn Width="81" Decimals="1" Subcolumns="2"><Title>Compound A</Title>
<Subcolumn><d>2.1</d><d>40.5</d><d>95</d></Subcolumn>
<Subcolumn><d>3.0</d><d Excluded="1">400</d><d/></Subcolumn>
</YColumn>
</Table>
<Table ID="Table1" XFormat="none" TableType="OneWay" EVFormat="AsteriskAfterNumber">
<Title>Viability</Title>
<YColumn Width="81" Subcolumns="1"><Title>Vehicle</Title><Subcolumn><d>100</d><d>98</d><d>102</d></Subcolumn></YColumn>
<YColumn Width="81" Subcolumns="1"><Title>Drug</Title><Subcolumn><d>55</d><d>61*</d><d>58</d><d/></Subcolumn></YColumn>
</Table>
<Table ID="Table2" XFormat="none" TableType="TwoWay" EVFormat="AsteriskAfterNumber">
<Title>Gene panel</Title>
<RowTitlesColumn Width="90"><Subcolumn><d>MYC</d><d>TP53</d></Subcolumn></RowTitlesColumn>
<YColumn Width="81" Subcolumns="1"><Title>WT</Title><Subcolumn><d>1.0</d><d>2.5</d></Subcolumn></YColumn>
<YColumn Width="81" Subcolumns="1"><Title>KO</Title><Subcolumn><d>0.2</d><d>2.4</d></Subcolumn></YColumn>
</Table>
<Table ID="Table3" XFormat="none" TableType="TwoWay" Replicates="2" EVFormat="AsteriskAfterNumber">
<Title>Grouped replicates</Title>
<RowTitlesColumn Width="90"><Subcolumn><d>Day 1</d><d>Day 2</d></Subcolumn></RowTitlesColumn>
<YColumn Width="81" Subcolumns="2"><Title>WT</Title><Subcolumn><d>1</d><d>3</d></Subcolumn><Subcolumn><d>2</d><d>4</d></Subcolumn></YColumn>
<YColumn Width="81" Subcolumns="2"><Title>KO</Title><Subcolumn><d>5</d><d>7</d></Subcolumn><Subcolumn><d>6</d><d/></Subcolumn></YColumn>
</Table>
<Table ID="Table4" XFormat="none" YFormat="SDN" TableType="OneWay">
<Title>Summary</Title>
<YColumn Width="81" Subcolumns="3"><Title>A</Title><Subcolumn><d>10</d></Subcolumn><Subcolumn><d>2</d></Subcolumn><Subcolumn><d>5</d></Subcolumn></YColumn>
</Table>
<Table ID="Table5" XFormat="none" TableType="Survival"><Title>KM</Title><YColumn Subcolumns="1"><Title>A</Title><Subcolumn><d>1</d></Subcolumn></YColumn></Table>
</GraphPadPrismFile>`;

describe("XML reader", () => {
  it("reads attributes, entities, CDATA and self-closing tags", () => {
    const r = parseXml(`<?xml version="1.0"?><a x="1 &gt; 0"><b/><c><![CDATA[<raw>]]></c><!-- note --></a>`);
    const a = r.children[0];
    expect(a.attrs.x).toBe("1 > 0");
    expect(a.children.map((c) => c.name)).toEqual(["b", "c"]);
    expect(a.children[1].text).toBe("<raw>");
  });
});

describe("Prism .pzfx files", () => {
  const out = importPzfx(PZFX);

  it("reads an XY table with replicates and excluded values", () => {
    const t = out.tables[0] as XYTable;
    expect(t.kind).toBe("xy");
    expect(t.name).toBe("Dose & response");
    expect(t.xTitle).toBe("log[Agonist], M");
    expect(t.x).toEqual([-9, -8, -7]);
    expect(t.replicates).toBe(2);
    expect(t.datasets[0].name).toBe("Compound A");
    expect(t.datasets[0].values).toEqual([[2.1, 40.5, 95], [3, 400, null]]);
    expect(withoutExcluded(t).datasets[0].values[1]).toEqual([3, null, null]);
    expect(t.excluded?.[0].reason).toBe("Excluded in Prism");
  });

  it("reads a column table; a trailing asterisk marks an excluded value", () => {
    const t = out.tables[1] as ColumnTable;
    expect(t.columns.map((c) => c.name)).toEqual(["Vehicle", "Drug"]);
    expect(t.columns[1].values).toEqual([55, 61, 58]);
    expect(withoutExcluded(t).columns[1].values).toEqual([55, null, 58]);
  });

  it("keeps row titles for grouped tables with one value per cell", () => {
    const t = out.tables[2] as ColumnTable;
    expect(t.rowNames).toEqual(["MYC", "TP53"]);
    expect(t.columns.map((c) => [c.name, c.values])).toEqual([["WT", [1, 2.5]], ["KO", [0.2, 2.4]]]);
  });

  it("reads grouped tables with replicates as grouped tables", () => {
    const t = out.tables[3] as GroupedTable;
    expect(t.kind).toBe("grouped");
    expect(t.rowNames).toEqual(["Day 1", "Day 2"]);
    expect(t.replicates).toBe(2);
    expect(t.datasets.map((d) => [d.name, d.values])).toEqual([["WT", [[1, 3], [2, 4]]], ["KO", [[5, 7], [6, null]]]]);
  });

  it("imports the mean of summary data, skips survival tables, and says so", () => {
    expect((out.tables[4] as ColumnTable).columns[0].values).toEqual([10]);
    expect(out.tables).toHaveLength(5);
    expect(out.warnings.join("\n")).toMatch(/Summary.*mean, SD and N/);
    expect(out.warnings.join("\n")).toMatch(/KM.*survival/);
  });

  it("rejects other files", () => {
    expect(() => importPzfx("<html></html>")).toThrow(/not a Prism/);
  });
});

describe("Prism 10 .prism files", () => {
  const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));

  it("reads XY and column tables from the archive", () => {
    const bytes = zip({
      "document.json": JSON.stringify({ formatVersion: "1.0", sheets: { data: ["S1", "S2"], graphs: [] } }),
      "data/sheets/S1/sheet.json": JSON.stringify({ title: "Curve", table: { uid: "T1", format: "xy", dataFormat: "replicates", replicatesCount: 2, xDataSet: "X1", dataSets: ["D1"] } }),
      "data/sets/X1.json": JSON.stringify({ title: { string: "log[Drug]" } }),
      "data/sets/D1.json": JSON.stringify({ title: "Drug A", replicates: [{}, {}] }),
      "data/tables/T1/data.csv": "-9,1,2\n-8,10,12\n-7,90,\n",
      "data/sheets/S2/sheet.json": JSON.stringify({ title: "Groups", table: { uid: "T2", format: "column", dataFormat: "replicates", dataSets: ["D2", "D3"] } }),
      "data/sets/D2.json": JSON.stringify({ title: "Ctrl" }),
      "data/sets/D3.json": JSON.stringify({ title: "Treated" }),
      "data/tables/T2/data.csv": "1,4\n2,5\n3,\n",
    });
    const out = importPrism(bytes);
    expect(out.warnings).toEqual([]);
    const xy = out.tables[0] as XYTable;
    expect(xy.xTitle).toBe("log[Drug]");
    expect(xy.x).toEqual([-9, -8, -7]);
    expect(xy.datasets[0].values).toEqual([[1, 10, 90], [2, 12, null]]);
    const col = out.tables[1] as ColumnTable;
    expect(col.columns.map((c) => [c.name, c.values])).toEqual([["Ctrl", [1, 2, 3]], ["Treated", [4, 5]]]);
  });

  it("reads Prism 10/11 XY tables that use row titles instead of X values (layout of a real file)", () => {
    // Mirrors a Prism 11 file: categorized sheet list, XY table whose X column is empty,
    // row titles naming each condition, Prism's 1.5e+007 number style, and 20 padded rows.
    const pad = Array.from({ length: 16 }, () => ",,").join("\n");
    const bytes = zip({
      "document.json": JSON.stringify({ "@class": "Document", formatVersion: "1-6-0", sheets: { graphs: ["G1"], analyses: ["A1"], info: ["I1"], data: ["S1"] } }),
      "data/sheets/S1/sheet.json": JSON.stringify({ "@class": "DataSheet", title: "Round 2", table: { "@class": "XYDataTable", uid: "T1", format: "xy", dataFormat: "y_single", rowTitlesDataSet: "RT", dataSets: ["Y1"], xDataSetFormat: "y_single", xDataSet: "X1" } }),
      "data/sets/RT.json": JSON.stringify({ format: "text", attributes: ["DS_ATTR_RT"], replicates: [{ valueType: "string" }] }),
      "data/sets/X1.json": JSON.stringify({ format: "y_single", attributes: ["DS_ATTR_X"], replicates: [{ valueType: "real" }] }),
      "data/sets/Y1.json": JSON.stringify({ format: "y_single", title: "Relative Activity", attributes: ["DS_ATTR_Y"], replicates: [{ valueType: "real" }] }),
      "data/tables/T1/content.json": JSON.stringify({ numberOfColumns: 3, numberOfRows: 20, version: 1 }),
      "data/tables/T1/data.csv": `Untreated (Cold),,8700000\nUntreated (37 °C),,1.5e+007\n"10 mM Inhibitor\n(100-fold excess)",,1.4e+007\nBlank,,180000\n${pad}\n`,
      "data/sheets/V1/sheet.json": JSON.stringify({ title: "t test: results", table: { uid: "T2", format: "view", dataSets: [] } }),
    });
    const out = importPrism(bytes);
    expect(out.tables).toHaveLength(1);
    const t = out.tables[0] as ColumnTable;
    expect(t.kind).toBe("column");
    expect(t.name).toBe("Round 2");
    expect(t.columns.map((c) => [c.name, c.values])).toEqual([
      ["Untreated (Cold)", [8700000]],
      ["Untreated (37 °C)", [15000000]],
      ["10 mM Inhibitor (100-fold excess)", [14000000]],
      ["Blank", [180000]],
    ]);
    expect(out.warnings.join(" ")).toMatch(/X column is empty/);
  });

  it("recreates graphs (title and data) and re-creates t tests; reports orphaned analyses", () => {
    const bytes = zip({
      "document.json": JSON.stringify({ sheets: { data: ["S1"], graphs: ["G1", "G2"], analyses: ["A1", "A2"] } }),
      "data/sheets/S1/sheet.json": JSON.stringify({ title: "Viability", table: { uid: "T1", format: "column", dataFormat: "replicates", dataSets: ["D1", "D2"] } }),
      "data/sets/D1.json": JSON.stringify({ title: "Vehicle" }),
      "data/sets/D2.json": JSON.stringify({ title: "Drug" }),
      "data/tables/T1/data.csv": "100,55\n98,61\n102,58\n",
      "graphs/G1/sheet.json": JSON.stringify({ "@class": "FENGraphSheet", title: "Viability graph", inputDataSets: ["D1"] }),
      "graphs/G1/data.bin": "PCFFGRA4",
      "graphs/G2/sheet.json": JSON.stringify({ title: "Lost graph", inputDataSets: ["NOPE"] }),
      "analyses/A1/sheet.json": JSON.stringify({ title: "Unpaired t test", analysisClass: "T_TESTS_AND_NONPARAMETRIC", inputDataSets: ["D1", "D2"] }),
      "analyses/A1/parameters.json": JSON.stringify({ analysisClass: "T_TESTS_AND_NONPARAMETRIC", content: { experimentalDesign: "UNPAIRED_T_TEST" } }),
      "analyses/A2/sheet.json": JSON.stringify({ title: "Old t test", analysisClass: "T_TESTS_AND_NONPARAMETRIC", inputDataSets: [] }),
    });
    const out = importPrism(bytes);
    const t = out.tables[0] as ColumnTable;
    expect(out.graphs?.map((g) => [g.name, g.kind, g.tableId])).toEqual([["Viability graph", "scatter", t.id]]);
    expect(out.analyses).toHaveLength(1);
    const a = out.analyses![0];
    expect([a.type, a.name, a.tableId, a.options.columnA, a.options.columnB, a.options.paired, a.options.welch]).toEqual(["ttest", "Unpaired t test", t.id, t.columns[0].id, t.columns[1].id, false, false]);
    const w = out.warnings.join(" ");
    expect(w).toMatch(/1 graph recreated.*not imported/);
    expect(w).toMatch(/Lost graph.*skipped/);
    expect(w).toMatch(/Old t test.*orphaned/);
  });

  it("rejects files that are not Prism archives", () => {
    expect(() => importPrism(new Uint8Array([1, 2, 3]))).toThrow(/not a readable Prism/);
    expect(() => importPrism(zip({ "x.json": "{}" }))).toThrow(/document.json/);
  });
});
