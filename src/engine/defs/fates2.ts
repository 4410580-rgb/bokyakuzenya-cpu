// 運命の札(試作の8枚以外の112枚)。効果文は docs/カードデータ.md。文が曖昧な所は「仮」と書いた
import { S, U, SourceKind, Aspect, DelayedKind, type Ctx, type FateHooks, type GameState, type TargetSpec } from "../types.ts";
import { card, cardId, fateIds, CARDS, CHAR_LIST } from "../registry.ts";
import {
  hit, enemySide, gainMadness, loseMadness, draw, applyStatus, inflict, gs, gu, su, ss, alive, livingOf, heal, healFlat,
  addShield, addShieldFlat, DK, gainCard, cleanse, behind, rand, randomLiving, extremeOf, mostHpLost, backOf, frontOf,
  discardWhere, addDelayed, registerDelayed, applyMystery, makeCard, addToDeckRandom, takeHistory, featherSeed,
  deadCount, loseLife, sideOf, effCost, pushHand, applyMystery as mystery, REMOVABLE_BUFFS_LIST, unitsOf,
} from "../core.ts";

const ATK = SourceKind.Attack, SKL = SourceKind.Skill, BST = SourceKind.Burst;
const ASB = ATK | SKL | BST;
const allies = (g: GameState, u: number) => livingOf(g, sideOf(u));
const foes = (g: GameState, u: number) => livingOf(g, enemySide(sideOf(u)));
const once = (g: GameState, u: number) => { if (gu(g, u, U.FateTurnUsed) > 0) return false; su(g, u, U.FateTurnUsed, 1); return true; };
const counter = (g: GameState, u: number) => gu(g, u, U.FateCounter);
const setCounter = (g: GameState, u: number, v: number) => su(g, u, U.FateCounter, v);
const uc = (ctx: Ctx, u: number): Ctx => ({ ...ctx, self: u, side: sideOf(u), card: null, src: SourceKind.Other });
/** 攻撃の対象(前列で当てた時は -1 が来るので前列を見直す) */
const atkTarget = (ctx: Ctx, u: number, t: number) => (t >= 0 ? t : frontOf(ctx.g, enemySide(sideOf(u))));
const pct = (src: number, aspect: Aspect, kinds: number, aspects: Aspect, v: number) => ((src & kinds) && (aspect & aspects) ? v : 0);

function fate(key: string, cost: number, text: string, f: FateHooks, extra: { prepare?: number; target?: TargetSpec; phantom?: boolean } = {}) {
  card({ key, name: key, kind: "fate", cost, target: extra.target ?? "allyAny", text, prepare: extra.prepare, phantom: extra.phantom, play() {}, fate: f });
}
const DELAY_MADNESS = registerDelayed((ctx, d) => { gainMadness(ctx.g, d.targetUnit, d.value); });
const DELAY_HEAL_ALL = registerDelayed((ctx, d) => { for (const u of livingOf(ctx.g, ctx.side)) heal(ctx, u, d.value); });
const DELAY_FEATHER = registerDelayed((ctx, d) => {
  for (const u of livingOf(ctx.g, ctx.side)) if (u !== d.sourceUnit) { featherSeed(ctx.g, u, d.value); healFlat(ctx.g, u, d.value); }
});
function skillPool(): number[] {
  const r: number[] = [];
  for (let i = 1; i < CHAR_LIST.length; i++) for (const k of CHAR_LIST[i].skills) r.push(cardId(k));
  return r;
}
function bestCostSkill(g: GameState, side: 0 | 1, owner: number, highest = true) {
  const h = g.players[side].hand.filter((c) => CARDS[c.defId].kind === "skill" && (owner < 0 || c.owner === owner));
  if (!h.length) return null;
  return h.reduce((a, b) => ((effCost(g, side, b) > effCost(g, side, a)) === highest ? b : a));
}

// 腐朽の贈り物(と入学の日):装備者の力・強化は乗り、特効・特効減少は乗らない(開発者 2026-12-14 16:42・17:03)
// (お試し戦闘 16:41〜16:47:力1 → 5・力1+強化 → 7・力1+特効減少2 → 5・特効1〈カストル。「攻撃」は11〉→ 4)。特効も乗らない
fate("腐朽の贈り物", 2, "ターン終了時、ライフ+シールドが最も高い敵に毒4ダメージ", {
  onTurnEnd: (ctx, u) => { const t = extremeOf(ctx.g, enemySide(sideOf(u)), true); if (t >= 0) hit(uc(ctx, u), t, 4, { kind: DK.Poison, noEff: true }); } });
// 吸うの回復は特効も特効減少も乗らない(ランク戦の記録2 0107:特効減少2 でも15。開発者 2026-12-16 00:02)。重傷・死闘は効く
fate("吸う", 1, "「攻撃」で自身を15回復", { onAttackAfter: (ctx, u) => { healFlat(ctx.g, u, 15); } });
fate("旅の荷物", 2, "対象が装備している運命の札に変化。なければ幻視1枚、行動力を返す", {
  playInstead: (ctx, t, cost) => {
    const f = alive(ctx.g, t) ? gu(ctx.g, t, U.FateDefId) : 0;
    if (f) gainCard(ctx.g, ctx.side, f, -1);
    else { gainCard(ctx.g, ctx.side, cardId("幻視"), -1); ctx.g.players[ctx.side].ap += cost; }
    return true;
  } }, { target: "any" }); // 相手の覚醒体も選べる(開発者 04:51:相手の強い運命の札を写す)
