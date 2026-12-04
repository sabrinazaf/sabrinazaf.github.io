#!/usr/bin/env python3
"""Build assets/json/films.json for the /films/ page from a Letterboxd data export.

usage
    python3 bin/enrich_films.py ~/Downloads/letterboxd-<you>-<date>.zip   # once: public film facts from Wikidata
    python3 bin/build_films.py  ~/Downloads/letterboxd-<you>-<date>.zip

requirements (analysis only, not needed to build the site)
    pip install pandas numpy scipy statsmodels scikit-learn

What it reads: ratings.csv, and likes/films.csv, straight out of the zip (plus the cached public
film facts in bin/films_meta.json). It never opens profile.csv, comments.csv or anything else.
What it writes is film titles, release years, star ratings, hearts and public film facts. It does
NOT write review text, URLs, usernames, emails or any logged/watched dates: most of the history was
back-filled in a few days, so those dates say nothing about when the films were actually watched.

ANALYSIS NOTES (choices fixed before looking at results)
* Outcome: star rating, 0.5 to 5 in half-star steps (treated as roughly interval, which is
  standard for 10-point scales; Spearman correlations are reported alongside as a check).
* Predictors: film age (per 10 years older, relative to 2026), non-English original language,
  runtime (per +30 min), and a yes/no flag for each coarse genre with at least 25 films.
  A film can have several genres. Films without Wikidata facts are left out of the model.
* OLS with HC3 robust standard errors, 95% CIs; repeated 10-fold cross-validated R^2.
* Exploratory only: observational, about 300 films, no causal claims. What I watch is not a
  random sample of films, so effects like "older films score higher" mix taste with selection.
"""
import argparse
import io
import json
import math
import re
import zipfile
from collections import defaultdict
from pathlib import Path

import numpy as np
import pandas as pd
import statsmodels.api as sm
from scipy import stats
from sklearn.model_selection import RepeatedKFold
from statsmodels.nonparametric.smoothers_lowess import lowess

HERE = Path(__file__).resolve().parent
SEED = 20261204
THIS_YEAR = 2026

# Coarse genres from the (fine-grained) Wikidata labels: first match wins nothing, a film can have several.
GENRES = {
    "Drama": r"drama",
    "Comedy": r"comed",
    "Thriller & mystery": r"thriller|suspense|mystery",
    "Crime": r"crime|noir|gangster|heist|mafia",
    "Action": r"action",
    "Horror": r"horror",
    "Romance": r"romance|romantic",
    "Adventure": r"adventure",
    "Sci-fi": r"science fiction",
    "Fantasy": r"fantasy",
    "Animation": r"animat",
    "Musical": r"musical",
    "Biography": r"biograph",
    "Documentary": r"documentary",
    "War": r"\bwar\b",
    "Teen": r"teen",
    "Family": r"family|children",
}
MIN_GENRE_SHOWN = 15
MIN_GENRE_MODEL = 25


