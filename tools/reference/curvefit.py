"""Reference results for curve fitting, computed with SciPy.

Run from the repository root:  python3 tools/reference/curvefit.py
Writes packages/stats/test/curvefit-reference.json.

Each case is a noisy synthetic data set. SciPy's curve_fit gives the best-fit
values and standard errors; profile-likelihood limits come from re-fitting with
one parameter held fixed and solving for where the sum of squares crosses
SSmin * (1 + F(1, df) / df), with F(1, df) = t(df)^2.
"""

import json
import pathlib

import numpy as np
from scipy import optimize, stats

OUT = pathlib.Path(__file__).resolve().parents[2] / "packages" / "stats" / "test" / "curvefit-reference.json"
rng = np.random.default_rng(20261220)

MODELS = {
    "log_agonist_4pl": lambda x, b, t, l, h: b + (t - b) / (1 + 10 ** ((l - x) * h)),
    "log_inhibitor_4pl": lambda x, b, t, l, h: b + (t - b) / (1 + 10 ** ((x - l) * h)),
    "log_agonist_3pl": lambda x, b, t, l: b + (t - b) / (1 + 10 ** (l - x)),
    "log_inhibitor_normalized": lambda x, l, h: 100 / (1 + 10 ** ((x - l) * h)),
    "log_agonist_5pl": lambda x, b, t, l, h, s: b + (t - b) / (1 + 10 ** (((l + (1 / h) * np.log10(2 ** (1 / s) - 1)) - x) * h)) ** s,
    "michaelis_menten": lambda x, v, k: v * x / (k + x),
    "substrate_inhibition": lambda x, v, k, ki: v * x / (k + x * (1 + x / ki)),
    "one_site_total": lambda x, b, k, ns, bg: b * x / (k + x) + ns * x + bg,
    "one_phase_decay": lambda x, y0, pl, k: (y0 - pl) * np.exp(-k * x) + pl,
    "two_phase_decay": lambda x, pl, sf, kf, ss, ks: pl + sf * np.exp(-kf * x) + ss * np.exp(-ks * x),
    "one_phase_association": lambda x, y0, pl, k: y0 + (pl - y0) * (1 - np.exp(-k * x)),
    "exponential_growth": lambda x, y0, k: y0 * np.exp(k * x),
    "logistic_growth": lambda x, y0, ym, k: ym * y0 / ((ym - y0) * np.exp(-k * x) + y0),
    "gaussian": lambda x, a, m, sd: a * np.exp(-0.5 * ((x - m) / sd) ** 2),
    "agonist_4pl": lambda x, b, t, e, h: b + (t - b) * x ** h / (e ** h + x ** h),
}

logx = np.repeat(np.linspace(-9, -4, 11), 2)
logx_wide = np.repeat(np.linspace(-10, -3, 15), 3)
conc = np.repeat(np.array([0.5, 1, 2, 4, 8, 16, 32, 64]), 2)
time = np.repeat(np.linspace(0, 60, 13), 2)

CASES = [
    ("log_agonist_4pl", logx, [5, 95, -6.5, 1.2], 4, "none"),
    ("log_inhibitor_4pl", logx, [3, 102, -7.2, 0.9], 4, "none"),
    ("log_agonist_3pl", logx, [2, 98, -6.0], 5, "none"),
    ("log_inhibitor_normalized", logx, [-6.8, 1.1], 5, "none"),
    ("log_agonist_5pl", logx_wide, [5, 100, -6.5, 1.0, 2.5], 1.5, "none"),
    ("michaelis_menten", conc, [120, 6], 3, "none"),
    ("michaelis_menten", conc, [120, 6], 0.04, "1/Y2"),
    ("substrate_inhibition", conc, [150, 5, 40], 3, "none"),
    ("one_site_total", conc, [80, 5, 0.8, 4], 2, "none"),
    ("one_phase_decay", time, [100, 10, 0.08], 3, "none"),
    ("one_phase_decay", time, [100, 10, 0.08], 0.5, "1/Y"),
    ("two_phase_decay", time, [5, 60, 0.3, 40, 0.03], 1, "none"),
    ("one_phase_association", time, [2, 50, 0.1], 2, "none"),
    ("exponential_growth", np.repeat(np.linspace(0, 10, 11), 2), [5, 0.25], 1.5, "none"),
    ("logistic_growth", np.repeat(np.linspace(0, 24, 13), 2), [2, 100, 0.45], 3, "none"),
    ("gaussian", np.repeat(np.linspace(0, 20, 21), 1), [50, 9, 2.5], 2, "none"),
    ("agonist_4pl", conc, [3, 90, 7, 1.4], 3, "none"),
]


def sigma_for(y, weighting):
    if weighting == "1/Y2":
        return np.abs(y)
    if weighting == "1/Y":
        return np.sqrt(np.abs(y))
    return None


def wss(f, x, y, p, weighting):
    r = y - f(x, *p)
    s = sigma_for(y, weighting)
    return float(np.sum((r / s) ** 2) if s is not None else np.sum(r ** 2))