fate("死の分析", 1, "死亡後、他の味方にバリア1", { onDeath: (ctx, u) => { for (const v of allies(ctx.g, u)) applyStatus(ctx.g, v, S.Barrier, 1); } });
fate("アクートの春", 5, "ターン終了時、狂気50", { onTurnEnd: (ctx, u) => { gainMadness(ctx.g, u, 50); } });
fate("無垢なる純銀", 2, "味方の死亡後、10シールドと、その覚醒体の消費が最も低いスキルを手札へ", {
  onAllyDeath: (ctx, u, dead) => {
    addShieldFlat(ctx.g, u, 10);
    const sk = CHAR_LIST[ctx.g.charIds[dead]].skills.map((k) => CARDS[cardId(k)]).filter((d) => typeof d.cost === "number");
    if (sk.length) { const d = sk.reduce((a, b) => ((b.cost as number) < (a.cost as number) ? b : a)); gainCard(ctx.g, sideOf(u), d.id, u); }
  } });
fate("桜花の幻想", 2, "装備時に特効1。他の味方が狂気解放すると一期一会(この装備者と同じ特効)", {
  onEquip: (ctx, u) => applyStatus(ctx.g, u, S.SpecialEff, 1),
  onAllyBurst: (ctx, u, actor) => {
    for (const v of allies(ctx.g, u)) ss(ctx.g, v, S.OnceInLifetime, 0);
    if (alive(ctx.g, actor) && actor !== u) ss(ctx.g, actor, S.OnceInLifetime, gs(ctx.g, u, S.SpecialEff)); // 付いた時の値で固定
  } });
fate("夢遊の異界", 4, "装備時に最大ライフ+30。ターン終了時に10回復(ライフが低いほど増え、最大2倍)", {
  onEquip: (ctx, u) => { su(ctx.g, u, U.MaxHp, gu(ctx.g, u, U.MaxHp) + 30); su(ctx.g, u, U.Hp, gu(ctx.g, u, U.Hp) + 30); },
  onTurnEnd: (ctx, u) => { const mx = gu(ctx.g, u, U.MaxHp); heal(uc(ctx, u), u, Math.round(10 + (10 * (mx - gu(ctx.g, u, U.Hp))) / mx)); } });
const upFall = (ctx: Ctx, u: number) => { const p = skillPool(); const c = gainCard(ctx.g, sideOf(u), p[rand(ctx.g, p.length)], u); if (c) c.flags |= 2; };
fate("上へ墜ちてゆく", 2, "装備時とターン終了時、虚無が付いたスキルを1枚発見", { onEquip: upFall, onTurnEnd: upFall });
fate("霊魂同調", 1, "味方が死亡すると狂気30、復活した味方に狂気30(満タンでない時、最大3回)", {
  onAllyDeath: (ctx, u) => { if (counter(ctx.g, u) < 3 && gu(ctx.g, u, U.Madness) < 100) { gainMadness(ctx.g, u, 30); setCounter(ctx.g, u, counter(ctx.g, u) + 1); } },
  onAllyRevive: (ctx, u, r) => { if (counter(ctx.g, u) < 3 && gu(ctx.g, r, U.Madness) < 100) { gainMadness(ctx.g, r, 30); setCounter(ctx.g, u, counter(ctx.g, u) + 1); } } });
fate("私的な休息", 2, "狂気解放後、次に与えるダメージが2倍", { afterBurst: (ctx, u) => ss(ctx.g, u, S.PrivateRestNext2x, 1) });
fate("不屈の意志", 5, "「攻撃」のダメージ+100%、「攻撃」の後に自身を堅固(実機 2026-12-14)", {
  powerPct: (_g, _u, src, asp) => pct(src, asp, ATK, Aspect.Damage, 100),
  onAttackAfter: (ctx, u) => applyStatus(ctx.g, u, S.Sturdy, 1) });
fate("奇体の反噬", 4, "狂気解放後、狂気40", { afterBurst: (ctx, u) => { gainMadness(ctx.g, u, 40); } });
fate("記憶螺旋", 2, "手札上限+2", { handLimit: 2 });
fate("痛みを越えて", 3, "狂気解放の前に強化と堅固", { beforeBurst: (ctx, u) => { applyStatus(ctx.g, u, S.Empower, 1); applyStatus(ctx.g, u, S.Sturdy, 1); } });
fate("永遠の鎮魂歌", 2, "狂気解放の前に敵全員に鈍化1", { beforeBurst: (ctx, u) => { for (const t of foes(ctx.g, u)) applyStatus(ctx.g, t, S.Slow, 1); } });
fate("琥珀色の死", 3, "撃破後、狂気解放のダメージ+25%。消費した行動力1ごとにこのターンのスキルダメージ+10%(最大50%)", {
  onKill: (ctx, u) => setCounter(ctx.g, u, 1),
  powerPct: (g, u, src, asp) => pct(src, asp, BST, Aspect.Damage, counter(g, u) ? 25 : 0) + pct(src, asp, SKL, Aspect.Damage, Math.min(50, 10 * g.players[sideOf(u)].apSpentThisTurn)) });
fate("果てなき殺戮", 5, "「攻撃」+25%。味方が「攻撃」を使うと1枚引く(1ターン2回まで)", {
  powerPct: (_g, _u, src, asp) => pct(src, asp, ATK, Aspect.Damage, 25),
  onAllyAttack: (ctx, u) => { const n = gu(ctx.g, u, U.FateTurnUsed); if (n < 2) { su(ctx.g, u, U.FateTurnUsed, n + 1); draw(ctx.g, sideOf(u), 1); } } });
fate("暴風雨の中で", 2, "狂気解放後、「不平等な交換」を手札へ", { afterBurst: (ctx, u) => { gainCard(ctx.g, sideOf(u), cardId("不平等な交換"), -1); } });
fate("珊瑚の女の死", 2, "味方が死亡すると敵全員に出血6。装備者の死亡時は追加で6", {
  onAllyDeath: (ctx, u) => { for (const t of foes(ctx.g, u)) applyStatus(ctx.g, t, S.Bleed, 6); },
  onDeath: (ctx, u) => { for (const t of foes(ctx.g, u)) applyStatus(ctx.g, t, S.Bleed, 12); } });
