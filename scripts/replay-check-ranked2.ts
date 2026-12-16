// 実機の対戦記録(ミューズが録画から起こした 記録.md)と engine の突き合わせ。
// 出来事ごとに「直前の記録の盤面」を engine に置き、同じ手を打って、次の記録の盤面と比べる(1手ずつ独立に比べるので、ずれが積もらない)。
// 使い方:npx tsx scripts/replay-check.ts [data/records/20261215-ranked2/記録.md]
import { readFileSync } from "node:fs";
import {
  newGame, step, pack, AK, gu, su, gs, ss, S, U, cardId, makeCard, CARDS, addDelayedHeal, cloneGame,
  SourceKind, DelayedKind, type GameState, type Team, type Side, type CardInst,
} from "../src/engine/index.ts";
import { POISON_DECK } from "../src/verify/teams.ts";

// ---------- 記録の読み取り ----------
type UnitRow = { hp: number | null; mad: number | null; shield: number | null; st: Map<string, number>; fate: string; dead: boolean };
type Ev = { id: string; title: string; line: number; units: (UnitRow | null)[]; ap: [string, string]; hand: [number | null, number | null]; deck: [number | null, number | null] };

const path = (process.argv[2]?.endsWith(".md") ? process.argv[2] : "data/records/20261215-ranked2/記録.md");
const lines = readFileSync(path, "utf8").split("\n");
const evs = new Map<string, Ev>();
{
  let cur: Ev | null = null;
  let cutN = 0;
  lines.forEach((ln, i) => {
    const h = ln.match(/^## (\d{4}) (\S+) (.*)$/);
    const c = ln.match(/^(?:（|\()動画切れ目 ([\d:.]+)[:：](.*)$/);
    if (h || c) {
      const id = h ? h[1] : `cut${++cutN}`;
      cur = { id, title: h ? h[3] : `動画切れ目 ${c![1]} ${c![2]}`, line: i + 1, units: Array(8).fill(null), ap: ["", ""], hand: [null, null], deck: [null, null] };
      evs.set(id, cur);
      return;
    }
    if (!cur) return;
    const a = ln.match(/行動力 自 (\S+?)[、,]\s*相 (\d+\/\d+|\S+?)\s*[／/]\s*手札 自 (\d+)\/10[、,]\s*相 (\d+)\/10\s*[／/]\s*山札 自 (\d+)[、,]\s*相 (\d+)/);
    if (a) { cur.ap = [a[1].trim(), a[2].trim()]; cur.hand = [+a[3], +a[4]]; cur.deck = [+a[5], +a[6]]; return; }
    const m = ln.match(/^\s+(自|相)(\d) ライフ (\S+) 狂気 (\S+?)(?:（[^）]*）)?\s+シールド(?: ?(\d+|表示なし|不明)|表示なし) 状態 (\[[^\]]*\]|不明) 運命の札 (.*?)(\s*死亡)?\s*$/);
    if (m) {
      const u = (m[1] === "自" ? 0 : 4) + (+m[2] - 1);
      const num = (s: string) => (/^\d+$/.test(s) ? +s : s === "解放" ? 100 : null);
      const st = new Map<string, number>();
      if (m[6] !== "不明") for (const part of m[6].slice(1, -1).split(/[,、]\s*/)) {
        const p = part.trim().replace(/・/g, "");
        if (!p) continue;
        const mm = p.match(/^(.*?)(\d+)$/);
        if (mm) st.set(mm[1], (st.get(mm[1]) ?? 0) + +mm[2]);
      }
      cur.units[u] = { hp: num(m[3]), mad: num(m[4]), shield: m[5] === undefined || m[5] === "表示なし" ? 0 : num(m[5]), st, fate: m[7], dead: !!m[8] };
    }
  });
}

// ---------- 記録の読み違いの直し ----------
// 0112〜0128:相手の「特効減少」を「倦怠」と書いた(0129 から自分で直している。相2 の元の倦怠1 は 0102 で消えている)
for (const [id, ev] of evs) if (+id >= 112 && +id <= 128) for (const u of ev.units) if (u?.st.has("倦怠")) { u.st.set("特効減少", u.st.get("倦怠")!); u.st.delete("倦怠"); }
// 0074・0075:弱点1 は遅延(次の自分のターン開始で付く)
for (const id of ["0074", "0075"]) for (const u of evs.get(id)!.units) u?.st.delete("弱点");
// 0066:相1 の挑発は持ち主のターン開始で消える(次の 0067 では消えている。読んだのが消える前)
evs.get("0066")!.units[4]?.st.delete("挑発");
const T0: Record<string, S> = { 毒: S.Poison, 出血: S.Bleed, バリア: S.Barrier, 蓄力: S.Charge, 特効: S.SpecialEff, 挑発: S.Taunt, 昏睡: S.Coma, 昏睡耐性: S.ComaResist, 倦怠: S.Weaken, 弱点: S.WeakPoint, 特効減少: S.SpecialEffDown };
const stOf = (_e: Ev, _u: number, name: string): S | "delayHeal" | null => T0[name] ?? null;
const CMP_ST: S[] = Object.values(T0);
const ST_NAME: Partial<Record<S, string>> = Object.fromEntries(Object.entries(T0).map(([k, v]) => [v, k]));

// ---------- 対戦の設定 ----------
const OPP: Team = { chars: ["アイギス", "クレメンタイン", "ドゥルセイン", "キャティグラ"], keyOrders: ["銀嶺の覚悟", "回帰の扉を越え"], fates: ["死の分析", "迫る太陽", "巨人の刃", "隠世の輪廻"] };
const ME: Team = POISON_DECK; // 自(side 0)は先攻
const UN = ["自1", "自2", "自3", "自4", "相1", "相2", "相3", "相4"];
const FATES: [string, number, string][] = [["0011", 7, "巨人の刃"], ["0004", 3, "腐朽の贈り物"], ["0020", 1, "腐朽の贈り物"], ["0027", 5, "迫る太陽"], ["0049", 4, "死の分析"], ["0055", 0, "死の分析"], ["0059", 2, "吸う"], ["0101", 6, "隠世の輪廻"]];
const ORDER = [...evs.keys()];
// 各ターンの開始(奇数 = 自の番)
const TURN_START = [...evs.values()].filter((e) => e.title === "ターン開始").map((e) => e.id);
function turnOf(id: string): number { let t = 0; TURN_START.forEach((x, i) => { if (+x <= +id) t = i + 1; }); return t; }

// ---------- 盤面を engine に置く ----------
const filler = (g: GameState) => makeCard(g, cardId("幻視"), -1);
export function build(fromId: string, toTurn = turnOf(fromId)): GameState {
  const ev = evs.get(fromId)!;
  const T = toTurn;
  const g = newGame([ME, OPP], 1, 1);
  g.phase = 0; g.pending = null; g.delayed = [];
  g.turn = T; g.round = Math.ceil(T / 2); g.active = (T % 2 === 1 ? 0 : 1) as Side;
  const me = g.players[0], op = g.players[1];
  me.turnsTaken = Math.ceil(T / 2); op.turnsTaken = Math.floor(T / 2);
  me.apMax = 3 + Math.max(0, me.turnsTaken - 1); op.apMax = 3 + Math.max(0, op.turnsTaken - 1);
  // 相手のターン中は、自分の上限は次の自分のターンの値より1少ない(終わった時に+1 済み)
  if (g.active === 1) me.apMax = 3 + me.turnsTaken; else op.apMax = 3 + op.turnsTaken;
  const apNow = (s: string, max: number) => { const m = s.match(/^(\d+)\/(\d+)/); return m ? +m[1] : max; };
  me.ap = g.active === 0 ? apNow(ev.ap[0], me.apMax) : 0;
  op.ap = g.active === 1 ? apNow(ev.ap[1], op.apMax) : 0;
  for (const side of [0, 1] as Side[]) {
    const p = g.players[side];
    p.hand = []; p.deck = []; p.returnPool = []; p.skillHistory = [];
    for (let k = 0; k < (ev.hand[side] ?? 5); k++) p.hand.push(filler(g));
    for (let k = 0; k < (ev.deck[side] ?? 10); k++) p.deck.push(filler(g));
  }
  const pos = ORDER.indexOf(fromId);
  for (let u = 0; u < 8; u++) {
    const r = ev.units[u];
    if (!r) throw new Error(`${fromId} の ${UN[u]} が読めない`);
    for (let s = 0; s < S.NUM; s++) ss(g, u, s as S, 0);
    su(g, u, U.Alive, r.dead || r.hp === 0 ? 0 : 1);
    su(g, u, U.Hp, r.hp ?? 0); su(g, u, U.Shield, r.shield ?? 0); su(g, u, U.Madness, r.mad ?? 0);
    su(g, u, U.FateDefId, 0);
    for (const [name, n] of r.st) {
      const s = stOf(ev, u, name);
      if (s === "delayHeal") addDelayedHeal({ g, side: (u >> 2) as Side, self: -1, card: null, src: SourceKind.Other }, u, n);
      else if (s !== null) ss(g, u, s, n);
    }
  }
  for (const [at, u, key] of FATES) if (ORDER.indexOf(at) <= pos) { su(g, u, U.FateDefId, cardId(key)); su(g, u, U.FateRegistered, 1); }
  // 回帰の扉を越え(自 0088・相 0100)の後は最大ライフ-20。死んだ覚醒体の運命の札は消える
  for (let u = 0; u < 8; u++) if (+fromId >= (u < 4 ? 88 : 100)) su(g, u, U.MaxHp, gu(g, u, U.MaxHp) - 20);
  for (const [at, u] of [["0072", 0], ["0081", 4]] as [string, number][]) if (+fromId >= +at) { su(g, u, U.FateDefId, 0); su(g, u, U.FateRegistered, 0); }
  // 「前ターン開始時」:各側の直前2回の自分のターン開始の盤面
  for (const side of [0, 1] as Side[]) {
    const mine = TURN_START.map((id, i) => [id, i + 1] as const).filter(([, t]) => t % 2 === (side === 0 ? 1 : 0) && t <= T);
    const cur = mine.at(-1), prev = mine.at(-2) ?? cur;
    for (let k = 0; k < 4; k++) {
      const u = side * 4 + k;
      const c = cur && evs.get(cur[0])!.units[u], p = prev && evs.get(prev[0])!.units[u];
      if (c) { su(g, u, U.CurTurnHp, c.hp ?? 0); su(g, u, U.CurTurnShield, c.shield ?? 0); }
      if (p) { su(g, u, U.PrevTurnHp, p.hp ?? 0); su(g, u, U.PrevTurnShield, p.shield ?? 0); }
    }
  }
  return g;
}

// ---------- 手を打つ ----------
type Act = (g: GameState) => void;
function play(key: string, owner: number, target = -1, mod?: (c: CardInst) => void): Act {
  return (g) => {
    const p = g.players[g.active];
    const c = makeCard(g, cardId(key), owner);
    mod?.(c);
    if (p.hand.length) p.hand.pop(); // 記録の手札の数は使う前の物なので、詰め物を1枚抜いて入れ替える
    p.hand.push(c);
    step(g, pack(AK.PlayCard, p.hand.length - 1, target < 0 ? 15 : target));
  };
}
const burst = (u: number, target = -1): Act => (g) => step(g, pack(AK.Burst, u, target < 0 ? 15 : target));
const endTurn: Act = (g) => step(g, pack(AK.EndTurn));
const pick = (key: string): Act => (g) => { if (g.pending) { g.pending.options = [cardId(key)]; step(g, pack(AK.Pending, 0)); } };
const seq = (...a: Act[]): Act => (g) => { for (const f of a) f(g); };
/** ランダムの結果を記録に合わせる:乱数のシードを探して、当たった敵の集合が hits と同じになる物を使う */
const randomHits = (hits: number[], act: Act): Act => (g) => {
  const want = [...hits].sort().join(",");
  for (let seed = 1; seed < 50000; seed++) {
    const t = cloneGame(g); t.rng = seed;
    const before = Array.from({ length: 8 }, (_, u) => gu(t, u, U.Hp) + gu(t, u, U.Shield)), bb = Array.from({ length: 8 }, (_, u) => gs(t, u, S.Barrier));
    act(t);
    const got = [4, 5, 6, 7].filter((u) => gu(t, u, U.Hp) + gu(t, u, U.Shield) < before[u] || gs(t, u, S.Barrier) < bb[u] || (gu(t, u, U.Alive) === 0 && before[u] > 0));
    if (got.sort().join(",") === want) { g.rng = seed; act(g); return; }
  }
  throw new Error(`乱数で ${want} に当てられない`);
};
const 自1 = 0, 自2 = 1, 自3 = 2, 自4 = 3, 相1 = 4, 相2 = 5, 相3 = 6, 相4 = 7;

interface Check { from: string; to: string; act: Act; what: string; turnOverride?: number; extra?: (g: GameState) => string[] }
const cost = (key: string, owner: number) => (g: GameState) => {
  const c = g.players[owner >> 2].hand.find((h) => CARDS[h.defId].key === key && h.owner === owner);
  return c ? [`手札に戻った「${CARDS[c.defId].name}」:消費 ${(CARDS[c.defId].cost as number) + c.costMod}・残り${c.usesLeft}回`] : [`「${key}」は手札に戻らなかった`];
};
/** 手札をこの中身にする(「対象の手札」を数える・捨てる・死亡で幻視に変わる物を見る時) */
const hand = (side: Side, cs: [string, number][]): Act => (g) => { g.players[side].hand = cs.map(([k, o]) => makeCard(g, cardId(k), o)); };
const handOf = (side: Side) => (g: GameState) => [`${side ? "相" : "自"}の手札:${g.players[side].hand.map((c) => CARDS[c.defId].name + (c.owner >= 0 ? `・${UN[c.owner]}` : "")).join("、")}`];
const free = (c: CardInst) => { c.costMod = -(CARDS[c.defId].cost as number); };
const SA2 = "サルバドル/2②", RAMO = "環行・ラモンナ/2①";
const n = (k: number): Act => (g) => { const p = g.players[g.active]; while (p.hand.length < k) p.hand.push(filler(g)); };
void n;
const CHECKS: Check[] = [
  { from: "0003", to: "0004", what: "自:腐朽の贈り物 → 自4", act: play("腐朽の贈り物", -1, 自4) },
  { from: "0004", to: "0006", what: "自2:攻撃", act: play("攻撃", 自2) },
  { from: "0006", to: "0009", what: "自3:攻撃 → 自のターン終了", act: seq(play("攻撃", 自3), endTurn) },
  { from: "0009", to: "0010", what: "相:後の先", act: play("後の先", -1) },
  { from: "0010", to: "0011", what: "相:巨人の刃 → 相4", act: play("巨人の刃", -1, 相4) },
  { from: "0011", to: "0012", what: "相3:歓楽の飽食", act: play("ドゥルセイン/3①", 相3) },
  { from: "0012", to: "0014", what: "相1:攻撃", act: play("攻撃", 相1) },
  { from: "0014", to: "0015", what: "相4:攻撃", act: play("攻撃", 相4) },
  { from: "0015", to: "0017", what: "相のターン終了", act: endTurn },
  { from: "0017", to: "0018", what: "自1:小さな守護者", act: play("アイギス/0", 自1) },
  { from: "0018", to: "0019", what: "自:旅の荷物 → 自4(腐朽の贈り物に変化)", act: play("旅の荷物", -1, 自4), extra: handOf(0) },
  { from: "0019", to: "0020", what: "自:腐朽の贈り物 → 自2", act: play("腐朽の贈り物", -1, 自2) },
  { from: "0020", to: "0021", what: "自4:攻撃", act: play("攻撃", 自4) },
  { from: "0021", to: "0023", what: "自1:攻撃", act: play("攻撃", 自1) },
  { from: "0023", to: "0025", what: "自のターン終了(腐朽2つ)", act: endTurn },
  { from: "0025", to: "0027", what: "相:迫る太陽 → 相2", act: play("迫る太陽", -1, 相2) },
  { from: "0027", to: "0028", what: "相2:多重投影(自3の手札3枚)", act: seq(hand(0, [["攻撃", 自3], [RAMO, 自3], ["環行・ラモンナ/2②", 自3], ["小さな願い", -1]]), play("クレメンタイン/1①", 相2)) },
  { from: "0028", to: "0029", what: "相3:攻撃", act: play("攻撃", 相3) },
  { from: "0029", to: "0030", what: "相3:狂気解放", act: burst(相3) },
  { from: "0030", to: "0032", what: "相1:硬化する石の皮膚", act: play("アイギス/1", 相1) },
  { from: "0032", to: "0033", what: "相3:攻撃", act: play("攻撃", 相3) },
  { from: "0033", to: "0034", what: "相4:攻撃", act: play("攻撃", 相4) },
  { from: "0034", to: "0036", what: "相のターン終了", act: endTurn },
  { from: "0036", to: "0039", what: "自3:現実模倣 → 魂喰らい", act: seq(play(RAMO, 自3), pick("ドゥルセイン/3②")) },
  { from: "0039", to: "0040", what: "自1:打ち留める凝視 → 相4", act: play("アイギス/3", 自1, 相4) },
  { from: "0040", to: "0041", what: "自1:狂気解放 → 相1", act: burst(自1, 相1) },
  { from: "0041", to: "0042", what: "自:小さな願い → 自3", act: play("小さな願い", -1, 自3) },
  { from: "0042", to: "0043", what: "自3:攻撃", act: play("攻撃", 自3) },
  { from: "0043", to: "0044", what: "自3:魂喰らい", act: play("ドゥルセイン/3②", 自3, -1, free) },
  { from: "0044", to: "0047", what: "自のターン終了", act: endTurn },
  { from: "0047", to: "0048", what: "相:銀嶺の覚悟 → 相1", act: play("銀嶺の覚悟", -1, 相1) },
  { from: "0048", to: "0049", what: "相:死の分析 → 相1", act: play("死の分析", -1, 相1) },
  { from: "0049", to: "0050", what: "相2:狂乱の促進(出血13)", act: play("クレメンタイン/1②", 相2) },
  { from: "0050", to: "0051", what: "相2:心理的絞殺 → 自2", act: play("クレメンタイン/2", 相2, 自2) },
  { from: "0051", to: "0054", what: "相のターン終了", act: endTurn },
  { from: "0054", to: "0055", what: "自:死の分析 → 自1", act: play("死の分析", -1, 自1) },
  { from: "0055", to: "0056", what: "自1:硬化する石の皮膚", act: play("アイギス/1", 自1) },
  { from: "0056", to: "0057", what: "自3:狂気解放(前のターンの2枚)", act: (g) => { const H = (t: number, k: string) => (t << 18) | cardId(k); g.players[0].skillHistory = [H(3, "アイギス/0"), H(5, RAMO), H(5, "アイギス/3"), H(5, "ドゥルセイン/3②"), H(7, "アイギス/1")]; burst(自3)(g); }, extra: handOf(0) },
  { from: "0058", to: "0059", what: "自:吸う → 自3", act: play("吸う", -1, 自3) },
  { from: "0059", to: "0060", what: "自1:攻撃(バリア)", act: play("攻撃", 自1) },
  { from: "0060", to: "0061", what: "自3:打ち留める凝視 → 相1(バリア)", act: play("アイギス/3", 自3, 相1, free) },
  { from: "0061", to: "0062", what: "自3:環行軌跡(吸う)", act: play("環行・ラモンナ/2②", 自3, 相1) },
  { from: "0062", to: "0066", what: "自のターン終了(狂気+10・腐朽・出血)", act: endTurn },
  { from: "0066", to: "0067", what: "相4:告死の魔弾(X=5)", act: play("キャティグラ/X", 相4), turnOverride: 8 },
  { from: "0067", to: "0068", what: "相1:狂気解放 → 自2", act: burst(相1, 自2) },
  { from: "0068", to: "0069", what: "相4:狂気解放", act: burst(相4) },
  { from: "0069", to: "0070", what: "相1:小さな守護者", act: play("アイギス/0", 相1) },
  { from: "0070", to: "0072", what: "相2:攻撃 → 自1 死亡(死の分析)", act: play("攻撃", 相2) },
  { from: "0072", to: "0073", what: "相1:攻撃", act: play("攻撃", 相1) },
  { from: "0073", to: "0076", what: "相4:すべての終わり → 相のターン終了 → 弱点", act: seq(play("キャティグラ/2①", 相4), endTurn) },
  { from: "0076", to: "0078", what: "自3:現実模倣 → 打ち留める凝視", act: seq(play(RAMO, 自3), pick("アイギス/3")) },
  { from: "0078", to: "0080", what: "自3:魂喰らい", act: play("ドゥルセイン/3②", 自3, -1, free) },
  { from: "0080", to: "0081", what: "自4:懲悪(相4・相1)→ 相1 死亡", act: randomHits([相1, 相4], play("サルバドル/2①", 自4)) },
  { from: "0081", to: "0082", what: "自3:打ち留める凝視 → 相2(バリア)", act: play("アイギス/3", 自3, 相2, free) },
  { from: "0082", to: "0083", what: "自4:聖なる骨肉(相3×2)", act: randomHits([相3], play(SA2, 自4, -1, (c) => { c.costMod = -1; })), extra: cost(SA2, 自4) },
  { from: "0083", to: "0084", what: "自4:聖なる骨肉(相3×2)", act: randomHits([相3], play(SA2, 自4, -1, (c) => { c.usesLeft = 2; })), extra: cost(SA2, 自4) },
  { from: "0084", to: "0085", what: "自4:狂気解放(相4・相3)", act: randomHits([相3, 相4], burst(自4)) },
  { from: "0085", to: "0087", what: "自4:攻撃", act: play("攻撃", 自4) },
  { from: "0087", to: "0088", what: "自:回帰の扉を越え", act: play("回帰の扉を越え", -1) },
  { from: "0088", to: "0090", what: "自のターン終了", act: endTurn },
  { from: "0090", to: "0091", what: "相4:攻撃 → 自1 死亡", act: play("攻撃", 相4) },
  { from: "0091", to: "0092", what: "相:幻視 → 相3", act: play("幻視", -1, 相3) },
  { from: "0092", to: "0093", what: "相3:狂気解放 → 自2 死亡(弱点)", act: seq(hand(0, [[SA2, 自4], ["サルバドル/3", 自4], ["環行・ラモンナ/2②", 自3], ["環行・ラモンナ/3", 自3], ["ニムフィーア/4", 自2]]), burst(相3)), extra: handOf(0) },
  { from: "0093", to: "0095", what: "相2:狂気解放 → 自3(貫通で自4)", act: seq(hand(0, [[SA2, 自4], ["サルバドル/3", 自4], ["環行・ラモンナ/2②", 自3], ["環行・ラモンナ/3", 自3], ["幻視", -1]]), burst(相2, 自3)), extra: handOf(0) },
  { from: "0095", to: "0096", what: "相2:攻撃(迫る太陽・行動力 8/7)", act: play("攻撃", 相2) },
  { from: "0096", to: "0097", what: "相3:魂喰らい", act: play("ドゥルセイン/3②", 相3) },
  { from: "0097", to: "0098", what: "相3:魂喰らい", act: play("ドゥルセイン/3②", 相3) },
  { from: "0098", to: "0100", what: "相:回帰の扉を越え(相1 復活)", act: play("回帰の扉を越え", -1) },
  { from: "0100", to: "0101", what: "相:隠世の輪廻 → 相3", act: play("隠世の輪廻", -1, 相3) },
  { from: "0101", to: "0103", what: "相のターン終了", act: endTurn },
  { from: "0103", to: "0105", what: "自:幻視 → 自3", act: play("幻視", -1, 自3) },
  { from: "0105", to: "0107", what: "自3:攻撃(吸う・特効減少2)→ 狂気解放", act: (g) => { play("攻撃", 自3)(g); const H = (t: number, k: string) => (t << 18) | cardId(k); g.players[0].skillHistory = [H(5, RAMO), H(5, "アイギス/3"), H(5, "ドゥルセイン/3②"), H(7, "アイギス/1"), H(7, "アイギス/3"), H(7, "環行・ラモンナ/2②"), H(9, RAMO), H(9, "ドゥルセイン/3②"), H(9, "サルバドル/2①"), H(9, "アイギス/3"), H(9, SA2), H(9, SA2)]; burst(自3)(g); }, extra: handOf(0) },
  { from: "0107", to: "0108", what: "自3:聖なる骨肉(相2・相3)", act: randomHits([相2, 相3], play(SA2, 自3, -1, free)), extra: cost(SA2, 自3) },
  { from: "0108", to: "0109", what: "自3:聖なる骨肉(相1・相2)", act: randomHits([相1, 相2], play(SA2, 自3, -1, free)) },
  { from: "0109", to: "0110", what: "自4:懲悪(相1×2)", act: randomHits([相1], play("サルバドル/2①", 自4)) },
  { from: "0110", to: "0112", what: "自4:聖なる骨肉(相2・相3)", act: randomHits([相2, 相3], play(SA2, 自4)) },
  { from: "0112", to: "0113", what: "自3:聖なる骨肉(相1・相3)→ 相1 死亡", act: randomHits([相1, 相3], play(SA2, 自3)) },
  { from: "0113", to: "0114", what: "自4:聖なる骨肉(相2・相3)", act: randomHits([相2, 相3], play(SA2, 自4)) },
  { from: "0114", to: "0115", what: "自4:攻撃", act: play("攻撃", 自4) },
  { from: "0115", to: "0117", what: "自のターン終了 → 隠世の輪廻のバリア", act: endTurn },
  { from: "0117", to: "0118", what: "相2:狂乱の促進(出血10)", act: play("クレメンタイン/1②", 相2) },
  { from: "0118", to: "0120", what: "相2:多重投影(自3 5枚・自4 4枚)", act: seq(hand(0, [["攻撃", 自3], ["攻撃", 自3], ["環行・ラモンナ/3", 自3], [SA2, 自3], [SA2, 自3], ["攻撃", 自4], ["サルバドル/2①", 自4], [SA2, 自4], ["サルバドル/3", 自4]]), play("クレメンタイン/1①", 相2)) },
  { from: "0120", to: "0121", what: "相3:歓楽の飽食", act: play("ドゥルセイン/3①", 相3) },
  { from: "0121", to: "0122", what: "相3:攻撃", act: play("攻撃", 相3) },
  { from: "0122", to: "0124", what: "相3:狂気解放 → 自3 死亡", act: seq(hand(0, [["攻撃", 自3], ["攻撃", 自3], ["環行・ラモンナ/3", 自3], [SA2, 自3], [SA2, 自3], ["攻撃", 自4], ["サルバドル/2①", 自4], [SA2, 自4], ["サルバドル/3", 自4]]), burst(相3)), extra: handOf(0) },
  { from: "0124", to: "0125", what: "相3:冥夢の帳 → 相4", act: play("ドゥルセイン/1", 相3, 相4) },
  { from: "0125", to: "0126", what: "相2:心理的絞殺 → 自4", act: play("クレメンタイン/2", 相2, 自4) },
  { from: "0126", to: "0128", what: "相のターン終了", act: endTurn },
  { from: "0129", to: "0130", what: "自4:審判 → 相4", act: play("サルバドル/3", 自4, 相4) },
  { from: "0130", to: "0131", what: "自4:聖なる骨肉(相2・相4)", act: randomHits([相2, 相4], play(SA2, 自4)) },
  { from: "0131", to: "0132", what: "自4:聖なる骨肉(相2・相3)→ 相2 死亡", act: randomHits([相2, 相3], play(SA2, 自4)) },
  { from: "0132", to: "0134", what: "自4:聖なる骨肉(相3・相4)", act: randomHits([相3, 相4], play(SA2, 自4)) },
  { from: "0137", to: "0138", what: "自4:狂気解放 → 相4 死亡", act: randomHits([相3, 相4], burst(自4)) },
  { from: "0138", to: "0139", what: "自4:攻撃", act: play("攻撃", 自4) },
  { from: "0140", to: "0141", what: "自4:攻撃", act: play("攻撃", 自4) },
  // 0143→0144(最後のターン終了)は比べない:腐朽の贈り物で相3 が倒れて勝ちが決まり、engine はそこで止まる(実機は出血まで画面に出る)
];

// ---------- 比べる ----------
function diff(g: GameState, to: Ev): string[] {
  const out: string[] = [];
  for (let u = 0; u < 8; u++) {
    const r = to.units[u];
    if (!r) continue;
    const alive = gu(g, u, U.Alive) === 1;
    const d: string[] = [];
    const recAlive = !(r.dead || r.hp === 0);
    if (alive !== recAlive) d.push(`生死 実機${recAlive ? "生" : "死"}/engine${alive ? "生" : "死"}`);
    if (r.hp !== null && r.hp !== gu(g, u, U.Hp)) d.push(`ライフ 実機${r.hp}/engine${gu(g, u, U.Hp)}`);
    if (r.shield !== null && r.shield !== gu(g, u, U.Shield)) d.push(`シールド 実機${r.shield}/engine${gu(g, u, U.Shield)}`);
    if (r.mad !== null && r.mad !== gu(g, u, U.Madness)) d.push(`狂気 実機${r.mad}/engine${gu(g, u, U.Madness)}`);
    if (alive || recAlive) {
      const rec = new Map<S, number>();
      let dh = 0;
      for (const [name, n] of r.st) { const s = stOf(to, u, name); if (s === "delayHeal") dh += n; else if (s !== null) rec.set(s, n); }
      for (const s of CMP_ST) {
        const a = rec.get(s) ?? 0, b = gs(g, u, s);
        if (a !== b) d.push(`${ST_NAME[s]} 実機${a}/engine${b}`);
      }
      const edh = g.delayed.filter((x) => x.kind === DelayedKind.Heal && x.targetUnit === u).reduce((a, x) => a + x.value, 0);
      if (dh !== edh) d.push(`遅延治癒 実機${dh}/engine${edh}`);
    }
    if (d.length) out.push(`${UN[u]}:${d.join("・")}`);
  }
  const side = g.active;
  const m = to.ap[side].match(/^(\d+)\/(\d+)/);
  if (m && (+m[1] !== g.players[side].ap || +m[2] !== g.players[side].apMax)) out.push(`行動力(${side ? "相" : "自"})実機${m[1]}/${m[2]}・engine${g.players[side].ap}/${g.players[side].apMax}`);
  return out;
}
/** 手札・山札の枚数(詰め物の都合でずれるので、合否には数えず参考に出す) */
function cardCounts(g: GameState, to: Ev): string[] {
  const out: string[] = [];
  for (const s of [0, 1] as Side[]) {
    if (to.hand[s] !== null && to.hand[s] !== g.players[s].hand.length) out.push(`手札(${s ? "相" : "自"})実機${to.hand[s]}・engine${g.players[s].hand.length}`);
    if (to.deck[s] !== null && to.deck[s] !== g.players[s].deck.length) out.push(`山札(${s ? "相" : "自"})実機${to.deck[s]}・engine${g.players[s].deck.length}`);
  }
  return out;
}

if (/replay-check-ranked2/.test(process.argv[1])) {
let bad = 0;
for (const c of CHECKS) {
  const g = build(c.from, c.turnOverride);
  g.log = [];
  let err = "";
  try { c.act(g); } catch (e) { err = String(e); }
  const to = evs.get(c.to)!;
  const d = err ? [`エラー:${err}`] : diff(g, to);
  const ex = err ? [] : [...(c.extra ? c.extra(g) : []), ...cardCounts(g, to)];
  if (d.length) bad++;
  console.log(`${d.length ? "✗" : "○"} ${c.from}→${c.to} ${c.what}`);
  for (const x of d) console.log(`    ${x}`);
  for (const x of ex) console.log(`    (参考)${x}`);
  if (process.env.LOG && d.length) for (const l of g.log ?? []) console.log(`      | ${"  ".repeat(l.depth)}${l.text}`);
}
console.log(`\n${CHECKS.length} 手のうち、合わない手 ${bad}`);
}
