import assert from "node:assert/strict";
import test from "node:test";
import { assignAreas } from "./file-map-areas.mjs";
import { importGraph } from "./file-map-imports.mjs";

const graphOf = (sources) => importGraph(Object.keys(sources), (path) => sources[path]);
const ownerOf = (areas, path) => areas.find((area) => area.files.some((file) => file.path === path));

test("relative, alias, index, dynamic and worker URL specifiers link the files both ways, and packages link nothing", () => {
  const graph = graphOf({
    "lib/a.ts": 'import { b } from "./b";\nexport * from "@/lib/c";\nconst d = await import("./dir");\nnew Worker(new URL("./w.worker.ts", import.meta.url));\nimport x from "react";',
    "lib/b.ts": "",
    "lib/c.ts": "",
    "lib/dir/index.ts": "",
    "lib/w.worker.ts": "",
  });
  assert.deepEqual([...graph.get("lib/a.ts")].sort(), ["lib/b.ts", "lib/c.ts", "lib/dir/index.ts", "lib/w.worker.ts"]);
  assert.deepEqual([...graph.get("lib/b.ts")], ["lib/a.ts"]);
});

test("an unnamed file joins the doc that owns most of its neighbours, counting a busy neighbour for less", () => {
  const fillers = Array.from({ length: 15 }, (_, index) => `lib/filler-${index}.ts`);
  const busy = `import "./helper"; ${fillers.map((path) => `import "./${path.slice(4)}";`).join(" ")}`;
  const sources = {
    "lib/alpha.ts": 'import "./helper";',
    "lib/beta-1.ts": busy,
    "lib/beta-2.ts": busy,
    "lib/helper.ts": "",
    ...Object.fromEntries(fillers.map((path) => [path, ""])),
  };
  const docs = [
    { name: "alpha", title: "alpha", text: "`lib/alpha.ts`" },
    { name: "beta", title: "beta", text: "`lib/beta-1.ts` `lib/beta-2.ts`" },
  ];
  const areas = assignAreas(Object.keys(sources), docs, graphOf(sources));
  const helper = ownerOf(areas, "lib/helper.ts");
  assert.equal(helper.doc, "alpha");
  assert.equal(helper.files.find((file) => file.path === "lib/helper.ts").inferred, true);
});

test("a neighbour that touches more than 25 files is not evidence", () => {
  const fillers = Array.from({ length: 25 }, (_, index) => `lib/filler-${index}.ts`);
  const sources = {
    "lib/hub.ts": `import "./helper"; ${fillers.map((path) => `import "./${path.slice(4)}";`).join(" ")}`,
    "lib/helper.ts": "",
    ...Object.fromEntries(fillers.map((path) => [path, ""])),
  };
  const areas = assignAreas(Object.keys(sources), [{ name: "d", title: "d", text: "`lib/hub.ts`" }], graphOf(sources));
  assert.equal(ownerOf(areas, "lib/helper.ts").doc, undefined);
});

test("files named by no doc stay out of docs when their neighbours split evenly or name nothing", () => {
  const sources = { "lib/x.ts": 'import "./y"; import "./z";', "lib/y.ts": "", "lib/z.ts": "", "lib/lone.ts": "" };
  const docs = [{ name: "d1", title: "d1", text: "`lib/y.ts`" }, { name: "d2", title: "d2", text: "`lib/z.ts`" }];
  const areas = assignAreas(Object.keys(sources), docs, graphOf(sources));
  assert.equal(ownerOf(areas, "lib/x.ts").doc, undefined);
  assert.equal(ownerOf(areas, "lib/lone.ts").doc, undefined);
});

test("a guess never feeds another guess", () => {
  const sources = { "lib/named.ts": 'import "./first";', "lib/first.ts": 'import "./second";', "lib/second.ts": "" };
  const docs = [{ name: "d", title: "d", text: "`lib/named.ts`" }];
  const areas = assignAreas(Object.keys(sources), docs, graphOf(sources));
  assert.equal(ownerOf(areas, "lib/first.ts").doc, "d");
  assert.equal(ownerOf(areas, "lib/second.ts").doc, undefined);
});