const torch = (ctx: Ctx, u: number) => { if (gs(ctx.g, u, S.Barrier) === 0) applyStatus(ctx.g, u, S.Barrier, 1); else gainMadness(ctx.g, u, 20); };
fate("聖火の導き", 3, "装備時とターン開始時、バリアがなければバリア1、あれば狂気20", { onEquip: torch, onTurnStart: torch });
fate("蒼白の末裔", 2, "毎ターン初めてアクティブダメージを受けた後、その相手に纏着8ダメージ", {
  onDamaged: (ctx, u, atk) => { if (alive(ctx.g, atk) && sideOf(atk) !== sideOf(u) && once(ctx.g, u)) hit(uc(ctx, u), atk, 8, { kind: DK.Entangle }); } });
fate("捕食者の子守唄", 2, "「攻撃」+50%。狂気解放後に20回復", {
  powerPct: (_g, _u, src, asp) => pct(src, asp, ATK, Aspect.Damage, 50), afterBurst: (ctx, u) => { heal(uc(ctx, u), u, 20); } });
fate("薔薇の名において", 5, "狂気解放のダメージ・治癒・シールド+50%", { powerPct: (_g, _u, src, asp) => pct(src, asp, BST, Aspect.All, 50) });
fate("鎖を断ち切る日", 3, "狂気解放の前にデバフ解除、蓄力5", { beforeBurst: (ctx, u) => { cleanse(uc(ctx, u), ctx.g, u, "debuff"); applyStatus(ctx.g, u, S.Charge, 5); } });
fate("深紅に沈む", 3, "装備時に特効1。ライフを失った時、25%未満なら堅固と強化", {
  onEquip: (ctx, u) => applyStatus(ctx.g, u, S.SpecialEff, 1),
  onLoseLife: (ctx, u) => { if (gu(ctx.g, u, U.Hp) * 4 < gu(ctx.g, u, U.MaxHp)) { applyStatus(ctx.g, u, S.Sturdy, 1); applyStatus(ctx.g, u, S.Empower, 1); } } });
fate("花香る世界を願って", 3, "死亡時と続く2ターンの終了時、他の味方に羽の種8と同量のライフ", {
  onDeath: (ctx, u) => {
    const side = sideOf(u);
    for (const v of livingOf(ctx.g, side)) { featherSeed(ctx.g, v, 8); healFlat(ctx.g, v, 8); }
    for (const n of [1, 2]) ctx.g.delayed.push({ side, timing: 1, turnsLeft: n, kind: DelayedKind.Other, sourceUnit: u, targetUnit: -1, effectId: DELAY_FEATHER, value: 8 });
  } });
fate("縛られた歌", 1, "「攻撃」で当てた1体ごとに行動力1", { onAttackAfter: (ctx, u, _t, _d, hits) => { ctx.g.players[sideOf(u)].ap += hits; } });
fate("職責", 4, "狂気解放後、他の味方に狂気25。あふれた分の半分は自分に", {
  afterBurst: (ctx, u) => {
    let over = 0;
    // 虚無の味方に配った分は余りにならず消える。余りは狂気100であふれた分だけ(実機 2026-12-14 v2 F3④)
    for (const v of allies(ctx.g, u)) if (v !== u && gs(ctx.g, v, S.Void) === 0) over += 25 - gainMadness(ctx.g, v, 25);
    if (over > 0) gainMadness(ctx.g, u, Math.ceil(over / 2)); // あふれた合計の半分を切り上げ(実機 2026-12-14 09:13)
  } });
fate("精神集中", 4, "ターン終了時、手札の消費が最も高いカード1枚の消費-2。準備1", {
  onTurnEnd: (ctx, u) => {
    const side = sideOf(u);
    const h = ctx.g.players[side].hand;
    if (!h.length) return;
    const c = h.reduce((a, b) => (effCost(ctx.g, side, b) > effCost(ctx.g, side, a) ? b : a));
    c.costMod -= 2;
  } }, { prepare: 1 });
fate("苦しみの呪縛", 2, "毎ターン初めての「攻撃」は追加で毒5ダメージ", {
  onAttackAfter: (ctx, u, t) => { const x = atkTarget(ctx, u, t); if (x >= 0 && once(ctx.g, u)) hit(uc(ctx, u), x, 5, { kind: DK.Poison }); } });
fate("切断と危害", 3, "「攻撃」はライフ+シールドが最も高い敵へ。与えたダメージの150%の出血", {
  overrideAttackTarget: (ctx, u) => { const t = extremeOf(ctx.g, enemySide(sideOf(u)), true); setCounter(ctx.g, u, t + 1); return t; },
  // 出血はバリアで止まっても付く(計算後のダメージの150%。ランク戦の録画 0050:無効化で出血15)
  onAttackAfter: (ctx, u, _t, _dealt, _hits, final) => { const t = counter(ctx.g, u) - 1; if (t >= 0 && alive(ctx.g, t)) applyStatus(ctx.g, t, S.Bleed, Math.floor((final * 3) / 2), true); } }); // final は軟化など込み=二重に掛けない
fate("夜に伏す", 2, "ターン終了時、ライフ+シールドが最も低い敵に出血(行動力上限×2)", {
  onTurnEnd: (ctx, u) => { const t = extremeOf(ctx.g, enemySide(sideOf(u)), false); if (t >= 0) inflict(uc(ctx, u), t, S.Bleed, 2 * ctx.g.players[sideOf(u)].apMax, true); } });
fate("親友へ", 2, "狂気解放後、ライフ+シールドが最も低い味方にバリア3", {
  afterBurst: (ctx, u) => { const v = extremeOf(ctx.g, sideOf(u), false); if (v >= 0) applyStatus(ctx.g, v, S.Barrier, 3); } });
