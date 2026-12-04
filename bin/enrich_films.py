#!/usr/bin/env python3
"""Look up public film metadata (genre, director, country, runtime, language) on Wikidata.

Usage:  python3 bin/enrich_films.py ~/Downloads/<letterboxd export>.zip

Reads only watched.csv + ratings.csv from the zip, and sends ONLY film titles and release
years to query.wikidata.org (public film facts, nothing else from the export). Writes
bin/films_meta.json, which build_films.py then joins to the ratings. Re-running is cheap:
films already in the cache are skipped.
"""
import csv, io, json, os, re, sys, time, urllib.parse, urllib.request, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "films_meta.json")
ENDPOINT = "https://query.wikidata.org/sparql"
UA = "personal-film-stats/0.1 (static site build script)"
# film, short film, documentary, TV film, animated film, silent film, feature film
TYPES = "wd:Q11424 wd:Q24862 wd:Q93204 wd:Q506240 wd:Q202866 wd:Q226730 wd:Q24869"


def sparql(q, tries=4):
    data = urllib.parse.urlencode({"query": q}).encode()
    for i in range(tries):
        try:
            req = urllib.request.Request(ENDPOINT, data=data, headers={
                "User-Agent": UA, "Accept": "application/sparql-results+json"})
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.load(r)["results"]["bindings"]
        except Exception as e:  # noqa: BLE001 - retry on any network/parse hiccup
            wait = 5 * (i + 1)
            print(f"  retry in {wait}s ({e})", file=sys.stderr)
            time.sleep(wait)
    raise SystemExit("Wikidata kept failing; try again later")


# Wikidata keeps many film titles under the generic "mul" tag now, plus regional English ones.
LANGS = ("mul", "en", "en-gb", "en-us", "en-ca")


def esc(s):
    return s.replace("\\", "\\\\").replace('"', '\\"')


def load_films(zpath):
    films = {}
    with zipfile.ZipFile(zpath) as z:
        for name in ("watched.csv", "ratings.csv"):
            for row in csv.DictReader(io.TextIOWrapper(z.open(name), encoding="utf-8")):
                films[(row["Name"], int(row["Year"]))] = 1
    return sorted(films)


def key(n, y):
    return f"{n}|{y}"


def match_batch(batch):
    vals = " ".join(f'("{esc(n)}" "{esc(n)}"@{lg} {y})' for n, y in batch for lg in LANGS)
    q = f"""
    SELECT ?k ?y ?f ?d ?sl WHERE {{
      VALUES (?k ?n ?y) {{ {vals} }}
      VALUES ?type {{ {TYPES} }}
      {{ ?f rdfs:label ?n }} UNION {{ ?f skos:altLabel ?n }}
      ?f wdt:P31 ?type ; wdt:P577 ?d ; wikibase:sitelinks ?sl .
      FILTER(ABS(YEAR(?d) - ?y) <= 1)
    }}"""
    best = {}
    for b in sparql(q):
        n, y = b["k"]["value"], int(b["y"]["value"])
        qid = b["f"]["value"].rsplit("/", 1)[1]
        gap = abs(int(b["d"]["value"][:4]) - y)
        sl = int(b["sl"]["value"])
        k = key(n, y)
        cand = (-gap, sl, qid)  # exact year first, then the best-known item
        if k not in best or cand > best[k]:
            best[k] = cand
    return {k: v[2] for k, v in best.items()}


def props_batch(qids):
    vals = " ".join("wd:" + q for q in qids)
    out = {q: {"genres": set(), "directors": set(), "countries": set(), "langs": set(), "runtime": None}
           for q in qids}
    for prop, field in (("P136", "genres"), ("P57", "directors"), ("P495", "countries"), ("P364", "langs")):
        q = f"""
        SELECT ?f ?l WHERE {{
          VALUES ?f {{ {vals} }}
          ?f wdt:{prop} ?v .
          SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,mul". ?v rdfs:label ?l }}
        }}"""
        for b in sparql(q):
            out[b["f"]["value"].rsplit("/", 1)[1]][field].add(b["l"]["value"])
    q = f"""
    SELECT ?f (MAX(?m) AS ?mins) WHERE {{
      VALUES ?f {{ {vals} }}
      ?f p:P2047 ?st . ?st psv:P2047 ?v . ?v wikibase:quantityAmount ?a ; wikibase:quantityUnit ?u .
      BIND(IF(?u = wd:Q7727, ?a, IF(?u = wd:Q11574, ?a / 60, ?a)) AS ?m)
    }} GROUP BY ?f"""
    for b in sparql(q):
        out[b["f"]["value"].rsplit("/", 1)[1]]["runtime"] = float(b["mins"]["value"])
    return out


def main():
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    films = load_films(sys.argv[1])
    cache = json.load(open(OUT)) if os.path.exists(OUT) else {}
    todo = [f for f in films if key(*f) not in cache]
    print(f"{len(films)} films, {len(todo)} to look up")
    qids = {}
    for i in range(0, len(todo), 40):
        batch = todo[i:i + 40]
        qids.update(match_batch(batch))
        print(f"  matched {len(qids)} so far")
        time.sleep(1)
    uniq = sorted(set(qids.values()))
    props = {}
    for i in range(0, len(uniq), 60):
        props.update(props_batch(uniq[i:i + 60]))
        time.sleep(1)
    for n, y in todo:
        k = key(n, y)
        q = qids.get(k)
        if not q:
            cache[k] = None
            continue
        p = props[q]
        cache[k] = {"qid": q, "genres": sorted(p["genres"]), "directors": sorted(p["directors"]),
                    "countries": sorted(p["countries"]), "langs": sorted(p["langs"]),
                    "runtime": round(p["runtime"]) if p["runtime"] else None}
    json.dump(cache, open(OUT, "w"), indent=1, ensure_ascii=False, sort_keys=True)
    hit = sum(1 for f in films if cache.get(key(*f)))
    print(f"matched {hit}/{len(films)}; wrote {OUT}")
    for n, y in films:
        if not cache.get(key(n, y)):
            print("  unmatched:", n, y)


if __name__ == "__main__":
    main()
