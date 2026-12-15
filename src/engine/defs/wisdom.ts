// 知恵(試作分の環行・ラモンナ・タヴィ以外)
import { S, DelayedKind, CardFlag, type Ctx } from "../types.ts";
import { card, char, cardId, CARDS } from "../registry.ts";
import {
  hit, hitRandom, hitAllEnemies, enemySide, gainMadness, loseMadness, draw, applyStatus, inflict, gs, gu, alive, livingOf,
  addShield, DK, gainCard, cleanse, behind, rand, randomLiving, discardWhere, addDelayed, registerDelayed,
  revive, heal, unitsOf, makeCard, frontOf, ownerOfSkill,
} from "../core.ts";
import { atkOpts } from "./common.ts";

const enemies = (ctx: Ctx) => livingOf(ctx.g, enemySide(ctx.side));
const allies = (ctx: Ctx) => livingOf(ctx.g, ctx.side);
const DELAY_MADNESS = registerDelayed((ctx, d) => { gainMadness(ctx.g, d.targetUnit, d.value); });
const costZero = (c: ReturnType<typeof gainCard>) => { if (c) { const d = CARDS[c.defId]; if (typeof d.cost === "number") c.costMod = -d.cost; } };

// ---- ラモンナ ----
card({ key: "ラモンナ/0", name: "効率的思考", kind: "skill", cost: 0, target: "none", text: "行動力+3",
  play(ctx) { ctx.g.players[ctx.side].ap += 3; } });
card({ key: "模擬演繹", name: "模擬演繹", kind: "skill", cost: "null", retain: true, unplayable: true, target: "none",
  text: "保有:このターンに最後に使ったスキルとして扱う", play() {},
  // 実機 2026-12-14 E2⑤:味方の誰のスキルでも最後の1枚になる。元の味方がそのスキルをもう1回使う形(特効などは元の味方の物、カードに付いた増減は乗らない)
  retainAfterPlay(ctx, self, played) {
    const d = CARDS[played.defId];
    if (d.kind !== "skill" || played === self) return;
    self.defId = played.defId; self.costMod = 0; self.powerPctMod = 0; self.bonusDmg = 0;
    if (played.owner >= 0) self.owner = played.owner;
  },
  retainTurnStart(ctx, self) {
    const o = ownerOfSkill(ctx.g, ctx.side, self.origDefId);
    if (o < 0) {
      // 自分のターンにラモンナが毒・出血で死んで残った模擬演繹は、次のターン開始で幻視にする(仮:実機未確認。Neon C0 の指摘)
      const v = cardId("幻視");
      self.defId = v; self.origDefId = v; self.owner = -1; self.costMod = 0; self.flags &= ~CardFlag.Retain;
      return;
    }
    self.defId = self.origDefId; self.costMod = 0; self.owner = o;
  } });
card({ key: "ラモンナ/5", name: "ミサゴの刃", kind: "skill", cost: 5, prepare: 1, target: "none", text: "敵全員に12ダメージ。準備1",
  play(ctx) { hitAllEnemies(ctx, 12); } });
char({ key: "ラモンナ", name: "ラモンナ", attr: "知恵", hp: 102, skills: ["ラモンナ/0", "模擬演繹", "ラモンナ/5"],
  burst: { target: "none", text: "行動力を全部回復し、バリア1",
    play(ctx) { const p = ctx.g.players[ctx.side]; p.ap = Math.max(p.ap, p.apMax); applyStatus(ctx.g, ctx.self, S.Barrier, 1); } } });

// ---- ナウティラ ----
card({ key: "ナウティラ/1", name: "錆びたレンチ", kind: "skill", cost: 1, target: "none", text: "前列の敵に毒7ダメージ",
  play(ctx) { const t = frontOf(ctx.g, enemySide(ctx.side)); if (t >= 0) hit(ctx, t, 7, { kind: DK.Poison }); } });
card({ key: "ナウティラ/4", name: "ツールキット", kind: "skill", cost: 4, prepare: 1, target: "ally", text: "味方1体に12シールド、その味方の「攻撃」を1枚手札へ。準備1",
  play(ctx, a) { addShield(ctx, a.target, 12); gainCard(ctx.g, ctx.side, cardId("攻撃"), a.target); } });
