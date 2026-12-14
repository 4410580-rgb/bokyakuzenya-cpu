// 守護(試作分のアルバ・ワンダ以外)。効果文は docs/カードデータ.md
import { S, U, type Ctx } from "../types.ts";
import { card, char, cardId } from "../registry.ts";
import {
  hit, hitRandom, hitAllEnemies, frontOf, enemySide, gainMadness, draw, applyStatus, gs, gu, ss, alive,
  livingOf, heal, addShield, addShieldFlat, DK, gainCard, extremeOf, cleanse, unitsOf, behind,
  REMOVABLE_BUFFS_LIST,
} from "../core.ts";
import { atkOpts } from "./common.ts";

const lost = (ctx: Ctx, u = ctx.self) => gu(ctx.g, u, U.MaxHp) - gu(ctx.g, u, U.Hp);
const enemies = (ctx: Ctx) => livingOf(ctx.g, enemySide(ctx.side));
const allies = (ctx: Ctx) => livingOf(ctx.g, ctx.side);

// ---- アイギス ----
card({ key: "アイギス/0", name: "小さな守護者", kind: "skill", cost: 0, target: "none", text: "挑発し、1枚引く",
  play(ctx) { applyStatus(ctx.g, ctx.self, S.Taunt, 1); draw(ctx.g, ctx.side, 1); } });
card({ key: "アイギス/1", name: "硬化する石の皮膚", kind: "skill", cost: 1, target: "none", text: "25シールド",
  play(ctx) { addShield(ctx, ctx.self, 25); } });
card({ key: "アイギス/3", name: "打ち留める凝視", kind: "skill", cost: 3, target: "enemy", text: "10ダメージ、倦怠",
  play(ctx, a) { hit(ctx, a.target, 10); applyStatus(ctx.g, a.target, S.Weaken, 1); } });
char({ key: "アイギス", name: "アイギス", attr: "守護", hp: 111, skills: ["アイギス/0", "アイギス/1", "アイギス/3"],
  burst: { target: "enemy", text: "昏睡15ダメージ", play(ctx, a) { hit(ctx, a.target, 15, { kind: DK.Coma }); } } });

// ---- オジール ----
card({ key: "オジール/0", name: "オジール0", kind: "skill", cost: 0, target: "none", text: "挑発し、自身のデバフを解除",
  play(ctx) { applyStatus(ctx.g, ctx.self, S.Taunt, 1); cleanse(ctx, ctx.g, ctx.self, "debuff"); } });
card({ key: "オジール/3", name: "前線戦術", kind: "skill", cost: 3, target: "enemy", text: "12ダメージ。挑発中の相手には3倍、相手に挑発を付与",
  play(ctx, a) {
    const taunted = gs(ctx.g, a.target, S.Taunt) > 0;
    hit(ctx, a.target, taunted ? 36 : 12);
    applyStatus(ctx.g, a.target, S.Taunt, 1);
  } });
card({ key: "オジール/4", name: "オジール4", kind: "skill", cost: 4, target: "none", text: "味方全員に蓄力2",
  play(ctx) { for (const u of allies(ctx)) applyStatus(ctx.g, u, S.Charge, 2); } });
char({ key: "オジール", name: "オジール", attr: "守護", hp: 123, skills: ["オジール/0", "オジール/3", "オジール/4"],
  burst: { target: "none", text: "前列の敵に35ダメージ、同量のシールド",
    play(ctx) { const t = frontOf(ctx.g, enemySide(ctx.side)); if (t >= 0) { const r = hit(ctx, t, 35); addShieldFlat(ctx.g, ctx.self, r.dealt); } } } });

// ---- リリー ----
card({ key: "リリー/0", name: "痛くないよ", kind: "skill", cost: 0, target: "none", text: "挑発、自身を軟化。次のターンまで被ダメージごとに狂気20",
  play(ctx) { applyStatus(ctx.g, ctx.self, S.Taunt, 1); applyStatus(ctx.g, ctx.self, S.Vulnerable, 1); ss(ctx.g, ctx.self, S.LilyPainMadness, 1); } });
card({ key: "リリー/2", name: "改造治療", kind: "skill", cost: 2, target: "none", text: "20回復。失ったライフ5ごとに+1",
  play(ctx) { heal(ctx, ctx.self, 20 + Math.floor(lost(ctx) / 5)); } });
card({ key: "リリー/5", name: "返しの一撃", kind: "skill", asAttack: true, cost: 5, prepare: 1, target: "none", text: "敵全員に5ダメージ(失ったライフ20ごとに+1)。「攻撃」扱い・準備1",
  play(ctx) { hitAllEnemies(ctx, 5 + Math.floor(lost(ctx) / 20), atkOpts(ctx)); } });
