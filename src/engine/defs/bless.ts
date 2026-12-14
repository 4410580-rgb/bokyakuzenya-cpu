// 祝福(試作分の溶壊・ドール・シレスト以外)
import { S, U, DelayedKind, type Ctx } from "../types.ts";
import { card, char, CARDS } from "../registry.ts";
import * as F from "../rules/formulas.ts";
import {
  hit, hitRandom, hitAllEnemies, frontOf, enemySide, gainMadness, applyStatus, gs, gu, ss, alive, livingOf, heal,
  healFlat, healExact, loseLife, addDelayed, registerDelayed, revive, cleanse, applyMystery, extremeOf, behind, draw,
  fireDelayedHeals, featherSeed, unitsOf,
} from "../core.ts";

const enemies = (ctx: Ctx) => livingOf(ctx.g, enemySide(ctx.side));
const allies = (ctx: Ctx) => livingOf(ctx.g, ctx.side);
const lost = (ctx: Ctx, u = ctx.self) => gu(ctx.g, u, U.MaxHp) - gu(ctx.g, u, U.Hp);
const DELAY_HEAL = registerDelayed((ctx, d) => { heal(ctx, d.targetUnit, d.value); });
const DELAY_CLEANSE = registerDelayed((ctx, d) => { cleanse(ctx, ctx.g, d.targetUnit, "debuff"); });
const DELAY_DRAW = registerDelayed((ctx, d) => { draw(ctx.g, ctx.side, d.value); });

// ---- ドール ----
card({ key: "ドール/1①", name: "集中治療", kind: "skill", cost: 1, target: "ally", text: "味方1体を20回復",
  play(ctx, a) { heal(ctx, a.target, 20); } });
card({ key: "ドール/1②", name: "生理解析", kind: "skill", cost: 1, choices: 2, choiceLabels: ["味方のデバフ解除", "敵のバフ解除"],
  target: (ch) => (ch === 0 ? "ally" : "enemy"), text: "味方1体のデバフか、敵1体のバフを解除",
  play(ctx, a) { cleanse(ctx, ctx.g, a.target, a.choice === 0 ? "debuff" : "buff"); } });
card({ key: "ドール/1③", name: "外域注入", kind: "skill", cost: 1, target: "none", text: "味方全員を10回復",
  play(ctx) { for (const u of allies(ctx)) heal(ctx, u, 10); } });
char({ key: "ドール", name: "ドール", attr: "祝福", hp: 79, skills: ["ドール/1①", "ドール/1②", "ドール/1③"],
  // 復活+回復:回復30に特効・死闘が掛かった値で復活(死闘2なら1。実機 2026-12-14 D4③)
  burst: { target: "allyDead", text: "復活:味方1体を復活させライフ30回復", play(ctx, a) {
    const g = ctx.g;
    revive(ctx, a.target, F.calcHealOrShield(30, gs(g, ctx.self, S.SpecialEff) + gs(g, ctx.self, S.TempSpecialEff), 0, gs(g, ctx.self, S.SpecialEffDown), false, gs(g, a.target, S.DeathMatch)));
  } } });

// ---- カレン ----
card({ key: "カレン/1", name: "創作デザート", kind: "skill", cost: 1, uses: 3, prepare: 1, choices: 2, choiceLabels: ["味方にバフ", "敵にデバフ"],
  target: (ch) => (ch === 0 ? "ally" : "enemy"), text: "味方1体にバフか、敵1体にデバフの不思議な効果。3回使用可能・準備1",
  play(ctx, a) { applyMystery(ctx.g, a.target, a.choice === 0); } });
card({ key: "カレン/0", name: "食材補充", kind: "skill", cost: 0, target: "none", text: "狂気20。手札のカードの使用回数を1回復",
  play(ctx) {
    gainMadness(ctx.g, ctx.self, 20);
    for (const c of ctx.g.players[ctx.side].hand) { const u = CARDS[c.defId].uses; if (u && c.usesLeft < u) c.usesLeft++; }
  } });
card({ key: "カレン/3", name: "滋養のシチュー", kind: "skill", cost: 3, uses: 3, prepare: 1, target: "ally", text: "味方1体を16回復しバフの不思議な効果(自身なら回復半分)。3回使用可能・準備1",
  play(ctx, a) { heal(ctx, a.target, a.target === ctx.self ? 8 : 16); applyMystery(ctx.g, a.target, true); } });
