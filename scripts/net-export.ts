// 自己対戦のログ(selfplay-log.ts の v5 以降:actions と pis)を engine で再生し、Policy-Value Network の学習データをバイナリで書き出す
// npx tsx scripts/net-export.ts <出力の頭> <ログ…>  → <頭>.u16(id・手・訪問数)・<頭>.f32(連続値は int16 の固定小数 1/1024)・<頭>.json(形と件数)
import { openSync, writeSync, closeSync, readFileSync, writeFileSync } from "node:fs";
import { CARDS, newGame, step, aKind, aIndex, aTarget, aChoice, legalActions, AK } from "../src/engine/index.ts";
import { actionSemKey } from "../src/ai/puct.ts";
import { newEnc, encode, UF, HF, GF, MAXH, MAXD, MAXK } from "../src/ai/net.ts";

const [head, ...files] = process.argv.slice(2);
const MAXA = 40;
const NU = 8 + 8 + 3 + MAXD + MAXK + MAXH + 3 * MAXA + 4; // …, nh, nd, nk, na
const NX = 8 * UF + MAXH * HF + GF;
const BATCH = 4096;
const bu = new Uint16Array(NU * BATCH), bx = new Int16Array(NX * BATCH), by = new Int32Array(4 * BATCH); // y: 勝ち±1, 試合番号, ターン, 使う(1)
const fu = openSync(head + ".u16", "w"), fx = openSync(head + ".i16", "w"), fy = openSync(head + ".y32", "w");
let n = 0, total = 0, broken = 0, gid = 0, cutA = 0, cutH = 0, clip = 0;
const flush = () => { if (!n) return; writeSync(fu, new Uint8Array(bu.buffer, 0, n * NU * 2)); writeSync(fx, new Uint8Array(bx.buffer, 0, n * NX * 2)); writeSync(fy, new Uint8Array(by.buffer, 0, n * 16)); total += n; n = 0; bu.fill(0); };
const q = (v: number) => { const x = Math.round(v * 1024); if (x > 32767 || x < -32768) { clip++; return x > 0 ? 32767 : -32768; } return x; };
const e = newEnc();
for (const f of files) for (const l of readFileSync(f, "utf8").split("\n")) {
  if (!l) continue;
  const r = JSON.parse(l);
  if (r.winner !== 0 && r.winner !== 1 || !r.pis) continue;
  gid++;
  const g = newGame(r.teams, r.seed, r.firstSide);
  const pm = new Map<number, [number, number][]>(r.pis);
  const n0 = n; let ok = true; const t0 = total;
  try {
    for (let i = 0; i < r.actions.length; i++) {
      const pi = pm.get(i);
      if (pi && g.phase === 0 && g.winner === -1) {
        const acts = legalActions(g);
        if (acts.length > 1) {
          const cnt = new Map<number, number>(pi); const rows: [number, number, number][] = []; const seen = new Set<number>();
          const side = g.active;
          for (const a of acts) {
            const key = actionSemKey(g, a); if (seen.has(key)) continue; seen.add(key);
            const k = aKind(a), t0 = aTarget(a), t = t0 < 0 ? 8 : side === 0 ? t0 : t0 ^ 4;
            if (k === AK.PlayCard && aIndex(a) >= MAXH) { cutH++; continue; }
            const idx = k === AK.Burst ? aIndex(a) & 3 : aIndex(a);
            rows.push([k | (idx << 2) | (t << 8) | (aChoice(a) << 12), k === AK.Pending ? g.pending!.options[aIndex(a)] : 0, cnt.get(a) ?? 0]);
          }
          if (rows.length > MAXA) { cutA++; rows.sort((x, y) => y[2] - x[2]); rows.length = MAXA; }
          encode(g, e);
          let o = n * NU; bu.set(e.uc, o); bu.set(e.uf, o + 8); bu.set(e.hist, o + 16); o += 19;
          bu.set(e.deck.subarray(0, e.nd), o); o += MAXD; bu.set(e.known.subarray(0, e.nk), o); o += MAXK; bu.set(e.hid.subarray(0, e.nh), o); o += MAXH;
          for (let k = 0; k < rows.length; k++) { bu[o + 3 * k] = rows[k][0]; bu[o + 3 * k + 1] = rows[k][1]; bu[o + 3 * k + 2] = Math.min(65535, rows[k][2]); }
          o += 3 * MAXA; bu[o] = e.nh; bu[o + 1] = e.nd; bu[o + 2] = e.nk; bu[o + 3] = rows.length;
          let x = n * NX; for (let k = 0; k < 8 * UF; k++) bx[x++] = q(e.ux[k]);
          for (let k = 0; k < MAXH * HF; k++) bx[x++] = k < e.nh * HF ? q(e.hx[k]) : 0;
          for (let k = 0; k < GF; k++) bx[x++] = q(e.gx[k]);
          by[4 * n] = r.winner === side ? 1 : -1; by[4 * n + 1] = gid; by[4 * n + 2] = g.turn; by[4 * n + 3] = r.id;
          if (++n === BATCH) flush();
        }
      }
      step(g, r.actions[i]);
    }
  } catch { ok = false; broken++; }
  void n0; void ok; void t0;
}
flush(); closeSync(fu); closeSync(fx); closeSync(fy);
writeFileSync(head + ".json", JSON.stringify({ n: total, NU, NX, UF, HF, GF, MAXH, MAXD, MAXK, MAXA, games: gid, ncard: CARDS.length }));
console.log({ total, gid, broken, cutA, cutH, clip });
