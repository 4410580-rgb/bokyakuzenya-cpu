// ルール engine の本体:state の作成・clone、効果の道具(ダメージ・付与・ドロー…)、死亡、ターンの進行、合法手、step
import {
  U, S, CardFlag, DelayedKind, SourceKind, Aspect, type FateHooks,
  type CardDef, type CardInst, type Ctx, type DelayedEffect, type GameState, type PlayerState,
  type Side, type TargetSpec, type Team, type PlayArgs,
} from "./types.ts";
import { CARDS, CHARS, CHAR_LIST, CHAR_INDEX, cardId } from "./registry.ts";
import { STATUS, EXPIRE_AT_END, EXPIRE_AT_START, REMOVABLE_BUFFS, REMOVABLE_DEBUFFS } from "./rules/statusTable.ts";
export const REMOVABLE_BUFFS_LIST = REMOVABLE_BUFFS as S[];
import * as F from "./rules/formulas.ts";
import { nextU32 } from "./rng.ts";

// ---------- 動きの記録(g.log がある時だけ) ----------
const STATUS_NAME: Record<number, string> = {
  [S.Taunt]: "挑発", [S.Charge]: "蓄力", [S.Vulnerable]: "軟化", [S.Sturdy]: "堅固", [S.Empower]: "強化", [S.Weaken]: "倦怠",
  [S.WeakPoint]: "弱点", [S.SpecialEff]: "特効", [S.TempSpecialEff]: "一時的な特効", [S.SpecialEffDown]: "特効減少", [S.Strength]: "力",
  [S.Barrier]: "バリア", [S.Counter]: "反撃", [S.Paralyze]: "麻痺", [S.FullParalyze]: "完全麻痺", [S.Entangle]: "纏着", [S.Poison]: "毒",
  [S.Bleed]: "出血", [S.Coma]: "昏睡", [S.ComaResist]: "昏睡耐性", [S.Slow]: "鈍化", [S.Grief]: "重傷", [S.Void]: "虚無",
  [S.Countdown]: "カウントダウン", [S.BlissfulSleep]: "極上の睡眠", [S.SinMark]: "罪の印", [S.OnceInLifetime]: "一期一会", [S.Growth]: "成長",
  [S.FeatherSeed]: "羽の種", [S.Confusion]: "認知錯乱", [S.CardInhibit]: "カード阻害", [S.MadnessSeal]: "狂気封印", [S.DeathMatch]: "死闘",
  [S.ApBorrow]: "行動力の前借り",
};
let logDepth = 0;
export const statusName = (s: number) => STATUS_NAME[s] ?? `内部${s}`;
export function unitName(g: GameState, u: number): string {
  if (u < 0) return "プレイヤー";
  return `${u < 4 ? "A" : "B"}${(u & 3) + 1}${CHAR_LIST[g.charIds[u]].name}`;
}
export function L(g: GameState, text: string) {
  if (g.log) g.log.push({ turn: g.turn, side: g.active, depth: logDepth, text });
}
export function Lin<T>(g: GameState, text: string, fn: () => T): T {
  if (!g.log) return fn();
  L(g, text);
  logDepth++;
  try { return fn(); } finally { logDepth--; }
}

// ---------- 基本の読み書き ----------
export const sideOf = (u: number): Side => (u >> 2) as Side;
export const slotOf = (u: number) => u & 3;
export const unitsOf = (side: Side) => (side === 0 ? [0, 1, 2, 3] : [4, 5, 6, 7]);
export const enemySide = (s: Side): Side => (s ^ 1) as Side;

export function gu(g: GameState, u: number, k: U): number {
  return g.u[u * U.STRIDE + k];
}
export function su(g: GameState, u: number, k: U, v: number) {
  g.u[u * U.STRIDE + k] = v;
}
export function gs(g: GameState, u: number, s: S): number {
  return g.st[u * S.NUM + s];
}
export function ss(g: GameState, u: number, s: S, v: number) {
  g.st[u * S.NUM + s] = v;
}
export const alive = (g: GameState, u: number) => u >= 0 && gu(g, u, U.Alive) === 1;

export function rand(g: GameState, n: number): number {
  g.rng = nextU32(g.rng);
  return g.rng % n;
}

// ---------- 作成と clone ----------
function newPlayer(): PlayerState {
  return {
    ap: 0, apMax: 3, hand: [], deck: [], returnPool: [],
    cardsPlayed: 0, skillsPlayed: 0, attacksPlayed: 0, apSpentThisTurn: 0,
    lastSkillDefId: 0, skillHistory: [], turnsTaken: 0,
    enemyLastSkillDefId: 0, thousandFoldBonus: 0, boxChildBonus: 0, enemySkillsThisTurn: 0, enemyKeyOrdersThisTurn: 0, revealed: [], registered: [], lastSkillOwner: -1,
  };
}

export function makeCard(g: GameState, defId: number, owner: number): CardInst {
  const d = CARDS[defId];
  return {
    uid: ++g.seq, defId, origDefId: defId, owner, costMod: 0, phantomDisc: 0,
    usesLeft: d.uses ?? 0, flags: (d.phantom ? CardFlag.Phantom : 0) | (d.retain ? CardFlag.Retain : 0), buriedPain: 0, buriedPainSide: 0, powerPctMod: 0, bonusDmg: 0, usedChoices: 0,
  };
}

/** 覚醒体の元の5枚(スキル3+攻撃2) */
function baseCardsOf(g: GameState, u: number): CardInst[] {
  const ch = CHAR_LIST[g.charIds[u]];
  const r = ch.skills.map((k) => makeCard(g, cardId(k), u));
  r.push(makeCard(g, cardId("攻撃"), u), makeCard(g, cardId("攻撃"), u));
  return r;
}

function shuffle<T>(g: GameState, a: T[]) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(g, i + 1);
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
}

export function newGame(teams: [Team, Team], seed: number, firstSide?: Side): GameState {
  const g: GameState = {
    turn: 0, round: 0, active: 0, firstSide: 0, winner: -1, phase: 1, seq: 0, rng: seed >>> 0 || 1,
    charIds: new Int16Array(8), u: new Int16Array(8 * U.STRIDE), st: new Int16Array(8 * S.NUM),
    players: [newPlayer(), newPlayer()], delayed: [], pending: null,
  };
  for (let side = 0 as Side; side < 2; side = (side + 1) as Side) {
    const t = teams[side];
    t.chars.forEach((key, slot) => {
      const ch = CHARS.get(key);
      if (!ch) throw new Error(`キャラがない:${key}`);
      const u = side * 4 + slot;
      g.charIds[u] = CHAR_INDEX.get(key)!;
      su(g, u, U.Alive, 1); su(g, u, U.Hp, ch.hp); su(g, u, U.MaxHp, ch.hp); su(g, u, U.InitMaxHp, ch.hp);
      su(g, u, U.CurTurnHp, ch.hp); su(g, u, U.PrevTurnHp, ch.hp); su(g, u, U.Madness, F.START_MADNESS);
    });
    const p = g.players[side];
    for (let slot = 0; slot < 4; slot++) p.deck.push(...baseCardsOf(g, side * 4 + slot));
    for (const k of [...t.keyOrders, ...t.fates]) { const c = makeCard(g, cardId(k), -1); c.flags |= CardFlag.Registered; p.deck.push(c); }
    p.registered = [...t.keyOrders, ...t.fates].map(cardId);
    shuffle(g, p.deck);
    draw(g, side, 5);
  }
  g.firstSide = firstSide ?? (rand(g, 2) as Side);
  g.active = g.firstSide; // マリガン:先攻から
  g.phase = 1;
  return g;
}

/** マリガン:手札の最初の5枚のうち mask のカードを山札のランダムな位置に戻し、同じ枚数を引き直す */
function doMulligan(g: GameState, mask: number) {
  const side = g.active;
  const p = g.players[side];
  const back: CardInst[] = [];
  const keep: CardInst[] = [];
  p.hand.forEach((c, i) => ((i < 5 && mask & (1 << i)) ? back : keep).push(c));
  p.hand = keep;
  for (const c of back) p.deck.splice(rand(g, p.deck.length + 1), 0, c);
  draw(g, side, back.length);
  if (side === g.firstSide) { g.active = enemySide(side); return; }
  // 両方済んだ:後攻に「後の先」、先攻の1ターン目へ
  gainCard(g, side, cardId("後の先"), -1);
  g.phase = 0;
  g.active = g.firstSide;
  startTurn(g);
}

function cloneCards(a: CardInst[]): CardInst[] {
  const r = new Array<CardInst>(a.length);
  for (let i = 0; i < a.length; i++) r[i] = { ...a[i] };
  return r;
}
function clonePlayer(p: PlayerState): PlayerState {
  return { ...p, hand: cloneCards(p.hand), deck: cloneCards(p.deck), returnPool: cloneCards(p.returnPool), skillHistory: p.skillHistory.slice(), revealed: p.revealed.slice() };
}
export function cloneGame(g: GameState): GameState {
  return {
    ...g,
    log: undefined,
    charIds: g.charIds.slice(), u: g.u.slice(), st: g.st.slice(),
    players: [clonePlayer(g.players[0]), clonePlayer(g.players[1])],
    delayed: g.delayed.map((d) => ({ ...d })),
    pending: g.pending ? { ...g.pending, options: g.pending.options.slice(), deckCards: g.pending.deckCards ? cloneCards(g.pending.deckCards) : undefined } : null,
  };
}

