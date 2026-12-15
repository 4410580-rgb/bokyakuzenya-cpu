// 小型の Policy-Value Network(Carbon E0 2026-12-15 の ES-PVNet)の特徴量と推論。
// ・手番の側(g.active)から見る。使う情報は、公開の盤面・自分の手札・自分の山札の中身(順番は使わない)・相手の「見えている札」だけ
// ・ここの形(寸法・並び)を変えたら、scripts/net-export.ts の出力と scripts/net-train.py も揃える
// ・推論は Float32Array の手書きのループ(外のライブラリなし。ブラウザでも同じ物が動く)
import {
  CARDS, CHAR_LIST, U, S, gu, gs, alive, effCost, handLimit, aKind, aIndex, aTarget, aChoice, AK, histDef, histTurn, histUsed, DelayedKind, CardFlag,
  type GameState, type Action, type Side, type CardInst,
} from "../engine/index.ts";

export const EMB = 16, UF = 52, HF = 14, GF = 30, MAXH = 14, MAXD = 40, MAXK = 12, UH = 24, T1 = 96, T2 = 48;
export const U_IN = 2 * EMB + UF; // 84
export const H_IN = EMB + HF; // 30
export const G_EMB = 5 * EMB; // 山札の平均・見えている相手の札の平均・自分の履歴2つ・相手の履歴1つ
export const T_IN = 8 * UH + 2 * UH + G_EMB + GF; // 350
export const NCARD = 400, NCHAR = 64; // 埋め込みの行数(余裕を持たせる)

// 公開の状態 34種 + 効果に効く内部フラグ 10種
const FLAGS = [S.RotanBuff, S.LilyPainMadness, S.FaintGravity, S.KaexSkillLeft, S.TaisBloodGuide, S.OrlaEmpowered, S.SayaNextCostMinus2, S.PrivateRestNext2x, S.MirrorNextAtk, S.CruelBowDiscard];
const NPUB = S.ApBorrow + 1;
const LOG = new Float32Array(1024);
for (let i = 0; i < LOG.length; i++) LOG[i] = 0.5 * Math.log1p(i);
const lg = (v: number) => (v <= 0 ? 0 : v < 1024 ? LOG[v | 0] : LOG[1023]);

/** 1局面の入力(使い回しの入れ物) */
export interface Enc {
  uc: Uint16Array; uf: Uint16Array; ux: Float32Array; // 覚醒体 8(自分の4・相手の4)
  nh: number; hid: Uint16Array; hx: Float32Array; // 手札
  nd: number; deck: Uint16Array; nk: number; known: Uint16Array; hist: Uint16Array; gx: Float32Array;
}
export const newEnc = (): Enc => ({
  uc: new Uint16Array(8), uf: new Uint16Array(8), ux: new Float32Array(8 * UF), nh: 0, hid: new Uint16Array(MAXH), hx: new Float32Array(MAXH * HF),
  nd: 0, deck: new Uint16Array(MAXD), nk: 0, known: new Uint16Array(MAXK), hist: new Uint16Array(3), gx: new Float32Array(GF),
});

export function encodeCard(g: GameState, side: Side, c: CardInst, hx: Float32Array, o: number) {
  const d = CARDS[c.defId], cost = effCost(g, side, c), ap = g.players[side].ap;
  hx[o] = cost / 5; hx[o + 1] = cost <= ap ? 1 : 0; hx[o + 2] = d.cost === "x" ? 1 : 0; hx[o + 3] = c.usesLeft / 3;
  hx[o + 4] = c.powerPctMod / 50; hx[o + 5] = c.bonusDmg / 10; hx[o + 6] = lg(c.buriedPain); hx[o + 7] = c.flags & CardFlag.Phantom ? 1 : 0; hx[o + 8] = c.flags & CardFlag.VoidCard ? 1 : 0;
  for (let k = 0; k < 4; k++) hx[o + 9 + k] = c.owner >= 0 && (c.owner & 3) === k ? 1 : 0;
  hx[o + 13] = c.owner >= 0 && !alive(g, c.owner) ? 1 : 0;
}

/** 最後のスキルの履歴:今のターンより前の、まだ環行・ラモンナの解放で拾っていない新しい方から n 件 */
function history(g: GameState, side: Side, n: number, out: Uint16Array, o: number) {
  const h = g.players[side].skillHistory;
  let got = 0;
  for (let i = h.length - 1; i >= 0 && got < n; i--) { if (histTurn(h[i]) >= g.turn || histUsed(h[i]) & 1) continue; out[o + got++] = histDef(h[i]); }
  while (got < n) out[o + got++] = 0;
}

