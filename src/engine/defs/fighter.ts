// 闘争(試作分のロータン・サルバドル以外)
import { S, U, DelayedKind, type Ctx } from "../types.ts";
import { card, char, CARDS } from "../registry.ts";
import {
  hit, hitRandom, hitAllEnemies, frontOf, enemySide, gainMadness, applyStatus, gs, gu, ss, alive, livingOf,
  heal, healFlat, loseLife, DK, extremeOf, cleanse, behind, rand, randomLiving, tauntedOf, deadCount, discardWhere,
  addDelayed, registerDelayed, makeCard, addToDeckRandom, isAttackCard,
} from "../core.ts";
import { atkOpts } from "./common.ts";

const lost = (ctx: Ctx, u = ctx.self) => gu(ctx.g, u, U.MaxHp) - gu(ctx.g, u, U.Hp);
const enemies = (ctx: Ctx) => livingOf(ctx.g, enemySide(ctx.side));
const allies = (ctx: Ctx) => livingOf(ctx.g, ctx.side);
/** 奇襲:このターン最初に使うカードか */
const ambush = (ctx: Ctx) => ctx.g.players[ctx.side].cardsPlayed === 0;
/** 合計 total を生きている敵に均等に分ける(端数は切り捨て。仮決め) */
function splitAll(ctx: Ctx, total: number) {
  const es = enemies(ctx);
  if (!es.length) return;
  const each = Math.ceil(total / es.length); // 1体ずつ切り上げ(実機 2026-12-14 A4:42÷4 → 11)
  for (const t of es) hit(ctx, t, each);
}

const DELAY_EMPOWER = registerDelayed((ctx, d) => { applyStatus(ctx.g, d.targetUnit, S.Empower, 1); });
const DELAY_MADNESS = registerDelayed((ctx, d) => { gainMadness(ctx.g, d.targetUnit, d.value); });
const DELAY_WEAKPOINT = registerDelayed((ctx) => { for (const t of enemies(ctx)) applyStatus(ctx.g, t, S.WeakPoint, 1); });

// ---- 「24」 ----
card({ key: "24/2①", name: "「24」2①", kind: "skill", cost: 2, target: "enemy", text: "麻痺6・毒6ダメージ(麻痺中なら両方2倍)",
  play(ctx, a) { hit(ctx, a.target, 6, { kind: DK.ParalyzePoison }); } });
card({ key: "24/2②", name: "「24」2②", kind: "skill", asAttack: true, cost: 2, target: "none", text: "敵全員に6ダメージ。「攻撃」扱い",
  play(ctx) { hitAllEnemies(ctx, 6, atkOpts(ctx)); } });
card({ key: "24/3", name: "「24」3", kind: "skill", cost: 3, target: "enemy", text: "18ダメージ、狂気30",
  play(ctx, a) { hit(ctx, a.target, 18); gainMadness(ctx.g, ctx.self, 30); } });
char({ key: "24", name: "「24」", attr: "闘争", hp: 106, skills: ["24/2①", "24/2②", "24/3"],
  burst: { target: "enemy", text: "25ダメージ、狂気30", play(ctx, a) { hit(ctx, a.target, 25); gainMadness(ctx.g, ctx.self, 30); } } });

// ---- ライカー ----
card({ key: "ライカー/1", name: "ライカー1", kind: "skill", cost: 1, uses: 3, target: "enemy", text: "6ダメージ、鈍化。3回使用可能",
  play(ctx, a) { hit(ctx, a.target, 6); applyStatus(ctx.g, a.target, S.Slow, 1); } });
card({ key: "ライカー/2", name: "ライカー2", kind: "skill", cost: 2, target: "enemy", text: "軟化にし、10ダメージ",
  play(ctx, a) { applyStatus(ctx.g, a.target, S.Vulnerable, 1); hit(ctx, a.target, 10); } });
card({ key: "ライカー/3", name: "ライカー3", kind: "skill", cost: 3, phantom: true, target: "none", text: "ランダムに2回4ダメージ。幻影",
  play(ctx) { hitRandom(ctx, 4, 2); } });
char({ key: "ライカー", name: "ライカー", attr: "闘争", hp: 116, skills: ["ライカー/1", "ライカー/2", "ライカー/3"],
  burst: { target: "enemy", text: "16・24・32のどれかのダメージ、貫通",
    play(ctx, a) { hit(ctx, a.target, [16, 24, 32][rand(ctx.g, 3)], { pierce: true }); } } });