// ---------- 対象 ----------
export function livingOf(g: GameState, side: Side): number[] {
  const r: number[] = [];
  for (const u of unitsOf(side)) if (alive(g, u)) r.push(u);
  return r;
}
export function tauntedOf(g: GameState, side: Side): number[] {
  return livingOf(g, side).filter((u) => gs(g, u, S.Taunt) > 0);
}
/** 前列:挑発がいればそのキャラ、いなければ生きている中でいちばん前 */
export function frontOf(g: GameState, side: Side): number {
  const t = tauntedOf(g, side);
  if (t.length) return t[0];
  const l = livingOf(g, side);
  return l.length ? l[0] : -1;
}
export function backOf(g: GameState, side: Side): number {
  const l = livingOf(g, side);
  return l.length ? l[l.length - 1] : -1;
}
export function behind(g: GameState, u: number): number {
  const side = sideOf(u);
  for (let s = slotOf(u) + 1; s < 4; s++) {
    const v = side * 4 + s;
    if (alive(g, v)) return v;
    if (!F.PIERCE_SKIPS_DEAD) return -1;
  }
  return -1;
}
export function randomLiving(g: GameState, side: Side): number {
  const l = livingOf(g, side);
  return l.length ? l[rand(g, l.length)] : -1;
}
const hpShield = (g: GameState, u: number) => gu(g, u, U.Hp) + gu(g, u, U.Shield);
/** ライフ+シールドが最も高い/低い(同値は前の slot。ミューズ確認) */
export function extremeOf(g: GameState, side: Side, highest: boolean): number {
  let best = -1, bv = 0;
  for (const u of livingOf(g, side)) {
    const v = hpShield(g, u);
    if (best < 0 || (highest ? v > bv : v < bv)) { best = u; bv = v; }
  }
  return best;
}
export function mostHpLost(g: GameState, side: Side): number {
  let best = -1, bv = -1;
  for (const u of livingOf(g, side)) {
    const v = gu(g, u, U.MaxHp) - gu(g, u, U.Hp);
    if (v > bv) { best = u; bv = v; }
  }
  return best;
}
export function deadCount(g: GameState, side: Side): number {
  let n = 0;
  for (const u of unitsOf(side)) if (!alive(g, u)) n++;
  return n;
}

export function targetsFor(g: GameState, side: Side, self: number, spec: TargetSpec): number[] {
  const es = enemySide(side);
  switch (spec) {
    case "none": return [-1];
    case "enemy": { const t = tauntedOf(g, es); return t.length ? t : livingOf(g, es); }
    case "enemyAny": return livingOf(g, es);
    case "ally": return livingOf(g, side);
    case "allyAny": return unitsOf(side);
    case "allyDead": return unitsOf(side).filter((u) => !alive(g, u));
    case "anyOther": return [...livingOf(g, 0), ...livingOf(g, 1)].filter((u) => u !== self);
    case "any": return [...livingOf(g, 0), ...livingOf(g, 1)];
  }
}

// ---------- 状態の付与・解除 ----------
/** raw:毒・出血の点数に受ける側の軟化などを掛けない(ダメージから付く毒は、掛かった後の数で来る) */
export function applyStatus(g: GameState, u: number, s: S, n: number, raw = false) {
  if (!alive(g, u) || n === 0) return;
  const m = STATUS[s];
  if (m.opposite !== undefined && gs(g, u, m.opposite) > 0) {
    ss(g, u, m.opposite, 0); // 相殺
    L(g, `${unitName(g, u)}:${statusName(s)}と${statusName(m.opposite)}が相殺して両方消えた`);
    return;
  }
  // カード阻害も付ける時に弱点で増え、弱点は消えない(開発者 2026-12-16 00:02)。狂気封印も同じと見る(仮)
  if ((s === S.Bleed || s === S.Poison || s === S.CardInhibit || s === S.MadnessSeal) && !raw) n = F.dotPoints(n, gs(g, u, S.Vulnerable) > 0, gs(g, u, S.WeakPoint) > 0, gs(g, u, S.Sturdy) > 0);
  let v = gs(g, u, s) + n;
  if (s === S.Barrier) v = Math.min(v, Math.max(gs(g, u, S.Barrier), F.barrierCap(gs(g, u, S.DeathMatch))));
  else if (m.max > 0) v = Math.min(v, m.max);
  const before = gs(g, u, s);
  ss(g, u, s, v);
  L(g, `${unitName(g, u)}:${statusName(s)} ${before}→${v}`);
  if (s === S.Taunt) {
    for (const o of unitsOf(sideOf(u))) if (o !== u) ss(g, o, S.Taunt, 0);
  } else if (s === S.Grief) {
    // 付与時にシールドと遅延治癒を解除
    su(g, u, U.Shield, 0);
    g.delayed = g.delayed.filter((d) => !(d.kind === DelayedKind.Heal && (d.targetUnit === u)));
  } else if (s === S.Void) {
    g.delayed = g.delayed.filter((d) => !(d.kind === DelayedKind.Madness && d.targetUnit === u));
  }
}

/**
 * 点数を付けるスキル・狂気解放・運命の札(出血・カード阻害・狂気封印):使い手の補正を掛けて切り上げてから付ける。受ける側の補正は applyStatus。
 * 実機(ランク戦の記録2):狂乱の促進の出血10が、迫る太陽で13、迫る太陽+特効減少2で10。強化・倦怠は開発者 2026-12-14 05:11。
 * 力は乗せない(仮・未確認)。運命の札から付ける物は特効・特効減少を掛けない(noEff。腐朽の贈り物と同じと見る・仮)
 */
export function inflict(ctx: Ctx, t: number, s: S, base: number, noEff = false) {
  const g = ctx.g, u = ctx.self;
  if (!alive(g, t) || base <= 0) return;
  applyStatus(g, t, s, F.attackSide({
    base, strength: 0, effPts: noEff ? 0 : effPtsOf(g, u), upPct: upPctOf(ctx, u), downEffPts: u >= 0 && !noEff ? gs(g, u, S.SpecialEffDown) : 0,
    empower: u >= 0 && gs(g, u, S.Empower) > 0, weaken: u >= 0 && gs(g, u, S.Weaken) > 0, chargePts: 0,
    confusionPct: u >= 0 && gs(g, u, S.Confusion) > 0 ? 15 + rand(g, 21) : 0, extraMulPct: cardMulPct(ctx),
  }));
}

/** 解除。返り値は解除した種類の数 */
export function cleanse(ctx: Ctx | null, g: GameState, u: number, kind: "buff" | "debuff"): number {
  if (!alive(g, u)) return 0;
  const list = kind === "buff" ? REMOVABLE_BUFFS : REMOVABLE_DEBUFFS;
  let n = 0;
  for (const s of list) {
    const v = gs(g, u, s);
    if (v <= 0) continue;
    if (s === S.FeatherSeed) { su(g, u, U.MaxHp, gu(g, u, U.MaxHp) - v); su(g, u, U.Hp, Math.min(gu(g, u, U.Hp), gu(g, u, U.MaxHp))); }
    ss(g, u, s, 0); n++;
    L(g, `${unitName(g, u)}:${statusName(s)}(${v})を解除`);
  }
  if (kind === "debuff") {
    const f = fateActive(g, u);
    f?.fate?.onCleanse?.(ctx ?? { g, side: sideOf(u), self: u, card: null, src: SourceKind.Other }, u, n);
  }
  return n;
}

/** 羽の種:同量の最大ライフ(合計は初期最大ライフまで) */
export function featherSeed(g: GameState, u: number, n: number): number {
  if (!alive(g, u) || n <= 0) return 0;
  const room = gu(g, u, U.InitMaxHp) - gs(g, u, S.FeatherSeed);
  const v = Math.max(0, Math.min(n, room));
  ss(g, u, S.FeatherSeed, gs(g, u, S.FeatherSeed) + v);
  su(g, u, U.MaxHp, gu(g, u, U.MaxHp) + v);
  return v;
}

/** 不思議な効果(実機 2026-12-14:中身は formulas のテーブル、均等の確率) */
let mystMad = -1, mystHeal = -1;
export function applyMystery(g: GameState, u: number, buff: boolean) {
  if (!alive(g, u)) return;
  const t = buff ? F.MYSTERY_BUFFS : F.MYSTERY_DEBUFFS;
  const [s, n] = t[rand(g, t.length)];
  const ctx: Ctx = { g, side: enemySide(sideOf(u)), self: -1, card: null, src: SourceKind.Other };
  if (s === F.MYST_DELAY_MADNESS) {
    if (mystMad < 0) mystMad = registerDelayed((c, d) => { gainMadness(c.g, d.targetUnit, d.value); });
    addDelayed(g, { side: sideOf(u), kind: DelayedKind.Madness, sourceUnit: u, targetUnit: u, effectId: mystMad, value: n });
  } else if (s === F.MYST_DELAY_HEAL) {
    // 量は付けた時の重傷・死闘で決める(遅延治癒の共通ルール。addDelayedHeal と同じ)
    if (mystHeal < 0) mystHeal = registerDelayed((c, d) => { healRaw(c.g, d.targetUnit, d.value); });
    addDelayed(g, { side: sideOf(u), kind: DelayedKind.Heal, sourceUnit: u, targetUnit: u, effectId: mystHeal, value: F.calcHealOrShield(n, 0, 0, 0, gs(g, u, S.Grief) > 0, gs(g, u, S.DeathMatch)) });
  } else if (s === S.Paralyze) hit(ctx, u, n, { kind: DK.Paralyze });
  else if (s === S.Entangle) hit(ctx, u, n, { kind: DK.Entangle });
  else applyStatus(g, u, s as S, n);
}

// ---------- 狂気 ----------
export function gainMadness(g: GameState, u: number, n: number): number {
  if (!alive(g, u) || n <= 0) return 0;
  if (gs(g, u, S.Void) > 0) { L(g, `${unitName(g, u)}:狂気+${n} は虚無で0`); return 0; }
  const cur = gu(g, u, U.Madness);
  const v = Math.min(100, cur + n);
  su(g, u, U.Madness, v);
  if (v !== cur) L(g, `${unitName(g, u)}:狂気 ${cur}→${v}`);
  return v - cur;
}
export function loseMadness(g: GameState, u: number, n: number): number {
  const cur = gu(g, u, U.Madness);
  const v = Math.max(0, cur - n);
  su(g, u, U.Madness, v);
  if (v !== cur) L(g, `${unitName(g, u)}:狂気 ${cur}→${v}`);
  return cur - v;
}

// ---------- 与える側の%(特効・成長・運命の札・カード) ----------
function fateActive(g: GameState, u: number): CardDef | null {
  const f = gu(g, u, U.FateDefId);
  if (!f || gs(g, u, S.FateDisabledThisTurn) > 0) return null;
  return CARDS[f];
}
/** 生きている味方 side の運命の札の hook を順に呼ぶ(纏着中は除く) */
export function eachFate(g: GameState, side: Side, fn: (h: FateHooks, owner: number) => void) {
  for (let u = side * 4; u < side * 4 + 4; u++) {
    if (!alive(g, u)) continue;
    const f = fateActive(g, u);
    if (f?.fate) fn(f.fate, u);
  }
}
export const fateOf = (g: GameState, u: number): FateHooks | undefined => fateActive(g, u)?.fate;

