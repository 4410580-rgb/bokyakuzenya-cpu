// 実機の観察・「文章と実際の処理が違うもの」の回帰テスト
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newGame, hit, gu, su, ss, gs, U, S, SourceKind, CARD_BY_KEY, cardId, DK, makeCard, step, pack, AK, revive,
  type GameState, type Ctx,
} from "../src/engine/index.ts";
import { PROTO_TEAMS } from "../src/verify/teams.ts";

function fresh(): GameState {
  const g = newGame([PROTO_TEAMS[2], PROTO_TEAMS[0]], 7, 0); // 自分:アルバ・サルバドル・タヴィ・オレッタ
  for (let u = 0; u < 8; u++) { su(g, u, U.Shield, 0); for (let s = 0; s < S.NUM; s++) ss(g, u, s, 0); }
  return g;
}
const SAL = 1; // サルバドル(slot1)
const ENEMY = 4;

function equip(g: GameState, unit: number, key: string) {
  const c = makeCard(g, cardId(key), -1);
  const p = g.players[0];
  p.hand.push(c);
  p.ap = 10;
  step(g, pack(AK.PlayCard, p.hand.length - 1, unit));
}

function dmg(g: GameState, base: number, src: SourceKind): number {
  const before = gu(g, ENEMY, U.Hp);
  const ctx: Ctx = { g, side: 0, self: SAL, card: null, src };
  hit(ctx, ENEMY, base);
  return before - gu(g, ENEMY, U.Hp);
}

test("観察:落日(5%+成長5%)でサルバドルの数字が 10→11・7→8・12→14", () => {
  const g = fresh();
  equip(g, SAL, "落日");
  assert.equal(gs(g, SAL, S.Growth), 5);
  su(g, ENEMY, U.Hp, 100); su(g, ENEMY, U.MaxHp, 100);
  assert.equal(dmg(g, 10, SourceKind.Attack), 11); // 攻撃
  assert.equal(dmg(g, 7, SourceKind.Skill), 8); // 聖なる骨肉
  assert.equal(dmg(g, 12, SourceKind.Skill), 14); // 審判
});

test("実際の処理:「24」型の麻痺+毒は、麻痺状態なら麻痺も毒も2倍", () => {
  const g = fresh();
  su(g, ENEMY, U.Hp, 100); su(g, ENEMY, U.MaxHp, 100);
  const ctx: Ctx = { g, side: 0, self: -1, card: null, src: SourceKind.Other };
  hit(ctx, ENEMY, 6, { kind: DK.ParalyzePoison });
  assert.equal(gu(g, ENEMY, U.Hp), 94);
  assert.equal(gs(g, ENEMY, S.Poison), 6);
  hit(ctx, ENEMY, 6, { kind: DK.ParalyzePoison });
  assert.equal(gu(g, ENEMY, U.Hp), 82);
  assert.equal(gs(g, ENEMY, S.Poison), 18);
});

test("実際の処理:バリアでダメージは止まるが毒は入る", () => {
  const g = fresh();
  su(g, ENEMY, U.Hp, 100);
  ss(g, ENEMY, S.Barrier, 1);
  const ctx: Ctx = { g, side: 0, self: -1, card: null, src: SourceKind.Other };
  hit(ctx, ENEMY, 8, { kind: DK.Poison });
  assert.equal(gu(g, ENEMY, U.Hp), 100);
  assert.equal(gs(g, ENEMY, S.Barrier), 0);
  assert.equal(gs(g, ENEMY, S.Poison), 8);
});

test("ユーザー確認:完全麻痺は2回目の麻痺で発動し、「攻撃」が幻視に変わる", () => {
  const g = fresh();
  su(g, ENEMY, U.Hp, 100);
  const p1 = g.players[1];
  p1.hand = [makeCard(g, cardId("攻撃"), ENEMY), makeCard(g, cardId("攻撃"), ENEMY), makeCard(g, cardId("攻撃"), 5)];
  const ctx: Ctx = { g, side: 0, self: -1, card: null, src: SourceKind.Other };
  hit(ctx, ENEMY, 1, { kind: DK.Paralyze });
  assert.equal(p1.hand.filter((c) => c.defId === cardId("幻視")).length, 0);
  hit(ctx, ENEMY, 1, { kind: DK.Paralyze });
  assert.equal(p1.hand.filter((c) => c.defId === cardId("幻視")).length, 2);
  assert.equal(p1.hand.filter((c) => c.defId === cardId("攻撃")).length, 1);
});