// ---- ハムリン ----
card({ key: "ハムリン/0", name: "ハムリン0", kind: "skill", cost: 0, target: "none", text: "狂気60、自分の行動力上限-1",
  play(ctx) { gainMadness(ctx.g, ctx.self, 60); const p = ctx.g.players[ctx.side]; p.apMax = Math.max(0, p.apMax - 1); } });
card({ key: "ハムリン/2", name: "ハムリン2", kind: "skill", cost: 2, target: "enemy", text: "5ダメージ、鈍化2、貫通",
  play(ctx, a) {
    const b = behind(ctx.g, a.target);
    hit(ctx, a.target, 5, { pierce: true });
    for (const t of [a.target, b]) if (t >= 0) applyStatus(ctx.g, t, S.Slow, 2);
  } });
card({ key: "ハムリン/4", name: "ハムリン4", kind: "skill", cost: 4, target: "enemy", text: "35ダメージ",
  play(ctx, a) { hit(ctx, a.target, 35); } });
char({ key: "ハムリン", name: "ハムリン", attr: "闘争", hp: 101, skills: ["ハムリン/0", "ハムリン/2", "ハムリン/4"],
  burst: { target: "none", text: "敵全員に16ダメージ", play(ctx) { hitAllEnemies(ctx, 16); } } });

// ---- キャティグラ ----
card({ key: "キャティグラ/2①", name: "すべての終わり", kind: "skill", cost: 2, target: "none", text: "敵全員に遅延:弱点",
  play(ctx) { addDelayed(ctx.g, { side: ctx.side, kind: DelayedKind.Other, sourceUnit: ctx.self, targetUnit: -1, effectId: DELAY_WEAKPOINT, value: 0 }); } });
card({ key: "キャティグラ/X", name: "告死の魔弾", kind: "skill", cost: "x", target: "none", text: "ライフ+シールドが最も高い敵に10ダメージ。消費した行動力1ごとに+8",
  play(ctx) {
    const spent = (ctx as Ctx & { cost?: number }).cost ?? 0;
    const t = extremeOf(ctx.g, enemySide(ctx.side), true);
    if (t >= 0) hit(ctx, t, 10 + 8 * spent);
  } });
card({ key: "キャティグラ/2②", name: "爆炎", kind: "skill", cost: 2, target: "none", text: "狂気30、特効+1",
  play(ctx) { gainMadness(ctx.g, ctx.self, 30); applyStatus(ctx.g, ctx.self, S.SpecialEff, 1); } });
char({ key: "キャティグラ", name: "キャティグラ", attr: "闘争", hp: 104, skills: ["キャティグラ/2①", "キャティグラ/X", "キャティグラ/2②"],
  burst: { target: "none", text: "合計52ダメージを敵全員に均等に", play(ctx) { splitAll(ctx, 52); } } });

// ---- ムシェット ----
card({ key: "ムシェット/3", name: "破霧の強襲", kind: "skill", asAttack: true, cost: 3, target: "none", text: "ランダムに3回2ダメージ。このターンの「攻撃」1枚ごとに+2。「攻撃」扱い",
  play(ctx) { hitRandom(ctx, 2 + 2 * ctx.g.players[ctx.side].attacksPlayed, 3, atkOpts(ctx)); } });
card({ key: "ムシェット/2", name: "破滅の裂断", kind: "skill", cost: 2, uses: 3, retain: true, target: "none", text: "敵全員に出血6。「攻撃」を1枚使うたび消費-1。3回使用可能",
  play(ctx) { for (const t of enemies(ctx)) applyStatus(ctx.g, t, S.Bleed, 6); },
  retainAfterPlay(_ctx, self, played) {
    const d = CARDS[played.defId];
    if (d.kind === "attack" || d.asAttack) self.costMod -= 1;
  } });
card({ key: "ムシェット/1", name: "逆境の狂気", kind: "skill", cost: 1, target: "none", text: "遅延:自身を強化し、狂気30",
  play(ctx) {
    addDelayed(ctx.g, { side: ctx.side, kind: DelayedKind.Other, sourceUnit: ctx.self, targetUnit: ctx.self, effectId: DELAY_EMPOWER, value: 0 });
    addDelayed(ctx.g, { side: ctx.side, kind: DelayedKind.Madness, sourceUnit: ctx.self, targetUnit: ctx.self, effectId: DELAY_MADNESS, value: 30 });
  } });
