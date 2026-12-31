# Job Portal · built by JAI SHARMA
"""SQLite storage: jobs (shared by everyone), user accounts, and each user's own marks (status, notes)."""
import json
import sqlite3
import threading
import time
from contextlib import contextmanager

from .config import DB_PATH, env

SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
    id           TEXT PRIMARY KEY,
    source_type  TEXT,           -- github | apify | university | manual
    source_name  TEXT,           -- the list the posted date came from
    sources      TEXT,           -- every list this job appeared on, "|"-separated
    company      TEXT,
    title        TEXT,
    location     TEXT,
    url          TEXT,
    posted_at    INTEGER,        -- unix seconds
    posted_precision TEXT DEFAULT 'exact',  -- exact | hour | day (some lists only say "today" / "3d")
    first_seen   INTEGER,
    categories   TEXT,           -- comma list: swe,finance,data
    level        TEXT,           -- internship | early_career | experienced | unspecified
    h1b          TEXT,           -- yes | likely | no | citizen | unknown
    cap_exempt   INTEGER DEFAULT 0,
    top_company  INTEGER DEFAULT 0,
    salary       TEXT,
    description  TEXT,
    status       TEXT DEFAULT 'new',   -- new | saved | waiting | declined | applied | interviewing | offer | rejected | hidden
    applied_at   INTEGER,              -- when you marked it applied (for analytics)
    notes        TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_jobs_posted ON jobs(posted_at);
