import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const r = await build({ entryPoints: ["src/web/play.ts"], bundle: true, format: "iife", minify: true, write: false, target: "es2020" });
const js = r.outputFiles[0].text.replace(/<\/script/g, "<\\/script");
const html = readFileSync("src/web/index.html", "utf8").replace("<script>/*BUNDLE*/</script>", () => `<script>{${js}}</script>`);
mkdirSync("dist", { recursive: true });
writeFileSync("dist/index.html", html);
console.log("dist/index.html", html.length, "bytes");
