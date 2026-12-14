// 共通カード・どこからでも出るカード・キーオーダー(試作分)
import { S, U, DelayedKind, type Ctx } from "../types.ts";
import { card, keyOrderIds, cardId } from "../registry.ts";
import {
  hit, frontOf, enemySide, gainMadness, draw, applyStatus, gs, gu, su, ss, alive, behind, livingOf,
  heal, discardWhere, rand, DK, addDelayed, registerDelayed, gainCard, sideOf, fateOf, addDelayedHeal,
} from "../core.ts";

/** 「攻撃」として扱うカードのダメージの付け方(ロータン・コスト0 の貫通50%) */
export function atkOpts(ctx: Ctx, extra: { kind?: DK } = {}) {
  const r = ctx.self >= 0 && gs(ctx.g, ctx.self, S.RotanBuff) >= 1;
  return r ? { ...extra, pierce: true, pierceMulPct: 50 } : extra;
}

card({
  key: "攻撃", name: "攻撃", kind: "attack", cost: "null",
  // 運命の札で対象を選べる時だけ選ぶ(寵愛など)
  target: (_ch, g, c) => (c && c.owner >= 0 ? fateOf(g, c.owner)?.attackTargetSpec : undefined) ?? "none",
  play(ctx, a) {
    let t = a.target >= 0 ? a.target : frontOf(ctx.g, enemySide(ctx.side));
    const ov = fateOf(ctx.g, ctx.self)?.overrideAttackTarget;
    if (ov && t >= 0) t = ov(ctx, ctx.self, t);
    if (t >= 0) hit(ctx, t, 10, atkOpts(ctx));
    gainMadness(ctx.g, ctx.self, 20);
  },
});

card({
  key: "幻視", name: "幻視", kind: "keyOrder", cost: 0, derived: true, target: "ally",
  play(ctx, a) { gainMadness(ctx.g, a.target, 10); },
});

card({
  key: "後の先", name: "後の先", kind: "keyOrder", cost: 0, derived: true, target: "none",
  play(ctx) { draw(ctx.g, ctx.side, 3); ctx.g.players[ctx.side].ap += 3; },
});

// ---- キーオーダー(試作分) ----
card({
  key: "儚き永遠", name: "儚き永遠", kind: "keyOrder", cost: 0, target: "enemy",
  play(ctx, a) { hit(ctx, a.target, 8, { kind: DK.ParalyzePoison }); },
});

card({
  key: "鼠の知恵", name: "鼠の知恵", kind: "keyOrder", cost: 0, target: "none",
  play(ctx) {
    const g = ctx.g;
    g.players[ctx.side].ap += 2;
    const f = livingOf(g, ctx.side)[0]; // 自分の最前列(ユーザーの説明)
    if (f !== undefined) ss(g, f, S.ApBorrow, gs(g, f, S.ApBorrow) + 2);
  },
});

card({
  key: "不平等な交換", name: "不平等な交換", kind: "keyOrder", cost: 0, target: "none",
  play(ctx) {
    const g = ctx.g;
    const pool = keyOrderIds().filter((id) => id !== cardId("不平等な交換"));
    const opts: number[] = [];
    while (opts.length < 3 && opts.length < pool.length) {
      const id = pool[rand(g, pool.length)];
      if (!opts.includes(id)) opts.push(id);
    }
    if (opts.length) g.pending = { kind: "pickKeyOrder", side: ctx.side, sourceUnit: -1, options: opts, costZero: false };
  },
});

card({
  key: "新世界に捧ぐ", name: "新世界に捧ぐ", kind: "keyOrder", cost: 0, target: "enemy",
  // 実際の処理(ユーザー確認):敵1体に重傷+貫通。味方全体に遅延治癒10、重傷が解除したシールド・遅延治癒5点ごとに+1
  // その場では回復しない(ランク戦の録画 0063:味方全員に遅延治癒10。開発者 2026-12-14 15:4x)
  play(ctx, a) {
    const g = ctx.g;
    let removed = 0;
    for (const t of [a.target, behind(g, a.target)]) {
      if (t < 0 || !alive(g, t)) continue;
      removed += gu(g, t, U.Shield);
      for (const d of g.delayed) if (d.kind === DelayedKind.Heal && d.targetUnit === t) removed += d.value;
      applyStatus(g, t, S.Grief, 1);
    }
    const n = 10 + Math.floor(removed / 5);
    for (const u of livingOf(g, ctx.side)) addDelayedHeal(ctx, u, n);
  },
});

card({
  key: "巨人の覇道", name: "巨人の覇道", kind: "keyOrder", cost: 0, target: "enemy",
  play(ctx, a) {
    const n = discardWhere(ctx, enemySide(ctx.side), (c) => c.owner === a.target);
    if (n === 0) { ctx.g.players[ctx.side].ap += 1; draw(ctx.g, ctx.side, 1); }
  },
});

// 遅延:ランダムなキーオーダーを1枚(極夜と暁)
export const DELAY_RANDOM_KO = registerDelayed((ctx) => {
  const ids = keyOrderIds();
  gainCard(ctx.g, ctx.side, ids[rand(ctx.g, ids.length)], -1);
});

void su; void sideOf;