char({ key: "カレン", name: "カレン", attr: "祝福", hp: 83, skills: ["カレン/1", "カレン/0", "カレン/3"],
  burst: { target: "none", text: "敵全員に8ダメージとデバフの不思議な効果",
    play(ctx) { for (const t of enemies(ctx)) { hit(ctx, t, 8); if (alive(ctx.g, t)) applyMystery(ctx.g, t, false); } } } });

// ---- レーア ----
card({ key: "レーア/2①", name: "レーア2①", kind: "skill", cost: 2, target: "ally", text: "遅延:味方1体のデバフ解除、30回復",
  // 実機 2026-12-14:回復30(遅延治癒)→ 女王の戒律の重傷 → デバフ解除 の順。回復と解除を分けて入れる
  play(ctx, a) {
    addDelayed(ctx.g, { side: ctx.side, kind: DelayedKind.Heal, sourceUnit: ctx.self, targetUnit: a.target, effectId: DELAY_HEAL, value: 30 });
    addDelayed(ctx.g, { side: ctx.side, kind: DelayedKind.Other, sourceUnit: ctx.self, targetUnit: a.target, effectId: DELAY_CLEANSE, value: 0, timing: 2 });
  } });
card({ key: "レーア/1", name: "レーア1", kind: "skill", cost: 1, target: "none", text: "行動力上限+1、狂気20",
  play(ctx) { const p = ctx.g.players[ctx.side]; p.apMax = Math.min(10, p.apMax + 1); gainMadness(ctx.g, ctx.self, 20); } });
card({ key: "レーア/2②", name: "レーア2②", kind: "skill", cost: 2, target: "none", text: "遅延:味方全員を20回復",
  play(ctx) { for (const u of allies(ctx)) addDelayed(ctx.g, { side: ctx.side, kind: DelayedKind.Heal, sourceUnit: ctx.self, targetUnit: u, effectId: DELAY_HEAL, value: 20 }); } });
char({ key: "レーア", name: "レーア", attr: "祝福", hp: 75, skills: ["レーア/2①", "レーア/1", "レーア/2②"],
  burst: { target: "none", text: "味方の遅延治癒を全部発動、ランダムに3回18ダメージ",
    play(ctx) { fireDelayedHeals(ctx.g, ctx.side); hitRandom(ctx, 18, 3); } } });

// ---- タイス ----
card({ key: "タイス/1", name: "聖血の導き", kind: "skill", cost: 1, target: "enemy", text: "このターン、その敵が攻撃されるたび、最もライフを失っている味方を8回復",
  play(ctx, a) { ss(ctx.g, a.target, S.TaisBloodGuide, 1); } });
card({ key: "タイス/4", name: "連綿たる本能", kind: "skill", cost: 4, prepare: 1, target: "none", text: "ライフ+シールドが最も高い敵に12ダメージを3回(聖血の導きの敵を優先)。準備1",
  play(ctx) {
    for (let i = 0; i < 3; i++) {
      const guided = enemies(ctx).find((t) => gs(ctx.g, t, S.TaisBloodGuide) > 0);
      const t = guided ?? extremeOf(ctx.g, enemySide(ctx.side), true);
      if (t === undefined || t < 0) break;
      hit(ctx, t, 12);
    }
  } });
card({ key: "タイス/0", name: "偉大な犠牲", kind: "skill", cost: 0, target: "none", text: "自身を軟化、遅延:2枚引く",
  play(ctx) { applyStatus(ctx.g, ctx.self, S.Vulnerable, 1); addDelayed(ctx.g, { side: ctx.side, kind: DelayedKind.Other, sourceUnit: ctx.self, targetUnit: -1, effectId: DELAY_DRAW, value: 2 }); } });
char({ key: "タイス", name: "タイス", attr: "祝福", hp: 85, skills: ["タイス/1", "タイス/4", "タイス/0"],
  burst: { target: "ally", text: "味方1体を40回復し狂気50(自身なら半分)",
    play(ctx, a) { const half = a.target === ctx.self; heal(ctx, a.target, half ? 20 : 40); gainMadness(ctx.g, a.target, half ? 25 : 50); } } });

// ---- 沙耶 ----
card({ key: "沙耶/2", name: "略奪", kind: "skill", cost: 2, target: "none", text: "前列の敵に5ダメージ(失ったライフ5ごとに+1)、同量回復",
  play(ctx) { const t = frontOf(ctx.g, enemySide(ctx.side)); if (t >= 0) { const r = hit(ctx, t, 5 + Math.floor(lost(ctx) / 5)); healExact(ctx.g, ctx.self, r.dealt); } } });
