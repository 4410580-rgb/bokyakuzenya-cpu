#!/usr/bin/env python3
"""Policy-Value Network の学習(JAX・CPU)。形は src/ai/net.ts と揃える。
python3 scripts/net-train.py <データセットのプレフィックス> -o <出力.bin> [--epochs 8] [--batch 1024] [--lr 2e-3] [--wd 1e-4] [--temp 1.25] [--init 重み.bin]
Policy = 訪問分布 π(count^(1/temp))との交差エントロピー、Value = 勝敗のロジスティック損失(tanh(x) = 2σ(2x)-1)。検証は試合単位で 5%
--qmix:ルートの価値がある局面は、教師を (1-qmix)×勝敗 + qmix×ルートの価値 にする/--vpg:Value の損失に使う局面は 1エポックあたり1試合 vpg 局面まで(同じ勝敗を何度も見せない)"""
import argparse, json, time
import numpy as np, jax, jax.numpy as jnp
ap = argparse.ArgumentParser(); ap.add_argument("data"); ap.add_argument("-o", "--out", required=True)
for k, d in (("epochs", 8), ("batch", 1024)): ap.add_argument("--" + k, type=int, default=d)
for k, d in (("lr", 2e-3), ("wd", 1e-4), ("temp", 1.25), ("vw", 1.0), ("qmix", 0.3), ("vpg", 14)): ap.add_argument("--" + k, type=float, default=d)
ap.add_argument("--init"); A = ap.parse_args()
M = json.load(open(A.data + ".json")); N, NU, NX = M["n"], M["NU"], M["NX"]; UF, HF, GF, MAXH, MAXD, MAXK, MAXA = (M[k] for k in ("UF", "HF", "GF", "MAXH", "MAXD", "MAXK", "MAXA"))
U16 = np.memmap(A.data + ".u16", np.uint16, "r").reshape(N, NU); I16 = np.memmap(A.data + ".i16", np.int16, "r").reshape(N, NX); Y = np.fromfile(A.data + ".y32", np.int32).reshape(N, M.get("YC", 4))
EMB, UH, T1, T2, NCHAR, NCARD = 16, 24, 96, 48, 64, 400
U_IN, H_IN, T_IN = 2 * EMB + UF, EMB + HF, 10 * UH + 5 * EMB + GF
SH = [("ce", (NCHAR, EMB)), ("ke", (NCARD, EMB)), ("uw", (UH, U_IN)), ("ub", (UH,)), ("hw", (UH, H_IN)), ("hb", (UH,)), ("t1w", (T1, T_IN)), ("t1b", (T1,)), ("t2w", (T2, T1)), ("t2b", (T2,)),
      ("vw", (T2,)), ("vb", (1,)), ("gc", (UH, T2)), ("gcb", (UH,)), ("cv", (UH,)), ("cm", (UH, UH)), ("cc", (4, UH)), ("gb", (UH, T2)), ("gbb", (UH,)), ("bv", (UH,)), ("bm", (UH, UH)), ("bc", (4, UH)),
      ("tz", (UH, T2)), ("ew", (T2,)), ("eb", (1,)), ("pw", (T2, EMB)), ("pb", (1,)), ("sk", (16,))]
SK = [0, 1, 2, 4, 5, 6, 8 + 11, 8 + 2, 8 + 16, 8 + 17, 8 + 7]  # net.ts の SK_COL(状態の番号は types.ts の S)
rng = np.random.default_rng(1)
def init():
    p = {}
    for k, s in SH:
        if k in ("ce", "ke"): v = rng.normal(0, 0.3, s)
        elif k in ("uw", "hw", "t1w", "t2w"): v = rng.normal(0, np.sqrt(2 / s[1]), s)
        elif k in ("cm", "bm", "tz", "pw", "gc", "gb"): v = rng.normal(0, 0.1 / np.sqrt(s[-1]), s)
        elif k in ("cv", "bv", "ew", "vw"): v = rng.normal(0, 0.02, s)
        else: v = np.zeros(s)
        p[k] = jnp.asarray(v, jnp.float32)
    return p
def load(f):
    w = np.fromfile(f, np.float32); w = np.concatenate([w, np.zeros(max(0, sum(int(np.prod(s)) for _, s in SH) - len(w)), np.float32)]); p, o = {}, 0
    for k, s in SH: n = int(np.prod(s)); p[k] = jnp.asarray(w[o:o + n].reshape(s)); o += n
    return p
def save(p, f): np.concatenate([np.asarray(p[k], np.float32).ravel() for k, _ in SH]).tofile(f)

