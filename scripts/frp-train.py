#!/usr/bin/env python3
"""Fast Rollout Policy の学習(JAX)。python3 scripts/frp-train.py <データセットのプレフィックス> -o frp.bin [--epochs 6] [--l2 2e-5]。形は src/ai/frp.ts と揃える"""
import argparse, time, numpy as np, jax, jax.numpy as jnp
ap = argparse.ArgumentParser(); ap.add_argument("data"); ap.add_argument("-o", required=True); ap.add_argument("--epochs", type=int, default=6); ap.add_argument("--l2", type=float, default=2e-5); ap.add_argument("--lr", type=float, default=1e-2); A = ap.parse_args()
FN, NC, NCH, MA = 20, 400, 64, 48
I = np.fromfile(A.data + ".id", np.uint16).reshape(-1, 6); X = np.fromfile(A.data + ".x", np.int16).reshape(-1, FN); off = np.fromfile(A.data + ".off", np.int32); G = np.fromfile(A.data + ".game", np.int32); N = len(G)
SH = [("b", (NC,)), ("r", (NC, 4)), ("e", (NC, NCH)), ("c", (NC, 4)), ("xb", (NCH,)), ("xr", (NCH, 4)), ("xc", (NCH, 4)), ("p", (NC,)), ("w", (7, FN))]
p = {k: jnp.zeros(s, jnp.float32) for k, s in SH}
def batch(ix):
    n = np.minimum(MA, off[ix + 1] - off[ix]); j = off[ix][:, None] + np.minimum(np.arange(MA), n[:, None] - 1); return I[j].astype(np.int32), X[j], np.arange(MA) < n[:, None]
def logits(p, i, x):
    k, c, t, h, u = (i[..., q] for q in range(5)); x = x.astype(jnp.float32) / 1024; s = (p["w"][k] * x).sum(-1)
    card = p["b"][c] + p["r"][c, t] + p["c"][c, h] + jnp.where(t > 0, p["e"][c, jnp.minimum(u, NCH - 1)], 0); cc = jnp.minimum(c, NCH - 1); bu = p["xb"][cc] + p["xr"][cc, t] + p["xc"][cc, h]
    return jnp.where(k < 4, s + card, jnp.where(k == 4, s + bu, jnp.where(k == 5, s, p["p"][c])))
def loss(p, i, x, m, full=False):
    l = jnp.where(m, logits(p, i, x), -1e9); lp = jax.nn.log_softmax(l, -1); q = i[..., 5] * m; q = q / jnp.maximum(1, q.sum(-1))[:, None]; ce = -(q * jnp.where(m, lp, 0)).sum(-1)
    if full: return ce, -(q * jnp.log(jnp.maximum(q, 1e-9))).sum(-1), jnp.take_along_axis(q, l.argmax(-1)[:, None], 1)[:, 0] >= q.max(-1) - 1e-6
    return ce.mean() + A.l2 * sum((v ** 2).sum() for v in p.values())
@jax.jit
def upd(p, m1, v1, t, lr, i, x, m):
    l, g = jax.value_and_grad(loss)(p, i, x, m); m1 = {k: .9 * m1[k] + .1 * g[k] for k in p}; v1 = {k: .999 * v1[k] + .001 * g[k] ** 2 for k in p}
    return {k: p[k] - lr * m1[k] / (1 - .9 ** t) / (jnp.sqrt(v1[k] / (1 - .999 ** t)) + 1e-8) for k in p}, m1, v1, l
ev = jax.jit(lambda p, i, x, m: loss(p, i, x, m, True)); rng = np.random.default_rng(0); hv = (G.astype(np.uint64) * np.uint64(2654435761) % np.uint64(2 ** 32) >> np.uint64(7)) % np.uint64(20) == 0; tr, va = np.flatnonzero(~hv), np.flatnonzero(hv)
m1 = {k: jnp.zeros_like(v) for k, v in p.items()}; v1 = dict(m1); t = 0; B = 1024; T = A.epochs * (len(tr) // B); t0 = time.time()
for e in range(A.epochs):
    o = rng.permutation(tr)
    for s in range(0, len(o) - B + 1, B): t += 1; p, m1, v1, l = upd(p, m1, v1, t, A.lr * (0.05 + 0.95 * 0.5 * (1 + np.cos(np.pi * t / T))), *batch(np.sort(o[s:s + B])))
    R = [np.concatenate(q) for q in zip(*[[np.asarray(w) for w in ev(p, *batch(va[s:s + 2048]))] for s in range(0, len(va), 2048)])]
    print(f"epoch {e + 1}: 検証 CE {R[0].mean():.4f}(下限 {R[1].mean():.4f})・最多訪問の手と一致 {R[2].mean():.3f} / {time.time() - t0:.0f}秒", flush=True)
np.concatenate([np.asarray(p[k], np.float32).ravel() for k, _ in SH]).tofile(A.o)
