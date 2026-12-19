"""Generate reference results with SciPy for the statistics tests.

Run from the repository root:  python3 tools/reference/generate.py
Writes packages/stats/test/reference.json, which the Vitest suite compares against.
"""

import json
import pathlib

import numpy as np
from scipy import optimize, stats

rng = np.random.default_rng(20261219)

OUT = pathlib.Path(__file__).resolve().parents[2] / "packages" / "stats" / "test" / "reference.json"


def r(a):
    return [float(round(v, 6)) for v in a]


datasets = {
    "small": [r([4.1, 5.2, 6.3, 5.5, 4.8]), r([6.9, 7.4, 8.8, 7.1, 6.5, 8.0])],
    "moderate": [r(rng.normal(10, 2, 12)), r(rng.normal(11.5, 2.5, 15))],
    "far": [r(rng.normal(10, 1, 8)), r(rng.normal(20, 1, 8))],
    "unequal_var": [r(rng.normal(5, 0.5, 10)), r(rng.normal(6, 3, 7))],
    "ties": [[1, 2, 2, 3, 4, 4, 4, 5], [3, 4, 5, 5, 6, 7, 7, 8, 9]],
}

ref = {"descriptive": [], "unpaired": [], "welch": [], "paired": [], "mannwhitney": [], "anova": [], "linear": [], "fourpl": [], "distributions": {}}

for name, (a, b) in datasets.items():
    for arr in (a, b):
        x = np.array(arr)
        ref["descriptive"].append({
            "data": arr,
            "mean": x.mean(), "sd": x.std(ddof=1), "sem": stats.sem(x),
            "median": float(np.median(x)),
            "q1": float(np.percentile(x, 25, method="weibull")),
            "q3": float(np.percentile(x, 75, method="weibull")),
            "ciLow": float(stats.t.interval(0.95, len(x) - 1, loc=x.mean(), scale=stats.sem(x))[0]),
            "ciHigh": float(stats.t.interval(0.95, len(x) - 1, loc=x.mean(), scale=stats.sem(x))[1]),
        })
    t = stats.ttest_ind(b, a)
    ci = t.confidence_interval(0.95)
    ref["unpaired"].append({"name": name, "a": a, "b": b, "t": t.statistic, "df": t.df, "p": t.pvalue, "ciLow": ci.low, "ciHigh": ci.high})
    t = stats.ttest_ind(b, a, equal_var=False)
    ci = t.confidence_interval(0.95)
    ref["welch"].append({"name": name, "a": a, "b": b, "t": t.statistic, "df": t.df, "p": t.pvalue, "ciLow": ci.low, "ciHigh": ci.high})
    n = min(len(a), len(b))
    t = stats.ttest_rel(b[:n], a[:n])
    ci = t.confidence_interval(0.95)
    ref["paired"].append({"name": name, "a": a[:n], "b": b[:n], "t": t.statistic, "df": t.df, "p": t.pvalue, "ciLow": ci.low, "ciHigh": ci.high})
    has_ties = len(set(a + b)) < len(a + b)
    method = "asymptotic" if has_ties or len(a) > 50 or len(b) > 50 else "exact"
    m = stats.mannwhitneyu(a, b, alternative="two-sided", method=method, use_continuity=True)
    ref["mannwhitney"].append({"name": name, "a": a, "b": b, "u": float(min(m.statistic, len(a) * len(b) - m.statistic)), "p": m.pvalue, "method": method})

anova_sets = {
    "three": [r(rng.normal(10, 2, 6)), r(rng.normal(12, 2, 6)), r(rng.normal(15, 2, 6))],
    "four_unequal": [r(rng.normal(5, 1, 5)), r(rng.normal(5.5, 1, 7)), r(rng.normal(7, 1, 6)), r(rng.normal(5.2, 1, 8))],
    "null": [r(rng.normal(0, 1, 10)), r(rng.normal(0, 1, 10)), r(rng.normal(0, 1, 10))],
}
for name, groups in anova_sets.items():
    f = stats.f_oneway(*groups)
    tk = stats.tukey_hsd(*groups)
    tukey = []
    for i in range(len(groups)):
        for j in range(i + 1, len(groups)):
            tukey.append({"a": i, "b": j, "p": float(tk.pvalue[i, j])})
    dn = stats.dunnett(*groups[1:], control=groups[0], alternative="two-sided", rng=np.random.default_rng(1))
    dunnett = [{"a": 0, "b": i + 1, "t": float(abs(dn.statistic[i])), "p": float(dn.pvalue[i])} for i in range(len(groups) - 1)]
    ref["anova"].append({"name": name, "groups": groups, "f": f.statistic, "p": f.pvalue, "tukey": tukey, "dunnett": dunnett})

for name, (slope, icpt, noise, n) in {"clean": (2.0, 1.0, 0.5, 10), "noisy": (-0.7, 5.0, 2.0, 25)}.items():
    x = r(np.linspace(0, 10, n))
    y = r(icpt + slope * np.array(x) + rng.normal(0, noise, n))
    lr = stats.linregress(x, y)
    ref["linear"].append({"name": name, "x": x, "y": y, "slope": lr.slope, "intercept": lr.intercept, "slopeSE": lr.stderr, "interceptSE": lr.intercept_stderr, "r2": lr.rvalue ** 2, "p": lr.pvalue})


def four_pl(x, bottom, top, logec50, hill):
    return bottom + (top - bottom) / (1 + 10 ** ((logec50 - x) * hill))


for name, (b0, t0, l0, h0, noise) in {"agonist": (5, 100, -6.5, 1.2, 4), "inhibitor": (10, 95, -7.2, -0.9, 3)}.items():
    x = np.repeat(np.linspace(-9, -4, 11), 3)
    y = four_pl(x, b0, t0, l0, h0) + rng.normal(0, noise, len(x))
    x, y = r(x), r(y)
    popt, pcov = optimize.curve_fit(four_pl, np.array(x), np.array(y), p0=[min(y), max(y), -6.5, 1 if h0 > 0 else -1], maxfev=20000)
    ref["fourpl"].append({"name": name, "x": x, "y": y, "values": list(popt), "se": list(np.sqrt(np.diag(pcov)))})

ref["distributions"] = {
    "t": [{"t": t, "df": df, "p": float(2 * stats.t.sf(abs(t), df))} for t in (0.5, 1.96, 3.2, 8.0) for df in (1, 3, 10, 57.3)],
    "tinv": [{"p": p, "df": df, "x": float(stats.t.ppf(p, df))} for p in (0.975, 0.995, 0.9) for df in (1, 4, 30)],
    "f": [{"f": f, "d1": d1, "d2": d2, "p": float(stats.f.sf(f, d1, d2))} for f in (0.8, 3.5, 12.0) for d1, d2 in ((2, 15), (4, 40), (1, 5))],
    "tukey": [{"q": q, "k": k, "df": df, "p": float(stats.studentized_range.sf(q, k, df))} for q in (1.5, 3.0, 4.5, 6.0) for k in (2, 3, 5) for df in (5, 20, 120)],
    "norm": [{"z": z, "p": float(stats.norm.cdf(z))} for z in (-6.0, -2.5, -1.0, 0.3, 1.96, 4.0)],
}


def to_builtin(o):
    if isinstance(o, dict):
        return {k: to_builtin(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [to_builtin(v) for v in o]
    if isinstance(o, (np.floating, np.integer)):
        return o.item()
    return o


OUT.write_text(json.dumps(to_builtin(ref), indent=1))
print(f"wrote {OUT}")