/** 特効の点数(+一時的な特効) */
function effPtsOf(g: GameState, unit: number): number {
  // 一期一会は付いた時の桜花の幻想の装備者の特効と同じ量で固定(実機 2026-12-14 F3)
  return unit < 0 ? 0 : gs(g, unit, S.SpecialEff) + gs(g, unit, S.TempSpecialEff) + gs(g, unit, S.OnceInLifetime);
}
/** 運命の札・カード・成長の%(特効は別に掛ける) */
function upPctOf(ctx: Ctx, unit: number, aspect: Aspect = Aspect.Damage): number {
  const g = ctx.g;
  if (unit < 0) return 0;
  let p = 0;
  if (ctx.src & (SourceKind.Attack | SourceKind.Skill | SourceKind.Burst)) p += gs(g, unit, S.Growth);
  const f = fateActive(g, unit);
  if (f?.fate?.powerPct) p += f.fate.powerPct(g, unit, ctx.src, aspect);
  eachFate(g, sideOf(unit), (h, owner) => { if (h.teamPowerPct) p += h.teamPowerPct(g, owner, unit, ctx.src, aspect); });
  return p;
}
/** カードに付いた%(青石の玉座)。他の補正とは掛け算(実機 2026-12-14 F3) */
const cardMulPct = (ctx: Ctx) => 100 + (ctx.card ? ctx.card.powerPctMod : 0);

// ---------- ダメージ ----------
export const enum DK {
  Normal = 0,
  Paralyze = 1,
  Entangle = 2,
  Poison = 3,
  Coma = 4,
  ParalyzePoison = 5,
  Tick = 6, // 毒・出血・罪の印・カード阻害・狂気封印(アクティブでない)
  Reflect = 7,
}

export interface DmgOpts {
  kind?: DK;
  pierce?: boolean;
  pierceMulPct?: number; // 貫通先への倍率(既定100)
  flat?: number;
  mulPct?: number;
  preScaled?: boolean; // 攻撃側の倍率は掛け済み(キャラの均等ダメージ。splitDamage)
  noEff?: boolean; // 使い手の特効・特効減少を掛けない(力・強化・倦怠は掛ける。腐朽の贈り物)
}

export interface DmgResult {
  dealt: number; // シールド+ライフに入った量(バリアで止まれば0)
  final: number; // 計算後のダメージ(バリア前)
  hpLost: number;
  kills: number;
  overkill: number;
}

const ZERO = (): DmgResult => ({ dealt: 0, final: 0, hpLost: 0, kills: 0, overkill: 0 });

/** 1体に1ヒット。貫通は呼び出し側の hit() が処理 */
function hitOne(ctx: Ctx, t: number, base: number, o: DmgOpts, mulPct: number, r: DmgResult) {
  const g = ctx.g;
  if (!alive(g, t)) return;
  const s = ctx.self;
  const kind = o.kind ?? DK.Normal;
  const active = kind !== DK.Tick && kind !== DK.Reflect;
  if (active && s >= 0 && ctx.src & SourceKind.Attack) {
    fateOf(g, s)?.onAttackHitBefore?.(ctx, s, t);
    if (!alive(g, t)) return;
  }
  let b = base;
  let applyComa = false;
  if (kind === DK.Paralyze || kind === DK.ParalyzePoison) { if (gs(g, t, S.Paralyze) > 0) b *= 2; }
  else if (kind === DK.Entangle) { if (gs(g, t, S.Entangle) > 0) b *= 2; }
  else if (kind === DK.Coma) {
    // ユーザー:昏睡も奇数・偶数。2回目は耐性で昏睡が無効・ダメージ2倍、3回目はまた昏睡
    if (gs(g, t, S.ComaResist) > 0) { b *= 2; ss(g, t, S.ComaResist, 0); } else applyComa = true;
  }

  let final: number;
  let note = "";
  if (!active) final = b;
  else {
    const isAtk = (ctx.src & SourceKind.Attack) !== 0;
    const fx: F.DamageFactors = {
      base: b + (o.flat ?? 0),
      strength: s >= 0 ? gs(g, s, S.Strength) : 0,
      effPts: o.noEff ? 0 : effPtsOf(g, s),
      upPct: upPctOf(ctx, s),
      downEffPts: s >= 0 && !o.noEff ? gs(g, s, S.SpecialEffDown) : 0,
      empower: s >= 0 && gs(g, s, S.Empower) > 0,
      weaken: s >= 0 && gs(g, s, S.Weaken) > 0,
      chargePts: isAtk && s >= 0 ? gs(g, s, S.Charge) : 0,
      confusionPct: s >= 0 && gs(g, s, S.Confusion) > 0 ? 15 + rand(g, 21) : 0,
      vulnerable: gs(g, t, S.Vulnerable) > 0,
      sturdy: gs(g, t, S.Sturdy) > 0,
      weakPoint: gs(g, t, S.WeakPoint) > 0,
      extraMulPct: (o.mulPct ?? 100) * cardMulPct(ctx) / 100,
      // 私的な休息の2倍・貫通先への倍率は攻撃側の切り上げの後(受ける側の段)。2倍はその1回で最初に当たる1体だけ(実機 2026-12-14 v2 A1⑥)
      postMulPct: mulPct * (s >= 0 && gs(g, s, S.PrivateRestNext2x) > 0 ? 2 : 1),
      preScaled: o.preScaled,
    };
    final = F.calcDamage(fx);
    if (g.log) {
      const parts: string[] = [];
      if (fx.strength) parts.push(`力${fx.strength}`);
      if (fx.effPts) parts.push(`特効${fx.effPts}`);
      if (fx.upPct) parts.push(`+${fx.upPct}%`);
      if (fx.downEffPts) parts.push(`特効減少${fx.downEffPts}`);
      if (fx.empower) parts.push("強化");
      if (fx.weaken) parts.push("倦怠");
      if (fx.chargePts) parts.push(`蓄力${fx.chargePts}`);
      if (fx.confusionPct) parts.push(`認知錯乱-${fx.confusionPct}%`);
      if (fx.extraMulPct !== 100) parts.push(`×${fx.extraMulPct}%`);
      const post: string[] = [];
      if ((fx.postMulPct ?? 100) !== 100) post.push(`×${fx.postMulPct}%`);
      if (fx.vulnerable) post.push("軟化");
      if (fx.sturdy) post.push("堅固");
      if (fx.weakPoint) post.push("弱点");
      const atkVal = fx.preScaled ? fx.base : F.attackSide(fx);
      note = `基礎${fx.base}${fx.preScaled ? "(均等に分けた後)" : ""}${parts.length ? "[" + parts.join("・") + "]" : ""}→表示${atkVal}${post.length ? "[" + post.join("・") + "]" : ""}→${final}`;
    }
  }
  if (g.log) {
    const kn = ["", "麻痺", "纏着", "毒", "昏睡", "麻痺・毒", "持続(毒・出血など)", "反撃"][kind];
    L(g, `${s >= 0 ? unitName(g, s) + "→" : kind === DK.Tick ? "" : "(使い手なし)→"}${unitName(g, t)}:${kn ? kn + "ダメージ " : "ダメージ "}${active ? note : final}${gs(g, t, S.Barrier) > 0 && active ? "(バリアで0)" : ""}`);
  }
  r.final += final;
  if (active && s >= 0 && gs(g, s, S.PrivateRestNext2x) > 0) ss(g, s, S.PrivateRestNext2x, 0);
  // 受けた側の狂気:シールド・バリアで受けても、最終ダメージ(全部の補正の後)で増える。毒・出血・反撃などでも増える。
  // 今の最大ライフで割る。海の夢は受けたダメージ全般で2倍(実機 2026-12-14 A2)。倒れた時は下で入らない
  const madGain = final > 0 ? (fateOf(g, t)?.madnessOnLoseLifeMul ?? 1) * F.madnessFromDamage(final, gu(g, t, U.MaxHp)) : 0;

  // バリア:アクティブダメージを相殺
  if (ctx.src & SourceKind.Attack && s >= 0 && active) atkAcc.final += final;
  if (active && gs(g, t, S.Barrier) > 0) {
    ss(g, t, S.Barrier, gs(g, t, S.Barrier) - 1);
    applySideStatus(ctx, t, kind, final, applyComa); // 付与は止まらない(ユーザー確認)。毒の点数は止まる前のダメージの数(仮・未確認)
    gainMadness(g, t, madGain);
    ss(g, t, S.WeakPoint, 0); // バリアで止まっても弱点は消える(ランク戦の記録2 0095)
    onActiveHit(ctx, t, s); // バリアで0でも反撃などは起きる(実機 2026-12-14 B2③)。キーオーダー(使い手 -1)でも起きる
    return;
  }

  // シールド → ライフ
  let rest = final;
  const sh = gu(g, t, U.Shield);
  const absorbed = Math.min(sh, rest);
  su(g, t, U.Shield, sh - absorbed);
  rest -= absorbed;
  const hp = gu(g, t, U.Hp);
  const lost = Math.min(hp, rest);
  su(g, t, U.Hp, hp - lost);
  r.dealt += absorbed + lost;
  r.hpLost += lost;
  if (g.log && (absorbed || lost)) L(g, `${unitName(g, t)}:${absorbed ? `シールド -${absorbed}(残り${gu(g, t, U.Shield)})・` : ""}ライフ ${hp}→${gu(g, t, U.Hp)}/${gu(g, t, U.MaxHp)}`);
  if (ctx.src & SourceKind.Attack && s >= 0) { atkAcc.dealt += absorbed + lost; atkAcc.hits++; }
  if (lost > 0) fateOf(g, t)?.onLoseLife?.(ctx, t, lost);
  const overkill = rest - lost;

  // 倒れる一撃でも受けた側の狂気は入る(開発者 2026-12-14 15:4x・ランク戦の録画:死んだ自1 の狂気 52→67)。死亡で狂気は消えない
  gainMadness(g, t, madGain);
  // 倒れたら先に死亡処理(倒れた一撃では反撃しない:ユーザー確認。状態も起こさない)
  if (gu(g, t, U.Hp) <= 0 && tryDie(ctx, t, s)) {
    r.kills++;
    r.overkill += overkill;
    if (s >= 0 && alive(g, s)) fateActive(g, s)?.fate?.onKill?.(ctx, s, t, overkill);
    return;
  }
  applySideStatus(ctx, t, kind, active ? final : b, applyComa);
  if (active && final > 0) {
    if (gs(g, t, S.LilyPainMadness) > 0) gainMadness(g, t, 20);
    ss(g, t, S.WeakPoint, 0);
  }
  // アクティブダメージなら「攻撃」以外・キーオーダー(使い手 -1)でも反応する(実機 2026-12-14 v2 B2)。攻撃者を使う札は atk >= 0 を確かめる
  if (active) {
    onActiveHit(ctx, t, s);
    if (alive(g, t)) fateOf(g, t)?.onDamaged?.(ctx, t, s, absorbed + lost, (ctx.src & SourceKind.Attack) !== 0);
  }
}
/** いま処理中の「攻撃」で与えた量(運命の札の onAttackAfter 用) */
const atkAcc = { dealt: 0, hits: 0, final: 0 };

