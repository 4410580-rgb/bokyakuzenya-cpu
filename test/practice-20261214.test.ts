// お試し戦闘(2026-12-14 16:4x)で見た腐朽の贈り物の数字
import { test } from "node:test";
import assert from "node:assert/strict";
import { newGame, step, pack, AK, gu, su, gs, ss, S, U, cardId, CARDS, makeCard, type GameState } from "../src/engine/index.ts";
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

test("安息の口づけの超過:強化は連鎖のたびに掛かる・特効は掛からない(お試し戦闘 16:43〜16:45)", () => {
  // サルバドル(特効3)が「攻撃」で前の敵を倒す。敵のライフ 11・19・20・70
  const run = (empower: boolean, hps: number[]) => {
    const g = newGame([POISON_DECK, POISON_DECK], 5, 0);
    step(g, pack(AK.Mulligan, 0)); step(g, pack(AK.Mulligan, 0));
    for (let u = 0; u < 8; u++) { su(g, u, U.Shield, 0); for (let s = 0; s < S.NUM; s++) ss(g, u, s as S, 0); }
    hps.forEach((h, i) => { su(g, 4 + i, U.MaxHp, 100); su(g, 4 + i, U.Hp, h); });
    const SAL = 3;
    su(g, SAL, U.FateDefId, cardId("安息の口づけ"));
    ss(g, SAL, S.SpecialEff, 3);
    if (empower) { ss(g, SAL, S.Empower, 1); ss(g, SAL, S.Charge, 3); } // 神の御業:強化と蓄力3 → 「攻撃」41
    const p = g.players[0];
    p.hand = [makeCard(g, cardId("攻撃"), SAL)];
    step(g, pack(AK.PlayCard, 0));
    return [4, 5, 6, 7].map((u) => gu(g, u, U.Hp));
  };
  assert.deepEqual(run(false, [8, 38, 27, 74]), [0, 33, 27, 74]); // 13 で残り8 → 後ろへ5
  assert.deepEqual(run(true, [11, 19, 20, 70]).slice(0, 3), [0, 0, 0]); // 41 → 38 → 24 で3体とも倒れる
});

test("回帰の扉を越え:戻った味方の最大ライフは死ぬ前の最大ライフ−20(お試し戦闘 16:50)", () => {
  const g = newGame([POISON_DECK, POISON_DECK], 7, 0);
  step(g, pack(AK.Mulligan, 0)); step(g, pack(AK.Mulligan, 0));
  const A = 1;
  su(g, A, U.MaxHp, 130); su(g, A, U.Hp, 100); su(g, A, U.PrevTurnHp, 100);
  su(g, A, U.Alive, 0); su(g, A, U.Hp, 0); // 死んだ(最大ライフは130のまま)
  const p = g.players[0];
  p.hand = [makeCard(g, cardId("回帰の扉を越え"), -1)];
  step(g, pack(AK.PlayCard, 0));
  assert.equal(gu(g, A, U.Alive), 1);
  assert.equal(gu(g, A, U.MaxHp), 110);
  assert.equal(gu(g, A, U.Hp), 100);
});

test("安息の口づけの超過・腐朽の贈り物に、後ろの敵の反撃が装備者へ返る(お試し戦闘 17:00)", () => {
  const g = newGame([POISON_DECK, POISON_DECK], 9, 0);
  step(g, pack(AK.Mulligan, 0)); step(g, pack(AK.Mulligan, 0));
  for (let u = 0; u < 8; u++) { su(g, u, U.Shield, 0); for (let s = 0; s < S.NUM; s++) ss(g, u, s as S, 0); su(g, u, U.MaxHp, 100); su(g, u, U.Hp, 100); }
  const SAL = 3;
  su(g, SAL, U.Hp, 97);
  su(g, SAL, U.FateDefId, cardId("安息の口づけ")); ss(g, SAL, S.SpecialEff, 3);
  su(g, 4, U.Hp, 9); ss(g, 5, S.Counter, 8);
  g.players[0].hand = [makeCard(g, cardId("攻撃"), SAL)];
  step(g, pack(AK.PlayCard, 0));
  assert.equal(gu(g, 4, U.Alive), 0);
  assert.equal(gu(g, 5, U.Hp), 96); // 13 で残り9 → 後ろへ4
  assert.equal(gu(g, SAL, U.Hp), 89); // 反撃8 が返る
});

test("腐朽の贈り物にも反撃が返る(お試し戦闘 17:00)", () => {
  const g = newGame([POISON_DECK, POISON_DECK], 11, 0);
  step(g, pack(AK.Mulligan, 0)); step(g, pack(AK.Mulligan, 0));
  for (let u = 0; u < 8; u++) { su(g, u, U.Shield, 0); for (let s = 0; s < S.NUM; s++) ss(g, u, s as S, 0); su(g, u, U.MaxHp, 100); su(g, u, U.Hp, 90); }
  su(g, 6, U.Hp, 100); ss(g, 6, S.Counter, 8);
  su(g, NIM, U.FateDefId, cardId("腐朽の贈り物"));
  step(g, pack(AK.EndTurn));
  assert.equal(gu(g, 6, U.Hp), 96);
  assert.equal(gu(g, NIM, U.Hp), 82); // 反撃8
});

test("毒の数はバリアがあっても無くても同じ(開発者 17:02)", () => {
  const poisonOn = (barrier: boolean) => {
    const g = newGame([POISON_DECK, POISON_DECK], 13, 0);
    step(g, pack(AK.Mulligan, 0)); step(g, pack(AK.Mulligan, 0));
    for (let u = 0; u < 8; u++) { su(g, u, U.Shield, 0); for (let s = 0; s < S.NUM; s++) ss(g, u, s as S, 0); su(g, u, U.MaxHp, 100); su(g, u, U.Hp, 100); }
    if (barrier) ss(g, 4, S.Barrier, 1);
    ss(g, NIM, S.SpecialEff, 2); // 海洋毒素 8×1.2 → 10
    g.players[0].hand = [makeCard(g, cardId("ニムフィーア/2"), NIM)];
    step(g, pack(AK.PlayCard, 0, 4));
    return gs(g, 4, S.Poison);
  };
  assert.equal(poisonOn(false), 10);
  assert.equal(poisonOn(true), 10);
});
