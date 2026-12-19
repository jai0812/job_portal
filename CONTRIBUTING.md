# Working on the SharmaJai Job Portal

This guide is for people changing the code. The [README](README.md) describes what the site does for job seekers,
[docs/GUIDE.md](docs/GUIDE.md) explains every feature, and [DEPLOY.md](DEPLOY.md) covers putting a copy online.
Read this one before your first change.

The live site is **<https://jobs.sharmajai.com>**. It runs from the `main` branch of this repository.

## The whole thing in one minute

The portal is a single Python web server with a single SQLite file, plus a dashboard written in plain HTML, CSS and
JavaScript. It has no build step, no framework on the front end and no separate database server.

```mermaid
flowchart LR
    subgraph Sources
      G[GitHub job lists<br/>config/sources.yaml]
      C[Employers' career sites<br/>Workday · Greenhouse · Lever · Ashby…]
      U[University career sites]
      J[Job Bank Canada]
      A[LinkedIn via Apify<br/>admin only, paid]
    end
    G & C & U & J & A --> F[app/fetchers/*]
    F --> B[classify.build<br/>one row per link:<br/>sector · level · H-1B wording]
    B --> DB[(data/jobs.db<br/>jobs · marks · users)]
    DB --> L[_build_jobs<br/>child process, streaming]
    L --> Z[gzipped list per tab<br/>data/jobs_cache_*.json.gz]
    Z --> P[Browser<br/>static/app.js]
    DB -- your marks only --> P
```

1. **Fetching** ([app/refresh.py](app/refresh.py)): every 30 minutes the server reads every source. Every 10 minutes
   it re-reads a "fast lane" of top companies and the GitHub lists. Both intervals are set in `config/sources.yaml`.
2. **Tagging** ([app/classify.py](app/classify.py)): each posting becomes a row with a category (software, data,
   finance, HR, IT), a level (internship, early career, experienced), what the posting says about visas, and so on.
   A job's id is a hash of its link, so the same posting found under two different links is two rows.
3. **Storing** ([app/db.py](app/db.py)): `upsert_jobs` inserts new rows and updates existing ones. When several lists
   have the same link, the row keeps the most precise posted date and records every list in `sources`.
4. **Building the lists** (`_build_jobs` in [app/main.py](app/main.py)): after each refresh a short-lived child
   process reads the jobs from the last 45 days, adds the H-1B counts, finance firm, country and region, and writes
   one gzipped JSON file per tab (US, India, Canada, other countries), plus slimmer copies for guests. It also writes
   the home page's board. Postings that reach the portal under several links are written once here (see
   `_duplicates`); the other copies' ids travel along as `alt_ids`.
5. **Serving**: `/api/jobs?region=us` sends the prebuilt file as it is. Each person's marks (applied, waiting,
   declined, notes) live in the `marks` table and come separately from `/api/jobs/mine`. The page merges them into
   the list (`applyMarks` in `static/app.js`).

### Why it's built this way

The server is a free cloud VM with **1 GB of memory**, and about 200,000 jobs in the lists. Some code looks
more careful than you might expect because of that:

- **Never hold every job in memory.** `db.iter_jobs` yields one row at a time, and `_build_jobs` writes each job
  straight into its files. A dict of small keys for every job is fine; a list of full rows with their descriptions
  is not. The build runs in a child process (`_build_jobs_isolated`) because a long-running Python process never
  returns memory it has used.
- **Be polite to career sites.** Workday sites are read one at a time and back off after a "429 Too Many Requests".
  Don't add parallel requests to a fetcher without checking how that site throttles.
- **Prebuilt lists, marks sent separately.** A page load only sends a ready-made gzipped file and a small dict of
  marks. Anything that changes per user belongs in `marks` or `users`, never in the built lists.

## Map of the code

