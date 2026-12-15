// ランク戦の記録2(2026-12-15 毒デッキ 対 A さん)と engine の突き合わせと、開発者の答え(2026-12-16 00:02)
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { newGame, applyStatus, cardId, effCost, makeCard, gs, ss, S } from "../src/engine/index.ts";
import { POISON_DECK } from "../src/verify/teams.ts";

test("ランク戦の記録 20261215-ranked2:95手が全部 engine と合う", () => {
  const out = execFileSync("npx", ["tsx", "scripts/replay-check-ranked2.ts"], { encoding: "utf8" });
  assert.match(out, /95 手のうち、合わない手 0/);
  assert.match(out, /0093→0095[^○✗]*自の手札:幻視\n/); // クレメンタインの狂気解放で幻視は残る
});

test("カード阻害は付ける時に弱点で1.5倍になり、弱点は消えない", () => {
  const g = newGame([POISON_DECK, POISON_DECK], 1, 0);
  ss(g, 4, S.WeakPoint, 1);
  applyStatus(g, 4, S.CardInhibit, 10);
  assert.equal(gs(g, 4, S.CardInhibit), 15);
  assert.equal(gs(g, 4, S.WeakPoint), 1);
});

test("Xコストで消費する行動力は5まで", () => {
  const g = newGame([POISON_DECK, POISON_DECK], 1, 0), c = makeCard(g, cardId("キャティグラ/X"), 3);
  for (const [ap, x] of [[0, 0], [3, 3], [5, 5], [6, 5], [10, 5]]) { g.players[0].ap = ap; assert.equal(effCost(g, 0, c), x); }
});
