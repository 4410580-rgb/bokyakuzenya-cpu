// ランク戦の録画(2026-12-14 プレイヤーB戦)の記録と engine の突き合わせ:59手が全部合うこと
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("ランク戦の記録 20261214-ranked1:59手が全部 engine と合う", () => {
  const out = execFileSync("npx", ["tsx", "scripts/replay-check.ts", "data/records/20261214-ranked1/記録.md"], { encoding: "utf8" });
  assert.match(out, /59 手のうち、合わない手 0/);
});
