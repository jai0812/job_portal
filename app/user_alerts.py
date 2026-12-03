# Job Portal · built by JAI SHARMA
"""Everyone's own job alerts (the admin's top-company alerts live in alerts.py).

A person saves up to 5 searches from the job list ("Data analyst · US · early career · has sponsored") and picks where
alerts go. Both channels are free:
- Telegram: the portal's own bot (the admin's, from alerts.json) messages them after they press Start in Telegram.
- ntfy: a private random topic they subscribe to in the free ntfy phone app; no account anywhere.

"As they come" sends one grouped message per check (every 10–30 minutes) with the new matches; "Daily summary"
collects them and sends one message at the hour they chose (US Eastern). A job is never sent to the same person twice.
"""
import json
import re
import secrets
import threading
import time
from datetime import datetime
from html import escape

import httpx

from . import alerts, db, geo
from .config import DATA_DIR

STATE = DATA_DIR / "user_alerts_state.json"
_lock = threading.Lock()
MAX_SEARCHES = 5
FRESH_HOURS = 48  # a job from a newly added list that was posted weeks ago isn't "new" for an alert
DEFAULTS = {"enabled": False, "channel": "", "telegram_chat_id": "", "ntfy_topic": "", "mode": "instant", "digest_hour": 8,
            "searches": [], "tg_code": ""}
SEARCH_KEYS = {"region": str, "cat": str, "level": str, "q": str, "h1b": str, "top": bool, "imm": bool, "fin": str}
REGIONS = {"us", "india", "canada", "other"}


def settings(user: dict) -> dict:
    try:
        saved = json.loads(user.get("alerts") or "{}")
    except ValueError:
        saved = {}
    cfg = {**DEFAULTS, **saved}
    if not cfg["ntfy_topic"]:
        cfg["ntfy_topic"] = "sj-" + secrets.token_urlsafe(12).replace("_", "").replace("-", "").lower()[:16]
    return cfg


def _store(user_id: int, cfg: dict) -> dict:
    clean = {k: cfg.get(k, v) for k, v in DEFAULTS.items()}
    db.update_user(user_id, alerts=json.dumps(clean))
    return clean


def clean_search(s: dict) -> dict:
    out = {k: (bool(s.get(k)) if t is bool else str(s.get(k) or "")[:80].strip()) for k, t in SEARCH_KEYS.items()}
    if out["region"] not in REGIONS:
        out["region"] = "us"
    out["name"] = str(s.get("name") or "").strip()[:60] or describe(out)
    return out


def describe(s: dict) -> str:
    """"Data · Early career · US · has sponsored" — a name for a search the person didn't name."""
    cats = {"swe": "Software", "data": "Data", "finance": "Finance", "hr": "HR", "it": "IT support", "pm": "Product",
            "design": "Design", "consulting": "Consulting", "marketing": "Marketing", "ops": "Operations"}
    levels = {"internship": "Internships", "early_career": "Early career", "experienced": "Experienced"}
    parts = [f'"{s["q"]}"' if s.get("q") else "", cats.get(s.get("cat"), s.get("cat") or ""), levels.get(s.get("level"), ""),
             {"us": "US", "india": "India", "canada": "Canada", "other": "Other countries"}[s.get("region") or "us"],
             "has sponsored" if s.get("h1b") in ("sponsor", "yes") else "", "top companies" if s.get("top") else "",
             "starts now" if s.get("imm") else ""]
    return " · ".join(p for p in parts if p) or "All new jobs"


def save(user: dict, body: dict) -> dict:
    cfg = settings(user)
    if "searches" in body:
        cfg["searches"] = [clean_search(s) for s in (body.get("searches") or [])][:MAX_SEARCHES]
    if body.get("mode") in ("instant", "daily"):
        cfg["mode"] = body["mode"]
    if "digest_hour" in body:
        cfg["digest_hour"] = max(5, min(22, int(body.get("digest_hour") or 8)))
    if body.get("channel") in ("telegram", "ntfy", ""):
        cfg["channel"] = body["channel"]
    if "enabled" in body:
        cfg["enabled"] = bool(body["enabled"]) and bool(cfg["searches"])
    return public(_store(user["id"], cfg))


def add_search(user: dict, search: dict) -> dict:
    cfg = settings(user)
    s = clean_search(search)
    key = lambda x: tuple(x.get(k) for k in SEARCH_KEYS)
    if any(key(x) == key(s) for x in cfg["searches"]):
        return public(cfg)
    if len(cfg["searches"]) >= MAX_SEARCHES:
        raise ValueError(f"You can save up to {MAX_SEARCHES} alert searches. Remove one first.")
    cfg["searches"].append(s)
    cfg["enabled"] = True
    return public(_store(user["id"], cfg))