/** n:アクティブなら最終ダメージ(毒の点数はダメージと同じ数。開発者 2026-12-14 15:4x:海洋毒素 8×迫る太陽 → 10ダメージ・毒10、軟化の相手には毒の蔓延 6 → 8・毒8) */
function applySideStatus(ctx: Ctx, t: number, kind: DK, n: number, applyComa: boolean) {
  const g = ctx.g;
  if (!alive(g, t)) return;
  if (kind === DK.Paralyze || kind === DK.ParalyzePoison) paralyze(ctx, t);
  if (kind === DK.Poison || kind === DK.ParalyzePoison) applyStatus(g, t, S.Poison, n, true);
  if (kind === DK.Entangle) { applyStatus(g, t, S.Entangle, 1); ss(g, t, S.FateDisabledThisTurn, 1); }
  if (kind === DK.Coma && applyComa) { ss(g, t, S.Coma, 1); ss(g, t, S.ComaResist, 1); }
}

function paralyze(ctx: Ctx, t: number) {
  const g = ctx.g;
  applyStatus(g, t, S.Paralyze, 1);
  // ユーザー(2026-12-14):1回目の麻痺で麻痺状態、2回目で完全麻痺が発動(奇数・偶数で分ける)
  {
    const fp = gs(g, t, S.FullParalyze) + 1;
    if (fp >= 2) {
      ss(g, t, S.FullParalyze, 0);
      // 対象のすべての「攻撃」を捨てさせ、同数の幻視
      const p = g.players[sideOf(t)];
      let n = 0;
      p.hand = p.hand.filter((c) => {
        const d = CARDS[c.defId];
        if (c.owner === t && (d.kind === "attack" || d.asAttack)) { n++; return false; }
        return true;
      });
      for (let i = 0; i < n; i++) gainCard(g, sideOf(t), cardId("幻視"), -1);
    } else ss(g, t, S.FullParalyze, fp);
  }
}

/** アクティブダメージを受けた時の反応(反撃・異常重力・聖血の導き) */
function onActiveHit(ctx: Ctx, t: number, s: number) {
  const g = ctx.g;
  const c = gs(g, t, S.Counter);
  const fromEnemy = ctx.side !== sideOf(t); // 使い手の側(キーオーダーは使い手 -1 でも ctx.side で分かる)
  if (c > 0 && alive(g, s) && sideOf(s) !== sideOf(t)) {
    const rc: Ctx = { ...ctx, self: t, side: sideOf(t), card: null, src: SourceKind.Other };
    hitOne(rc, s, c, { kind: DK.Reflect }, 100, ZERO());
  }
  if (gs(g, t, S.FaintGravity) > 0 && fromEnemy) {
    applyStatus(g, t, S.Charge, 1);
    if (alive(g, s)) applyStatus(g, s, S.Slow, 1);
  }
  if (gs(g, t, S.TaisBloodGuide) > 0) {
    const h = mostHpLost(g, ctx.side);
    if (h >= 0) healRaw(g, h, 8);
  }
}

/** ダメージを与える。times 回、pierce なら後ろにも */
export function hit(ctx: Ctx, target: number, base: number, o: DmgOpts = {}, times = 1): DmgResult {
  const r = ZERO();
  const g = ctx.g;
  for (let i = 0; i < times; i++) {
    if (!alive(g, target)) { if (F.MULTIHIT_STOP_ON_DEATH) break; else continue; }
    const back = o.pierce ? behind(g, target) : -1;
    hitOne(ctx, target, base, o, 100, r);
    if (back >= 0) hitOne(ctx, back, base, o, o.pierceMulPct ?? 100, r);
    if (g.winner !== -1) break;
  }
  return r;
}

/** ランダムな敵に times 回(1回ごとに選び直す) */
export function hitRandom(ctx: Ctx, base: number, times: number, o: DmgOpts = {}): DmgResult {
  const r = ZERO();
  for (let i = 0; i < times; i++) {
    const t = randomLiving(ctx.g, enemySide(ctx.side));
    if (t < 0) break;
    mergeR(r, hit(ctx, t, base, o));
    if (ctx.g.winner !== -1) break;
  }
  return r;
}

export function hitAllEnemies(ctx: Ctx, base: number, o: DmgOpts = {}): DmgResult {
  const r = ZERO();
  for (const t of livingOf(ctx.g, enemySide(ctx.side))) {
    // ロータン 0(後ろへ50%)は全体の「攻撃」扱いでも当たった1体ごとに起きる(実機 2026-12-14 D1④)。普通の全体攻撃は貫通しない
    mergeR(r, hit(ctx, t, base, { ...o, pierce: o.pierceMulPct !== undefined ? o.pierce : false }));
    if (ctx.g.winner !== -1) break;
  }
  return r;
}

/**
 * 合計 total を生きている敵に均等に分ける(キャティグラ・リッツの狂気解放、すべてが彼女)。
 * 実機 2026-12-14 v2 A4②:合計に攻撃側の倍率を掛けてから敵の数で割り、1体ずつ切り上げ(仮)。キーオーダーは使い手がいない(-1)ので特効などは乗らない
 */
export function splitDamage(ctx: Ctx, total: number, o: DmgOpts = {}): DmgResult {
  const g = ctx.g;
  const r = ZERO();
  const es = livingOf(g, enemySide(ctx.side));
  if (!es.length || total <= 0) return r;
  const s = ctx.self;
  const isAtk = (ctx.src & SourceKind.Attack) !== 0;
  const atk = s < 0 ? total : F.attackSide({
    base: total + (o.flat ?? 0),
    strength: gs(g, s, S.Strength),
    effPts: effPtsOf(g, s),
    upPct: upPctOf(ctx, s),
    downEffPts: gs(g, s, S.SpecialEffDown),
    empower: gs(g, s, S.Empower) > 0,
    weaken: gs(g, s, S.Weaken) > 0,
    chargePts: isAtk ? gs(g, s, S.Charge) : 0,
    confusionPct: gs(g, s, S.Confusion) > 0 ? 15 + rand(g, 21) : 0,
    extraMulPct: (o.mulPct ?? 100) * cardMulPct(ctx) / 100,
  });
  const each = Math.ceil(atk / es.length - 1e-7);
  for (const t of es) {
    mergeR(r, hit(ctx, t, each, { ...o, flat: 0, mulPct: 100, preScaled: true }));
    if (g.winner !== -1) break;
  }
  return r;
}

function mergeR(a: DmgResult, b: DmgResult) {
  a.dealt += b.dealt; a.final += b.final; a.hpLost += b.hpLost; a.kills += b.kills; a.overkill += b.overkill;
}

/** ライフを失う(シールド・バリアを無視) */
export function loseLife(ctx: Ctx, u: number, n: number): number {
  const g = ctx.g;
  if (!alive(g, u) || n <= 0) return 0;
  const hp = gu(g, u, U.Hp);
  const lost = Math.min(hp, n);
  su(g, u, U.Hp, hp - lost);
  L(g, `${unitName(g, u)}:ライフを${n}失う ${hp}→${hp - lost}`);
  const mul = fateOf(g, u)?.madnessOnLoseLifeMul ?? 1;
  gainMadness(g, u, mul * F.madnessFromDamage(lost, gu(g, u, U.MaxHp))); // ライフを失っても狂気が入る(仮決め・ミューズ確認)
  if (gu(g, u, U.Hp) <= 0) { tryDie(ctx, u, -1); return lost; }
  if (lost > 0) fateOf(g, u)?.onLoseLife?.(ctx, u, lost);
  return lost;
}

/** 罪の印の発動:最大ライフを点数分減らし、あふれたライフを切り詰める(実機 2026-12-14:ダメージではない。シールド・バリアは関係しない) */
export function sinMarkFire(g: GameState, u: number, n: number) {
  if (!alive(g, u) || n <= 0) return;
  L(g, `${unitName(g, u)}:罪の印${n} 最大ライフ ${gu(g, u, U.MaxHp)}→${Math.max(1, gu(g, u, U.MaxHp) - n)}`);
  su(g, u, U.MaxHp, Math.max(1, gu(g, u, U.MaxHp) - n));
  if (gu(g, u, U.Hp) > gu(g, u, U.MaxHp)) su(g, u, U.Hp, gu(g, u, U.MaxHp));
}

/** アクティブでないダメージ(毒・出血・カード阻害・狂気封印)。シールドで受け、バリアは貫通する(実機 2026-12-14) */
export function tickDamage(ctx: Ctx, u: number, n: number) {
  hitOne({ ...ctx, self: -1, card: null, src: SourceKind.Other }, u, n, { kind: DK.Tick }, 100, ZERO());
}