export function encode(g: GameState, e: Enc): void {
  const side = g.active as Side, opp = (side ^ 1) as Side;
  for (let r = 0; r < 8; r++) {
    const u = side === 0 ? r : r ^ 4, o = r * UF, x = e.ux;
    const al = alive(g, u);
    // 効果が止まっている運命の札は、付いていない扱いにする(engine の判定と同じ印。纏着そのものは状態の欄で見える)
    e.uc[r] = g.charIds[u]; e.uf[r] = gs(g, u, S.FateDisabledThisTurn) > 0 ? 0 : gu(g, u, U.FateDefId);
    const hp = gu(g, u, U.Hp), mx = Math.max(1, gu(g, u, U.MaxHp)), m = gu(g, u, U.Madness);
    x[o] = al ? 1 : 0; x[o + 1] = hp / 100; x[o + 2] = hp / mx; x[o + 3] = mx / 100; x[o + 4] = lg(gu(g, u, U.Shield)); x[o + 5] = m / 100; x[o + 6] = m >= 100 ? 1 : 0; x[o + 7] = lg(gu(g, u, U.FateCounter));
    for (let s = 0; s < NPUB; s++) x[o + 8 + s] = lg(gs(g, u, s));
    for (let k = 0; k < FLAGS.length; k++) x[o + 8 + NPUB + k] = lg(gs(g, u, FLAGS[k]));
  }
  const p = g.players[side], q = g.players[opp];
  e.nh = Math.min(MAXH, p.hand.length);
  for (let i = 0; i < e.nh; i++) { e.hid[i] = p.hand[i].defId; encodeCard(g, side, p.hand[i], e.hx, i * HF); }
  e.nd = Math.min(MAXD, p.deck.length);
  for (let i = 0; i < e.nd; i++) e.deck[i] = p.deck[i].defId;
  for (const c of p.returnPool) if (e.nd < MAXD) e.deck[e.nd++] = c.defId; // 次の山札に戻る札も、これから引ける札として含める
  e.nk = 0;
  for (const c of q.hand) if (c.flags & CardFlag.KnownToEnemy && e.nk < MAXK) e.known[e.nk++] = c.defId;
  history(g, side, 2, e.hist, 0); history(g, opp, 1, e.hist, 2);
  let dh0 = 0, dh1 = 0, dm0 = 0, dm1 = 0, dx0 = 0, dx1 = 0;
  for (const d of g.delayed) {
    const own = d.side === side;
    if (d.kind === DelayedKind.Heal) { if (own) dh0 += d.value; else dh1 += d.value; } else if (d.kind === DelayedKind.Madness) { if (own) dm0 += d.value; else dm1 += d.value; } else if (own) dx0++; else dx1++;
  }
  const x = e.gx;
  x[0] = p.ap / 10; x[1] = p.apMax / 10; x[2] = q.apMax / 10; x[3] = g.turn / 20; x[4] = p.hand.length / 10; x[5] = q.hand.length / 10; x[6] = p.deck.length / 26; x[7] = q.deck.length / 26;
  x[8] = p.thousandFoldBonus / 20; x[9] = q.thousandFoldBonus / 20; x[10] = (handLimit(g, side) - 10) / 4; x[11] = (handLimit(g, opp) - 10) / 4; x[12] = g.firstSide === side ? 1 : 0; x[13] = g.pending ? 1 : 0;
  x[14] = lg(dh0); x[15] = lg(dh1); x[16] = lg(dm0); x[17] = lg(dm1); x[18] = dx0 / 2; x[19] = dx1 / 2;
  x[20] = p.attacksPlayed / 5; x[21] = p.skillsPlayed / 5; x[22] = p.cardsPlayed / 10; x[23] = p.apSpentThisTurn / 10; x[24] = p.enemySkillsThisTurn / 5; x[25] = p.boxChildBonus / 20; x[26] = q.boxChildBonus / 20;
  x[27] = p.returnPool.length / 6; x[28] = q.returnPool.length / 6; x[29] = 1;
}

// ---------- 重み ----------
/** 行列は出力ごとに入力が並ぶ [出力][入力]。バイアスは b */
const SHAPES: [string, number][] = [
  ["ce", NCHAR * EMB], ["ke", NCARD * EMB],
  ["uw", UH * U_IN], ["ub", UH], ["hw", UH * H_IN], ["hb", UH],
  ["t1w", T1 * T_IN], ["t1b", T1], ["t2w", T2 * T1], ["t2b", T2],
  ["vw", T2], ["vb", 1],
  ["gc", UH * T2], ["gcb", UH], ["cv", UH], ["cm", UH * UH], ["cc", 4 * UH], // カード:文脈のゲート・素点・対象との双線形・選択肢
  ["gb", UH * T2], ["gbb", UH], ["bv", UH], ["bm", UH * UH], ["bc", 4 * UH], // 狂気解放
  ["tz", UH * T2], // 対象だけで決まる点(文脈×対象)
  ["ew", T2], ["eb", 1], // 終了
  ["pw", T2 * EMB], ["pb", 1], // 選ぶ(pending):候補の埋め込みと文脈の双線形
  ["sk", 16], // 基礎の盤面差(自分−相手)から価値へ直接足す線形の項。未見の編成で価値が暴れないように(Carbon E0 2往復目)
];
export const NPARAM = SHAPES.reduce((a, [, n]) => a + n, 0);
export type Net = Record<string, Float32Array>;
export function loadNet(flat: Float32Array): Net {
  if (flat.length === NPARAM - 16) { const f = new Float32Array(NPARAM); f.set(flat); flat = f; } // 初版(sk なし)
  if (flat.length !== NPARAM) throw new Error(`重みの数が合わない:${flat.length} ≠ ${NPARAM}`);
  const w: Net = {}; let o = 0;
  for (const [k, n] of SHAPES) { w[k] = flat.subarray(o, o + n); o += n; }
  return w;
}

