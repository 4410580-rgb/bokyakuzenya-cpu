// キーオーダー(試作分以外の31種と、効果で出るキーオーダー扱いのカード)。行動力消費は0
import { S, U, DelayedKind, type Ctx } from "../types.ts";
import { card, cardId, keyOrderIds, fateIds, CARDS, CHAR_LIST } from "../registry.ts";
import {
  hit, enemySide, gainMadness, draw, applyStatus, gs, gu, su, ss, alive, livingOf, heal, addShield, DK, gainCard,
  cleanse, behind, rand, discardWhere, addDelayed, registerDelayed, revive, applyMystery, makeCard, addToDeckRandom,
  equipFateById, ownerOfSkill, effCost, unitsOf, pushHand, killUnit,
splitDamage, } from "../core.ts";

const enemies = (ctx: Ctx) => livingOf(ctx.g, enemySide(ctx.side));
const allies = (ctx: Ctx) => livingOf(ctx.g, ctx.side);
const p = (ctx: Ctx) => ctx.g.players[ctx.side];
function randomKOs(ctx: Ctx, n: number, except: string): number[] {
  const pool = keyOrderIds().filter((id) => CARDS[id].key !== except && !CARDS[id].derived);
  const out: number[] = [];
  while (out.length < n && pool.length) out.push(pool.splice(rand(ctx.g, pool.length), 1)[0]);
  return out;
}
const KO = (key: string, text: string, target: Parameters<typeof card>[0]["target"], play: Parameters<typeof card>[0]["play"], extra: Partial<Parameters<typeof card>[0]> = {}) =>
  card({ key, name: key, kind: "keyOrder", cost: 0, target, text, play, ...extra });

const DELAY_ATTACKS = registerDelayed((ctx, d) => { for (let i = 0; i < 2; i++) gainCard(ctx.g, ctx.side, cardId("攻撃"), d.targetUnit); });
const DELAY_GODWORK = registerDelayed((ctx, d) => {
  const u = d.targetUnit;
  applyStatus(ctx.g, u, S.Empower, 1); applyStatus(ctx.g, u, S.Sturdy, 1); applyStatus(ctx.g, u, S.Charge, 3);
});

