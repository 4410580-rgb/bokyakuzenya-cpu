// 凶星(試作分のジェンキン・オレッタ以外)
import { S, type Ctx } from "../types.ts";
import { card, char, cardId } from "../registry.ts";
import {
  hit, hitRandom, hitAllEnemies, frontOf, enemySide, gainMadness, applyStatus, gs, livingOf, addShield, DK,
  gainCard, extremeOf, behind, tickDamage, deadCount,
} from "../core.ts";

const enemies = (ctx: Ctx) => livingOf(ctx.g, enemySide(ctx.side));
const allies = (ctx: Ctx) => livingOf(ctx.g, ctx.side);
function splitAll(ctx: Ctx, total: number) {
  const es = enemies(ctx);
  if (!es.length) return;
  const each = Math.ceil(total / es.length); // 1体ずつ切り上げ(実機 2026-12-14 A4:42÷4 → 11)
  for (const t of es) hit(ctx, t, each);
}

// ---- ニムフィーア ----
card({ key: "ニムフィーア/3", name: "ニムフィーア3", kind: "skill", cost: 3, target: "none", text: "敵全員の毒を発動する",
  play(ctx) { for (const t of enemies(ctx)) { const p = gs(ctx.g, t, S.Poison); if (p > 0) tickDamage(ctx, t, p); } } });
card({ key: "ニムフィーア/2", name: "ニムフィーア2", kind: "skill", cost: 2, target: "enemy", text: "毒8ダメージ",
  play(ctx, a) { hit(ctx, a.target, 8, { kind: DK.Poison }); } });
card({ key: "ニムフィーア/4", name: "毒の蔓延", kind: "skill", cost: 4, target: "none", text: "敵全員に毒6ダメージ",
  play(ctx) { hitAllEnemies(ctx, 6, { kind: DK.Poison }); } });
char({ key: "ニムフィーア", name: "ニムフィーア", attr: "凶星", hp: 84, skills: ["ニムフィーア/3", "ニムフィーア/2", "ニムフィーア/4"],
  burst: { target: "none", text: "敵全員に10ダメージ、その毒を2倍",
    play(ctx) { for (const t of enemies(ctx)) { hit(ctx, t, 10); const p = gs(ctx.g, t, S.Poison); if (p > 0) applyStatus(ctx.g, t, S.Poison, p); } } } });

// ---- ユウハシュ ----
card({ key: "沸き上がる血", name: "沸き上がる血", kind: "skill", derived: true, cost: 1, prepare: 1, target: "none", text: "ランダムに3回3ダメージ、狂気10。準備1",
  play(ctx) { hitRandom(ctx, 3, 3); gainMadness(ctx.g, ctx.self, 10); } });
card({ key: "ユウハシュ/1", name: "血の宣告", kind: "skill", cost: 1, target: "none", text: "「沸き上がる血」を3枚",
  play(ctx) { for (let i = 0; i < 3; i++) gainCard(ctx.g, ctx.side, cardId("沸き上がる血"), ctx.self); } });
card({ key: "ユウハシュ/4", name: "叫喚", kind: "skill", cost: 4, target: "none", text: "ランダムに3回(行動力上限×2)ダメージ",
  play(ctx) { hitRandom(ctx, 2 * ctx.g.players[ctx.side].apMax, 3); } });
card({ key: "ユウハシュ/2", name: "血の哀歌", kind: "skill", cost: 2, phantom: true, target: "enemy", text: "出血8。幻影",
  play(ctx, a) { applyStatus(ctx.g, a.target, S.Bleed, 8); } });
char({ key: "ユウハシュ", name: "ユウハシュ", attr: "凶星", hp: 99, skills: ["ユウハシュ/1", "ユウハシュ/4", "ユウハシュ/2"],
  burst: { target: "enemy", text: "出血40、貫通",
    play(ctx, a) { const b = behind(ctx.g, a.target); for (const t of [a.target, b]) if (t >= 0) applyStatus(ctx.g, t, S.Bleed, 40); } } });

// ---- ソレール ----
card({ key: "ソレール/1", name: "ソレール1", kind: "skill", cost: 1, target: "none", text: "ライフ+シールドが最も低い敵に6ダメージ。死亡している覚醒体1体ごとに追加1回",
  play(ctx) { const t = extremeOf(ctx.g, enemySide(ctx.side), false); if (t >= 0) hit(ctx, t, 6, {}, 1 + deadCount(ctx.g, 0) + deadCount(ctx.g, 1)); } });
