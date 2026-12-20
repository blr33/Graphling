import { describe, expect, it } from "vitest";
import { applyRecipe, cleanHeader, cleanLabel, guessControl, parseDelimited, proposeRecipes, replicateGroup, stripShared, summarize } from "../src";

const flowjo = `,Lymphocytes/Single Cells/Live | Freq. of Parent (%),Lymphocytes/Single Cells/Live/CD69+ | Freq. of Parent (%)
Specimen_001_beads_1.fcs,98.1,0.5
Specimen_002_beads_2.fcs,97.9,0.7
Specimen_003_DrugA_1.fcs,85.2,22.1
Specimen_004_DrugA_2.fcs,84.0,24.3
Specimen_005_DrugA_3.fcs,86.1,21.0
Specimen_006_DrugB_1.fcs,70.5,40.2
Specimen_007_DrugB_2.fcs,71.2,38.9
Mean,84.7,21.1
SD,10.6,15.0
`;
const src = (text: string) => ({ id: "s1", name: "f.csv", text, importedAt: "" });

describe("CSV import", () => {
  it("parses quotes, tabs and semicolons", () => {
    expect(parseDelimited('a,"b, c",d\n1,2,3')).toEqual([["a", "b, c", "d"], ["1", "2", "3"]]);
    expect(parseDelimited("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseDelimited("a;b\n1;2")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("tidies FlowJo names and headers", () => {
    expect(cleanLabel("Specimen_003_DrugA_1.fcs")).toBe("DrugA 1");
    expect(cleanHeader("Lymphocytes/Single Cells/Live/CD69+ | Freq. of Parent (%)")).toBe("CD69+ (% of parent)");
    expect(replicateGroup("DrugA 1")).toBe("DrugA");
    expect(replicateGroup("WT (2)")).toBe("WT");
    expect(stripShared(["Exp3 WT", "Exp3 KO"])).toEqual(["WT", "KO"]);
    expect(guessControl(["DrugA", "beads", "DrugB"])).toBe("beads");
    expect(guessControl(["WT", "DMSO", "KO"])).toBe("DMSO");
  });

  it("finds the label and numeric columns and drops Mean and SD rows", () => {
    const s = summarize(flowjo);
    expect(s.labelColumn).toBe(0);
    expect(s.numericColumns).toEqual([1, 2]);
    expect(s.rows).toHaveLength(7);
  });

  it("proposes grouped samples with the control first, and keeps the file unchanged", () => {
    const f = src(flowjo);
    const props = proposeRecipes(f);
    expect(props.length).toBeGreaterThanOrEqual(2);
    const built = applyRecipe(f, props[0].recipe, "t", "T");
    expect(built.groups).toEqual(["beads", "DrugA", "DrugB"]);
    expect(built.control).toBe("beads");
    const t = built.table;
    expect(t.kind === "column" && t.columns[1].values).toEqual([85.2, 84.0, 86.1]);
    expect(f.text).toBe(flowjo);
  });

  it("applies renames and exclusions from the recipe", () => {
    const f = src(flowjo);
    const r = { ...proposeRecipes(f)[0].recipe, renames: [{ find: "Drug", replace: "Drug " }], exclude: ["Drug B"] };
    expect(applyRecipe(f, r, "t", "T").groups).toEqual(["beads", "Drug A"]);
  });

  it("offers one obvious reading for plain columns, and X/Y when the first column rises", () => {
    expect(proposeRecipes(src("Control,Treated\n1,2\n1.1,2.4\n0.9,2.2"))).toHaveLength(1);
    const xy = proposeRecipes(src("Dose,A,B\n0.1,5,6\n1,20,30\n10,80,90"));
    expect(xy.map((p) => p.recipe.shape)).toEqual(["columns", "xy"]);
  });
});

describe("cleaning messy files", () => {
  it("skips preamble and footer lines and empty columns", () => {
    const text = [
      "Plate reader export,,,,,",
      "Date,2026-12-19,,,,",
      ",,,,,",
      "Sample,Signal,Background,,,",
      "DMSO,10,1,,,",
      "Drug,20,1.5,,,",
      "DMSO,11,1.1,,,",
      ",,,,,",
      "Exported by software v2,,,,,",
    ].join("\n");
    const s = summarize(text);
    expect(s.columns.map((c) => c.header)).toEqual(["Sample", "Signal", "Background"]);
    expect(s.rows).toHaveLength(3);
    expect(s.report.preambleRows).toBe(2);
    expect(s.report.footerRows).toBe(1);
    expect(s.report.emptyColumns).toBe(3);
  });
  it("reads a one-row file of well values on its side and suggests a bar graph", () => {
    const text = "A01,A02,A03,A04,A05\n38.1,0,1,,12.9\n";
    const props = proposeRecipes({ id: "s", name: "q.csv", text, importedAt: "" });
    expect(props[0].recipe.transpose).toBe(true);
    expect(props[0].recipe.graphKind).toBe("bar");
    const built = applyRecipe({ id: "s", name: "q.csv", text, importedAt: "" }, props[0].recipe, "t", "t");
    expect(built.groups).toEqual(["A01", "A02", "A03", "A05"]);
  });
  it("suggests box plots for large groups", () => {
    const rows = Array.from({ length: 30 }, (_, i) => `${i % 2 ? "WT" : "KO"},${i}`);
    const props = proposeRecipes({ id: "s", name: "b.csv", text: ["Genotype,Value", ...rows].join("\n"), importedAt: "" });
    expect(props[0].recipe.graphKind).toBe("box");
  });
});