test("ロータン・コスト0:攻撃は当たった敵に100%、後ろの敵に50%", () => {
  const g = newGame([PROTO_TEAMS[3], PROTO_TEAMS[2]], 3, 0); // 自分:ワンダ・ロータン・…
  for (let u = 0; u < 8; u++) { su(g, u, U.Shield, 0); for (let s = 0; s < S.NUM; s++) ss(g, u, s, 0); }
  const ROTAN = 1;
  ss(g, ROTAN, S.RotanBuff, 1);
  const p = g.players[0];
  p.hand = [makeCard(g, cardId("攻撃"), ROTAN)];
  const hp4 = gu(g, 4, U.Hp), hp5 = gu(g, 5, U.Hp);
  step(g, pack(AK.PlayCard, 0));
  assert.equal(hp4 - gu(g, 4, U.Hp), 10);
  assert.equal(hp5 - gu(g, 5, U.Hp), 5);
  void CARD_BY_KEY;
});

test("実際の処理:腐敗の饗宴は対象が死亡し、ライフを回復・シールドをシールドとして他の味方に分配", () => {
  const g = fresh();
  for (const u of [2, 3]) su(g, u, U.Alive, 0); // 味方は slot0 と サルバドルの2体
  su(g, 0, U.Hp, 50); su(g, 0, U.Shield, 6);
  su(g, SAL, U.MaxHp, 200); su(g, SAL, U.Hp, 100);
  equip(g, 0, "腐敗の饗宴");
  assert.equal(gu(g, 0, U.Alive), 0);
  assert.equal(gu(g, SAL, U.Hp), 150);
  assert.equal(gu(g, SAL, U.Shield), 30);
});

test("実際の処理:腐敗の饗宴を極夜と暁で抵抗すると対象はライフ1・バリア1・シールド0、分配は丸々起きる", () => {
  const g = fresh();
  for (const u of [2, 3]) su(g, u, U.Alive, 0);
  equip(g, 0, "極夜と暁");
  su(g, 0, U.Hp, 50); su(g, 0, U.Shield, 0);
  su(g, SAL, U.MaxHp, 200); su(g, SAL, U.Hp, 100);
  equip(g, 0, "腐敗の饗宴");
  assert.equal(gu(g, 0, U.Alive), 1);
  assert.equal(gu(g, 0, U.Hp), 1);
  assert.equal(gs(g, 0, S.Barrier), 1);
  assert.equal(gu(g, 0, U.Shield), 0);
  assert.equal(gu(g, SAL, U.Hp), 150);
  assert.equal(gu(g, SAL, U.Shield), 24);
});

test("開発者 04:51:旅の荷物は相手の覚醒体も選べ、相手の運命の札を写す", () => {
  const g = fresh();
  su(g, ENEMY, U.FateDefId, cardId("落日"));
  const n = g.players[0].hand.length;
  equip(g, ENEMY, "旅の荷物");
  assert.equal(gu(g, ENEMY, U.FateDefId), cardId("落日")); // 相手の札はそのまま
  assert.equal(g.players[0].hand.length, n + 1);
  assert.equal(g.players[0].hand[n].defId, cardId("落日"));
});

test("実機 2026-12-14:復活すると狂気は死ぬ前のまま、最大ライフは初めの値に戻る", () => {
  const g = fresh();
  su(g, SAL, U.MaxHp, 150); su(g, SAL, U.Madness, 70); su(g, SAL, U.Hp, 5);
  const ctx: Ctx = { g, side: 1, self: -1, card: null, src: SourceKind.Other };
  hit(ctx, SAL, 50);
  assert.equal(gu(g, SAL, U.Alive), 0);
  assert.ok(revive(ctx, SAL, 15));
  // 倒れる一撃の狂気(50×50÷150=17)は入り、その後は死ぬ前のまま(ランク戦の録画 2026-12-14:死んだ自1 52→67)
  assert.equal(gu(g, SAL, U.Madness), 87);
  assert.equal(gu(g, SAL, U.MaxHp), gu(g, SAL, U.InitMaxHp));
  assert.equal(gu(g, SAL, U.Hp), 15);
});

test("実機 2026-12-14:春の詩集は献詩の後、相手の手札へ移る", () => {
  const g = fresh();
  const n1 = g.players[1].hand.length;
  const c = makeCard(g, cardId("春の詩集"), -1);
  g.players[0].hand.push(c);
  step(g, pack(AK.PlayCard, g.players[0].hand.length - 1, 15, 2));
  assert.ok(!g.players[0].hand.includes(c));
  assert.equal(g.players[1].hand.length, n1 + 1);
  assert.equal(g.players[1].hand[n1].usesLeft, 2); // 3回まで
  assert.equal(g.players[1].hand[n1].usedChoices, 1 << 2); // 選んだ献詩は引き継ぐ
});