card({ key: "ナウティラ/2", name: "運命の職人", kind: "skill", cost: 2, target: "none", text: "1枚引く。運命の札なら消費0、そうでなければコピーを1枚",
  play(ctx) {
    const [c] = draw(ctx.g, ctx.side, 1);
    if (!c) return;
    const d = CARDS[c.defId];
    if (d.kind === "fate") { if (typeof d.cost === "number") c.costMod = -d.cost; }
    else { const cp = gainCard(ctx.g, ctx.side, c.defId, c.owner); if (cp) cp.costMod = c.costMod; }
  } });
char({ key: "ナウティラ", name: "ナウティラ", attr: "知恵", hp: 108, skills: ["ナウティラ/1", "ナウティラ/4", "ナウティラ/2"],
  burst: { target: "none", text: "味方全員を強化し、バリア1",
    play(ctx) { for (const u of allies(ctx)) { applyStatus(ctx.g, u, S.Empower, 1); applyStatus(ctx.g, u, S.Barrier, 1); } } } });

// ---- パンディア ----
// 相手の持っている分だけ奪う。相手が0の時だけ1が入る(実機 2026-12-14 09:16・09:17。ゲーム側の特別な処理か不具合)
function steal(ctx: Ctx, from: number, n: number) { const got = loseMadness(ctx.g, from, n); gainMadness(ctx.g, ctx.self, got > 0 ? got : 1); }
card({ key: "パンディア/0①", name: "至高の喜び", kind: "skill", cost: 0, target: "anyOther", text: "他の対象に10ダメージ、その対象に狂気20",
  play(ctx, a) { hit(ctx, a.target, 10); gainMadness(ctx.g, a.target, 20); } });
card({ key: "パンディア/2", name: "無限の空虚", kind: "skill", cost: 2, target: "anyOther", text: "他の対象に蓄力3、狂気30を奪い、虚無",
  play(ctx, a) { applyStatus(ctx.g, a.target, S.Charge, 3); steal(ctx, a.target, 30); applyStatus(ctx.g, a.target, S.Void, 1); } });
card({ key: "パンディア/0②", name: "疼痛の享受", kind: "skill", cost: 0, target: "anyOther", text: "他の対象を軟化に、遅延:狂気30",
  play(ctx, a) {
    applyStatus(ctx.g, a.target, S.Vulnerable, 1);
    addDelayed(ctx.g, { side: ctx.side, kind: DelayedKind.Madness, sourceUnit: ctx.self, targetUnit: ctx.self, effectId: DELAY_MADNESS, value: 30 });
  } });
char({ key: "パンディア", name: "パンディア", attr: "知恵", hp: 104, skills: ["パンディア/0①", "パンディア/2", "パンディア/0②"],
  burst: { target: "anyOther", text: "他の対象から狂気50を奪い、対象と自身に虚無、特効+3",
    play(ctx, a) { steal(ctx, a.target, 50); applyStatus(ctx.g, a.target, S.Void, 1); applyStatus(ctx.g, ctx.self, S.Void, 1); applyStatus(ctx.g, ctx.self, S.SpecialEff, 3); } } });

// ---- ミリアム ----
card({ key: "ミリアム/0", name: "ミリアム0", kind: "skill", cost: 0, target: "enemy", text: "敵1体のバフ解除、6ダメージ。自分の行動力上限-1",
  play(ctx, a) { cleanse(ctx, ctx.g, a.target, "buff"); hit(ctx, a.target, 6); const p = ctx.g.players[ctx.side]; p.apMax = Math.max(0, p.apMax - 1); } });
card({ key: "ミリアム/3", name: "ミリアム3", kind: "skill", cost: 3, target: "none", text: "ランダムに3回8ダメージ、鈍化",
  play(ctx) {
    for (let i = 0; i < 3; i++) {
      const t = randomLiving(ctx.g, enemySide(ctx.side));
      if (t < 0) break;
      hit(ctx, t, 8);
      applyStatus(ctx.g, t, S.Slow, 1);
    }
  } });
card({ key: "ミリアム/2", name: "ミリアム2", kind: "skill", cost: 2, target: "enemy", text: "15ダメージ。倒したら他の敵に同量の出血",
  play(ctx, a) { const r = hit(ctx, a.target, 15); if (r.kills) for (const t of enemies(ctx)) applyStatus(ctx.g, t, S.Bleed, r.final); } });
char({ key: "ミリアム", name: "ミリアム", attr: "知恵", hp: 92, skills: ["ミリアム/0", "ミリアム/3", "ミリアム/2"],
  burst: { target: "none", text: "敵全員のバフを解除し、10ダメージ",
    play(ctx) { for (const t of enemies(ctx)) { cleanse(ctx, ctx.g, t, "buff"); hit(ctx, t, 10); } } } });