char({ key: "リリー", name: "リリー", attr: "守護", hp: 127, skills: ["リリー/0", "リリー/2", "リリー/5"],
  burst: { target: "none", text: "ライフ+シールドが最も高い敵に昏睡30ダメージ",
    play(ctx) { const t = extremeOf(ctx.g, enemySide(ctx.side), true); if (t >= 0) hit(ctx, t, 30, { kind: DK.Coma }); } } });

// ---- アグリッパ ----
card({ key: "アグリッパ/1", name: "蜘蛛の糸", kind: "skill", cost: 1, target: "enemy", text: "纏着5ダメージ",
  play(ctx, a) { hit(ctx, a.target, 5, { kind: DK.Entangle }); } });
card({ key: "アグリッパ/2", name: "迷宮の罠", kind: "skill", cost: 2, target: "none", text: "挑発、30シールド",
  play(ctx) { applyStatus(ctx.g, ctx.self, S.Taunt, 1); addShield(ctx, ctx.self, 30); } });
card({ key: "アグリッパ/3", name: "網縛殺法", kind: "skill", cost: 3, target: "none", text: "ランダムに3回、纏着3ダメージ",
  play(ctx) { hitRandom(ctx, 3, 3, { kind: DK.Entangle }); } });
char({ key: "アグリッパ", name: "アグリッパ", attr: "守護", hp: 121, skills: ["アグリッパ/1", "アグリッパ/2", "アグリッパ/3"],
  burst: { target: "none", text: "敵全員に纏着8ダメージ", play(ctx) { hitAllEnemies(ctx, 8, { kind: DK.Entangle }); } } });

// ---- ファイント ----
card({ key: "ファイント/1", name: "異常重力", kind: "skill", cost: 1, target: "none", text: "挑発。次のターンまで、攻撃を受けるたび蓄力1・攻撃者に鈍化1",
  play(ctx) { applyStatus(ctx.g, ctx.self, S.Taunt, 1); ss(ctx.g, ctx.self, S.FaintGravity, 1); } });
card({ key: "ファイント/5", name: "異常成長", kind: "skill", cost: 5, target: "none", text: "狂気50、蓄力3",
  play(ctx) { gainMadness(ctx.g, ctx.self, 50); applyStatus(ctx.g, ctx.self, S.Charge, 3); } });
card({ key: "星の擬態", name: "星の擬態", kind: "skill", cost: "null", retain: true, unplayable: true, target: "none",
  text: "保有:相手が最後に出したスキルに変化し、消費-1", play() {},
  // 自分のターンが来た時に、相手が最後に出したスキルへ変わる(仮決め:変化するのはターン開始時)
  retainTurnStart(ctx, self) {
    const id = ctx.g.players[ctx.side].enemyLastSkillDefId;
    if (id && self.defId !== id) { self.defId = id; self.costMod = -1; }
  } });
char({ key: "ファイント", name: "ファイント", attr: "守護", hp: 113, skills: ["ファイント/1", "ファイント/5", "星の擬態"],
  burst: { target: "enemy", text: "相手の解除できるバフを全部奪い、15ダメージ",
    play(ctx, a) {
      const g = ctx.g;
      for (const s of REMOVABLE_BUFFS_LIST) { const n = gs(g, a.target, s); if (n > 0) { ss(g, a.target, s, 0); applyStatus(g, ctx.self, s, n); } }
      hit(ctx, a.target, 15);
    } } });

// ---- サンガー ----
card({ key: "サンガー/1", name: "芸術の狂熱", kind: "skill", cost: 1, target: "none", text: "狂気30、挑発",
  play(ctx) { gainMadness(ctx.g, ctx.self, 30); applyStatus(ctx.g, ctx.self, S.Taunt, 1); } });
card({ key: "サンガー/2", name: "珊瑚螺旋", kind: "skill", cost: 2, target: "enemy", text: "6ダメージ。相手の手札1枚ごとに追加1回。与えたダメージの半分のシールド",
  play(ctx, a) {
    const n = ctx.g.players[enemySide(ctx.side)].hand.filter((c) => c.owner === a.target).length;
    const r = hit(ctx, a.target, 6, {}, 1 + n);
    addShieldFlat(ctx.g, ctx.self, Math.floor(r.dealt / 2));
  } });
card({ key: "サンガー/3", name: "終わりなき彫刻", kind: "skill", cost: 3, target: "none", text: "敵全員に8ダメージ、12シールド、特効+1",
  play(ctx) { hitAllEnemies(ctx, 8); addShield(ctx, ctx.self, 12); applyStatus(ctx.g, ctx.self, S.SpecialEff, 1); } });
char({ key: "サンガー", name: "サンガー", attr: "守護", hp: 119, skills: ["サンガー/1", "サンガー/2", "サンガー/3"],
  burst: { target: "enemy", text: "12ダメージ、倦怠、貫通",
    play(ctx, a) {
      const b = behind(ctx.g, a.target);
      hit(ctx, a.target, 12, { pierce: true });
      for (const t of [a.target, b]) if (t >= 0) applyStatus(ctx.g, t, S.Weaken, 1);
    } } });

