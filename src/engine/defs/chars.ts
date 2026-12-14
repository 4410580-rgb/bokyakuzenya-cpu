// キャラ(Phase 1 の試作10体)。効果文は docs/カードデータ.md
import { S, U, DelayedKind, type Ctx, type CardInst } from "../types.ts";
import { card, char, cardId, CARDS, CHAR_LIST } from "../registry.ts";
import {
  hit, hitRandom, hitAllEnemies, frontOf, enemySide, gainMadness, draw, applyStatus, gs, gu, su, ss, alive,
  livingOf, heal, addShield, loseLife, rand, DK, addDelayed, registerDelayed, gainCard, extremeOf, cleanse,
  unitsOf, revive, deadCount, sideOf, makeCard, discardWhere, takeHistory, healFlat, healExact, addShieldFlat,
} from "../core.ts";
import { atkOpts } from "./common.ts";

const selfShield = (ctx: Ctx) => gu(ctx.g, ctx.self, U.Shield);

// ===== 守護 =====
card({
  key: "心眼の一撃", name: "心眼の一撃", kind: "skill", derived: true, asAttack: true, cost: 1, target: "none",
  play(ctx) {
    const t = extremeOf(ctx.g, enemySide(ctx.side), true);
    if (t < 0) return;
    const r = hit(ctx, t, 8, atkOpts(ctx));
    addShieldFlat(ctx.g, ctx.self, r.dealt); // 同量:バリアで止まれば0(Neon E0 M4)
  },
});
card({ key: "アルバ/1", name: "戦地の守護", kind: "skill", cost: 1, target: "none",
  play(ctx) { applyStatus(ctx.g, ctx.self, S.Taunt, 1); for (let i = 0; i < 3; i++) gainCard(ctx.g, ctx.side, cardId("心眼の一撃"), ctx.self); } });
card({ key: "アルバ/2", name: "防御モード", kind: "skill", cost: 2, target: "none",
  play(ctx) { addShield(ctx, ctx.self, 16); applyStatus(ctx.g, ctx.self, S.Charge, 2); } });
card({ key: "アルバ/3", name: "正義の裁き", kind: "skill", asAttack: true, cost: 3, target: "enemy",
  play(ctx, a) { hit(ctx, a.target, 12, atkOpts(ctx)); su(ctx.g, ctx.self, U.Shield, selfShield(ctx) * 2); } });
char({ key: "アルバ", name: "アルバ", attr: "守護", hp: 117, skills: ["アルバ/1", "アルバ/2", "アルバ/3"],
  burst: { target: "none", play(ctx) {
    const n = 5 + Math.floor(selfShield(ctx) / 10);
    for (const t of livingOf(ctx.g, enemySide(ctx.side))) { hit(ctx, t, n); applyStatus(ctx.g, t, S.Slow, 1); }
  } } });

card({ key: "ワンダ/0", name: "不死者の壁", kind: "skill", cost: 0, target: "none",
  play(ctx) { applyStatus(ctx.g, ctx.self, S.Barrier, 1); applyStatus(ctx.g, ctx.self, S.Counter, 3); } });
card({ key: "ワンダ/2", name: "迷夢の導き", kind: "skill", cost: 2, target: "none",
  play(ctx) { applyStatus(ctx.g, ctx.self, S.Taunt, 1); applyStatus(ctx.g, ctx.self, S.Counter, 6 + 2 * gs(ctx.g, ctx.self, S.Barrier)); } });
card({ key: "ワンダ/3", name: "脊椎針", kind: "skill", cost: 3, phantom: true, target: "enemy",
  play(ctx, a) { hit(ctx, a.target, 7); } });
char({ key: "ワンダ", name: "ワンダ", attr: "守護", hp: 125, skills: ["ワンダ/0", "ワンダ/2", "ワンダ/3"],
  burst: { target: "none", play(ctx) { hitRandom(ctx, 12, 3); applyStatus(ctx.g, ctx.self, S.Barrier, 2); } } });

// ===== 闘争 =====
card({ key: "ロータン/0", name: "ロータン0", kind: "skill", cost: 0, target: "none",
  play(ctx) { ss(ctx.g, ctx.self, S.RotanBuff, 1); } });
card({ key: "ロータン/2", name: "連鎖する剣技", kind: "skill", cost: 2, target: "enemy",
  play(ctx, a) {
    const r = hit(ctx, a.target, 18, { flat: ctx.card?.bonusDmg ?? 0 });
    if (r.kills > 0) {
      const c = gainCard(ctx.g, ctx.side, cardId("ロータン/2"), ctx.self);
      if (c) c.bonusDmg = (ctx.card?.bonusDmg ?? 0) + 9;
    }
  } });