// ---------- 回復・シールド ----------
function healRaw(g: GameState, u: number, n: number): number {
  if (!alive(g, u)) return 0;
  const hp = gu(g, u, U.Hp), mx = gu(g, u, U.MaxHp);
  const v = Math.min(mx, hp + n);
  su(g, u, U.Hp, v);
  L(g, `${unitName(g, u)}:回復${n} ライフ ${hp}→${v}/${mx}`);
  return v - hp;
}
export function heal(ctx: Ctx, u: number, base: number): number {
  const g = ctx.g;
  if (!alive(g, u)) return 0;
  const conf = ctx.self >= 0 && gs(g, ctx.self, S.Confusion) > 0 ? 15 + rand(g, 21) : 0;
  const n = F.calcHealOrShield(base, effPtsOf(g, ctx.self), upPctOf(ctx, ctx.self, Aspect.Heal), ctx.self >= 0 ? gs(g, ctx.self, S.SpecialEffDown) : 0, gs(g, u, S.Grief) > 0, gs(g, u, S.DeathMatch), conf, cardMulPct(ctx));
  return healRaw(g, u, n);
}
export function addShield(ctx: Ctx, u: number, base: number): number {
  const g = ctx.g;
  if (!alive(g, u)) return 0;
  const conf = ctx.self >= 0 && gs(g, ctx.self, S.Confusion) > 0 ? 15 + rand(g, 21) : 0;
  const n = F.calcHealOrShield(base, effPtsOf(g, ctx.self), upPctOf(ctx, ctx.self, Aspect.Shield), ctx.self >= 0 ? gs(g, ctx.self, S.SpecialEffDown) : 0, gs(g, u, S.Grief) > 0, gs(g, u, S.DeathMatch), conf, cardMulPct(ctx));
  su(g, u, U.Shield, gu(g, u, U.Shield) + n);
  L(g, `${unitName(g, u)}:シールド+${n}(基礎${base}) → ${gu(g, u, U.Shield)}`);
  return n;
}

/** 与えたダメージと同量の回復(オレッタ 4・ゴリアテの狂気解放・沙耶 2)。重傷・死闘でも減らない(実機 2026-12-14 A3③ オレッタ 4。ゴリアテ・沙耶は仮) */
export function healExact(g: GameState, u: number, n: number): number {
  if (!alive(g, u) || n <= 0) return 0;
  return healRaw(g, u, n);
}
/** 補正なし(重傷・死闘だけ効く)の回復・シールド */
export function healFlat(g: GameState, u: number, n: number): number {
  if (!alive(g, u) || n <= 0) return 0;
  return healRaw(g, u, F.calcHealOrShield(n, 0, 0, 0, gs(g, u, S.Grief) > 0, gs(g, u, S.DeathMatch)));
}
export function addShieldFlat(g: GameState, u: number, n: number): number {
  if (!alive(g, u) || n <= 0) return 0;
  const v = F.calcHealOrShield(n, 0, 0, 0, gs(g, u, S.Grief) > 0, gs(g, u, S.DeathMatch));
  su(g, u, U.Shield, gu(g, u, U.Shield) + v);
  L(g, `${unitName(g, u)}:シールド+${v}(補正なし・基礎${n}) → ${gu(g, u, U.Shield)}`);
  return v;
}

// ---------- スキルの履歴(環行・ラモンナ、時を遡る時計) ----------
export const packHist = (turn: number, used: number, defId: number) => (turn << 18) | (used << 16) | defId;
export const histTurn = (h: number) => h >>> 18;
export const histUsed = (h: number) => (h >>> 16) & 3;
export const histDef = (h: number) => h & 0xffff;
/** 前のターン以前の履歴から、新しい順にまだ回収していないものを n 件取る(bit = 1:環行・ラモンナの狂気解放と時を遡る時計〈同じ枠。開発者 2026-12-14 22:07〉) */
export function takeHistory(g: GameState, side: Side, n: number, bit: number): number[] {
  const h = g.players[side].skillHistory;
  const out: number[] = [];
  for (let i = h.length - 1; i >= 0 && out.length < n; i--) {
    if (histTurn(h[i]) >= g.turn || histUsed(h[i]) & bit) continue;
    h[i] = h[i] | (bit << 16);
    out.push(histDef(h[i]));
  }
  return out;
}

// ---------- 死亡・復活 ----------
function tryDie(ctx: Ctx, u: number, killer: number): boolean {
  const g = ctx.g;
  const f = fateActive(g, u);
  if (f?.fate?.onBeforeDeath && f.fate.onBeforeDeath(ctx, u)) {
    L(g, `${unitName(g, u)}:死亡を抵抗(ライフ1)`);
    if (gu(g, u, U.Hp) <= 0) su(g, u, U.Hp, 1);
    return false;
  }
  kill(ctx, u);
  return true;
}

/** 効果で自分から死亡させる(死亡の処理を通す。死亡を抵抗する札は効く)。死亡したら true */
export function killUnit(ctx: Ctx, u: number): boolean {
  if (!alive(ctx.g, u)) return false;
  return tryDie(ctx, u, -1);
}

function kill(ctx: Ctx, u: number) {
  const g = ctx.g;
  L(g, `★ ${unitName(g, u)} 死亡(狂気${gu(g, u, U.Madness)}は残る)`);
  const side = sideOf(u);
  const fateId = gs(g, u, S.FateDisabledThisTurn) > 0 ? 0 : gu(g, u, U.FateDefId);
  su(g, u, U.Alive, 0); su(g, u, U.Hp, 0); su(g, u, U.Shield, 0); // 狂気は残す(復活すると死ぬ前のまま。開発者 2026-12-14 09:32)
  su(g, u, U.FateDefId, 0); su(g, u, U.FateCounter, 0); su(g, u, U.FateTurnUsed, 0);
  const dm = gs(g, u, S.DeathMatch);
  g.st.fill(0, u * S.NUM, (u + 1) * S.NUM);
  ss(g, u, S.DeathMatch, dm);
  const p = g.players[side];
  p.deck = p.deck.filter((c) => c.owner !== u);
  const vision = cardId("幻視");
  // 模擬演繹は「ラモンナの模擬演繹」で元の味方のカードの2枚目の扱い。元の味方が死ぬか、ラモンナが相手のターンに死ぬと幻視。
  // 自分のターンにラモンナが(毒・出血で)死んだ時だけ残る(実機 2026-12-14 v2 N4)
  const isRamonna = CHAR_LIST[g.charIds[u]].skills.includes("模擬演繹");
  for (let i = 0; i < p.hand.length; i++) {
    const h = p.hand[i];
    if (h.owner === u || (isRamonna && g.active !== side && CARDS[h.origDefId].key === "模擬演繹")) p.hand[i] = makeCard(g, vision, -1);
  }
  g.delayed = g.delayed.filter((d) => d.targetUnit !== u || d.effectId === DELAY_REVIVE_ID);
  if (fateId) CARDS[fateId].fate?.onDeath?.(ctx, u);
  eachFate(g, side, (h, owner) => h.onAllyDeath?.(ctx, owner, u));
  eachFate(g, enemySide(side), (h, owner) => h.onEnemyDeath?.(ctx, owner, u));
  checkWin(g);
}

export function revive(ctx: Ctx, u: number, hp: number): boolean {
  const g = ctx.g;
  if (alive(g, u)) return false;
  const dm = gs(g, u, S.DeathMatch);
  g.st.fill(0, u * S.NUM, (u + 1) * S.NUM); // 状態は全部リセット(ユーザー確認)
  ss(g, u, S.DeathMatch, dm);
  su(g, u, U.Alive, 1);
  su(g, u, U.MaxHp, gu(g, u, U.InitMaxHp)); // 最大ライフも初めの値に戻る(開発者 2026-12-14 09:33)
  su(g, u, U.Hp, Math.max(1, Math.min(hp, gu(g, u, U.MaxHp))));
  su(g, u, U.Shield, 0);
  L(g, `★ ${unitName(g, u)} 復活 ライフ${gu(g, u, U.Hp)}(狂気${gu(g, u, U.Madness)})`);
  // そのすべてのカードを山札に戻す
  const p = g.players[sideOf(u)];
  for (const c of baseCardsOf(g, u)) p.deck.splice(rand(g, p.deck.length + 1), 0, c);
  eachFate(g, sideOf(u), (h, owner) => { if (owner !== u) h.onAllyRevive?.(ctx, owner, u); });
  return true;
}

export function checkWin(g: GameState) {
  if (g.winner !== -1) return;
  const a = livingOf(g, 0).length, b = livingOf(g, 1).length;
  if (a === 0 && b === 0) { g.winner = g.active; L(g, `■ 相打ち:手番の${g.active === 0 ? "A" : "B"}の勝ち`); return; }
  // 相打ちは手番の側の勝ち(実機 2026-12-14 v2 D2②:自傷の相打ちは使った側)
  if (a === 0) g.winner = 1;
  else if (b === 0) g.winner = 0;
  if (g.winner !== -1) L(g, `■ ${g.winner === 0 ? "A" : "B"}の勝ち`);
}

// ---------- カードの出し入れ ----------
export function handLimit(g: GameState, side: Side): number {
  let n = 10;
  for (const u of livingOf(g, side)) {
    const f = gu(g, u, U.FateDefId);
    if (f && gs(g, u, S.FateDisabledThisTurn) === 0) n += CARDS[f].fate?.handLimit ?? 0; // 纏着中は常時の効果も止まる(実機 2026-12-14 F4)
  }
  return n;
}

function rebuildDeck(g: GameState, side: Side) {
  const p = g.players[side];
  L(g, `山札を作り直し(生きているキャラの5枚ずつ+戻る札${p.returnPool.length}枚)`);
  const d: CardInst[] = [];
  for (const u of livingOf(g, side)) d.push(...baseCardsOf(g, u));
  d.push(...p.returnPool);
  p.returnPool = [];
  shuffle(g, d);
  p.deck = d;
}

/** 山札から引く(上限で引けない分は山札に残る) */
export function draw(g: GameState, side: Side, n: number): CardInst[] {
  const p = g.players[side];
  const got: CardInst[] = [];
  const lim = handLimit(g, side);
  for (let i = 0; i < n; i++) {
    if (p.hand.length >= lim) break;
    if (p.deck.length === 0) rebuildDeck(g, side);
    if (p.deck.length === 0) break;
    const c = p.deck.pop()!;
    p.hand.push(c);
    got.push(c);
    if (g.log) L(g, `ドロー:${c.owner >= 0 ? unitName(g, c.owner) + "の" : ""}「${CARDS[c.defId].name}」(山札残り${p.deck.length})`);
    if (p.deck.length === 0) rebuildDeck(g, side); // 山札は0枚になった瞬間に作り直す(開発者 2026-12-14)
  }
  return got;
}

/** 手札に受け取る(上限を超えたら消える) */
export function gainCard(g: GameState, side: Side, defId: number, owner: number, costMod = 0): CardInst | null {
  const p = g.players[side];
  if (p.hand.length >= handLimit(g, side)) return null;
  if (owner >= 0 && !alive(g, owner)) return null; // 死亡したキャラのカードは受け取らない
  const c = makeCard(g, defId, owner);
  c.costMod = costMod;
  L(g, `手札に「${CARDS[defId].name}」を受け取る${owner >= 0 ? "(" + unitName(g, owner) + ")" : ""}`);
  // 効果で手札に入ったカードは相手に見えない(開発者 2026-12-14 09:30)。KnownToEnemy は付けない
  p.hand.push(c);
  return c;
}

