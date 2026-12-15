// ネットワークのマリガンの傾向(どの札を戻すか)。npx tsx scripts/net-mulligan-stats.ts <重み.bin> [1デッキの回数]
import { readFileSync } from "node:fs";
import { newGame, aIndex, CARDS, cloneGame, type Side } from "../src/engine/index.ts";
import { netMulligan } from "../src/ai/netpuct.ts"; import { loadNet } from "../src/ai/net.ts"; import { META_DECKS, POISON_DECK } from "../src/verify/teams.ts";
const b = readFileSync(process.argv[2]), net = loadNet(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))), N = Number(process.argv[3] ?? 80);
const D = [...Object.entries(META_DECKS), ["毒デッキ", POISON_DECK]] as any[], W: Record<string, string[]> = { ヘロリッツ: ["汚泥の中の童話", "信仰の力", "記憶螺旋", "幸運の時", "ウインクル/4"], 薔薇ヘロ: ["薔薇の名において", "記憶螺旋", "信仰の力", "幸運の時", "ウインクル/4"], 詩の結びダフォ: ["詩の結び", "昔日の花と詩", "ダフォダイル/2"], ダフォ環ラモ: ["真理の門", "旅の荷物", "ダフォダイル/2"], 毒デッキ: ["腐朽の贈り物", "ニムフィーア/4", "環行・ラモンナ/3"] };
for (const st of [2, 3]) { const M = new Map<string, number[]>(), at = [0, 0]; const t0 = performance.now(); let n = 0;
  for (const [k, t] of D) if (W[k]) for (let i = 0; i < N; i++) { const g0 = newGame([t, D[(i * 7) % D.length][1]], 4242 + i * 13, (i & 1) as Side), g = cloneGame(g0); g.active = 0; if (g.firstSide === 1) g.active = 0; const m = aIndex(netMulligan(g, net, { starts: st })); n++;
    g.players[0].hand.slice(0, 5).forEach((c, j) => { const d = CARDS[c.defId], x = (m >> j) & 1; if (d.kind === "attack") { at[0]++; at[1] += x; } if (W[k].includes(d.key)) { const q = `${k} ${d.name}`, v = M.get(q) ?? [0, 0]; v[0]++; v[1] += x; M.set(q, v); } }); }
  console.log(`== ${st}ターン目の始めで評価 ${((performance.now() - t0) / n).toFixed(0)}ms/回 攻撃を戻す ${(100 * at[1] / at[0]).toFixed(0)}%`); console.log([...M].sort().map(([k, v]) => `${k} ${(100 * v[1] / v[0]).toFixed(0)}%(${v[0]})`).join(" / ")); }
