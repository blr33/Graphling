import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyRecipe, findPlates, plateCsv, proposeRecipes, type ColumnTable, type SourceFile } from "../src";

const file = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const source = (name: string): SourceFile => ({ id: "s", name, text: file(name), importedAt: "" });

describe("plate-reader files", () => {
  it("BioTek Gen5: two reads, row letters, overflow wells", () => {
    const p = findPlates(file("gen5.txt"));
    expect(p.instrument).toBe("BioTek Gen5");
    expect(p.reads.map((r) => r.name)).toEqual(["Read 1:450", "Read 2:570"]);
    expect(p.reads[0].rows).toEqual(["A", "B", "C", "D"]);
    expect(p.reads[0].values[0]).toEqual([0.112, 0.118, 0.485, 0.512, 1.842, null]);
    expect(p.reads[0].overflow).toEqual(["A6"]);
    expect(p.reads[1].values[3][5]).toBe(0.045);
  });

  it("SoftMax Pro: no row letters, temperature column skipped", () => {
    const p = findPlates(file("softmax.txt"));
    expect(p.instrument).toBe("SoftMax Pro");
    expect(p.reads).toHaveLength(1);
    expect(p.reads[0].name).toBe("Plate1, Absorbance, 450 nm");
    expect(p.reads[0].values).toEqual([
      [0.124, 0.456, 1.234, 2.412],
      [0.119, 0.448, 1.218, 2.388],
      [0.128, 0.462, 1.245, 2.425],
      [0.121, 0.451, 1.229, 2.401],
    ]);
  });

  it("Tecan: corner mark <>", () => {
    const p = findPlates(file("tecan.txt"));
    expect(p.instrument).toBe("Tecan");
    expect(p.reads[0].values[1]).toEqual([0.109, 0.391, 0.962, 1.812]);
  });

  it("BMG LABTECH: comma-separated 96-well plate", () => {
    const p = findPlates(file("bmg.csv"));
    expect(p.instrument).toBe("BMG LABTECH");
    expect(p.reads[0].name).toBe("Raw Data (450)");
    expect(p.reads[0].columns).toHaveLength(12);
    expect(p.reads[0].overflow).toEqual(["A12"]);
  });

  it("ignores ordinary tables", () => {
    expect(findPlates("Sample,Value\nWT_1,4\nWT_2,5\nKO_1,9\n").reads).toEqual([]);
    expect(findPlates("Dose,1,2,3\nA,1,2,3\nB,4,5,6\n").reads).toEqual([]);
  });

  it("plate grid becomes a CSV table with row and column labels", () => {
    expect(plateCsv(findPlates(file("tecan.txt")).reads[0]).split("\n")[0]).toBe("Row,Col 1,Col 2,Col 3,Col 4");
  });
});

describe("importing plate files", () => {
  it("proposes columns as groups, rows as groups and a plate heat map", () => {
    const props = proposeRecipes(source("gen5.txt"));
    expect(props.map((p) => p.title)).toEqual(["Each plate column is a group", "Each plate row is a group", "Plate heat map"]);
    expect(props.every((p) => p.recipe.plateRead === 0)).toBe(true);
    expect(props[0].why).toMatch(/BioTek Gen5.*Read 1:450.*overflow.*A6/);
  });

  it("builds tables from the chosen read", () => {
    const [cols, rows, heat] = proposeRecipes(source("gen5.txt")).map((p) => p.recipe);
    const a = applyRecipe(source("gen5.txt"), cols, "t", "T").table as ColumnTable;
    expect(a.columns.map((c) => c.name)).toEqual(["Col 1", "Col 2", "Col 3", "Col 4", "Col 5", "Col 6"]);
    expect(a.columns[0].values).toEqual([0.112, 0.109, 0.114, 0.106]);
    const b = applyRecipe(source("gen5.txt"), rows, "t", "T").table as ColumnTable;
    expect(b.columns.map((c) => c.name)).toEqual(["A", "B", "C", "D"]);
    expect(b.columns[0].values).toEqual([0.112, 0.118, 0.485, 0.512, 1.842, null]);
    const h = applyRecipe(source("gen5.txt"), heat, "t", "T").table as ColumnTable;
    expect(h.rowNames).toEqual(["A", "B", "C", "D"]);
    const second = applyRecipe(source("gen5.txt"), { ...cols, plateRead: 1 }, "t", "T").table as ColumnTable;
    expect(second.columns[5].values).toEqual([0.045, 0.044, 0.046, 0.045]);
  });
});