CREATE TABLE IF NOT EXISTS fetch_log (
    source TEXT PRIMARY KEY, last_run INTEGER, count INTEGER, error TEXT
);
CREATE TABLE IF NOT EXISTS users (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    username    TEXT NOT NULL UNIQUE COLLATE NOCASE,
    pw_hash     TEXT NOT NULL DEFAULT '',
    role        TEXT NOT NULL DEFAULT 'user',   -- admin | user
    active      INTEGER NOT NULL DEFAULT 1,
    sv          INTEGER NOT NULL DEFAULT 1,      -- session version: bumped to sign this user out everywhere
    created_at  INTEGER,
    last_login  INTEGER,
    profile     TEXT,                            -- quick-copy bar (links, snippets), JSON
    email       TEXT,                            -- optional: can sign in with this instead of the username
    features    TEXT NOT NULL DEFAULT '',        -- extras the admin switched on for this person, comma-separated: citizen
    welcome     TEXT NOT NULL DEFAULT '',        -- a note from the admin, shown once after each sign-in
    welcome_big INTEGER NOT NULL DEFAULT 0,      -- 1 = show the note big, in the centre, every time the page opens
    google_sub  TEXT,                            -- the Google account this person signs in with (Sign in with Google)
    alerts      TEXT NOT NULL DEFAULT '',        -- this person's own job alerts: saved searches + where to send them, JSON
    streak      TEXT NOT NULL DEFAULT '',        -- days in a row they opened the portal, JSON {last, streak, best, days}
    companies   TEXT NOT NULL DEFAULT ''         -- their own company list (starred on /companies), JSON list of directory ids
);
-- Each user's own status / notes per job (the jobs table's status columns are from before accounts existed).
CREATE TABLE IF NOT EXISTS marks (
    user_id     INTEGER NOT NULL,
    job_id      TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'new',
    notes       TEXT NOT NULL DEFAULT '',
    applied_at  INTEGER,
    updated_at  INTEGER,
    PRIMARY KEY (user_id, job_id)
);
CREATE INDEX IF NOT EXISTS idx_marks_job ON marks(job_id);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
"""

# Fields a re-fetch may overwrite; status and notes are yours and are never overwritten.
UPDATABLE = ["source_type", "source_name", "company", "title", "location", "url", "posted_at", "posted_precision",
             "categories", "level", "h1b", "cap_exempt", "top_company", "salary", "description", "job_type"]
NEW_COLUMNS = {"posted_precision": "TEXT DEFAULT 'exact'", "sources": "TEXT", "applied_at": "INTEGER",
               "job_type": "TEXT DEFAULT ''",
               "seen_at": "INTEGER"}  # seen_at: when an employer's own site last listed the job  # job_type: contract | part_time | temp, as the career site labels it
STATUSES = ("new", "saved", "waiting", "declined", "applied", "interviewing", "offer", "rejected", "hidden")
APPLIED_STAGES = ("applied", "interviewing", "offer", "rejected")


# SQLite allows one writer at a time. Many fetch threads write at once (full refresh, fast lane, people marking jobs),
# so writes take turns on this lock instead of racing for SQLite's: on a slow server that race ended in
# "database is locked". Reads don't need it (WAL lets them run alongside a write).
WRITE_LOCK = threading.RLock()


def oom_first() -> None:
    """Called by the short-lived helper processes (job-list build, startup scan): if the server ever runs out of
    memory, Linux stops the helper instead of the website. The next refresh simply redoes that work."""
    try:
        with open("/proc/self/oom_score_adj", "w") as f:
            f.write("800")
    except OSError:
        pass  # not Linux


@contextmanager
def conn():
    c = sqlite3.connect(DB_PATH, timeout=60)  # refresh, fast lane and page loads overlap: wait instead of "database is locked"
    c.execute("PRAGMA journal_mode=WAL")
    c.row_factory = sqlite3.Row
    try:
        yield c
        c.commit()
    finally:
        c.close()


def init() -> None:
    with conn() as c:
        c.executescript(SCHEMA)
        have = {r["name"] for r in c.execute("PRAGMA table_info(jobs)")}
        for col, decl in NEW_COLUMNS.items():  # upgrade databases created by older versions
            if col not in have:
                c.execute(f"ALTER TABLE jobs ADD COLUMN {col} {decl}")
        c.execute("UPDATE jobs SET sources = source_name WHERE sources IS NULL")
        c.execute("UPDATE jobs SET applied_at = first_seen WHERE applied_at IS NULL AND status IN ('applied','interviewing','offer','rejected')")
        user_cols = {r["name"] for r in c.execute("PRAGMA table_info(users)")}
        for col, decl in (("email", "TEXT"), ("features", "TEXT NOT NULL DEFAULT ''"), ("welcome", "TEXT NOT NULL DEFAULT ''"),
                          ("welcome_big", "INTEGER NOT NULL DEFAULT 0"), ("google_sub", "TEXT"),
                          ("alerts", "TEXT NOT NULL DEFAULT ''"), ("streak", "TEXT NOT NULL DEFAULT ''"),
                          ("companies", "TEXT NOT NULL DEFAULT ''")):
            if col not in user_cols:
                c.execute(f"ALTER TABLE users ADD COLUMN {col} {decl}")
        done = {r[0] for r in c.execute("SELECT key FROM meta")}
        # Accounts: the first admin comes from the single password the portal had before accounts existed.
        if not c.execute("SELECT 1 FROM users WHERE role='admin'").fetchone():
            c.execute("INSERT INTO users (username, pw_hash, role, created_at) VALUES (?,?,'admin',?)",
                      (env("PORTAL_ADMIN_USER", "jai"), env("PORTAL_PASSWORD_HASH"), int(time.time())))
        admin = c.execute("SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1").fetchone()[0]
        if "marks_from_jobs" not in done:  # your applied / waiting / declined jobs and notes become the admin's
            c.execute("INSERT OR IGNORE INTO marks SELECT ?, id, status, COALESCE(notes,''), applied_at, ? FROM jobs "
                      "WHERE status != 'new' OR COALESCE(notes,'') != ''", (admin, int(time.time())))
            c.execute("INSERT INTO meta VALUES ('marks_from_jobs', '1')")
        if "hr_tag_v1" not in done:  # tag existing HR / recruiting titles with the new "hr" category
            from .classify import HR_TITLE
            rows = c.execute("SELECT id, title, categories FROM jobs WHERE categories NOT LIKE '%hr%'").fetchall()
            tagged = [(",".join(sorted((set(r[2].split(",")) - {"other"}) | {"hr"})), r[0])
                      for r in rows if HR_TITLE.search(r[1] or "")]
            c.executemany("UPDATE jobs SET categories=? WHERE id=?", tagged)
            c.execute("INSERT INTO meta VALUES ('hr_tag_v1', '1')")
        if "it_tag_v1" not in done:  # tag existing help desk / desktop support / IT technician titles "it"
            from .classify import IT_SUPPORT
            rows = c.execute("SELECT id, title, categories FROM jobs WHERE categories NOT LIKE '%it%'").fetchall()
            tagged = [(",".join(sorted((set(r[2].split(",")) - {"other"}) | {"it"})), r[0])
                      for r in rows if IT_SUPPORT.search(r[1] or "")]
            c.executemany("UPDATE jobs SET categories=? WHERE id=?", tagged)
            c.execute("INSERT INTO meta VALUES ('it_tag_v1', '1')")
    _users_changed()


# When the same job is on several lists, the date (and the source credited with it) comes from the list
# with the most precise timestamp; among equally precise ones, the earliest date wins.
_RANK = "(CASE {t}.posted_precision WHEN 'exact' THEN 0 WHEN 'hour' THEN 1 ELSE 2 END)"
_TAKE_NEW = (f"(jobs.posted_at IS NULL OR (excluded.posted_at IS NOT NULL AND ({_RANK.format(t='excluded')} < {_RANK.format(t='jobs')}"
             f" OR ({_RANK.format(t='excluded')} = {_RANK.format(t='jobs')} AND excluded.posted_at < jobs.posted_at))))")


def upsert_jobs(jobs: list[dict]) -> list[dict]:
    """Insert or update jobs. Returns the jobs that weren't in the database before (used for alerts)."""
    now = int(time.time())
    if not jobs:
        return []
    cols = ["id", "first_seen", "sources", "seen_at"] + UPDATABLE
    placeholders = ",".join("?" for _ in cols)

    def rule(f):
        if f in ("description", "salary", "job_type"):  # keep a real value if a later source doesn't have one
            return f"{f}=COALESCE(NULLIF(excluded.{f}, ''), jobs.{f})"
        if f in ("posted_at", "posted_precision", "source_type", "source_name"):
            return f"{f}=CASE WHEN {_TAKE_NEW} THEN excluded.{f} ELSE jobs.{f} END"
        if f == "h1b":  # a known answer beats "unknown"/"likely" from a source with less info
            return f"{f}=CASE WHEN excluded.{f} IN ('unknown','likely') AND jobs.{f} IN ('yes','no','citizen') THEN jobs.{f} ELSE excluded.{f} END"
        return f"{f}=excluded.{f}"
    updates = ",".join(rule(f) for f in UPDATABLE) + (
        ",sources=CASE WHEN instr('|' || COALESCE(jobs.sources, '') || '|', '|' || excluded.source_name || '|') > 0"
        " THEN jobs.sources ELSE COALESCE(jobs.sources || '|', '') || excluded.source_name END"
        ",seen_at=COALESCE(excluded.seen_at, jobs.seen_at)")
    sql = f"INSERT INTO jobs ({','.join(cols)}) VALUES ({placeholders}) ON CONFLICT(id) DO UPDATE SET {updates}"
    ids = list({j["id"] for j in jobs})
    existing = set()
    with conn() as c:
        for i in range(0, len(ids), 500):
            chunk = ids[i:i + 500]
            existing |= {r[0] for r in c.execute(f"SELECT id FROM jobs WHERE id IN ({','.join('?' * len(chunk))})", chunk)}
    # seen_at: an employer's own site listed it just now (other sources keep old postings around, so only these count)
    rows = [[j["id"], now, j["source_name"], now if j.get("source_type") == "company" else None]
            + [j.get(f) for f in UPDATABLE] for j in jobs]
    for i in range(0, len(rows), 300):  # short write transactions, one at a time
        with WRITE_LOCK, conn() as c:
            c.executemany(sql, rows[i:i + 300])
    seen, new = set(), []
    for j in jobs:
        if j["id"] not in existing and j["id"] not in seen:
            seen.add(j["id"])
            new.append(j)
    return new


