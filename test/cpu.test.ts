// 標準の CPU:最後まで合法な手だけで対局できる事・本当の盤面を書き換えない事
import { test } from "node:test";
import assert from "node:assert/strict";
import { newGame, step, legalActions } from "../src/engine/index.ts";
import { createCpu } from "../src/ai/cpu.ts";
import { META_DECKS, POISON_DECK } from "../src/verify/teams.ts";

for (const [a, b] of [["new", "prev"], ["prev", "new"]] as const) test(`標準の CPU:${a} 対 ${b} を最後まで`, () => {
  const g = newGame([POISON_DECK, META_DECKS["詩の結びダフォ"]], 11, 0);
  const bots = [createCpu({ version: a, maxIters: 30 }), createCpu({ version: b, maxIters: 30 })];
  for (let k = 0; g.winner === -1 && k < 3000; k++) {
    const before = JSON.stringify([g.seq, g.rng, Array.from(g.u), Array.from(g.st), g.players]);
    const act = bots[g.active](g);
    assert.equal(JSON.stringify([g.seq, g.rng, Array.from(g.u), Array.from(g.st), g.players]), before);
    assert.ok(legalActions(g).includes(act));
    step(g, act);
  }
  assert.notEqual(g.winner, -1);
});
test("相手が使わずに捨てた札の正体は、決定化で残らない", async () => {
  const { determinize } = await import("../src/ai/belief.ts"); const { CARDS } = await import("../src/engine/index.ts");
  const g = newGame([POISON_DECK, META_DECKS["ヘロリッツ"]], 3, 0), q = g.players[1], all = q.hand.concat(q.deck), c = all.find((x) => CARDS[x.defId].key === "信仰の力")!;
  q.hand = q.hand.filter((x) => x !== c); q.deck = q.deck.filter((x) => x !== c); q.returnPool.push(c);
  const seen = new Set<string>(); for (let s = 1; s <= 60; s++) for (const x of determinize(g, 0, s).players[1].returnPool) seen.add(CARDS[x.defId].key);
  assert.ok(seen.size > 10);
});
