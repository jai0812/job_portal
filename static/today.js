// Job Portal · built by JAI SHARMA
// The Today page for signed-in people: what came in since the last visit, five picks for today, a review queue of
// the newest jobs (one at a time: skip, save or apply), today's goal, the chain of days with applications, and how
// this week compares with everyone else's. Everything here reads the same job lists and marks as the Jobs tab.
const Today = (() => {
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  const REGIONS = [["us", "United States"], ["india", "India"], ["canada", "Canada"], ["other", "Other countries"]];
  let region = store.get("sj_today_region", "us");
  if (!REGIONS.some(([r]) => r === region)) region = "us";
  let SINCE = 0, LIST = [], INFO = null, READY = false, VISIBLE = false;
  const FULL = {};       // job id → the full posting (description), for the review card
  const UNDO = [];       // review actions that can be undone: [id, previous status or null for a skip]
  let reviewed = new Set(store.get("sj_reviewed", []));
  const FIELDS = [["", "All fields"], ["swe", "Software"], ["data", "Data & ML"], ["finance", "Finance"], ["it", "IT support"], ["hr", "HR & people"], ["other", "Other"]];
  const SENIOR = /\b(senior|sr\.?|lead|principal|staff|manager|director|head of|vp|vice president|architect|distinguished)\b/i;
  let PREF = store.get("sj_today_pref", null) || { cat: "", level: "entry" };
  const prefOK = (j) => (PREF.level === "any" || (j.level !== "experienced" && !SENIOR.test(j.title)))
    && (!PREF.cat || (j.categories || "").split(",").includes(PREF.cat));

  // ------------------------------------------------------------------ when was the last visit
  // A visit is a browser session: reloading the page doesn't move "since your last visit" forward.
  function lastVisit(now) {
    let prev = Number(sessionStorage.getItem("sj_prev_visit"));
    if (!prev) {
      prev = store.get("sj_last_visit", 0) || now - 86400;
      sessionStorage.setItem("sj_prev_visit", prev);
    }
    store.set("sj_last_visit", now);
    return Math.max(prev, now - 7 * 86400);
  }

  const undecided = (j) => !j.status || j.status === "new";
  const usable = (j) => j.source_type !== "university" && j.url;
  const ageH = (j) => ageOf(j) / 3600;
  const ago = (j) => { const t = ageText(ageOf(j)); return t === "now" ? "just now" : `${t} ago`; };
  const initials = (s) => (s.match(/[A-Za-z0-9]/g) || ["?"]).slice(0, 2).join("").toUpperCase();
  const sponsorLine = (j) => (region !== "us" ? "" : j.h1b === "yes" ? "Posting says it sponsors visas"
    : j.h1b_count ? `${j.h1b_count.toLocaleString()} H-1B approvals in FY2026` : j.h1b === "likely" ? "Likely sponsors H-1B"
    : j.h1b === "no" ? "No visa sponsorship" : j.h1b === "citizen" ? "US citizens only" : "");

  // ------------------------------------------------------------------ today's five
  function rank(j) {
    const fit = Me.score(j);
    return (fit != null ? fit : 50) + (j.top_company ? 8 : 0) + (region === "us" && hasSponsored(j) ? 6 : 0)
      + (region === "us" && ["no", "citizen"].includes(j.h1b) ? -25 : 0) + Math.max(0, 48 - ageH(j)) / 4;
  }
  function pickFive() {
    const day = Me.localDay(), saved = store.get("sj_five", null);
    const byId = new Map(LIST.map((j) => [j.id, j]));
    const key = `${region}|${PREF.cat}|${PREF.level}|${Me.resume ? Me.resume.at : 0}`;
    if (saved && saved.day === day && saved.key === key) {
      const kept = saved.ids.map((id) => byId.get(id)).filter(Boolean);
      if (kept.length === saved.ids.length) return kept;
    }
    const pool = LIST.filter((j) => usable(j) && undecided(j) && prefOK(j) && ageH(j) <= 72).sort((a, b) => rank(b) - rank(a));
    const out = [], seen = new Set();
    for (const j of pool) {
      if (seen.has(j.company)) continue;
      out.push(j); seen.add(j.company);
      if (out.length === 5) break;
    }
    store.set("sj_five", { day, key, ids: out.map((j) => j.id) });
    return out;
  }
  function replaceInFive(id) {
    const s = store.get("sj_five", null);
    if (!s) return;
    const have = new Set(s.ids), companies = new Set(s.ids.map((x) => (LIST.find((j) => j.id === x) || {}).company));
    const next = LIST.filter((j) => usable(j) && undecided(j) && prefOK(j) && ageH(j) <= 72 && !have.has(j.id) && !companies.has(j.company))
      .sort((a, b) => rank(b) - rank(a))[0];
    s.ids = s.ids.map((x) => (x === id ? (next ? next.id : null) : x)).filter(Boolean);
    store.set("sj_five", s);
  }
  function why(j) {
    const out = [];
    if (Me.resume) {
      const sk = Me.skillsIn(j.title).filter((s) => Me.resume.skills.includes(s));
      if (sk.length) out.push(`Your ${sk.slice(0, 3).join(", ")}`);
      else if (Me.resume.roles[0]) out.push(`Fits a ${Me.resume.roles[0]} background`);
    }
    if (j.top_company) out.push("Top company");
    const sp = sponsorLine(j);
    if (sp && !/No visa|citizens/.test(sp)) out.push(sp);
    return out.slice(0, 3);
  }
  function fiveCard(j) {
    const st = stateOf(j), fit = Me.score(j), done = st === "applied";
    return `<article class="pick${done ? " done" : ""}" data-id="${j.id}">
      <button class="pick-chk" data-t="toggle" aria-pressed="${done}" aria-label="${done ? "Applied. Click to undo" : "Mark as applied"}">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5"/></svg></button>
      ${fit != null ? `<span class="fit-ring ${fit >= 75 ? "hi" : fit >= 50 ? "mid" : "lo"}" style="--m:${fit}" title="Resume match from the title and level"><span>${fit}</span></span>`
        : `<span class="co-mark" aria-hidden="true">${esc(initials(j.company))}</span>`}
      <div class="pick-main">
        <h3>${esc(j.title)}</h3>
        <p class="pick-meta"><b>${esc(j.company)}</b><span>${esc(j.location.split(/[;|]/)[0])}</span>${j.salary ? `<span>${esc(j.salary)}</span>` : ""}<span class="t-new">${ago(j)}</span></p>
        ${why(j).length ? `<p class="pick-why">${why(j).map((w) => `<span>${esc(w)}</span>`).join("")}</p>` : ""}
      </div>
      <div class="pick-act">
        ${done ? `<span class="t-done">Applied</span>` : `<a class="btn btn-ink" href="${esc(j.url)}" target="_blank" rel="noopener" data-t="apply">Apply</a>
        <button class="link-btn" data-t="swap" title="Swap this one for another pick">Not for me</button>`}
      </div>
    </article>`;
  }

  // ------------------------------------------------------------------ review queue: the newest jobs, one at a time
  function queue() {
    const five = new Set((store.get("sj_five", {}) || {}).ids || []);
    return LIST.filter((j) => usable(j) && undecided(j) && prefOK(j) && !reviewed.has(j.id) && !(j.alt_ids || []).some((a) => reviewed.has(a)) && !five.has(j.id) && ageH(j) <= 72)
      .sort((a, b) => ageOf(a) - ageOf(b));
  }
  async function full(j) {
    if (!FULL[j.id]) FULL[j.id] = api(`/api/jobs/${encodeURIComponent(j.id)}`).catch(() => ({}));
    return FULL[j.id];
  }
  function excerpt(text) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (!t) return "";
    const cut = t.slice(0, 420);
    return cut.length < t.length ? cut.replace(/\s\S*$/, "") + "…" : cut;
  }
  function reviewCard(j, n, left) {
    const sp = sponsorLine(j), fit = Me.score(j);
    return `<article class="rv-card" data-id="${j.id}" tabindex="-1">
      <header class="rv-head">
        <span class="co-mark lg" aria-hidden="true">${esc(initials(j.company))}</span>
        <div><b class="rv-co">${esc(j.company)}</b><span class="muted">${esc(j.location)}</span></div>
        <span class="rv-count">${reviewedToday() ? `${reviewedToday()} reviewed today` : "Newest first"}</span>
      </header>
      <h3 class="rv-title">${esc(j.title)}</h3>
      <dl class="rv-facts">
        <div><dt>Posted</dt><dd>${ago(j)}</dd></div>
        <div><dt>Level</dt><dd>${esc(LEVEL_LABEL[j.level] && LEVEL_LABEL[j.level] !== "—" ? LEVEL_LABEL[j.level] : "Not stated")}</dd></div>
        ${j.salary ? `<div><dt>Pay</dt><dd>${esc(j.salary)}</dd></div>` : ""}
        ${sp ? `<div><dt>Visa</dt><dd class="${/No visa|citizens/.test(sp) ? "bad" : ""}">${esc(sp)}</dd></div>` : ""}
        ${fit != null ? `<div><dt>Match</dt><dd><b>${fit}%</b> from the title</dd></div>` : ""}
      </dl>
      <div class="rv-body" id="rv-body"><p class="muted">Loading the description…</p></div>
    </article>`;
  }
  async function fillReview(j) {
    const f = await full(j), box = $("#rv-body");
    if (!box || box.closest(".rv-card").dataset.id !== j.id) return;
    const text = f.description || "";
    let skills = "";
    if (Me.resume && text) {
      const want = Me.skillsIn(`${j.title}\n${text}`), have = new Set(Me.resume.skills);
      const yes = want.filter((s) => have.has(s)), no = want.filter((s) => !have.has(s));
      if (want.length) skills = `<div class="rv-skills">${yes.map((s) => `<span class="ok">${esc(s)}</span>`).join("")}${no.map((s) => `<span class="no" title="In the posting, not in your resume">${esc(s)}</span>`).join("")}</div>`;
    }
    box.innerHTML = text ? `${skills}<p>${esc(excerpt(text))}</p>` : `<p class="muted">The employer's site has the full description.</p>`;
  }
  function drawReview() {
    const box = $("#rv");
    if (!box) return;
    const q = queue();
    $("#rv-left").textContent = q.length ? `${q.length.toLocaleString()} to review from the last 3 days` : "";
    $("#rv-undo").disabled = !UNDO.length;
    if (!q.length) {
      box.innerHTML = `<div class="rv-empty"><b>You're caught up.</b><p>Every job from the last 3 days has been looked at. New ones arrive through the day; they'll show here.</p></div>`;
      $("#rv-actions").classList.add("hidden");
      return;
    }
    $("#rv-actions").classList.remove("hidden");
    const j = q[0];
    box.innerHTML = reviewCard(j, 1, q.length);
    $("#rv-apply").href = j.url;
    fillReview(j);
    if (q[1]) full(q[1]);  // get the next description ready
  }
  function current() {
    const c = $("#rv .rv-card");
    return c && LIST.find((j) => j.id === c.dataset.id);
  }
  function leave(cls) {
    const c = $("#rv .rv-card");
    if (!c || matchMedia("(prefers-reduced-motion: reduce)").matches) return Promise.resolve();
    c.classList.add(cls);
    return new Promise((ok) => setTimeout(ok, 160));
  }
  function reviewedToday() { const r = store.get("sj_rv_day", {}); return r.day === Me.localDay() ? r.n : 0; }
  function countReview() { store.set("sj_rv_day", { day: Me.localDay(), n: reviewedToday() + 1 }); }
  async function act(what) {
    const j = current();
    if (!j) return;
    countReview();
    if (what === "skip") {
      await leave("out-l");
      reviewed.add(j.id); store.set("sj_reviewed", [...reviewed].slice(-4000));
      UNDO.push([j.id, null]);
      drawReview();
    } else if (what === "save") {
      await leave("out-d");
      UNDO.push([j.id, j.status || "new"]);
      await setStatus(j.id, "saved");
      toast("Saved. Find it under Status → Saved in Jobs.");
    } else if (what === "apply") {
      UNDO.push([j.id, j.status || "new"]);
      await leave("out-r");
      await setStatus(j.id, "applied");
    }
    $("#rv .rv-card") && $("#rv .rv-card").focus({ preventScroll: true });
  }
  async function undo() {
    const last = UNDO.pop();
    if (!last) return;
    const [id, prev] = last;
    if (prev == null) { reviewed.delete(id); store.set("sj_reviewed", [...reviewed]); drawReview(); }
    else await setStatus(id, prev);
    toast("Undone");
  }

  // ------------------------------------------------------------------ the right column
  function goalPanel() {
    const c = Me.counts(), goal = Me.goal, done = Math.min(c.today, goal), r = 46, len = 2 * Math.PI * r;
    const [head, sub] = Me.nudge(c);
    return `<div class="panel goal">
      <svg class="goal-ring" viewBox="0 0 112 112" aria-hidden="true"><circle cx="56" cy="56" r="${r}" class="track"/>
        <circle cx="56" cy="56" r="${r}" class="fill${done >= goal ? " full" : ""}" stroke-dasharray="${(len * done / goal).toFixed(1)} ${len.toFixed(1)}" transform="rotate(-90 56 56)"/></svg>
      <div class="goal-n" aria-label="${c.today} of ${goal} applications today"><b>${c.today}</b><span>of ${goal} today</span></div>
      <div class="goal-t"><h3>${head}</h3><p>${sub}</p>
        <p class="muted small">${c.week} this week · ${c.total.toLocaleString()} in total · <button class="link-btn" id="td-goal">Change goal</button></p></div>
    </div>`;
  }
  function chain() {
    const per = {};
    for (const m of Object.values(MARKS)) if (m && APPLIED.has(m[0]) && m[2]) { const k = Me.localDay(new Date(m[2] * 1000)); per[k] = (per[k] || 0) + 1; }
    const today = new Date(); today.setHours(12, 0, 0, 0);
    const end = new Date(today); end.setDate(end.getDate() + (6 - (today.getDay() + 6) % 7));  // Sunday of this week
    const cells = [], months = [];
    let run = 0, counting = true;
    for (let i = 0; i < 16 * 7; i++) {
      const d = new Date(end); d.setDate(end.getDate() - (16 * 7 - 1 - i));
      const k = Me.localDay(d), n = per[k] || 0, future = d > today;
      const lv = future ? "f" : n >= 5 ? 3 : n >= 3 ? 2 : n >= 1 ? 1 : 0;
      cells.push(`<i class="c${lv}${k === Me.localDay() ? " now" : ""}" title="${d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}: ${future ? "" : n ? `${n} applied` : "none"}"></i>`);
      if (d.getDate() <= 7 && (d.getDay() + 6) % 7 === 0) months.push([Math.floor(i / 7), d.toLocaleDateString(undefined, { month: "short" })]);
    }
    for (let i = 0; i < 400; i++) {  // days in a row with an application, ending today (or yesterday, if today has none yet)
      const d = new Date(today); d.setDate(d.getDate() - i);
      const n = per[Me.localDay(d)] || 0;
      if (n) run++; else if (i > 0) break;
    }
    return `<div class="panel chain">
      <div class="panel-h"><h3>Application days</h3><span class="muted small">${run ? `${run}-day run` : "Apply today to start a run"}</span></div>
      <div class="chain-grid" role="img" aria-label="Days with applications over the last 16 weeks">${cells.join("")}</div>
      <div class="chain-foot"><span class="chain-m">${months.map(([w, m]) => `<span style="grid-column:${w + 1}">${m}</span>`).join("")}</span>
        <span class="chain-key">Less <i class="c0"></i><i class="c1"></i><i class="c2"></i><i class="c3"></i> More</span></div>
    </div>`;
  }
  function standing() {
    const s = INFO && INFO.standing, c = Me.counts();
    const next = Me.MILESTONES.find((m) => m > c.total), prev = [...Me.MILESTONES].reverse().find((m) => m <= c.total) || 0;
    return `<div class="panel stand">
      ${s ? `<div class="stand-top"><b class="stand-n">${s.pct}%</b><p>of active job seekers on the portal have applied to fewer jobs than you this week.${s.step ? ` <b>${s.step.more} more</b> puts you ahead of ${s.step.pct}%.` : ""}</p></div>`
        : `<div class="stand-top"><b class="stand-n">${(INFO ? INFO.mine : c.week).toLocaleString()}</b><p>applications this week.</p></div>`}
      ${next ? `<div class="mile"><div class="mile-h"><span>Next milestone: <b>${next}</b> applications</span><span class="muted">${next - c.total} to go</span></div>
        <div class="mile-bar"><i style="width:${Math.round(100 * (c.total - prev) / (next - prev))}%"></i></div></div>` : ""}
    </div>`;
  }

  // ------------------------------------------------------------------ page
  function greeting() {
    const h = new Date().getHours(), name = (STATUS.me && STATUS.me.username || "").split(/[@._\s]/)[0];
    return `${h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"}${name ? `, ${esc(name.charAt(0).toUpperCase() + name.slice(1))}` : ""}.`;
  }
  function countdown() {
    const el = $("#td-next");
    if (!el || !INFO || !INFO.next_check) return;
    const left = Math.round(INFO.next_check - Date.now() / 1000);
    el.innerHTML = left > 0 ? `Next check of ${INFO.fast_sites} top employers in <b>${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}</b>` : "Checking top employers now";
  }
  function draw() {
    if (!READY) return;
    const fresh = LIST.filter((j) => usable(j) && prefOK(j) && (j.first_seen || 0) > SINCE).length;
    const five = pickFive();
    const since = new Date(SINCE * 1000), sameDay = Me.localDay(since) === Me.localDay();
    const when = sameDay ? `since ${since.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` : "since your last visit";
    $("#td-date").textContent = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
    const kind = [PREF.level === "entry" ? "entry-level" : "", { swe: "software", data: "data", finance: "finance", it: "IT support", hr: "HR" }[PREF.cat] || ""].filter(Boolean).join(" ");
    $("#td-h").innerHTML = `${greeting()} <span class="nb">${fresh.toLocaleString()} new</span> <span class="nb">${esc(kind)}</span> job${fresh === 1 ? "" : "s"} ${when}${five.length ? ` — <mark>${five.length} picked for you.</mark>` : "."}`;
    $("#td-five-sub").textContent = Me.resume ? "Ranked by your resume, freshness and sponsorship" : "Ranked by freshness, top companies and sponsorship. Add your resume to rank by fit.";
    $("#td-five").innerHTML = five.length ? five.map(fiveCard).join("") : `<p class="muted">No fresh picks right now. Check the review queue or the full job list.</p>`;
    $("#td-side").innerHTML = goalPanel() + chain() + standing();
    $("#td-goal").onclick = Me.setGoal;
    $("#td-resume").textContent = Me.resume ? "Resume match on" : "Add your resume";
    $("#td-alerts").textContent = Me.alerts && Me.alerts.searches.length ? `Alerts on (${Me.alerts.searches.length})` : "Set up alerts";
    $("#td-all").textContent = `See all ${fresh.toLocaleString()} new in Jobs`;
    drawReview();
    countdown();
  }
  async function load() {
    await window.JOBS_READY;  // the person's own marks (applied, saved…) come with the job list
    INFO = await api(`/api/me/today?since=${Math.floor(mondayStart() / 1000)}`).catch(() => null);
    LIST = await ensureRegion(region);
    READY = true;
    draw();
  }
  function mondayStart() { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d.getTime(); }

  function bind() {
    $("#td-region").innerHTML = REGIONS.map(([v, l]) => `<option value="${v}" ${v === region ? "selected" : ""}>${l}</option>`).join("");
    $("#td-region").onchange = async (e) => { region = e.target.value; store.set("sj_today_region", region); READY = false; await load(); };
    $("#td-field").innerHTML = FIELDS.map(([v, l]) => `<option value="${v}" ${v === PREF.cat ? "selected" : ""}>${l}</option>`).join("");
    $("#td-level").innerHTML = [["entry", "Entry level & internships"], ["any", "Any level"]].map(([v, l]) => `<option value="${v}" ${v === PREF.level ? "selected" : ""}>${l}</option>`).join("");
    const setPref = () => { PREF = { cat: $("#td-field").value, level: $("#td-level").value }; store.set("sj_today_pref", PREF); draw(); };
    $("#td-field").onchange = setPref; $("#td-level").onchange = setPref;
    $("#td-five").addEventListener("click", async (e) => {
      const el = e.target.closest("[data-t]"), card = e.target.closest(".pick");
      if (!el || !card) return;
      const j = LIST.find((x) => x.id === card.dataset.id);
      if (el.dataset.t === "apply") { if (stateOf(j) !== "applied") setStatus(j.id, "applied"); }
      else if (el.dataset.t === "toggle") { e.preventDefault(); setStatus(j.id, stateOf(j) === "applied" ? "new" : "applied"); }
      else if (el.dataset.t === "swap") { replaceInFive(j.id); draw(); }
    });
    $("#rv-skip").onclick = () => act("skip");
    $("#rv-save").onclick = () => act("save");
    $("#rv-apply").onclick = () => act("apply");  // the link itself opens the posting in a new tab
    $("#rv-undo").onclick = undo;
    $("#td-resume").onclick = Me.openResume;
    $("#td-alerts").onclick = Me.openAlerts;
    $("#td-all").onclick = () => {
      const tab = { us: "jobs", india: "india", canada: "canada", other: "world" }[region];
      F.age = NOW - SINCE <= 86400 ? 24 : 72; F.status = "todo"; F.cat = PREF.cat; $("#f-status").value = "todo";
      SORT = { key: "posted", asc: false }; showTab(tab); renderJobs();
    };
    document.addEventListener("keydown", (e) => {
      if (!VISIBLE || e.metaKey || e.ctrlKey || e.altKey || (e.target.closest && e.target.closest("input, textarea, select, [contenteditable], dialog[open]"))) return;
      const k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "x") { e.preventDefault(); act("skip"); }
      else if (k === "s" || k === "arrowdown") { e.preventDefault(); act("save"); }
      else if (k === "arrowright" || k === "a") {  // opens the posting like a click on Apply would
        const j = current();
        if (!j) return;
        e.preventDefault();
        window.open(j.url, "_blank", "noopener");
        act("apply");
      } else if (k === "z" || k === "u") { e.preventDefault(); undo(); }
    });
    setInterval(countdown, 1000);
  }

  let bound = false;
  return {
    async show() {
      VISIBLE = true;
      if (!bound) { bound = true; bind(); }
      if (!SINCE) SINCE = lastVisit(Math.floor(Date.now() / 1000));
      if (!READY) await load(); else draw();
    },
    hide() { VISIBLE = false; },
    onChange() { if (READY && VISIBLE) draw(); },
    reload() { READY = false; if (VISIBLE) load(); },
  };
})();