/** 実カードを手札へ(上限なら入らず false) */
export function pushHand(g: GameState, side: Side, c: CardInst): boolean {
  const p = g.players[side];
  if (p.hand.length >= handLimit(g, side)) return false;
  p.hand.push(c);
  return true;
}

export function addToDeckRandom(g: GameState, side: Side, c: CardInst) {
  const p = g.players[side];
  p.deck.splice(rand(g, p.deck.length + 1), 0, c);
}

/** 手札を捨てる。登録したキーオーダー・運命の札は次の山札に入る */
export function discardWhere(ctx: Ctx, side: Side, pred: (c: CardInst) => boolean): number {
  const g = ctx.g;
  const p = g.players[side];
  const keep: CardInst[] = [];
  const gone: CardInst[] = [];
  for (const c of p.hand) (pred(c) ? gone : keep).push(c);
  p.hand = keep;
  for (const c of gone) {
    const d = CARDS[c.defId];
    // 次の山札に戻るのは、デッキに登録したキーオーダー・運命の札だけ(手に入れた物は戻らない。開発者 2026-12-14)
    // 春の詩集は使った後(相手と行き来している間)に捨てられたら消える(実機 2026-12-14 v2 N2)
    const usedPoem = CARDS[c.origDefId].key === "春の詩集" && c.usedChoices !== 0;
    if ((CARDS[c.origDefId].kind === "keyOrder" || CARDS[c.origDefId].kind === "fate") && !d.derived && c.flags & CardFlag.Registered && p.registered.includes(c.origDefId) && !usedPoem) {
      if (c.defId !== c.origDefId) { c.defId = c.origDefId; c.costMod = 0; c.owner = -1; } // 変化したキーオーダー(灰霧の正体など)は元に戻す
      p.returnPool.push(c);
    }
    if (c.buriedPain > 0) buriedPainShield(ctx, c);
  }
  return gone.length;
}

function buriedPainShield(ctx: Ctx, c: CardInst) {
  // 埋もれた痛みを付けた側の前列にシールド(仮決め)
  const target = frontOf(ctx.g, c.buriedPainSide as Side);
  if (target >= 0) addShieldFlat(ctx.g, target, c.buriedPain);
}

// ---------- 遅延 ----------
export type DelayedFn = (ctx: Ctx, d: DelayedEffect) => void;
export const DELAYED: DelayedFn[] = [];
export function registerDelayed(fn: DelayedFn): number {
  DELAYED.push(fn);
  return DELAYED.length - 1;
}
export function addDelayed(g: GameState, d: Omit<DelayedEffect, "turnsLeft" | "timing"> & { turnsLeft?: number; timing?: 0 | 1 | 2 }) {
  if (d.kind === DelayedKind.Madness && d.targetUnit >= 0 && gs(g, d.targetUnit, S.Void) > 0) return; // 虚無:遅延狂気も0
  g.delayed.push({ turnsLeft: 1, timing: 0, ...d });
}
/** 活性の復活(死亡で消さない遅延) */
export const DELAY_REVIVE_ID = registerDelayed((ctx, d) => {
  // 復活+回復(活性):回復の分に死闘が掛かる(実機 2026-12-14 D4③)
  if (revive(ctx, d.targetUnit, F.calcHealOrShield(d.value, 0, 0, 0, false, gs(ctx.g, d.targetUnit, S.DeathMatch)))) addShield({ ...ctx, self: -1 }, d.targetUnit, 20);
});

/**
 * 遅延治癒:量は付けた時に補正込み(特効・%・重傷・死闘)で決め、発動の時は決まった量のまま(実機 C1 10:29:
 * 7ターン目に付けた遅延治癒は8ターン目の死闘で減らない。v2 D4④:シレストの25も付いた時の死闘で決まる)
 */
const DELAY_HEAL_FIXED = registerDelayed((ctx, d) => { healRaw(ctx.g, d.targetUnit, d.value); });
export function addDelayedHeal(ctx: Ctx, u: number, base: number) {
  const g = ctx.g;
  if (!alive(g, u) || base <= 0) return;
  const conf = ctx.self >= 0 && gs(g, ctx.self, S.Confusion) > 0 ? 15 + rand(g, 21) : 0;
  const n = F.calcHealOrShield(base, effPtsOf(g, ctx.self), upPctOf(ctx, ctx.self, Aspect.Heal), ctx.self >= 0 ? gs(g, ctx.self, S.SpecialEffDown) : 0, gs(g, u, S.Grief) > 0, gs(g, u, S.DeathMatch), conf, cardMulPct(ctx));
  addDelayed(g, { side: sideOf(u), kind: DelayedKind.Heal, sourceUnit: ctx.self, targetUnit: u, effectId: DELAY_HEAL_FIXED, value: n });
}

function fireDelayed(g: GameState, side: Side, timing: 0 | 1 | 2, only?: (d: DelayedEffect) => boolean) {
  const fire: DelayedEffect[] = [];
  g.delayed = g.delayed.filter((d) => {
    if (d.side !== side || d.timing !== timing) return true;
    if (only && !only(d)) return true;
    if (--d.turnsLeft > 0) return true;
    fire.push(d);
    return false;
  });
  for (const d of fire) {
    const ctx: Ctx = { g, side, self: d.sourceUnit >= 0 && alive(g, d.sourceUnit) ? d.sourceUnit : -1, card: null, src: SourceKind.Other };
    if (g.log) L(g, `遅延の効果が発動(${["治癒", "狂気", "その他"][d.kind] ?? "その他"}${d.effectId === DELAY_REVIVE_ID ? "・活性の復活" : ""}・値${d.value}${d.targetUnit >= 0 ? "・" + unitName(g, d.targetUnit) : ""})`);
    DELAYED[d.effectId](ctx, d);
    if (g.winner !== -1) return;
  }
}

/** 遅延治癒をまとめて発動(レーア) */
export function fireDelayedHeals(g: GameState, side: Side) {
  const fire = g.delayed.filter((d) => d.side === side && d.kind === DelayedKind.Heal);
  g.delayed = g.delayed.filter((d) => !(d.side === side && d.kind === DelayedKind.Heal));
  for (const d of fire) DELAYED[d.effectId]({ g, side, self: d.sourceUnit, card: null, src: SourceKind.Other }, d);
}

// ---------- 行動力消費 ----------
/** Xコストで消費する行動力の上限(開発者 2026-12-16 00:02・ランク戦の記録2:行動力6で5だけ消費) */
export const X_COST_MAX = 5;
export function effCost(g: GameState, side: Side, c: CardInst): number {
  const d = CARDS[c.defId];
  if (d.cost === "null") return 0;
  if (d.cost === "x") return Math.min(X_COST_MAX, g.players[side].ap);
  let v = d.cost + c.costMod - c.phantomDisc;
  if (c.owner >= 0 && gs(g, c.owner, S.SayaNextCostMinus2) > 0) v -= 2;
  if (v < 0) v = 0;
  if (c.owner >= 0) { const mc = fateOf(g, c.owner)?.modCost; if (mc) v = Math.max(0, mc(g, c.owner, c, v)); }
  const isAtk = d.kind === "attack" || d.asAttack;
  if (!isAtk && c.owner >= 0) v += gs(g, c.owner, S.Slow); // 鈍化(準備で下げた後に足す)
  return v;
}

const canAct = (g: GameState, u: number) => alive(g, u) && gs(g, u, S.Coma) === 0 && gs(g, u, S.BlissfulSleep) === 0;

// ---------- 合法手 ----------
export const enum AK {
  PlayCard = 0,
  Burst = 1,
  EndTurn = 2,
  Pending = 3,
  Mulligan = 4, // index = 戻すカードのビット(最初の5枚)
}
export type Action = number;
const NO_T = 15;
export const pack = (k: AK, index = 0, target = NO_T, choice = 0): Action =>
  (k & 0xf) | ((index & 0x3f) << 4) | ((target & 0xf) << 10) | ((choice & 0x3) << 14);
export const aKind = (a: Action) => (a & 0xf) as AK;
export const aIndex = (a: Action) => (a >> 4) & 0x3f;
export const aTarget = (a: Action) => { const t = (a >> 10) & 0xf; return t === NO_T ? -1 : t; };
export const aChoice = (a: Action) => (a >> 14) & 0x3;

function specOf(spec: TargetSpec | ((ch: number, g: GameState, c: CardInst) => TargetSpec), choice: number, g: GameState, c: CardInst | null): TargetSpec {
  return typeof spec === "function" ? spec(choice, g, c as CardInst) : spec;
}

export function legalActions(g: GameState): Action[] {
  const out: Action[] = [];
  if (g.winner !== -1) return out;
  if (g.phase === 1) {
    const n = Math.min(5, g.players[g.active].hand.length);
    for (let m = 0; m < 1 << n; m++) out.push(pack(AK.Mulligan, m));
    return out;
  }
  if (g.pending) {
    for (let i = 0; i < g.pending.options.length; i++) out.push(pack(AK.Pending, i));
    return out;
  }
  const side = g.active;
  const p = g.players[side];
  for (let i = 0; i < p.hand.length; i++) {
    const c = p.hand[i];
    const d = CARDS[c.defId];
    if (d.unplayable) continue; // 自分では使えないカード(変化前の保有カードなど)
    const self = c.owner;
    if (self >= 0 && !canAct(g, self)) continue;
    const isAtk = d.kind === "attack" || d.asAttack;
    if (isAtk && self >= 0 && gs(g, self, S.Paralyze) > 0) continue;
    if (effCost(g, side, c) > p.ap) continue;
    const nCh = d.choices ?? 1;
    for (let ch = 0; ch < nCh; ch++) {
      if (d.choiceOnce && c.usedChoices & (1 << ch)) continue;
      for (const t of targetsFor(g, side, self, specOf(d.target, ch, g, c))) out.push(pack(AK.PlayCard, i, t < 0 ? NO_T : t, ch));
    }
  }
  for (const u of unitsOf(side)) {
    if (!canAct(g, u) || gu(g, u, U.Madness) < 100) continue;
    const b = CHAR_LIST[g.charIds[u]].burst;
    const nCh = b.choices ?? 1;
    for (let ch = 0; ch < nCh; ch++) for (const t of targetsFor(g, side, u, specOf(b.target, ch, g, null))) out.push(pack(AK.Burst, u, t < 0 ? NO_T : t, ch));
  }
  out.push(pack(AK.EndTurn));
  return out;
}

