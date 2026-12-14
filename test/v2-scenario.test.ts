// 実機の検証 v2 の回帰テスト(実際の手番で通す形)。v2.test.ts と別の組み立てで同じ結果を確かめ、遅延治癒の量・臨界点の全体も見る
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newGame, hit, hitAllEnemies, gu, su, ss, gs, U, S, SourceKind, cardId, makeCard, step, pack, AK, CARDS, CardFlag,
  equipFateById, discardWhere, checkWin, DelayedKind,
  type GameState, type Ctx, type Team,
} from "../src/engine/index.ts";
import { attackSide as calcAttackSide, calcDamage, type DamageFactors } from "../src/engine/rules/formulas.ts";
import { PROTO_TEAMS } from "../src/verify/teams.ts";

const MY: Team = { chars: ["ラモンナ", "キャティグラ", "アイギス", "シレスト"], keyOrders: ["すべてが彼女", "春の詩集"], fates: ["落日", "活性", "職責", "臨界点"] };
const RAM = 0, CAT = 1, AEG = 2, SIL = 3;

/** マリガンを済ませて自分(side 0)の1ターン目。状態・シールドは消し、敵はライフ100 */
function started(): GameState {
  const g = newGame([MY, PROTO_TEAMS[1]], 11, 0);
  step(g, pack(AK.Mulligan, 0));
  step(g, pack(AK.Mulligan, 0));
  for (let u = 0; u < 8; u++) { su(g, u, U.Shield, 0); for (let s = 0; s < S.NUM; s++) ss(g, u, s, 0); }
  for (let u = 4; u < 8; u++) { su(g, u, U.MaxHp, 100); su(g, u, U.Hp, 100); }
  g.delayed = [];
  return g;
}
function play(g: GameState, key: string, target = 15, choice = 0) {
  const p = g.players[g.active];
  p.hand.push(makeCard(g, cardId(key), -1));
  p.ap = 10;
  step(g, pack(AK.PlayCard, p.hand.length - 1, target, choice));
}
const lost = (g: GameState, before: number[], u: number) => before[u] - gu(g, u, U.Hp);
const hps = (g: GameState) => Array.from({ length: 8 }, (_, u) => gu(g, u, U.Hp));
const ctxOf = (g: GameState, self: number, src: SourceKind, side: 0 | 1 = 0): Ctx => ({ g, side, self, card: null, src });

const F0: DamageFactors = {
  base: 0, strength: 0, effPts: 0, upPct: 0, downEffPts: 0, empower: false, weaken: false, chargePts: 0,
  vulnerable: false, sturdy: false, weakPoint: false, confusionPct: 0, extraMulPct: 100,
};

test("v2 A1⑤:切り上げは2回(基礎5・強化・軟化で表示7・ダメージ9)", () => {
  assert.equal(calcAttackSide({ ...F0, base: 5, empower: true }), 7);
  assert.equal(calcDamage({ ...F0, base: 5, empower: true, vulnerable: true }), 9);
  // キャティグラ戦の観察もそのまま合う:表示15×弱点→23、表示16×軟化×弱点→30
  assert.equal(calcDamage({ ...F0, base: 10, strength: 1, effPts: 1, upPct: 20, weakPoint: true }), 23);
});

test("v2 A1⑥:私的な休息の2倍は切り上げの後、最初に当たる1体だけ(特効3・基礎5 → 最前列14、他7)", () => {
  const g = started();
  ss(g, CAT, S.SpecialEff, 3);
  ss(g, CAT, S.PrivateRestNext2x, 1);
  const b = hps(g);
  hitAllEnemies(ctxOf(g, CAT, SourceKind.Skill), 5);
  assert.deepEqual([4, 5, 6, 7].map((u) => lost(g, b, u)), [14, 7, 7, 7]);
  assert.equal(gs(g, CAT, S.PrivateRestNext2x), 0);
});

test("v2 A1②:特効と落日・成長は別々に掛ける(特効3・落日を1ターン目に付けて「攻撃」15)", () => {
  const g = started();
  play(g, "落日", CAT);
  assert.equal(gs(g, CAT, S.Growth), 5); // 装備した時から成長5%
  ss(g, CAT, S.SpecialEff, 3);
  const b = hps(g);
  hit(ctxOf(g, CAT, SourceKind.Attack), 4, 10);
  assert.equal(lost(g, b, 4), 15);
  g.round = 4; g.players[0].turnsTaken = 4;
  play(g, "落日", AEG); // 付け直しても、その時のターン数で決まる
  assert.equal(gs(g, AEG, S.Growth), 20);
});

