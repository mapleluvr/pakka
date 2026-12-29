import assert from "node:assert/strict";
import test from "node:test";
import { decodeManifest } from "../src/extensions.ts";

const legacy = {
  api: 1, id: "example", version: "1.0.0", title: "Example",
  facets: { webui: { entry: "index.js", publicDir: "public", api: 1, runtime: "react19-astryx0.7.15" } },
  actions: [], commands: [], interfaces: [],
};
const current = () => ({
  ...legacy,
  facets: { webui: { ...legacy.facets.webui, api: 2 } },
  metadata: { description: "Independent UI", publisher: "Example", source: "@example/plugin", interaction: "A resident icon with reports", capabilities: "Read example reports" },
  entries: [{ id: "reports", title: "Reports", location: "workbench", scope: "app", export: "openReports" }],
  residents: [{ id: "indicator", title: "Reports indicator", scope: "app", export: "Indicator" }],
});
test("UI v2 can publish a resident without a view or Conversation menu", () => {
  const manifest = decodeManifest(current());
  assert.equal(manifest.interfaces.length, 0);
  assert.deepEqual(manifest, current());
  assert.equal(Object.isFrozen(manifest), true);
});
test("new UI metadata and entry targets are checked while v1 remains readable", () => {
  assert.deepEqual(decodeManifest(legacy), legacy);
  const noMetadata = { ...current(), metadata: undefined };
  assert.throws(() => decodeManifest(noMetadata));
  assert.throws(() => decodeManifest({ ...current(), entries: [{ id: "bad", title: "Bad", location: "conversation", scope: "app", export: "run" }] }));
  assert.throws(() => decodeManifest({ ...current(), entries: [{ id: "bad", title: "Bad", location: "workbench", scope: "app", interface: "missing" }] }));
  assert.throws(() => decodeManifest({ ...current(), residents: [...current().residents, ...current().residents] }));
});
