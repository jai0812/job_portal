# Job Portal · built by JAI SHARMA
"""Pull job postings straight from employers' own career sites.

Supported systems: Workday, Oracle HCM, SmartRecruiters, Greenhouse, Lever, Ashby and Phenom.
Used for the Universities page and for the finance firms in config/finance_firms.yaml.
"""
import json
import re
import threading
import time
from datetime import datetime

import httpx

from .. import classify, geo
from ..config import DATA_DIR

MAX_PER_FEED = 1000
# For employers that aren't tech companies (Nike, Verizon, Pfizer…): keep only IT / software / data / ML roles.
TECH_ROLES = re.compile(
    r"software|developer|programmer|full.?stack|front.?end|back.?end|devops|\bsre\b|site reliability|cloud|cyber|infosec"
    r"|information security|security (engineer|analyst|architect)|data (scien|engineer|analy|architect|platform|govern|manage)"
    r"|machine learning|\bml\b|\bai\b|artificial intelligence|deep learning|\bnlp\b|\bllm|generative|computer vision"
    r"|analytics|business intelligence|\bbi\b|statistic|biostatistic|quantitative|bioinformatic|computational"
    r"|(research|applied|decision) scientist|platform engineer|systems? (engineer|analyst|architect|admin)|solutions? architect"
    r"|\bit\b|information technology|information systems|database|\bdba\b|network (engineer|architect|admin)"
    r"|technical program|technical product|product manager.*(data|ai|ml|platform|tech)|\bqa\b|test automation|\bsdet\b"
    r"|salesforce|\bsap\b|\berp\b|workday (analyst|developer)|servicenow|automation engineer|firmware|embedded"
    r"|mobile (engineer|developer)|\bios\b|android|web (engineer|developer)|\bapi\b|engineering manager|\bux\b"
    r"|robotic|autonomy|perception|motion planning|simulation engineer|\bgnc\b|guidance, navigation"
    r"|help ?desk|service desk|desktop support|deskside|end[- ]user|tech(nical)? support|support (technician|specialist|analyst)"
    r"|computer technician|network technician|\bnoc\b|sysadmin", re.I)
# roles: finance (big insurers and asset managers, whose sites are mostly claims, sales and advisor openings):
# keep finance, investment, risk, data and tech roles, plus internships and analyst programs.
FINANCE_ROLES = re.compile(
    r"^(?!.*\b((financial|wealth|planning|retirement|client) (planning )?(advisor|professional|representative|planner)"
    r"|financial consultant|advisor (associate|consultant)|claims? (examiner|adjuster|specialist|representative|handler|associate|professional|trainee)|wholesaler|sales (agent|representative)"
    r"|insurance agent|call center|customer (service|care)|licensed (agent|representative))\b)"
    r".*(" + TECH_ROLES.pattern + r"|analyst|financ|accountant|accounting|audit|\btax\b|treasury|controller|actuar|quant"
    r"|\brisk\b|credit|investment|portfolio|trader|trading|fixed income|equity|capital markets|asset management"
    r"|valuation|pricing|economist|research|underwriting analyst|fp&a|intern\b|internship|rotational|graduate program"
    r"|analyst program|summer associate)", re.I)
# Most jobs to keep per employer and region, so huge global banks don't drown everything else.
REGION_CAPS = {"us": 1000, "india": 600, "canada": 600, "other": 400}
HEADERS = {"User-Agent": "Mozilla/5.0 (job-portal)"}
TIMEOUT = httpx.Timeout(60, connect=20)


def _client() -> httpx.Client:
    return httpx.Client(headers=HEADERS, timeout=TIMEOUT, follow_redirects=True,
                        transport=httpx.HTTPTransport(retries=2))


# ---------------------------------------------------------------- helpers

def _iso(s) -> int | None:
    if not s:
        return None
    try:
        return int(datetime.fromisoformat(str(s).replace("Z", "+00:00")).timestamp())
    except ValueError:
        return None


def _workday_age(text: str) -> int:
    """Workday only says "Posted Today" / "Posted Yesterday" / "Posted 3 Days Ago" / "Posted 30+ Days Ago"."""
    t = (text or "").lower()
    if "yesterday" in t:
        return classify.days_ago(1)
    m = re.search(r"(\d+)\+?\s*day", t)
    return classify.days_ago(int(m.group(1)) if m else 0)


