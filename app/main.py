# ===== JAI SHARMA watermark =====
#   ,,,,,,,    ,,,    ,,,,,,         ,,,,,   ,,   ,,    ,,,    ,,,,,,   ,,   ,,    ,,,
#       ,,    ,, ,,     ,,          ,,   ,,  ,,   ,,   ,, ,,   ,,   ,,  ,,, ,,,   ,, ,,
#       ,,   ,,   ,,    ,,          ,,       ,,   ,,  ,,   ,,  ,,   ,,  ,,,,,,,  ,,   ,,
#       ,,   ,,   ,,    ,,           ,,,,,   ,,,,,,,  ,,   ,,  ,,,,,,   ,, , ,,  ,,   ,,
#       ,,   ,,,,,,,    ,,               ,,  ,,   ,,  ,,,,,,,  ,, ,,    ,,   ,,  ,,,,,,,
#   ,,  ,,   ,,   ,,    ,,          ,,   ,,  ,,   ,,  ,,   ,,  ,,  ,,   ,,   ,,  ,,   ,,
#    ,,,,    ,,   ,,  ,,,,,,         ,,,,,   ,,   ,,  ,,   ,,  ,,   ,,  ,,   ,,  ,,   ,,
#
#                                                    J       A
#                       IS                           HA     RM
#                     AJAISH                         ARMAJAISHAR
#                   MAJAISHARM                      AJAI00SHARMAJAI
#                 SHARMAJAISHARM                   AJAISHARMAJAISHARMAJ
#               AISHARMAJAISHARMAJ                AISHARMAJAISHARMAJAISHAR
#             MAJAISHARMAJAISHARMAJA             ISHARMAJAISHARMA  JA  IS H
#           ARMAJAISHARMAJAISHARMAJAIS          HARMAJAISHAR   MA  JA
#         ISHARMAJAISHARMAJAISHARMAJAISH       ARMAJAISHAR
#             MAJAISHARMAJAISHARMAJAISHARM    AJAISHARMA
#    J           AISHARMAJAISHARMAJAISHARMAJAISHARM
#    AJ        AISHARMAJAISHARMAJAISHARMAJAISHARMA
#    JAI     SHARMAJAISHARMAJAISHARMAJAISHARMAJA
#     ISHA  RMAJAISHARMAJAISHARMAJAISHARMAJAISH
#      ARMAJAISHARMAJAISHARMAJAISHARMAJAISHAR
#        MAJAISHARMAJAISHARMAJAISHARMAJAISH
#           ARMAJAISHAR  MAJAISHA   RMAJAISH
#                        ARMAJ      AISHA
#                        RMAJAI     SHARMA
#                       JAI SHAR   MAJ AISH
#
#               ~ built by JAI SHARMA ~
# ==============================
"""Job Portal: jobs dashboard and analytics. Run with ./run.sh"""
import datetime
import gzip
import json
import re
import subprocess
import sys
import threading
import time
from urllib.parse import parse_qsl, urlsplit

import httpx
from fastapi import Body, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

from . import alerts, auth, citizen, classify, db, directory, finance, geo, google_login, h1b, patterns, readme, refresh, startups, user_alerts
from .config import DATA_DIR, ROOT, env, load_more_companies, load_sources, load_universities, save_sources

app = FastAPI(title="Job Portal", docs_url=None, redoc_url=None, openapi_url=None)
db.init()

# ---------------------------------------------------------------- security

LOCAL_HOSTS = ("127.0.0.1", "localhost", "::1")
if env("PORTAL_HOST", "127.0.0.1") not in LOCAL_HOSTS and not auth.enabled():
    raise SystemExit("Refusing to start: PORTAL_HOST makes the portal reachable from other computers, but no password "
                     "is set. Run  .venv/bin/python scripts/set_password.py  first.")
if auth.enabled() and len(env("SESSION_SECRET")) < 32:
    raise SystemExit("A password is set but SESSION_SECRET is missing. Run scripts/set_password.py again.")


def me(request: Request) -> dict:
    return request.state.user

# What a visitor who isn't signed in may use. Pages and their files (home, docs, the job list, the sign-in page) are
# public; of the API only these. A guest's job list has no apply links (see _build_jobs).
GUEST_API = {("GET", "/api/status"), ("GET", "/api/jobs"), ("GET", "/api/patterns"), ("GET", "/api/public/board"),
             ("GET", "/api/directory"),
             ("GET", "/api/auth/options"), ("POST", "/api/login"), ("POST", "/api/signup")}
CACHED = ("/fonts/", "/img/")  # fonts and documentation pictures don't change: let browsers keep them for a month
HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
                               "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    "Cache-Control": "no-store",
}


def _client_ip(request: Request) -> str:
    if env("TRUST_PROXY") == "1":  # behind Caddy / Cloudflare / a hosting platform's proxy
        forwarded = request.headers.get("cf-connecting-ip") or request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        if forwarded:
            return forwarded
    return request.client.host if request.client else "?"


def _is_https(request: Request) -> bool:
    return request.url.scheme == "https" or (env("TRUST_PROXY") == "1" and request.headers.get("x-forwarded-proto") == "https")


# Only the admin may use these (everyone else gets the job tabs and their own Analytics). Checked on the server,
# not just hidden in the page.
ADMIN_PATHS = ("/api/alerts", "/api/sources", "/api/apify", "/api/users", "/api/handshake", "/api/directory/monitor")
ADMIN_WRITES = {"/api/refresh", "/api/jobs", "/api/startups/refresh"}


def _admin_only(method: str, path: str) -> bool:
    return path.startswith(ADMIN_PATHS) or (method == "POST" and path in ADMIN_WRITES)


@app.middleware("http")
async def guard(request: Request, call_next):
    path = request.url.path
    if auth.enabled():
        user = auth.session_user(request.cookies.get(auth.COOKIE, ""))
        request.state.user = user
        if not user and path.startswith("/api/") and (request.method, path) not in GUEST_API:
            response = JSONResponse({"detail": "Please sign in"}, status_code=401)
        elif user and user["role"] != "admin" and _admin_only(request.method, path):
            response = JSONResponse({"detail": "Only the admin can do that."}, status_code=403)
        elif request.method not in ("GET", "HEAD", "OPTIONS") and not _same_site(request):
            response = JSONResponse({"detail": "Request blocked (cross-site)"}, status_code=403)
        else:
            response = await call_next(request)
    else:  # local use on your own Mac, no password set: you're the admin
        request.state.user = db.admin_user()
        response = await call_next(request)
    if path == "/login-bg.gif" and response.status_code == 200:  # 2.5 MB picture: download it once, not every visit
        response.headers["Cache-Control"] = "public, max-age=604800"
    elif path.startswith(CACHED) and response.status_code == 200:
        response.headers["Cache-Control"] = "public, max-age=2592000"
    for k, v in HEADERS.items():
        response.headers.setdefault(k, v)
    if _is_https(request):
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


def _same_site(request: Request) -> bool:
    """State-changing requests must come from the portal's own pages: a custom header browsers won't add
    cross-site, plus a matching Origin when the browser sends one."""
    if request.headers.get("x-portal") != "1":
        return False
    origin = request.headers.get("origin")
    return not origin or origin.split("://", 1)[-1] == request.headers.get("host", "")


# ---------------------------------------------------------------- public pages

STATIC = ROOT / "static"


def _guests_allowed() -> bool:
    return bool(load_sources().get("guest_browsing", True))


def _signup_open() -> bool:
    return bool(load_sources().get("public_signup", True))


@app.get("/")
def home(request: Request):
    """Signed in: the portal. Everyone else: the home page."""
    return FileResponse(STATIC / ("index.html" if me(request) or not auth.enabled() else "home.html"))


@app.get("/home")
def home_page():
    return FileResponse(STATIC / "home.html")