// ---------- 1手進める ----------
export function step(g: GameState, a: Action) {
  if (g.winner !== -1) return;
  const k = aKind(a);
  if (k === AK.Mulligan) return doMulligan(g, aIndex(a));
  if (k === AK.Pending) return resolvePending(g, aIndex(a));
  if (k === AK.EndTurn) return endTurn(g);
  if (k === AK.Burst) return doBurst(g, aIndex(a), { target: aTarget(a), choice: aChoice(a) });
  return playCard(g, aIndex(a), { target: aTarget(a), choice: aChoice(a) });
}

export const isAttackCard = (d: CardDef) => d.kind === "attack" || !!d.asAttack;

export function srcKindOf(d: CardDef): SourceKind {
  if (d.kind === "attack" || d.asAttack) return SourceKind.Attack | (d.kind === "skill" ? SourceKind.Skill : 0);
  if (d.kind === "skill") return SourceKind.Skill;
  return SourceKind.Other;
}

function playCard(g: GameState, idx: number, args: PlayArgs) {
  if (!g.log) return playCardInner(g, idx, args);
  const p = g.players[g.active];
  const c = p.hand[idx];
  const d = CARDS[c.defId];
  const who = c.owner >= 0 ? unitName(g, c.owner) + "の" : "";
  const kindName = d.kind === "keyOrder" ? "キーオーダー" : d.kind === "fate" ? "運命の札" : d.kind === "attack" ? "攻撃" : "スキル";
  const tgt = args.target >= 0 ? ` → 対象 ${unitName(g, args.target)}` : "";
  const ch = d.choiceOnce || args.choice ? ` 選択${args.choice + 1}` : "";
  return Lin(g, `▶ ${who}${kindName}「${d.name}」 消費${effCost(g, g.active, c)}(行動力${p.ap}→${p.ap - effCost(g, g.active, c)})${tgt}${ch}`, () => playCardInner(g, idx, args));
}
function playCardInner(g: GameState, idx: number, args: PlayArgs) {
  const side = g.active;
  const p = g.players[side];
  const c = p.hand[idx];
  const d = CARDS[c.defId];
  const cost = effCost(g, side, c);
  p.ap -= cost;
  p.apSpentThisTurn += cost;
  p.hand.splice(idx, 1);
  const self = c.owner;
  const ctx: Ctx = { g, side, self, card: c, src: srcKindOf(d) };
  if (self >= 0 && gs(g, self, S.SayaNextCostMinus2) > 0 && d.cost !== "null" && d.cost !== "x") ss(g, self, S.SayaNextCostMinus2, 0);
  if (self >= 0 && gs(g, self, S.CardInhibit) > 0) tickDamage(ctx, self, gs(g, self, S.CardInhibit));
  if (g.winner !== -1 || (self >= 0 && !alive(g, self))) return;

  const isAtk = d.kind === "attack" || d.asAttack;
  if (isAtk && self >= 0) {
    fateOf(g, self)?.onAttackBefore?.(ctx, self, args.target);
    atkAcc.dealt = 0; atkAcc.hits = 0; atkAcc.final = 0;
  }
  if (d.kind === "fate") {
    equipFate(ctx, c, args.target, cost);
  } else {
    (ctx as Ctx & { cost: number }).cost = cost;
    d.play(ctx, args);
    if (d.choiceOnce) c.usedChoices |= 1 << args.choice;
  }
  const ep = g.players[enemySide(side)];
  if (isAtk && self >= 0 && alive(g, self)) {
    fateOf(g, self)?.onAttackAfter?.(ctx, self, args.target, atkAcc.dealt, atkAcc.hits, atkAcc.final);
    eachFate(g, side, (h, owner) => h.onAllyAttack?.(ctx, owner, self));
  }
  if (d.kind === "skill") {
    if (self >= 0 && alive(g, self)) fateOf(g, self)?.onSkillAfter?.(ctx, self, c);
    // カエクスの狂気解放:このターンの次の3回の「カエクス自身の」スキル使用後に蓄力1(開発者 2026-12-14 09:25)
    if (self >= 0 && alive(g, self)) {
      const k = gs(g, self, S.KaexSkillLeft);
      if (k > 0) { applyStatus(g, self, S.Charge, 1); ss(g, self, S.KaexSkillLeft, k - 1); }
    }
    ep.enemyLastSkillDefId = c.defId;
    // 星の擬態:相手がスキルを使った直後にその場で変わる(開発者 2026-12-14 09:29)
    for (const h of ep.hand) if (CARDS[h.origDefId].key === "星の擬態") { h.defId = c.defId; h.costMod = -1; }
    ep.enemySkillsThisTurn++;
    eachFate(g, enemySide(side), (h, owner) => h.onEnemySkill?.(ctx, owner, c));
  } else if (d.kind === "keyOrder") {
    ep.enemyKeyOrdersThisTurn++;
    eachFate(g, enemySide(side), (h, owner) => h.onEnemyKeyOrder?.(ctx, owner, c));
  }
  if (isAtk && self >= 0 && alive(g, self)) {
    ss(g, self, S.Charge, 0);
    if (gs(g, self, S.RotanBuff) === 1) ss(g, self, S.RotanBuff, 2);
  }
  p.cardsPlayed++;
  if (isAtk) p.attacksPlayed++;
  if (d.kind === "skill") {
    p.skillsPlayed++;
    p.lastSkillDefId = c.defId;
    p.lastSkillOwner = self;
    p.skillHistory.push(packHist(g.turn, 0, c.defId));
  }
  // 幻影:他のカードを使うたびに次の消費-1
  for (const h of p.hand) if (CARDS[h.defId].phantom || h.flags & CardFlag.Phantom) h.phantomDisc++;
  let back = false;
  if (d.phantom || c.flags & CardFlag.Phantom) { c.costMod += 1; c.phantomDisc = 0; back = true; }
  if (d.uses) {
    c.usesLeft--;
    if (c.usesLeft > 0) {
      back = true;
      // 準備・効果で下がった消費は、使って戻ると元に戻る(開発者 2026-12-14 15:4x・録画:聖なる骨肉は2回とも消費2で戻った)。幻影の+1は残す
      if (!(d.phantom || c.flags & CardFlag.Phantom)) c.costMod = 0;
    }
  }
  if (back && CARDS[c.origDefId].key === "春の詩集") {
    // 春の詩集:献詩の後は相手の手札へ移る(開発者 2026-12-14)
    const op = enemySide(side);
    if (g.players[op].hand.length < handLimit(g, op)) { c.flags |= CardFlag.KnownToEnemy; c.flags &= ~CardFlag.Registered; g.players[op].hand.push(c); }
  } else if (back && (self < 0 || alive(g, self)) && p.hand.length < handLimit(g, side)) { c.flags |= CardFlag.KnownToEnemy; p.hand.push(c); }
  if ((d.kind === "keyOrder" || d.kind === "fate") && !d.derived && !p.revealed.includes(c.origDefId)) p.revealed.push(c.origDefId);
  if (c.buriedPain > 0) buriedPainShield(ctx, c);
  for (const h of p.hand.slice()) {
    const od = CARDS[h.origDefId];
    if (od.retain && od.retainAfterPlay) od.retainAfterPlay(ctx, h, c);
  }
  checkWin(g);
}

/** 運命の札の defId を直接装備させる(一発の銃声など。死亡した覚醒体には付かない) */
export function equipFateById(ctx: Ctx, defId: number, u: number, gunshot = false) {
  if (!alive(ctx.g, u)) return;
  equipFate({ ...ctx, side: sideOf(u) }, makeCard(ctx.g, defId, -1), u, 0, gunshot);
}
/** そのスキルを持っている生きている味方(見つからなければ -1) */
export function ownerOfSkill(g: GameState, side: Side, defId: number): number {
  const key = CARDS[defId].key;
  for (const u of livingOf(g, side)) if (CHAR_LIST[g.charIds[u]].skills.includes(key)) return u;
  return -1;
}

function equipFate(ctx: Ctx, c: CardInst, u: number, cost: number, gunshot = false) {
  const g = ctx.g;
  if (!alive(g, u)) {
    // 死亡した覚醒体に装備:札は破壊、幻視1枚、行動力を返す
    gainCard(g, ctx.side, cardId("幻視"), -1);
    g.players[ctx.side].ap += cost;
    return;
  }
  const pi = CARDS[c.defId].fate?.playInstead;
  if (pi && pi(ctx, u, cost)) return;
  // 罪の印は運命の札を付けた時にも発動(ユーザー)
  const sin = gs(g, u, S.SinMark);
  if (sin > 0) sinMarkFire(g, u, sin);
  // 札を変えると失う状態
  ss(g, u, S.Countdown, 0);
  ss(g, u, S.BlissfulSleep, 0);
  // 外れた札は基本は消える。デッキに登録した札が一発の銃声で飛ばされた時だけ、持ち主側の次の山札に戻る(実機 2026-12-14 v2 N3)
  const old = gu(g, u, U.FateDefId);
  if (g.log) L(g, `${unitName(g, u)}:運命の札「${CARDS[c.defId].name}」を装備${old ? `(「${CARDS[old].name}」は外れて${gunshot && gu(g, u, U.FateRegistered) ? "次の山札へ" : "消える"})` : ""}`);
  if (old && gunshot && gu(g, u, U.FateRegistered)) { const r = makeCard(g, old, -1); r.flags |= CardFlag.Registered; g.players[sideOf(u)].returnPool.push(r); }
  su(g, u, U.FateDefId, c.defId);
  su(g, u, U.FateRegistered, c.flags & CardFlag.Registered && CARDS[c.defId] === CARDS[c.origDefId] ? 1 : 0);
  su(g, u, U.FateCounter, 0);
  su(g, u, U.FateTurnUsed, 0);
  CARDS[c.defId].fate?.onEquip?.({ ...ctx, self: u }, u);
}