class Sink:
    """Collects jobs for one employer: applies the date cutoff, keeps only the wanted regions, caps each region."""

    def __init__(self, owner: dict, cutoff: float, regions=("us",), only: re.Pattern | None = None):
        self.owner, self.cutoff, self.regions, self.jobs = owner, cutoff, set(regions), []
        self.only = only  # when set, keep only titles matching it (HR titles are kept too when the job is in Canada)
        self.counts = dict.fromkeys(REGION_CAPS, 0)
        self.seen: set[str] = set()

    def full(self, region: str) -> bool:
        return region not in self.regions or self.counts[region] >= REGION_CAPS[region]

    def add(self, title, location, url, posted, precision="exact", description="", region=None, known_only=False,
            job_type="") -> bool:
        """region forces the tab (from a country filter on the career site); known_only skips unclear locations.
        Returns False when the posting is older than the cutoff."""
        if posted and posted < self.cutoff:
            return False
        if known_only and not geo.detected(location):
            return True
        if region and geo.countries(location) == (geo.US,) and region != "us":
            label = {"india": geo.INDIA, "canada": geo.CANADA}.get(region, "Outside US")
            location = f"{location} · {label}".strip(" ·")
        places = geo.regions(location)
        if self.only and not self.only.search(title or "") and not ("canada" in places and classify.HR_TITLE.search(title or "")):
            return True
        wanted = [r for r in places if not self.full(r)]
        if not wanted or url in self.seen:
            return True
        self.seen.add(url)
        for r in wanted:
            self.counts[r] += 1
        self.jobs.append(classify.build(
            source_type=self.owner["source_type"], source_name=self.owner["source_name"], company=self.owner["company"],
            title=title, location=location, url=url, posted_at=posted or None,  # None = the site gives no date
            posted_precision=precision if posted else "exact", description=description, job_type=job_type))
        return True


# ---------------------------------------------------------------- one function per career-site system

# Extra Workday searches for Canada: big employers post thousands of jobs, so their HR openings are asked for by
# name instead of hoping they fall inside the newest few hundred postings. Only HR titles are kept from these.
CANADA_HR_SEARCHES = ("human resources", "talent acquisition", "recruiter", "payroll", "people and culture")


class WorkdayPaused(Exception):
    """Workday refused this server (HTTP 429), so Workday sites are left alone for a while."""


# All Workday sites share one front door, which throttles by IP address. Read one Workday site at a time, and after a
# refusal leave every Workday site alone for 2 hours (doubling while refusals continue, at most a day) instead of
# retrying straight away, which only keeps the block going.
_WORKDAY_LOCK = threading.Lock()
_WORKDAY_STATE = DATA_DIR / "workday_backoff.json"


def _workday_state() -> dict:
    try:
        return json.loads(_WORKDAY_STATE.read_text())
    except (OSError, ValueError):
        return {"until": 0, "strikes": 0}


def _workday_refused() -> None:
    st = _workday_state()
    if time.time() < st.get("until", 0):  # already paused (another site was refused first): no extra strike
        until = st["until"]
    else:
        strikes = min(st.get("strikes", 0) + 1, 5)
        until = time.time() + min(2 * 3600 * 2 ** (strikes - 1), 24 * 3600)
        _WORKDAY_STATE.write_text(json.dumps({"until": until, "strikes": strikes}))
    raise WorkdayPaused(f"Workday refused requests (429); Workday sites paused until "
                        f"{datetime.fromtimestamp(until).strftime('%b %d %H:%M')}")


class WorkdayBlocked(Exception):
    """This one Workday site answered with its "Security Check" page (429, Cloudflare): it wants fewer requests from
    us. Only that site is affected (the others keep answering), so the portal backs off from it alone and keeps
    reading the rest. It never tries to get past the check."""


# Sites that asked us to slow down, {"tenant/site": {"until": unix, "n": times in a row}}: left alone for 6 hours,
# then 12, 24, up to 3 days while they keep refusing; forgotten as soon as a read works again.
_WORKDAY_BLOCKED = DATA_DIR / "workday_blocked.json"
_BACKOFF_HOURS = (6, 12, 24, 48, 72)


def workday_blocked_until(key: str) -> float:
    v = _read_json(_WORKDAY_BLOCKED).get(key)
    return (v.get("until", 0) if isinstance(v, dict) else v or 0) if v else 0
