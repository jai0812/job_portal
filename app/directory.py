# Job Portal · built by JAI SHARMA
"""The company directory (config/directory/*.yaml): sectors, sub-segments and ~1,000 companies, best first.

Used by the Companies tab (search and browse every company, with all its career links and whether the portal reads
its site), and by the AI / Trading / Business & Finance tabs, which group jobs by the directory company they belong
to. Jobs are matched to companies by name (see match()); the result is the `dir` field on each job."""
import json
import re
import time
import unicodedata
from functools import lru_cache
from urllib.parse import urlsplit

import yaml

from . import finance
from .config import CONFIG_DIR, DATA_DIR, load_more_companies

DIR = CONFIG_DIR / "directory"
COUNTS_FILE = DATA_DIR / "directory_counts.json"  # {company id: {region: open jobs}}, written with each job-list build

# Words that don't tell two employers apart: "Visa Inc." is Visa, "The Boston Consulting Group" is BCG.
_SUFFIX = {"inc", "llc", "corp", "corporation", "co", "company", "companies", "ltd", "limited", "plc", "lp", "llp",
           "lllp", "holdings", "holding", "group", "the", "and", "sa", "ag", "nv", "se", "gmbh", "pbc", "incorporated"}
# A division after a one-word name still means that company: "Amazon Web Services", "Citadel Americas", "Optiver US".
# (Not "technology", "services", "research" or "software": "Apollo Technology Group", "Lucid Software" are others.)
_DIVISION = {"cloud", "web", "labs", "lab", "development", "digital", "global", "international", "north", "america",
             "americas", "usa", "us", "canada", "india", "uk", "emea", "apac", "careers", "jobs", "engineering", "ai"}


def norm(name: str) -> str:
    """Lower case, no accents or punctuation, & -> and, without Inc / LLC / Corp / Group / a leading "The"."""
    s = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    words = re.sub(r"[^a-z0-9]+", " ", s.replace("&", " and ").replace("+", " and ")).split()
    while words and words[0] == "the":
        words = words[1:]
    if words[-2:] == ["n", "a"]:  # Citibank, N.A.
        words = words[:-2]
    while len(words) > 1 and words[-1] in _SUFFIX:
        words.pop()
    return " ".join(words)


def _names(c: dict) -> list[str]:
    """Every name a company may appear under: its name, aliases, the name without its brackets ("Susquehanna (SIG)")
    and each side of a slash ("ICE / NYSE")."""
    out = []
    for n in [c["n"]] + list(c.get("a") or []):
        out.append(n)
        if "(" in n:
            out.append(n.split("(")[0])
        if " / " in n:
            out += n.split(" / ")
    return [k for k in dict.fromkeys(norm(n) for n in out) if k]


def _slug(name: str, taken: set) -> str:
    base = norm(name).replace(" ", "-") or "company"
    slug, i = base, 2
    while slug in taken:
        slug, i = f"{base}-{i}", i + 1
    taken.add(slug)
    return slug


def _host_label(url: str) -> str:
    host = urlsplit(url).netloc.lower().removeprefix("www.")
    for ats, label in (("greenhouse.io", "Greenhouse"), ("lever.co", "Lever"), ("ashbyhq.com", "Ashby"),
                       ("myworkdayjobs.com", "Workday"), ("smartrecruiters.com", "SmartRecruiters"),
                       ("eightfold.ai", "Eightfold"), ("workable.com", "Workable"), ("oraclecloud.com", "Oracle"),
                       ("avature.net", "Avature"), ("workatastartup.com", "Work at a Startup")):
        if host.endswith(ats):
            return label
    return host


def _feed_link(f: dict) -> str:
    """The public page of a job board the portal reads (config/*.yaml feeds), or ''."""
    t = f.get("type")
    if t == "greenhouse":
        return f"https://job-boards.greenhouse.io/{f['board']}"
    if t == "lever":
        return f"https://jobs.lever.co/{f['company']}"
    if t == "ashby":
        return f"https://jobs.ashbyhq.com/{f['board']}"
    if t == "workday":
        return f"https://{f['tenant']}.{f['wd']}.myworkdayjobs.com/{f['site']}"
    if t == "smartrecruiters":
        return f"https://jobs.smartrecruiters.com/{f['company']}"
    if t == "workable":
        return f"https://apply.workable.com/{f['account']}/"
    if t in ("phenom", "eightfold", "oracle") and f.get("host"):
        return f"https://{f['host']}/"
    return {"amazon": "https://www.amazon.jobs", "microsoft": "https://jobs.careers.microsoft.com",
            "tiktok": "https://lifeattiktok.com"}.get(t, "")


