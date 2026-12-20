import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerPlugin, validateAnimSpec } from "animspec";
import puppet, { VERSION } from "../src/index.ts";

test("the plugin version matches package.json", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(VERSION, pkg.version);
  assert.equal(puppet.version, pkg.version);
});

test("the plugin registers, and its layers validate only when declared at this version", () => {
  registerPlugin(puppet);
  const layer = { type: "ext:puppet/mesh", asset: "hero" };
  const ok = validateAnimSpec({ plugins: { puppet: { version: VERSION } }, layers: [layer] });
  assert.equal(ok.spec?.layers?.length, 1);
  const wrong = validateAnimSpec({ plugins: { puppet: { version: "9.9.9" } }, layers: [layer] });
  assert.equal(wrong.spec?.layers?.length ?? 0, 0);
  const undeclared = validateAnimSpec({ layers: [layer] });
  assert.equal(undeclared.spec?.layers?.length ?? 0, 0);
});

test("out-of-range params are clamped by the validator", () => {
  registerPlugin(puppet);
  const r = validateAnimSpec({ plugins: { puppet: { version: VERSION } }, layers: [{ type: "ext:puppet/mesh", cols: 999, r0: 720 }] });
  const l = r.spec!.layers![0] as Record<string, unknown>;
  assert.equal(l.cols, 24);
  assert.equal(l.r0, 180);
});