# When each Workday site was last read in full, {"tenant/site": {"ok": unix, "hr": unix}}: later visits only read
# postings newer than that (plus 2 days of slack), which cuts the requests per refresh by about ten times.
_WORKDAY_SEEN = DATA_DIR / "workday_seen.json"
_WORKDAY_FILE_LOCK = threading.Lock()


def _read_json(path) -> dict:
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return {}


def _update_json(path, key: str, value) -> None:
    with _WORKDAY_FILE_LOCK:
        d = _read_json(path)
        if value is None:
            d.pop(key, None)
        else:
            d[key] = value
        path.write_text(json.dumps(d))


def _security_check(r: httpx.Response) -> bool:
    return r.status_code in (403, 429) and "Security Check" in r.text[:100000]  # after a long <style> block


def _workday_post(c: httpx.Client, api: str, body: dict) -> dict:
    r = c.post(api, json=body)
    if _security_check(r):
        raise WorkdayBlocked("This Workday site asked the portal to slow down (429 security check). The portal leaves it "
                             "alone for a few hours and tries again; its jobs still come in from the GitHub lists.")
    if r.status_code == 429 or (r.status_code == 200 and "json" not in r.headers.get("content-type", "")):
        _workday_refused()
    r.raise_for_status()
    st = _workday_state()
    if st.get("strikes"):  # answered normally again: forget earlier refusals
        _WORKDAY_STATE.write_text(json.dumps({"until": 0, "strikes": 0}))
    return r.json()


def _workday_check() -> None:
    until = _workday_state().get("until", 0)
    if time.time() < until:
        raise WorkdayPaused(f"Workday sites paused until {datetime.fromtimestamp(until).strftime('%b %d %H:%M')}")


def workday(f: dict, sink: Sink) -> None:
    key = f"{f['tenant']}/{f['site']}"
    prev = _read_json(_WORKDAY_BLOCKED).get(key)
    until = workday_blocked_until(key)
    if time.time() < until:
        raise WorkdayBlocked(f"This Workday site asked the portal to slow down (security check); next try "
                             f"{datetime.fromtimestamp(until).strftime('%b %d %H:%M')}")
    _workday_check()
    with _WORKDAY_LOCK:
        _workday_check()  # the site ahead in the queue may have been refused while this one waited
        try:
            _workday(f, sink, key)
        except WorkdayBlocked:
            n = (prev.get("n", 0) if isinstance(prev, dict) else 0) + 1
            hours = _BACKOFF_HOURS[min(n, len(_BACKOFF_HOURS)) - 1]
            _update_json(_WORKDAY_BLOCKED, key, {"until": time.time() + hours * 3600, "n": n})
            raise
        finally:
            time.sleep(1)  # a short gap between sites: they all share one front door
        if prev:
            _update_json(_WORKDAY_BLOCKED, key, None)  # answering again


def _workday(f: dict, sink: Sink, key: str) -> None:
    base = f"https://{f['tenant']}.{f['wd']}.myworkdayjobs.com"
    api = f"{base}/wday/cxs/{f['tenant']}/{f['site']}/jobs"
    seen = _read_json(_WORKDAY_SEEN).get(key) or {}
    started = time.time()
    # Read back to the last full read (minus 2 days), not the whole 30 days, when there was one in the last week.
    recent = seen.get("ok", 0) - 2 * 86400 if started - seen.get("ok", 0) < 7 * 86400 else 0
    hr_due = started - seen.get("hr", 0) > 20 * 3600  # the Canada HR searches read to the end, so once a day is plenty
    with _client() as c:
        first = _workday_post(c, api, {"appliedFacets": {}, "limit": 20, "offset": 0, "searchText": ""})
        # Most Workday sites have a country filter, so fetch the US, India and Canada separately; then one unfiltered
        # pass picks up everything else (that pass only keeps jobs in the remaining regions).
        passes = []
        for region, names in (("us", ("United States of America", "United States", "USA")), ("india", ("India",)),
                              ("canada", ("Canada",))):
            if region in sink.regions:
                facet = _workday_facet(first.get("facets") or [], names)
                if facet:
                    passes.append((region, facet))
        done = {r for r, _ in passes}
        if (sink.regions - done):
            passes.append((None, {}))
        hr_done = False
        for region, facet in passes:
            if region == "canada" and hr_due:  # HR openings first, so they are in before the per-employer cap fills up
                hr_done = True
                for text in CANADA_HR_SEARCHES:
                    try:
                        _workday_pass(c, base, api, f["site"], facet, region, sink, cap=200, text=text, title=classify.HR_TITLE)
                    except (httpx.HTTPError, ValueError):
                        break  # a site that can't search still gets its normal pass below
            # In the unfiltered pass, skip places we can't place ("2 Locations"): the country passes covered those.
            _workday_pass(c, base, api, f["site"], facet, region, sink, known_only=region is None and bool(done),
                          cap=f.get("max"), recent=recent)
    _update_json(_WORKDAY_SEEN, key, {"ok": started, "hr": started if hr_done else seen.get("hr", 0)})