@app.get("/docs")
def docs_page():
    return FileResponse(STATIC / "docs.html")


@app.get("/jobs")
def jobs_page(request: Request):
    """The job list. Guests see it too (fewer columns, no apply links) unless guest_browsing is off."""
    if auth.enabled() and not me(request) and not _guests_allowed():
        return RedirectResponse("/login", status_code=303)
    return FileResponse(STATIC / "index.html")


@app.get("/companies")
def companies_page(request: Request):
    """Every company, ranked inside its field; star the ones you want and see only their jobs. Open to guests."""
    if auth.enabled() and not me(request) and not _guests_allowed():
        return RedirectResponse("/login", status_code=303)
    return FileResponse(STATIC / "companies.html")


@app.get("/api/me/companies")
def my_companies(request: Request):
    try:
        ids = json.loads(me(request).get("companies") or "[]")
    except ValueError:
        ids = []
    return {"ids": ids if isinstance(ids, list) else []}


@app.post("/api/me/companies")
def save_my_companies(request: Request, body: dict = Body(...)):
    """Replace this person's company list. Only ids from the directory are kept, in the order given."""
    ids = body.get("ids")
    if not isinstance(ids, list):
        raise HTTPException(400, "ids must be a list")
    known = directory.load()["by_id"]
    keep = list(dict.fromkeys(i for i in ids if isinstance(i, str) and i in known))[:600]
    db.update_user(me(request)["id"], companies=json.dumps(keep))
    return {"ids": keep}


@app.get("/signup")
def signup_page(request: Request):
    return _auth_page(request)


def _auth_page(request: Request):
    """The sign-in / create-account page (the same page; it reads the address to know which)."""
    if not auth.enabled() or me(request):
        return RedirectResponse("/", status_code=303)
    return FileResponse(STATIC / "login.html")


@app.get("/api/auth/options")
def auth_options():
    """What the sign-in page offers: Google, and whether new accounts are open."""
    return {"google": google_login.enabled(), "signup": _signup_open()}


# ---------------------------------------------------------------- sign up (anyone, with an email address)

SIGNUPS_PER_IP, SIGNUPS_ALL, SIGNUP_WINDOW = 5, 120, 3600  # new accounts per visitor and in total, per hour
_signups: dict[str, list[float]] = {}
_signup_lock = threading.Lock()
EMAIL_RE = re.compile(r"[^@\s]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")


def _username_for(email: str) -> str:
    """priya.k@gmail.com -> priya.k (or priya.k2, priya.k3… when taken)."""
    base = re.sub(r"[^a-z0-9._-]", "", email.split("@")[0].lower())[:24].strip("._-")
    base = base if len(base) >= 3 else f"user{base}"
    name, n = base, 1
    while db.user_by_name(name):
        n += 1
        name = f"{base}{n}"
    return name


@app.post("/api/signup")
def signup(request: Request, body: dict = Body(...)):
    if not auth.enabled():
        return {"ok": True}
    if me(request):
        return {"ok": True}
    if not _signup_open():
        raise HTTPException(403, "New accounts are closed right now. Ask the admin for one.")
    if body.get("website"):  # a field people never see: only form-filling bots type in it
        raise HTTPException(400, "Couldn't create the account.")
    email = str(body.get("email", "")).strip().lower()[:254]
    password = str(body.get("password", ""))[:256]
    if not EMAIL_RE.fullmatch(email):
        raise HTTPException(400, "That email doesn't look right. Check it and try again.")
    if problem := auth.password_problem(password):
        raise HTTPException(400, problem)
    ip, now = _client_ip(request), time.time()
    with _signup_lock:  # one at a time: the email check and the insert can't interleave
        if _signups_full(ip, now):
            raise HTTPException(429, "Too many new accounts from here in the last hour. Try again later.")
        if db.user_by_name(email):
            raise HTTPException(400, "An account with this email already exists. Sign in instead.")
        uid = db.create_user(_username_for(email), auth.hash_password(password), email=email)
        _signups[ip].append(now)
        _signups["*"].append(now)
    db.update_user(uid, last_login=int(now))
    response = JSONResponse({"ok": True})
    _set_session(response, request, uid)
    return response


def _signups_full(ip: str, now: float) -> bool:
    """Call holding _signup_lock. True when this network, or everyone together, made too many accounts this hour."""
    for key in (ip, "*"):
        _signups[key] = [t for t in _signups.get(key, []) if now - t < SIGNUP_WINDOW]
    return len(_signups[ip]) >= SIGNUPS_PER_IP or len(_signups["*"]) >= SIGNUPS_ALL


def _set_session(response, request: Request, uid: int) -> None:
    response.set_cookie(auth.COOKIE, auth.new_session(db.all_users()[uid]), max_age=auth.SESSION_HOURS * 3600,
                        httponly=True, samesite="strict", secure=_is_https(request), path="/")


# ---------------------------------------------------------------- Sign in with Google (see google_login.py)

def _callback_url(request: Request) -> str:
    return google_login.redirect_uri("https" if _is_https(request) else request.url.scheme, request.headers.get("host", ""))


@app.get("/auth/google")
def google_start(request: Request, mode: str = "signin"):
    back = "/signup" if mode == "signup" else "/login"
    if not auth.enabled() or me(request):
        return RedirectResponse("/", status_code=303)
    if not google_login.enabled():
        return RedirectResponse(f"{back}?error=google_off", status_code=303)
    url, cookie = google_login.start(_callback_url(request), mode)
    response = RedirectResponse(url, status_code=303)
    # Lax, not Strict: the cookie has to come back on the redirect from Google, which is a cross-site navigation
    response.set_cookie(google_login.COOKIE, cookie, max_age=google_login.MAX_AGE, httponly=True, samesite="lax",
                        secure=_is_https(request), path="/auth/google")
    return response


@app.get("/auth/google/callback")
def google_callback(request: Request, code: str = "", state: str = "", error: str = ""):
    mode = google_login.mode_of(request.cookies.get(google_login.COOKIE, ""))
    try:
        if error:  # the person pressed Cancel at Google, or Google refused
            raise google_login.LoginError("cancelled")
        g = google_login.finish(_callback_url(request), request.cookies.get(google_login.COOKIE, ""), code, state)
        mode = g["mode"]
        user = db.user_by_google(g["sub"]) or db.user_by_name(g["email"])
        if user:
            if not user["active"]:
                raise google_login.LoginError("off")
            if user.get("google_sub") != g["sub"]:
                db.update_user(user["id"], google_sub=g["sub"])  # Google has verified this email belongs to them
            uid = user["id"]
        else:
            if not _signup_open():
                raise google_login.LoginError("closed")
            now = time.time()
            with _signup_lock:
                ip = _client_ip(request)
                if _signups_full(ip, now):
                    raise google_login.LoginError("too_many")
                uid = db.create_user(_username_for(g["email"]), "", email=g["email"])  # no password: Google only
                db.update_user(uid, google_sub=g["sub"])
                _signups[ip].append(now)
                _signups["*"].append(now)
        db.update_user(uid, last_login=int(time.time()))
    except google_login.LoginError as e:
        response = RedirectResponse(f"{'/signup' if mode == 'signup' else '/login'}?error={e.code}", status_code=303)
        response.delete_cookie(google_login.COOKIE, path="/auth/google")
        return response
    # A plain page that moves on by itself: the session cookie is SameSite=Strict, so it's only sent once the next
    # step starts from this site rather than as part of the redirect chain that began at Google.
    response = Response('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/">'
                        '<title>Signing you in…</title><p style="font:16px system-ui;padding:24px">Signing you in… '
                        '<a href="/">continue</a></p>', media_type="text/html")
    _set_session(response, request, uid)
    response.delete_cookie(google_login.COOKIE, path="/auth/google")
    return response


