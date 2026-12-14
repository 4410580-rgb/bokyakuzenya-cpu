// 運命の札(Phase 1 の試作8枚)
import { S, U, SourceKind, DelayedKind } from "../types.ts";
import { card, fateIds, CARDS, cardId } from "../registry.ts";
import {
  applyStatus, gs, gu, su, ss, alive, behind, hit, addDelayed, registerDelayed, livingOf, cleanse, heal,
  enemySide, sideOf, rand, DK, DELAY_REVIVE_ID,
} from "../core.ts";
import { DELAY_RANDOM_KO } from "./common.ts";
import * as F from "../rules/formulas.ts";

const ASB = SourceKind.Attack | SourceKind.Skill | SourceKind.Burst;

card({ key: "落日", name: "落日", kind: "fate", cost: 3, target: "allyAny", play() {},
  fate: {
    powerPct: (_g, _u, src) => (src & ASB ? 5 : 0), // ダメージ・治癒・シールドすべて
    // 成長はターン数で決まる(装備した時から5%。付け直しても写しても、その時のターン数で同じ値。実機 2026-12-14 v2 A1②・F3)
    onEquip: (ctx, u) => ss(ctx.g, u, S.Growth, 5 * Math.max(1, ctx.g.players[sideOf(u)].turnsTaken)),
    onTurnStart: (ctx, u) => ss(ctx.g, u, S.Growth, 5 * Math.max(1, ctx.g.players[sideOf(u)].turnsTaken)),
  } });

card({ key: "安息の口づけ", name: "安息の口づけ", kind: "fate", cost: 5, target: "allyAny", play() {},
  fate: {
    onEquip: (ctx, u) => applyStatus(ctx.g, u, S.SpecialEff, 3),
    onKill: (ctx, u, victim, overkill) => {
      // 超過で後ろの敵も倒れたら、余りはさらに後ろへ続く(実機 2026-12-14 09:32)
      // 超過には装備者の倦怠がもう一度掛かる(ランク戦の録画:倦怠のヘロットの32で残り27を倒し、後ろへ3。開発者 15:4x「倦怠が二重に入る」)。
      // 特効は二重に入らない(入れば4)。強化ももう一度掛かる(お試し戦闘 16:43:特効3・強化の「攻撃」41 で残り33 を倒し、後ろへ 8×1.25=10)。
      // 連鎖のたびに掛け直す(お試し戦闘 16:45:41 で残り11 → 30×1.25=38 で残り19 → 19×1.25=24 で残り20 も倒れた。1回だけなら19で残る)
      let rest = overkill, v = victim;
      const scale = (n: number) => {
        if (gs(ctx.g, u, S.Weaken) > 0) n = F.ceilPct(n, 50);
        if (gs(ctx.g, u, S.Empower) > 0) n = F.ceilPct(n, 125);
        return n;
      };
      while (rest > 0) {
        const b = behind(ctx.g, v);
        if (b < 0) break;
        const r = hit({ ...ctx, self: -1, card: null, src: SourceKind.Other }, b, scale(rest), { kind: DK.Normal });
        if (!r.kills) break;
        rest = r.overkill; v = b;
      }
    },
  } });

card({ key: "極夜と暁", name: "極夜と暁", kind: "fate", cost: 2, target: "allyAny", play() {},
  fate: {
    onBeforeDeath: (ctx, u) => {
      const g = ctx.g;
      su(g, u, U.Hp, 1);
      su(g, u, U.FateDefId, 0);
      applyStatus(g, u, S.Barrier, 1);
      if (livingOf(g, sideOf(u)).length === 1) {
        addDelayed(g, { side: sideOf(u), kind: DelayedKind.Other, sourceUnit: u, targetUnit: -1, effectId: DELAY_RANDOM_KO, value: 0 });
      }
      return true;
    },
  } });

card({ key: "活性", name: "活性", kind: "fate", cost: 3, target: "allyAny", play() {},
  fate: {
    onDeath: (ctx, u) => {
      addDelayed(ctx.g, { side: sideOf(u), kind: DelayedKind.Other, sourceUnit: -1, targetUnit: u, effectId: DELAY_REVIVE_ID, value: 20 });
    },
  } });

const DELAY_SAIL = registerDelayed((ctx, d) => {
  if (alive(ctx.g, d.targetUnit)) cleanse({ ...ctx, self: d.targetUnit }, ctx.g, d.targetUnit, "debuff");
});
card({ key: "導きの帆", name: "導きの帆", kind: "fate", cost: 3, target: "allyAny", play() {},
  fate: {
    // 自身がデバフを解除する時、解除できるデバフがなければ10回復
    onCleanse: (ctx, u, removed) => { if (removed === 0) heal({ ...ctx, self: u }, u, 10); },
    onTurnEnd: (ctx, u) => addDelayed(ctx.g, { side: sideOf(u), kind: DelayedKind.Other, sourceUnit: u, targetUnit: u, effectId: DELAY_SAIL, value: 0 }),
  } });

function buryPain(ctx: { g: import("../types.ts").GameState }, u: number) {
  const g = ctx.g;
  const hand = g.players[enemySide(sideOf(u))].hand;
  const idx: number[] = hand.map((_, i) => i);
  for (let i = 0; i < 2 && idx.length; i++) {
    const c = hand[idx.splice(rand(g, idx.length), 1)[0]];
    c.buriedPain += 6;
    c.buriedPainSide = sideOf(u);
  }
}
card({ key: "埋もれた痛み", name: "埋もれた痛み", kind: "fate", cost: 2, target: "allyAny", play() {},
  fate: { onEquip: (ctx, u) => buryPain(ctx, u), onTurnEnd: (ctx, u) => buryPain(ctx, u) } });

card({ key: "青石の玉座", name: "青石の玉座", kind: "fate", cost: 1, target: "allyAny", play() {},
  fate: {
    onTurnEnd: (ctx, u) => {
      for (const c of ctx.g.players[sideOf(u)].hand) if (c.owner === u && CARDS[c.defId].kind === "skill") c.powerPctMod += 25;
    },
  } });

card({ key: "魂の誕生", name: "魂の誕生", kind: "fate", cost: "null", retain: true, unplayable: true, target: "none", play() {},
  // 保有:カードを使うたびに他のランダムな運命の札に変わる(消費-1)。hook は origDefId から呼ばれるので変化後も続く
  retainAfterPlay(ctx, self, played) {
    if (played === self) return;
    const pool = fateIds().filter((id) => id !== cardId("魂の誕生") && id !== self.defId);
    self.defId = pool[rand(ctx.g, pool.length)];
    self.costMod = -1;
  } });

void gu; void ss; void gs;
