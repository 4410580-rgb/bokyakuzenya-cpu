// 動きの記録(再生)のページ:dist/replay.html。node scripts/build-replay.mjs data/timeline-3.json data/timeline-4.json ...
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const games = process.argv.slice(2).map((f) => { const j = JSON.parse(readFileSync(f, "utf8")); return { meta: j.meta }; });
const r = await build({ entryPoints: ["src/web/play.ts"], bundle: true, format: "iife", minify: true, write: false, target: "es2020" });
const js = r.outputFiles[0].text.replace(/<\/script/g, "<\\/script");
const data = JSON.stringify(games).replace(/</g, "\\u003c");
const html = readFileSync("src/web/index.html", "utf8")
  .replace("<title>忘却前夜 試作対戦</title>", "<title>忘却前夜 動きの記録</title>")
  .replace(/<meta name="claude:search" content="[^"]*">/, '<meta name="claude:search" content="カードバトル「忘却前夜」の CPU 同士の対戦を、実機と同じ配置の戦闘画面で1手ずつ再生する記録ページ。上の枠に、その手でダメージの計算・狂気・状態がどう動いたかを番号付きで出し、ボタンで1手・1ターンずつ進めたり戻したりする。仕様の違いを番号で指摘するためのリプレイビューア。">')
  .replace("<script>/*BUNDLE*/</script>", () => `<script>var REPLAY_GAMES=${data};</script><script>{${js}}</script>`);
mkdirSync("dist", { recursive: true });
writeFileSync("dist/replay.html", html);
console.log("dist/replay.html", html.length, "bytes");