def _workday_pass(c, base, api, site, facets, region, sink, known_only=False, cap=None, text="", title=None,
                  recent=0) -> None:
    """text: search words; title: keep only postings whose title matches this pattern (used with text);
    recent: stop at postings older than this (unix seconds), as everything before it was read last time."""
    offset, total, old_pages = 0, MAX_PER_FEED, 0
    limit = cap or MAX_PER_FEED * (2 if sink.only else 1)  # look further when most rows will be filtered out
    while offset < min(total, limit):
        if region and sink.full(region):
            break
        if not region and all(sink.full(r) for r in sink.regions):
            break
        data = _workday_post(c, api, {"appliedFacets": facets, "limit": 20, "offset": offset, "searchText": text})
        if offset == 0:  # Workday only reports the total on the first page
            total = data.get("total") or 0
        posts = data.get("jobPostings") or []
        if not posts:
            break
        fresh = []
        for p in posts:
            if title and not title.search(p.get("title", "")):
                continue
            posted = _workday_age(p.get("postedOn", ""))
            kept = sink.add(p.get("title", ""), p.get("locationsText", ""), f"{base}/en-US/{site}{p.get('externalPath', '')}",
                            posted, "day", region=region, known_only=known_only)
            fresh.append(kept and posted >= recent)
        # Results are roughly newest-first; stop after three pages with nothing new enough (one page when this site
        # was read recently). Searches come back best-match first, with old and new mixed, so those are read to the end.
        old_pages = 0 if any(fresh) or text else old_pages + 1
        if old_pages >= (1 if recent else 3):
            break
        offset += 20
        time.sleep(1)  # Workday sites refuse rapid paging (429 "Security Check"), so page gently

def _workday_facet(facets: list, names) -> dict:
    """Find the country filter value (e.g. "India") in a Workday site's facet list."""
    for f in facets:
        for v in f.get("values") or []:
            if "facetParameter" in v:  # nested facet group
                found = _workday_facet([v], names)
                if found:
                    return found
            elif (v.get("descriptor") or "").strip() in names and "ountry" in f.get("facetParameter", "") + f.get("descriptor", ""):
                return {f["facetParameter"]: [v["id"]]}
    return {}


def oracle(f: dict, sink: Sink) -> None:
    api = f"https://{f['host']}/hcmRestApi/resources/latest/recruitingCEJobRequisitions"
    site = f.get("site") or f.get("site_number", "CX_1")
    with _client() as c:
        offset = 0
        while offset < MAX_PER_FEED * 3:  # global lists are long; the US filter drops most of them
            finder = f"findReqs;siteNumber={f.get('site_number', 'CX_1')},limit=25,offset={offset},sortBy=POSTING_DATES_DESC"
            d = c.get(api, params={"onlyData": "true", "expand": "requisitionList", "finder": finder}).json()
            item = (d.get("items") or [{}])[0]
            reqs = item.get("requisitionList") or []
            stop = False
            for p in reqs:
                loc = p.get("PrimaryLocation", "")
                if not sink.add(p.get("Title", ""), loc,
                                f"https://{f['host']}/hcmUI/CandidateExperience/en/sites/{site}/job/{p.get('Id')}",
                                _iso(p.get("PostedDate")), "day", p.get("ShortDescriptionStr", "")):
                    stop = True  # sorted newest first
                    break
            offset += 25
            if stop or not reqs or offset >= item.get("TotalJobsCount", 0) or all(sink.full(r) for r in sink.regions):
                break