test("v2 A4②:キーオーダー(すべてが彼女)に特効は乗らない。キャラの均等ダメージは合計に特効を掛けてから分ける", () => {
  const g = started();
  for (let u = 0; u < 4; u++) ss(g, u, S.SpecialEff, 3);
  let b = hps(g);
  play(g, "すべてが彼女");
  assert.deepEqual([4, 5, 6, 7].map((u) => lost(g, b, u)), [11, 11, 11, 11]);
  // キャティグラの狂気解放 52・特効2・敵3体:52×1.2÷3=20.8 → 21(1体ずつ切り上げてから掛ける形なら22)
  for (let u = 4; u < 8; u++) su(g, u, U.Hp, 100);
  su(g, 7, U.Alive, 0);
  ss(g, CAT, S.SpecialEff, 2);
  su(g, CAT, U.Madness, 100);
  b = hps(g);
  step(g, pack(AK.Burst, CAT));
  assert.deepEqual([4, 5, 6].map((u) => lost(g, b, u)), [21, 21, 21]);
});

test("v2 C1⑤:ターン開始で死闘の付与と活性の復活は同時。死闘2なら回復20・シールド20がどちらも1", () => {
  const g = started();
  play(g, "活性", AEG);
  hit(ctxOf(g, -1, SourceKind.Other, 1), AEG, 999);
  assert.equal(gu(g, AEG, U.Alive), 0);
  g.round = 8;
  for (let u = 0; u < 8; u++) ss(g, u, S.DeathMatch, 1);
  step(g, pack(AK.EndTurn)); // 相手のターン
  step(g, pack(AK.EndTurn)); // 9ターン目の自分のターン:死闘2 → 復活
  assert.equal(g.round, 9);
  assert.equal(gs(g, AEG, S.DeathMatch), 2);
  assert.equal(gu(g, AEG, U.Alive), 1);
  assert.equal(gu(g, AEG, U.Hp), 1);
  assert.equal(gu(g, AEG, U.Shield), 1);
});

test("v2 D4④:活性で復活を待つキャラだけが残ったら、すぐ負け", () => {
  const g = started();
  play(g, "活性", AEG);
  for (const u of [0, 1, 3, 2]) hit(ctxOf(g, -1, SourceKind.Other, 1), u, 999);
  assert.equal(g.winner, 1);
});

test("v2 D2②:最後の1体どうしが同時に倒れたら、手番の側の勝ち", () => {
  const g = started();
  for (let u = 0; u < 8; u++) su(g, u, U.Alive, 0);
  checkWin(g);
  assert.equal(g.winner, 0);
});

test("v2 D4④:シレストの狂気解放は、倒れた味方をライフ1で復活+遅延25、生きている味方は遅延25だけ(量は付いた時の死闘)", () => {
  const g = started();
  hit(ctxOf(g, -1, SourceKind.Other, 1), CAT, 999);
  for (let u = 0; u < 8; u++) ss(g, u, S.DeathMatch, 1);
  su(g, SIL, U.Madness, 100);
  step(g, pack(AK.Burst, SIL));
  assert.equal(gu(g, CAT, U.Alive), 1);
  assert.equal(gu(g, CAT, U.Hp), 1);
  const heals = g.delayed.filter((d) => d.kind === DelayedKind.Heal);
  assert.deepEqual(heals.map((d) => d.targetUnit).sort(), [0, 1, 2, 3]);
  assert.ok(heals.every((d) => d.value === 13)); // 25 × 死闘1(50%減)= 12.5 → 13
  // 発動の時に死闘が増えていても、量は変わらない
  for (let u = 0; u < 8; u++) ss(g, u, S.DeathMatch, 2);
  su(g, RAM, U.Hp, 50);
  step(g, pack(AK.EndTurn));
  step(g, pack(AK.EndTurn));
  assert.equal(gu(g, RAM, U.Hp), 63);
});

test("v2 F3④:職責で虚無の味方に配った25は余りにならず消える", () => {
  const g = started();
  su(g, RAM, U.Madness, 100); su(g, CAT, U.Madness, 100);
  su(g, SIL, U.Madness, 50); ss(g, SIL, S.Void, 1);
  su(g, AEG, U.Madness, 0);
  CARDS[cardId("職責")].fate!.afterBurst!(ctxOf(g, AEG, SourceKind.Burst), AEG);
  assert.equal(gu(g, SIL, U.Madness), 50);
  assert.equal(gu(g, AEG, U.Madness), 25); // 余り50(100の2体)の半分。虚無の分を数えると38
});