@app.get("/login")
def login_page(request: Request):
    return _auth_page(request)


@app.post("/api/login")
def login(request: Request, body: dict = Body(...)):
    if not auth.enabled():
        return {"ok": True}
    ip = _client_ip(request)
    wait = auth.locked_for(ip)
    if wait:
        raise HTTPException(429, f"Too many wrong attempts. Try again in {wait // 60 + 1} minutes.")
    username = str(body.get("username", "")).strip()[:64]
    account = "user:" + username.lower()
    wait = max(wait, auth.locked_for(account))
    if wait:
        raise HTTPException(429, f"Too many wrong attempts. Try again in {wait // 60 + 1} minutes.")
    time.sleep(0.4)  # every attempt costs time, right or wrong
    user = auth.check_login(username, str(body.get("password", ""))[:256])
    if not user:
        auth.record_failure(ip, account)
        raise HTTPException(401, "Wrong username or password.")
    auth.record_success(ip, account)
    db.update_user(user["id"], last_login=int(time.time()))
    response = JSONResponse({"ok": True})
    response.set_cookie(auth.COOKIE, auth.new_session(db.all_users()[user["id"]]), max_age=auth.SESSION_HOURS * 3600,
                        httponly=True, samesite="strict", secure=_is_https(request), path="/")
    return response


# ---------------------------------------------------------------- per-user extras

FEATURES = {"citizen": "US citizen jobs tab"}


def _features(user: dict) -> list[str]:
    return [f for f in (user.get("features") or "").split(",") if f in FEATURES]


@app.get("/api/citizen")
def citizen_links(request: Request):
    """Career-site links for the US citizen jobs tab (people with that extra, and the admin)."""
    user = me(request)
    if user["role"] != "admin" and "citizen" not in _features(user):
        raise HTTPException(403, "That tab isn't switched on for your account.")
    return citizen.public()


# ---------------------------------------------------------------- accounts (admin creates them; nobody signs up)

def _user_row(u: dict, stats: dict) -> dict:
    s = stats.get(u["id"], {})
    return {"id": u["id"], "username": u["username"], "email": u.get("email") or "", "role": u["role"], "active": bool(u["active"]),
            "created_at": u["created_at"], "last_login": u["last_login"], "applied": s.get("applied") or 0,
            "features": _features(u), "welcome": u.get("welcome") or "", "welcome_big": bool(u.get("welcome_big")),
            "last_active": s.get("last_active")}


@app.get("/api/users")
def list_users():
    stats = db.user_stats()
    return sorted((_user_row(u, stats) for u in db.all_users().values()), key=lambda u: (u["role"] != "admin", u["id"]))


@app.post("/api/users")
def create_user(body: dict = Body(...)):
    username, password = str(body.get("username", "")).strip(), str(body.get("password", ""))
    email = str(body.get("email", "")).strip()
    if not re.fullmatch(r"[A-Za-z0-9._-]{3,32}", username):
        raise HTTPException(400, "Username: 3–32 letters, numbers, dots, dashes or underscores.")
    if email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(400, "That email doesn't look right.")
    if db.user_by_name(username) or (email and db.user_by_name(email)):
        raise HTTPException(400, "That username or email is taken.")
    if problem := auth.password_problem(password):
        raise HTTPException(400, problem)
    db.create_user(username, auth.hash_password(password), email=email)
    return list_users()


@app.post("/api/users/{user_id}")
def change_user(user_id: int, request: Request, body: dict = Body(...)):
    """Reset a password and/or turn an account on or off (both sign that person out everywhere); switch an extra
    (features) on or off; set the welcome note shown to that person after each sign-in."""
    u = db.all_users().get(user_id)
    if not u:
        raise HTTPException(404, "No such user.")
    fields = {}
    if body.get("password"):
        if problem := auth.password_problem(str(body["password"])):
            raise HTTPException(400, problem)
        fields["pw_hash"] = auth.hash_password(str(body["password"]))
    if "active" in body:
        if u["id"] == me(request)["id"] and not body["active"]:
            raise HTTPException(400, "You can't turn off your own account.")
        fields["active"] = int(bool(body["active"]))
    if "features" in body:
        fields["features"] = ",".join(f for f in FEATURES if f in (body["features"] or []))
    if "welcome" in body:
        fields["welcome"] = str(body["welcome"] or "").strip()[:400]
    if "welcome_big" in body:  # big, in the centre, every time the page opens (instead of a banner once per sign-in)
        fields["welcome_big"] = int(bool(body["welcome_big"]))
    db.update_user(user_id, **fields)
    return list_users()


@app.delete("/api/users/{user_id}")
def remove_user(user_id: int, request: Request):
    u = db.all_users().get(user_id)
    if not u or u["role"] == "admin":
        raise HTTPException(400, "The admin account can't be deleted.")
    db.delete_user(user_id)
    return list_users()


# ---------------------------------------------------------------- your own alerts and streak (every signed-in person)

def _mine(fn, *args):
    try:
        return fn(*args)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except httpx.HTTPError:
        raise HTTPException(502, "Couldn't reach Telegram. Try again in a minute.")


@app.get("/api/me/alerts")
def my_alerts(request: Request):
    return user_alerts.public(user_alerts.settings(me(request)))


@app.post("/api/me/alerts")
def save_my_alerts(request: Request, body: dict = Body(...)):
    return _mine(user_alerts.save, me(request), body)


@app.post("/api/me/alerts/add")
def add_my_alert(request: Request, body: dict = Body(...)):
    """Save the job list's current filters as an alert search."""
    return _mine(user_alerts.add_search, me(request), body)


@app.post("/api/me/alerts/telegram")
def my_telegram_link(request: Request):
    return _mine(user_alerts.telegram_link, me(request))


@app.post("/api/me/alerts/telegram/check")
def my_telegram_check(request: Request):
    return _mine(user_alerts.telegram_check, me(request))


@app.post("/api/me/alerts/test")
def my_alert_test(request: Request):
    return _mine(user_alerts.test, me(request))


@app.post("/api/me/visit")
def my_visit(request: Request, body: dict = Body(...)):
    """Counts the days in a row this person opened the portal. The page sends its own calendar date (their time zone)."""
    user = me(request)
    day = str(body.get("day", ""))
    try:
        d = datetime.date.fromisoformat(day)
    except ValueError:
        raise HTTPException(400, "bad day")
    if abs((d - datetime.datetime.now(datetime.timezone.utc).date()).days) > 1:
        raise HTTPException(400, "bad day")
    try:
        st = json.loads(user.get("streak") or "{}")
    except ValueError:
        st = {}
    st = {"last": "", "streak": 0, "best": 0, "total": 0, "days": [], "rests": 0, "rested": [], **st}
    gained = False
    if st["last"] != day:
        last = datetime.date.fromisoformat(st["last"]) if st["last"] else None
        if last and d < last:  # a page left open across a time-zone change: ignore
            return st
        gap = (d - last).days if last else 0
        if gap == 1:
            st["streak"] += 1
        elif gap == 2 and st["rests"] > 0:  # one missed day, covered by a saved rest day
            st["rests"] -= 1
            st["rested"] = (st["rested"] + [(d - datetime.timedelta(days=1)).isoformat()])[-20:]
            st["streak"] += 1
        else:
            st["streak"] = 1
        if st["streak"] % 7 == 0 and st["rests"] < 2:  # every 7 days in a row earns a rest day (keep up to 2)
            st["rests"] += 1
        st["best"], st["total"], st["last"] = max(st["best"], st["streak"]), st["total"] + 1, day
        st["days"] = (st["days"] + [day])[-60:]
        db.update_user(user["id"], streak=json.dumps(st))
        gained = True
    return {**st, "gained": gained}


