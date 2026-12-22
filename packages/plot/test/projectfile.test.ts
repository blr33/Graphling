import { describe, expect, it } from "vitest";
import { EXAMPLES, buildExample, emptyProject, parseProject } from "../src/index";

describe("saved projects", () => {
  it.each(EXAMPLES.map((e) => e.id))("%s is unchanged after saving and opening", (id) => {
    const project = JSON.parse(JSON.stringify({ ...emptyProject(), ...buildExample(id), layouts: [], sources: [] }));
    expect(parseProject(JSON.stringify(project))).toEqual(project);
  });
});
