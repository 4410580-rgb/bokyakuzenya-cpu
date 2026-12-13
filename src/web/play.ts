// 確認用の対戦ページ:敵も味方も自分で操作する(hot seat)。engine をそのまま使う
import {
  newGame, legalActions, step, cloneGame, gu, gs, alive, effCost, handLimit, U, S, CARDS, CHAR_LIST, CHARS,
  aKind, aIndex, aTarget, aChoice, AK, type GameState, type Action, type Team, type Side,
} from "../engine/index.ts";
import { PROTO_TEAMS } from "../verify/teams.ts";
import { CARD_TEXT, BURST_TEXT, STATUS_LABEL } from "./texts.ts";

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

let g: GameState;
let history: GameState[] = [];
let log: string[] = [];
let sel: number | null = null; // 選んでいる手札の index(-1-u = 狂気解放の覚醒体 u)
let showSide: Side = 0; // 手札を見ている側

const SIDE_NAME = ["A", "B"];
const unitName = (u: number) => (u < 0 ? "" : `${SIDE_NAME[u >> 2]}・${CHAR_LIST[g.charIds[u]].name}`);
const cardLabel = (defId: number) => CARDS[defId].name;
const textOf = (defId: number) => CARD_TEXT[CARDS[defId].key] ?? "";

function teamLabel(t: Team) {
  return t.chars.join("・");
}

function start() {
  const a = Number(($("teamA") as HTMLSelectElement).value);
  const b = Number(($("teamB") as HTMLSelectElement).value);
  const first = ($("first") as HTMLSelectElement).value;
  const seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0;
  g = newGame([PROTO_TEAMS[a], PROTO_TEAMS[b]], seed, first === "r" ? undefined : (Number(first) as Side));
  history = [];
  log = [`対戦開始。先攻は ${SIDE_NAME[g.firstSide]}(後攻に「後の先」)`];
  sel = null;
  showSide = g.active;
  render();
}

function snapshot() {
  const s: number[] = [];
  for (let u = 0; u < 8; u++) s.push(gu(g, u, U.Hp), gu(g, u, U.Shield), gu(g, u, U.Alive));
  return s;
}

function describe(a: Action): string {
  const k = aKind(a);
  if (k === AK.EndTurn) return `${SIDE_NAME[g.active]} がターン終了`;
  if (k === AK.Pending) return `選択:${cardLabel(g.pending!.options[aIndex(a)])}`;
  const t = aTarget(a);
  if (k === AK.Burst) {
    const u = aIndex(a);
    return `${unitName(u)} の狂気解放${t >= 0 ? " → " + unitName(t) : ""}`;
  }
  const c = g.players[g.active].hand[aIndex(a)];
  const d = CARDS[c.defId];
  const ch = d.choiceLabels ? `(${d.choiceLabels[aChoice(a)]})` : "";
  const who = c.owner >= 0 ? unitName(c.owner) + " の " : `${SIDE_NAME[g.active]} が `;
  return `${who}「${d.name}」${ch}${t >= 0 ? " → " + unitName(t) : ""}`;
}

function act(a: Action) {
  const line = describe(a);
  const before = snapshot();
  history.push(cloneGame(g));
  if (history.length > 200) history.shift();
  const turnBefore = g.turn;
  step(g, a);
  const after = snapshot();
  const ch: string[] = [];
  for (let u = 0; u < 8; u++) {
    const dh = after[u * 3] - before[u * 3], ds = after[u * 3 + 1] - before[u * 3 + 1];
    const died = before[u * 3 + 2] === 1 && after[u * 3 + 2] === 0;
    const rev = before[u * 3 + 2] === 0 && after[u * 3 + 2] === 1;
    const parts: string[] = [];
    if (dh) parts.push(`ライフ${dh > 0 ? "+" : ""}${dh}`);
    if (ds) parts.push(`シールド${ds > 0 ? "+" : ""}${ds}`);
    if (died) parts.push("撃破");
    if (rev) parts.push("復活");
    if (parts.length) ch.push(`${unitName(u)} ${parts.join(" ")}`);
  }
  log.unshift(line + (ch.length ? `:${ch.join("、")}` : ""));
  if (g.turn !== turnBefore) {
    log.unshift(`── ターン${g.turn}(${SIDE_NAME[g.active]} の番・行動力 ${g.players[g.active].ap})`);
    showSide = g.active;
  }
  if (g.winner !== -1) log.unshift(g.winner === 2 ? "引き分け" : `${SIDE_NAME[g.winner]} の勝ち`);
  sel = null;
  render();
}

function undo() {
  const prev = history.pop();
  if (!prev) return;
  g = prev;
  log.unshift("(1手戻した)");
  sel = null;
  showSide = g.active;
  render();
}