/** 木のノードに残す文脈(Trunk の出力 z と覚醒体の表現 u。それに狂気解放・カードのゲート) */
export interface NodeCtx { z: Float32Array; u: Float32Array; gc: Float32Array; gb: Float32Array; ut: Float32Array; end: number }

const ui = new Float32Array(U_IN), hi = new Float32Array(H_IN), ti = new Float32Array(T_IN), h1 = new Float32Array(T1), hk = new Float32Array(UH), km = new Float32Array(UH), hx1 = new Float32Array(HF);
function lin(w: Float32Array, b: Float32Array | null, x: Float32Array, n: number, out: Float32Array, oo: number, m: number, relu: boolean) {
  for (let j = 0, k = 0; j < m; j++) {
    let s = b ? b[j] : 0;
    for (let i = 0; i < n; i++, k++) s += w[k] * x[i];
    out[oo + j] = relu && s < 0 ? 0 : s;
  }
}
/** 基礎の盤面差 16個:覚醒体の列(生存・ライフ・割合・シールド・狂気・狂気100・運命の札・バリア・軟化・毒・出血・特効)の 自分−相手 と、手札・山札・行動力上限・行動力 */
export const SK_COL = [0, 1, 2, 4, 5, 6, 8 + S.Barrier, 8 + S.Vulnerable, 8 + S.Poison, 8 + S.Bleed, 8 + S.SpecialEff];
export function skipFeat(e: Enc, out: Float32Array) {
  for (let k = 0; k < SK_COL.length; k++) { let v = 0; for (let r = 0; r < 8; r++) if (e.ux[r * UF]) v += r < 4 ? e.ux[r * UF + SK_COL[k]] : -e.ux[r * UF + SK_COL[k]]; out[k] = v; }
  let f = 0; for (let r = 0; r < 8; r++) if (e.ux[r * UF] && e.uf[r]) f += r < 4 ? 1 : -1;
  out[11] = f; out[12] = e.gx[4] - e.gx[5]; out[13] = e.gx[6] - e.gx[7]; out[14] = e.gx[1] - e.gx[2]; out[15] = e.gx[0];
}
const sk = new Float32Array(16);
function cardVec(w: Net, id: number, hx: Float32Array, ho: number, out: Float32Array) {
  const eo = id * EMB;
  for (let i = 0; i < EMB; i++) hi[i] = w.ke[eo + i];
  for (let i = 0; i < HF; i++) hi[EMB + i] = hx[ho + i];
  lin(w.hw, w.hb, hi, H_IN, out, 0, UH, true);
}