def public(cfg: dict) -> dict:
    """What the page may see: no Telegram chat id, and whether each channel is ready."""
    bot = _bot_name()
    return {"enabled": cfg["enabled"], "channel": cfg["channel"], "mode": cfg["mode"], "digest_hour": cfg["digest_hour"],
            "searches": cfg["searches"], "max": MAX_SEARCHES, "telegram_ready": bool(cfg["telegram_chat_id"]),
            "telegram_available": bool(bot), "ntfy_topic": cfg["ntfy_topic"], "ntfy_url": f"https://ntfy.sh/{cfg['ntfy_topic']}"}


# ---------------------------------------------------------------- Telegram: the portal's bot, connected per person

_bot = {"name": "", "at": 0.0}


def _token() -> str:
    return (alerts.load().get("telegram_token") or "").strip()


def _bot_name() -> str:
    tok = _token()
    if not tok:
        return ""
    if _bot["name"] and time.time() - _bot["at"] < 6 * 3600:
        return _bot["name"]
    try:
        r = httpx.get(f"https://api.telegram.org/bot{tok}/getMe", timeout=10).json()
        _bot.update(name=r["result"]["username"] if r.get("ok") else "", at=time.time())
    except Exception:
        pass
    return _bot["name"]


def telegram_link(user: dict) -> dict:
    """A t.me link that opens the bot with a one-time code; pressing Start there sends "/start <code>"."""
    name = _bot_name()
    if not name:
        raise ValueError("Telegram alerts aren't set up on this portal yet.")
    cfg = settings(user)
    cfg["tg_code"] = secrets.token_hex(6)
    _store(user["id"], cfg)
    return {"url": f"https://t.me/{name}?start={cfg['tg_code']}", "bot": name}


def telegram_check(user: dict) -> dict:
    cfg = settings(user)
    if not cfg["tg_code"]:
        raise ValueError("Press Connect Telegram first.")
    r = httpx.get(f"https://api.telegram.org/bot{_token()}/getUpdates", timeout=20).json()
    for u in reversed(r.get("result") or []):
        m = u.get("message") or {}
        if (m.get("text") or "").strip() == f"/start {cfg['tg_code']}":
            cfg.update(telegram_chat_id=str(m["chat"]["id"]), channel="telegram", tg_code="")
            _store(user["id"], cfg)
            _send(cfg, "✅ Job alerts connected", "New jobs that match your saved searches will arrive here.")
            return public(cfg)
    raise ValueError("Not found yet. In Telegram, press Start (or send the message it shows), then try again.")


# ---------------------------------------------------------------- sending

def _send(cfg: dict, title: str, message: str, click: str = "") -> bool:
    try:
        if cfg["channel"] == "telegram" and cfg["telegram_chat_id"]:
            text = f"<b>{escape(title)}</b>\n{escape(message)}" + (f'\n<a href="{escape(click, quote=True)}">Open the portal ↗</a>' if click else "")
            r = httpx.post(f"https://api.telegram.org/bot{_token()}/sendMessage", timeout=20,
                           json={"chat_id": cfg["telegram_chat_id"], "text": text[:4000], "parse_mode": "HTML",
                                 "disable_web_page_preview": True})
            return r.status_code == 200
        if cfg["channel"] == "ntfy" and cfg["ntfy_topic"]:
            body = {"topic": cfg["ntfy_topic"], "title": title[:250], "message": message[:3500], "tags": ["briefcase"]}
            if click:
                body["click"] = click
            return httpx.post("https://ntfy.sh", json=body, timeout=20).status_code < 300
    except Exception:
        return False
    return False


def test(user: dict) -> dict:
    cfg = settings(user)
    if not cfg["channel"]:
        raise ValueError("Pick Telegram or the ntfy app first.")
    if not _send(cfg, "🔔 Test alert", "This is how new matching jobs will reach you.", _portal_url()):
        raise ValueError("Couldn't send. If you use ntfy, check the topic in the app matches exactly.")
    return {"sent": True}


def _portal_url() -> str:
    return (alerts.load().get("portal_url") or "https://jobs.sharmajai.com/").split("#")[0]


# ---------------------------------------------------------------- matching new jobs to everyone's searches