def described_urls(prefix: str) -> set[str]:
    """Job links starting with `prefix` that already have their description stored (so it isn't fetched twice)."""
    with conn() as c:
        return {r[0] for r in c.execute("SELECT url FROM jobs WHERE url LIKE ? AND description != ''", (prefix + "%",))}


def log_fetch(source: str, count: int, error: str = "") -> None:
    with WRITE_LOCK, conn() as c:
        c.execute("INSERT OR REPLACE INTO fetch_log VALUES (?,?,?,?)", (source, int(time.time()), count, error))


def prune_fetch_log(days: int) -> None:
    with WRITE_LOCK, conn() as c:
        c.execute("DELETE FROM fetch_log WHERE last_run < ?", (int(time.time()) - days * 86400,))


def fetch_log() -> list[dict]:
    with conn() as c:
        return [dict(r) for r in c.execute("SELECT * FROM fetch_log ORDER BY source")]


# A job is listed while it is recent, or while the employer's own site still lists it (seen in the last 3 days:
# trading firms and AI labs keep roles open for months), or when someone has saved or applied to it.
_LISTED = ("COALESCE(posted_at, first_seen) >= ? OR seen_at >= ? "
           "OR id IN (SELECT job_id FROM marks WHERE status NOT IN ('new', 'hidden'))")  # the jobs the lists show