fate("記憶障害", 2, "狂気解放後、行動力2。次のターンから行動力を1前借り(仮:1回)", {
  afterBurst: (ctx, u) => { ctx.g.players[sideOf(u)].ap += 2; ss(ctx.g, u, S.ApBorrow, gs(ctx.g, u, S.ApBorrow) + 1); } });
fate("心の障壁", 2, "狂気解放後、味方全員に15シールド", { afterBurst: (ctx, u) => { for (const v of allies(ctx.g, u)) addShield(uc(ctx, u), v, 15); } });
// 実際の処理(実機 2026-12-14 B3):軟化の敵を優先する処理は無い。「攻撃」は対象を軟化にしてから当たる。
// バリアで止まっても軟化は付き(v2 N1 11:31)、堅固とは相殺する(11:47)。「攻撃」として扱う全体のスキルなら当たる全員に付く(11:47)
fate("臨界点", 3, "「攻撃」は対象を軟化にしてから当たる。装備時とターン終了時に蓄力1", {
  onAttackHitBefore: (ctx, _u, t) => { applyStatus(ctx.g, t, S.Vulnerable, 1); },
  onEquip: (ctx, u) => applyStatus(ctx.g, u, S.Charge, 1), onTurnEnd: (ctx, u) => applyStatus(ctx.g, u, S.Charge, 1) });
fate("貴族の杖", 3, "装備時に自身を昏睡。狂気解放の前に味方全員のデバフ解除", {
  onEquip: (ctx, u) => ss(ctx.g, u, S.Coma, 1), beforeBurst: (ctx, u) => { for (const v of allies(ctx.g, u)) cleanse(uc(ctx, u), ctx.g, v, "debuff"); } });
fate("情報は命", 4, "ターン終了時、「不平等な交換」を山札へ", { onTurnEnd: (ctx, u) => addToDeckRandom(ctx.g, sideOf(u), makeCard(ctx.g, cardId("不平等な交換"), -1)) });
fate("集会の時", 3, "手札上限+1。ターン終了時、手札のランダムなスキルのコピー", {
  handLimit: 1,
  onTurnEnd: (ctx, u) => { const h = ctx.g.players[sideOf(u)].hand.filter((c) => CARDS[c.defId].kind === "skill"); if (h.length) { const c = h[rand(ctx.g, h.length)]; gainCard(ctx.g, sideOf(u), c.defId, c.owner); } } });
fate("存在しない場所", 1, "ターン終了時、他の味方に5シールド", { onTurnEnd: (ctx, u) => { for (const v of allies(ctx.g, u)) if (v !== u) addShield(uc(ctx, u), v, 5); } });
fate("忘却の手", 2, "「攻撃」の対象を選べ、鈍化1(毎ターン最初は2倍)", {
  attackTargetSpec: "enemy",
  onAttackAfter: (ctx, u, t) => { const x = atkTarget(ctx, u, t); if (x >= 0) applyStatus(ctx.g, x, S.Slow, once(ctx.g, u) ? 2 : 1); } });
fate("イサラウの眼差し", 3, "アクティブダメージを受けるたび、他の味方に狂気3", { onDamaged: (ctx, u) => { for (const v of allies(ctx.g, u)) if (v !== u) gainMadness(ctx.g, v, 3); } });
fate("永劫の演奏", 1, "ターン終了時、狂気20を「小さな願い」に変える。足りなければ狂気10", {
  onTurnEnd: (ctx, u) => { if (gu(ctx.g, u, U.Madness) >= 20) { loseMadness(ctx.g, u, 20); gainCard(ctx.g, sideOf(u), cardId("小さな願い"), -1); } else gainMadness(ctx.g, u, 10); } });
fate("雪山が溶けるまで", 2, "スキルのダメージ+25%。狂気解放後、失ったライフの25%回復", {
  powerPct: (_g, _u, src, asp) => pct(src, asp, SKL, Aspect.Damage, 25),
  afterBurst: (ctx, u) => { healFlat(ctx.g, u, Math.floor((gu(ctx.g, u, U.MaxHp) - gu(ctx.g, u, U.Hp)) / 4)); } });
fate("理性の灯火", 2, "味方全員の「攻撃」+25%", { teamPowerPct: (_g, _o, _a, src, asp) => pct(src, asp, ATK, Aspect.Damage, 25) });
fate("暴食", 3, "「攻撃」+25%。攻撃を受けるたび蓄力1", {
  powerPct: (_g, _u, src, asp) => pct(src, asp, ATK, Aspect.Damage, 25),
  onDamaged: (ctx, u) => { applyStatus(ctx.g, u, S.Charge, 1); } }); // アクティブダメージなら「攻撃」以外でも反応(実機 2026-12-14 v2 B2)
fate("狂乱", 2, "「攻撃」で狂気15", { onAttackAfter: (ctx, u) => { gainMadness(ctx.g, u, 15); } });
fate("寵愛", 1, "「攻撃」+50%、対象を選べる", { attackTargetSpec: "enemy", powerPct: (_g, _u, src, asp) => pct(src, asp, ATK, Aspect.Damage, 50) });
fate("湧出", 2, "狂気解放後、2枚引く", { afterBurst: (ctx, u) => { draw(ctx.g, sideOf(u), 2); } });
fate("錯乱", 3, "装備時に自身を昏睡。狂気解放の前に敵全員のバフ解除", {
  onEquip: (ctx, u) => ss(ctx.g, u, S.Coma, 1), beforeBurst: (ctx, u) => { for (const t of foes(ctx.g, u)) cleanse(uc(ctx, u), ctx.g, t, "buff"); } });