card({ key: "ソレール/2", name: "ソレール2", kind: "skill", cost: 2, target: "enemy", text: "倦怠、軟化",
  play(ctx, a) { applyStatus(ctx.g, a.target, S.Weaken, 1); applyStatus(ctx.g, a.target, S.Vulnerable, 1); } });
card({ key: "ソレール/3", name: "ソレール3", kind: "skill", cost: 3, target: "enemy", text: "出血36",
  play(ctx, a) { applyStatus(ctx.g, a.target, S.Bleed, 36); } });
char({ key: "ソレール", name: "ソレール", attr: "凶星", hp: 91, skills: ["ソレール/1", "ソレール/2", "ソレール/3"],
  burst: { target: "none", text: "ライフ+シールドが最も高い敵に64ダメージ",
    play(ctx) { const t = extremeOf(ctx.g, enemySide(ctx.side), true); if (t >= 0) hit(ctx, t, 64); } } });

// ---- ドゥルセイン ----
card({ key: "ドゥルセイン/1", name: "冥夢の帳", kind: "skill", cost: 1, target: "ally", text: "味方1体にバリア2",
  play(ctx, a) { applyStatus(ctx.g, a.target, S.Barrier, 2); } });
card({ key: "ドゥルセイン/3①", name: "歓楽の飽食", kind: "skill", cost: 3, target: "none", text: "狂気60",
  play(ctx) { gainMadness(ctx.g, ctx.self, 60); } });
card({ key: "ドゥルセイン/3②", name: "魂喰らい", kind: "skill", cost: 3, target: "none", text: "前列の敵に30ダメージ",
  play(ctx) { const t = frontOf(ctx.g, enemySide(ctx.side)); if (t >= 0) hit(ctx, t, 30); } });
char({ key: "ドゥルセイン", name: "ドゥルセイン", attr: "凶星", hp: 97, skills: ["ドゥルセイン/1", "ドゥルセイン/3①", "ドゥルセイン/3②"],
  burst: { target: "none", text: "前列の敵に50ダメージ", play(ctx) { const t = frontOf(ctx.g, enemySide(ctx.side)); if (t >= 0) hit(ctx, t, 50); } } });

// ---- トゥルー ----
card({ key: "トゥルー/0", name: "トゥルー0", kind: "skill", cost: 0, target: "none", text: "味方全員に8シールド",
  play(ctx) { for (const u of allies(ctx)) addShield(ctx, u, 8); } });
card({ key: "トゥルー/4", name: "トゥルー4", kind: "skill", cost: 4, target: "enemy", text: "麻痺18ダメージ",
  play(ctx, a) { hit(ctx, a.target, 18, { kind: DK.Paralyze }); } });
card({ key: "トゥルー/5", name: "トゥルー5", kind: "skill", cost: 5, target: "none", text: "敵全員に麻痺8ダメージ",
  play(ctx) { hitAllEnemies(ctx, 8, { kind: DK.Paralyze }); } });
char({ key: "トゥルー", name: "トゥルー", attr: "凶星", hp: 93, skills: ["トゥルー/0", "トゥルー/4", "トゥルー/5"],
  burst: { target: "none", text: "敵全員に麻痺10ダメージ", play(ctx) { hitAllEnemies(ctx, 10, { kind: DK.Paralyze }); } } });

// ---- リッツ ----
card({ key: "リッツ/5", name: "リッツ5", kind: "skill", cost: 5, prepare: 1, target: "enemy", text: "32ダメージ。準備1",
  play(ctx, a) { hit(ctx, a.target, 32); } });
card({ key: "リッツ/3", name: "リッツ3", kind: "skill", cost: 3, target: "none", text: "敵全員に出血16",
  play(ctx) { for (const t of enemies(ctx)) applyStatus(ctx.g, t, S.Bleed, 16); } });
card({ key: "リッツ/0", name: "リッツ0", kind: "skill", cost: 0, target: "none", text: "強化、バリア1",
  play(ctx) { applyStatus(ctx.g, ctx.self, S.Empower, 1); applyStatus(ctx.g, ctx.self, S.Barrier, 1); } });
char({ key: "リッツ", name: "リッツ", attr: "凶星", hp: 90, skills: ["リッツ/5", "リッツ/3", "リッツ/0"],
  burst: { target: "none", text: "行動力を全部使い、合計(48+行動力1につき8)ダメージを敵全員に均等に",
    play(ctx) { const p = ctx.g.players[ctx.side]; const n = p.ap; p.ap = 0; p.apSpentThisTurn += n; splitAll(ctx, 48 + 8 * n); } } });