KO("頭の中の音", "味方全員に15シールド", "none", (ctx) => { for (const u of allies(ctx)) addShield(ctx, u, 15); });
KO("小さな願い", "味方1体に狂気20", "ally", (ctx, a) => { gainMadness(ctx.g, a.target, 20); });
KO("純白の出会い", "手札を全部捨て同数を引く。手札が空ならランダムなキーオーダー2枚", "none", (ctx) => {
  const n = discardWhere(ctx, ctx.side, () => true);
  if (n === 0) for (const id of randomKOs(ctx, 2, "純白の出会い")) gainCard(ctx.g, ctx.side, id, -1);
  else draw(ctx.g, ctx.side, n);
});
KO("注射の加護", "味方1体を25回復", "ally", (ctx, a) => { heal(ctx, a.target, 25); });
KO("腐敗の饗宴", "味方1体に24シールド→対象は死亡し、そのライフを回復・シールドをシールドとして他の味方に分配。唯一の生存者なら強化と堅固", "ally", (ctx, a) => {
  const others = allies(ctx).filter((u) => u !== a.target);
  if (!others.length) { applyStatus(ctx.g, a.target, S.Empower, 1); applyStatus(ctx.g, a.target, S.Sturdy, 1); return; }
  const g = ctx.g;
  addShield(ctx, a.target, 24);
  // 実際の処理(開発者 04:33・04:35):ライフとシールドを覚える → 対象が死亡 → 他の味方に回復とシールドで分配
  const hp = gu(g, a.target, U.Hp), sh = gu(g, a.target, U.Shield);
  if (!killUnit(ctx, a.target)) su(g, a.target, U.Shield, 0); // 死亡を抵抗した(極夜と暁)時はシールドが消える(04:35)
  const live = others.filter((u) => gu(g, u, U.Alive) > 0);
  if (!live.length) return;
  // 均等・端数は切り上げ(開発者 04:37)。重傷・死闘で減らない(開発者 04:37「はず。暫定で」)。キーオーダーは「プレイヤーが使う扱い」で特効も掛からない(v2 A3③ 11:07)
  const eh = Math.ceil(hp / live.length), es = Math.ceil(sh / live.length);
  for (const u of live) {
    su(g, u, U.Hp, Math.min(gu(g, u, U.MaxHp), gu(g, u, U.Hp) + eh));
    su(g, u, U.Shield, gu(g, u, U.Shield) + es);
  }
});
KO("回帰の扉を越え", "味方全員のライフとシールドを前のターン開始時に戻す。最大ライフ-20、特効減少2、狂気半減", "none", (ctx) => {
  const g = ctx.g;
  // 死んでいる味方も、前のターン開始時に生きていれば戻る(ランク戦の録画 0072:自1 がライフ71で復活・山札+5)。
  // 前のターン開始時にも死んでいた味方は戻らない(開発者 2026-12-14 15:4x)。狂気は死ぬ前のままを半分にする
  // 戻った味方の最大ライフは、死ぬ前の最大ライフ−20(お試し戦闘 16:50:夢遊の異界で130の猫 → 110。初めの値には戻らない)
  for (const u of unitsOf(ctx.side)) if (!alive(g, u) && gu(g, u, U.PrevTurnHp) > 0) { const mx = gu(g, u, U.MaxHp); if (revive(ctx, u, gu(g, u, U.PrevTurnHp))) su(g, u, U.MaxHp, mx); }
  for (const u of allies(ctx)) {
    su(g, u, U.MaxHp, Math.max(1, gu(g, u, U.MaxHp) - 20));
    su(g, u, U.Hp, Math.max(1, Math.min(gu(g, u, U.MaxHp), gu(g, u, U.PrevTurnHp))));
    su(g, u, U.Shield, gu(g, u, U.PrevTurnShield));
    applyStatus(g, u, S.SpecialEffDown, 2);
    su(g, u, U.Madness, Math.floor(gu(g, u, U.Madness) / 2));
  }
});
KO("永遠の執念", "味方1体を復活させ、昏睡と20シールド", "allyDead", (ctx, a) => {
  if (revive(ctx, a.target, 1)) { ss(ctx.g, a.target, S.Coma, 1); addShield(ctx, a.target, 20); }
});
KO("不朽の葬儀", "遅延:味方1体に「攻撃」を2枚", "ally", (ctx, a) => {
  addDelayed(ctx.g, { side: ctx.side, kind: DelayedKind.Other, sourceUnit: -1, targetUnit: a.target, effectId: DELAY_ATTACKS, value: 0 });
});
KO("唯一の種子", "味方のスキル3枚から1枚選び、消費-1のコピー2枚を山札へ", "none", (ctx) => {
  const pool: number[] = [];
  for (const u of allies(ctx)) for (const k of CHAR_LIST[ctx.g.charIds[u]].skills) pool.push(cardId(k));
  const opts: number[] = [];
  while (opts.length < 3 && pool.length) opts.push(pool.splice(rand(ctx.g, pool.length), 1)[0]);
  if (opts.length) ctx.g.pending = { kind: "pickCopyToDeck", side: ctx.side, sourceUnit: -1, options: opts, costZero: false, costMod: -1, copies: 2 };
});
KO("最後の誓い", "味方1体を堅固、1枚引く", "ally", (ctx, a) => { applyStatus(ctx.g, a.target, S.Sturdy, 1); draw(ctx.g, ctx.side, 1); });
KO("オレッタの宝物", "他のランダムなキーオーダー3枚を山札へ", "none", (ctx) => {
  for (const id of randomKOs(ctx, 3, "オレッタの宝物")) addToDeckRandom(ctx.g, ctx.side, makeCard(ctx.g, id, -1));
});
KO("咆哮する血と砂", "行動力を全部使う。(使った行動力+行動力上限)×7の出血", "enemy", (ctx, a) => {
  // 対象は仮決め(敵1体。ミューズ確認)
  const n = p(ctx).ap; p(ctx).ap = 0; p(ctx).apSpentThisTurn += n;
  applyStatus(ctx.g, a.target, S.Bleed, 7 * (n + p(ctx).apMax));
});
KO("骨を蝕む抱擁", "行動力上限+1", "none", (ctx) => { p(ctx).apMax = Math.min(10, p(ctx).apMax + 1); });
KO("湖畔の回想", "纏着3ダメージ、貫通", "enemy", (ctx, a) => { hit(ctx, a.target, 3, { kind: DK.Entangle, pierce: true }); });
card({ key: "灰霧の正体", name: "灰霧の正体", kind: "keyOrder", cost: "null", retain: true, unplayable: true, target: "none",
  text: "保有:ターン終了時、最後に出したスキルに変化し消費-2。使った後、灰霧の正体を山札へ", play() {},
  retainTurnEnd(ctx, self) {
    const id = ctx.g.players[ctx.side].lastSkillDefId;
    if (!id) return;
    // 持ち主は最後にスキルを出した味方(実機 2026-12-14 E2④)
    const lo = ctx.g.players[ctx.side].lastSkillOwner;
    const owner = lo >= 0 ? lo : ownerOfSkill(ctx.g, ctx.side, id);
    if (owner >= 0 && !alive(ctx.g, owner)) return; // 死んだキャラのスキルには変わらない
    self.defId = id; self.costMod = -2; self.owner = owner;
  },
  retainAfterPlay(ctx, self, played) {
    if (played !== self || self.defId === self.origDefId) return;
    addToDeckRandom(ctx.g, ctx.side, makeCard(ctx.g, self.origDefId, -1));
  } });
