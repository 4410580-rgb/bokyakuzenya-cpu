// 実機の検証 v2(2026-12-14 11:06〜11:48)の回帰テスト。数字は Project の claude/検証結果.md「★ v2 の結果」
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newGame, hit, gu, su, ss, gs, U, S, SourceKind, cardId, makeCard, step, pack, AK, splitDamage, checkWin,
  type GameState, type Ctx,
} from "../src/engine/index.ts";
import { calcDamage, attackSide } from "../src/engine/rules/formulas.ts";
import { PROTO_TEAMS } from "../src/verify/teams.ts";

function fresh(): GameState {
  const g = newGame([PROTO_TEAMS[2], PROTO_TEAMS[0]], 7, 0);
  for (let u = 0; u < 8; u++) {
    su(g, u, U.Shield, 0); su(g, u, U.Hp, 200); su(g, u, U.MaxHp, 200);
    for (let s = 0; s < S.NUM; s++) ss(g, u, s, 0);
  }
  return g;
}
const ME = 1;
const base = { strength: 0, effPts: 0, upPct: 0, downEffPts: 0, empower: false, weaken: false, chargePts: 0, vulnerable: false, sturdy: false, weakPoint: false, confusionPct: 0, extraMulPct: 100 };

test("A1⑤ 切り上げは2回:基礎5・強化で表示7、軟化でダメージ9", () => {
  assert.equal(attackSide({ ...base, base: 5, empower: true }), 7);
  assert.equal(calcDamage({ ...base, base: 5, empower: true, vulnerable: true }), 9);
});

test("A1④ キャティグラ戦:表示15×弱点→23、表示16×軟化×弱点→30", () => {
  assert.equal(calcDamage({ ...base, base: 15, weakPoint: true }), 23);
  assert.equal(calcDamage({ ...base, base: 16, vulnerable: true, weakPoint: true }), 30);
});

test("A1② 特効3・落日5%・成長5%の「攻撃」10 → 15(特効と落日・成長は別の倍率)", () => {
  assert.equal(attackSide({ ...base, base: 10, effPts: 3 }), 13);
  assert.equal(attackSide({ ...base, base: 10, effPts: 3, upPct: 10 }), 15);
});

test("A1⑥ 私的な休息:特効3・基礎5の全体で、先頭14・他7(2倍は切り上げの後・最初の1体だけ)", () => {
  const g = fresh();
  ss(g, ME, S.SpecialEff, 3);
  ss(g, ME, S.PrivateRestNext2x, 1);
  const ctx: Ctx = { g, side: 0, self: ME, card: null, src: SourceKind.Skill };
  const hp = [4, 5, 6, 7].map((u) => gu(g, u, U.Hp));
  for (const t of [4, 5, 6, 7]) hit(ctx, t, 5);
  assert.deepEqual([4, 5, 6, 7].map((u, i) => hp[i] - gu(g, u, U.Hp)), [14, 7, 7, 7]);
});

test("A4② キーオーダー(すべてが彼女)には特効が乗らない:42÷4 → 11", () => {
  const g = fresh();
  ss(g, ME, S.SpecialEff, 3);
  const ctx: Ctx = { g, side: 0, self: -1, card: null, src: SourceKind.Other };
  splitDamage(ctx, 42);
  for (const u of [4, 5, 6, 7]) assert.equal(200 - gu(g, u, U.Hp), 11);
});

test("A4② キャラの均等ダメージは合計に特効を掛けてから分ける(仮):52・特効2・3体 → 21", () => {
  const g = fresh();
  su(g, 7, U.Alive, 0);
  ss(g, ME, S.SpecialEff, 2);
  const ctx: Ctx = { g, side: 0, self: ME, card: null, src: SourceKind.Burst };
  splitDamage(ctx, 52);
  for (const u of [4, 5, 6]) assert.equal(200 - gu(g, u, U.Hp), 21);
});

test("D2② 最後の1体どうしが同時に倒れたら手番の側の勝ち", () => {
  const g = fresh();
  for (const u of [0, 1, 2, 3, 4, 5, 6, 7]) su(g, u, U.Alive, 0);
  g.active = 1;
  checkWin(g);
  assert.equal(g.winner, 1);
});

test("N3 自分で付け替えた運命の札は次の山札に戻らない", () => {
  const g = fresh();
  const p = g.players[0];
  for (const key of ["落日", "吸う"]) {
    const c = makeCard(g, cardId(key), -1);
    p.hand.push(c); p.ap = 10;
    step(g, pack(AK.PlayCard, p.hand.length - 1, ME));
  }
  assert.equal(p.returnPool.length, 0);
});