| Path | What it does |
|---|---|
| `app/main.py` | The FastAPI app: security middleware, every `/api/...` route, background loops (refresh, fast lane, alerts, self-check) and the list build |
| `app/db.py` | SQLite schema and every query. Tables: `jobs`, `marks` (per-user status), `users`, `fetch_log`, `meta`, `startups`, `startup_news` |
| `app/refresh.py` | Which sources to fetch and when; runs fetchers in parallel pools |
| `app/fetchers/github.py` | Reads GitHub job lists: SimplifyJobs-style `listings.json`, Markdown or HTML tables, JSON files, one-section-per-company READMEs |
| `app/fetchers/careers.py` | Career-site systems: Workday, Greenhouse, Lever, Ashby, SmartRecruiters, Oracle, Eightfold, Phenom, Workable, plus Amazon, Microsoft and TikTok's own APIs |
| `app/fetchers/jobbank.py`, `apify.py`, `handshake.py` | Job Bank Canada; LinkedIn through Apify (paid, admin only); the admin's own Handshake import |
| `app/classify.py` | Turns raw fields into a row: `job_id`, category, level, H-1B wording, contract / part-time, pay terms |
| `app/geo.py` | Works out country and region from a location string ("Toronto, ON" is Canada, "Ontario, CA" is California) |
| `app/h1b.py`, `app/finance.py`, `app/citizen.py` | USCIS FY2026 H-1B approvals per employer; finance firm matching; citizens-only / clearance detection |
| `app/auth.py`, `app/google_login.py` | Passwords (scrypt), sessions, lockouts; Sign in with Google |
| `app/alerts.py`, `app/user_alerts.py` | The admin's alerts and each user's own job alerts (ntfy, Telegram) |
| `app/patterns.py` | "When does this company usually post", measured from career-site timestamps |
| `app/startups.py` | The Startups tab (YC, SEC funding filings, news) |
| `app/readme.py` | Rewrites the "Live snapshot" part of README.md |
| `static/index.html`, `static/app.js` | The signed-in app: job tabs, filters, status box, Analytics, Settings, Users |
| `static/today.js`, `static/me.js` | The Today page (five picks and the review queue); resume match, streak and progress |
| `static/home.html`, `home.js`, `docs.html`, `login.html` | Public home page, documentation page, sign-in and sign-up |
| `config/*.yaml` | Everything you'd want to add to without touching code: GitHub lists, companies and their feeds, finance firms, universities |
| `deploy/` | Scripts the maintainer uses to set up and update the server |
| `scripts/` | Command-line fetch, setting the admin password, going online with Cloudflare |

## Run it on your computer

Requirements: Python 3.11+ on macOS or Linux.

```bash
git clone https://github.com/jai0812/job_portal.git
cd job_portal
./run.sh
```

`run.sh` creates `.venv`, installs `requirements.txt`, copies `.env.example` to `.env` and starts the server at
<http://localhost:8787>. With no password set, the portal only listens on your own computer, and you're signed in
as the admin automatically.

The first start fetches every source, which takes a while. After that the job lists are built in the background.
Useful switches (environment variables):

| Variable | Use |
|---|---|
| `PORTAL_NO_REFRESH=1` | Don't fetch anything; serve what's already in the database. Use it while working on the page or the API. |
| `PORTAL_DATA_DIR=/some/folder` | Use another folder for `jobs.db` and the built lists, e.g. a throwaway copy you can break. |
| `PORT=8790` | Another port, if 8787 is taken. |

To fetch once from the command line instead: `.venv/bin/python scripts/fetch_jobs.py`.
To rebuild the lists right away after changing `_build_jobs` or `_enrich_iter`:

```bash
.venv/bin/python -c "from app import main; main._build_jobs()"
```

The page picks up the new lists on its next reload.

## Making a change

1. **Branch from `main`**: `git switch -c your-name/short-description`. Don't commit straight to `main`: it is
   what the live site runs.