// ---- マーフィー ----
card({ key: "マーフィー/3①", name: "マーフィー3①", kind: "skill", cost: 3, target: "ally", text: "味方1体に狂気50",
  play(ctx, a) { gainMadness(ctx.g, a.target, 50); } });
card({ key: "マーフィー/3②", name: "マーフィー3②", kind: "skill", cost: 3, target: "none", text: "行動力上限+2",
  play(ctx) { const p = ctx.g.players[ctx.side]; p.apMax = Math.min(10, p.apMax + 2); } });
card({ key: "マーフィー/2", name: "マーフィー2", kind: "skill", cost: 2, prepare: 1, target: "none", text: "ランダムに3回5ダメージ。準備1",
  play(ctx) { hitRandom(ctx, 5, 3); } });
char({ key: "マーフィー", name: "マーフィー", attr: "知恵", hp: 100, skills: ["マーフィー/3①", "マーフィー/3②", "マーフィー/2"],
  burst: { target: "none", text: "味方全員に18シールド、一時的に特効+4",
    play(ctx) { for (const u of allies(ctx)) { addShield(ctx, u, 18); applyStatus(ctx.g, u, S.TempSpecialEff, 4); } } } });

// ---- ティンクト ----
card({ key: "ティンクト/3①", name: "ティンクト3①", kind: "skill", cost: 3, target: "none", text: "味方全員のデバフを解除、蓄力1",
  play(ctx) { for (const u of allies(ctx)) cleanse(ctx, ctx.g, u, "debuff"); applyStatus(ctx.g, ctx.self, S.Charge, 1); } });
card({ key: "ティンクト/3②", name: "ティンクト3②", kind: "skill", cost: 3, target: "none", text: "敵全員に6ダメージ、鈍化",
  play(ctx) { for (const t of enemies(ctx)) { hit(ctx, t, 6); applyStatus(ctx.g, t, S.Slow, 1); } } });
card({ key: "ティンクト/2", name: "ティンクト2", kind: "skill", asAttack: true, cost: 2, target: "enemy", text: "10ダメージ、貫通。「攻撃」扱い",
  play(ctx, a) { hit(ctx, a.target, 10, { ...atkOpts(ctx), pierce: true }); } });
char({ key: "ティンクト", name: "ティンクト", attr: "知恵", hp: 96, skills: ["ティンクト/3①", "ティンクト/3②", "ティンクト/2"],
  burst: { target: "enemy", text: "敵1体のバフ解除、16ダメージ、鈍化2",
    play(ctx, a) { cleanse(ctx, ctx.g, a.target, "buff"); hit(ctx, a.target, 16); applyStatus(ctx.g, a.target, S.Slow, 2); } } });

// ---- カーシア ----
card({ key: "白い鳩のハンカチ", name: "白い鳩のハンカチ", kind: "skill", derived: true, cost: 0, choices: 2, choiceLabels: ["味方全員のデバフ解除", "敵全員のバフ解除"], target: "none",
  text: "選択:味方全員のデバフ解除 / 敵全員のバフ解除",
  play(ctx, a) { if (a.choice === 0) for (const u of allies(ctx)) cleanse(ctx, ctx.g, u, "debuff"); else for (const t of enemies(ctx)) cleanse(ctx, ctx.g, t, "buff"); } });
card({ key: "反転分離の魔法箱", name: "反転分離の魔法箱", kind: "skill", derived: true, cost: 0, target: "allyDead", text: "復活:味方1体をライフ15で復活",
  play(ctx, a) { revive(ctx, a.target, 15); } });
card({ key: "テレパシーマイク", name: "テレパシーマイク", kind: "skill", derived: true, cost: 0, target: "none", text: "味方全員に狂気20",
  play(ctx) { for (const u of allies(ctx)) gainMadness(ctx.g, u, 20); } });
const WONDERS = ["白い鳩のハンカチ", "反転分離の魔法箱", "テレパシーマイク"];
const wonder = (ctx: Ctx) => gainCard(ctx.g, ctx.side, cardId(WONDERS[rand(ctx.g, WONDERS.length)]), ctx.self);
card({ key: "カーシア/3", name: "魔術師の隠し箱", kind: "skill", cost: 3, target: "none", text: "ランダムな驚異の魔術を1枚",
  play(ctx) { wonder(ctx); } });