card({ key: "ロータン/3", name: "ロータン3", kind: "skill", cost: 3, target: "none",
  play(ctx) { applyStatus(ctx.g, ctx.self, S.Charge, 5); } });
char({ key: "ロータン", name: "ロータン", attr: "闘争", hp: 104, skills: ["ロータン/0", "ロータン/2", "ロータン/3"],
  burst: { target: "none", play(ctx) { for (let i = 0; i < 2; i++) gainCard(ctx.g, ctx.side, cardId("攻撃"), ctx.self); } } });

card({ key: "サルバドル/2①", name: "懲悪", kind: "skill", cost: 2, target: "none",
  play(ctx) {
    const b = gs(ctx.g, ctx.self, S.Barrier);
    ss(ctx.g, ctx.self, S.Barrier, 0);
    hitRandom(ctx, 10 + 4 * b, 2);
  } });
card({ key: "サルバドル/2②", name: "聖なる骨肉", kind: "skill", cost: 2, uses: 3, prepare: 1, target: "none",
  play(ctx) { hitRandom(ctx, 7, 2); applyStatus(ctx.g, ctx.self, S.Barrier, 1); } });
card({ key: "サルバドル/3", name: "審判", kind: "skill", cost: 3, target: "enemy",
  play(ctx, a) {
    cleanse(null, ctx.g, a.target, "buff");
    const b = gs(ctx.g, ctx.self, S.Barrier);
    ss(ctx.g, ctx.self, S.Barrier, 0);
    hit(ctx, a.target, 12 + 6 * b);
  } });
char({ key: "サルバドル", name: "サルバドル", attr: "闘争", hp: 120, skills: ["サルバドル/2①", "サルバドル/2②", "サルバドル/3"],
  burst: { target: "none", play(ctx) { hitRandom(ctx, 25, 2); } } });

// ===== 知恵 =====
function setCostZero(c: CardInst | null) {
  if (!c) return;
  const d = CARDS[c.defId];
  if (typeof d.cost === "number") c.costMod = -d.cost;
}
card({ key: "環行・ラモンナ/2①", name: "現実模倣", kind: "skill", cost: 2, target: "none",
  play(ctx) {
    const g = ctx.g;
    const pool: number[] = [];
    for (const u of unitsOf(enemySide(ctx.side))) if (alive(g, u)) for (const k of CHAR_LIST[g.charIds[u]].skills) pool.push(cardId(k));
    const opts: number[] = [];
    for (let i = 0; i < 3 && pool.length; i++) opts.push(pool.splice(rand(g, pool.length), 1)[0]);
    if (opts.length) g.pending = { kind: "pickAddToHand", side: ctx.side, sourceUnit: ctx.self, options: opts, costZero: true };
  } });
card({ key: "環行・ラモンナ/2②", name: "環行軌跡", kind: "skill", asAttack: true, cost: 2, target: "enemy",
  play(ctx, a) { hit(ctx, a.target, 10, atkOpts(ctx)); applyStatus(ctx.g, ctx.self, S.Barrier, 1); } });
card({ key: "環行・ラモンナ/3", name: "環行・ラモンナ3", kind: "skill", cost: 3, target: "none",
  play(ctx) {
    gainMadness(ctx.g, ctx.self, 30);
    for (const u of livingOf(ctx.g, ctx.side)) if (u !== ctx.self) gainMadness(ctx.g, u, 10);
  } });
char({ key: "環行・ラモンナ", name: "環行・ラモンナ", attr: "知恵", hp: 106,
  skills: ["環行・ラモンナ/2①", "環行・ラモンナ/2②", "環行・ラモンナ/3"],
  burst: { target: "none", play(ctx) {
    // 実際の処理:スキルの履歴を新しい方から2枚ずつ、まだ取っていないものをさかのぼる
    for (const id of takeHistory(ctx.g, ctx.side, 2, 1)) setCostZero(gainCard(ctx.g, ctx.side, id, ctx.self));
  } } });

const DELAY_EMPOWER = registerDelayed((ctx, d) => { applyStatus(ctx.g, d.targetUnit, S.Empower, 1); });
const DELAY_MADNESS = registerDelayed((ctx, d) => { gainMadness(ctx.g, d.targetUnit, d.value); });
card({ key: "タヴィ/2", name: "時の狭間へ", kind: "skill", cost: 2, target: "none",
  play(ctx) { for (const u of livingOf(ctx.g, ctx.side)) applyStatus(ctx.g, u, S.Barrier, 1); } });