def tint(s, level=0.975):
    """Mean and a t-interval (small groups, so no normal approximation)."""
    s = np.asarray(s, float)
    m = float(s.mean())
    if len(s) < 2:
        return m, m, m
    h = stats.t.ppf(level, len(s) - 1) * s.std(ddof=1) / math.sqrt(len(s))
    return m, m - h, m + h


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("export", help="Letterboxd export .zip")
    ap.add_argument("--meta", default=str(HERE / "films_meta.json"))
    ap.add_argument("--out", default=str(HERE.parent / "assets" / "json" / "films.json"))
    args = ap.parse_args()
    rng = np.random.default_rng(SEED)

    src = Path(args.export).expanduser()
    with zipfile.ZipFile(src) as z:  # only these two members are ever opened
        ratings = pd.read_csv(io.BytesIO(z.read("ratings.csv")))
        likes = pd.read_csv(io.BytesIO(z.read("likes/films.csv")))
    meta = json.load(open(args.meta, encoding="utf-8"))

    df = ratings[["Name", "Year", "Rating"]].rename(columns={"Name": "name", "Year": "year", "Rating": "stars"}).copy()
    df["stars"] = df["stars"].astype(float)
    liked = {(r.Name, int(r.Year)) for r in likes.itertuples()}
    df["liked"] = [(n, int(y)) in liked for n, y in zip(df["name"], df["year"])]
    df["m"] = [meta.get(f"{n}|{y}") for n, y in zip(df["name"], df["year"])]
    df["has_meta"] = df["m"].map(lambda m: m is not None)

    def genres_of(m):
        if not m:
            return []
        return [g for g, pat in GENRES.items() if any(re.search(pat, x.lower()) for x in m["genres"])]

    df["genres"] = df["m"].map(genres_of)
    df["directors"] = df["m"].map(lambda m: m["directors"] if m else [])
    df["runtime"] = df["m"].map(lambda m: m["runtime"] if m else None)
    df["foreign"] = df["m"].map(lambda m: bool(m and m["langs"] and "English" not in m["langs"]))
    df["country"] = df["m"].map(lambda m: (m["countries"][0] if m and m["countries"] else None))
    df["age10"] = (THIS_YEAR - df["year"]) / 10.0
    n_all, n_meta = len(df), int(df["has_meta"].sum())

    # ------------------------------------------------------------ basic numbers
    stars = df["stars"].to_numpy()
    dist = [{"stars": s, "n": int((stars == s).sum())} for s in np.arange(0.5, 5.01, 0.5)]
    hours = float(df["runtime"].dropna().sum() / 60.0)
    basics = {
        "n": n_all, "mean": round(float(stars.mean()), 2), "median": float(np.median(stars)), "sd": round(float(stars.std(ddof=1)), 2),
        "share4": round(float((stars >= 4).mean()), 3), "share5": int((stars == 5).sum()), "share_le2": round(float((stars <= 2).mean()), 3),
        "mode": float(pd.Series(stars).mode().iloc[0]), "hours": int(round(hours)), "hours_n": int(df["runtime"].notna().sum()),
        "n_meta": n_meta, "liked": int(df["liked"].sum()),
        "year_min": int(df["year"].min()), "year_max": int(df["year"].max()),
    }

    # ------------------------------------------------------------------ decades
    def decade_label(y):
        return "before 1950" if y < 1950 else f"{y // 10 * 10}s"

    df["decade"] = df["year"].map(decade_label)
    order = ["before 1950"] + [f"{d}s" for d in range(1950, 2030, 10)]
    decades = []
    for lab in order:
        s = df.loc[df["decade"] == lab, "stars"].to_numpy()
        if len(s) == 0:
            continue
        m, lo, hi = tint(s)
        decades.append({"label": lab, "n": int(len(s)), "mean": round(m, 2), "lo": round(lo, 2), "hi": round(hi, 2)})

    # ------------------------------------------------------------------- genres
    overall = float(stars.mean())
    meta_df = df[df["has_meta"]]
    genre_rows = []
    for g in GENRES:
        s = meta_df.loc[meta_df["genres"].map(lambda gs, g=g: g in gs), "stars"].to_numpy()
        if len(s) < MIN_GENRE_SHOWN:
            continue
        m, lo, hi = tint(s)
        genre_rows.append({"label": g, "n": int(len(s)), "mean": round(m, 2), "lo": round(lo, 2), "hi": round(hi, 2)})
    genre_rows.sort(key=lambda r: -r["mean"])

    # ---------------------------------------------------------------- directors
    by_dir = defaultdict(list)
    for dirs, s in zip(df["directors"], df["stars"]):
        for d in dirs:
            by_dir[d].append(s)
    director_rows = [{"name": d, "n": len(v), "mean": round(float(np.mean(v)), 2)} for d, v in by_dir.items() if len(v) >= 3]
    director_rows.sort(key=lambda r: (-r["n"], -r["mean"], r["name"]))

    # ------------------------------------------------------------------ language
    lang = {}
    for key_, mask in (("english", ~df["foreign"] & df["has_meta"]), ("foreign", df["foreign"])):
        s = df.loc[mask, "stars"].to_numpy()
        m, lo, hi = tint(s)
        lang[key_] = {"n": int(len(s)), "mean": round(m, 2), "lo": round(lo, 2), "hi": round(hi, 2)}
    a = df.loc[df["foreign"], "stars"].to_numpy()
    b = df.loc[~df["foreign"] & df["has_meta"], "stars"].to_numpy()
    tt = stats.ttest_ind(a, b, equal_var=False)
    se = math.sqrt(a.var(ddof=1) / len(a) + b.var(ddof=1) / len(b))
    lang["diff"] = round(float(a.mean() - b.mean()), 2)
    lang["diff_lo"] = round(float(a.mean() - b.mean() - 1.96 * se), 2)
    lang["diff_hi"] = round(float(a.mean() - b.mean() + 1.96 * se), 2)
    lang["p"] = float(tt.pvalue)

    # ------------------------------------------------- top vs. bottom films
    # Top = 4.5 stars or more, bottom = 2 stars or less (fixed up front; 2.5 is closer to "fine" than "bad").
    TOP_MIN, BOTTOM_MAX = 4.5, 2.0
    top, bot = df[df["stars"] >= TOP_MIN], df[df["stars"] <= BOTTOM_MAX]

    def share(sub, mask_fn):
        k = int(mask_fn(sub).sum())
        return k, len(sub)

    def fisher(k1, n1, k2, n2):
        return float(stats.fisher_exact([[k1, n1 - k1], [k2, n2 - k2]])[1])

    top_m, bot_m = top[top["has_meta"]], bot[bot["has_meta"]]
    ex_rows = []
    for g in GENRES:
        k1, n1 = share(top_m, lambda d, g=g: d["genres"].map(lambda gs: g in gs))
        k2, n2 = share(bot_m, lambda d, g=g: d["genres"].map(lambda gs: g in gs))
        if k1 + k2 < 6:  # too few films in either group to say anything
            continue
        ex_rows.append({"label": g, "top_k": k1, "top_n": n1, "bot_k": k2, "bot_n": n2, "p": round(fisher(k1, n1, k2, n2), 4)})
    k1, n1 = share(top_m, lambda d: d["foreign"])
    k2, n2 = share(bot_m, lambda d: d["foreign"])
    ex_rows.append({"label": "Foreign-language", "top_k": k1, "top_n": n1, "bot_k": k2, "bot_n": n2, "p": round(fisher(k1, n1, k2, n2), 4)})
    k1, n1 = share(top, lambda d: d["year"] < 1980)
    k2, n2 = share(bot, lambda d: d["year"] < 1980)
    ex_rows.append({"label": "Released before 1980", "top_k": k1, "top_n": n1, "bot_k": k2, "bot_n": n2, "p": round(fisher(k1, n1, k2, n2), 4)})
    ex_rows.sort(key=lambda r: -(r["top_k"] / r["top_n"] - r["bot_k"] / r["bot_n"]))

    def med(d, col):
        v = d[col].dropna().astype(float)
        return int(round(float(v.median()))) if len(v) else None

    def dirs_in(sub):
        c = defaultdict(int)
        for ds in sub["directors"]:
            for x in ds:
                c[x] += 1
        return sorted(([k, v] for k, v in c.items() if v >= 2), key=lambda kv: (-kv[1], kv[0]))

    extremes = {
        "top_min": TOP_MIN, "bottom_max": BOTTOM_MAX, "n_top": int(len(top)), "n_bottom": int(len(bot)),
        "median_year": {"top": med(top, "year"), "bottom": med(bot, "year"), "all": med(df, "year")},
        "median_runtime": {"top": med(top_m, "runtime"), "bottom": med(bot_m, "runtime"), "all": med(meta_df, "runtime")},
        "rows": ex_rows, "dirs_top": dirs_in(top), "dirs_bottom": dirs_in(bot),
    }

    # ---------------------------------------------------------------- regression
    model_genres = [g for g in GENRES if int(meta_df["genres"].map(lambda gs, g=g: g in gs).sum()) >= MIN_GENRE_MODEL]
    md = df[df["has_meta"] & df["runtime"].notna()].copy()
    md["runtime30"] = (md["runtime"].astype(float) - md["runtime"].astype(float).mean()) / 30.0
    md["foreign_f"] = md["foreign"].astype(float)
    X = pd.DataFrame({"age10": md["age10"], "foreign": md["foreign_f"], "runtime30": md["runtime30"]})
    for g in model_genres:
        X["g_" + g] = md["genres"].map(lambda gs, g=g: g in gs).astype(float)
    y = md["stars"].astype(float)
    res = sm.OLS(y, sm.add_constant(X)).fit(cov_type="HC3")
    pred_meta = [
        ("age10", "Older film", "per 10 years older"),
        ("foreign", "Foreign-language film", "difference vs. English-language"),
        ("runtime30", "Longer film", "per +30 minutes"),
    ] + [("g_" + g, g, "difference vs. films outside this genre") for g in model_genres]
    ci = res.conf_int()
    coef = []
    for k, label, unit in pred_meta:
        coef.append({"key": k, "label": label, "unit": unit, "b": round(float(res.params[k]), 3),
                     "lo": round(float(ci.loc[k, 0]), 3), "hi": round(float(ci.loc[k, 1]), 3),
                     "p": round(float(res.pvalues[k]), 4),
                     "n1": int(X[k].gt(0).sum()) if k not in ("age10", "runtime30") else None})

    Xa, ya = sm.add_constant(X).to_numpy(), y.to_numpy()
    age_only = sm.add_constant(X[["age10"]]).to_numpy()
    r2_full, r2_age, rhos = [], [], []
    for tr, te in RepeatedKFold(n_splits=10, n_repeats=20, random_state=SEED).split(Xa):
        for mat, store in ((Xa, r2_full), (age_only, r2_age)):
            beta = np.linalg.lstsq(mat[tr], ya[tr], rcond=None)[0]
            pr = mat[te] @ beta
            store.append(1 - ((ya[te] - pr) ** 2).sum() / ((ya[te] - ya[te].mean()) ** 2).sum())
            if mat is Xa:
                rhos.append(stats.spearmanr(ya[te], pr)[0])
    fit = {"n": int(len(md)), "r2_in": round(float(res.rsquared), 3), "r2_cv": round(float(np.mean(r2_full)), 3),
           "r2_cv_sd": round(float(np.std(r2_full)), 3), "r2_cv_age": round(float(np.mean(r2_age)), 3),
           "rho_cv": round(float(np.nanmean(rhos)), 3), "genres_in_model": model_genres}

    sp_year = stats.spearmanr(df["year"], df["stars"])
    rt = df.dropna(subset=["runtime"])
    sp_rt = stats.spearmanr(rt["runtime"].astype(float), rt["stars"])
    spearman = {"year": {"rho": round(float(sp_year[0]), 3), "p": float(sp_year[1]), "n": int(len(df))},
                "runtime": {"rho": round(float(sp_rt[0]), 3), "p": float(sp_rt[1]), "n": int(len(rt))}}

    # ---------------------------------------------------- lowess curves + bands
    def smooth(x, yv, frac=0.6, B=300, grid_n=30):
        d = np.column_stack([x, yv]).astype(float)
        grid = np.linspace(np.percentile(d[:, 0], 2), np.percentile(d[:, 0], 98), grid_n)
        line = lowess(d[:, 1], d[:, 0], frac=frac, xvals=grid)
        boot = np.empty((B, grid_n))
        for i in range(B):
            idx = rng.integers(0, len(d), len(d))
            boot[i] = lowess(d[idx, 1], d[idx, 0], frac=frac, xvals=grid)
        lo, hi = np.nanpercentile(boot, [2.5, 97.5], axis=0)
        return [[round(float(g), 1), round(float(l), 2), round(float(a_), 2), round(float(b_), 2)]
                for g, l, a_, b_ in zip(grid, line, lo, hi)]

    curves = {"year": smooth(df["year"], df["stars"]), "runtime": smooth(rt["runtime"], rt["stars"])}

    # -------------------------------------------------------------------- films
    gidx = {g: i for i, g in enumerate(GENRES)}
    films = []
    for r in df.sort_values(["stars", "year", "name"], ascending=[False, True, True]).itertuples():
        f = {"n": r.name, "y": int(r.year), "r": float(r.stars)}
        if r.liked:
            f["h"] = 1
        if r.genres:
            f["g"] = [gidx[g] for g in r.genres]
        if r.directors:
            f["d"] = ", ".join(r.directors)
        if r.runtime is not None and not (isinstance(r.runtime, float) and math.isnan(r.runtime)):
            f["t"] = int(r.runtime)
        if r.foreign:
            f["x"] = 1
        films.append(f)

    m = re.search(r"(\d{4}-\d{2}-\d{2})", src.name)
    out = {
        "asOf": m.group(1) if m else "",
        "genres": list(GENRES),
        "films": films,
        "analysis": {
            "basics": basics, "dist": dist, "decades": decades, "genres": genre_rows, "directors": director_rows,
            "language": lang, "extremes": extremes, "coef": coef, "fit": fit, "spearman": spearman, "curves": curves,
            "method": {
                "outcome": "star rating, 0.5 to 5",
                "model": "OLS, HC3 robust SEs, 95% CI",
                "meta": "genre, director, language and runtime from Wikidata",
            },
        },
    }
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"wrote {args.out}  ({Path(args.out).stat().st_size / 1024:.0f} KB, {len(films)} films, {n_meta} with facts)")
    print("basics:", basics)
    print("fit:", fit)
    for c in coef:
        print(f"  {c['label']:28s} {c['b']:+.2f} [{c['lo']:+.2f}, {c['hi']:+.2f}] p={c['p']}")
    print("language:", lang)
    print("spearman:", spearman)


if __name__ == "__main__":
    main()