def iter_jobs(max_age_days: int):
    """Recent jobs, plus every job anyone has saved or applied to, however old: one row at a time, so the full
    descriptions of ~130k jobs are never all in memory together (the server has 1 GB)."""
    cutoff = int(time.time()) - max_age_days * 86400
    with conn() as c:
        for r in c.execute(f"SELECT * FROM jobs WHERE {_LISTED} ORDER BY COALESCE(posted_at, first_seen) DESC", (cutoff, int(time.time()) - 3 * 86400)):
            yield dict(r)


def iter_job_names(max_age_days: int):
    """(source_type, company, title, location) of the same jobs as iter_jobs: cheap, as these columns come
    before the description in each row, so SQLite never reads the descriptions."""
    cutoff = int(time.time()) - max_age_days * 86400
    with conn() as c:
        yield from c.execute(f"SELECT source_type, company, title, location FROM jobs WHERE {_LISTED}", (cutoff, int(time.time()) - 3 * 86400))


def iter_job_links(max_age_days: int):
    """(source_type, company, title, location, id, url, first_seen, sources, has description) of the same jobs."""
    cutoff = int(time.time()) - max_age_days * 86400
    with conn() as c:
        yield from c.execute(
            "SELECT source_type, company, title, location, id, url, first_seen, COALESCE(sources, source_name), "
            f"COALESCE(description, '') != '' FROM jobs WHERE {_LISTED}", (cutoff, int(time.time()) - 3 * 86400))


def list_jobs(max_age_days: int) -> list[dict]:
    return list(iter_jobs(max_age_days))


# ---------------------------------------------------------------- each user's marks (status, notes)

def marks(user_id: int) -> dict:
    """{job id: [status, notes, applied_at]} for every job this user has touched."""
    with conn() as c:
        return {r[0]: [r[1], r[2], r[3]] for r in c.execute(
            "SELECT job_id, status, notes, applied_at FROM marks WHERE user_id=?", (user_id,))}


def decision_counts(user_id: int) -> dict:
    with conn() as c:
        return {r[0]: r[1] for r in c.execute(
            "SELECT status, COUNT(*) FROM marks WHERE user_id=? AND status IN ('waiting','declined') GROUP BY status", (user_id,))}


def applied_jobs(user_id: int) -> list[dict]:
    with conn() as c:
        rows = c.execute(f"SELECT j.*, m.status AS m_status, m.notes AS m_notes, m.applied_at AS m_applied FROM marks m "
                         f"JOIN jobs j ON j.id = m.job_id WHERE m.user_id=? AND m.status IN {APPLIED_STAGES} "
                         f"ORDER BY m.applied_at DESC", (user_id,))
        out = []
        for r in rows:
            d = dict(r)
            d["status"], d["notes"], d["applied_at"] = d.pop("m_status"), d.pop("m_notes"), d.pop("m_applied")
            out.append(d)
        return out


def get_job(job_id: str) -> dict | None:
    with conn() as c:
        r = c.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
        return dict(r) if r else None