@app.get("/api/me/today")
def my_today(request: Request, since: int = 0):
    """For the Today page: how this person's applications since `since` (their Monday) compare with everyone
    else's who's actively applying, and when the next quick check of top employers' career sites runs."""
    user = me(request)
    now = int(time.time())
    since = min(max(since, now - 8 * 86400), now)
    counts = db.applied_since(since, now - 30 * 86400)
    mine = counts.pop(user["id"], 0)
    others = sorted(counts.values())
    standing = None
    if len(others) >= 4:  # too few people and the number means nothing (and says too much about them)
        below = lambda n: sum(o < n for o in others)
        pct = round(100 * below(mine) / len(others))
        step = next(({"more": k, "pct": round(100 * below(mine + k) / len(others))}
                     for k in range(1, 26) if below(mine + k) > below(mine)), None)
        standing = {"mine": mine, "pct": pct, "people": len(others) + 1, "step": step}
    cfg = load_sources()
    minutes = int(cfg.get("fast_lane_minutes") or 0)
    nxt = _fast["last"] + minutes * 60 if minutes and _fast["last"] else None
    return {"standing": standing, "mine": mine, "next_check": nxt if nxt and nxt > now - 600 else None,
            "fast_sites": len(cfg.get("fast_lane") or []), "now": now}


@app.post("/api/me/password")
def change_my_password(request: Request, body: dict = Body(...)):
    """Anyone can change their own password (they need the current one)."""
    user = me(request)
    if user["pw_hash"] and not auth.verify(user["pw_hash"], str(body.get("current", ""))):  # Google-only accounts have none yet
        raise HTTPException(400, "Your current password is wrong.")
    if problem := auth.password_problem(str(body.get("new", ""))):
        raise HTTPException(400, problem)
    db.update_user(user["id"], pw_hash=auth.hash_password(str(body["new"])))
    response = JSONResponse({"ok": True})  # the old session is now invalid: hand out a fresh one
    response.set_cookie(auth.COOKIE, auth.new_session(db.all_users()[user["id"]]), max_age=auth.SESSION_HOURS * 3600,
                        httponly=True, samesite="strict", secure=_is_https(request), path="/")
    return response


@app.post("/api/logout")
def logout():
    response = JSONResponse({"ok": True})
    response.delete_cookie(auth.COOKIE, path="/")
    return response

# ---------------------------------------------------------------- refresh

_refresh = {"running": False, "started": None, "results": []}


def _do_refresh(include_apify: bool):
    _refresh.update(running=True, started=int(time.time()), results=[])
    try:
        # a job new to this refresh wasn't there when the fast lane last checked the top companies
        _refresh["results"] = refresh.run(include_apify=include_apify,
                                          on_new=lambda jobs: _on_new(jobs, _fast.get("started")))
        rebuild_jobs()
        try:  # keep the README's live snapshot current (and push it to GitHub when that's set up)
            readme.update()
            _refresh["readme"] = readme.push_if_due()
        except Exception as e:
            _refresh["readme"] = f"error: {e}"[:200]
    finally:
        _refresh["running"] = False


def _auto_refresh_loop():
    while env("PORTAL_NO_REFRESH") != "1":
        minutes = 30
        try:  # never let one bad refresh stop all future ones (a "database is locked" once did, for 4 days)
            minutes = int(load_sources().get("auto_refresh_minutes") or 0)
            newest = max((l["last_run"] or 0 for l in db.fetch_log()), default=0)
            due = time.time() - newest >= minutes * 60 - 120  # skip when a refresh finished recently (e.g. after a restart)
            if minutes > 0 and due and not _refresh["running"]:
                _do_refresh(False)
        except Exception as e:
            print(f"auto refresh failed, will retry: {e}", flush=True)
        time.sleep(max(min(minutes, 10), 5) * 60)


def _self_check_loop():
    """If macOS takes away this process's access to its own files (it happened once after the process ran for
    days), pages come out empty. Exit instead, so the Desktop app or the watchdog starts a healthy copy."""
    import os
    probe = ROOT / "static" / "login.html"
    while True:
        time.sleep(300)
        try:
            ok = len(probe.read_bytes()) > 100
        except Exception:
            ok = False
        if not ok:
            print("SELF-CHECK FAILED: can't read the portal's own files any more; exiting so it can be restarted.", flush=True)
            os._exit(3)


_fast = {"last": 0, "started": None, "results": []}


def _fast_lane_loop():
    """Every few minutes, re-check the top companies' own career sites so new postings (and alerts) arrive fast."""
    time.sleep(90)
    while env("PORTAL_NO_REFRESH") != "1":
        cfg = load_sources()
        minutes = int(cfg.get("fast_lane_minutes") or 0)
        names = cfg.get("fast_lane") or []
        started = time.time()
        if minutes > 0 and names and not _refresh["running"]:
            try:
                prev = _fast.get("started")  # what this run finds wasn't there when the previous run looked
                _fast["results"] = refresh.run_fast(names, on_new=lambda jobs: _on_new(jobs, prev))
                _fast["started"], _fast["last"] = started, int(time.time())
                if any(r["new"] for r in _fast["results"]):
                    rebuild_jobs()
            except Exception as e:
                _fast["results"] = [{"source": "fast lane", "error": str(e)[:200]}]
        time.sleep(max(max(minutes, 5) * 60 - (time.time() - started), 60))  # every N minutes from start to start


def _on_new(jobs: list[dict], since) -> None:
    """New jobs from a refresh: the admin's top-company alerts, then everyone's own saved-search alerts."""
    for send in (lambda: alerts.on_new(jobs, since=since), lambda: user_alerts.on_new(jobs)):
        try:
            send()
        except Exception as e:
            print(f"alerts: {e}", flush=True)


def _alerts_loop():
    while True:
        for tick in (alerts.tick, user_alerts.tick):
            try:
                tick()
            except Exception:
                pass
        time.sleep(240)


@app.on_event("startup")
def _startup():
    try:
        _load_lists()
    except OSError:
        pass
    rebuild_jobs()
    startups.init()
    threading.Thread(target=_auto_refresh_loop, daemon=True).start()
    threading.Thread(target=_self_check_loop, daemon=True).start()
    threading.Thread(target=_fast_lane_loop, daemon=True).start()
    threading.Thread(target=_alerts_loop, daemon=True).start()
    if env("PORTAL_NO_REFRESH") != "1":  # the startup radar waits while a job refresh runs, so fetching never slows down
        threading.Thread(target=startups.loop, args=(lambda: _refresh["running"],), daemon=True).start()


@app.post("/api/refresh")
def start_refresh(body: dict = Body(default={})):
    if _refresh["running"]:
        return {"started": False, "reason": "already running"}
    threading.Thread(target=_do_refresh, args=(bool(body.get("apify")),), daemon=True).start()
    return {"started": True}


@app.get("/api/refresh")
def refresh_status():
    return {**_refresh, "log": db.fetch_log(), "fast_lane": _fast, "jobs_built": _jobs["built"]}


@app.get("/api/apify")
def apify_usage():
    from .fetchers import apify
    try:
        return apify.usage()
    except Exception as e:
        return {"configured": True, "error": str(e)[:200]}


@app.get("/api/patterns")
def posting_patterns():
    return {"timezone": "ET", "patterns": patterns.all_patterns()}


@app.get("/api/alerts")
def get_alerts():
    cfg = alerts.load()
    src = load_sources()
    shown = {**cfg, "telegram_token": ("•••• saved" if cfg.get("telegram_token") else "")}  # never send the token back
    return {"settings": shown, "history": alerts.history(), "fast_lane": src.get("fast_lane") or [],
            "fast_lane_minutes": src.get("fast_lane_minutes", 0), "fast_last": _fast["last"],
            "watch_default": [p["company"] for p in alerts._watchlist({**cfg, "watch": []})]}


