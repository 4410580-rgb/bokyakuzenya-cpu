// 実機の対戦記録(ミューズが録画から起こした 記録.md)と engine の突き合わせ。
// 出来事ごとに「直前の記録の盤面」を engine に置き、同じ手を打って、次の記録の盤面と比べる(1手ずつ独立に比べるので、ずれが積もらない)。
// 使い方:npx tsx scripts/replay-check.ts [data/records/20261214-ranked1/記録.md]
import { readFileSync } from "node:fs";
import {
  newGame, step, pack, AK, gu, su, gs, ss, S, U, cardId, makeCard, CARDS, addDelayedHeal, cloneGame,
  SourceKind, DelayedKind, type GameState, type Team, type Side, type CardInst,
} from "../src/engine/index.ts";
import { POISON_DECK } from "../src/verify/teams.ts";

// ---------- 記録の読み取り ----------
type UnitRow = { hp: number | null; mad: number | null; shield: number | null; st: Map<string, number>; fate: string; dead: boolean };
type Ev = { id: string; title: string; line: number; units: (UnitRow | null)[]; ap: [string, string]; hand: [number | null, number | null]; deck: [number | null, number | null] };

const path = process.argv[2] ?? "data/records/20261214-ranked1/記録.md";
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

// ---------- 記録の読み違いの直し(画像と前後の流れで検証した物) ----------
// 0035・0036:この動画のミューズはシールドをライフに足して読んでいた(116=91+25、106=91+15、96=91+5)
for (const id of ["cut6", "0035", "0036", "0037", "0038"]) { const u = evs.get(id)?.units[0]; if (u) u.hp = 91; }
// 0059:相3 の軟化は持ち主(相手)のターン開始で消えている(画像 0059 に軟化の印が無い)
evs.get("0059")?.units[6]?.st.delete("軟化");
// 0064〜0067:相4 の華やかな章は死の詩で使い切っている(画像 0064 に白い印が無い。ミューズは 0067 まで書き続けた)
for (const id of ["0064", "0065", "0066", "0067"]) evs.get(id)?.units[7]?.st.delete("白い菱形");

// 状態の名前 → engine の状態。動画7〜9(0052 以降)のミューズは、完全麻痺の印(紫の手)を「倦怠」、本当の倦怠(紫の斜線の剣)を「麻痺」と書いた
const LATE = new Set(Array.from({ length: 23 }, (_, i) => String(52 + i).padStart(4, "0")));
const FULLPARA_UNITS = new Set([2, 3, 5, 6]); // 霊魂の詩で完全麻痺1 が付いたままの4体
function stOf(ev: Ev, u: number, name: string): S | "delayHeal" | null {
  if (LATE.has(ev.id)) {
    if (name === "倦怠") return FULLPARA_UNITS.has(u) ? S.FullParalyze : S.Weaken;
    if (name === "麻痺") return S.Weaken;
  }
  const T: Record<string, S | "delayHeal"> = {
    毒: S.Poison, 出血: S.Bleed, バリア: S.Barrier, 蓄力: S.Charge, 特効: S.SpecialEff, 挑発: S.Taunt, 赤い的: S.Taunt, "赤い的?": S.Taunt,
    昏睡: S.Coma, 昏睡耐性: S.ComaResist, 麻痺: S.Paralyze, 完全麻痺: S.FullParalyze, 紫の下矢印: S.FullParalyze, 倦怠: S.Weaken, 軟化: S.Vulnerable,
    重傷: S.Grief, 特効減少: S.SpecialEffDown, 哀悼の濃墨: S.OrlaEmpowered, 白い菱形: S.OrlaEmpowered, 遅延治癒: "delayHeal",
  };
  return T[name] ?? null;
}
const CMP_ST: S[] = [S.Poison, S.Bleed, S.Barrier, S.Charge, S.SpecialEff, S.Taunt, S.Coma, S.ComaResist, S.Paralyze, S.FullParalyze, S.Weaken, S.Vulnerable, S.Grief, S.SpecialEffDown, S.OrlaEmpowered];
const ST_NAME: Partial<Record<S, string>> = {
  [S.Poison]: "毒", [S.Bleed]: "出血", [S.Barrier]: "バリア", [S.Charge]: "蓄力", [S.SpecialEff]: "特効", [S.Taunt]: "挑発", [S.Coma]: "昏睡", [S.ComaResist]: "昏睡耐性",
  [S.Paralyze]: "麻痺", [S.FullParalyze]: "完全麻痺", [S.Weaken]: "倦怠", [S.Vulnerable]: "軟化", [S.Grief]: "重傷", [S.SpecialEffDown]: "特効減少", [S.OrlaEmpowered]: "華やかな章",
};

