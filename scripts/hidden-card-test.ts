// A さんの4ターン目(通算8)で、相手(開発者)の見えていない人の札を「推測」と「本物(回帰の扉を越え)」にした時の差を見る(2026-12-17 08:2x)
// 出力は /tmp/dbg/o3.jsonl。INFO=1 で、ターンごとに見えていない札の一覧だけ出す:INFO=1 npx tsx scripts/hidden-card-test.ts --set A / 計測:mkdir -p /tmp/dbg; ST=0 LIM=500 npx tsx scripts/hidden-card-test.ts --set A
import { appendFileSync, readFileSync } from "node:fs";
import { cloneGame, step, makeCard, cardId, CARDS } from "../src/engine/index.ts";
import { determinize } from "../src/ai/belief.ts";
import { scene, runLine, SPECS_A } from "./human-opt.ts";
import { createCpu } from "../src/ai/cpu.ts";
const C=JSON.parse(readFileSync("data/opt/ranked2A-s3.json","utf8"));
if(process.env.INFO){ for(let i=0;i<6;i++){ const b=scene(i), rv=[...new Set(b.players[0].revealed)].map((x)=>CARDS[x].name); const un=b.players[0].hand.concat(b.players[0].deck).filter((c)=>c.owner<0&&!CARDS[c.defId].derived).map((c)=>CARDS[c.defId].name); const w=determinize(b,1,77); const g=w.players[0].hand.concat(w.players[0].deck).filter((c)=>c.owner<0&&!CARDS[c.defId].derived).map((c)=>CARDS[c.defId].name); console.log(SPECS_A[i].name,"公開済み",rv.join("・"),"| 本物で残り",un.join("・"),"| 仮の世界",g.join("・")); } process.exit(0); }
const st=Number(process.env.ST), t0=Date.now(), base=scene(3), L=[C[3][0].line,C[3][1].line];
for(let p=st; Date.now()-t0<Number(process.env.LIM)*1000; p+=2){ const w=determinize(base,1,700001*(p+1)+9), tr=cloneGame(w), P=tr.players[0];
  for(const z of [P.hand,P.deck]) for(let i=0;i<z.length;i++) if(z[i].owner<0&&!CARDS[z[i].defId].derived){ const f=z[i].flags; z[i]=makeCard(tr,cardId("回帰の扉を越え"),-1); z[i].flags=f; }
  const r:number[]=[]; for(const g0 of [w,tr]) for(const line of L){ const g=cloneGame(g0), bots=[0,1].map((x)=>createCpu({timeMs:50,seed:p*7+x+1})); runLine(g,line,bots[1]); for(let k=0;g.winner===-1&&k<3000;k++) step(g,bots[g.active](g)); r.push(g.winner===1?1:g.winner===0?0:0.5); }
  appendFileSync("/tmp/dbg/o3.jsonl",JSON.stringify({p,r})+"\n"); }