fate("呟き", 3, "スキル使用時とターン終了時に狂気10", { onSkillAfter: (ctx, u) => { gainMadness(ctx.g, u, 10); }, onTurnEnd: (ctx, u) => { gainMadness(ctx.g, u, 10); } });
const hope = (ctx: Ctx, u: number) => { const v = mostHpLost(ctx.g, sideOf(u)); if (v >= 0) heal(uc(ctx, u), v, 3); };
fate("希望", 1, "スキル使用時とターン終了時、ライフ損失が最も多い味方を3回復", { onSkillAfter: hope, onTurnEnd: hope });
fate("悟り", 2, "毎ターン最初の2枚のスキルの消費-1(仮:装備者のカード)", {
  modCost: (g, u, c, cost) => (CARDS[c.defId].kind === "skill" && g.players[sideOf(u)].skillsPlayed < 2 ? cost - 1 : cost) });
fate("懲罰", 4, "狂気解放後、敵全員に麻痺3ダメージ", { afterBurst: (ctx, u) => { for (const t of foes(ctx.g, u)) hit(uc(ctx, u), t, 3, { kind: DK.Paralyze }); } });
fate("庇護", 2, "ターン終了時、味方全員を4回復", { onTurnEnd: (ctx, u) => { for (const v of allies(ctx.g, u)) heal(uc(ctx, u), v, 4); } });
fate("追放", 2, "ターン終了時、12シールド", { onTurnEnd: (ctx, u) => { addShield(uc(ctx, u), u, 12); } });
fate("熟成", 3, "ターン終了時に幻視1枚。手札の幻視2枚ごとに「小さな願い」1枚に合成", {
  onTurnEnd: (ctx, u) => {
    const side = sideOf(u);
    gainCard(ctx.g, side, cardId("幻視"), -1);
    const v = cardId("幻視");
    const n = ctx.g.players[side].hand.filter((c) => c.defId === v).length;
    const pairs = Math.floor(n / 2);
    if (!pairs) return;
    let k = pairs * 2;
    ctx.g.players[side].hand = ctx.g.players[side].hand.filter((c) => !(c.defId === v && k-- > 0));
    for (let i = 0; i < pairs; i++) gainCard(ctx.g, side, cardId("小さな願い"), -1);
  } });
fate("強欲", 2, "ターン終了時、1枚引く", { onTurnEnd: (ctx, u) => { draw(ctx.g, sideOf(u), 1); } });
fate("洞察", 3, "毎ターン、相手の1枚目のスキルの消費-1のコピーを手札へ", {
  onEnemySkill: (ctx, u, c) => { if (ctx.g.players[sideOf(u)].enemySkillsThisTurn === 1) { const x = gainCard(ctx.g, sideOf(u), c.defId, u); if (x) x.costMod = c.costMod - 1; } } });
fate("パートナーの特訓", 3, "ターン終了時、「啓示」を手札へ", { onTurnEnd: (ctx, u) => { gainCard(ctx.g, sideOf(u), cardId("啓示"), -1); } });
// 入学の日も装備者の力・強化は乗り、特効は乗らない(開発者 2026-12-14 17:03)
const school = (ctx: Ctx, u: number) => { const t = backOf(ctx.g, enemySide(sideOf(u))); if (t >= 0) hit(uc(ctx, u), t, 10, { noEff: true }); };
fate("入学の日", 3, "装備時とターン終了時、後列の敵に10ダメージ", { onEquip: school, onTurnEnd: school });
fate("箱の中の童心", 2, "装備時に15シールドと狂気15。ターン終了時に装備が外れ手札へ戻り、次は+10", {
  onEquip: (ctx, u) => { const b = ctx.g.players[sideOf(u)].boxChildBonus; addShieldFlat(ctx.g, u, 15 + b); gainMadness(ctx.g, u, 15 + b); },
  onTurnEnd: (ctx, u) => {
    const side = sideOf(u);
    su(ctx.g, u, U.FateDefId, 0);
    ctx.g.players[side].boxChildBonus += 10;
    gainCard(ctx.g, side, cardId("箱の中の童心"), -1);
  } });
fate("カウントダウン", 1, "装備時にカウントダウン3", { onEquip: (ctx, u) => ss(ctx.g, u, S.Countdown, 3) });
const gamble = (ctx: Ctx, u: number) => {
  const r = rand(ctx.g, 3);
  if (r === 0) { gainMadness(ctx.g, u, 10); applyStatus(ctx.g, u, S.Slow, 1); }
  else if (r === 1) gainMadness(ctx.g, u, 15);
  else { gainMadness(ctx.g, u, 20); gainCard(ctx.g, sideOf(u), cardId("啓示"), -1); }
};
fate("ギャンブルの知恵", 3, "装備時とターン開始時、ランダム:狂気10と鈍化/狂気15/狂気20と啓示", { onEquip: gamble, onTurnStart: gamble });
fate("星天の獣", 3, "「攻撃」+50%。狂気解放後、力+1と「攻撃」+25%(合計で最大+100%)", {
  powerPct: (g, u, src, asp) => pct(src, asp, ATK, Aspect.Damage, 50 + counter(g, u)),
  afterBurst: (ctx, u) => { applyStatus(ctx.g, u, S.Strength, 1); setCounter(ctx.g, u, Math.min(50, counter(ctx.g, u) + 25)); } });
fate("騎士の心", 3, "スキル使用時に堅固", { onSkillAfter: (ctx, u) => applyStatus(ctx.g, u, S.Sturdy, 1) });
fate("死を超える", 3, "狂気解放後、35回復", { afterBurst: (ctx, u) => { heal(uc(ctx, u), u, 35); } });
fate("時を遡る時計", 1, "狂気解放後、前のターンに最後に使ったスキルを手札へ(消費-1)。複数回はさらに前へ", {
  // 環行・ラモンナの狂気解放と同じ枠(同じ履歴を2回は拾えない。開発者 2026-12-14 22:07)
  afterBurst: (ctx, u) => { for (const id of takeHistory(ctx.g, sideOf(u), 1, 1)) { const c = gainCard(ctx.g, sideOf(u), id, u); if (c) c.costMod -= 1; } } });