/** 局面を1回だけ評価する:手番の側から見た価値(-1〜1)と、手の点数を後で出すための文脈 */
export function evalNet(w: Net, e: Enc): { v: number; ctx: NodeCtx } {
  const u = new Float32Array(8 * UH), z = new Float32Array(T2);
  for (let r = 0; r < 8; r++) {
    const co = e.uc[r] * EMB, fo = e.uf[r] * EMB;
    for (let i = 0; i < EMB; i++) { ui[i] = w.ce[co + i]; ui[EMB + i] = e.uf[r] ? w.ke[fo + i] : 0; }
    for (let i = 0; i < UF; i++) ui[2 * EMB + i] = e.ux[r * UF + i];
    lin(w.uw, w.ub, ui, U_IN, u, r * UH, UH, true);
  }
  ti.fill(0); ti.set(u, 0);
  let o = 8 * UH;
  for (let c = 0; c < e.nh; c++) {
    cardVec(w, e.hid[c], e.hx, c * HF, hk);
    for (let i = 0; i < UH; i++) { ti[o + i] += hk[i] / e.nh; if (hk[i] > ti[o + UH + i]) ti[o + UH + i] = hk[i]; }
  }
  o += 2 * UH;
  const mean = (ids: Uint16Array, n: number) => { for (let c = 0; c < n; c++) { const k = ids[c] * EMB; for (let i = 0; i < EMB; i++) ti[o + i] += w.ke[k + i] / n; } o += EMB; };
  mean(e.deck, e.nd); mean(e.known, e.nk);
  for (let h = 0; h < 3; h++) { if (e.hist[h]) { const k = e.hist[h] * EMB; for (let i = 0; i < EMB; i++) ti[o + i] = w.ke[k + i]; } o += EMB; }
  ti.set(e.gx, o);
  lin(w.t1w, w.t1b, ti, T_IN, h1, 0, T1, true);
  lin(w.t2w, w.t2b, h1, T1, z, 0, T2, true);
  let v = w.vb[0], end = w.eb[0];
  for (let i = 0; i < T2; i++) { v += w.vw[i] * z[i]; end += w.ew[i] * z[i]; }
  skipFeat(e, sk); for (let i = 0; i < 16; i++) v += w.sk[i] * sk[i];
  const gc = new Float32Array(UH), gb = new Float32Array(UH), tz = hk, ut = new Float32Array(8);
  lin(w.gc, w.gcb, z, T2, gc, 0, UH, false); lin(w.gb, w.gbb, z, T2, gb, 0, UH, false); lin(w.tz, null, z, T2, tz, 0, UH, false);
  for (let r = 0; r < 8; r++) { let s = 0; for (let i = 0; i < UH; i++) s += tz[i] * u[r * UH + i]; ut[r] = s; }
  return { v: Math.tanh(v), ctx: { z, u, gc, gb, ut, end } };
}

function rowTimes(k: Float32Array, ko: number, m: Float32Array, out: Float32Array, oo: number) {
  for (let j = 0; j < UH; j++) out[oo + j] = 0;
  for (let i = 0; i < UH; i++) { const ki = k[ko + i]; if (ki === 0) continue; const p = i * UH; for (let j = 0; j < UH; j++) out[oo + j] += ki * m[p + j]; }
}
function score(k: Float32Array, kM: Float32Array, o: number, v: Float32Array, ch: Float32Array, c: NodeCtx, t: number, choice: number): number {
  let s = 0;
  const co = choice * UH;
  for (let i = 0; i < UH; i++) s += k[o + i] * (v[i] + ch[co + i]);
  if (t >= 0) { const uo = t * UH; for (let j = 0; j < UH; j++) s += kM[o + j] * c.u[uo + j]; s += c.ut[t]; }
  return s;
}
// 同じ盤面で手を順に見る間、手札・狂気解放ごとのベクトルを使い回す。盤面が変わるたびに newPosition() を呼ぶ
const SLOTS = 64 + 4, kv = new Float32Array(SLOTS * UH), kmv = new Float32Array(SLOTS * UH), stamp = new Int32Array(SLOTS);
let pos = 0;
export function newPosition() { pos++; }

/** 手の点数(softmax の前)。同じ盤面の手を続けて見る前に newPosition() を呼ぶ。g は今の決定化の盤面。文脈はノードに残した物を使う */
export function actionLogit(w: Net, c: NodeCtx, g: GameState, a: Action): number {
  const k = aKind(a), side = g.active as Side;
  if (k === AK.EndTurn) return c.end;
  if (k === AK.Pending) {
    const eo = g.pending!.options[aIndex(a)] * EMB; let s = w.pb[0];
    for (let i = 0, p = 0; i < T2; i++) { const zi = c.z[i]; if (zi === 0) { p += EMB; continue; } let q = 0; for (let j = 0; j < EMB; j++, p++) q += w.pw[p] * w.ke[eo + j]; s += zi * q; }
    return s;
  }
  const t0 = aTarget(a), t = t0 < 0 ? -1 : side === 0 ? t0 : t0 ^ 4;
  if (k === AK.Burst) {
    const n = aIndex(a) & 3, q = 64 + n, uo = n * UH, o = q * UH;
    if (stamp[q] !== pos) { stamp[q] = pos; for (let i = 0; i < UH; i++) kv[o + i] = c.u[uo + i] * (1 + c.gb[i]); rowTimes(kv, o, w.bm, kmv, o); }
    return score(kv, kmv, o, w.bv, w.bc, c, t, aChoice(a));
  }
  const q = aIndex(a), o = q * UH;
  if (stamp[q] !== pos) {
    stamp[q] = pos;
    const card = g.players[side].hand[q];
    encodeCard(g, side, card, hx1, 0);
    cardVec(w, card.defId, hx1, 0, km);
    for (let i = 0; i < UH; i++) kv[o + i] = km[i] * (1 + c.gc[i]);
    rowTimes(kv, o, w.cm, kmv, o);
  }
  return score(kv, kmv, o, w.cv, w.cc, c, t, aChoice(a));
}
void CHAR_LIST;