@app.post("/api/alerts")
def save_alerts(body: dict = Body(...)):
    current = alerts.load()
    cfg = {**current, **{k: v for k, v in body.items() if k in alerts.DEFAULTS}}
    if cfg.get("telegram_token", "").startswith("••••"):  # unchanged placeholder from the page
        cfg["telegram_token"] = current.get("telegram_token", "")
    if cfg["telegram_token"] != current.get("telegram_token"):
        cfg["telegram_chat_id"] = ""  # new bot: connect again
    if not str(cfg["topic"]).strip() or len(str(cfg["topic"])) < 12:
        raise HTTPException(400, "Use a topic name of at least 12 characters (it works like a password).")
    saved = alerts.save(cfg)
    return {**saved, "telegram_token": "•••• saved" if saved.get("telegram_token") else ""}


@app.post("/api/alerts/telegram")
def connect_telegram():
    try:
        return alerts.telegram_connect()
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/api/alerts/test")
def test_alert():
    r = alerts.send("✅ Job Search Engine alerts work", "This is a test. New-job alerts, posting-window heads-ups and "
                    "your morning summary will arrive here.", click=alerts.load()["portal_url"], tags=["white_check_mark"], force=True)
    if not r.get("sent"):
        raise HTTPException(502, f"Couldn't send: {r.get('detail')}")
    return r


# ---------------------------------------------------------------- status & sources

@app.get("/api/status")
def status(request: Request):
    cfg = load_sources()
    user = me(request)
    if not user:  # a guest: just enough to browse jobs
        return {"auth": True, "guest": True, "me": None, "signup": _signup_open(), "browse": _guests_allowed(),
                "max_age_days": cfg.get("max_age_days", 45), "built": _jobs["built"],
                "jobright_url": cfg.get("jobright_url", "https://jobright.ai/jobs")}
    return {
        "auth": auth.enabled(),
        # features: extras the admin switched on for this person; welcome: the admin's note, shown once per sign-in
        "me": {"username": user["username"], "role": user["role"], "features": _features(user),
               "welcome": user.get("welcome") or "", "welcome_big": bool(user.get("welcome_big")),
               "login": user.get("last_login") or 0},
        "apify": bool(env("APIFY_TOKEN")),
        "sources": cfg.get("github") or [],
        "apify_searches": (cfg.get("apify") or {}).get("searches") or [],
        "max_age_days": cfg.get("max_age_days", 45),
        "jobright_url": cfg.get("jobright_url", "https://jobright.ai/jobs"),
        "log": db.fetch_log(),
    }


@app.post("/api/sources/github")
def add_source(body: dict = Body(...)):
    from .fetchers.github import parse_repo
    url = body.get("url", "").strip()
    owner, repo, _ = parse_repo(url)  # validates
    cfg = load_sources()
    cfg.setdefault("github", [])
    if any(s["url"].rstrip("/") == url.rstrip("/") for s in cfg["github"]):
        raise HTTPException(400, "Source already added")
    cfg["github"].append({"name": body.get("name") or f"{owner}/{repo}", "url": url,
                          "level": body.get("level") or "early_career"})
    save_sources(cfg)
    return cfg["github"]


@app.delete("/api/sources/github")
def remove_source(url: str):
    cfg = load_sources()
    cfg["github"] = [s for s in cfg.get("github") or [] if s["url"] != url]
    save_sources(cfg)
    return cfg["github"]


# ---------------------------------------------------------------- jobs

def _university_matchers() -> list[tuple[str, re.Pattern]]:
    return [(u["short"], re.compile(r"\b(" + "|".join(re.escape(m) for m in u.get("match") or [u["name"]]) + r")\b"))
            for u in load_universities()]


def _uscis_counts() -> dict[str, int]:
    """FY2026 approvals for companies in more_companies.yaml whose legal name differs from their everyday name."""
    return {c["name"].lower(): h1b.approvals_for_names(c["uscis"]) for c in load_more_companies() if c.get("uscis")}


# Company tiers for the Part-time / Contract tab: 1 = top tech, big banks, trading firms; 2 = the other employers the
# portal follows (or a solid H-1B record); 3 = everyone else (startups from the GitHub lists, staffing agencies).
TIER1_GROUPS = {"FAANG / MAANG", "Big tech", "Top tech", "AI labs (H-1B not verified)"}
TIER1_SEGMENTS = {"broad_banks", "global_banks", "ib_markets", "hedge_quant", "market_makers"}


def _enrich_iter(rows):
    """Add the derived fields to each job as it streams past (descriptions are dropped as soon as they are read)."""
    unis = _university_matchers()
    legal = _uscis_counts()
    groups = {c["name"].lower(): c.get("group", "") for c in load_more_companies()}
    tiers = {}

    def tier(company: str, firm, approvals) -> int:
        if company not in tiers:
            group = groups.get(company.lower(), "")
            tiers[company] = (1 if classify.top_company(company) or group in TIER1_GROUPS
                              or (firm and firm["segment"] in TIER1_SEGMENTS)
                              else 3 if group.startswith("IT staffing") else 2 if firm or group or (approvals or 0) >= 25 else 3)
        return tiers[company]
    by_company, by_location = {}, {}  # ~130k jobs but only a few thousand companies and places: work each out once

    def company_info(company: str):
        if company not in by_company:
            firm = finance.firm_for(company)
            by_company[company] = (directory.match(company, firm and firm["name"]),
                next((short for short, rx in unis if rx.search(company)), None),
                firm and {k: firm[k] for k in ("name", "segment", "segment_label")},
                # USCIS FY2026 H-1B approvals: exact entity list for known finance firms, name match for everyone else
                firm["h1b_count"] if firm else legal[company.lower()] if company.lower() in legal
                else h1b.approvals_for_company(company))
        return by_company[company]

    def place_info(location: str):
        if location not in by_location:
            by_location[location] = (list(geo.regions(location)), list(geo.countries(location)))
        return by_location[location]

    for r in rows:
        desc = r.pop("description", "") or ""
        r["has_description"] = bool(desc)
        r["immediate"] = classify.immediate(r.get("title", ""), desc)
        dir_id, uni, r["fin"], r["h1b_count"] = company_info(r["company"] or "")
        if dir_id:
            r["dir"] = dir_id  # the company in the directory (config/directory), for the Companies / AI / Trading tabs
        if r.get("h1b") != "citizen" and citizen.citizen_only(r.get("title", ""), desc):
            r["h1b"] = "citizen"  # the posting's own words: citizenship / clearance required
        if cz := citizen.tags(r["company"] or ""):
            r["cz"] = cz  # gov (government & defense), big4, mbb, bu (recruits at Boston University)
        r["level"] = classify.adjust_level(r["level"], r["title"], desc, r["company"] or "", bool(r["fin"]))  # 0-2 yrs = early
        # contract / part-time / temp, hours a week, W2 or C2C, and any recruiter contact written in the posting
        jt, hrs = r.pop("job_type", "") or classify.job_type(r["title"], desc), classify.hours(r["title"], desc)
        if jt or hrs:
            r.update(jt=jt, hrs=hrs, pay=classify.pay_terms(desc), contacts=classify.contacts(desc),
                     tier=tier(r["company"] or "", r["fin"], r["h1b_count"]))
        r["uni"] = r["source_name"] if r["source_type"] == "university" else uni
        if r["source_type"] == "university":
            r["regions"], r["countries"] = ["us"], [geo.US]
        else:
            r["regions"], r["countries"] = place_info(r["location"])
        yield r


def _enrich(rows: list[dict]) -> list[dict]:
    return list(_enrich_iter(rows))