fate("無声の宴", 3, "ターン開始時にバフの不思議な効果。敵が毎ターン初めてキーオーダーを使うと「華麗な光景」を手札へ", {
  onTurnStart: (ctx, u) => mystery(ctx.g, u, true),
  onEnemyKeyOrder: (ctx, u) => { if (ctx.g.players[sideOf(u)].enemyKeyOrdersThisTurn === 1) gainCard(ctx.g, sideOf(u), cardId("華麗な光景"), -1); } });
fate("欲望の海", 2, "「攻撃」の対象を選べ、対象の狂気-20", { attackTargetSpec: "enemy", onAttackAfter: (ctx, u, t) => { const x = atkTarget(ctx, u, t); if (x >= 0) loseMadness(ctx.g, x, 20); } });
fate("幸運の時", 1, "狂気解放後、スキルを1枚引き、そのコピーを2枚", {
  afterBurst: (ctx, u) => {
    const side = sideOf(u), p = ctx.g.players[side];
    const i = p.deck.map((c) => CARDS[c.defId].kind).lastIndexOf("skill");
    if (i < 0) return;
    const [c] = p.deck.splice(i, 1);
    if (!pushHand(ctx.g, side, c)) { p.deck.splice(i, 0, c); return; }
    for (let k = 0; k < 2; k++) gainCard(ctx.g, side, c.defId, c.owner);
  } });
const rinne = (ctx: Ctx, u: number) => { if (gs(ctx.g, u, S.Barrier) === 0) applyStatus(ctx.g, u, S.Barrier, 1); else applyStatus(ctx.g, u, S.Empower, 1); };
fate("隠世の輪廻", 2, "装備時とターン開始時、バリアがなければバリア1、あれば強化", { onEquip: rinne, onTurnStart: rinne });
fate("虚無に堕ちた人形", 4, "毎ターン初めて攻撃を受けた時、攻撃者に虚無", { onDamaged: (ctx, u, atk) => { if (alive(ctx.g, atk) && once(ctx.g, u)) applyStatus(ctx.g, atk, S.Void, 1); } });
fate("疼痛の鰭", 1, "「攻撃」は重傷を与え+100%、自身はダメージの半分のライフを失う", {
  powerPct: (_g, _u, src, asp) => pct(src, asp, ATK, Aspect.Damage, 100),
  onAttackAfter: (ctx, u, t, dealt) => { const x = atkTarget(ctx, u, t); if (x >= 0) applyStatus(ctx.g, x, S.Grief, 1); loseLife(uc(ctx, u), u, Math.floor(dealt / 2)); } });
fate("海の夢", 1, "ライフを失って得る狂気が2倍", { madnessOnLoseLifeMul: 2 });
fate("信仰の力", 3, "狂気解放の前に味方全員を強化", { beforeBurst: (ctx, u) => { for (const v of allies(ctx.g, u)) applyStatus(ctx.g, v, S.Empower, 1); } });
fate("巨人の刃", 2, "毎ターン最初に使う自身のスキルのダメージ+50%", {
  powerPct: (g, u, src, asp) => pct(src, asp, SKL, Aspect.Damage, gu(g, u, U.FateTurnUsed) ? 0 : 50),
  onSkillAfter: (ctx, u) => su(ctx.g, u, U.FateTurnUsed, 1) });
fate("秘められた誕生", 3, "ターン終了時、残りの行動力を使い、狂気10+使った行動力1ごとに10", {
  onTurnEnd: (ctx, u) => { const p = ctx.g.players[sideOf(u)]; const n = p.ap; p.ap = 0; gainMadness(ctx.g, u, 10 + 10 * n); } });
const godKing = (ctx: Ctx, u: number) => ctx.g.delayed.push({ side: sideOf(u), timing: 0, turnsLeft: 1, kind: DelayedKind.Madness, sourceUnit: u, targetUnit: u, effectId: DELAY_MADNESS, value: 20 });
fate("神王の讃歌", 4, "装備時に狂気30。味方の狂気解放の後、遅延:狂気20", {
  onEquip: (ctx, u) => { gainMadness(ctx.g, u, 30); }, afterBurst: godKing, onAllyBurst: (ctx, u) => godKing(ctx, u) });
const feast = (ctx: Ctx, u: number) => {
  const eh = ctx.g.players[enemySide(sideOf(u))].hand;
  for (const t of foes(ctx.g, u)) inflict(uc(ctx, u), t, S.Bleed, 2 + 2 * eh.filter((c) => c.owner === t).length, true);
};
fate("狂魔の宴", 3, "装備時とターン開始時、敵全員に出血2(その敵の手札1枚ごとに+2)", { onEquip: feast, onTurnStart: feast });
fate("冬の夜の追憶", 3, "ターン終了時、10シールドと狂気10", { onTurnEnd: (ctx, u) => { addShield(uc(ctx, u), u, 10); gainMadness(ctx.g, u, 10); } });
fate("暴食寓話", 2, "狂気解放後、遅延:味方全員を15回復", {
  afterBurst: (ctx, u) => { ctx.g.delayed.push({ side: sideOf(u), timing: 0, turnsLeft: 1, kind: DelayedKind.Heal, sourceUnit: u, targetUnit: -1, effectId: DELAY_HEAL_ALL, value: 15 }); } });
const tablet = (ctx: Ctx, u: number) => {
  if (gs(ctx.g, u, S.Barrier) === 0) { applyStatus(ctx.g, u, S.Barrier, 1); return; }
  const c = bestCostSkill(ctx.g, sideOf(u), -1); if (c) c.costMod -= 1;
};
fate("神言の石板", 2, "装備時とターン開始時、バリアがなければバリア1、あれば手札の最も重いスキルの消費-1", { onEquip: tablet, onTurnStart: tablet });
fate("慈悲の育み", 3, "ターン終了時、狂気が最も低い味方に狂気8、ライフ損失が最も多い味方を8回復", {
  onTurnEnd: (ctx, u) => {
    const al = allies(ctx.g, u);
    if (!al.length) return;
    gainMadness(ctx.g, al.reduce((a, b) => (gu(ctx.g, b, U.Madness) < gu(ctx.g, a, U.Madness) ? b : a)), 8);
    const v = mostHpLost(ctx.g, sideOf(u)); if (v >= 0) heal(uc(ctx, u), v, 8);
  } });