// ---------- 描画 ----------
function statusChips(u: number) {
  const r: string[] = [];
  for (let s = 0; s < S.NUM; s++) {
    const v = gs(g, u, s);
    const name = STATUS_LABEL[s];
    if (!v || !name) continue;
    if (s === S.RotanBuff || s === S.LilyPainMadness || s === S.FaintGravity || s === S.TaisBloodGuide) { r.push(`<i>${name}</i>`); continue; }
    r.push(`<i>${name}${v > 1 || s === S.Poison || s === S.Bleed || s === S.Counter || s === S.Growth ? " " + v + (s === S.Growth ? "%" : "") : ""}</i>`);
  }
  return r.join("");
}

function unitHtml(u: number, targets: Map<number, Action[]>) {
  const ch = CHAR_LIST[g.charIds[u]];
  const hp = gu(g, u, U.Hp), mx = gu(g, u, U.MaxHp), sh = gu(g, u, U.Shield), md = gu(g, u, U.Madness);
  const f = gu(g, u, U.FateDefId);
  const isT = targets.has(u);
  const dead = !alive(g, u);
  return `<button class="unit${dead ? " dead" : ""}${isT ? " tgt" : ""}" data-u="${u}" ${isT ? "" : "disabled"}>
    <b>${esc(ch.name)}</b><small>${ch.attr}</small>
    <div class="bar hp"><span style="width:${(100 * hp) / mx}%"></span><em>${dead ? "死亡" : `${hp}/${mx}`}${sh ? ` +${sh}` : ""}</em></div>
    <div class="bar md"><span style="width:${md}%"></span><em>狂気 ${md}</em></div>
    ${f ? `<div class="fate">札:${esc(CARDS[f].name)}</div>` : ""}
    <div class="chips">${statusChips(u)}</div>
  </button>`;
}