def profile(f, x, y, popt, se, j, weighting, threshold):
    k = len(popt)

    def ss_at(v):
        others = [i for i in range(k) if i != j]

        def g(xx, *q):
            p = list(popt)
            p[j] = v
            for m, i in enumerate(others):
                p[i] = q[m]
            return f(xx, *p)

        q0 = [popt[i] for i in others]
        q, _ = optimize.curve_fit(g, x, y, p0=q0, sigma=sigma_for(y, weighting), maxfev=20000, ftol=1e-15, xtol=1e-15, gtol=1e-15)
        p = list(popt)
        p[j] = v
        for m, i in enumerate(others):
            p[i] = q[m]
        return wss(f, x, y, p, weighting)

    out = []
    for d in (-1, 1):
        step = se[j]
        inside = popt[j]
        lim = None
        for _ in range(30):
            v = inside + d * step
            if ss_at(v) > threshold:
                lim = optimize.brentq(lambda t: ss_at(t) - threshold, inside, v, xtol=1e-12, rtol=1e-12) if d > 0 else optimize.brentq(lambda t: ss_at(t) - threshold, v, inside, xtol=1e-12, rtol=1e-12)
                break
            inside = v
            step *= 2
        out.append(lim)
    return out


ref = {"single": [], "global": []}
for model, x, truth, noise, weighting in CASES:
    f = MODELS[model]
    yt = f(x, *truth)
    y = yt + rng.normal(0, noise, len(x)) * (np.abs(yt) if weighting == "1/Y2" else np.sqrt(np.abs(yt)) if weighting == "1/Y" else 1)
    y = np.round(y, 4)
    popt, pcov = optimize.curve_fit(f, x, y, p0=truth, sigma=sigma_for(y, weighting), maxfev=50000, ftol=1e-15, xtol=1e-15, gtol=1e-15)
    se = np.sqrt(np.diag(pcov))
    n = len(x)
    df = n - len(popt)
    ss = wss(f, x, y, popt, weighting)
    t = stats.t.ppf(0.975, df)
    threshold = ss * (1 + t * t / df)
    prof = [profile(f, x, y, popt, se, j, weighting, threshold) for j in range(len(popt))]
    K = len(popt) + 1
    aicc = n * np.log(ss / n) + 2 * K + 2 * K * (K + 1) / (n - K - 1)
    ref["single"].append({
        "model": model, "weighting": weighting, "x": [float(v) for v in x], "y": [float(v) for v in y],
        "values": [float(v) for v in popt], "se": [float(v) for v in se], "ss": ss, "df": df, "aicc": float(aicc),
        "profile": [[None if v is None else float(v) for v in pr] for pr in prof],
    })

# Global fit: three 4PL curves sharing the Hill slope, then the F test of a shared LogEC50.
f = MODELS["log_agonist_4pl"]
sets = []
for l in (-7.0, -6.6, -6.1):
    y = np.round(f(logx, 4, 96, l, 1.1) + rng.normal(0, 4, len(logx)), 4)
    sets.append(y)


def global_fit(shared):
    names = ["Bottom", "Top", "LogEC50", "HillSlope"]
    s_idx = [i for i, nm in enumerate(names) if nm in shared]
    o_idx = [i for i, nm in enumerate(names) if nm not in shared]
    start = [[4, 96, -6.5, 1.1][i] for i in s_idx] + [[4, 96, -6.5, 1.1][i] for _ in sets for i in o_idx]

    def unpack(q, d):
        p = [0.0] * 4
        for j, i in enumerate(s_idx):
            p[i] = q[j]
        for j, i in enumerate(o_idx):
            p[i] = q[len(s_idx) + d * len(o_idx) + j]
        return p

    res = optimize.least_squares(lambda q: np.concatenate([sets[d] - f(logx, *unpack(q, d)) for d in range(len(sets))]), start, xtol=1e-15, ftol=1e-15, gtol=1e-15)
    ss = float(np.sum(res.fun ** 2))
    n = len(logx) * len(sets)
    k = len(res.x)
    J = res.jac
    cov = np.linalg.inv(J.T @ J) * ss / (n - k)
    se = np.sqrt(np.diag(cov))
    K = k + 1
    return {"values": [unpack(res.x, d) for d in range(len(sets))], "se_shared": [float(se[j]) for j in range(len(s_idx))], "ss": ss, "df": n - k, "aicc": float(n * np.log(ss / n) + 2 * K + 2 * K * (K + 1) / (n - K - 1))}


g_shared = global_fit(["HillSlope"])
g_ec50 = global_fit(["HillSlope", "LogEC50"])
F = ((g_ec50["ss"] - g_shared["ss"]) / (g_ec50["df"] - g_shared["df"])) / (g_shared["ss"] / g_shared["df"])
ref["global"] = {
    "x": [float(v) for v in logx], "sets": [[float(v) for v in y] for y in sets],
    "sharedHill": g_shared, "sharedHillAndEC50": g_ec50,
    "f": float(F), "p": float(stats.f.sf(F, g_ec50["df"] - g_shared["df"], g_shared["df"])),
}

OUT.write_text(json.dumps(ref, indent=1))
print("wrote", OUT)