2. **Keep the style of the code around you.** Most modules start with the line `# Job Portal · built by JAI SHARMA`,
   so keep it at the top of new Python files. Comments explain *why* in plain English (look at `_build_jobs` or
   `db.iter_jobs`). Type hints are light, and there's no formatter config: match the existing line length (≈ 120).
   The front end is plain browser JavaScript (no modules, no npm) with small `$` / `$$` helpers for `querySelector`. Don't add a framework or a build step.
3. **Check it yourself.** There's no automated test suite yet, so:
   - Python: `.venv/bin/python -c "import app.main"` catches import and syntax errors. Then run the server and use
     the feature.
   - JavaScript: `node --check static/app.js` for syntax, then click through the page with the browser console open.
   - Anything that touches the job list: compare row counts per tab before and after (each tab's file is
     `data/jobs_cache_<region>.json.gz`), and watch memory if you add work per job.
   - Anything that touches marks: test with a second, non-admin account (create one from the 👤 Users tab after
     setting a password with `scripts/set_password.py`, or sign up). Non-admins can't reach `/api/alerts`,
     `/api/sources`, `/api/users`, `/api/apify` or `/api/handshake` (see `ADMIN_PATHS` in `app/main.py`).
4. **Commit messages** say what changed for someone using the site, in one line, e.g.
   *"Show each posting once when several lists link it under different URLs"*. Add a short body if the reason
   isn't obvious.
5. **Open a pull request into `main`** and describe what you checked and how. `main` is protected: nobody but
   Jai can push to it directly, and a pull request can only be merged after Jai approves it (he's the code owner
   for every file, see `.github/CODEOWNERS`). Jai merges and deploys. If he asks for changes, push more commits
   to the same branch.

### Common tasks

- **Add a GitHub job list:** add an entry under `github:` in `config/sources.yaml` (`name`, `url`, optional
  `level`, `category`, `path` or `json`). Run the fetch and check the counts in `fetch_log`
  (`sqlite3 data/jobs.db "select * from fetch_log order by last_run desc limit 5"`).
- **Add an employer's career site:** add it to `config/more_companies.yaml` (or `finance_firms.yaml`,
  `canada_companies.yaml`) with its `feeds`, e.g. `{type: greenhouse, board: stripe}`. The supported `type`s are
  the keys of `FETCHERS` in `app/fetchers/careers.py`. `tech_only: true` keeps only IT, software, data and ML roles.
- **A new career-site system:** write a function in `careers.py` that pages through the site's API and hands each posting to
  `Sink.add` (which applies the date cutoff, the region caps and `tech_only`), add it to `FETCHERS`, and give it a
  timeout and a page limit.
- **A new filter or column:** add the field in `_enrich_iter` (server), then the filter in `matches()` and the
  chips in `renderJobs()` in `static/app.js`. Fields guests may see must also be listed in `GUEST_FIELDS`.

## Things not to do

- **Never commit `.env` or anything in `data/`.** They hold API keys, the password hash, the session secret and
  every user's data. `.gitignore` already excludes them; double-check `git status` before committing.
- Don't put real people's data (emails, applications, a copy of the database) in issues, pull requests or test files.
- Don't edit README.md between the `LIVE:START` and `LIVE:END` markers: the portal rewrites that part itself.
- Don't load all jobs, or all descriptions, into memory at once (see "Why it's built this way").
- Don't change a job's id scheme (`classify.job_id`) casually: every user's marks are keyed by those ids.
- Don't add paid API calls (Apify, LLM APIs) that run without the admin asking for them.

## Deploying

Only the maintainer deploys. After a pull request is merged into `main`, the server is updated with
`deploy/update_server.sh` (it pulls `main`, installs requirements and restarts the service), and
`deploy/status.sh` checks its health. The first list build after a restart takes several minutes, and pages keep
serving the previous lists until it finishes.

## Questions

Open an issue or a draft pull request on GitHub and mention @jai0812.