card({ key: "タヴィ/5", name: "全一継承", kind: "skill", cost: 5, target: "ally",
  play(ctx, a) {
    // 強化と遅延狂気は別にする(虚無で消えるのは狂気だけ)
    addDelayed(ctx.g, { side: ctx.side, kind: DelayedKind.Other, sourceUnit: ctx.self, targetUnit: a.target, effectId: DELAY_EMPOWER, value: 0 });
    addDelayed(ctx.g, { side: ctx.side, kind: DelayedKind.Madness, sourceUnit: ctx.self, targetUnit: a.target, effectId: DELAY_MADNESS, value: 100 });
  } });
card({ key: "タヴィ/3", name: "超越と回帰", kind: "skill", cost: 3, target: "any",
  play(ctx, a) {
    const g = ctx.g, t = a.target;
    su(g, t, U.Hp, Math.max(1, Math.min(gu(g, t, U.MaxHp), gu(g, t, U.PrevTurnHp))));
    su(g, t, U.Shield, gu(g, t, U.PrevTurnShield));
    applyStatus(g, t, S.Weaken, 1);
    applyStatus(g, t, S.Vulnerable, 1);
  } });
char({ key: "タヴィ", name: "タヴィ", attr: "知恵", hp: 102, skills: ["タヴィ/2", "タヴィ/5", "タヴィ/3"],
  burst: { target: "none", play(ctx) {
    for (const t of livingOf(ctx.g, enemySide(ctx.side))) { hit(ctx, t, 10); applyStatus(ctx.g, t, S.MadnessSeal, 25); }
  } } });

// ===== 凶星 =====
card({ key: "疫病鼠", name: "疫病鼠", kind: "skill", derived: true, cost: 0, target: "none",
  play(ctx) { const t = extremeOf(ctx.g, enemySide(ctx.side), true); if (t >= 0) hit(ctx, t, 6, { kind: DK.Poison }); } });
card({ key: "帯電鼠", name: "帯電鼠", kind: "skill", derived: true, cost: 0, target: "none",
  play(ctx) { const t = extremeOf(ctx.g, enemySide(ctx.side), false); if (t >= 0) hit(ctx, t, 4, { kind: DK.Paralyze }); } });
card({ key: "痴呆鼠", name: "痴呆鼠", kind: "skill", derived: true, cost: 0, target: "none",
  play(ctx) { hitRandom(ctx, 4, 3); } });
const RATS = ["疫病鼠", "帯電鼠", "痴呆鼠"];
card({ key: "ジェンキン/3①", name: "三つ刃の棘", kind: "skill", cost: 3, target: "enemy",
  play(ctx, a) {
    const r = hit(ctx, a.target, 8, { kind: DK.ParalyzePoison });
    void r;
    if (alive(ctx.g, a.target)) applyStatus(ctx.g, a.target, S.Bleed, 8);
  } });
card({ key: "ジェンキン/3②", name: "街頭の仲間", kind: "skill", cost: 3, choices: 3, choiceLabels: ["疫病鼠×3", "帯電鼠×3", "痴呆鼠×3"], target: "none",
  play(ctx, a) { for (let i = 0; i < 3; i++) gainCard(ctx.g, ctx.side, cardId(RATS[a.choice]), ctx.self); } });
card({ key: "ジェンキン/3③", name: "鼠たちの王", kind: "skill", cost: 3, prepare: 1, target: "none",
  play(ctx) { addDelayed(ctx.g, { side: ctx.side, kind: DelayedKind.Madness, sourceUnit: ctx.self, targetUnit: ctx.self, effectId: DELAY_MADNESS, value: 100 }); } });
char({ key: "ジェンキン", name: "ジェンキン", attr: "凶星", hp: 87, skills: ["ジェンキン/3①", "ジェンキン/3②", "ジェンキン/3③"],
  burst: { target: "none", play(ctx) {
    // 他の覚醒体の手札(自分の手札のうちジェンキン以外のカード)を捨て、同数+3枚の鼠(仮決め・ミューズ確認)
    // 捨てるのは他の味方のデッキの5枚に当たるカードだけ(運命の札・キーオーダー・派生・写したカードは捨てない。実機 2026-12-14 E1)
    const g = ctx.g, atk = cardId("攻撃");
    const n = discardWhere(ctx, ctx.side, (c) => c.owner >= 0 && c.owner !== ctx.self && (c.origDefId === atk || CHAR_LIST[g.charIds[c.owner]].skills.map(cardId).includes(c.origDefId)));
    for (let i = 0; i < n + 3; i++) gainCard(ctx.g, ctx.side, cardId(RATS[rand(ctx.g, 3)]), ctx.self);
    applyStatus(ctx.g, ctx.self, S.Strength, 1);
  } } });

card({ key: "オレッタ/0", name: "揺蕩うクラゲ", kind: "skill", cost: 0, target: "enemy",
  play(ctx, a) { applyStatus(ctx.g, a.target, S.Vulnerable, 1); applyStatus(ctx.g, a.target, S.Grief, 1); loseLife(ctx, ctx.self, 15); } });