@lru_cache(maxsize=1)
def load() -> dict:
    """{"sectors": [...], "companies": [...], "index": {normalized name: company id}, "by_id": {id: company}}."""
    meta = yaml.safe_load((DIR / "_sectors.yaml").read_text())["sectors"]
    sectors = [{"key": k, "label": v["label"], "blurb": v.get("blurb", ""),
                "subs": [{"key": sk, **sv} for sk, sv in v["subs"].items()]} for k, v in meta.items()]
    order = {k: i for i, k in enumerate(meta)}
    companies, taken, index = [], set(), {}
    files = sorted((p for p in DIR.glob("*.yaml") if not p.name.startswith("_")))
    blocks = []
    for p in files:
        d = yaml.safe_load(p.read_text()) or {}
        blocks += d.get("blocks") or [d]
    blocks.sort(key=lambda b: order.get(b["sector"], 99))
    for b in blocks:
        sec = b["sector"]
        subs = meta[sec]["subs"]
        rank = {}
        for c in b["companies"]:
            sub = subs[c["s"]]
            rank[c["s"]] = rank.get(c["s"], 0) + 1
            also = []
            for key, v in (c.get("also") or {}).items():
                s2, sub2 = key.split(".")
                v = v if isinstance(v, dict) else {"r": v}
                also.append({"sector": s2, "s": sub2, "t": v.get("t", c["t"]), "r": v.get("r", "")})
            co = {"id": _slug(c["n"], taken), "n": c["n"], "sector": sec, "s": c["s"], "t": c["t"],
                  "rank": rank[c["s"]], "hq": c.get("hq", ""), "m": c.get("m") or sub.get("m", ""),
                  "mk": c.get("mk") or sub.get("mk", ""), "r": c.get("r") or sub.get("roles", ""),
                  "note": c.get("note", ""), "also": also, "a": list(c.get("a") or []),
                  "links": [{"u": u, "label": _host_label(u)} for u in c.get("c") or []]}
            companies.append(co)
            for k in _names(c):
                index.setdefault(k, co["id"])
    by_id = {c["id"]: c for c in companies}
    # Employers whose own job site the portal reads: add that board's link, and remember the feed for the status.
    followed = {}
    for e in [f for f in finance.public_list() if f.get("feeds")] + [c for c in load_more_companies() if c.get("feeds")]:
        cid = match(e["name"], index=index)
        if not cid:
            continue
        followed.setdefault(cid, []).append(e["name"])
        co = by_id[cid]
        have = {l["u"].rstrip("/").lower() for l in co["links"]}
        for f in e["feeds"]:
            u = _feed_link(f)
            if u and u.rstrip("/").lower() not in have:
                co["links"].append({"u": u, "label": _host_label(u), "board": True})
                have.add(u.rstrip("/").lower())
            if f.get("type") == "workday":
                co.setdefault("_wd", []).append(f"{f['tenant']}/{f['site']}")
    return {"sectors": sectors, "companies": companies, "index": index, "by_id": by_id, "followed": followed}


def reload() -> None:
    load.cache_clear()
    _match.cache_clear()


def match(company: str, firm: str | None = None, index: dict | None = None) -> str | None:
    """The directory company id for a job's company name, or None."""
    if index is not None:  # while load() is still building its index
        return _lookup(norm(company), index)
    return _match(company or "", firm or "")


@lru_cache(maxsize=50000)
def _match(company: str, firm: str) -> str | None:
    index = load()["index"]
    if cid := _lookup(norm(company), index):
        return cid
    if "(" in company and (cid := _lookup(norm(company.split("(")[0]), index)):
        return cid
    return _lookup(norm(firm), index) if firm else None