function doBurst(g: GameState, u: number, args: PlayArgs) {
  if (!g.log) return doBurstInner(g, u, args);
  return Lin(g, `▶ ${unitName(g, u)}の狂気解放${args.target >= 0 ? " → 対象 " + unitName(g, args.target) : ""}`, () => doBurstInner(g, u, args));
}
function doBurstInner(g: GameState, u: number, args: PlayArgs) {
  const side = g.active;
  su(g, u, U.Madness, 0);
  const ctx: Ctx = { g, side, self: u, card: null, src: SourceKind.Burst };
  fateOf(g, u)?.beforeBurst?.(ctx, u);
  CHAR_LIST[g.charIds[u]].burst.play(ctx, args);
  if (g.winner !== -1) return;
  if (alive(g, u)) fateOf(g, u)?.afterBurst?.(ctx, u);
  eachFate(g, side, (h, owner) => { if (owner !== u) h.onAllyBurst?.(ctx, owner, u); });
  if (g.winner !== -1) return;
  const seal = gs(g, u, S.MadnessSeal);
  if (seal > 0 && alive(g, u)) tickDamage(ctx, u, seal); // 発動しても消えない(ユーザー)
  checkWin(g);
}

function resolvePending(g: GameState, i: number) {
  const pd = g.pending!;
  g.pending = null;
  const defId = pd.options[i];
  if (!defId) return;
  const p = g.players[pd.side];
  if (pd.kind === "pickFromDeck3" && pd.deckCards) {
    // 選んだ1枚を手札へ、残りは山札のランダムな位置へ(ファロス 1①)
    pd.deckCards.forEach((c, k) => {
      if (k === i && p.hand.length < handLimit(g, pd.side)) p.hand.push(c);
      else p.deck.splice(rand(g, p.deck.length + 1), 0, c);
    });
    return;
  }
  if (pd.kind === "pickCopyToDeck") {
    // コピーを山札のランダムな位置へ(唯一の種子)
    const owner = pd.sourceUnit >= 0 ? pd.sourceUnit : ownerOfSkill(g, pd.side, defId);
    for (let k = 0; k < (pd.copies ?? 1); k++) {
      const c = makeCard(g, defId, owner);
      c.costMod = pd.costMod ?? 0;
      p.deck.splice(rand(g, p.deck.length + 1), 0, c);
    }
    return;
  }
  const owner = CARDS[defId].kind === "keyOrder" ? -1 : pd.sourceUnit >= 0 ? pd.sourceUnit : ownerOfSkill(g, pd.side, defId);
  const c = gainCard(g, pd.side, defId, owner, 0);
  const d = CARDS[defId];
  if (c && pd.costZero && typeof d.cost === "number") c.costMod = -d.cost;
}

// ---------- ターン ----------
function startTurn(g: GameState) {
  const side = g.active;
  const p = g.players[side];
  g.turn++;
  p.turnsTaken++;
  if (side === g.firstSide) {
    g.round++;
    if (g.round === 8 || g.round === 9) for (let u = 0; u < 8; u++) ss(g, u, S.DeathMatch, Math.min(2, gs(g, u, S.DeathMatch) + 1));
  }
  L(g, `===== ${side === 0 ? "A" : "B"} のターン開始(通算${g.turn}・ラウンド${g.round}・${side === 0 ? "A" : "B"}の${p.turnsTaken}ターン目・行動力上限${p.apMax})`);
  if (side === g.firstSide && (g.round === 8 || g.round === 9)) L(g, `全員に死闘+1(${g.round === 8 ? 1 : 2})`);
  // シールドは持ち主のターン開始で消える(開発者 2026-12-14 15:4x・ランク戦の録画:自1 の残り5 がターン6 の開始で消えた)
  for (const u of unitsOf(side)) su(g, u, U.Shield, 0);
  const mine = unitsOf(side);
  let borrow = 0;
  for (const u of mine) {
    for (const s of EXPIRE_AT_START) ss(g, u, s as S, 0);
    borrow += gs(g, u, S.ApBorrow);
    ss(g, u, S.ApBorrow, 0);
  }
  p.ap = Math.max(0, p.apMax - borrow);
  if (borrow) L(g, `行動力の前借り ${borrow} → 行動力 ${p.ap}`);
  p.cardsPlayed = 0; p.skillsPlayed = 0; p.attacksPlayed = 0; p.apSpentThisTurn = 0; p.lastSkillDefId = 0;
  g.players[enemySide(side)].enemySkillsThisTurn = 0; g.players[enemySide(side)].enemyKeyOrdersThisTurn = 0;
  for (let u = 0; u < 8; u++) su(g, u, U.FateTurnUsed, 0);
  const ctx: Ctx = { g, side, self: -1, card: null, src: SourceKind.Other };
  for (const u of mine) {
    if (!alive(g, u)) continue;
    const sm = gs(g, u, S.SinMark);
    if (sm > 0) sinMarkFire(g, u, sm);
    const cd = gs(g, u, S.Countdown);
    if (cd > 0) {
      if (cd - 1 <= 0) { cleanse(null, g, u, "debuff"); gainMadness(g, u, 100); ss(g, u, S.Countdown, 3); }
      else ss(g, u, S.Countdown, cd - 1);
    }
    if (g.winner !== -1) return;
  }
  // 実機 2026-12-14 C1:5枚ドロー → 遅延(遅延治癒など)→ 運命の札のターン開始時の効果(女王の戒律の重傷など)→ 遅延のデバフ解除(レーア 2①)
  // 活性の復活は5枚ドローより先(その5枚で復活したキャラのカードを引ける)。死闘の付与と同時で、そのターンの死闘が効く(実機 2026-12-14 C1・v2 C1⑤)
  fireDelayed(g, side, 0, (d) => d.effectId === DELAY_REVIVE_ID);
  if (g.winner !== -1) return;
  if (p.turnsTaken > 1) draw(g, side, 5);
  fireDelayed(g, side, 0);
  if (g.winner !== -1) return;
  for (const u of mine) {
    if (!alive(g, u)) continue;
    const f = fateActive(g, u);
    f?.fate?.onTurnStart?.({ ...ctx, self: u }, u);
    if (g.winner !== -1) return;
  }
  fireDelayed(g, side, 2);
  if (g.winner !== -1) return;
  // 「前ターン開始時」=自分の1つ前のターンの開始時(開発者 2026-12-14 C4)。自分のターンの開始時だけ記録を回す。
  // 記録はターン開始の処理(シールドが消える・活性の復活・遅延治癒・運命の札)が全部終わった後の盤面(Neon G0 2通目 [Q2] 案1。実機の確かめは未)
  for (const u of unitsOf(side)) {
    su(g, u, U.PrevTurnHp, gu(g, u, U.CurTurnHp)); su(g, u, U.PrevTurnShield, gu(g, u, U.CurTurnShield));
    su(g, u, U.CurTurnHp, gu(g, u, U.Hp)); su(g, u, U.CurTurnShield, gu(g, u, U.Shield));
  }
  for (const h of p.hand.slice()) {
    const od = CARDS[h.origDefId];
    if (od.retain && od.retainTurnStart) od.retainTurnStart({ ...ctx, self: h.owner }, h);
  }
}

export const MAX_TURNS = 200;

function endTurn(g: GameState) {
  const side = g.active;
  const p = g.players[side];
  L(g, `----- ${side === 0 ? "A" : "B"} のターン終了`);
  const ctx: Ctx = { g, side, self: -1, card: null, src: SourceKind.Other };
  const mine = unitsOf(side);
  for (const u of mine) {
    if (!alive(g, u)) continue;
    const f = fateActive(g, u);
    f?.fate?.onTurnEnd?.({ ...ctx, self: u }, u);
    if (gs(g, u, S.RotanBuff) === 1) applyStatus(g, u, S.Barrier, 1);
    if (g.winner !== -1) return;
  }
  for (const u of mine) {
    // カエクスの狂気解放:使い切らなかった1回につき12回復(回復は毒・出血より先。C2②)
    const k = gs(g, u, S.KaexSkillLeft);
    if (k > 0 && alive(g, u)) heal({ ...ctx, self: u }, u, 12 * k);
  }
  // 狂気+10 は毒・出血より先(開発者 10:27 C2②「毒・出血がいちばん最後」・ランク戦の録画:毒で倒れた相1 の狂気 0→16=10+6)
  for (const u of mine) if (alive(g, u)) gainMadness(g, u, F.TURN_END_MADNESS);
  for (const u of mine) {
    if (!alive(g, u)) continue;
    const po = gs(g, u, S.Poison);
    if (po > 0) tickDamage(ctx, u, po);
    const bl = gs(g, u, S.Bleed);
    if (bl > 0 && alive(g, u)) { ss(g, u, S.Bleed, 0); tickDamage(ctx, u, bl); }
    if (g.winner !== -1) return;
  }
  for (const u of unitsOf(enemySide(side))) ss(g, u, S.TaisBloodGuide, 0); // 聖血の導き:「このターン中」
  for (const u of mine) if (gs(g, u, S.CruelBowDiscard) > 0) discardWhere(ctx, side, (c) => c.owner === u); // 残忍なる一礼
  for (const u of mine) {
    for (const s of EXPIRE_AT_END) ss(g, u, s as S, 0);
    const sl = gs(g, u, S.BlissfulSleep);
    if (sl > 0) { ss(g, u, S.BlissfulSleep, sl - 1); if (sl - 1 === 0) applyStatus(g, u, S.SpecialEff, 5); }
  }
  for (const h of p.hand.slice()) {
    const od = CARDS[h.origDefId];
    if (od.retain && od.retainTurnEnd) od.retainTurnEnd(ctx, h);
  }
  // 手札:幻影は捨てる、準備で消費を下げる
  const keep: CardInst[] = [];
  for (const c of p.hand) {
    const d = CARDS[c.defId];
    if (d.phantom || c.flags & CardFlag.Phantom) { if (c.buriedPain > 0) buriedPainShield(ctx, c); continue; }
    if (d.prepare && typeof d.cost === "number") {
      c.costMod = Math.max(-d.cost, c.costMod - d.prepare);
    }
    c.phantomDisc = 0;
    keep.push(c);
  }
  p.hand = keep;
  fireDelayed(g, side, 1);
  if (g.winner !== -1) return;
  p.apMax = Math.min(10, p.apMax + 1);
  if (g.turn >= MAX_TURNS) { g.winner = 2; return; }
  g.active = enemySide(side);
  startTurn(g);
}