fate("迷いの道", 2, "狂気解放後、敵全員に出血10", { afterBurst: (ctx, u) => { for (const t of foes(ctx.g, u)) inflict(uc(ctx, u), t, S.Bleed, 10, true); } });
fate("核溶解", 2, "ターン終了時、反撃6", { onTurnEnd: (ctx, u) => applyStatus(ctx.g, u, S.Counter, 6) });
fate("計算不能な演算", 2, "狂気解放後、25シールド、他の味方に狂気10", {
  afterBurst: (ctx, u) => { addShield(uc(ctx, u), u, 25); for (const v of allies(ctx.g, u)) if (v !== u) gainMadness(ctx.g, v, 10); } });
fate("マジックショー", 3, "狂気解放の前に、お互いに手札を全部捨て、捨てた枚数+1枚引く", {
  beforeBurst: (ctx, u) => { for (const side of [0, 1] as const) { const n = discardWhere(uc(ctx, u), side, () => true); draw(ctx.g, side, n + 1); } } });
fate("詩の結び", 5, "スキルのダメージ・治癒・シールド+50%。スキル使用後、バリアがなければバリア1", {
  powerPct: (_g, _u, src, asp) => pct(src, asp, SKL, Aspect.All, 50),
  onSkillAfter: (ctx, u) => { if (gs(ctx.g, u, S.Barrier) === 0) applyStatus(ctx.g, u, S.Barrier, 1); } });
fate("回れ回れ", 3, "毎ターン初めてスキルを使った後、消費-1のコピーを山札へ", {
  onSkillAfter: (ctx, u, c) => { if (once(ctx.g, u)) { const x = makeCard(ctx.g, c.defId, u); x.costMod = c.costMod - 1; addToDeckRandom(ctx.g, sideOf(u), x); } } });
fate("至高の秘蔵品", 3, "装備時に自身へ纏着3ダメージ。死亡した味方1体ごとに特効3", {
  onEquip: (ctx, u) => { hit(uc(ctx, -1), u, 3, { kind: DK.Entangle }); if (alive(ctx.g, u)) applyStatus(ctx.g, u, S.SpecialEff, 3 * deadCount(ctx.g, sideOf(u))); },
  onAllyDeath: (ctx, u) => applyStatus(ctx.g, u, S.SpecialEff, 3) });
fate("女王の戒律", 4, "ターン開始時、自身を重傷にし罪の印8。ターン終了時、堅固", {
  onTurnStart: (ctx, u) => {
    applyStatus(ctx.g, u, S.Grief, 1);
    applyStatus(ctx.g, u, S.SinMark, 8);
    su(ctx.g, u, U.MaxHp, Math.max(1, gu(ctx.g, u, U.MaxHp) - 8)); su(ctx.g, u, U.Hp, Math.min(gu(ctx.g, u, U.Hp), gu(ctx.g, u, U.MaxHp)));
  },
  onTurnEnd: (ctx, u) => applyStatus(ctx.g, u, S.Sturdy, 1) });
fate("耐え難き自由", 4, "手札上限+2。狂気解放後、行動力3", { handLimit: 2, afterBurst: (ctx, u) => { ctx.g.players[sideOf(u)].ap += 3; } });
fate("35mmの魔法", 2, "狂気解放後、挑発と25シールド", { afterBurst: (ctx, u) => { applyStatus(ctx.g, u, S.Taunt, 1); addShield(uc(ctx, u), u, 25); } });
fate("鏡の中の人", 1, "スキルの後、次の「攻撃」はランダムな対象に変わり、追加でランダムな1体を攻撃(仮)", {
  onSkillAfter: (ctx, u) => ss(ctx.g, u, S.MirrorNextAtk, 1),
  overrideAttackTarget: (ctx, u, t) => (gs(ctx.g, u, S.MirrorNextAtk) ? randomLiving(ctx.g, enemySide(sideOf(u))) : t),
  onAttackAfter: (ctx, u) => {
    if (!gs(ctx.g, u, S.MirrorNextAtk)) return;
    ss(ctx.g, u, S.MirrorNextAtk, 0);
    const t = randomLiving(ctx.g, enemySide(sideOf(u)));
    if (t >= 0) hit({ ...ctx, self: u }, t, 10);
  } });
fate("銀ダラの決意", 1, "ターン終了時、他の覚醒体のカードを1枚捨て、捨てたら2枚引く", {
  onTurnEnd: (ctx, u) => {
    const side = sideOf(u);
    const h = ctx.g.players[side].hand.filter((c) => c.owner >= 0 && c.owner !== u);
    if (!h.length) return;
    const x = h[rand(ctx.g, h.length)];
    if (discardWhere(uc(ctx, u), side, (c) => c === x)) draw(ctx.g, side, 2);
  } });
fate("深海の呼び声", 2, "「攻撃」の対象を選べる。攻撃の前に、対象の解除できるバフを後ろの覚醒体へ移す", {
  attackTargetSpec: "enemy",
  onAttackBefore: (ctx, u, t) => {
    const x = atkTarget(ctx, u, t), b = x >= 0 ? behind(ctx.g, x) : -1;
    if (x < 0 || b < 0) return;
    for (const s of REMOVABLE_BUFFS_LIST) { const n = gs(ctx.g, x, s); if (n) { ss(ctx.g, x, s, 0); applyStatus(ctx.g, b, s, n); } }
  } });