def smartrecruiters(f: dict, sink: Sink) -> None:
    cid, offset = f["company"], 0
    with _client() as c:
        while offset < MAX_PER_FEED:
            d = c.get(f"https://api.smartrecruiters.com/v1/companies/{cid}/postings",
                      params={"limit": 100, "offset": offset}).json()
            items = d.get("content") or []
            for p in items:
                loc = p.get("location") or {}
                where = ", ".join(x for x in (loc.get("city"), loc.get("region"), loc.get("country", "").upper()) if x) \
                    or ("Remote" if loc.get("remote") else "")
                sink.add(p.get("name", ""), where, f"https://jobs.smartrecruiters.com/{cid}/{p.get('id')}", _iso(p.get("releasedDate")),
                         job_type=(p.get("typeOfEmployment") or {}).get("label", ""))
            offset += 100
            if offset >= d.get("totalFound", 0) or not items:
                break


def _plain(html_text: str, limit: int = 5000) -> str:
    """Job description HTML → plain text (Greenhouse sends it HTML-escaped)."""
    import html as _h
    text = re.sub(r"<[^>]+>", " ", _h.unescape(_h.unescape(html_text or "")))
    return re.sub(r"\s+", " ", text).strip()[:limit]


def greenhouse(f: dict, sink: Sink) -> None:
    with _client() as c:
        # content=true includes each job's description in the same request: used to spot
        # "no visa sponsorship" / "US citizens only" and "immediate start" wording
        d = c.get(f"https://boards-api.greenhouse.io/v1/boards/{f['board']}/jobs", params={"content": "true"})
        d.raise_for_status()
        for p in d.json().get("jobs") or []:
            sink.add(p.get("title", ""), (p.get("location") or {}).get("name", ""), p.get("absolute_url", ""),
                     _iso(p.get("first_published") or p.get("updated_at")), description=_plain(p.get("content", "")))


def lever(f: dict, sink: Sink) -> None:
    with _client() as c:
        d = c.get(f"https://api.lever.co/v0/postings/{f['company']}", params={"mode": "json"})
        d.raise_for_status()
        for p in d.json():
            cat = p.get("categories") or {}
            where = "; ".join(cat.get("allLocations") or [cat.get("location") or ""])
            created = p.get("createdAt")
            sink.add(p.get("text", ""), where, p.get("hostedUrl", ""), int(created / 1000) if created else None,
                     description=p.get("descriptionPlain", ""), job_type=cat.get("commitment", ""))


def ashby(f: dict, sink: Sink) -> None:
    with _client() as c:
        d = c.get(f"https://api.ashbyhq.com/posting-api/job-board/{f['board']}")
        d.raise_for_status()
        for p in d.json().get("jobs") or []:
            if p.get("isListed") is False:
                continue
            country = ((p.get("address") or {}).get("postalAddress") or {}).get("addressCountry", "")
            where = ", ".join(x for x in (p.get("location", ""), country) if x)
            sink.add(p.get("title", "").strip(), where, p.get("jobUrl", ""), _iso(p.get("publishedAt")),
                     description=p.get("descriptionPlain", ""), job_type=p.get("employmentType", ""))


def phenom(f: dict, sink: Sink) -> None:
    """Phenom career sites embed the search results as JSON in the page (10 per page)."""
    if f.get("keywords"):
        return _phenom_search(f, sink)
    with _client() as c:
        offset, total = 0, MAX_PER_FEED
        while offset < min(total, MAX_PER_FEED):
            html = c.get(f"https://{f['host']}/{f.get('locale', 'us/en')}/search-results", params={"from": offset, "s": 1}).text
            m = re.search(r"phApp\.ddo\s*=\s*(\{.*?\});\s*phApp", html, re.S)
            data = (json.loads(m.group(1)) if m else {}).get("eagerLoadRefineSearch") or {}
            total = data.get("totalHits") or 0
            posts = (data.get("data") or {}).get("jobs") or []
            if not posts:
                break
            for p in posts:
                where = p.get("cityStateCountry") or p.get("location") or ""
                url = p.get("applyUrl") or f"https://{f['host']}/{f.get('locale', 'us/en')}/job/{p.get('jobSeqNo', '')}"
                sink.add(p.get("title", ""), where, url, _iso(p.get("postedDate")), "day", p.get("descriptionTeaser", ""),
                         job_type=p.get("type", ""))
            offset += len(posts)
            time.sleep(0.3)