# Building the job list (~130k rows, H-1B / finance / region lookups) takes minutes on a small cloud server, so it is
# built in the background after each refresh and kept gzipped; page loads get that copy instantly. Your own marks
# (status, notes) change all the time, so they come separately from /api/jobs/mine and the page merges them in.
# One prebuilt list per tab (US, India, Canada, other countries), so each tab only downloads its own jobs.
# Handshake jobs are the admin's own (imported from their Handshake account): only in the admin's Handshake list.
REGIONS = ("us", "india", "canada", "other", "handshake")
_jobs = {"gz": None, "built": 0, "building": False, "again": False}  # gz: {region: gzipped JSON}
_jobs_lock = threading.Lock()


# Guests (not signed in) get their own copy of each list: no apply links, no H-1B / finance / source columns.
GUEST_REGIONS = ("us", "india", "canada", "other")
GUEST_FIELDS = ("id", "company", "title", "location", "posted_at", "posted_precision", "first_seen", "categories",
                "level", "regions", "countries", "immediate", "top_company", "salary", "source_type", "dir")
BOARD_SIZE, BOARD_POOL = 60, 600  # jobs on the home page's board, picked from this many newest finds


def _board(pool: list) -> list[dict]:
    """The home page's board: newest first, at most two jobs per company, tech / finance / HR roles first."""
    picked, per_company, seen = [], {}, set()
    for main_field in (True, False):
        for _, _, j in sorted(pool, key=lambda x: (x[0], x[1]), reverse=True):
            key = (j["company"].lower(), j["title"].lower())
            if key in seen or per_company.get(key[0], 0) >= 2 or (main_field and not j.get("_m")):
                continue  # first pass: tech / finance / HR roles only; second pass fills any space left
            seen.add(key)
            per_company[key[0]] = per_company.get(key[0], 0) + 1
            picked.append(j)
            if len(picked) >= BOARD_SIZE:
                break
        if len(picked) >= BOARD_SIZE:
            break
    for j in picked:
        j.pop("_m", None)
    return sorted(picked, key=lambda j: j["found"] or 0, reverse=True)


def _public_stats(by_region: dict, companies: set, now: int, distinct: int, fresh: int = 0) -> dict:
    cfg = load_sources()
    employers = sum(1 for c in load_more_companies() if c.get("feeds"))
    firms = sum(1 for f in finance.config()["firms"] if f.get("feeds"))
    unis = sum(1 for u in load_universities() if u.get("feed"))
    return {"jobs": by_region, "total": distinct, "new_24h": fresh,
            "companies": len(companies), "career_sites": employers + firms + unis, "github_lists": len(cfg.get("github") or []),
            "fast_lane_minutes": cfg.get("fast_lane_minutes", 10), "max_age_days": cfg.get("max_age_days", 45),
            "last_fetch": max([l["last_run"] for l in db.fetch_log()] or [0]), "built": now}


# ---- one row per posting
# A job id is its link, and one posting often reaches the portal under several links: the employer's own site, a
# zapply.jobs redirect tagged with the list it came from, LinkedIn, jobright.ai... Each list's link is a row of its own,
# so the same posting showed up 2-4 times. The build shows it once: rows with the same company, title and place are
# one posting unless their links say otherwise. Two different job numbers on one site are two openings (Amazon has
# many "Software Development Engineer" reqs in one city), and so are two different job numbers on employer sites.
# Relays with their own ids (jobright.ai, LinkedIn...) can't be told apart, so one joins the employer's copy.
OPAQUE_RELAYS = ("jobright.ai", "linkedin.com", "firstjobby.com", "hirly.me", "dreamworkhq.com", "go.vansh.nyc",
                 "devsunite.com", "swejoblists.com", "interndoor.com", "applyguy.ai", "csjobs.ca", "simplify.jobs",
                 "indeed.com", "glassdoor.com")
RELAYS = OPAQUE_RELAYS + ("zapply.jobs",)  # zapply's links carry the employer's own job number (…/workday-leidos-…-R-00194745)
_ID_PARAMS = {"gh_jid", "jobid", "job_id", "jid", "id", "job", "reqid", "req_id", "requisitionid", "jk", "currentjobid",
              "pid", "postingid"}
_HEX_ID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{24,}")
_NUM_ID = re.compile(r"\d{6,}")  # 6+ digits once leading zeros go: job numbers, not US ZIP codes in Workday paths
_ALNUM = re.compile(r"[^a-z0-9]")


def _on(host: str, hosts: tuple) -> bool:
    return any(host == h or host.endswith("." + h) for h in hosts)


def _link(url: str) -> tuple[str, frozenset, str]:
    """(site, job numbers in the link, path) of a job link."""
    p = urlsplit((url or "").strip().lower())
    path = p.path.rstrip("/").removesuffix("/apply")
    s = path + " " + " ".join(v for k, v in parse_qsl(p.query) if k in _ID_PARAMS)
    ids = set(_HEX_ID.findall(s))
    ids.update(t for t in (m.lstrip("0") for m in _NUM_ID.findall(_HEX_ID.sub(" ", s))) if len(t) >= 6)
    return p.netloc.removeprefix("www."), frozenset(ids), path


def _different(a: tuple, b: tuple) -> bool:
    """Do two links (from _link) point at different openings?"""
    if a[0] == b[0]:  # same site: different job numbers (or, with none, different pages)
        return a[1] != b[1] if a[1] or b[1] else a[2] != b[2]
    return bool(a[1] and b[1] and not a[1] & b[1] and not _on(a[0], OPAQUE_RELAYS) and not _on(b[0], OPAQUE_RELAYS))


def _posting_key(source_type, company, title, location):
    if not company or not title:
        return None
    own = source_type if source_type in ("handshake", "university", "manual") else ""  # those lists stay apart
    return hash((own, _ALNUM.sub("", company.lower()), _ALNUM.sub("", title.lower()), _ALNUM.sub("", (location or "").lower())))


def _duplicates(max_age_days: int) -> tuple[set, dict]:
    """(ids to leave out, {id kept: (alt_ids, sources, first_seen, source types)}). Two light passes over the table:
    count the names, then look at the links of names seen twice, so only those rows are ever held (~40 MB at 211k jobs)."""
    seen = {}
    for st, co, ti, lo in db.iter_job_names(max_age_days):
        if (k := _posting_key(st, co, ti, lo)) is not None:
            seen[k] = seen.get(k, 0) + 1
    groups = {}
    for st, co, ti, lo, id_, url, first_seen, sources, described in db.iter_job_links(max_age_days):
        k = _posting_key(st, co, ti, lo)
        if k is None or seen.get(k, 0) < 2:
            continue
        host = urlsplit((url or "").lower()).netloc.removeprefix("www.")
        # the copy to keep: a link to the employer's own site, then one with a description, then the first one found
        groups.setdefault(k, []).append((_on(host, RELAYS), not described, first_seen or 0, id_, url or "", st, sources or ""))
    del seen
    drop, merged = set(), {}
    for rows in groups.values():
        rows.sort()
        postings = []  # [([links], [rows])]
        for row in rows:
            link = _link(row[4])
            if not link[0]:  # no link at all: the same posting as the best copy
                postings[0][1].append(row) if postings else postings.append(([], [row]))
                continue
            same_number = [p for p in postings if link[1] and any(link[1] & other[1] for other in p[0])]
            fits = [p for p in same_number or postings if not any(_different(link, other) for other in p[0])]
            if fits:
                fits[0][0].append(link)
                fits[0][1].append(row)
            else:
                postings.append(([link], [row]))
        for _, copies in postings:
            if len(copies) < 2:
                continue
            kept, others = copies[0], copies[1:]
            drop.update(o[3] for o in others)
            names = list(dict.fromkeys(s for c in copies for s in c[6].split("|") if s))
            types = sorted({c[5] for c in copies})
            found = [c[2] for c in copies if c[2]]
            merged[kept[3]] = ([o[3] for o in others], "|".join(names), min(found) if found else None, types if len(types) > 1 else None)
    return drop, merged