char({ key: "ムシェット", name: "ムシェット", attr: "闘争", hp: 100, skills: ["ムシェット/3", "ムシェット/2", "ムシェット/1"],
  burst: { target: "none", text: "自身のデバフ解除。敵全員に8ダメージ(死亡した味方1体ごとに追加1回)",
    play(ctx) {
      cleanse(ctx, ctx.g, ctx.self, "debuff");
      const n = 1 + deadCount(ctx.g, ctx.side);
      for (let i = 0; i < n; i++) hitAllEnemies(ctx, 8);
    } } });

// ---- ヘロット ----
card({ key: "ヘロット/0", name: "ヘロット0", kind: "skill", cost: 0, target: "none", text: "蓄力3、自身を軟化",
  play(ctx) { applyStatus(ctx.g, ctx.self, S.Charge, 3); applyStatus(ctx.g, ctx.self, S.Vulnerable, 1); } });
card({ key: "ヘロット/2", name: "ヘロット2", kind: "skill", cost: 2, target: "none", text: "ライフ+シールドが最も高い敵に20ダメージ、蓄力1",
  play(ctx) { const t = extremeOf(ctx.g, enemySide(ctx.side), true); if (t >= 0) hit(ctx, t, 20); applyStatus(ctx.g, ctx.self, S.Charge, 1); } });
card({ key: "ヘロット/1", name: "ヘロット1", kind: "skill", cost: 1, uses: 3, target: "none", text: "ライフ+シールドが最も高い敵に8ダメージ、蓄力1。3回使用可能",
  play(ctx) { const t = extremeOf(ctx.g, enemySide(ctx.side), true); if (t >= 0) hit(ctx, t, 8); applyStatus(ctx.g, ctx.self, S.Charge, 1); } });
char({ key: "ヘロット", name: "ヘロット", attr: "闘争", hp: 108, skills: ["ヘロット/0", "ヘロット/2", "ヘロット/1"],
  burst: { target: "none", text: "敵全員に24ダメージ。手札を全部捨て、蓄力を全解除。手札1枚と蓄力1点につき+2",
    play(ctx) {
      const n = ctx.g.players[ctx.side].hand.length + gs(ctx.g, ctx.self, S.Charge);
      discardWhere(ctx, ctx.side, () => true);
      ss(ctx.g, ctx.self, S.Charge, 0);
      hitAllEnemies(ctx, 24 + 2 * n);
    } } });

// ---- 血ノ鎖・ヘロット ----
card({ key: "血ノ鎖・ヘロット/0", name: "血ノ鎖0", kind: "skill", cost: 0, target: "none", text: "前列の敵に20ダメージ、その半分のライフを失う",
  play(ctx) { const t = frontOf(ctx.g, enemySide(ctx.side)); if (t >= 0) { const r = hit(ctx, t, 20); loseLife(ctx, ctx.self, Math.floor(r.final / 2)); } } });
card({ key: "血ノ鎖・ヘロット/1", name: "血ノ鎖1", kind: "skill", cost: 1, target: "none", text: "挑発を持つ敵を優先してランダムに20ダメージ、その半分のライフを失う",
  play(ctx) {
    const tt = tauntedOf(ctx.g, enemySide(ctx.side));
    const t = tt.length ? tt[rand(ctx.g, tt.length)] : randomLiving(ctx.g, enemySide(ctx.side));
    if (t >= 0) { const r = hit(ctx, t, 20); loseLife(ctx, ctx.self, Math.floor(r.final / 2)); }
  } });
card({ key: "血ノ鎖・ヘロット/2", name: "血ノ鎖2", kind: "skill", cost: 2, target: "none", text: "敵全員に12ダメージ、合計の半分のライフを失う",
  play(ctx) { const r = hitAllEnemies(ctx, 12); loseLife(ctx, ctx.self, Math.floor(r.final / 2)); } });
char({ key: "血ノ鎖・ヘロット", name: "血ノ鎖・ヘロット", attr: "闘争", hp: 110, skills: ["血ノ鎖・ヘロット/0", "血ノ鎖・ヘロット/1", "血ノ鎖・ヘロット/2"],
  burst: { target: "none", text: "ランダムな敵に30ダメージ。失ったライフ2ごとに+1",
    play(ctx) { const t = randomLiving(ctx.g, enemySide(ctx.side)); if (t >= 0) hit(ctx, t, 30 + Math.floor(lost(ctx) / 2)); } } });

// ---- カエクス ----
card({ key: "カエクス/2①", name: "カエクス2①", kind: "skill", cost: 2, target: "none", text: "ランダムに3回6ダメージ。重傷の相手には2倍",
  play(ctx) {
    for (let i = 0; i < 3; i++) {
      const t = randomLiving(ctx.g, enemySide(ctx.side));
      if (t < 0) break;
      hit(ctx, t, gs(ctx.g, t, S.Grief) > 0 ? 12 : 6);
    }
  } });