fate("熱い別れのキス", 3, "手札上限+2。狂気解放後、狂気30", { handLimit: 2, afterBurst: (ctx, u) => { gainMadness(ctx.g, u, 30); } });
const rotate = (ctx: Ctx, u: number) => {
  const sk = CHAR_LIST[ctx.g.charIds[u]].skills.map(cardId);
  for (const c of ctx.g.players[sideOf(u)].hand) {
    const i = sk.indexOf(c.defId);
    if (c.owner === u && i >= 0) c.defId = sk[(i + sk.length - 1) % sk.length]; // デッキ欄の下から上へ(欄の並び 3→2→1→3。ダフォダイルなら消費で 1→2→3→1:次元の追跡→千面重畳→魂の追撃→次元の追跡。開発者 2026-12-14 22:07)
  }
};
fate("昔日の花と詩", 1, "装備時と「攻撃」使用時、手札の装備者の非派生スキルが順番に他のスキルに変わる", { onEquip: rotate, onAttackAfter: (ctx, u) => rotate(ctx, u) });
fate("百万の寵愛の眼", 1, "敵の死亡後、特効1。その敵の最も重いスキルに虚無を付けて手札へ", {
  onEnemyDeath: (ctx, u, dead) => {
    applyStatus(ctx.g, u, S.SpecialEff, 1);
    const sk = CHAR_LIST[ctx.g.charIds[dead]].skills.map((k) => CARDS[cardId(k)]).filter((d) => typeof d.cost === "number");
    if (sk.length) { const d = sk.reduce((a, b) => ((b.cost as number) > (a.cost as number) ? b : a)); const c = gainCard(ctx.g, sideOf(u), d.id, u); if (c) c.flags |= 2; }
  } });
fate("氷河の眠り", 1, "装備時に極上の睡眠3", { onEquip: (ctx, u) => ss(ctx.g, u, S.BlissfulSleep, 3) });
// 札そのものが幻影(装備した後は手札に戻り、ターン終了時に手札にあれば捨てる。実機 2026-12-14 F2②)
fate("運命のルーレット", 3, "スキルのダメージ・治癒・シールド+10〜30%。幻影", { powerPct: (g, _u, src, asp) => (src & SKL && asp ? 10 + rand(g, 21) : 0) }, { phantom: true });
fate("真理の門", 2, "装備者のスキルを初めて使った後、装備者のスキルを1枚引く(毎ターン1回)", {
  onSkillAfter: (ctx, u) => {
    if (!once(ctx.g, u)) return;
    const p = ctx.g.players[sideOf(u)];
    const i = p.deck.findLastIndex((c) => c.owner === u && CARDS[c.defId].kind === "skill");
    if (i >= 0 && pushHand(ctx.g, sideOf(u), p.deck[i])) p.deck.splice(i, 1);
  } });
fate("羊飼いの杖", 1, "毎ターン初めての狂気解放の後、一時的な特効+3", { afterBurst: (ctx, u) => { if (once(ctx.g, u)) applyStatus(ctx.g, u, S.TempSpecialEff, 3); } });
const hat = (ctx: Ctx, u: number) => { const t = extremeOf(ctx.g, enemySide(sideOf(u)), false); if (t >= 0) inflict(uc(ctx, u), t, S.CardInhibit, 7, true); };
fate("魔女のつば広帽子", 1, "ターン開始時、ライフ+シールドが最も低い敵にカード阻害7。撃破した後にも1回", { onTurnStart: hat, onKill: (ctx, u) => hat(ctx, u) });
fate("汚泥の中の童話", 3, "攻撃・スキル・狂気解放のダメージ・治癒・シールド+15〜35%", { powerPct: (g, _u, src) => (src & ASB ? 15 + rand(g, 21) : 0) });
fate("催眠の振り子", 3, "狂気解放後、狂気が最も高い敵から狂気30を失わせ、虚無", {
  afterBurst: (ctx, u) => {
    const fs = foes(ctx.g, u);
    if (!fs.length) return;
    const t = fs.reduce((a, b) => (gu(ctx.g, b, U.Madness) > gu(ctx.g, a, U.Madness) ? b : a));
    loseMadness(ctx.g, t, 30); applyStatus(ctx.g, t, S.Void, 1);
  } });
fate("海上の導き手", 1, "ターン終了時、ライフが最も少ない味方を7回復", {
  onTurnEnd: (ctx, u) => { const al = allies(ctx.g, u); if (al.length) heal(uc(ctx, u), al.reduce((a, b) => (gu(ctx.g, b, U.Hp) < gu(ctx.g, a, U.Hp) ? b : a)), 7); } });
fate("孤高の羽", 1, "ターン終了時、ライフ+シールドが最も低い味方に「黒い羽」", {
  onTurnEnd: (ctx, u) => { const v = extremeOf(ctx.g, sideOf(u), false); if (v >= 0) gainCard(ctx.g, sideOf(u), cardId("黒い羽"), v); } });
fate("珍味", 1, "狂気解放後、自身のスキルを優先して1枚引き、消費-2", {
  afterBurst: (ctx, u) => {
    const p = ctx.g.players[sideOf(u)];
    let i = p.deck.findLastIndex((c) => c.owner === u && CARDS[c.defId].kind === "skill");
    if (i < 0) i = p.deck.length - 1;
    if (i < 0) return;
    const c = p.deck[i];
    if (!pushHand(ctx.g, sideOf(u), c)) return;
    p.deck.splice(i, 1);
    c.costMod -= 2;
  } });
fate("迫る太陽", 2, "「攻撃」で行動力1。スキルのダメージ+25%", {
  onAttackAfter: (ctx, u) => { ctx.g.players[sideOf(u)].ap += 1; },
  powerPct: (_g, _u, src, asp) => pct(src, asp, SKL, Aspect.Damage, 25) });

void fateIds; void unitsOf; void applyMystery; void addShield;
