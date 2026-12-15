// マリガンの傾向(どの札を戻すか)を環境デッキで数える。npx tsx scripts/mulligan-stats.ts(turns=1 と 2 を続けて出す。約12分)
import { newGame, aIndex, CARDS, type Side } from "../src/engine/index.ts";
import { chooseMulligan } from "../src/ai/mulligan.ts";
import { META_DECKS, POISON_DECK } from "../src/verify/teams.ts";
const D = [...Object.entries(META_DECKS), ["毒", POISON_DECK]] as any[];
const want: Record<string, string[]> = { ヘロリッツ: ["汚泥の中の童話", "信仰の力", "記憶螺旋", "幸運の時", "ウインクル/4"], 薔薇ヘロ: ["薔薇の名において", "記憶螺旋", "信仰の力", "幸運の時", "ウインクル/4"], 詩の結びダフォ: ["詩の結び", "昔日の花と詩", "ダフォダイル/2"], ダフォ環ラモ: ["真理の門", "旅の荷物", "ダフォダイル/2"], 毒: ["腐朽の贈り物", "ニムフィーア/4"] };
for (const turns of [1, 2] as (1 | 2)[]) {
  const t0 = performance.now(); const m = new Map<string, number[]>(); const atk = [0, 0]; let n = 0;
  for (const [name, t] of D) { if (!want[name]) continue; for (let i = 0; i < 160; i++) {
    const g = newGame([t, D[(i * 7) % D.length][1]], 4242 + i * 13, (i & 1) as Side);
    if (g.active !== 0) { g.active = 0 as Side; if (g.firstSide === 0) continue; }
    const mask = aIndex(chooseMulligan(g, { turns })); n++;
    g.players[0].hand.slice(0, 5).forEach((c, k) => { const d = CARDS[c.defId]; const b = mask >> k & 1; if (d.kind === "attack") { atk[0]++; atk[1] += b; } if (want[name].includes(d.key)) { const q = name + " " + d.key + " " + (g.firstSide === 0 ? "先攻" : "後攻"); const v = m.get(q) ?? [0, 0]; v[0]++; v[1] += b; m.set(q, v); } });
  } }
  console.log(`== turns=${turns} ${((performance.now() - t0) / n).toFixed(0)}ms/回 攻撃を戻す ${(atk[1] / atk[0]).toFixed(2)}`);
  for (const [k, v] of [...m].sort()) console.log(k, (v[1] / v[0]).toFixed(2), v[0]);
}