card({ key: "カーシア/2①", name: "シャッフル", kind: "skill", cost: 2, target: "none", text: "手札を全部捨て、同数を引く。0枚なら1枚引く",
  play(ctx) { const n = discardWhere(ctx, ctx.side, () => true); draw(ctx.g, ctx.side, n === 0 ? 1 : n); } });
card({ key: "カーシア/2②", name: "祝福の魔法", kind: "skill", cost: 2, target: "ally", text: "味方1体を強化し、堅固",
  play(ctx, a) { applyStatus(ctx.g, a.target, S.Empower, 1); applyStatus(ctx.g, a.target, S.Sturdy, 1); } });
char({ key: "カーシア", name: "カーシア", attr: "知恵", hp: 98, skills: ["カーシア/3", "カーシア/2①", "カーシア/2②"],
  burst: { target: "none", text: "敵全員に8ダメージ、ランダムな驚異の魔術を1枚",
    play(ctx) { hitAllEnemies(ctx, 8); wonder(ctx); } } });

// ---- ファロス ----
card({ key: "ファロス/1①", name: "暗流の微光", kind: "skill", cost: 1, target: "none", text: "山札の上3枚から1枚を手札へ、残りは山札のランダムな位置へ",
  play(ctx) {
    const p = ctx.g.players[ctx.side];
    const top = p.deck.splice(Math.max(0, p.deck.length - 3), 3).reverse();
    if (!top.length) return;
    ctx.g.pending = { kind: "pickFromDeck3", side: ctx.side, sourceUnit: ctx.self, options: top.map((c) => c.defId), costZero: false, deckCards: top };
  } });
card({ key: "ファロス/1②", name: "火を追う虫", kind: "skill", cost: 1, target: "enemy", text: "行動力上限×3のダメージ",
  play(ctx, a) { hit(ctx, a.target, 3 * ctx.g.players[ctx.side].apMax); } });
card({ key: "ファロス/3", name: "埋もれた宝", kind: "skill", cost: 3, target: "none", text: "2枚引く",
  play(ctx) { draw(ctx.g, ctx.side, 2); } });
char({ key: "ファロス", name: "ファロス", attr: "知恵", hp: 94, skills: ["ファロス/1①", "ファロス/1②", "ファロス/3"],
  burst: { target: "none", text: "「不平等な交換」を2枚",
    play(ctx) { for (let i = 0; i < 2; i++) gainCard(ctx.g, ctx.side, cardId("不平等な交換"), -1); } } });

// ---- クレメンタイン ----
const cardsOf = (ctx: Ctx, u: number) => ctx.g.players[enemySide(ctx.side)].hand.filter((c) => c.owner === u).length;
card({ key: "クレメンタイン/1①", name: "クレメンタイン1①", kind: "skill", cost: 1, target: "none", text: "敵全員に3ダメージ。その敵の手札1枚ごとに追加1回",
  play(ctx) { for (const t of enemies(ctx)) hit(ctx, t, 3, {}, 1 + cardsOf(ctx, t)); } });
card({ key: "クレメンタイン/2", name: "クレメンタイン2", kind: "skill", cost: 2, target: "enemy", text: "12ダメージ、相手のその覚醒体の手札を全部捨てさせる",
  play(ctx, a) { hit(ctx, a.target, 12); discardWhere(ctx, enemySide(ctx.side), (c) => c.owner === a.target); } });
card({ key: "クレメンタイン/1②", name: "クレメンタイン1②", kind: "skill", cost: 1, target: "none", text: "相手に5枚引かせ、敵全員に出血10",
  play(ctx) { draw(ctx.g, enemySide(ctx.side), 5); for (const t of enemies(ctx)) inflict(ctx, t, S.Bleed, 10); } });
char({ key: "クレメンタイン", name: "クレメンタイン", attr: "知恵", hp: 98, skills: ["クレメンタイン/1①", "クレメンタイン/1②", "クレメンタイン/2"],
  burst: { target: "enemy", text: "20ダメージ、対象の手札と手札の運命の札・キーオーダーを全部捨てさせる。貫通",
    play(ctx, a) {
      const b = behind(ctx.g, a.target), vision = cardId("幻視");
      hit(ctx, a.target, 20, { pierce: true });
      discardWhere(ctx, enemySide(ctx.side), (c) => c.owner === a.target || c.owner === b || (c.owner < 0 && c.defId !== vision)); // 幻視は捨てられない(ランク戦の記録2 0095)
    } } });

void gs; void gu; void alive; void heal; void unitsOf; void makeCard; void hitRandom;