def _build_jobs():
    """Write one gzipped JSON list per tab (plus a slim copy for guests, and the home page's board), streaming:
    each job is read, enriched, encoded once and written straight into its tabs' files, so memory stays flat
    however many jobs there are. A posting listed under several links is written once (see _duplicates)."""
    import heapq
    now = int(time.time())
    max_age = int(load_sources().get("max_age_days", 45))
    drop, merged = _duplicates(max_age)
    files = [(r, False) for r in REGIONS] + [(r, True) for r in GUEST_REGIONS]
    name = lambda r, guest: f"jobs_cache_{r}{'_guest' if guest else ''}"
    out, first = {}, {}
    counts, companies, board, distinct, fresh = dict.fromkeys(REGIONS, 0), set(), [], 0, 0
    per_company = {}  # {directory id: {region: jobs}}, for the Companies tab
    try:
        for r, guest in files:
            out[r, guest] = gzip.open(DATA_DIR / f"{name(r, guest)}.tmp", "wb", 5)
            out[r, guest].write(json.dumps({"now": now, "region": r, "guest": guest})[:-1].encode() + b',"jobs":[')
            first[r, guest] = True
        for row in _enrich_iter(r for r in db.iter_jobs(max_age) if r["id"] not in drop):
            for k in ("status", "notes", "applied_at"):  # pre-accounts columns: each user's marks come from /api/jobs/mine
                row.pop(k, None)
            if row["id"] in merged:  # the page maps your marks on the other copies to this one (static/app.js)
                row["alt_ids"], row["sources"], first_seen, types = merged.pop(row["id"])
                row["first_seen"] = first_seen or row["first_seen"]  # found when the first copy was
                if types:
                    row["stypes"] = types
            regions = ["handshake"] if row["source_type"] == "handshake" else row["regions"]
            data = json.dumps(row, separators=(",", ":")).encode()
            for r in regions:
                out[r, False].write(data if first[r, False] else b"," + data)
                first[r, False] = False
                counts[r] += 1
            if row["source_type"] in ("handshake", "university", "manual"):
                continue
            companies.add((row["company"] or "").lower())
            if row.get("dir"):
                tally = per_company.setdefault(row["dir"], {})
                for r in regions:
                    tally[r] = tally.get(r, 0) + 1
            distinct += 1  # each job once, even when it's listed in two countries
            fresh += (row["first_seen"] or 0) > now - 86400
            slim = json.dumps({k: row.get(k) for k in GUEST_FIELDS}, separators=(",", ":")).encode()
            for r in regions:
                if r in GUEST_REGIONS:
                    out[r, True].write(slim if first[r, True] else b"," + slim)
                    first[r, True] = False
            if (row.get("posted_at") or now) > now - 3 * 86400:  # the board: newest finds that are also recent postings
                item = (row["first_seen"] or 0, row["id"], {
                    "company": row["company"], "title": row["title"], "location": row["location"], "region": regions[0],
                    "found": row["first_seen"], "level": row["level"], "immediate": row.get("immediate", False),
                    "sponsor": row.get("h1b") == "yes" or (row.get("h1b") not in ("no", "citizen") and (row.get("h1b_count") or 0) > 0),
                    "_m": bool({"swe", "data", "finance", "hr", "it"} & set(row["categories"].split(",")))})
                (heapq.heappush if len(board) < BOARD_POOL else heapq.heappushpop)(board, item)
        for (r, guest), f in out.items():
            f.write(b"]}")
            f.close()
            (DATA_DIR / f"{name(r, guest)}.tmp").replace(DATA_DIR / f"{name(r, guest)}.json.gz")
    finally:
        for f in out.values():
            f.close()
    directory.save_counts(per_company)
    public = {"jobs": _board(board), "stats": _public_stats(counts, companies, now, distinct, fresh)}
    tmp = DATA_DIR / "public_board.tmp"
    tmp.write_text(json.dumps(public, separators=(",", ":")))
    tmp.replace(DATA_DIR / "public_board.json")
    _load_lists()


def _load_lists():
    """Read the prebuilt lists (written by _build_jobs, in this process or a child) into memory."""
    gz = {reg: (DATA_DIR / f"jobs_cache_{reg}.json.gz").read_bytes() for reg in REGIONS}
    guest = {}
    for reg in GUEST_REGIONS:  # a list built before guest browsing existed has no guest copy: guests wait for the next build
        f = DATA_DIR / f"jobs_cache_{reg}_guest.json.gz"
        if f.exists():
            guest[reg] = f.read_bytes()
    board = DATA_DIR / "public_board.json"
    _jobs.update(gz=gz, guest=guest, public=board.read_bytes() if board.exists() else None,
                 built=int((DATA_DIR / "jobs_cache_us.json.gz").stat().st_mtime))


def _build_jobs_isolated():
    """_build_jobs() in a short-lived child process, then load the files it wrote. The build briefly needs a few
    hundred MB, and a long-running Python process never hands that back: building inside the portal after every
    refresh made it grow until the 1 GB server ran out of memory (it was killed on 2026-11-04)."""
    r = subprocess.run([sys.executable, "-c", "from app import db; db.oom_first(); from app import main; main._build_jobs()"], cwd=ROOT,
                       capture_output=True, text=True, timeout=1800)
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout).strip().splitlines()[-1] if (r.stderr or r.stdout).strip() else f"exit {r.returncode}")
    _load_lists()


def rebuild_jobs():
    """Rebuild the job list in the background (coalesces calls that arrive while a build is running)."""
    with _jobs_lock:
        if _jobs["building"]:
            _jobs["again"] = True
            return
        _jobs["building"] = True

    def work():
        while True:
            try:
                _build_jobs_isolated()
            except Exception as e:
                print(f"job list build failed: {e}", flush=True)
            with _jobs_lock:
                if not _jobs["again"]:
                    _jobs["building"] = False
                    return
                _jobs["again"] = False
    threading.Thread(target=work, daemon=True).start()


# ---------------------------------------------------------------- startup radar (every user)

@app.get("/api/startups")
def startups_list(request: Request):
    data = startups.payload()
    if "gzip" in request.headers.get("accept-encoding", ""):
        return Response(data, media_type="application/json",
                        headers={"Content-Encoding": "gzip", "Cache-Control": "no-store", "Vary": "Accept-Encoding"})
    return Response(gzip.decompress(data), media_type="application/json", headers={"Cache-Control": "no-store"})


@app.get("/api/startups/status")
def startups_status():
    return startups._status


@app.get("/api/startups/{sid}/people")
def startup_people(sid: str):
    if not re.fullmatch(r"[a-z0-9-]{1,80}", sid):
        raise HTTPException(400, "Unknown startup.")
    return startups.people(sid)


@app.post("/api/startups/refresh")
def startups_refresh(body: dict = Body(default={})):
    if startups._status["running"]:
        return {"started": False, "reason": "already running"}
    threading.Thread(target=startups.run_isolated, kwargs={"full": bool(body.get("full", True))}, daemon=True).start()
    return {"started": True}


@app.get("/api/jobs")
def jobs(request: Request, region: str = "us"):
    if region not in REGIONS:
        raise HTTPException(400, "Unknown region.")
    user = me(request)
    if not user:  # a guest: the slim list, without apply links or the members' columns
        if not _guests_allowed():
            raise HTTPException(401, "Please sign in")
        if region not in GUEST_REGIONS:
            raise HTTPException(401, "Please sign in")
        data = (_jobs.get("guest") or {}).get(region)
        if data is None:
            raise HTTPException(503, "The job list is being prepared. Try again in a few minutes.")
        if "gzip" not in request.headers.get("accept-encoding", ""):
            return Response(gzip.decompress(data), media_type="application/json", headers={"Cache-Control": "no-store"})
        return Response(data, media_type="application/json",
                        headers={"Content-Encoding": "gzip", "Cache-Control": "no-store", "Vary": "Accept-Encoding"})
    if region == "handshake" and user["role"] != "admin":
        raise HTTPException(403, "Only the admin can do that.")
    for _ in range(600):  # very first start, nothing cached yet: wait for the background build
        if _jobs["gz"] is not None or not _jobs["building"]:
            break
        time.sleep(1)
    if _jobs["gz"] is None:
        _build_jobs_isolated()
    data = _jobs["gz"][region]
    if "gzip" in request.headers.get("accept-encoding", ""):
        return Response(data, media_type="application/json",
                        headers={"Content-Encoding": "gzip", "Cache-Control": "no-store", "Vary": "Accept-Encoding"})
    return Response(gzip.decompress(data), media_type="application/json", headers={"Cache-Control": "no-store"})


