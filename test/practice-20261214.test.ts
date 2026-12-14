// お試し戦闘(2026-12-14 16:4x)で見た腐朽の贈り物の数字
import { test } from "node:test";
import assert from "node:assert/strict";
import { newGame, step, pack, AK, gu, su, gs, ss, S, U, cardId, CARDS, type GameState } from "../src/engine/index.ts";
import { POISON_DECK } from "../src/verify/teams.ts";

const NIM = 1; // ニムフィーア
function setup(mod: (g: GameState) => void) {
  const g = newGame([POISON_DECK, POISON_DECK], 3, 0);
  step(g, pack(AK.Mulligan, 0)); step(g, pack(AK.Mulligan, 0));
  for (let u = 0; u < 8; u++) { su(g, u, U.Shield, 0); for (let s = 0; s < S.NUM; s++) ss(g, u, s as S, 0); su(g, u, U.MaxHp, 100); su(g, u, U.Hp, 90); }
  su(g, 4, U.Hp, 95); // 最も高い敵
  su(g, NIM, U.FateDefId, cardId("腐朽の贈り物"));
  mod(g);
  step(g, pack(AK.EndTurn));
  return { lost: 95 - gu(g, 4, U.Hp), poison: gs(g, 4, S.Poison) };
}
test("腐朽の贈り物:力は乗る・強化は乗る・特効減少は乗らない(お試し戦闘 16:41〜16:42)", () => {
  assert.deepEqual(setup(() => {}), { lost: 4, poison: 4 });
  assert.deepEqual(setup((g) => ss(g, NIM, S.Strength, 1)), { lost: 5, poison: 5 });
  assert.deepEqual(setup((g) => { ss(g, NIM, S.Strength, 1); ss(g, NIM, S.Empower, 1); }), { lost: 7, poison: 7 });
  assert.deepEqual(setup((g) => { ss(g, NIM, S.Strength, 1); ss(g, NIM, S.SpecialEffDown, 2); }), { lost: 5, poison: 5 });
  void CARDS;
});
