// 標準の CPU の入口。対戦ページ・計測・if の探索は、ここから呼ぶ(中身を替えても呼ぶ側は変えない)
// ・new(既定。開発者 2026-12-15 20:47 の了承):ネットワークの Policy+ロールアウト+ネットワークの Value(netpuct.ts の roll=net)
//   ベースライン CPUに対し、環境デッキのバリアントで 59.3% ±3.8・ランダム編成で 52.5% ±3.9(200ms・各300ペア)
// ・prev:ベースライン CPU(puct.ts。線形の Value+手書きの Prior)。戻す時は DEFAULT_CPU を "prev" にする
import type { GameState, Action } from "../engine/index.ts";
import { createPuctBot } from "./puct.ts";
import { createNetBot } from "./netpuct.ts";
import { loadNet, type Net } from "./net.ts";
import { NET_B64 } from "./net_weights.ts";
import type { DeterminizeOpts } from "./belief.ts";

export type CpuVersion = "new" | "prev";
export const DEFAULT_CPU: CpuVersion = "new";
export interface CpuOpts {
  version?: CpuVersion;
  /** 1手の思考時間(ms)。既定 200。長いほど強い(800ms は 200ms に約56%) */
  timeMs?: number;
  /** 時間の代わりに反復数で決める(再現が要る時) */
  maxIters?: number;
  seed?: number;
  /** 相手の札の推定(openDeck: true で、相手の登録札6枚を知っている前提。今の手札と順番は見えない) */
  determinize?: DeterminizeOpts;
}

let net: Net | null = null;
export function defaultNet(): Net {
  if (!net) {
    const s = atob(NET_B64), b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    net = loadNet(new Float32Array(b.buffer));
  }
  return net;
}

/** 対局ごとに1つ作り、自分の番(マリガンを含む)に盤面を渡すと、打つ手を返す */
export function createCpu(o: CpuOpts = {}): (g: GameState) => Action {
  const c = { timeMs: o.timeMs, maxIters: o.maxIters, seed: o.seed, determinize: o.determinize };
  return (o.version ?? DEFAULT_CPU) === "prev" ? createPuctBot(c) : createNetBot({ ...c, net: defaultNet(), skipForced: true, roll: "net" });
}