test("v2 N3:外れた運命の札が次の山札に戻るのは、登録した札が一発の銃声で飛ばされた時だけ", () => {
  const g = started();
  const p = g.players[0];
  const take = (key: string) => {
    let i = p.deck.findIndex((c) => CARDS[c.origDefId].key === key);
    if (i >= 0) { const [c] = p.deck.splice(i, 1); p.hand.push(c); }
    i = p.hand.findIndex((c) => CARDS[c.origDefId].key === key);
    assert.ok(i >= 0 && p.hand[i].flags & CardFlag.Registered);
    p.ap = 10;
    step(g, pack(AK.PlayCard, i, CAT));
  };
  take("落日");
  assert.equal(gu(g, CAT, U.FateRegistered), 1);
  take("活性"); // 自分で付け替え:落日は戻らない
  assert.equal(p.returnPool.length, 0);
  equipFateById(ctxOf(g, -1, SourceKind.Other, 1), cardId("吸う"), CAT, true); // 一発の銃声:登録した活性は戻る
  assert.deepEqual(p.returnPool.map((c) => CARDS[c.defId].key), ["活性"]);
  assert.ok(p.returnPool[0].flags & CardFlag.Registered);
  equipFateById(ctxOf(g, -1, SourceKind.Other, 1), cardId("狂乱"), CAT, true); // 一発の銃声で付いた札(登録していない)は戻らない
  assert.equal(p.returnPool.length, 1);
});

function mockInHand(g: GameState) {
  const c = makeCard(g, cardId("模擬演繹"), RAM);
  c.defId = cardId("キャティグラ/2②"); c.owner = CAT; // キャティグラのスキルの形
  g.players[0].hand.push(c);
  return c;
}
const hasMock = (g: GameState) => g.players[0].hand.some((c) => CARDS[c.origDefId].key === "模擬演繹");

test("v2 N4:模擬演繹は、相手のターンにラモンナが死ぬと幻視になる", () => {
  const g = started();
  mockInHand(g);
  g.active = 1;
  hit(ctxOf(g, -1, SourceKind.Other, 1), RAM, 999);
  assert.ok(!hasMock(g));
});

test("v2 N4:元の味方が死んでも幻視になる(1つ前のスキルに戻らない)", () => {
  const g = started();
  mockInHand(g);
  hit(ctxOf(g, -1, SourceKind.Other, 1), CAT, 999);
  assert.ok(!hasMock(g));
});

test("v2 N4:自分のターン中にラモンナが毒で死んだ時だけ、模擬演繹は残る", () => {
  const g = started();
  mockInHand(g);
  ss(g, RAM, S.Poison, 999);
  step(g, pack(AK.EndTurn));
  assert.equal(gu(g, RAM, U.Alive), 0);
  assert.ok(hasMock(g));
});

test("v2 B2:暴食・虚無に堕ちた人形は「攻撃」以外のダメージスキルでも反応する", () => {
  const g = started();
  su(g, 4, U.FateDefId, cardId("暴食"));
  su(g, 5, U.FateDefId, cardId("虚無に堕ちた人形"));
  hit(ctxOf(g, CAT, SourceKind.Skill), 4, 5);
  hit(ctxOf(g, AEG, SourceKind.Burst), 5, 5);
  assert.equal(gs(g, 4, S.Charge), 1);
  assert.equal(gs(g, AEG, S.Void), 1);
});

test("v2 N1:臨界点の軟化はバリアでも付き、堅固と相殺し、「攻撃」扱いの全体なら全員に付く", () => {
  const g = started();
  su(g, CAT, U.FateDefId, cardId("臨界点"));
  ss(g, 5, S.Barrier, 1);
  ss(g, 6, S.Sturdy, 1);
  const b = hps(g);
  hitAllEnemies(ctxOf(g, CAT, SourceKind.Attack | SourceKind.Skill), 10);
  assert.equal(lost(g, b, 4), 13);
  assert.equal(gs(g, 4, S.Vulnerable), 1);
  assert.equal(lost(g, b, 5), 0);
  assert.equal(gs(g, 5, S.Vulnerable), 1);
  assert.equal(lost(g, b, 6), 10);
  assert.equal(gs(g, 6, S.Vulnerable) + gs(g, 6, S.Sturdy), 0);
});

test("v2 N2:一度使った春の詩集は捨てられたら消える(使っていない登録の物は次の山札へ)", () => {
  const g = started();
  const p = g.players[0];
  const used = makeCard(g, cardId("春の詩集"), -1); used.usedChoices = 1; used.usesLeft = 2;
  used.flags |= CardFlag.Registered;
  const fresh = makeCard(g, cardId("春の詩集"), -1); fresh.flags |= CardFlag.Registered;
  p.hand = [used, fresh];
  discardWhere(ctxOf(g, -1, SourceKind.Other), 0, () => true);
  assert.deepEqual(p.returnPool, [fresh]);
});