card({ key: "カエクス/2②", name: "カエクス2②", kind: "skill", asAttack: true, cost: 2, uses: 3, target: "none", text: "ランダムに8ダメージ、半分の反撃。「攻撃」扱い・3回使用可能",
  play(ctx) { const r = hitRandom(ctx, 8, 1, atkOpts(ctx)); applyStatus(ctx.g, ctx.self, S.Counter, Math.floor(r.final / 2)); } });
card({ key: "カエクス/1", name: "カエクス1", kind: "skill", cost: 1, target: "enemy", text: "重傷にし、6ダメージ、貫通",
  play(ctx, a) {
    const b = behind(ctx.g, a.target);
    for (const t of [a.target, b]) if (t >= 0) applyStatus(ctx.g, t, S.Grief, 1);
    hit(ctx, a.target, 6, { pierce: true });
  } });
char({ key: "カエクス", name: "カエクス", attr: "闘争", hp: 114, skills: ["カエクス/2①", "カエクス/2②", "カエクス/1"],
  burst: { target: "none", text: "反撃8。このターンの次の3回のスキル使用後に蓄力1。余った1回につきターン終了時12回復",
    play(ctx) { applyStatus(ctx.g, ctx.self, S.Counter, 8); ss(ctx.g, ctx.self, S.KaexSkillLeft, 3); } } });

// ---- ゴリアテ ----
card({ key: "ゴリアテ/2①", name: "狂戦奇襲", kind: "skill", cost: 2, target: "enemy", text: "12ダメージ。奇襲:24ダメージ",
  play(ctx, a) { hit(ctx, a.target, ambush(ctx) ? 24 : 12); } });
card({ key: "ゴリアテ/3", name: "部族仕込み", kind: "skill", cost: 3, target: "none", text: "敵全員に8ダメージ。奇襲:16",
  play(ctx) { hitAllEnemies(ctx, ambush(ctx) ? 16 : 8); } });
card({ key: "ゴリアテ/2②", name: "巨刃の重殺", kind: "skill", cost: 2, target: "enemy", text: "12ダメージ。撃破したら狂気60",
  play(ctx, a) { const r = hit(ctx, a.target, 12); if (r.kills) gainMadness(ctx.g, ctx.self, 60); } });
char({ key: "ゴリアテ", name: "ゴリアテ", attr: "闘争", hp: 118, skills: ["ゴリアテ/2①", "ゴリアテ/3", "ゴリアテ/2②"],
  burst: { target: "enemy", text: "28ダメージ、半分回復", play(ctx, a) { const r = hit(ctx, a.target, 28); healFlat(ctx.g, ctx.self, Math.floor(r.final / 2)); } } });

// ---- ダフォダイル ----
card({ key: "ダフォダイル/2", name: "千面重畳", kind: "skill", cost: 2, target: "enemy", text: "16ダメージ。このカードを山札に戻し、すべての千面重畳+4",
  play(ctx, a) {
    const p = ctx.g.players[ctx.side];
    hit(ctx, a.target, 16 + p.thousandFoldBonus);
    if (ctx.card && alive(ctx.g, ctx.self)) addToDeckRandom(ctx.g, ctx.side, makeCard(ctx.g, ctx.card.defId, ctx.self));
    p.thousandFoldBonus += 4;
  } });
card({ key: "ダフォダイル/1", name: "次元の追跡", kind: "skill", cost: 1, target: "enemy", text: "カード阻害10",
  play(ctx, a) { applyStatus(ctx.g, a.target, S.CardInhibit, 10); } });
card({ key: "ダフォダイル/3", name: "魂の追撃", kind: "skill", cost: 3, target: "enemy", text: "20ダメージ、貫通",
  play(ctx, a) { hit(ctx, a.target, 20, { pierce: true }); } });
char({ key: "ダフォダイル", name: "ダフォダイル", attr: "闘争", hp: 103, skills: ["ダフォダイル/2", "ダフォダイル/1", "ダフォダイル/3"],
  burst: { target: "none", text: "ライフ+シールドが最も低い敵に35ダメージ。撃破したら他の味方に狂気20",
    play(ctx) {
      const t = extremeOf(ctx.g, enemySide(ctx.side), false);
      if (t < 0) return;
      const r = hit(ctx, t, 35);
      if (r.kills) for (const u of allies(ctx)) if (u !== ctx.self) gainMadness(ctx.g, u, 20);
    } } });

void heal; void isAttackCard;
