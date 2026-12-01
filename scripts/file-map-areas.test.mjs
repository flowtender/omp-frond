import assert from "node:assert/strict";
import test from "node:test";
import { assignAreas, clusterFiles } from "./file-map-areas.mjs";

const doc = (name, text) => ({ name, title: name, text });
const ownerOf = (areas, path) => areas.find((area) => area.files.some((file) => file.path === path));

test("the doc that names a path most often owns the file, and the others are listed as also naming it", () => {
  const areas = assignAreas(["lib/a.ts"], [
    doc("one", "See [a](../../lib/a.ts)."),
    doc("two", "`lib/a.ts` and again `lib/a.ts`."),
  ]);
  assert.equal(areas.length, 1);
  assert.equal(areas[0].doc, "two");
  assert.deepEqual(areas[0].files, [{ path: "lib/a.ts", also: ["one"] }]);
});

test("a doc owns a file by its bare name only when no other file has that name, and a longer path never counts", () => {
  const files = ["lib/unique.ts", "lib/twin.ts", "components/twin.ts", "lib/deep/nested.ts"];
  const areas = assignAreas(files, [doc("d", "`unique.ts` and `twin.ts` and `lib/other/nested.ts`.")]);
  assert.equal(ownerOf(areas, "lib/unique.ts").doc, "d");
  assert.equal(ownerOf(areas, "lib/twin.ts").doc, undefined);
  assert.equal(ownerOf(areas, "lib/deep/nested.ts").doc, undefined);
});

test("a path that continues past the name does not count as naming the file", () => {
  const areas = assignAreas(["lib/a.ts"], [doc("d", "`lib/a.tsx` and `lib/a.ts-old`.")]);
  assert.equal(areas[0].doc, undefined);
});

test("files that share a prefix form a cluster, and small groups join the directory's other group", () => {
  const clusters = clusterFiles([
    "lib/model-a.ts", "lib/model-b.ts", "lib/model-c.ts", "lib/lonely.ts", "lib/other-one.ts",
    "components/ModelA.tsx", "components/ModelB.tsx", "components/ModelC.tsx",
    "hooks/useSessionA.ts", "hooks/useSessionB.ts", "hooks/useSessionC.ts",
  ]);
  assert.deepEqual([...clusters.keys()].sort(), [
    "components: Model*", "hooks: useSession*", "lib: model-*", "lib: other",
  ]);
  assert.deepEqual(clusters.get("lib: other"), ["lib/lonely.ts", "lib/other-one.ts"]);
});

test("route files cluster by the first segment under api, and nested directories by their own path", () => {
  const clusters = clusterFiles([
    "worker/api/auth/login/route.ts", "worker/api/auth/logout/route.ts", "worker/api/auth/status/route.ts",
    "worker/api/ping/route.ts",
    "lib/i18n/a.ts", "lib/i18n/b.ts", "lib/i18n/c.ts",
  ]);
  assert.deepEqual([...clusters.keys()].sort(), ["lib/i18n", "worker/api/auth", "worker/api: other"]);
});