card({ key: "沙耶/X", name: "拡散", kind: "skill", cost: "x", target: "ally", text: "味方1体に羽の種10と同量のライフ。消費した行動力1ごとに+5",
  play(ctx, a) { const n = 10 + 5 * ((ctx as Ctx & { cost?: number }).cost ?? 0); featherSeed(ctx.g, a.target, n); healFlat(ctx.g, a.target, n); } });
card({ key: "沙耶/0", name: "改変", kind: "skill", cost: 0, target: "ally", text: "味方1体の次のカードの消費-2、自身はライフを15失う",
  play(ctx, a) { ss(ctx.g, a.target, S.SayaNextCostMinus2, 1); loseLife(ctx, ctx.self, 15); } });
char({ key: "沙耶", name: "沙耶", attr: "祝福", hp: 95, skills: ["沙耶/2", "沙耶/X", "沙耶/0"],
  burst: { target: "none", text: "敵全員に10ダメージ、認知錯乱",
    play(ctx) { for (const t of enemies(ctx)) { hit(ctx, t, 10); applyStatus(ctx.g, t, S.Confusion, 1); } } } });

// ---- コーパサント ----
card({ key: "コーパサント/2", name: "雷嵐の怒り", kind: "skill", cost: 2, target: "none", text: "ランダムに8ダメージを3回。バリア1点ごとに追加1回",
  play(ctx) { hitRandom(ctx, 8, 3 + gs(ctx.g, ctx.self, S.Barrier)); } });
card({ key: "コーパサント/3", name: "潮汐の鼓舞", kind: "skill", cost: 3, target: "ally", text: "味方1体を強化し、狂気30",
  play(ctx, a) { applyStatus(ctx.g, a.target, S.Empower, 1); gainMadness(ctx.g, a.target, 30); } });
card({ key: "コーパサント/4", name: "冥海の息吹", kind: "skill", cost: 4, prepare: 1, target: "ally", text: "味方1体を35回復。準備1",
  play(ctx, a) { heal(ctx, a.target, 35); } });
char({ key: "コーパサント", name: "コーパサント", attr: "祝福", hp: 90, skills: ["コーパサント/2", "コーパサント/3", "コーパサント/4"],
  burst: { target: "ally", text: "味方1体にバリア3、貫通",
    play(ctx, a) { const b = behind(ctx.g, a.target); for (const u of [a.target, b]) if (u >= 0) applyStatus(ctx.g, u, S.Barrier, 3); } } });

// ---- オルラ ----
function poem(ctx: Ctx, once: () => void, empowered: () => void) {
  const on = gs(ctx.g, ctx.self, S.OrlaEmpowered) > 0;
  if (on) ss(ctx.g, ctx.self, S.OrlaEmpowered, 0);
  once();
  if (on) empowered();
}
card({ key: "オルラ/3①", name: "死の詩", kind: "skill", cost: 3, target: "enemy", text: "毒7ダメージ、貫通。華やかな章:追加で2回",
  play(ctx, a) { const f = () => hit(ctx, a.target, 7, { kind: 3, pierce: true }); poem(ctx, f, () => { f(); f(); }); } });
card({ key: "オルラ/3②", name: "霊魂の詩", kind: "skill", cost: 3, target: "enemy", text: "麻痺7ダメージ、貫通。華やかな章:追加で敵全員に1回",
  play(ctx, a) { poem(ctx, () => hit(ctx, a.target, 7, { kind: 1, pierce: true }), () => hitAllEnemies(ctx, 7, { kind: 1 })); } });
card({ key: "オルラ/2", name: "命の詩", kind: "skill", cost: 2, target: "ally", text: "味方1体を20回復、貫通。華やかな章:デバフ解除し追加で1回",
  play(ctx, a) {
    const f = () => { const b = behind(ctx.g, a.target); for (const u of [a.target, b]) if (u >= 0) heal(ctx, u, 20); };
    poem(ctx, f, () => { cleanse(ctx, ctx.g, a.target, "debuff"); f(); });
  } });
char({ key: "オルラ", name: "オルラ", attr: "祝福", hp: 81, skills: ["オルラ/3①", "オルラ/3②", "オルラ/2"],
  burst: { target: "none", text: "特効+1。次の詩を強化(華やかな章)",
    play(ctx) { applyStatus(ctx.g, ctx.self, S.SpecialEff, 1); ss(ctx.g, ctx.self, S.OrlaEmpowered, 1); } } });

void hitAllEnemies; void unitsOf;
