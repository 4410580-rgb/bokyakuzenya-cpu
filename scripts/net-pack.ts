// 重み(.bin)を、ブラウザでも読める TypeScript(base64)にする。標準の CPU の重みを替える時に使う
// npx tsx scripts/net-pack.ts data/net/iter1.bin
import { readFileSync, writeFileSync } from "node:fs";
import { loadNet } from "../src/ai/net.ts";
const f = process.argv[2], b = readFileSync(f);
loadNet(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))); // 形が合うかを確かめる
writeFileSync("src/ai/net_weights.ts", `// 標準の CPU(cpu.ts)の重み。scripts/net-pack.ts が書く。手で直さない\nexport const NET_NAME = ${JSON.stringify(f)};\nexport const NET_B64 =\n  ${JSON.stringify(b.toString("base64"))};\n`);
console.log(f, b.length, "バイト");