// ---------- 対戦の設定 ----------
const OPP: Team = { chars: ["サンガー", "ニムフィーア", "ヘロット", "オルラ"], keyOrders: ["純白の出会い", "新世界に捧ぐ"], fates: ["切断と危害", "迫る太陽", "安息の口づけ", "暴風雨の中で"] };
const ME: Team = POISON_DECK; // 自(side 0)は後攻、相(side 1)が先攻
const UN = ["自1", "自2", "自3", "自4", "相1", "相2", "相3", "相4"];
// 運命の札(印の読みは揺れるので、使われた出来事から決める):[付けた出来事, 覚醒体, 札]
const FATES: [string, number, string][] = [["0003", 7, "切断と危害"], ["0016", 1, "腐朽の贈り物"], ["0018", 3, "吸う"], ["0034", 5, "迫る太陽"], ["0051", 6, "安息の口づけ"], ["0060", 4, "暴風雨の中で"]];
// 正しい時系列(ミューズの並びは 0022〜0029 と 0030〜0038 の位置がずれていた)
const ORDER = [
  ..."0001 0002 0003 0004 0005 0006 0007 0008 0009 0010 0011 cut1 0012 0013 0014 0015 0016 0017 0018 0019 0020 0021 cut4 0030 0031 0032 0033 0034 cut5 cut6 0035 0036 0037 0038".split(" "),
  ..."0039 0040 0041 0042 0043 cut7 cut8 0044 0045 0046 0047 0048 0049 0050 0051 cut9 cut2 0022 0023 0024 0025 0026 0027 0028 0029 cut3".split(" "),
  ..."0052 0053 0054 0055 0056 0057 0058 0059 0060 0061 0062 0063 0064 0065 0066 0067 0068 0069 0070 0071 0072 0073 0074".split(" "),
];
// 各出来事のターン(奇数 = 相の番)
const TURN_START = ["0002", "0008", "0012", "0015", "0033", "0039", "0049", "0028", "0059", "0069"];
function turnOf(id: string): number {
  const i = ORDER.indexOf(id);
  let t = 0;
  for (let k = 0; k <= i; k++) { const j = TURN_START.indexOf(ORDER[k]); if (j >= 0) t = j + 1; }
  return t;
}