function render() {
  const acts = legalActions(g);
  // 選んでいる手札・狂気解放の対象
  const targets = new Map<number, Action[]>();
  const choicesNoTarget: Action[] = [];
  if (sel !== null) {
    for (const a of acts) {
      const k = aKind(a);
      const match = sel >= 0 ? k === AK.PlayCard && aIndex(a) === sel : k === AK.Burst && aIndex(a) === -1 - sel;
      if (!match) continue;
      const t = aTarget(a);
      if (t >= 0) { if (!targets.has(t)) targets.set(t, []); targets.get(t)!.push(a); }
      else choicesNoTarget.push(a);
    }
  }
  const p = g.players[g.active];
  $("status").innerHTML = g.winner !== -1
    ? `<strong>${g.winner === 2 ? "引き分け" : SIDE_NAME[g.winner] + " の勝ち"}</strong>`
    : `ターン${g.turn}・ラウンド${g.round}<strong>${SIDE_NAME[g.active]} の番</strong>行動力 <b class="ap">${p.ap}</b>/${p.apMax}`;
  for (const side of [1, 0] as Side[]) {
    const el = $(`side${side}`);
    const pl = g.players[side];
    el.className = "side" + (g.active === side ? " active" : "");
    el.innerHTML = `<h2>${SIDE_NAME[side]}<span>手札 ${pl.hand.length}/${handLimit(g, side)}・山札 ${pl.deck.length}</span></h2>
      <div class="units">${[0, 1, 2, 3].map((s) => unitHtml(side * 4 + s, targets)).join("")}</div>`;
  }
  // 手札
  const hp = g.players[showSide];
  const playable = new Set<number>();
  if (showSide === g.active && !g.pending) for (const a of acts) if (aKind(a) === AK.PlayCard) playable.add(aIndex(a));
  $("handTitle").innerHTML = `${SIDE_NAME[showSide]} の手札${showSide !== g.active ? "(相手の番なので見るだけ)" : ""}
    <button id="flip" class="ghost">${SIDE_NAME[showSide ^ 1]} の手札を見る</button>`;
  $("hand").innerHTML = hp.hand.map((c, i) => {
    const d = CARDS[c.defId];
    const cost = d.cost === "null" ? "–" : d.cost === "x" ? "X" : String(effCost(g, showSide, c));
    const ok = playable.has(i);
    const owner = c.owner >= 0 ? CHAR_LIST[g.charIds[c.owner]].name : d.kind === "fate" ? "運命の札" : "キーオーダー";
    const extra = [d.uses ? `残り${c.usesLeft}回` : "", d.prepare ? `準備${d.prepare}` : "", d.phantom ? "幻影" : "", c.bonusDmg ? `+${c.bonusDmg}` : "", c.powerPctMod ? `+${c.powerPctMod}%` : "", c.buriedPain ? `痛み${c.buriedPain}` : ""].filter(Boolean).join(" ");
    return `<button class="card k-${d.kind}${sel === i ? " sel" : ""}" data-i="${i}" ${ok ? "" : "disabled"}>
      <span class="cost">${cost}</span><b>${esc(d.name)}</b><small>${esc(owner)}${extra ? "・" + extra : ""}</small>
      <p>${esc(textOf(c.defId))}</p></button>`;
  }).join("") || `<p class="empty">手札なし</p>`;
  // 狂気解放
  const bursts = acts.filter((a) => aKind(a) === AK.Burst);
  const bu = [...new Set(bursts.map(aIndex))];
  $("bursts").innerHTML = bu.map((u) => {
    const key = CHAR_LIST[g.charIds[u]].key;
    return `<button class="burst${sel === -1 - u ? " sel" : ""}" data-b="${u}"><b>狂気解放:${esc(CHAR_LIST[g.charIds[u]].name)}</b><p>${esc(BURST_TEXT[key] ?? "")}</p></button>`;
  }).join("");
  // 選択パネル
  let panel = "";
  if (g.pending) {
    panel = `<h3>1枚選ぶ</h3>` + acts.map((a) => `<button class="opt" data-a="${a}"><b>${esc(cardLabel(g.pending!.options[aIndex(a)]))}</b><p>${esc(textOf(g.pending!.options[aIndex(a)]))}</p></button>`).join("");
  } else if (sel !== null) {
    const opts: string[] = [];
    for (const a of choicesNoTarget) {
      const d = sel >= 0 ? CARDS[p.hand[sel].defId] : null;
      const lab = d?.choiceLabels ? d.choiceLabels[aChoice(a)] : "使う";
      opts.push(`<button class="opt go" data-a="${a}">${esc(lab)}</button>`);
    }
    for (const [t, as] of targets) for (const a of as) {
      const d = sel >= 0 ? CARDS[p.hand[sel].defId] : null;
      const lab = d?.choiceLabels ? `${d.choiceLabels[aChoice(a)]} → ` : "→ ";
      opts.push(`<button class="opt go" data-a="${a}">${esc(lab + unitName(t))}</button>`);
    }
    panel = `<h3>${targets.size ? "対象を選ぶ(上の覚醒体を押してもよい)" : "使う"}</h3>${opts.join("")}<button class="opt ghost" id="cancel">やめる</button>`;
  }
  $("panel").innerHTML = panel;
  $("panel").hidden = !panel;
  ($("end") as HTMLButtonElement).disabled = g.winner !== -1 || !!g.pending;
  ($("undo") as HTMLButtonElement).disabled = history.length === 0;
  $("log").innerHTML = log.slice(0, 120).map((l) => `<li>${esc(l)}</li>`).join("");
  (window as unknown as { __targets: Map<number, Action[]> }).__targets = targets;
}

document.addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest("button");
  if (!el || el.disabled) return;
  if (el.id === "new") return start();
  if (el.id === "undo") return undo();
  if (el.id === "end") return act(legalActions(g).find((a) => aKind(a) === AK.EndTurn)!);
  if (el.id === "flip") { showSide = (showSide ^ 1) as Side; return render(); }
  if (el.id === "cancel") { sel = null; return render(); }
  if (el.dataset.a) return act(Number(el.dataset.a));
  if (el.dataset.i) { const i = Number(el.dataset.i); sel = sel === i ? null : i; return autoOrRender(); }
  if (el.dataset.b) { const u = Number(el.dataset.b); sel = sel === -1 - u ? null : -1 - u; return autoOrRender(); }
  if (el.dataset.u) {
    const as = (window as unknown as { __targets: Map<number, Action[]> }).__targets.get(Number(el.dataset.u));
    if (as && as.length === 1) return act(as[0]);
    return render();
  }
});

/** 対象も選択肢もないカードはそのまま使う */
function autoOrRender() {
  if (sel === null) return render();
  const acts = legalActions(g).filter((a) => (sel! >= 0 ? aKind(a) === AK.PlayCard && aIndex(a) === sel : aKind(a) === AK.Burst && aIndex(a) === -1 - sel!));
  if (acts.length === 1 && aTarget(acts[0]) < 0) return act(acts[0]);
  render();
}

function setup() {
  const opts = PROTO_TEAMS.map((t, i) => `<option value="${i}">編成${i + 1}:${esc(teamLabel(t))}</option>`).join("");
  $("teamA").innerHTML = opts;
  $("teamB").innerHTML = opts;
  ($("teamB") as HTMLSelectElement).value = "1";
  void CHARS;
  start();
}
setup();