def forward(p, u, x):
    u = u.astype(jnp.int32); x = x.astype(jnp.float32) / 1024
    uc, uf, hist = u[:, :8], u[:, 8:16], u[:, 16:19]; o = 19
    deck = u[:, o:o + MAXD]; o += MAXD; known = u[:, o:o + MAXK]; o += MAXK; hid = u[:, o:o + MAXH]; o += MAXH
    act = u[:, o:o + 3 * MAXA].reshape(-1, MAXA, 3); o += 3 * MAXA; nh, nd, nk, na = (u[:, o + i] for i in range(4))
    ux = x[:, :8 * UF].reshape(-1, 8, UF); hx = x[:, 8 * UF:8 * UF + MAXH * HF].reshape(-1, MAXH, HF); gx = x[:, -GF:]
    ke = p["ke"]; em = lambda i: ke[i] * (i > 0)[..., None]
    un = jax.nn.relu(jnp.concatenate([p["ce"][uc], em(uf), ux], -1) @ p["uw"].T + p["ub"])
    hm = (jnp.arange(MAXH) < nh[:, None])[..., None]
    h = jax.nn.relu(jnp.concatenate([ke[hid], hx], -1) @ p["hw"].T + p["hb"]) * hm
    mean = lambda ids, n, m: (ke[ids] * (jnp.arange(m) < n[:, None])[..., None]).sum(1) / jnp.maximum(1, n)[:, None]
    t = jnp.concatenate([un.reshape(-1, 8 * UH), h.sum(1) / jnp.maximum(1, nh)[:, None], h.max(1), mean(deck, nd, MAXD), mean(known, nk, MAXK), em(hist).reshape(-1, 3 * EMB), gx], -1)
    z = jax.nn.relu(jax.nn.relu(t @ p["t1w"].T + p["t1b"]) @ p["t2w"].T + p["t2b"])
    al = ux[..., 0] > 0; sg = jnp.where(jnp.arange(8) < 4, 1.0, -1.0) * al
    sk = jnp.concatenate([(ux[..., jnp.array(SK)] * sg[..., None]).sum(1), (sg * (uf > 0)).sum(1)[:, None], (gx[:, 4] - gx[:, 5])[:, None], (gx[:, 6] - gx[:, 7])[:, None], (gx[:, 1] - gx[:, 2])[:, None], gx[:, :1]], 1)
    v = z @ p["vw"] + p["vb"][0] + sk @ p["sk"]
    a0 = act[..., 0]; kind, idx, tg, ch = a0 & 3, (a0 >> 2) & 63, (a0 >> 8) & 15, (a0 >> 12) & 3
    unp = jnp.concatenate([un, jnp.zeros_like(un[:, :1])], 1)
    ut = jnp.take_along_axis(unp, jnp.minimum(tg, 8)[..., None], 1)
    tz = (ut * (z @ p["tz"].T)[:, None]).sum(-1)
    def head(k, v_, m, c): return (k * (p[v_] + p[c][ch])).sum(-1) + ((k @ p[m]) * ut).sum(-1) + tz
    kc = jnp.take_along_axis(h, jnp.minimum(idx, MAXH - 1)[..., None], 1) * (1 + z @ p["gc"].T + p["gcb"])[:, None]
    kb = jnp.take_along_axis(un, (idx & 3)[..., None], 1) * (1 + z @ p["gb"].T + p["gbb"])[:, None]
    end = z @ p["ew"] + p["eb"][0]; pend = ((z @ p["pw"])[:, None] * ke[act[..., 1]]).sum(-1) + p["pb"][0]
    lg = jnp.where(kind == 0, head(kc, "cv", "cm", "cc"), jnp.where(kind == 1, head(kb, "bv", "bm", "bc"), jnp.where(kind == 2, end[:, None], pend)))
    mask = jnp.arange(MAXA) < na[:, None]
    return v, jnp.where(mask, lg, -1e9), act[..., 2], mask
def losses(p, u, x, y):
    """y の列:勝敗±1, Value の教師(-1〜1), Policy の重み, Value の重み"""
    v, lg, cnt, mask = forward(p, u, x)
    pi = jnp.where(cnt > 0, jnp.power(jnp.maximum(cnt, 1).astype(jnp.float32), 1 / A.temp), 0.0); tot = pi.sum(-1); pi = pi / jnp.maximum(tot, 1e-9)[:, None]
    lp = jax.nn.log_softmax(lg, -1); ce = -(pi * jnp.where(mask, lp, 0)).sum(-1); ent = -(pi * jnp.log(jnp.maximum(pi, 1e-9))).sum(-1)
    q = (1 + y[:, 1]) / 2; vl = q * jax.nn.softplus(-2 * v) + (1 - q) * jax.nn.softplus(2 * v)
    return ce, ent, vl, (v > 0) == (y[:, 0] > 0), lg.argmax(-1) == cnt.argmax(-1), jax.nn.softplus(-2 * v * y[:, 0])