def _phenom_search(f: dict, sink: Sink) -> None:
    """Staffing agencies list thousands of jobs of every kind, so ask the site's own search for each keyword instead.
    f["ref"] is the site's Phenom id (phApp.refNum in the page source, e.g. TESYUS for TEKsystems)."""
    seen = set()
    with _client() as c:
        for kw in f["keywords"]:
            offset = 0
            while offset < f.get("max", 150):
                body = {"lang": "en_us", "deviceType": "desktop", "country": "us", "pageName": "search-results",
                        "ddoKey": "refineSearch", "sortBy": "Most recent", "subsearch": "", "from": offset, "jobs": True,
                        "counts": False, "all_fields": [], "size": 50, "clearAll": False, "jdsource": "facets",
                        "isSliderEnable": False, "pageId": "page20", "siteType": "external", "keywords": kw,
                        "global": True, "selected_fields": {}, "refNum": f["ref"]}
                d = c.post(f"https://{f['host']}/widgets", json=body).json().get("refineSearch") or {}
                posts = (d.get("data") or {}).get("jobs") or []
                for p in posts:
                    if p.get("jobSeqNo") in seen:
                        continue
                    seen.add(p.get("jobSeqNo"))
                    url = p.get("applyUrl") or f"https://{f['host']}/us/en/job/{p.get('jobSeqNo', '')}"
                    sink.add(p.get("title", ""), p.get("cityStateCountry") or p.get("location") or "", url,
                             _iso(p.get("postedDate")), "day", p.get("descriptionTeaser", ""), job_type=p.get("type", ""))
                offset += len(posts)
                if not posts or offset >= (d.get("totalHits") or 0):
                    break
                time.sleep(0.3)


def amazon(f: dict, sink: Sink) -> None:
    """amazon.jobs public search, one country at a time (country: ISO-3 code like IND or USA).
    categories (optional) limits it to job families such as software-development, so warehouse roles stay out."""
    with _client() as c:
        for category in f.get("categories") or [None]:
            offset = 0
            while offset < MAX_PER_FEED:
                params = {"normalized_country_code[]": f.get("country", "IND"), "result_limit": 100, "offset": offset,
                          "sort": "recent", "base_query": f.get("query", "")}
                if category:
                    params["category[]"] = category
                d = c.get("https://www.amazon.jobs/en/search.json", params=params).json()
                jobs = d.get("jobs") or []
                stop = False
                for p in jobs:
                    try:
                        posted = int(datetime.strptime(p.get("posted_date", ""), "%B %d, %Y").timestamp())
                    except ValueError:
                        posted = None
                    if not sink.add(p.get("title", ""), p.get("location", ""), "https://www.amazon.jobs" + p.get("job_path", ""),
                                    posted, "day", p.get("description_short", "")):
                        stop = True
                        break
                offset += 100
                if stop or not jobs or offset >= (d.get("hits") or 0):
                    break


def _get_json(c: httpx.Client, url: str, tries: int = 4, **kw):
    """GET that waits and retries when the site says "slow down" (HTTP 429) or sends a non-JSON page."""
    for attempt in range(tries):
        r = c.get(url, **kw)
        if r.status_code == 200:
            try:
                return r.json()
            except ValueError:
                pass
        time.sleep(6 * (attempt + 1))
    raise RuntimeError(f"{url.split('/')[2]} kept refusing requests (HTTP {r.status_code})")


def microsoft(f: dict, sink: Sink) -> None:
    """Microsoft careers search: 10 per page, newest first, strict rate limit (so go slowly)."""
    with _client() as c:
        for location in f.get("locations") or ["United States"]:
            start = 0
            while start < MAX_PER_FEED:
                d = _get_json(c, "https://apply.careers.microsoft.com/api/pcsx/search", params={
                    "domain": "microsoft.com", "query": "", "location": location, "start": start, "sort_by": "timestamp"})["data"]
                posts = d.get("positions") or []
                stop = False
                for p in posts:
                    where = "; ".join(", ".join(reversed(x.split(", "))) for x in (p.get("locations") or [])[:3])
                    if not sink.add(p.get("name", ""), where, "https://apply.careers.microsoft.com" + p.get("positionUrl", ""),
                                    p.get("postedTs")):
                        stop = True  # sorted newest first
                        break
                start += 10
                if stop or not posts or start >= (d.get("count") or 0):
                    break
                time.sleep(1.5)