card({ key: "オレッタ/2", name: "双方向刺突", kind: "skill", cost: 2, uses: 3, prepare: 1, target: "none",
  play(ctx) { hitRandom(ctx, 12, 2); loseLife(ctx, ctx.self, 12); } });
card({ key: "オレッタ/4", name: "腺細胞再構", kind: "skill", cost: 4, prepare: 1, target: "enemy",
  play(ctx, a) {
    const grief = gs(ctx.g, a.target, S.Grief) > 0;
    const r = hit(ctx, a.target, 20);
    healExact(ctx.g, ctx.self, grief ? r.dealt * 2 : r.dealt);
  } });
char({ key: "オレッタ", name: "オレッタ", attr: "凶星", hp: 86, skills: ["オレッタ/0", "オレッタ/2", "オレッタ/4"],
  burst: { target: "none", play(ctx) {
    for (const t of livingOf(ctx.g, enemySide(ctx.side))) {
      const had = gs(ctx.g, t, S.Grief) > 0;
      applyStatus(ctx.g, t, S.Grief, 1);
      hit(ctx, t, had ? 20 : 10);
    }
  } } });

// ===== 祝福 =====
card({ key: "液化する虚無", name: "液化する虚無", kind: "skill", derived: true, cost: 0, choices: 2, choiceLabels: ["味方を15回復", "敵に10ダメージ"],
  target: (ch) => (ch === 0 ? "ally" : "enemy"),
  play(ctx, a) { if (a.choice === 0) heal(ctx, a.target, 15); else hit(ctx, a.target, 10); } });
card({ key: "溶壊・ドール/1①", name: "先見の明", kind: "skill", cost: 1, choices: 2, choiceLabels: ["行動力+2", "1枚引く"], target: "none",
  play(ctx, a) { if (a.choice === 0) ctx.g.players[ctx.side].ap += 2; else draw(ctx.g, ctx.side, 1); } });
card({ key: "溶壊・ドール/1②", name: "特別製剤", kind: "skill", cost: 1, choices: 2, choiceLabels: ["味方全員に狂気10", "味方全員にシールド10"], target: "none",
  play(ctx, a) { for (const u of livingOf(ctx.g, ctx.side)) { if (a.choice === 0) gainMadness(ctx.g, u, 10); else addShield(ctx, u, 10); } } });
card({ key: "溶壊・ドール/3", name: "人間性観察", kind: "skill", cost: 3, choices: 2, choiceLabels: ["味方全員を15回復", "敵全員に10ダメージ"], target: "none",
  play(ctx, a) {
    if (a.choice === 0) for (const u of livingOf(ctx.g, ctx.side)) heal(ctx, u, 15);
    else hitAllEnemies(ctx, 10);
  } });
char({ key: "溶壊・ドール", name: "溶壊・ドール", attr: "祝福", hp: 79, skills: ["溶壊・ドール/1①", "溶壊・ドール/1②", "溶壊・ドール/3"],
  burst: { target: "none", play(ctx) { for (let i = 0; i < 3; i++) gainCard(ctx.g, ctx.side, cardId("液化する虚無"), ctx.self); } } });

const DELAY_HEAL = registerDelayed((ctx, d) => { heal(ctx, d.targetUnit, d.value); });
card({ key: "シレスト/2①", name: "シレスト2①", kind: "skill", cost: 2, target: "ally",
  play(ctx, a) { heal(ctx, a.target, 20); applyStatus(ctx.g, a.target, S.Taunt, 1); } });
card({ key: "シレスト/2②", name: "シレスト2②", kind: "skill", cost: 2, target: "ally",
  play(ctx, a) { applyStatus(ctx.g, a.target, S.Sturdy, 1); heal(ctx, a.target, 10); } });
card({ key: "シレスト/1", name: "シレスト1", kind: "skill", cost: 1, target: "enemy",
  play(ctx, a) { hit(ctx, a.target, 8, {}, 1 + deadCount(ctx.g, ctx.side)); } });
char({ key: "シレスト", name: "シレスト", attr: "祝福", hp: 77, skills: ["シレスト/2①", "シレスト/2②", "シレスト/1"],
  burst: { target: "none", play(ctx) {
    for (const u of unitsOf(ctx.side)) revive(ctx, u, 1);
    for (const u of livingOf(ctx.g, ctx.side)) addDelayed(ctx.g, { side: ctx.side, kind: DelayedKind.Heal, sourceUnit: ctx.self, targetUnit: u, effectId: DELAY_HEAL, value: 25 });
  } } });

export { DELAY_HEAL };
void sideOf; void makeCard; void frontOf; void draw;