KO("真夏の夢", "2枚引く", "none", (ctx) => { draw(ctx.g, ctx.side, 2); });
KO("薔薇の勝利", "味方1体にバリア2、力+1", "ally", (ctx, a) => { applyStatus(ctx.g, a.target, S.Barrier, 2); applyStatus(ctx.g, a.target, S.Strength, 1); });
KO("神の御業", "遅延:味方1体に強化と堅固、蓄力3", "ally", (ctx, a) => {
  addDelayed(ctx.g, { side: ctx.side, kind: DelayedKind.Other, sourceUnit: -1, targetUnit: a.target, effectId: DELAY_GODWORK, value: 0 });
});
KO("すべてが彼女", "合計42ダメージを敵全員に均等に", "none", (ctx) => { splitDamage(ctx, 42); });
KO("海の祭", "敵1体に虚無", "enemy", (ctx, a) => { applyStatus(ctx.g, a.target, S.Void, 1); });
// 実機 2026-12-14:3つの献詩は1度選んだら2度と選べない → 3回まで。3回目(最後の献詩)は2回発動。使うと相手の手札へ移り、選んだ物と回数は引き継ぐ
KO("春の詩集", "献詩:敵全員にデバフの不思議な効果/味方全員にバフの不思議な効果/1枚引き行動力1。同じ献詩は1度だけ、3回目(最後)は2回発動", "none", (ctx, a) => {
  const twice = ctx.card && ctx.card.usesLeft === 1;
  for (let k = 0; k < (twice ? 2 : 1); k++) {
    if (a.choice === 0) for (const t of enemies(ctx)) applyMystery(ctx.g, t, false);
    else if (a.choice === 1) for (const u of allies(ctx)) applyMystery(ctx.g, u, true);
    else { draw(ctx.g, ctx.side, 1); p(ctx).ap += 1; }
  }
}, { uses: 3, choices: 3, choiceOnce: true, choiceLabels: ["敵全員にデバフ", "味方全員にバフ", "1枚引き行動力1"] });
KO("扉の彼方の真実", "味方1体が、敵の手札の行動力消費が最も高いスキルのコピーを2枚獲得(消費-2)", "ally", (ctx, a) => {
  const eh = ctx.g.players[enemySide(ctx.side)].hand.filter((c) => CARDS[c.defId].kind === "skill");
  if (!eh.length) return;
  let best = eh[0];
  for (const c of eh) if (effCost(ctx.g, enemySide(ctx.side), c) > effCost(ctx.g, enemySide(ctx.side), best)) best = c;
  // 写すのはカードの定義だけ(元の準備・消費の減り・青石の玉座は引き継がない。持ち主は選んだ味方。実機 2026-12-14 E2①②)
  for (let i = 0; i < 2; i++) { const c = gainCard(ctx.g, ctx.side, best.origDefId, a.target); if (c) c.costMod = -2; }
});
KO("銀嶺の覚悟", "任意の対象に挑発とバリア3", "any", (ctx, a) => { applyStatus(ctx.g, a.target, S.Taunt, 1); applyStatus(ctx.g, a.target, S.Barrier, 3); });
KO("一発の銃声", "任意の対象にランダムな運命の札を装備させる。使い切っていなければ相手の山札へ。3回使用可能", "any", (ctx, a) => {
  const fs = fateIds().filter((id) => !CARDS[id].unplayable);
  equipFateById(ctx, fs[rand(ctx.g, fs.length)], a.target, true);
  const left = (ctx.card && ctx.card.usesLeft > 0 ? ctx.card.usesLeft : 3) - 1;
  if (left > 0) { const c = makeCard(ctx.g, cardId("一発の銃声"), -1); c.usesLeft = left; addToDeckRandom(ctx.g, enemySide(ctx.side), c); }
});
KO("第四楽章", "鈍化3、貫通", "enemy", (ctx, a) => {
  const b = behind(ctx.g, a.target);
  for (const t of [a.target, b]) if (t >= 0) applyStatus(ctx.g, t, S.Slow, 3);
});
KO("星々の加護", "敵の行動力消費が最も高いスキルを3枚捨てさせ、同数の幻視を与える", "none", (ctx) => {
  const es = enemySide(ctx.side);
  const eh = ctx.g.players[es].hand.filter((c) => CARDS[c.defId].kind === "skill").sort((x, y) => effCost(ctx.g, es, y) - effCost(ctx.g, es, x)).slice(0, 3);
  const n = discardWhere(ctx, es, (c) => eh.includes(c));
  for (let i = 0; i < n; i++) gainCard(ctx.g, es, cardId("幻視"), -1);
});
KO("虚無の疫病", "敵1体に倦怠・軟化・鈍化", "enemy", (ctx, a) => {
  applyStatus(ctx.g, a.target, S.Weaken, 1); applyStatus(ctx.g, a.target, S.Vulnerable, 1); applyStatus(ctx.g, a.target, S.Slow, 1);
});
KO("特別治療", "お互いに3枚引く", "none", (ctx) => { draw(ctx.g, ctx.side, 3); draw(ctx.g, enemySide(ctx.side), 3); });
KO("霧の彼方より", "ランダムな味方の「攻撃」3枚を山札へ、「攻撃」を1枚引く", "none", (ctx) => {
  const al = allies(ctx);
  if (!al.length) return;
  for (let i = 0; i < 3; i++) addToDeckRandom(ctx.g, ctx.side, makeCard(ctx.g, cardId("攻撃"), al[rand(ctx.g, al.length)]));
  const deck = p(ctx).deck;
  for (let i = deck.length - 1; i >= 0; i--) {
    if (CARDS[deck[i].defId].kind === "attack") { if (pushHand(ctx.g, ctx.side, deck[i])) deck.splice(i, 1); break; }
  }
});
KO("不滅の雷光", "味方全員にバリア1", "none", (ctx) => { for (const u of allies(ctx)) applyStatus(ctx.g, u, S.Barrier, 1); });
KO("残忍なる一礼", "味方1体が自身の異なるスキルを2枚獲得。ターン終了時、その味方の手札を全部捨てる", "ally", (ctx, a) => {
  const sk = CHAR_LIST[ctx.g.charIds[a.target]].skills.slice();
  for (let i = 0; i < 2 && sk.length; i++) gainCard(ctx.g, ctx.side, cardId(sk.splice(rand(ctx.g, sk.length), 1)[0]), a.target);
  ss(ctx.g, a.target, S.CruelBowDiscard, 1);
});
KO("すれ違う運命", "味方1体が「黒い羽」を2枚", "ally", (ctx, a) => { for (let i = 0; i < 2; i++) gainCard(ctx.g, ctx.side, cardId("黒い羽"), a.target); });

// ---- 効果で出るキーオーダー扱いのカード ----
card({ key: "啓示", name: "啓示", kind: "keyOrder", cost: "null", derived: true, target: "none", text: "1枚引き、行動力1",
  play(ctx) { draw(ctx.g, ctx.side, 1); p(ctx).ap += 1; } });
card({ key: "華麗な光景", name: "華麗な光景", kind: "keyOrder", cost: "null", derived: true, target: "none", text: "敵全員にデバフの不思議な効果",
  play(ctx) { for (const t of enemies(ctx)) applyMystery(ctx.g, t, false); } });

void gs; void alive; void cleanse; void unitsOf;
