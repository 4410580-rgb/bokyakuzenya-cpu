import { test } from "node:test";
import assert from "node:assert/strict";
import { ceilPct, madnessFromDamage } from "../src/engine/rules/formulas.ts";

test("落日+成長1ターン目(+10%)の観察と一致する", () => {
  assert.equal(ceilPct(10, 110), 11);
  assert.equal(ceilPct(7, 110), 8);
  assert.equal(ceilPct(12, 110), 14);
});

test("狂気増加:ceil(dmg/maxHp/2*100)", () => {
  assert.equal(madnessFromDamage(10, 100), 5);
  assert.equal(madnessFromDamage(11, 100), 6);
  assert.equal(madnessFromDamage(500, 100), 100);
});