def eightfold(f: dict, sink: Sink) -> None:
    """Eightfold-powered career sites (e.g. Netflix): {host, domain}."""
    with _client() as c:
        start = 0
        while start < MAX_PER_FEED:
            d = _get_json(c, f"https://{f['host']}/api/apply/v2/jobs",
                          params={"domain": f["domain"], "start": start, "num": 10, "sort_by": "new"})
            posts = d.get("positions") or []
            stop = False
            for p in posts:
                where = "; ".join(x.replace(",", ", ") for x in (p.get("locations") or [p.get("location", "")])[:3])
                # t_create is midnight UTC of the posting day, so it's a date, not a time
                if not sink.add(p.get("name", ""), where, p.get("canonicalPositionUrl", ""), p.get("t_create"), "day"):
                    stop = True
                    break
            start += len(posts)
            if stop or not posts or start >= (d.get("count") or 0):
                break
            time.sleep(0.4)


def tiktok(f: dict, sink: Sink) -> None:
    """TikTok / ByteDance careers. The site doesn't publish posting dates, so jobs are dated when first seen."""
    with _client() as c:
        offset = 0
        while offset < 3000 and not all(sink.full(r) for r in sink.regions):
            r = c.post("https://api.lifeattiktok.com/api/v1/public/supplier/search/job/posts",
                       json={"recruitment_id_list": [], "job_category_id_list": [], "subject_id_list": [],
                             "location_code_list": [], "keyword": "", "limit": 100, "offset": offset},
                       headers={"website-path": "tiktok", "accept-language": "en-US"})
            r.raise_for_status()
            posts = (r.json().get("data") or {}).get("job_post_list") or []
            if not posts:
                break
            for p in posts:
                parts, node = [], p.get("city_info")
                while node:
                    if node.get("en_name") and node["en_name"] not in parts:
                        parts.append(node["en_name"])
                    node = node.get("parent")
                sink.add(p.get("title", ""), ", ".join(parts), f"https://lifeattiktok.com/search/{p.get('id')}", None,
                         description=(p.get("requirement") or "")[:4000], known_only=True)
            offset += 100
            time.sleep(0.3)


def workable(f: dict, sink: Sink) -> None:
    with _client() as c:
        d = c.get(f"https://apply.workable.com/api/v1/widget/accounts/{f['account']}").json()
        for p in d.get("jobs") or []:
            where = ", ".join(x for x in (p.get("city"), p.get("state"), p.get("country")) if x) or \
                    ("Remote" if p.get("telecommuting") else "")
            exp = p.get("experience") or ""  # Workable's levels: Internship / Entry level / Associate / Mid-Senior level...
            sink.add(p.get("title", ""), where, p.get("url", ""), _iso(p.get("published_on") or p.get("created_at")), "day",
                     "No experience required" if exp in ("Internship", "Entry level") else "", job_type=p.get("employment_type", ""))


FETCHERS = {"workable": workable, "amazon": amazon, "microsoft": microsoft, "eightfold": eightfold, "tiktok": tiktok, "workday": workday, "oracle": oracle, "smartrecruiters": smartrecruiters, "greenhouse": greenhouse,
            "lever": lever, "ashby": ashby, "phenom": phenom}


# Career sites that hand over every open posting in one reply. For "evergreen" employers (trading firms, quant funds,
# AI labs), whose roles stay open for months, every posting still on the site is kept whatever its age: if the firm
# still lists it, it's still open. The page shows the real posted date.
ONE_SHOT = {"greenhouse", "lever", "ashby", "workable"}


def fetch(feeds: list[dict], owner: dict, max_age_days: int, regions=("us", "india", "other"), tech_only=False,
          roles: str | None = None, evergreen=False) -> list[dict]:
    """owner = {source_type, source_name, company}. Fetches every feed; one retry on timeouts.
    tech_only keeps IT / software / data roles; roles="finance" keeps those plus finance and investment roles."""
    only = TECH_ROLES if tech_only else FINANCE_ROLES if roles == "finance" else None
    cutoff = time.time() - max_age_days * 86400
    sink = Sink(owner, cutoff, regions, only)
    for feed in feeds:
        sink.cutoff = 0 if evergreen and feed["type"] in ONE_SHOT else cutoff
        fn = FETCHERS[feed["type"]]
        try:
            fn(feed, sink)
        except (httpx.TimeoutException, ValueError):  # slow, or a throttled/empty reply: wait and try once more
            time.sleep(10)
            fn(feed, sink)
    return sink.jobs