// ---- ウインクル ----
card({ key: "ウインクル/1", name: "ウインクル1", kind: "skill", cost: 1, uses: 3, prepare: 1, target: "ally", text: "味方1体に10シールド。3回使用可能・準備1",
  play(ctx, a) { addShield(ctx, a.target, 10); } });
card({ key: "ウインクル/2", name: "ウインクル2", kind: "skill", cost: 2, target: "enemy", text: "10ダメージ、同量のシールド、挑発",
  play(ctx, a) { const r = hit(ctx, a.target, 10); addShieldFlat(ctx.g, ctx.self, r.dealt); applyStatus(ctx.g, ctx.self, S.Taunt, 1); } });
card({ key: "ウインクル/4", name: "量子触媒", kind: "skill", cost: 4, target: "none", text: "味方全員に狂気20",
  play(ctx) { for (const u of allies(ctx)) gainMadness(ctx.g, u, 20); } });
char({ key: "ウインクル", name: "ウインクル", attr: "守護", hp: 115, skills: ["ウインクル/1", "ウインクル/2", "ウインクル/4"],
  burst: { target: "enemy", text: "相手を軟化にし8ダメージ、貫通",
    play(ctx, a) {
      const b = behind(ctx.g, a.target);
      for (const t of [a.target, b]) if (t >= 0) applyStatus(ctx.g, t, S.Vulnerable, 1);
      hit(ctx, a.target, 8, { pierce: true });
    } } });

// ---- エリカ ----
card({ key: "エリカ/1", name: "エリカ1", kind: "skill", cost: 1, target: "enemy", text: "麻痺5ダメージ",
  play(ctx, a) { hit(ctx, a.target, 5, { kind: DK.Paralyze }); } });
card({ key: "エリカ/2", name: "エリカ2", kind: "skill", cost: 2, target: "none", text: "挑発、堅固",
  play(ctx) { applyStatus(ctx.g, ctx.self, S.Taunt, 1); applyStatus(ctx.g, ctx.self, S.Sturdy, 1); } });
card({ key: "エリカ/3", name: "エリカ3", kind: "skill", cost: 3, target: "none", text: "味方全員に15シールド",
  play(ctx) { for (const u of allies(ctx)) addShield(ctx, u, 15); } });
char({ key: "エリカ", name: "エリカ", attr: "守護", hp: 129, skills: ["エリカ/1", "エリカ/2", "エリカ/3"],
  burst: { target: "enemy", text: "麻痺12ダメージ、貫通", play(ctx, a) { hit(ctx, a.target, 12, { kind: DK.Paralyze, pierce: true }); } } });

// ---- カストル ----
card({ key: "黒い羽", name: "黒い羽", kind: "skill", derived: true, cost: 1, target: "none", text: "前列に8ダメージ、同量の狂気、バリア1",
  play(ctx) {
    const t = frontOf(ctx.g, enemySide(ctx.side));
    if (t >= 0) { const r = hit(ctx, t, 8); gainMadness(ctx.g, ctx.self, r.dealt); }
    applyStatus(ctx.g, ctx.self, S.Barrier, 1);
  } });
card({ key: "カストル/0", name: "漆黒の雨", kind: "skill", cost: 0, target: "ally", text: "味方1体に「黒い羽」1枚",
  play(ctx, a) { gainCard(ctx.g, ctx.side, cardId("黒い羽"), a.target); } });
card({ key: "カストル/2", name: "死の暴風", kind: "skill", cost: 2, target: "none", text: "自身以外の敵味方全員に5ダメージ、与えた量のシールド",
  play(ctx) {
    let sum = 0;
    for (const u of [...livingOf(ctx.g, 0), ...livingOf(ctx.g, 1)]) if (u !== ctx.self) sum += hit(ctx, u, 5).dealt;
    addShield(ctx, ctx.self, sum); // 敵味方全員に与えた合計。同量のシールドにも特効・重傷が掛かる(実機 2026-12-14 F5②・A3④)
  } });
card({ key: "カストル/3", name: "庇護の意志", kind: "skill", cost: 3, target: "none", text: "挑発、味方全員に特効+1",
  play(ctx) { applyStatus(ctx.g, ctx.self, S.Taunt, 1); for (const u of allies(ctx)) applyStatus(ctx.g, u, S.SpecialEff, 1); } });
char({ key: "カストル", name: "カストル", attr: "守護", hp: 120, skills: ["カストル/0", "カストル/2", "カストル/3"],
  burst: { target: "none", text: "特効+2。味方全員が「黒い羽」を1枚",
    play(ctx) { applyStatus(ctx.g, ctx.self, S.SpecialEff, 2); for (const u of allies(ctx)) gainCard(ctx.g, ctx.side, cardId("黒い羽"), u); } } });

void unitsOf;