def set_status(user_id: int, job_id: str, status: str, notes: str | None = None) -> dict | None:
    """Moving into any applied stage stamps applied_at once; moving back to new/saved clears it."""
    now = int(time.time())
    with WRITE_LOCK, conn() as c:
        if not c.execute("SELECT 1 FROM jobs WHERE id=?", (job_id,)).fetchone():
            return None
        old = c.execute("SELECT notes, applied_at FROM marks WHERE user_id=? AND job_id=?", (user_id, job_id)).fetchone()
        note = notes if notes is not None else (old[0] if old else "")
        applied = ((old[1] if old else None) or now) if status in APPLIED_STAGES else None
        if status == "new" and not note:
            c.execute("DELETE FROM marks WHERE user_id=? AND job_id=?", (user_id, job_id))
        else:
            c.execute("INSERT OR REPLACE INTO marks VALUES (?,?,?,?,?,?)", (user_id, job_id, status, note, applied, now))
        return {"status": status, "applied_at": applied, "notes": note}


# ---------------------------------------------------------------- user accounts

_users: dict | None = None  # id -> user, cached: read on every request, changed rarely
_users_lock = threading.Lock()


def _users_changed() -> None:
    global _users
    with _users_lock:
        _users = None


def all_users() -> dict[int, dict]:
    global _users
    with _users_lock:
        if _users is None:
            with conn() as c:
                _users = {r["id"]: dict(r) for r in c.execute("SELECT * FROM users")}
        return _users


def user_by_name(username: str) -> dict | None:
    """By username or email, ignoring case."""
    name = (username or "").strip().lower()
    return next((u for u in all_users().values() if name in (u["username"].lower(), (u.get("email") or "").lower())), None)


def admin_user() -> dict:
    return min((u for u in all_users().values() if u["role"] == "admin"), key=lambda u: u["id"])


def user_by_google(sub: str) -> dict | None:
    return next((u for u in all_users().values() if sub and u.get("google_sub") == sub), None)


def create_user(username: str, pw_hash: str, role: str = "user", email: str = "") -> int:
    with conn() as c:
        cur = c.execute("INSERT INTO users (username, pw_hash, role, created_at, email) VALUES (?,?,?,?,?)",
                        (username.strip(), pw_hash, role, int(time.time()), email.strip().lower() or None))
    _users_changed()
    return cur.lastrowid


def update_user(user_id: int, **fields) -> None:
    """pw_hash / active changes also sign the user out everywhere (sv + 1)."""
    allowed = {k: v for k, v in fields.items() if k in ("pw_hash", "active", "last_login", "profile", "features", "welcome", "welcome_big", "google_sub", "alerts", "streak", "companies")}
    if not allowed:
        return
    bump = ", sv = sv + 1" if {"pw_hash", "active"} & allowed.keys() else ""
    with conn() as c:
        c.execute(f"UPDATE users SET {', '.join(f'{k}=?' for k in allowed)}{bump} WHERE id=?", [*allowed.values(), user_id])
    _users_changed()


def delete_user(user_id: int) -> None:
    with conn() as c:
        c.execute("DELETE FROM marks WHERE user_id=?", (user_id,))
        c.execute("DELETE FROM users WHERE id=? AND role != 'admin'", (user_id,))
    _users_changed()


def user_stats() -> dict[int, dict]:
    """Applied count and last activity per user, for the admin's Users page."""
    with conn() as c:
        return {r[0]: {"applied": r[1], "last_active": r[2]} for r in c.execute(
            f"SELECT user_id, SUM(status IN {APPLIED_STAGES}), MAX(updated_at) FROM marks GROUP BY user_id")}


def applied_since(since: int, active_since: int) -> dict[int, int]:
    """Applications per person since `since`, for everyone who applied to anything since `active_since`
    (people who stopped looking would make everyone else look better than they are)."""
    with conn() as c:
        return {r[0]: r[1] for r in c.execute(
            f"SELECT user_id, SUM(applied_at >= ?) FROM marks WHERE status IN {APPLIED_STAGES} AND applied_at >= ? "
            "GROUP BY user_id", (since, active_since))}


def get_profile(user_id: int) -> dict | None:
    raw = (all_users().get(user_id) or {}).get("profile")
    return json.loads(raw) if raw else None