// ---------- 盤面を engine に置く ----------
const filler = (g: GameState) => makeCard(g, cardId("幻視"), -1);
function build(fromId: string, toTurn = turnOf(fromId)): GameState {
  const ev = evs.get(fromId)!;
  const T = toTurn;
  const g = newGame([ME, OPP], 1, 1);
  g.phase = 0; g.pending = null; g.delayed = [];
  g.turn = T; g.round = Math.ceil(T / 2); g.active = (T % 2 === 1 ? 1 : 0) as Side;
  const me = g.players[0], op = g.players[1];
  me.turnsTaken = Math.floor(T / 2); op.turnsTaken = Math.ceil(T / 2);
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
  // 「前ターン開始時」:各側の直前2回の自分のターン開始の盤面
  for (const side of [0, 1] as Side[]) {
    const mine = TURN_START.map((id, i) => [id, i + 1] as const).filter(([, t]) => t % 2 === (side === 1 ? 1 : 0) && t <= T);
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
    const before = Array.from({ length: 8 }, (_, u) => gu(t, u, U.Hp) + gu(t, u, U.Shield) + 1000 * gs(t, u, S.Barrier));
    act(t);
    const got = [4, 5, 6, 7].filter((u) => gu(t, u, U.Hp) + gu(t, u, U.Shield) + 1000 * gs(t, u, S.Barrier) < before[u] || (gu(t, u, U.Alive) === 0 && before[u] > 0));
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
const CHECKS: Check[] = [
  { from: "0002", to: "0003", what: "相:切断と危害 → 相4", act: play("切断と危害", -1, 相4) },
  { from: "0003", to: "0004", what: "相4:攻撃(切断と危害)", act: play("攻撃", 相4) },
  { from: "0004", to: "0005", what: "相3:攻撃", act: play("攻撃", 相3) },
  { from: "0005", to: "0006", what: "相2:攻撃", act: play("攻撃", 相2) },
  { from: "0006", to: "0008", what: "相のターン終了 → 自のターン開始", act: endTurn },
  { from: "0008", to: "0009", what: "自3:現実模倣 → 霊魂の詩を選ぶ", act: seq(play("環行・ラモンナ/2①", 自3), pick("オルラ/3②")) },
  { from: "0009", to: "0010", what: "自3:霊魂の詩(コピーした物)→ 相2", act: play("オルラ/3②", 自3, 相2, (c) => { c.costMod = -3; }) },
  { from: "0010", to: "0012", what: "自1:攻撃 → 自のターン終了 → 相のターン開始", act: seq(play("攻撃", 自1), endTurn) },
  { from: "0012", to: "0013", what: "相4:霊魂の詩 → 自3", act: play("オルラ/3②", 相4, 自3) },
  { from: "0013", to: "0015", what: "相1:芸術の狂熱 → 相のターン終了 → 自のターン開始", act: seq(play("サンガー/1", 相1), endTurn) },
  { from: "0015", to: "0016", what: "自:腐朽の贈り物 → 自2", act: play("腐朽の贈り物", -1, 自2) },
  { from: "0016", to: "0017", what: "自:後の先", act: play("後の先", -1) },
  { from: "0017", to: "0018", what: "自:吸う → 自4", act: play("吸う", -1, 自4) },
  { from: "0018", to: "0019", what: "自1:小さな守護者", act: play("アイギス/0", 自1) },
  { from: "0019", to: "0020", what: "自:小さな願い → 自3", act: play("小さな願い", -1, 自3) },
  { from: "0020", to: "0021", what: "自2:攻撃", act: play("攻撃", 自2) },
  { from: "0021", to: "0030", what: "自1:硬化する石の皮膚", act: play("アイギス/1", 自1) },
  { from: "0030", to: "0033", what: "自4:聖なる骨肉(相1・相4)→ 自のターン終了 → 相のターン開始", act: seq(randomHits([相1, 相4], play("サルバドル/2②", 自4)), endTurn), extra: cost("サルバドル/2②", 自4) },
  { from: "0033", to: "0034", what: "相:迫る太陽 → 相2", act: play("迫る太陽", -1, 相2) },
  { from: "0034", to: "0035", what: "相2:海洋毒素 → 自1", act: play("ニムフィーア/2", 相2, 自1) },
  { from: "0035", to: "0036", what: "相3:攻撃", act: play("攻撃", 相3) },
  { from: "0036", to: "0037", what: "相3:怨恨", act: play("ヘロット/1", 相3) },
  { from: "0037", to: "0039", what: "相のターン終了 → 自のターン開始", act: endTurn },
  { from: "0039", to: "0040", what: "自4:攻撃(吸う)", act: play("攻撃", 自4) },
  { from: "0040", to: "0041", what: "自1:攻撃", act: play("攻撃", 自1) },
  { from: "0041", to: "0042", what: "自1:狂気解放 → 相1", act: burst(自1, 相1) },
  { from: "0042", to: "0043", what: "自:旅の荷物 → 札の無い味方", act: play("旅の荷物", -1, 自1) },
  { from: "0043", to: "0044", what: "自2:毒の蔓延", act: play("ニムフィーア/4", 自2) },
  { from: "0044", to: "0045", what: "自4:聖なる骨肉(準備済み・残り2回)", act: randomHits([相3, 相4], play("サルバドル/2②", 自4, -1, (c) => { c.usesLeft = 2; c.costMod = -1; })), extra: cost("サルバドル/2②", 自4) },
  { from: "0045", to: "0046", what: "自3:攻撃", act: play("攻撃", 自3) },
  { from: "0046", to: "0049", what: "自:幻視 → 自3 → 自のターン終了 → 相のターン開始", act: seq(play("幻視", -1, 自3), endTurn) },
  { from: "0049", to: "0050", what: "相4:攻撃(切断と危害)→ バリアの自4", act: play("攻撃", 相4) },
  { from: "0050", to: "0051", what: "相:安息の口づけ → 相3", act: play("安息の口づけ", -1, 相3) },
  { from: "0051", to: "0022", what: "相3:怨恨(残り2回)", act: play("ヘロット/1", 相3, -1, (c) => { c.usesLeft = 2; }) },
  { from: "0022", to: "0023", what: "相:純白の出会い", act: play("純白の出会い", -1) },
  { from: "0023", to: "0024", what: "相3:ヘロット 0(蓄力3・軟化)", act: play("ヘロット/0", 相3) },
  { from: "0024", to: "0025", what: "相2:攻撃(迫る太陽)", act: play("攻撃", 相2) },
  { from: "0025", to: "0026", what: "相4:狂気解放(華やかな章)", act: burst(相4) },
  { from: "0026", to: "0028", what: "相のターン終了 → 自のターン開始", act: endTurn },
  { from: "0028", to: "0029", what: "自4:懲悪(相2・相4)", act: randomHits([相2, 相4], play("サルバドル/2①", 自4)) },
  // ターン6 で使って戻った時に消費2へ戻り、ターン6 の終わりの準備で1
  { from: "0029", to: "0052", what: "自4:聖なる骨肉(残り1回・準備で消費1)", act: randomHits([相1, 相4], play("サルバドル/2②", 自4, -1, (c) => { c.usesLeft = 1; c.costMod = -1; })) },
  {
    from: "0052", to: "0053", what: "自3:狂気解放(スキルの履歴から2枚)", act: (g) => {
      const H = (t: number, k: string) => (t << 18) | cardId(k);
      g.players[0].skillHistory = [H(2, "環行・ラモンナ/2①"), H(2, "オルラ/3②"), H(4, "アイギス/0"), H(4, "アイギス/1"), H(4, "サルバドル/2②"), H(6, "ニムフィーア/4"), H(6, "サルバドル/2②"), H(8, "サルバドル/2①"), H(8, "サルバドル/2②")];
      burst(自3)(g);
    }, extra: (g) => [`受け取った物:${g.players[0].hand.slice(-2).map((c) => `${CARDS[c.defId].name}(消費${Math.max(0, (CARDS[c.defId].cost as number) + c.costMod)}・持ち主${UN[c.owner] ?? "人"})`).join("、")}`],
  },
  { from: "0053", to: "0054", what: "自3:毒の蔓延(コピーした物・消費0)", act: play("ニムフィーア/4", 自3, -1, (c) => { c.costMod = -4; }) },
  { from: "0054", to: "0055", what: "自1:打ち留める凝視 → 相3", act: play("アイギス/3", 自1, 相3) },
  { from: "0055", to: "0056", what: "自3:攻撃", act: play("攻撃", 自3) },
  { from: "0056", to: "0057", what: "自3:聖なる骨肉(コピーした物・消費0)", act: randomHits([相3, 相1], play("サルバドル/2②", 自3, -1, (c) => { c.costMod = -2; })), extra: cost("サルバドル/2②", 自3) },
  { from: "0057", to: "0059", what: "自のターン終了 → 相のターン開始", act: endTurn },
  { from: "0059", to: "0060", what: "相:暴風雨の中で → 相1", act: play("暴風雨の中で", -1, 相1) },
  { from: "0060", to: "0061", what: "相1:狂気解放 → 自2(貫通で自3)", act: burst(相1, 自2) },
  { from: "0061", to: "0062", what: "相:不平等な交換(新世界に捧ぐを選んだと見る)", act: seq(play("不平等な交換", -1), pick("新世界に捧ぐ")) },
  { from: "0062", to: "0063", what: "相:新世界に捧ぐ → 自1(貫通で自2)", act: play("新世界に捧ぐ", -1, 自1) },
  { from: "0063", to: "0064", what: "相4:死の詩(華やかな章)→ 自1", act: play("オルラ/3①", 相4, 自1) },
  { from: "0064", to: "0065", what: "相3:ヘロット 2", act: play("ヘロット/2", 相3) },
  { from: "0065", to: "0066", what: "相2:狂気解放(自我の葬儀)", act: burst(相2) },
  { from: "0066", to: "0067", what: "相3:狂気解放(絶望からの生還・手札7・蓄力5)", act: burst(相3) },
  { from: "0067", to: "0069", what: "相のターン終了 → 自のターン開始", act: endTurn },
  { from: "0069", to: "0071", what: "自2:狂気解放", act: burst(自2) },
  { from: "0071", to: "0072", what: "自:回帰の扉を越え", act: play("回帰の扉を越え", -1) },
  { from: "0072", to: "0073", what: "自2:有毒", act: play("ニムフィーア/3", 自2) },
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