def loss(p, u, x, y):
    ce, _, vl, _, _, _ = losses(p, u, x, y); return (ce * y[:, 2]).sum() / jnp.maximum(1, y[:, 2].sum()) + A.vw * (vl * y[:, 3]).sum() / jnp.maximum(1, y[:, 3].sum())
@jax.jit
def upd(p, m, v, t, lr, u, x, y):
    l, g = jax.value_and_grad(loss)(p, u, x, y)
    gn = jnp.sqrt(sum((q ** 2).sum() for q in g.values())); g = {k: q * jnp.minimum(1, 5 / (gn + 1e-9)) for k, q in g.items()}
    m = {k: .9 * m[k] + .1 * g[k] for k in p}; v = {k: .999 * v[k] + .001 * g[k] ** 2 for k in p}
    p = {k: p[k] - lr * (m[k] / (1 - .9 ** t) / (jnp.sqrt(v[k] / (1 - .999 ** t)) + 1e-8) + A.wd * p[k]) for k in p}
    return p, m, v, l
ev = jax.jit(losses)
def is_val(gid): return (gid.astype(np.uint64) * np.uint64(2654435761) % np.uint64(4294967296) >> np.uint64(7)) % np.uint64(20) == 0
if __name__ == "__main__":
    # 試合番号の余りで分けると、編成の種類(id % 10 で決まる)が偏る(2026-12-15 18:1x に見つけた)ので、ハッシュで分ける
    hv = is_val(Y[:, 1]); val = np.flatnonzero(hv); tr = np.flatnonzero(~hv); B = A.batch
    z = Y[:, 0].astype(np.float32); q = Y[:, 4] if Y.shape[1] > 4 else np.full(N, 99999); hp = Y[:, 5].astype(np.float32) if Y.shape[1] > 5 else np.ones(N, np.float32)
    W = np.stack([z, np.where(q < 9999, (1 - A.qmix) * z + A.qmix * q / 1000, z), hp, np.ones(N, np.float32)], 1).astype(np.float32)
    per = np.bincount(Y[:, 1])[Y[:, 1]]; keep = np.minimum(1, A.vpg / per) if A.vpg > 0 else np.ones(N)
    p = load(A.init) if A.init else init(); m = {k: jnp.zeros_like(q) for k, q in p.items()}; v = dict(m); t = 0; steps = A.epochs * (len(tr) // B); t0 = time.time()
    print(f"局面 {N}(学習 {len(tr)}・検証 {len(val)}・Policy の教師あり {int(hp.sum())})試合 {len(np.unique(Y[:, 1]))} パラメータ {sum(int(np.prod(s)) for _, s in SH)} ステップ {steps}", flush=True)
    def evaluate():
        R = [np.concatenate(c) for c in zip(*[[np.asarray(q) for q in ev(p, U16[val[i:i + 4096]], I16[val[i:i + 4096]], W[val[i:i + 4096]])] for i in range(0, len(val), 4096)])]
        h = hp[val] > 0
        return R, f"検証 policy CE {R[0][h].mean():.4f}(下限 {R[1][h].mean():.4f})・最多訪問の手と一致 {R[4][h].mean():.3f}・value logloss {R[5].mean():.4f}・正解率 {R[3].mean():.3f}"
    print("学習の前:" + evaluate()[1], flush=True)
    for ep in range(A.epochs):
        # ランダムなチャンク(64局面ずつ)をシャッフルして読む:memmap の読み出しを速くする
        ch = rng.permutation(len(tr) // 64) * 64; acc = 0.0; nb = 0; W[:, 3] = rng.random(N) < keep
        for i in range(0, len(ch) - B // 64 + 1, B // 64):
            ix = tr[np.sort((ch[i:i + B // 64, None] + np.arange(64)).ravel())]; t += 1
            lr = A.lr * min(1, t / 500) * (0.5 * (1 + np.cos(np.pi * min(1, t / steps))) * 0.95 + 0.05)
            p, m, v, l = upd(p, m, v, t, lr, U16[ix], I16[ix], W[ix])
            if nb % 100 == 0: acc += float(l)
            nb += 1
        R, s = evaluate()
        print(f"epoch {ep + 1}: 学習 {acc / max(1, (nb + 99) // 100):.4f} / {s} / {time.time() - t0:.0f}秒", flush=True)
        save(p, A.out)
    T = Y[val, 2]
    for a in range(2, 18, 2): s = (T >= a) & (T < a + 2); print(f"ターン {a}-{a + 1}: n {s.sum()} value 正解率 {R[3][s].mean():.3f} logloss {R[5][s].mean():.3f}")
