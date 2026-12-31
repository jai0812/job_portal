// Explore views: the Business & Finance, Trading firms and AI companies tabs (the US job list seen through the
// company directory and the job titles), and the Companies tab (the whole directory, searchable, with every career
// link and whether the portal reads each site). Loaded before app.js; uses its helpers ($, esc, F, renderJobs…)
// only once the page is running.

const Explore = (() => {
  let DIR = null, BY = {}, SEC = {}, SUB = {}, LOADING = null;

  // ---------------------------------------------------------------- the directory
  function ensure() {
    if (DIR) return Promise.resolve(DIR);
    return (LOADING ||= api("/api/directory").then((d) => {
      DIR = d;
      d.sectors.forEach((s) => { SEC[s.key] = s; s.subs.forEach((x) => (SUB[`${s.key}.${x.key}`] = x)); });
      d.companies.forEach((c) => (BY[c.id] = c));
      return d;
    }));
  }
  const co = (j) => (j.dir && BY[j.dir]) || null;
  const subLabel = (sector, s) => (SUB[`${sector}.${s}`] || {}).label || s;

  // ---------------------------------------------------------------- what a job title is
  const TECH = /\b(software|engineer|engineering|developer|programmer|sre|devops|firmware|hardware|electrical|mechanical|nurse|rn|lpn|physician|pharmacist|technician|driver|warehouse|cashier|machine learning|data scientist|scientist|it support|help ?desk|network admin|system admin|sysadmin|executive assistant|administrative assistant|receptionist|security officer|custodian)\b/i;
  const BIZ = [
    ["ib", "Investment banking", /investment bank|\bibd\b|\bm&a\b|mergers|capital markets|leveraged finance|\b[ed]cm\b|restructuring|coverage (banker|analyst)|banking (summer )?(analyst|associate)|corporate finance advisory|public finance/i],
    ["st", "Sales & trading", /sales (&|and) trading|\btrader\b|trading (analyst|associate|assistant|desk|intern)|\bmarkets (analyst|associate|summer)|global markets|structuring|\bstrats?\b|securities sales|institutional sales|fixed income|equities|\bfx\b|commodit/i],
    ["research", "Equity & investment research", /equity research|investment research|credit research|(sell|buy)[- ]side|(fundamental|macro) research|research analyst|investment strategist/i],
    ["am", "Asset & wealth management", /asset management|wealth|portfolio (analyst|manager|associate|specialist)|investment (analyst|associate|management|specialist)|financial advis|private bank|fund (accounting|analyst|administrat)|client (associate|service)|relationship (manager|associate)/i],
    ["pe", "Private equity & venture", /private equity|venture|growth equity|private credit|private markets|real estate (investment|acquisition|private)|acquisitions (analyst|associate)|investment team|deal team/i],
    ["corpfin", "Corporate finance & FP&A", /fp&a|financial (planning|analyst|reporting)|finance (analyst|associate|intern|manager|rotation|program)|treasury|corporate (finance|development)|controller|revenue (analyst|operations)|pricing analyst|business finance|strategic finance|\bcfo\b/i],
    ["acct", "Accounting, audit & tax", /accountant|accounting|\baudit|\btax\b|assurance|\bcpa\b|bookkeep|payroll|accounts (payable|receivable)|reconciliation/i],
    ["consult", "Consulting & strategy", /consult|strategy|strategic|management associate|transformation|business analyst|associate consultant/i],
    ["risk", "Risk, credit & compliance", /\brisk\b|credit (analyst|officer|risk|underwrit)|underwrit|compliance|\baml\b|\bkyc\b|fraud|regulatory|model (validation|risk)|actuar/i],
    ["ops", "Business & operations", /business (operations|intelligence|analyst)|operations (analyst|associate|manager|specialist|coordinator)|bizops|biz ops|supply chain|procurement|sourcing|logistics|program (analyst|coordinator)|analytics analyst|data analyst/i],
    ["econ", "Economics & policy", /econom|\bpolicy\b|public affairs|government (affairs|relations)|legislative|research assistant/i],
    ["pm", "Product management", /product (manager|management|owner|analyst|associate|lead)|\bapm\b/i],
    ["mkt", "Marketing & brand", /marketing|\bbrand\b|growth|communications|public relations|social media|content (strategist|marketing|creator)|merchandis|e-?commerce/i],
    ["sales", "Sales & business development", /\bsales\b|business development|account (executive|manager)|\b[bs]dr\b|partnerships?\b|customer success|client (partner|executive)/i],
    ["lead", "Rotational & leadership programs", /rotation|leadership (development )?program|\bldp\b|graduate (program|scheme)|(analyst|associate|development) program|management trainee|early (careers|talent) program/i],
  ];
  const STRONG = /investment bank|private equity|wealth|equity research|sales (&|and) trading|\btrader\b|fp&a|treasury|underwrit|actuar|audit|\btax\b/i;
  const STAGES = [["intern", "Internships"], ["mba", "MBA"], ["grad", "Analyst & new grad"], ["exp", "Experienced"]];
  const FIRMS = [["ib", "Investment banks"], ["banks", "Banks"], ["am", "Asset & wealth managers"], ["pe", "Private equity & VC"],
    ["trading", "Trading firms & hedge funds"], ["consulting", "Consulting & accounting"], ["findata", "Data, exchanges & ratings"],
    ["insurance", "Insurers"], ["fintech", "Fintech"], ["corp", "Companies (in-house roles)"]];

  function bizOf(j) {
    if (j._biz !== undefined) return j._biz;
    const t = j.title || "";
    const tracks = BIZ.filter(([, , rx]) => rx.test(t)).map(([k]) => k);
    if (!tracks.length || (TECH.test(t) && !STRONG.test(t))) return (j._biz = null);
    const stages = [];
    if (/\bmba\b|post-?mba|summer associate/i.test(t)) stages.push("mba");
    if (j.level === "internship" || /\bintern|summer analyst|co-?op\b|placement/i.test(t)) stages.push("intern");
    if (!stages.length && (j.level === "early_career" || /\banalyst\b|new grad|graduate|entry|junior|associate\b/i.test(t)) && j.level !== "experienced") stages.push("grad");
    if (j.level === "experienced" && !stages.length) stages.push("exp");
    const c = co(j);
    let firm = c ? c.sector : "corp";
    if (!FIRMS.some(([k]) => k === firm)) firm = "corp";
    return (j._biz = { tracks, stages, firm });
  }

  const TR_ROLES = [["qt", "Quant trader"], ["qr", "Quant researcher"], ["dev", "Software & quant dev"], ["hw", "FPGA & hardware"], ["ops", "Trading ops, risk & business"], ["other", "Other"]];
  function trRole(t) {
    if (/fpga|hardware|asic|\bnetwork engineer|electrical|low[- ]latency (hw|hardware)/i.test(t)) return "hw";
    if (/\btrad(er|ing (analyst|associate|intern))|quant(itative)? trad|market mak|\bexecution trader/i.test(t)) return "qt";
    if (/quant(itative)? research|researcher|research (scientist|analyst|intern)|\balpha\b|strategist|\bstrats?\b|statistic/i.test(t)) return "qr";
    if (/software|developer|engineer|quant(itative)? dev|\bswe\b|infrastructure|\bsre\b|devops|data (engineer|platform)|machine learning|systems/i.test(t)) return "dev";
    if (/operations|\brisk\b|compliance|middle office|trade support|settlement|business|analyst|finance|accounting|legal|recruit|talent|investor relations/i.test(t)) return "ops";
    return "other";
  }
  function tradingOf(j) {
    if (j._tr !== undefined) return j._tr;
    const c = co(j);
    if (!c) return (j._tr = null);
    let s = null, t = c.t;
    if (c.sector === "trading") s = c.s;
    else {
      const a = c.also.find((x) => x.sector === "trading");
      if (a && /trad|quant|pricing|strat/i.test(j.title || "")) { s = a.s; t = a.t; }
    }
    return (j._tr = s ? { s, t, role: trRole(j.title || "") } : null);
  }

  const AI_ROLES = [["research", "Research"], ["mle", "ML / AI engineering"], ["swe", "Software & infrastructure"], ["product", "Product & design"], ["gtm", "Go-to-market & business"], ["other", "Other"]];
  const AI_TITLE = /machine learning|\bml\b|\bai\b|artificial intelligence|\bllm|research scientist|deep learning|gemini|generative|gen ?ai|applied scientist|autonomy|computer vision|robotics|perception/i;
  function aiRole(t) {
    if (/research (scientist|engineer)|researcher|member of (the )?technical staff|\bmts\b|scientist/i.test(t)) return "research";
    if (/machine learning|\bml\b|\bai engineer|applied (ai|ml)|deep learning|\bllm|inference|model (training|serving)|computer vision|perception/i.test(t)) return "mle";
    if (/solutions|forward deployed|\bsales\b|account (executive|manager)|customer|partnerships?|go[- ]to[- ]market|\bgtm\b/i.test(t)) return "gtm";
    if (/product (manager|management|lead|owner)|designer|\bdesign\b|\bux\b/i.test(t)) return "product";
    if (/software|engineer|developer|infrastructure|\bsre\b|security|platform|backend|frontend|full[- ]?stack|data (engineer|platform)|devops|firmware|hardware|robotics/i.test(t)) return "swe";
    if (/marketing|business|operations|finance|legal|policy|recruit|people|talent|strategy|communications|counsel|analyst/i.test(t)) return "gtm";
    return "other";
  }
  function aiOf(j) {
    if (j._ai !== undefined) return j._ai;
    const c = co(j);
    if (!c) return (j._ai = null);
    let s = null, t = c.t;
    if (c.sector === "ai") s = c.s;
    else {
      const a = c.also.find((x) => x.sector === "ai");
      if (a && AI_TITLE.test(j.title || "")) { s = a.s; t = a.t; }
    }
    return (j._ai = s ? { s, t, role: aiRole(j.title || "") } : null);
  }

  // ---------------------------------------------------------------- filtering (called from matches() in app.js)
  function test(j, skip) {
    if (!DIR) return false;
    if (F.view === "biz") {
      const b = bizOf(j);
      if (!b) return false;
      if (skip !== "vt" && F.vt && !b.tracks.includes(F.vt)) return false;
      if (skip !== "vs" && F.vs && !b.stages.includes(F.vs)) return false;
      if (skip !== "vf" && F.vf && b.firm !== F.vf) return false;
      return true;
    }
    const x = F.view === "trading" ? tradingOf(j) : aiOf(j);
    if (!x) return false;
    if (skip !== "vt" && F.vt && x.role !== F.vt) return false;
    if (skip !== "vf" && F.vf && x.s !== F.vf) return false;
    if (skip !== "vtier" && F.vtier && String(x.t) !== String(F.vtier)) return false;
    if (skip !== "vco" && F.vco && j.dir !== F.vco) return false;
    return true;
  }

  // ---------------------------------------------------------------- the tab heads
  const VIEWS = {
    biz: ["Business & Finance", "Jobs for economics, business, BBA and MBA students: investment banking, sales & trading, research, asset management, PE, corporate finance, consulting, accounting, risk, operations, product and marketing. Picked from the job title, at every kind of company. Pick a track, then a stage."],
    trading: ["Trading firms", "Market makers, prop shops, quant and multi-strategy funds, crypto and commodity traders. Firms are ranked by tier (1 = the best known and most selective). These firms keep roles open for months, so every role still on their site is listed, not just the last 30 days."],
    ai: ["AI companies", "Frontier labs, AI chips and cloud, coding tools, agents, enterprise AI, and AI in health, finance, robotics, media and defense. Companies are ranked by tier inside each field (1 = the leaders). Big tech shows here only for its AI roles."],
  };
  function row(label, key, items, count) {
    return `<div class="xrow"><span class="xlabel">${esc(label)}</span><div class="chips">${items.map(([v, l]) => {
      const n = count(v);
      if (v !== "" && !n && String(F[key]) !== String(v)) return "";
      return `<button class="chip ${String(F[key] ?? "") === String(v) ? "on" : ""}" data-k="${key}" data-v="${esc(v)}">${esc(l)}<small>${n.toLocaleString()}</small></button>`;
    }).join("")}</div></div>`;
  }
  function head(base) {
    if (!DIR) { ensure().then(() => renderJobs()); return `<p class="muted">Loading the company directory…</p>`; }
    const [title, blurb] = VIEWS[F.view];
    let rows = "";
    if (F.view === "biz") {
      const fT = base("vt"), fS = base("vs"), fF = base("vf");
      rows = row("Track", "vt", [["", "All tracks"], ...BIZ.map(([k, l]) => [k, l])], (v) => (v ? fT.filter((j) => bizOf(j).tracks.includes(v)).length : fT.length))
        + row("Stage", "vs", [["", "Any stage"], ...STAGES], (v) => (v ? fS.filter((j) => bizOf(j).stages.includes(v)).length : fS.length))
        + row("Firm", "vf", [["", "Every kind of firm"], ...FIRMS], (v) => (v ? fF.filter((j) => bizOf(j).firm === v).length : fF.length));
    } else {
      const of = F.view === "trading" ? tradingOf : aiOf;
      const roles = F.view === "trading" ? TR_ROLES : AI_ROLES;
      const subs = SEC[F.view === "trading" ? "trading" : "ai"].subs;
      const fT = base("vt"), fF = base("vf"), fTier = base("vtier"), fC = base("vco");
      const byCo = {};
      fC.forEach((j) => (byCo[j.dir] = (byCo[j.dir] || 0) + 1));
      const all = Object.keys(byCo).sort((a, b) => tierOf(a) - tierOf(b) || byCo[b] - byCo[a]).slice(0, 40);
      const top = CO_ALL || all.length <= 12 ? all : all.slice(0, 10).concat(F.vco && !all.slice(0, 10).includes(F.vco) ? [F.vco] : []);
      rows = row("Field", "vf", [["", F.view === "trading" ? "Every kind of firm" : "Every field"], ...subs.map((s) => [s.key, s.label])], (v) => (v ? fF.filter((j) => of(j).s === v).length : fF.length))
        + row("Tier", "vtier", [["", "All tiers"], ["1", "Tier 1"], ["2", "Tier 2"], ["3", "Tier 3"]], (v) => (v ? fTier.filter((j) => String(of(j).t) === v).length : fTier.length))
        + row("Role", "vt", [["", "All roles"], ...roles], (v) => (v ? fT.filter((j) => of(j).role === v).length : fT.length))
        + row("Company", "vco", [["", "All companies"], ...top.map((id) => [id, BY[id].n])], (v) => (v ? byCo[v] || 0 : fC.length))
          .replace(/<\/div>\s*<\/div>\s*$/, (end) => (all.length > top.length || CO_ALL) && all.length > 12 ? `<button class="chip xco-more" id="xco-more">${CO_ALL ? "Fewer" : `+${all.length - top.length} more`}</button>${end}` : end);
    }
    return `<div class="xhead"><h2>${esc(title)}</h2><p class="muted">${esc(blurb)}</p>${rows}
      <p class="xhint muted">Want only certain companies? <a href="/companies">Star them on My company list</a>, then tick ★ My companies below.</p></div>`;
  }
  const tierOf = (id) => (BY[id] ? BY[id].t : 9);

  // a bar above the list when it shows one company's jobs (opened from the Companies tab)
  function companyBar() {
    if (!F.dirco || !BY[F.dirco]) return "";
    const c = BY[F.dirco];
    return `<div class="xco-bar"><span>Showing jobs at <b>${esc(c.n)}</b></span>${linksHtml(c, 3)}<button class="link-btn" id="xco-clear">Show every company</button></div>`;
  }
  let CO_ALL = false;
  function bindHead() {
    const m = $("#xco-more");
    if (m) m.onclick = () => { CO_ALL = !CO_ALL; renderJobs(); };
    const b = $("#xco-clear");
    if (b) b.onclick = () => { F.dirco = ""; SHOWN = 200; renderJobs(); };
  }
  function badge(j) {
    const c = co(j);
    if (!c) return "";
    const x = F.view === "trading" ? tradingOf(j) : F.view === "ai" ? aiOf(j) : null;
    const sector = x ? (F.view === "ai" ? "ai" : "trading") : c.sector, s = x ? x.s : c.s, t = x ? x.t : c.t;
    return `<span class="tag xt t${t}" title="${esc(SEC[sector] ? SEC[sector].label : "")}">T${t} · ${esc(subLabel(sector, s))}</span>`;
  }

  // ---------------------------------------------------------------- the Companies tab
  const C = { q: "", sector: "", tier: "", m: "", mk: "", jobs: false, live: false, monitor: false, mstate: "" };
  const FEED = {
    ok: ["good", "The portal reads this site"], zero: ["muted", "Read: no matching jobs right now"],
    blocked: ["warn", "Site asked the portal to slow down: retrying in a few hours"], paused: ["warn", "Paused by the site's rate limit: retrying"],
    error: ["bad", "Last read failed"], waiting: ["muted", "Not read yet"],
  };
  const MODEL = { product: "Product", service: "Service", both: "Product & service" };
  const MK = { b2b: "B2B", b2c: "B2C", b2g: "B2G" };
  const REGION_TAB = { us: "jobs", canada: "canada", india: "india", other: "world" };
  const REGION_NAME = { us: "US", canada: "Canada", india: "India", other: "other countries" };

  function linksHtml(c, max = 9) {
    return `<span class="xlinks">${c.links.slice(0, max).map((l) => `<a href="${esc(l.u)}" target="_blank" rel="noopener" class="${l.board ? "board" : ""}" title="${esc(l.u)}">${esc(l.label)} ↗</a>`).join("")}</span>`;
  }
  function jobsHtml(c) {
    const parts = Object.entries(c.jobs || {}).filter(([r, n]) => n && REGION_TAB[r]).sort((a, b) => b[1] - a[1]);
    if (!parts.length) return "";
    return `<span class="xjobs">${parts.map(([r, n]) => `<button class="link-btn" data-open="${esc(c.id)}" data-region="${r}">${n.toLocaleString()} ${REGION_NAME[r]} job${n === 1 ? "" : "s"}</button>`).join(" · ")}</span>`;
  }
  function feedHtml(c) {
    if (!c.feed) return "";
    const [cls, label] = FEED[c.feed.state] || FEED.waiting;
    const extra = c.feed.state === "ok" ? ` · ${c.feed.count.toLocaleString()} read` : "";
    const err = isAdmin() && c.feed.error ? ` title="${esc(c.feed.error)}"` : "";
    return `<span class="xfeed ${cls}"${err}><i aria-hidden="true"></i>${esc(label)}${extra}</span>`;
  }
  const hay = (c) => (c._hay ||= `${c.n} ${(c.a || []).join(" ")} ${c.hq} ${c.r} ${c.note} ${subLabel(c.sector, c.s)} ${(SEC[c.sector] || {}).label} ${c.also.map((a) => `${a.r} ${subLabel(a.sector, a.s)}`).join(" ")}`.toLowerCase());

  function keep(c, t) {
    if (C.tier && String(t) !== C.tier) return false;
    if (C.m && c.m !== C.m) return false;
    if (C.mk && !(c.mk || "").split("+").includes(C.mk)) return false;
    if (C.jobs && !Object.values(c.jobs || {}).some(Boolean)) return false;
    if (C.live && !(c.feed && c.feed.state === "ok")) return false;
    if (C.q && !C.q.toLowerCase().split(/\s+/).every((w) => hay(c).includes(w))) return false;
    return true;
  }
  // Entries for one sector: its own companies, plus companies from other sectors that also work in it.
  function entries(sector) {
    const out = [];
    for (const c of DIR.companies) {
      if (c.sector === sector) out.push({ c, s: c.s, t: c.t, r: c.r, also: false });
      for (const a of c.also) if (a.sector === sector) out.push({ c, s: a.s, t: a.t, r: a.r || c.r, also: true });
    }
    return out;
  }
  function companyRow(e, n) {
    const c = e.c, tags = [MODEL[c.m], ...(c.mk || "").split("+").map((x) => MK[x])].filter(Boolean);
    const elsewhere = e.also ? `<span class="xalso">Main listing: ${esc(SEC[c.sector].label)} · ${esc(subLabel(c.sector, c.s))}</span>`
      : c.also.length ? `<span class="xalso">Also in ${c.also.map((a) => `<b>${esc(subLabel(a.sector, a.s))}</b>${a.r ? `: ${esc(a.r)}` : ""}`).join("; ")}</span>` : "";
    return `<li class="xco t${e.t}">
      <span class="xrank">${n}</span>
      <div class="xmain">
        <div class="xname"><b>${esc(c.n)}</b><span class="tag xt t${e.t}">Tier ${e.t}</span>${tags.map((x) => `<span class="tag">${esc(x)}</span>`).join("")}${c.hq ? `<span class="muted xhq">${esc(c.hq)}</span>` : ""}</div>
        <div class="xroles"><span class="muted">Roles:</span> ${esc(e.r)}</div>
        ${c.note ? `<div class="xnote muted">${esc(c.note)}</div>` : ""}
        ${elsewhere ? `<div>${elsewhere}</div>` : ""}
        <div class="xfoot">${linksHtml(c)}${jobsHtml(c)}${feedHtml(c)}</div>
      </div></li>`;
  }
  function renderCompanies() {
    const el = $("#companies-body");
    if (!DIR) { el.innerHTML = `<p class="muted">Loading the company directory…</p>`; ensure().then(renderCompanies).catch((e) => (el.innerHTML = `<p class="bad">${esc(e.message)}</p>`)); return; }
    $("#co-monitor-btn").classList.toggle("hidden", !isAdmin());
    $(".xco-layout").classList.toggle("mon", C.monitor && isAdmin());
    if (C.monitor && isAdmin()) return renderMonitor();
    const counts = {};
    DIR.sectors.forEach((s) => (counts[s.key] = entries(s.key).filter((e) => keep(e.c, e.t)).length));
    const total = DIR.companies.filter((c) => keep(c, c.t)).length;
    $("#co-sectors").innerHTML = `<button class="${C.sector ? "" : "on"}" data-sector="">All sectors<small>${total.toLocaleString()}</small></button>`
      + DIR.sectors.map((s) => `<button class="${C.sector === s.key ? "on" : ""}" data-sector="${s.key}">${esc(s.label)}<small>${counts[s.key].toLocaleString()}</small></button>`).join("");
    $$("#co-sectors button").forEach((b) => (b.onclick = () => { C.sector = b.dataset.sector; renderCompanies(); $("#companies-body").scrollIntoView({ block: "start", behavior: "smooth" }); }));
    const live = DIR.companies.filter((c) => c.feed && c.feed.state === "ok").length;
    $("#co-stats").textContent = `${DIR.companies.length.toLocaleString()} companies in ${DIR.sectors.length} sectors · the portal reads ${live.toLocaleString()} of their job sites itself`;
    const sectors = C.sector ? [SEC[C.sector]] : DIR.sectors;
    let html = "", shown = 0;
    for (const s of sectors) {
      const es = entries(s.key).filter((e) => keep(e.c, e.t));
      if (!es.length) continue;
      const groups = s.subs.map((sub) => [sub, es.filter((e) => e.s === sub.key).sort((a, b) => a.t - b.t || (a.also - b.also) || (a.c.rank - b.c.rank))]).filter(([, g]) => g.length);
      const cap = C.sector || C.q ? Infinity : 6;  // all sectors at once: the top few of each field, "show all" for the rest
      html += `<section class="xsec"><header><h3>${esc(s.label)}</h3><p class="muted">${esc(s.blurb)}</p></header>`;
      for (const [sub, g] of groups) {
        shown += g.length;
        html += `<div class="xsub"><h4>${esc(sub.label)} <small>${g.length}</small></h4><p class="xdefault muted">Typical roles: ${esc(sub.roles)}</p>
          <ol class="xlist">${g.slice(0, cap).map((e, i) => companyRow(e, i + 1)).join("")}</ol>
          ${g.length > cap ? `<button class="link-btn xmore" data-sector="${s.key}">Show all ${g.length} in ${esc(sub.label)} →</button>` : ""}</div>`;
      }
      html += `</section>`;
    }
    el.innerHTML = html || `<p class="muted">No company matches. Clear the search or a filter.</p>`;
    $("#co-count").textContent = C.q || C.tier || C.m || C.mk || C.jobs || C.live ? `${shown.toLocaleString()} matches` : "";
    $$(".xmore", el).forEach((b) => (b.onclick = () => { C.sector = b.dataset.sector; renderCompanies(); window.scrollTo({ top: 0 }); }));
    $$("[data-open]", el).forEach((b) => (b.onclick = () => openJobs(b.dataset.open, b.dataset.region)));
  }
  function openJobs(id, region) {
    showTab(REGION_TAB[region] || "jobs");
    F.dirco = id;
    SHOWN = 200;
    if (STORE[F.region]) renderJobs();
    window.scrollTo({ top: 0 });
  }

  // admin: every employer site the portal reads, and how the last read went
  let MON = null;
  async function renderMonitor() {
    const el = $("#companies-body");
    $("#co-sectors").innerHTML = "";
    if (!MON) { el.innerHTML = `<p class="muted">Loading…</p>`; MON = await api("/api/directory/monitor"); }
    const states = Object.keys(FEED), cnt = {};
    MON.forEach((m) => (cnt[m.state] = (cnt[m.state] || 0) + 1));
    const q = C.q.toLowerCase();
    const rows = MON.filter((m) => (!C.mstate || m.state === C.mstate) && (!q || `${m.name} ${m.group} ${m.sector} ${m.error}`.toLowerCase().includes(q)))
      .sort((a, b) => states.indexOf(b.state) - states.indexOf(a.state) || a.name.localeCompare(b.name));
    $("#co-stats").textContent = `${MON.length} employer sites the portal reads · ${cnt.ok || 0} working`;
    el.innerHTML = `<div class="chips xmon-chips"><button class="chip ${C.mstate ? "" : "on"}" data-ms="">All<small>${MON.length}</small></button>
      ${states.filter((s) => cnt[s]).map((s) => `<button class="chip ${C.mstate === s ? "on" : ""}" data-ms="${s}">${esc(FEED[s][1])}<small>${cnt[s]}</small></button>`).join("")}</div>
      <div class="table-wrap"><table class="small xmon"><thead><tr><th>Employer</th><th>Sector</th><th>Group</th><th>Reads</th><th>State</th><th>Jobs read</th><th>Last read</th><th>Error</th></tr></thead><tbody>
      ${rows.map((m) => `<tr><td><b>${esc(m.name)}</b><br>${m.links.map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u.replace(/^https:\/\//, "").slice(0, 46))}</a>`).join("<br>")}</td>
        <td>${esc(m.sector ? SEC[m.sector].label : "—")}</td><td class="muted">${esc(m.group)}</td><td>${esc(m.types.join(", "))}</td>
        <td><span class="xfeed ${FEED[m.state][0]}"><i></i>${esc(m.state)}</span></td><td>${m.count.toLocaleString()}</td>
        <td class="muted">${m.last ? new Date(m.last * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"}</td>
        <td class="muted xerr">${esc(m.error)}</td></tr>`).join("")}</tbody></table></div>`;
    $$("[data-ms]", el).forEach((b) => (b.onclick = () => { C.mstate = b.dataset.ms; renderMonitor(); }));
  }

  function initCompanies() {
    const sel = (id, key) => { const e = $(id); e.onchange = () => { C[key] = e.type === "checkbox" ? e.checked : e.value; renderCompanies(); }; };
    let t;
    $("#co-q").oninput = (e) => { clearTimeout(t); t = setTimeout(() => { C.q = e.target.value.trim(); renderCompanies(); }, 150); };
    sel("#co-tier", "tier"); sel("#co-m", "m"); sel("#co-mk", "mk"); sel("#co-jobs", "jobs"); sel("#co-live", "live");
    $("#co-monitor-btn").onclick = () => { C.monitor = !C.monitor; $("#co-monitor-btn").textContent = C.monitor ? "Back to companies" : "Site monitor"; renderCompanies(); };
  }
  document.addEventListener("DOMContentLoaded", initCompanies);

  return { ensure, test, head, badge, companyBar, bindHead, renderCompanies, views: Object.keys(VIEWS) };
})();