def _lookup(key: str, index: dict) -> str | None:
    if not key:
        return None
    if key in index:
        return index[key]
    words = key.split()
    for k in range(len(words) - 1, 0, -1):  # "Goldman Sachs Bank USA" -> "Goldman Sachs"
        cand = " ".join(words[:k])
        if cand in index and (k >= 2 or (words[k] in _DIVISION and len(cand) >= 4)):
            return index[cand]
    return None


def sector_of(company: str, also: bool = True) -> set[str]:
    """The sectors a company name belongs to (its main one, plus the `also` ones): {"ai", "software"}, or empty."""
    cid = match(company)
    if not cid:
        return set()
    c = load()["by_id"][cid]
    return {c["sector"]} | ({a["sector"] for a in c["also"]} if also else set())


def save_counts(counts: dict) -> None:
    tmp = COUNTS_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(counts, separators=(",", ":")))
    tmp.replace(COUNTS_FILE)


def payload(log: dict, admin: bool) -> dict:
    """The Companies tab's data. log: {source: fetch_log row}. Error text from a site is shown to the admin only."""
    d = load()
    counts = json.loads(COUNTS_FILE.read_text()) if COUNTS_FILE.exists() else {}
    from .fetchers.careers import _WORKDAY_BLOCKED, _read_json
    blocked = _read_json(_WORKDAY_BLOCKED)                    # read once, not once per company

    def workday_blocked_until(key):
        v = blocked.get(key)
        return (v.get("until", 0) if isinstance(v, dict) else v or 0) if v else 0
    now = time.time()
    out = []
    for c in d["companies"]:
        row = {k: v for k, v in c.items() if not k.startswith("_")}
        row["jobs"] = counts.get(c["id"], {})
        names = d["followed"].get(c["id"])
        if names:
            logs = [log[f"Company: {n}"] for n in names if f"Company: {n}" in log]
            if any(workday_blocked_until(k) > now for k in c.get("_wd") or []):
                state = "blocked"
            elif not logs:
                state = "waiting"
            elif any(l["error"] and "paused" in l["error"].lower() for l in logs):
                state = "paused"
            elif all(l["error"] for l in logs):
                state = "error"
            elif sum(l["count"] or 0 for l in logs) == 0:
                state = "zero"
            else:
                state = "ok"
            row["feed"] = {"state": state, "last": max((l["last_run"] for l in logs), default=0),
                           "count": sum(l["count"] or 0 for l in logs)}
            if admin:
                row["feed"]["names"] = names
                row["feed"]["error"] = "; ".join(sorted({l["error"] for l in logs if l["error"]}))[:300]
        out.append(row)
    return {"sectors": d["sectors"], "companies": out}


def monitor(log: dict) -> list[dict]:
    """Admin's site monitor: every employer the portal reads, with its directory sector and last read."""
    d = load()
    from .fetchers.careers import workday_blocked_until
    now, rows = time.time(), []
    for e, kind in [(f, "finance") for f in finance.public_list() if f.get("feeds")] + \
                   [(c, c.get("group", "")) for c in load_more_companies() if c.get("feeds")]:
        l = log.get(f"Company: {e['name']}")
        cid = match(e["name"])
        co = d["by_id"].get(cid) if cid else None
        wd = [f"{f['tenant']}/{f['site']}" for f in e["feeds"] if f.get("type") == "workday"]
        state = ("blocked" if any(workday_blocked_until(k) > now for k in wd) else "waiting" if not l
                 else "paused" if l["error"] and "paused" in l["error"].lower() else "error" if l["error"]
                 else "zero" if not l["count"] else "ok")
        rows.append({"name": e["name"], "group": kind if kind != "finance" else e.get("segment_label", "Finance"),
                     "types": sorted({f.get("type", "") for f in e["feeds"]}), "state": state,
                     "count": (l or {}).get("count") or 0, "last": (l or {}).get("last_run") or 0,
                     "error": ((l or {}).get("error") or "")[:300], "dir": cid,
                     "sector": co["sector"] if co else "", "links": [u for f in e["feeds"] if (u := _feed_link(f))]})
    return rows