def _match(j: dict, s: dict, approvals) -> bool:
    if s["region"] not in (j.get("_regions") or []):
        return False
    cats = (j.get("categories") or "").split(",")
    if s["cat"] and s["cat"] not in cats:
        return False
    if s["level"] and j.get("level") != s["level"]:
        return False
    if s["top"] and not j.get("top_company"):
        return False
    if s["imm"] and not j.get("immediate"):
        return False
    if s["region"] == "us" and s["h1b"]:
        if j.get("h1b") in ("no", "citizen"):
            return False
        if s["h1b"] == "yes" and j.get("h1b") != "yes":
            return False
        if s["h1b"] == "sponsor" and not (j.get("h1b") in ("yes", "likely") or approvals(j)):
            return False
    if s["q"]:
        hay = f"{j.get('company')} {j.get('title')} {j.get('location')}".lower()
        if not all(w in hay for w in s["q"].lower().split()):
            return False
    return True


def _state() -> dict:
    try:
        return json.loads(STATE.read_text())
    except (OSError, ValueError):
        return {}


def _line(j: dict) -> str:
    title = re.sub(r"\s+", " ", j.get("title") or "")[:80]
    return f"• {j.get('company')}: {title} ({(j.get('location') or '')[:40]})"


def on_new(jobs: list[dict]) -> None:
    """New jobs from a refresh: send or queue each person's matches. Runs in the refresh thread; network errors are swallowed."""
    people = [(u, settings(u)) for u in db.all_users().values() if u.get("active") and u.get("alerts")]
    people = [(u, c) for u, c in people if c["enabled"] and c["channel"] and c["searches"]]
    if not people or not jobs:
        return
    now = time.time()
    fresh = []
    for j in jobs:
        if j.get("posted_at") and j["posted_at"] < now - FRESH_HOURS * 3600:
            continue
        fresh.append({**j, "_regions": geo.regions(j.get("location") or "")})
    cache: dict[str, int] = {}

    def approvals(j):
        c = j.get("company") or ""
        if c not in cache:
            cache[c] = alerts._approvals(c)
        return cache[c]

    with _lock:
        st = _state()
        outgoing = []
        for u, cfg in people:
            mine = st.setdefault(str(u["id"]), {"sent": [], "queue": [], "digest_day": ""})
            seen = set(mine["sent"])
            hits = []
            for j in fresh:
                if j["id"] in seen:
                    continue
                s = next((s for s in cfg["searches"] if _match(j, s, approvals)), None)
                if s:
                    seen.add(j["id"])
                    hits.append({"id": j["id"], "line": _line(j), "search": s["name"]})
            if not hits:
                continue
            mine["sent"] = (mine["sent"] + [h["id"] for h in hits])[-3000:]
            if cfg["mode"] == "daily":
                mine["queue"] = (mine["queue"] + hits)[-200:]
            else:
                outgoing.append((cfg, hits))
        STATE.write_text(json.dumps(st))
    for cfg, hits in outgoing:
        title = f"🆕 {len(hits)} new job{'s' if len(hits) > 1 else ''} for {hits[0]['search']}" if len({h['search'] for h in hits}) == 1 \
            else f"🆕 {len(hits)} new jobs for your saved searches"
        body = "\n".join(h["line"] for h in hits[:8]) + (f"\n+{len(hits) - 8} more" if len(hits) > 8 else "")
        _send(cfg, title, body, _portal_url())


def tick() -> None:
    """Every few minutes: send the daily summaries that are due (hour in US Eastern, like the rest of the portal)."""
    from .patterns import TZ
    now = datetime.now(TZ)
    today = now.strftime("%Y-%m-%d")
    users = db.all_users()
    due = []
    with _lock:
        st = _state()
        for uid, mine in st.items():
            u = users.get(int(uid))
            if not u or not mine.get("queue") or mine.get("digest_day") == today:
                continue
            cfg = settings(u)
            if cfg["enabled"] and cfg["mode"] == "daily" and now.hour >= int(cfg["digest_hour"]):
                due.append((cfg, mine["queue"]))
                mine["queue"], mine["digest_day"] = [], today
        if due:
            STATE.write_text(json.dumps(st))
    for cfg, hits in due:
        body = "\n".join(h["line"] for h in hits[:15]) + (f"\n+{len(hits) - 15} more on the portal" if len(hits) > 15 else "")
        _send(cfg, f"☀️ {len(hits)} new job{'s' if len(hits) > 1 else ''} since yesterday", body, _portal_url())