@app.get("/api/public/board")
def public_board():
    """The home page's board: the newest jobs found and a few totals (no links)."""
    data = _jobs.get("public") or b'{"jobs": [], "stats": {}}'
    return Response(data, media_type="application/json", headers={"Cache-Control": "public, max-age=60"})


@app.get("/api/jobs/mine")
def my_marks(request: Request):
    """Your status / notes / applied date for every job you've touched (everything else is 'new')."""
    return {"now": int(time.time()), "built": _jobs["built"], "marks": db.marks(me(request)["id"])}


@app.get("/api/analytics")
def analytics(request: Request):
    """Everything you've applied to (any age), enriched like the job list."""
    uid = me(request)["id"]
    return {"now": int(time.time()), "applied": _enrich(db.applied_jobs(uid)), "decisions": db.decision_counts(uid)}


@app.get("/api/companies")
def more_companies():
    """Tech and other employers from config/more_companies.yaml, with H-1B history and feed status."""
    log = {l["source"]: l for l in db.fetch_log()}
    legal = _uscis_counts()
    return [{"name": c["name"], "group": c.get("group", ""), "regions": c.get("regions") or ["us", "india", "other"],
             "h1b_count": legal.get(c["name"].lower(), h1b.approvals_for_company(c["name"])),
             "log": log.get(f"Company: {c['name']}")} for c in load_more_companies()]


@app.get("/api/finance")
def finance_firms():
    log = {l["source"]: l for l in db.fetch_log()}
    cfg = finance.config()
    return {"segments": cfg["segments"],
            "firms": [{"name": f["name"], "segment": f["segment"], "segment_label": f["segment_label"],
                       "h1b_count": f["h1b_count"], "careers": f.get("careers", ""), "feed": bool(f.get("feeds")),
                       "log": log.get(f"Company: {f['name']}")} for f in cfg["firms"]]}


@app.get("/api/directory")
def company_directory(request: Request):
    """The Companies tab: every company in config/directory by sector and tier, with its career links, open jobs per
    list, and whether the portal reads its site. Open to guests (the read errors are the admin's only)."""
    user = me(request)
    admin = bool(user and user["role"] == "admin")
    # Built at most once a minute per audience (guests and members share one copy): it reads the whole fetch log
    # and ~600 KB of JSON, which is slow on a small server while the job lists are being rebuilt.
    # A stale copy is served at once while a fresh one is built in the background, so only the very first visitor
    # after a restart waits.
    hit = _DIR_CACHE.get(admin)
    if not hit:
        hit = _build_directory(admin)
    elif time.time() - hit[0] > 60 and admin not in _DIR_BUILDING:
        _DIR_BUILDING.add(admin)
        threading.Thread(target=_build_directory, args=(admin,), daemon=True).start()
    if "gzip" in request.headers.get("accept-encoding", ""):  # ~600 KB of JSON, ~90 KB gzipped
        return Response(hit[2], media_type="application/json",
                        headers={"Content-Encoding": "gzip", "Cache-Control": "no-store", "Vary": "Accept-Encoding"})
    return Response(hit[1], media_type="application/json", headers={"Cache-Control": "no-store"})


_DIR_CACHE: dict = {}  # {admin?: (built at, json bytes, gzipped bytes)}
_DIR_BUILDING: set = set()


def _build_directory(admin: bool):
    try:
        data = json.dumps(directory.payload({l["source"]: l for l in db.fetch_log()}, admin), separators=(",", ":")).encode()
        hit = _DIR_CACHE[admin] = (time.time(), data, gzip.compress(data, 6))
        return hit
    finally:
        _DIR_BUILDING.discard(admin)


@app.get("/api/directory/monitor")
def site_monitor():
    """Admin's site monitor: every employer site the portal reads, its sector and how the last read went."""
    return directory.monitor({l["source"]: l for l in db.fetch_log()})


@app.get("/api/universities")
def universities():
    log = {l["source"]: l for l in db.fetch_log()}
    return [{"name": u["name"], "short": u["short"], "careers_url": u.get("careers_url", ""),
             "feed": (u.get("feed") or {}).get("type"), "log": log.get(f"University: {u['short']}")}
            for u in load_universities()]


@app.get("/api/jobs/{job_id}")
def job(job_id: str):
    j = db.get_job(job_id)
    if not j:
        raise HTTPException(404)
    return j


@app.post("/api/jobs/{job_id}/status")
def job_status(job_id: str, request: Request, body: dict = Body(...)):
    if body.get("status") not in db.STATUSES:
        raise HTTPException(400, "bad status")
    return db.set_status(me(request)["id"], job_id, body["status"], body.get("notes")) or {}


@app.post("/api/jobs")
def add_job(body: dict = Body(...)):
    """Add a job by hand (e.g. something you found on LinkedIn or JobRight)."""
    j = classify.build(source_type="manual", source_name=body.get("source") or "Manual",
                       company=body.get("company", ""), title=body.get("title", ""),
                       location=body.get("location", ""), url=body.get("url", ""),
                       posted_at=int(time.time()), description=body.get("description", ""))
    db.upsert_jobs([j])
    rebuild_jobs()
    return j


@app.post("/api/handshake/import")
def handshake_import(body: dict = Body(...)):
    """Jobs copied from Handshake with the bookmark (or pasted Handshake job links)."""
    from .fetchers import handshake
    jobs = handshake.parse(str(body.get("text", ""))[:2_000_000])
    if not jobs:
        raise HTTPException(400, "No Handshake jobs found in what you pasted. Use the bookmark on a Handshake job-search page.")
    new = db.upsert_jobs(jobs)
    db.log_fetch("Handshake (imported)", len(jobs))
    rebuild_jobs()
    return {"found": len(jobs), "new": len(new)}


# ---------------------------------------------------------------- quick-copy bar (links, snippets, notes)

PROFILE_JSON = DATA_DIR / "profile.json"
DEFAULT_PROFILE = {
    "links": [{"label": "LinkedIn", "value": ""}, {"label": "GitHub", "value": ""},
              {"label": "Portfolio", "value": ""}, {"label": "Email", "value": ""}, {"label": "Phone", "value": ""}],
    "snippets": [{"label": "Work authorization", "value": ""}, {"label": "Why this company", "value": ""}],
    "notes": "",
}


@app.get("/api/profile")
def get_profile(request: Request):
    """Each person's own quick-copy bar. The admin's starts from the profile.json saved before accounts existed."""
    user = me(request)
    saved = db.get_profile(user["id"])
    if saved is None and user["role"] == "admin" and PROFILE_JSON.exists():
        saved = json.loads(PROFILE_JSON.read_text())
    return saved or DEFAULT_PROFILE


@app.post("/api/profile")
def save_profile(request: Request, body: dict = Body(...)):
    profile = {k: body.get(k, DEFAULT_PROFILE[k]) for k in DEFAULT_PROFILE}
    db.update_user(me(request)["id"], profile=json.dumps(profile))
    return profile


app.mount("/", StaticFiles(directory=ROOT / "static", html=True), name="static")
