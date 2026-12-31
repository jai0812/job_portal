/* ===== JAI SHARMA watermark =====
    ,,,,,,,    ,,,    ,,,,,,         ,,,,,   ,,   ,,    ,,,    ,,,,,,   ,,   ,,    ,,,
        ,,    ,, ,,     ,,          ,,   ,,  ,,   ,,   ,, ,,   ,,   ,,  ,,, ,,,   ,, ,,
        ,,   ,,   ,,    ,,          ,,       ,,   ,,  ,,   ,,  ,,   ,,  ,,,,,,,  ,,   ,,
        ,,   ,,   ,,    ,,           ,,,,,   ,,,,,,,  ,,   ,,  ,,,,,,   ,, , ,,  ,,   ,,
        ,,   ,,,,,,,    ,,               ,,  ,,   ,,  ,,,,,,,  ,, ,,    ,,   ,,  ,,,,,,,
    ,,  ,,   ,,   ,,    ,,          ,,   ,,  ,,   ,,  ,,   ,,  ,,  ,,   ,,   ,,  ,,   ,,
     ,,,,    ,,   ,,  ,,,,,,         ,,,,,   ,,   ,,  ,,   ,,  ,,   ,,  ,,   ,,  ,,   ,,

                                                     J       A
                        IS                           HA     RM
                      AJAISH                         ARMAJAISHAR
                    MAJAISHARM                      AJAI00SHARMAJAI
                  SHARMAJAISHARM                   AJAISHARMAJAISHARMAJ
                AISHARMAJAISHARMAJ                AISHARMAJAISHARMAJAISHAR
              MAJAISHARMAJAISHARMAJA             ISHARMAJAISHARMA  JA  IS H
            ARMAJAISHARMAJAISHARMAJAIS          HARMAJAISHAR   MA  JA
          ISHARMAJAISHARMAJAISHARMAJAISH       ARMAJAISHAR
              MAJAISHARMAJAISHARMAJAISHARM    AJAISHARMA
     J           AISHARMAJAISHARMAJAISHARMAJAISHARM
     AJ        AISHARMAJAISHARMAJAISHARMAJAISHARMA
     JAI     SHARMAJAISHARMAJAISHARMAJAISHARMAJA
      ISHA  RMAJAISHARMAJAISHARMAJAISHARMAJAISH
       ARMAJAISHARMAJAISHARMAJAISHARMAJAISHAR
         MAJAISHARMAJAISHARMAJAISHARMAJAISH
            ARMAJAISHAR  MAJAISHA   RMAJAISH
                         ARMAJ      AISHA
                         RMAJAI     SHARMA
                        JAI SHAR   MAJ AISH

                ~ built by JAI SHARMA ~
   ============================== */
// Job Portal front-end. Plain JS, no build step.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function api(path, opts = {}) {
  const init = { ...opts };
  init.headers = { "X-Portal": "1" };  // marks requests as coming from the portal's own page
  if (opts.body && !(opts.body instanceof FormData)) {
    init.body = JSON.stringify(opts.body);
    init.headers["Content-Type"] = "application/json";
  }
  const r = await fetch(path, init);
  if (r.status === 401) {  // a guest reached for a members' feature; a member's session ran out
    if (isGuest()) showJoin("default"); else location.href = "/login";
    throw new Error("Please sign in");
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.detail || r.statusText);
  return data;
}

function toast(msg, ms = 2600) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove("show"), ms);
}

let STATUS = {};
// Guests (not signed in) browse a slim job list: no apply links, no H-1B / finance / source columns, no tracking.
const isGuest = () => !!STATUS.guest;
const isAdmin = () => !isGuest() && (!STATUS.me || STATUS.me.role === "admin");
// Extras the admin switches on per person (Users page). The admin sees every extra, to check what others see.
const hasFeat = (f) => isAdmin() || ((STATUS.me && STATUS.me.features) || []).includes(f);

// ------------------------------------------------------------------ tabs
const REGION_TABS = { jobs: "us", biz: "us", trading: "us", ai: "us", top: "us", opt: "us", citizen: "us", india: "india", canada: "canada", canhr: "canada", world: "other", handshake: "handshake" };
const ADMIN_TABS = new Set(["ask", "users", "settings", "handshake", "opt"]);
const GUEST_TABS = new Set(["jobs", "biz", "trading", "ai", "companies", "top", "india", "canada", "canhr", "world"]);
const usLike = () => F.region === "us" || F.region === "handshake";  // Handshake jobs are (almost all) American
function showTab(name) {
  if (ADMIN_TABS.has(name) && !isAdmin()) name = "jobs";
  if (isGuest() && name === "today") name = "jobs";
  if (isGuest() && !GUEST_TABS.has(name)) return showJoin(name);  // Startups, Analytics, Universities: members only
  if (name === "citizen" && !hasFeat("citizen")) name = "jobs";
  $$("#tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  const section = name in REGION_TABS ? "jobs" : name;
  $$(".tab").forEach((t) => t.classList.toggle("active", t.id === `tab-${section}`));
  if (name === "today") Today.show(); else Today.hide();
  if (name in REGION_TABS) {
    const region = REGION_TABS[name], topset = name === "top", opt = name === "opt", cit = name === "citizen";
    const cat = name === "canhr" ? "hr" : F.cat === "hr" ? "" : F.cat;  // the HR tab is the Canada tab with HR picked
    const view = Explore.views.includes(name) ? name : "";  // Business & Finance, Trading firms, AI companies
    F.dirco = "";  // one company's jobs (from the Companies tab) until another tab is picked
    if (F.region !== region || F.topset !== topset || F.opt !== opt || F.cit !== cit || F.cat !== cat || F.view !== view) {
      if (F.view !== view) Object.assign(F, { vt: "", vs: "", vf: "", vtier: "", vco: "" });
      Object.assign(F, { region, topset, opt, cit, cat, view, place: "" });
      if (view) Explore.ensure().then(() => F.view === view && STORE[F.region] && renderJobs());
      if (cit) { F.h1b = ""; F.cap = false; $("#f-h1b").value = ""; $("#f-cap").checked = false; loadCitizen(); }  // visa filters don't apply to a citizen
      SHOWN = 200;
      showRegion();
    }
  }
  if (name === "unis") ensureRegion("us").then(renderUnis);
  if (name === "companies") Explore.renderCompanies();
  if (name === "startups") loadStartups();
  if (name === "settings") loadAlerts();
  if (name === "users") loadUsers();
  if (name === "analytics") loadAnalytics();
  CUR_TAB = name;
  location.hash = name;
  shellFor(name);
}
// The sidebar's gliding indicator and the page name in the bar on top follow the open section.
function placeInd() {
  const btn = $("#tabs button.active"), ind = $(".nav-ind");
  if (!ind) return;
  if (!btn || !btn.offsetParent) { ind.classList.remove("on"); return; }
  ind.style.transform = `translateY(${btn.offsetTop}px)`;
  ind.style.height = `${btn.offsetHeight}px`;
  ind.classList.add("on");
}
function shellFor(name) {
  const btn = $(`#tabs button[data-tab="${name}"]`);
  placeInd();
  if (btn) {
    let h = btn.previousElementSibling;
    while (h && !h.classList.contains("nav-h")) h = h.previousElementSibling;
    $("#tb-name").textContent = btn.textContent.trim();
    $("#tb-group").textContent = h ? h.textContent.trim() : "";
  }
  document.body.classList.remove("menu-open");
}
$("#menu-btn").onclick = () => { document.body.classList.toggle("menu-open"); requestAnimationFrame(placeInd); };
$("#scrim").onclick = () => document.body.classList.remove("menu-open");
$("#side-pass").onclick = () => { const b = $("#chpass"); if (b) b.click(); };
addEventListener("resize", placeInd);
// Menu items appear and disappear with the account (guest, member, admin) and the fonts change their heights:
// move the indicator again whenever either happens.
if (document.fonts) document.fonts.ready.then(placeInd);
new MutationObserver(placeInd).observe(document.body, { attributes: true, attributeFilter: ["class"] });
let CUR_TAB = "";
$$("#tabs button").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
// back / forward and typed links; not the hash showTab itself just set (that would clear a company picked on the Companies tab)
window.addEventListener("hashchange", () => { const t = location.hash.slice(1); if (t !== CUR_TAB && ($(`#tab-${t}`) || t in REGION_TABS)) showTab(t); });
// Links from My company list: /jobs#co=<company id> (one company's jobs) and /jobs#mine (every starred company's)
function openFromList(h) {
  if (h.startsWith("co=")) {  // co=<id> or co=<id>@india
    const [id, region] = decodeURIComponent(h.slice(3)).split("@");
    showTab({ india: "india", canada: "canada", other: "world" }[region] || "jobs");
    Explore.ensure().then(() => { F.dirco = id; SHOWN = 200; showRegion(); });
    return true;
  }
  if (h === "mine") { showTab("jobs"); F.mine = true; $("#f-mine").checked = true; SHOWN = 200; showRegion(); return true; }
  return false;
}

// ------------------------------------------------------------------ status
async function loadStatus() {
  STATUS = await api("/api/status");
  document.body.classList.toggle("is-admin", isAdmin());
  document.body.classList.toggle("is-guest", isGuest());
  document.body.classList.toggle("has-citizen", hasFeat("citizen"));
  showWelcome();
  if (!isGuest()) MyList.sync();
  if (isGuest()) {
    $("#llm-pills").innerHTML = `<a class="btn" href="/docs">How it works</a><a class="btn" href="/login">Sign in</a>
      ${STATUS.signup ? `<a class="btn primary" href="/signup">Create free account</a>` : ""}`;
    return;
  }
  $("#llm-pills").innerHTML = (STATUS.auth ? `<span class="me" title="Signed in as ${esc(STATUS.me.username)}"><i aria-hidden="true">${esc(STATUS.me.username.charAt(0).toUpperCase())}</i>${esc(STATUS.me.username)}</span>
      <span class="acct"><a href="/docs" title="How the portal works">Help</a><button id="chpass" class="link-btn" title="Change your password">Password</button><button id="signout" class="link-btn" title="Sign out of the portal">Sign out</button></span>` : "");
  if (STATUS.auth) {
    $("#signout").onclick = async () => { await api("/api/logout", { method: "POST" }); location.href = "/login"; };
    $("#chpass").onclick = () => { $("#pass-form").reset(); $("#pw-msg").textContent = ""; $("#dlg-pass").showModal(); };
  }
  if (isAdmin()) renderSettings();
}

// ------------------------------------------------------------------ JOBS
const CATS = [["", "All"], ["swe", "Software Engineering"], ["finance", "Finance & Banks"], ["data", "Data Science & ML"], ["it", "💻 IT Support"], ["other", "Other"]];
const CATS_CANADA = [["", "All"], ["swe", "Software Engineering"], ["data", "Data Science & ML"], ["it", "💻 IT Support"], ["hr", "👥 HR & People"], ["finance", "Finance & Banks"], ["other", "Other"]];
const LEVELS = [["", "All levels"], ["internship", "Internship"], ["early_career", "Early career · 0-2 yrs"], ["experienced", "Experienced · 3+ yrs"], ["unspecified", "Unspecified"]];
// When the job starts, read from the title ("Summer 2027", "Fall '27", "2027 New Grad"). A title can name two seasons.
const TERMS = [["", "Any start"], ["sp27", "Spring 2027"], ["su27", "Summer 2027"], ["fa27", "Fall 2027"], ["wi27", "Winter 2027"], ["ng27", "2027 grads & full-time"]];
const season = (s) => new RegExp(`\\b(?:${s})\\s*(?:of\\s*)?[-'’]?\\s*(?:20)?27\\b|\\b(?:${s})\\b.{1,20}?(?:\\b2027|['’]27)\\b|\\b2027\\s*[-–]?\\s*(?:${s})\\b`, "i");
const TERM_RE = { sp27: season("spring"), su27: season("summer"), fa27: season("fall|autumn"), wi27: season("winter") };
function termsOf(j) {
  if (j._terms) return j._terms;
  const t = j.title || "", out = Object.keys(TERM_RE).filter((k) => TERM_RE[k].test(t));
  if (/\b2027\b/.test(t) && !/intern|co-?op|placement/i.test(t) && !out.length) out.push("ng27");
  return (j._terms = out);
}
const AGES = [["", "Any time"], [6, "≤ 6h"], [24, "≤ 24h"], [48, "≤ 2d"], [72, "≤ 3d"], [168, "≤ 7d"], [336, "≤ 14d"], [720, "≤ 30d"]];
const H1B_LABEL = { yes: "Sponsors", likely: "Likely", no: "No sponsorship", citizen: "US citizens", unknown: "Unknown" };
const LEVEL_LABEL = { internship: "Intern", early_career: "Early career", experienced: "Experienced", unspecified: "—" };
const CAT_LABEL = { swe: "SWE", finance: "Finance", data: "DS/ML", it: "IT", hr: "HR", other: "Other" };

// ---- Part-time / Contract tab (admin only): OPT counts any job of 20+ hours a week in your field of study.
// A job is in when the career site or the posting says contract / part-time / temp, or gives 20-35 hours a week
// ("40 hours" alone is just a full-time job); never under 20 hours; and it's tech: software, data, or IT support.
const JT_LABEL = { contract: "Contract", part_time: "Part-time", temp: "Temp" };
const partHours = (j) => j.hrs && j.hrs <= 35;
const optOk = (j) => (j.jt || partHours(j)) && !(j.hrs && j.hrs < 20) && /\b(swe|data|it)\b/.test(j.categories);
function jtTag(j) {
  if (!j.jt && !partHours(j)) return "";
  const bits = [JT_LABEL[j.jt] || "", j.hrs ? `${j.hrs} h/wk` : "", ...(j.pay || [])].filter(Boolean).join(" · ");
  return ` <span class="tag jt" title="From the career site / posting">${esc(bits)}</span>`;
}
function contactLine(j) {
  const mails = (j.contacts || []).map((c) => c.includes("@") ? `<a href="mailto:${esc(c)}">✉ ${esc(c)}</a>` : `<span>☎ ${esc(c)}</span>`);
  const city = (j.location || "").split(/[,;·]/)[0].trim();  // agency recruiters work locally: search the job's city too
  const li = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${j.company} recruiter ${/remote/i.test(city) ? "" : city}`.trim())}`;
  return `<br><span class="contacts">${mails.join(" ")} <a href="${esc(li)}" target="_blank" rel="noopener" title="Recruiters at this company on LinkedIn">🔍 Recruiters</a></span>`;
}
function optHead(forJt, forTier) {
  const n = (rows, f) => rows.filter(f).length;
  const chip = (key, v, label, cnt) => `<button class="chip ${F[key] === v ? "on" : ""}" data-k="${key}" data-v="${v}">${label}<small>${cnt}</small></button>`;
  return `<h2>⏱️ Part-time / Contract</h2>
    <p class="muted">Contract, part-time and temp tech jobs (software, data, IT support / help desk) of 20+ hours a week — or no hours stated,
      which usually means full-time hours. Under F-1 OPT, a job counts when it's 20+ hours a week and related to your degree;
      staffing-agency contracts (TEKsystems, Actalent) are W2, which works on OPT. C2C / 1099 roles usually don't fit OPT.
      For the STEM extension the employer must use E-Verify. Contacts are the ones written in the posting; 🔍 Recruiters searches LinkedIn.</p>
    <div class="chips">${chip("jt", "", "All types", forJt.length)}${Object.entries(JT_LABEL).map(([v, l]) => chip("jt", v, l, n(forJt, (j) => j.jt === v))).join("")}</div>
    <div class="chips">${chip("tier", "", "All tiers", forTier.length)}${[1, 2, 3].map((t) => chip("tier", String(t),
      ["", "Tier 1 · top tech & big banks", "Tier 2 · known employers", "Tier 3 · startups & agencies"][t], n(forTier, (j) => j.tier === t))).join("")}</div>`;
}

// ---- US citizen jobs tab (an extra, switched on per person): the whole US list, since a citizen can apply to all
// of it, plus what only matters to citizens. j.cz comes from config/citizen.yaml: gov, big4, mbb, bu.
const BANK_SEGS = new Set(["broad_banks", "global_banks", "ib_markets"]);
const czHas = (j, t) => !!j.cz && j.cz.split(",").includes(t);
const CZ = [
  ["", "All US jobs", () => true],
  ["edge", "⭐ Citizen advantage", (j) => j.h1b === "citizen" || j.h1b === "no" || czHas(j, "gov")],
  ["citizen", "🇺🇸 Citizens only · clearance", (j) => j.h1b === "citizen"],
  ["gov", "🛡️ Government & defense", (j) => czHas(j, "gov")],
  ["no", "🚫 No visa sponsorship", (j) => j.h1b === "no"],
  ["bank", "🏦 Banks", (j) => !!j.fin && BANK_SEGS.has(j.fin.segment)],
  ["big4", "Big 4", (j) => czHas(j, "big4")],
  ["mbb", "Big 3 consulting", (j) => czHas(j, "mbb")],
  ["bu", "🎓 Recruits at BU", (j) => czHas(j, "bu")],
];
const czTest = (v) => (CZ.find(([k]) => k === v) || CZ[0])[2];
let CIT = null;  // career-site links from /api/citizen
async function loadCitizen() {
  if (CIT) return;
  try { CIT = await api("/api/citizen"); if (F.cit) renderJobs(); } catch {}
}
function citLinks() {
  if (!CIT) return "";
  const link = (e) => `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.name)} ↗</a>`;
  const group = (title, list, note = "") => (list && list.length ? `<div class="cit-group"><h4>${title}</h4>${note ? `<p class="muted">${note}</p>` : ""}<div class="cit-links">${list.map(link).join("")}</div></div>` : "");
  const fairs = Object.entries(CIT.fairs || {}).map(([k, label]) => group(`🎓 Came to BU · ${esc(label)}`, (CIT.bu_recruiters || []).filter((e) => e.fair === k))).join("");
  return `<details class="cit-sites" ${CIT_OPEN ? "open" : ""}><summary>🔗 Career sites: BU recruiters, Big 4, Big 3, banks, government & defense, federal job boards</summary>
    ${group("Citizen-only job boards", CIT.boards, "The portal can't read these, so open them directly. USAJOBS is every federal job; Pathways is its recent-graduate programme.")}
    ${fairs}
    ${group("Big 4", CIT.big4)}${group("Big 3 consulting", CIT.mbb)}
    ${group("🛡️ Government & defense", CIT.gov_defense, "Most roles here need US citizenship or a security clearance. Many sponsor the clearance for new graduates.")}
    ${group("🏦 Banks", CIT.banks)}</details>`;
}
let CIT_OPEN = false;
function citHead(forCz) {
  const chip = ([v, label, test]) => `<button class="chip ${F.cz === v ? "on" : ""}" data-k="cz" data-v="${v}">${label}<small>${forCz.filter(test).length.toLocaleString()}</small></button>`;
  return `<h2>🇺🇸 US citizen jobs</h2>
    <p class="muted">Every US job in the portal — as a citizen you can apply to all of them, with no visa filter in the way.
      <b>Citizen advantage</b> is where you compete with far fewer people: roles that require citizenship or a security clearance,
      government & defense employers, and postings that say they won't sponsor a visa.</p>
    <div class="chips">${CZ.map(chip).join("")}</div>${citLinks()}`;
}
// Canada HR tab: one-click "start right away" filter with its count (the same switch as the ⚡ Immediate start box).
function hrQuick(rows) {
  const imm = rows.filter((j) => j.immediate), day = (j) => ageOf(j) <= 86400 * 2;
  return `<div class="chips"><button class="chip ${F.imm ? "" : "on"}" id="hr-all">All HR jobs<small>${rows.length.toLocaleString()}</small></button>
    <button class="chip ${F.imm ? "on" : ""}" id="hr-imm" title="The posting says the job starts as soon as possible / immediately">⚡ Immediate start<small>${imm.length.toLocaleString()}</small></button>
    <span class="muted hr-note">${imm.filter(day).length} immediate-start HR jobs posted in the last 2 days · Job Bank is re-checked every hour</span></div>`;
}
function edgeCell(j) {
  if (j.h1b === "citizen") return `<span class="tag cz-us">🇺🇸 Citizens only</span><span class="age-date">per the posting</span>`;
  if (czHas(j, "gov")) return `<span class="tag cz-gov">🛡️ Gov / defense</span><span class="age-date">usually citizens only</span>`;
  if (j.h1b === "no") return `<span class="tag cz-no">No sponsorship</span><span class="age-date">fewer applicants</span>`;
  return `<span class="tag unknown">Open to all</span>`;
}
const edgeRank = (j) => (j.h1b === "citizen" ? 3 : czHas(j, "gov") ? 2 : j.h1b === "no" ? 1 : 0);

// ---- Welcome note: written by the admin for one person (Users page), shown after each sign-in until closed with ✕.
let BIGNOTE_SHOWN = false;
function showWelcome() {
  const me = STATUS.me || {}, key = `welcome-seen-${me.username}`;
  if (me.welcome && me.welcome_big) {  // the big form: centre of the page, every time the page opens
    $("#welcome").classList.add("hidden");
    if (BIGNOTE_SHOWN) return;
    BIGNOTE_SHOWN = true;
    $("#bignote-text").textContent = me.welcome;
    $("#bignote").showModal();
    return;
  }
  let seen = "";
  try { seen = localStorage.getItem(key) || ""; } catch {}
  const show = !!me.welcome && seen !== String(me.login);
  $("#welcome").classList.toggle("hidden", !show);
  if (!show) return;
  $("#welcome-text").textContent = me.welcome;
  $("#welcome-x").onclick = () => {
    $("#welcome").classList.add("hidden");
    try { localStorage.setItem(key, String(me.login)); } catch {}
  };
}

let PATTERNS = [];
const F = { region: "us", mine: false, view: "", vt: "", vs: "", vf: "", vtier: "", vco: "", dirco: "", topset: false, opt: false, cit: false, cz: "", jt: "", tier: "", place: "", cat: "", level: "", term: "", age: "", stype: "", fin: "", q: "", h1b: "", cap: false, top: false, source: "", status: "active" };
const REGION_INFO = {
  us: ["🇺🇸 United States", "US jobs from GitHub lists, LinkedIn and employers' own career sites (finance firms, FAANG / MAANG, big tech and top tech companies)."],
  india: ["🇮🇳 India", "Jobs in India from Indian tech & fintech companies, big tech India teams (Amazon, NVIDIA, Salesforce, Adobe, Intel, Target), global banks & finance firms' India offices, and LinkedIn India searches."],
  handshake: ["🤝 Handshake", "Jobs you copied from your own Handshake account (only you can see this tab). Handshake needs your sign-in, so the portal never logs in for you: use the bookmark below."],
  canada: ["🇨🇦 Canada", "Jobs in Canada: Canadian tech companies, banks, insurers and big employers' own career sites, big tech's Canadian teams, Canadian GitHub internship & new-grad lists, and Job Bank (jobbank.gc.ca)."],
  other: ["🌍 Other countries", "Jobs outside the US, India and Canada, mostly from global banks, finance firms and tech companies' own career sites."],
};
const HR_INFO = ["👥 Canada · HR & People", "HR, recruiting, talent acquisition, people operations, payroll and HR coordinator / generalist roles in Canada, from employers' career sites (banks, insurers, retail, telecom, tech) and Job Bank."];
const CANADA_CITIES = [["Toronto / GTA", /Toronto|Mississauga|Markham|Brampton|Vaughan|Oakville|Richmond Hill|North York|Scarborough|Etobicoke|Burlington|Pickering|Ajax/i],
  ["Vancouver / BC", /Vancouver|Burnaby|Surrey|Richmond, BC|Victoria|Kelowna|British Columbia|, BC\b/i], ["Montréal / Québec", /Montr[eé]al|Laval|Qu[eé]bec|, QC\b|Gatineau|Longueuil/i],
  ["Ottawa", /Ottawa|Kanata/i], ["Waterloo / Kitchener", /Waterloo|Kitchener|Cambridge, ON|Guelph/i], ["Calgary", /Calgary/i], ["Edmonton", /Edmonton/i],
  ["Winnipeg", /Winnipeg|Manitoba|, MB\b/i], ["Halifax / Atlantic", /Halifax|Nova Scotia|, NS\b|New Brunswick|, NB\b|Moncton|Fredericton|Newfoundland|St\. John's|Charlottetown/i],
  ["Saskatchewan", /Saskatoon|Regina|Saskatchewan|, SK\b/i], ["Remote", /remote/i]];
// India: group cities into metro areas; other countries: by country.
const INDIA_CITIES = [["Bengaluru", /Bengaluru|Bangalore|Karnataka|KA,/i], ["Hyderabad", /Hyderabad|Telang/i], ["Pune", /Pune/i],
  ["Mumbai", /Mumbai|Navi Mumbai|Thane/i], ["Delhi NCR", /Delhi|Gurgaon|Gurugram|Noida|Haryana|Uttar Pradesh/i],
  ["Chennai", /Chennai|Tamil Nadu/i], ["Kolkata", /Kolkata/i], ["Ahmedabad", /Ahmedabad|Gujarat/i]];
function placesOf(j) {
  if (F.topset) return [j.company];
  if (F.region === "india") return INDIA_CITIES.filter(([, rx]) => rx.test(j.location)).map(([n]) => n);
  if (F.region === "canada") return CANADA_CITIES.filter(([, rx]) => rx.test(j.location)).map(([n]) => n);
  if (F.region === "other") return (j.countries || []).filter((c) => !["United States", "India", "Canada"].includes(c));
  return [];
}
const STYPES = [["", "All sources"], ["github", "GitHub lists"], ["company", "Company career sites"], ["jobbank", "🍁 Job Bank Canada"], ["handshake", "🤝 Handshake"], ["apify", "Apify · LinkedIn"], ["manual", "Added by you"]];
let FIN_SEGMENTS = [];  // filled from /api/finance

// H-1B: the posting's own words win; otherwise real USCIS FY2026 approval counts; otherwise our hand list.
function h1bCell(j) {
  if (j.h1b === "no" || j.h1b === "citizen") return `<span class="tag ${j.h1b}">${H1B_LABEL[j.h1b]}</span><span class="age-date">per the posting</span>`;
  if (j.h1b === "yes") return `<span class="tag yes">Sponsors</span><span class="age-date">per the posting${j.h1b_count ? ` · ${j.h1b_count.toLocaleString()} in FY26` : ""}</span>`;
  if (j.h1b_count) return `<span class="tag yes" title="USCIS H-1B Employer Data Hub, FY2026 approved petitions">✓ Has sponsored</span><span class="age-date">${j.h1b_count.toLocaleString()} approvals FY26</span>`;
  if (j.h1b === "likely") return `<span class="tag likely">Likely</span><span class="age-date">known sponsor list</span>`;
  return `<span class="tag unknown">Unknown</span><span class="age-date">no FY26 record</span>`;
}
const hasSponsored = (j) => !["no", "citizen"].includes(j.h1b) && (j.h1b === "yes" || j.h1b === "likely" || j.h1b_count > 0);
function finCell(j) {
  if (!j.fin) return `<td class="fin muted">—</td>`;
  return `<td class="fin"><span class="seg seg-${j.fin.segment}">${esc(j.fin.segment_label)}</span><span class="sname">${esc(j.fin.name)}</span></td>`;
}
let JOBS = [], NOW = 0, SORT = { key: "posted", asc: false }, SHOWN = 200;
const STATUSES = ["new", "saved", "waiting", "declined", "applied", "interviewing", "offer", "rejected", "hidden"];
const APPLIED = new Set(["applied", "interviewing", "offer", "rejected"]);
const statusSelect = (j) => `<select data-act="status" title="Stage">${STATUSES.map((s) => `<option ${s === j.status ? "selected" : ""}>${s}</option>`).join("")}</select>`;
// The box on the left: click = applied / not applied; hold (or right-click) = menu with Applied · Wait · Decline · Clear.
const ST_LOOK = { applied: ["✓", "Applied"], waiting: ["⏸", "Wait (checkpoint)"], declined: ["✗", "Declined"] };
const stateOf = (j) => (APPLIED.has(j.status) ? "applied" : j.status === "waiting" || j.status === "declined" ? j.status : "");
const appliedBox = (j) => {
  const st = stateOf(j), [icon, label] = ST_LOOK[st] || ["", ""];
  const when = st === "applied" && j.applied_at ? ` ${new Date(j.applied_at * 1000).toLocaleDateString()}` : "";
  return `<td class="cb-col"><button class="st-btn ${st ? "st-" + st : ""}" data-act="st" aria-label="${label || "Not decided"}"
    title="${label ? label + when + " · " : ""}Click: applied · Hold: Applied / Wait / Decline">${icon}</button></td>`;
};
const rowClass = (j) => (stateOf(j) ? "is-" + stateOf(j) : j.status);

function ageOf(j) {
  return NOW - (j.posted_at || j.first_seen);
}
function ageText(sec) {
  const m = Math.max(0, Math.floor(sec / 60));
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  return d < 60 ? `${d}d` : `${Math.floor(d / 30)}mo`;
}
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const fmtDate = (ts, withTime) => new Date(ts * 1000).toLocaleString(undefined, withTime
  ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", year: "numeric" });

// "3h" + "3 hours ago" + "Sep 24, 11:02 AM". Sources that only give the day ("Posted Today", "3d")
// are shown as Today / Yesterday / N days ago instead of a made-up time.
function posted(j) {
  const ts = j.posted_at;
  if (!ts) {
    const s = NOW - j.first_seen;
    return { short: ageText(s), long: "date not given", date: `found ${fmtDate(j.first_seen, true)}`, fresh: s < 86400 };
  }
  const sec = Math.max(0, NOW - ts);
  if (j.posted_precision === "day") {
    const today = new Date(NOW * 1000); today.setHours(0, 0, 0, 0);
    const days = Math.max(0, Math.round((today.getTime() / 1000 - ts) / 86400));
    return { short: `${days}d`, long: days === 0 ? "Today" : days === 1 ? "Yesterday" : `${days} days ago`, date: fmtDate(ts, false), fresh: days === 0 };
  }
  const m = Math.floor(sec / 60), h = Math.floor(sec / 3600), d = Math.floor(sec / 86400);
  const about = j.posted_precision === "hour" ? "about " : "";
  const long = m < 1 ? "just now" : m < 60 ? `${plural(m, "min")} ago` : h < 24 ? `${about}${plural(h, "hour")} ago` : `${plural(d, "day")} ago`;
  return { short: ageText(sec), long, date: fmtDate(ts, true), fresh: sec < 86400 };
}
function postedCell(j) {
  const p = posted(j);
  return `<td class="age ${p.fresh ? "fresh" : ""}"><b>${p.short}</b><span class="age-long">${esc(p.long)}</span><span class="age-date">${esc(p.date)}</span></td>`;
}

const STYPE = { github: "GitHub", apify: "Apify · LinkedIn", university: "University site", company: "Company site", jobbank: "Job Bank Canada", handshake: "Handshake", manual: "Added by you" };
function sourceCell(j) {
  const all = sourcesOf(j);
  const others = all.filter((s) => s !== j.source_name);
  return `<td class="src"><span class="stype ${j.source_type}">${STYPE[j.source_type] || esc(j.source_type)}</span>
    <span class="sname">${esc(j.source_name)}</span>
    ${others.length ? `<span class="also" title="Also listed on: ${esc(others.join(", "))}">+ ${plural(others.length, "more list")}</span>` : ""}
    <span class="age-date">found ${ageText(NOW - j.first_seen)} ago</span></td>`;
}

// Each tab's jobs come as a prebuilt list for that country (fast, and a tab only downloads its own jobs);
// your own status / notes (MARKS) come fresh and are merged into every list that's loaded.
const STORE = {};   // region -> jobs
let MARKS = {};     // job id -> [status, notes, applied_at]
// A posting listed under several links is shown once; the other copies' ids come in j.alt_ids. A mark you made on one
// of those copies counts for the job shown, and later changes go to that same copy, so each job keeps a single mark.
let MARK_ID = {};   // job id shown -> id of the copy that holds your mark, when that isn't the job shown
const LOADING = {};
function applyMarks(list) {
  for (const j of list) {
    const mid = MARKS[j.id] ? j.id : (j.alt_ids || []).find((a) => MARKS[a]) || j.id;
    if (mid === j.id) delete MARK_ID[j.id]; else MARK_ID[j.id] = mid;
    [j.status, j.notes, j.applied_at] = MARKS[mid] || ["new", "", null];
  }
}
const sourcesOf = (j) => (j.sources || j.source_name || "").split("|").filter(Boolean);
function ensureRegion(region) {
  if (STORE[region]) return Promise.resolve(STORE[region]);
  return (LOADING[region] ||= api(`/api/jobs?region=${region}`).then((d) => {
    applyMarks(d.jobs);
    STORE[region] = d.jobs;
    delete LOADING[region];
    return d.jobs;
  }));
}
async function showRegion() {
  if (!STORE[F.region]) { JOBS = []; $("#count").textContent = "Loading…"; $("#jobs tbody").innerHTML = ""; }
  const want = F.region;
  await ensureRegion(want);
  if (F.region !== want) return;  // switched tabs meanwhile
  JOBS = STORE[want];
  const sources = isGuest() ? [] : [...new Set(JOBS.flatMap(sourcesOf))].sort();
  $("#f-source").innerHTML = `<option value="">All</option>` + sources.map((s) => `<option ${s === F.source ? "selected" : ""}>${esc(s)}</option>`).join("");
  renderJobs();
}
async function loadJobs() {
  if (isGuest()) {  // nothing of their own to merge in
    MARKS = {};
    NOW = Date.now() / 1000;
    JOBS_BUILT = STATUS.built;
    return showRegion();
  }
  const mine = await api("/api/jobs/mine");
  MARKS = mine.marks;
  NOW = mine.now;
  if (mine.built !== JOBS_BUILT) {  // the server has a newer list
    for (const r in STORE) delete STORE[r];
    if (JOBS_BUILT) Today.reload();
  }
  JOBS_BUILT = mine.built;
  for (const r in STORE) applyMarks(STORE[r]);
  LAST_FETCH = Math.max(0, ...(STATUS.log || []).map((l) => l.last_run));
  await showRegion();
  if (STORE.us) renderUnis();
}
// After a status change: remember it and update that job in every loaded list.
function markLocal(id, r) {
  const mid = MARK_ID[id] || id;
  if (r.status === "new" && !r.notes) delete MARKS[mid]; else MARKS[mid] = [r.status, r.notes || "", r.applied_at];
  for (const list of Object.values(STORE)) { const j = list.find((x) => x.id === id); if (j) Object.assign(j, r); }
}
function appliedToday() {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Object.values(MARKS).filter((m) => m[2] && m[2] * 1000 >= today.getTime()).length;
}

function matches(j, skip) {
  if (j.source_type === "university") return false; // these live on the Universities tab
  if (F.region === "handshake" ? j.source_type !== "handshake" : !(j.regions || ["us"]).includes(F.region)) return false;
  if (F.topset && !j.top_company) return false;
  if (F.dirco && j.dir !== F.dirco) return false;
  if (F.mine && !(j.dir && MyList.has(j.dir))) return false;
  if (F.view && !Explore.test(j, skip)) return false;
  if (F.opt && (!optOk(j) || (skip !== "jt" && F.jt && j.jt !== F.jt) || (skip !== "tier" && F.tier && j.tier !== Number(F.tier)))) return false;
  if (F.cit && skip !== "cz" && F.cz && !czTest(F.cz)(j)) return false;
  if (skip !== "place" && F.place && !placesOf(j).includes(F.place)) return false;
  if (skip !== "cat" && F.cat && !j.categories.split(",").includes(F.cat)) return false;
  if (skip !== "level" && F.level && j.level !== F.level) return false;
  if (skip !== "age" && F.age && ageOf(j) > F.age * 3600) return false;
  if (skip !== "term" && F.term && !termsOf(j).includes(F.term)) return false;
  if (skip !== "stype" && F.stype && !(j.stypes || [j.source_type]).includes(F.stype)) return false;
  if (skip !== "fin" && F.fin && !(F.fin === "any" ? j.fin : j.fin && j.fin.segment === F.fin)) return false;
  if (F.source && !sourcesOf(j).includes(F.source)) return false;
  if (F.cap && usLike() && !j.cap_exempt) return false;
  if (F.top && !j.top_company) return false;
  if (skip !== "imm" && F.imm && !j.immediate) return false;
  if (usLike()) {  // H-1B filters only mean something for US jobs
    if (F.h1b === "sponsor" && !hasSponsored(j)) return false;
    if (F.h1b === "yes" && j.h1b !== "yes") return false;
    if (F.h1b === "not-no" && ["no", "citizen"].includes(j.h1b)) return false;
  }
  if (F.status === "active" ? j.status === "hidden"
    : F.status === "todo" ? (APPLIED.has(j.status) || ["hidden", "declined"].includes(j.status))
    : F.status === "applied-any" ? !APPLIED.has(j.status)
    : j.status !== F.status) return false;
  if (F.q) {
    const hay = `${j.company} ${j.title} ${j.location}`.toLowerCase();
    if (!F.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

function chips(el, items, key, counter) {
  el.innerHTML = items
    .map(([v, label]) => {
      const n = counter(v);
      return `<button class="chip ${String(F[key]) === String(v) ? "on" : ""}" data-v="${v}">${esc(label)}<small>${n}</small></button>`;
    })
    .join("");
  $$("button", el).forEach((b) => (b.onclick = () => { F[key] = b.dataset.v === "" ? "" : isNaN(b.dataset.v) ? b.dataset.v : Number(b.dataset.v); SHOWN = 200; renderJobs(); }));
}

const sorters = {
  posted: (j) => ageOf(j), company: (j) => j.company.toLowerCase(), title: (j) => j.title.toLowerCase(),
  location: (j) => j.location.toLowerCase(), level: (j) => j.level, source: (j) => j.source_name,
  h1b: (j) => F.cit ? -edgeRank(j) : (["no", "citizen"].includes(j.h1b) ? -1 : j.h1b === "yes" ? 1e9 : j.h1b_count || (j.h1b === "likely" ? 0.5 : 0)) * -1,
  fin: (j) => (j.fin ? j.fin.segment_label + " " + j.fin.name : "~"),
};

function renderJobs() {
  const base = (skip) => JOBS.filter((j) => matches(j, skip));
  const forCat = base("cat"), forLevel = base("level"), forTerm = base("term"), forAge = base("age"), forSt = base("stype"), forFin = base("fin");
  const [rtitle, rdesc] = F.region === "canada" && F.cat === "hr" ? HR_INFO : REGION_INFO[F.region];
  $$(".us-only").forEach((el) => el.classList.toggle("hidden", !usLike()));
  $("#hs-panel").classList.toggle("hidden", F.region !== "handshake");
  $$(".not-cit").forEach((el) => el.classList.toggle("hidden", !usLike() || F.cit));
  $("#th-h1b").textContent = F.cit ? "Citizen edge" : "H-1B";
  const sites = $("#region-head .cit-sites");
  if (sites) CIT_OPEN = sites.open;  // keep the links panel open across re-renders
  $("#region-head").innerHTML = Explore.companyBar() + (F.view ? Explore.head(base) : F.topset ? topHead() : F.cit ? citHead(base("cz")) : F.opt ? optHead(base("jt"), base("tier"))
    : F.region === "us" ? "" : `<h2>${rtitle}</h2><p class="muted">${esc(rdesc)}</p>${F.region === "canada" && F.cat === "hr" ? hrQuick(base("imm")) : ""}`);
  bindTopHead();
  Explore.bindHead();
  [["#hr-all", false], ["#hr-imm", true]].forEach(([id, on]) => { const b = $(id); if (b) b.onclick = () => { F.imm = on; $("#f-imm").checked = on; SHOWN = 200; renderJobs(); }; });
  $$("#region-head [data-k]").forEach((b) => (b.onclick = () => { F[b.dataset.k] = b.dataset.v; SHOWN = 200; renderJobs(); }));
  if (usLike() && !F.topset) $("#f-place").innerHTML = "";
  else {
    const forPlace = base("place"), counts = {};
    forPlace.forEach((j) => placesOf(j).forEach((p) => (counts[p] = (counts[p] || 0) + 1)));
    const places = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 18).map(([p]) => [p, p]);
    chips($("#f-place"), [["", F.topset ? "All top companies" : F.region === "other" ? "All countries" : "All cities"], ...places], "place",
      (v) => (v ? counts[v] || 0 : forPlace.length));
  }
  const G = isGuest();
  $("#jobs thead th[data-sort=h1b]").classList.toggle("hidden", !usLike() || G);
  ["th.cb-col", "th[data-sort=fin]", "th[data-sort=source]"].forEach((sel) => $(`#jobs thead ${sel}`).classList.toggle("hidden", G));
  chips($("#f-fin"), [["", "All companies"], ["any", "Any finance firm"], ...FIN_SEGMENTS], "fin",
    (v) => (v === "" ? forFin.length : forFin.filter((j) => j.fin && (v === "any" || j.fin.segment === v)).length));
  chips($("#f-stype"), STYPES.filter(([v]) => (v !== "jobbank" || F.region === "canada") && (v !== "handshake" || F.region === "handshake")), "stype", (v) => (v ? forSt.filter((j) => (j.stypes || [j.source_type]).includes(v)).length : forSt.length));
  chips($("#f-cat"), F.region === "canada" ? CATS_CANADA : CATS, "cat", (v) => (v ? forCat.filter((j) => j.categories.split(",").includes(v)).length : forCat.length));
  chips($("#f-level"), LEVELS, "level", (v) => (v ? forLevel.filter((j) => j.level === v).length : forLevel.length));
  chips($("#f-term"), TERMS, "term", (v) => (v ? forTerm.filter((j) => termsOf(j).includes(v)).length : forTerm.length));
  chips($("#f-age"), AGES, "age", (v) => (v ? forAge.filter((j) => ageOf(j) <= v * 3600).length : forAge.length));

  const rows = base();
  const k = sorters[SORT.key];
  rows.sort((a, b) => { const x = k(a), y = k(b); return (x < y ? -1 : x > y ? 1 : 0) * (SORT.asc ? 1 : -1) * (SORT.key === "posted" ? -1 : 1); });
  $$("#jobs th").forEach((th) => { th.classList.toggle("sorted", th.dataset.sort === SORT.key); th.classList.toggle("asc", SORT.asc); });
  $("#count").textContent = `${rows.length.toLocaleString()} jobs`;

  const jr = STATUS.jobright_url || "https://jobright.ai/jobs/search?value={q}";
  $("#jobs tbody").innerHTML = rows.slice(0, SHOWN).map((j) => {
    const cats = j.categories.split(",").map((c) => `<span class="tag">${CAT_LABEL[c] || c}</span>`).join("");
    const badges = (j.top_company ? `<span class="tag top">★ Top</span>` : "") + (j.cap_exempt && !F.cit ? `<span class="tag cap">Cap-exempt</span>` : "")
      + (F.cit ? (czHas(j, "big4") ? `<span class="tag">Big 4</span>` : "") + (czHas(j, "mbb") ? `<span class="tag">Big 3</span>` : "") + (czHas(j, "bu") ? `<span class="tag cz-bu" title="Came to a Boston University career fair">🎓 BU fair</span>` : "") : "");
    const jrUrl = jr.replace("{q}", encodeURIComponent(`${j.title} ${j.company}`));
    return `<tr class="${rowClass(j)}" data-id="${j.id}">
      ${G ? "" : appliedBox(j)}
      ${postedCell(j)}
      <td class="company">${esc(j.company)}<br>${badges}${F.view || F.dirco ? Explore.badge(j) : ""}${F.opt && j.tier ? `<span class="tag">Tier ${j.tier}</span>` : ""}</td>
      ${G ? "" : finCell(j)}
      <td>${esc(j.title)}${G ? "" : Me.pill(j)}${j.immediate ? ` <span class="tag imm" title="The posting asks for someone who can start right away">⚡ Immediate start</span>` : ""}${jtTag(j)}${j.salary ? `<br><span class="muted">${esc(j.salary)}</span>` : ""}${F.opt ? contactLine(j) : ""}</td>
      <td class="loc">${esc(j.location)}${F.region === "other" ? `<span class="age-date">${esc(placesOf(j).join(", "))}</span>` : ""}</td>
      <td>${cats}</td>
      <td>${LEVEL_LABEL[j.level] || j.level}</td>
      ${usLike() && !G ? `<td class="h1b">${F.cit ? edgeCell(j) : h1bCell(j)}</td>` : ""}
      ${G ? "" : sourceCell(j)}
      <td><div class="actions">${G ? `<a class="btn primary-link locked" href="/signup" data-join="apply" title="Create a free account to apply">🔒 Apply</a></div></td></tr>` : `
        ${j.url ? `<a class="btn primary-link" href="${esc(j.url)}" target="_blank" rel="noopener" data-act="apply" title="Opens the posting and marks the job Applied">Apply ↗</a>` : ""}
        <a class="btn" href="${esc(jrUrl)}" target="_blank" rel="noopener" title="Look up on JobRight">JR</a>
        ${statusSelect(j)}
      </div></td></tr>`}`;
  }).join("");
  $("#more").classList.toggle("hidden", rows.length <= SHOWN);
  if (!G) Me.onRender();
}

// ---- the status menu (shared by every table)
let ST_TARGET = null, ST_TIMER = null, ST_HELD = false;
function openStMenu(btn) {
  ST_TARGET = btn.closest("tr").dataset.id;
  const m = $("#st-menu"), r = btn.getBoundingClientRect();
  m.style.left = `${Math.min(r.left, innerWidth - 190)}px`;
  m.style.top = `${r.bottom + 4 + (r.bottom + 170 > innerHeight ? -(170 + r.height + 8) : 0)}px`;
  m.classList.add("show");
}
function closeStMenu() { $("#st-menu").classList.remove("show"); ST_TARGET = null; }
// Save a status for the job shown as `id` (on the copy that holds your mark, see MARK_ID) and update every list.
async function postStatus(id, status) {
  const r = await api(`/api/jobs/${encodeURIComponent(MARK_ID[id] || id)}/status`, { method: "POST", body: { status } });
  markLocal(id, r);
  return r;
}
async function setStatus(id, status) {
  await postStatus(id, status);
  if (status === "applied") toast(`Marked applied ✓  (${appliedToday()} today)`); else if (status === "declined") toast("Declined ✗ (still listed in red; hide it with the stage menu)");
  else if (status === "waiting") toast("Saved as a checkpoint ⏸");
  renderJobs();
  renderUnis();
}
document.addEventListener("click", (e) => { if (!e.target.closest("#st-menu") && !e.target.closest("[data-act=st]")) closeStMenu(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeStMenu(); });

function bindRowActions(tbody) {
// hold the status box ~0.4 s (mouse or finger) to open the menu; a quick click toggles "applied"
tbody.addEventListener("pointerdown", (e) => {
  const btn = e.target.closest("[data-act=st]");
  if (!btn) return;
  ST_HELD = false;
  ST_TIMER = setTimeout(() => { ST_HELD = true; openStMenu(btn); }, 400);
});
["pointerup", "pointerleave", "pointercancel"].forEach((ev) => tbody.addEventListener(ev, () => clearTimeout(ST_TIMER)));
tbody.addEventListener("contextmenu", (e) => {
  const btn = e.target.closest("[data-act=st]");
  if (btn) { e.preventDefault(); clearTimeout(ST_TIMER); ST_HELD = true; openStMenu(btn); }
});
// Apply ↗ opens the employer's posting in a new tab and marks the job Applied (a job already at a later stage,
// like Interviewing, keeps it). A middle-click, which also opens a tab, counts too.
function applyClicked(e) {
  const a = e.target.closest("a[data-act=apply]");
  if (!a || (e.type === "auxclick" && e.button !== 1)) return;
  const id = a.closest("tr").dataset.id;
  const j = (a.closest("#uni-table") ? STORE.us || [] : JOBS).find((x) => x.id === id);
  if (j && stateOf(j) !== "applied") setStatus(id, "applied");
}
tbody.addEventListener("click", applyClicked);
tbody.addEventListener("auxclick", applyClicked);
tbody.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-act=st]");
  if (!btn) return;
  if (ST_HELD) { ST_HELD = false; return; }  // the long-press already opened the menu
  const j = (btn.closest("#uni-table") ? STORE.us || [] : JOBS).find((x) => x.id === btn.closest("tr").dataset.id);
  setStatus(j.id, stateOf(j) === "applied" ? "new" : "applied");
});
tbody.addEventListener("change", async (e) => {
  const act = e.target.dataset.act;
  if (act !== "status" && act !== "applied") return;
  const id = e.target.closest("tr").dataset.id;
  const status = act === "applied" ? (e.target.checked ? "applied" : "new") : e.target.value;
  await postStatus(id, status);
  if (act === "applied" && e.target.checked) toast(`Marked applied ✓  (${appliedToday()} today)`);
  renderJobs();
  renderUnis();
});
}
bindRowActions($("#jobs tbody"));
$$("#st-menu [data-set]").forEach((b) => (b.onclick = () => { const id = ST_TARGET; closeStMenu(); if (id) setStatus(id, b.dataset.set); }));
bindRowActions($("#uni-table tbody"));
$$("#jobs th[data-sort]").forEach((th) => (th.onclick = () => {
  SORT = { key: th.dataset.sort, asc: SORT.key === th.dataset.sort ? !SORT.asc : false };
  renderJobs();
}));
$("#more").onclick = () => { SHOWN += 300; renderJobs(); };
$("#q").oninput = (e) => { F.q = e.target.value; SHOWN = 200; renderJobs(); };
$("#f-h1b").onchange = (e) => { F.h1b = e.target.value; renderJobs(); };
$("#f-cap").onchange = (e) => { F.cap = e.target.checked; renderJobs(); };
$("#f-top").onchange = (e) => { F.top = e.target.checked; renderJobs(); };
$("#f-mine").onchange = (e) => {
  if (e.target.checked && !MyList.count()) { e.target.checked = false; toast("Star a few companies on My company list first."); return; }
  F.mine = e.target.checked; SHOWN = 200; renderJobs();
};
MyList.on(() => { if (F.mine) renderJobs(); });
$("#f-imm").onchange = (e) => { F.imm = e.target.checked; SHOWN = 200; renderJobs(); };
$("#f-source").onchange = (e) => { F.source = e.target.value; renderJobs(); };
$("#f-status").onchange = (e) => { F.status = e.target.value; renderJobs(); };

let APIFY = null;
async function loadApify() {
  if (!isAdmin()) return;  // admin-only endpoint
  try { APIFY = await api("/api/apify"); } catch { APIFY = null; }
  const b = $("#btn-apify");
  if (APIFY && APIFY.configured && !APIFY.error)
    b.innerHTML = `Fetch LinkedIn (Apify) <span class="apify-left ${APIFY.clicks_left <= 2 ? "low" : ""}">$${APIFY.left.toFixed(2)} left · ≈${APIFY.clicks_left} clicks</span>`;
}
async function startRefresh(apify) {
  if (apify && !STATUS.apify) return toast("Add APIFY_TOKEN to .env first (see Settings).", 4000);
  if (apify) {
    await loadApify();
    const u = APIFY && APIFY.configured && !APIFY.error ? APIFY : null;
    const msg = u ? `Run the LinkedIn searches now?\n\nThis fetch ≈ $${u.per_click.toFixed(2)}\nLeft this month: $${u.left.toFixed(2)} of $${u.limit} (≈ ${u.clicks_left} fetches)\nResets: ${u.resets}`
                  : "Run the LinkedIn searches now? This uses your Apify credit.";
    if (u && u.left < u.per_click) return alert(`Not enough Apify credit left this month ($${u.left.toFixed(2)}; a fetch ≈ $${u.per_click.toFixed(2)}). It resets ${u.resets}.`);
    if (!confirm(msg)) return;
  }
  await api("/api/refresh", { method: "POST", body: { apify } });
  pollRefresh();
}
async function pollRefresh() {
  const s = await api("/api/refresh");
  $("#refresh-state").innerHTML = s.running ? `<span class="spinner"></span>Fetching…` : lastFetched(s.log);
  $("#btn-refresh").disabled = $("#btn-apify").disabled = s.running;
  if (s.running) return setTimeout(pollRefresh, 2000);
  const errs = s.results.filter((r) => r.error);
  if (s.results.length) toast(errs.length ? `Done, with errors: ${errs.map((e) => e.source).join(", ")}` : `Fetched ${s.results.reduce((a, r) => a + r.count, 0)} jobs`);
  await loadStatus();
  loadJobs();
  loadApify();
}
function lastFetched(log) {
  const t = Math.max(0, ...log.map((l) => l.last_run));
  return t ? `Updated ${ageText(Date.now() / 1000 - t)} ago` : "Not fetched yet";
}
$("#btn-refresh").onclick = () => startRefresh(false);

// The server refreshes sources on its own (fast lane every 10 min, everything every 30); pick up new data without a page reload.
let LAST_FETCH = 0, JOBS_BUILT = 0;
setInterval(async () => {
  if (isGuest()) return;
  try {
    const s = await api("/api/refresh");
    if (s.jobs_built > JOBS_BUILT) { await loadStatus(); loadJobs(); }  // a fresh job list is ready on the server
    else $("#refresh-state").innerHTML = s.running ? `<span class="spinner"></span>Fetching…` : lastFetched(s.log);
  } catch { /* server restarting */ }
}, 120000);
$("#btn-apify").onclick = () => startRefresh(true);

$("#btn-add-job").onclick = () => $("#dlg-job").showModal();
$("#dlg-job").addEventListener("close", async () => {
  if ($("#dlg-job").returnValue !== "ok") return;
  const body = Object.fromEntries(new FormData($("#add-job-form")));
  await api("/api/jobs", { method: "POST", body });
  $("#add-job-form").reset();
  toast("Job added");
  loadJobs();
});

// ------------------------------------------------------------------ ASK CHATGPT
const TEMPLATES = {
  "Cover letter": "Write a concise, specific cover letter (under 250 words) for this job using my resume. No clichés.\n\nJOB DESCRIPTION:\n\n\nMY RESUME:\n",
  "Recruiter message": "Write a 3-sentence LinkedIn connection note to a recruiter at this company about this role, mentioning one specific fit point.\n\nROLE / JD:\n",
  "Interview prep": "Give me the 10 most likely interview questions for this role (technical + behavioral) and a short outline answer for each based on my background.\n\nJD:\n\n\nMY BACKGROUND:\n",
  "Does this sponsor H-1B?": "Based on public info you know, does this company historically sponsor H-1B / hire F-1 OPT candidates for this kind of role? Be clear about uncertainty.\n\nCompany and role:\n",
  "Fit score": "Score my fit for this job 1-10, list gaps, and tell me whether I should apply.\n\nJD:\n\n\nMY RESUME:\n",
};
$("#templates").innerHTML = Object.keys(TEMPLATES).map((k) => `<button class="chip" data-t="${esc(k)}">${esc(k)}</button>`).join("");
$$("#templates .chip").forEach((b) => (b.onclick = () => { $("#ask-prompt").value = TEMPLATES[b.dataset.t]; $("#ask-prompt").focus(); }));

// ChatGPT subscriptions (Plus / Pro) don't include API access, so instead of paying per message through the API
// this opens chatgpt.com with the prompt filled in (?q=), running on Jai's own signed-in ChatGPT account.
// Very long prompts (a whole JD + resume) don't fit in a link, so those are copied for a ⌘V paste instead.
const CHATGPT = "https://chatgpt.com/";
$("#ask-copy").onclick = () => { navigator.clipboard.writeText($("#ask-prompt").value.trim()); toast("Copied"); };
$("#ask-go").onclick = async () => {
  const prompt = $("#ask-prompt").value.trim();
  if (!prompt) return;
  try { await navigator.clipboard.writeText(prompt); } catch { /* the link below still carries short prompts */ }
  const fits = encodeURIComponent(prompt).length <= 6000;
  window.open(fits ? `${CHATGPT}?q=${encodeURIComponent(prompt)}` : CHATGPT, "_blank", "noopener");
  if (!fits) toast("Prompt copied — press ⌘V in ChatGPT");
};

// ------------------------------------------------------------------ TOP COMPANIES: posting patterns
// Measured from the portal's own data: when each company's own career site published its roles (ET).
const HOUR = (h) => `${h % 12 || 12}${h % 24 < 12 ? "a" : "p"}`;
function hourBars(hours, start) {
  const max = Math.max(1, ...hours), W = 120, H = 26, bw = W / 24;
  const inWin = (h) => ((h - start + 24) % 24) < 3;
  return `<svg viewBox="0 0 ${W} ${H}" class="hourbars" aria-hidden="true">${hours.map((v, h) =>
    `<rect x="${h * bw + 0.5}" y="${H - Math.max(1, (v / max) * (H - 2))}" width="${bw - 1}" height="${Math.max(1, (v / max) * (H - 2))}" rx="1" class="${inWin(h) ? "on" : ""}"/>`).join("")}</svg>`;
}
function topHead() {
  const present = new Set(JOBS.filter((j) => j.top_company).map((j) => j.company));
  const pats = PATTERNS.filter((p) => present.has(p.company)).slice(0, 12);
  return `<h2>⭐ Top companies</h2>
    <p class="muted">FAANG / MAANG, big tech, top AI labs and the biggest finance names. Their own career sites (and the GitHub lists) are re-checked every 10 minutes.
      Below: when each one actually posts, measured from the last 60 days (ET).${isAdmin() ? ` Set up alerts in <a href="#settings">Settings → Phone &amp; email alerts</a>.` : ""}</p>
    ${pats.length ? `<div class="pat-cards">${pats.map((p) => `
      <button class="pat ${F.place === p.company ? "on" : ""}" data-co="${esc(p.company)}" title="${p.samples} postings measured · ${p.strength} pattern">
        <span class="pat-name">${esc(p.company)}</span>
        <span class="pat-win">${esc(p.window)}</span>
        <span class="pat-days">${esc(p.top_days.join(" · "))} · ${Math.round(100 * p.window_share)}% of postings</span>
        ${hourBars(p.hours, p.window_start)}
        <span class="pat-axis"><span>12a</span><span>6a</span><span>12p</span><span>6p</span></span>
      </button>`).join("")}</div>` : ""}`;
}
function bindTopHead() {
  $$("#region-head .pat").forEach((b) => (b.onclick = () => { F.place = F.place === b.dataset.co ? "" : b.dataset.co; SHOWN = 200; renderJobs(); }));
}
async function loadPatterns() {
  try { PATTERNS = (await api("/api/patterns")).patterns; } catch {}
}

// ------------------------------------------------------------------ ALERTS (Settings)
let ALERTS = null;
async function loadAlerts() {
  try { ALERTS = await api("/api/alerts"); } catch (e) { $("#alerts-card").textContent = e.message; return; }
  const s = ALERTS.settings, chk = (k) => (s[k] ? "checked" : "");
  const box = (k, v, label) => `<label class="check"><input type="checkbox" data-list="${k}" value="${v}" ${s[k].includes(v) ? "checked" : ""}> ${label}</label>`;
  const hours = (k) => `<select data-k="${k}">${[...Array(24)].map((_, h) => `<option value="${h}" ${+s[k] === h ? "selected" : ""}>${HOUR(h)}m</option>`).join("")}</select>`;
  $("#alerts-card").innerHTML = `
    <h4>Where to send (both free; use one or both)</h4>
    <div class="al-ch">
      <label class="check big"><input type="checkbox" data-k="use_ntfy" ${chk("use_ntfy")}> <b>ntfy app</b></label>
      <p>In the ntfy app tap <b>+</b> → <b>Subscribe to topic</b> → enter: <code class="topic">${esc(s.topic)}</code> <button id="al-copy">Copy</button>
        <span class="muted">(works like a password)</span></p>
      <p>Also by email (optional, through ntfy): <input id="al-email" type="email" value="${esc(s.email)}" placeholder="you@example.com"></p>
    </div>
    <div class="al-ch">
      <label class="check big"><input type="checkbox" data-k="use_telegram" ${chk("use_telegram")}> <b>Telegram</b>
        ${s.telegram_chat_id ? '<span class="tag yes">connected</span>' : '<span class="tag">not connected</span>'}</label>
      <ol class="al-steps">
        <li>In Telegram, open <b>@BotFather</b> → send <code>/newbot</code> → pick a name and a username ending in <code>bot</code>.</li>
        <li>BotFather replies with a <b>token</b>. Paste it here: <input id="al-tg" type="password" value="${esc(s.telegram_token)}" placeholder="123456789:ABC…" size="30" autocomplete="off"></li>
        <li>Open your new bot in Telegram and tap <b>Start</b>.</li>
        <li><button id="al-tg-connect">Connect Telegram</button> <span id="al-tg-msg" class="muted"></span></li>
      </ol>
    </div>
    <h4>What to get</h4>
    <div class="al-grid">
      <label class="check big"><input type="checkbox" data-k="enabled" ${chk("enabled")}> <b>Alerts on</b></label>
      <label class="check"><input type="checkbox" data-k="new_jobs" ${chk("new_jobs")}> New roles at top companies posted in the last ${s.max_age_min || 15} min (checked every ${ALERTS.fast_lane_minutes} min)</label>
      <label class="check"><input type="checkbox" data-k="windows" ${chk("windows")}> Heads-up 5 min before a company's usual posting time</label>
      <label class="check"><input type="checkbox" data-k="digest" ${chk("digest")}> One-line morning summary at ${hours("digest_hour")}</label>
      <div><b>Only these roles:</b> ${box("levels", "early_career", "New grad / early career")} ${box("levels", "internship", "Internships")} ${box("levels", "experienced", "Experienced")}</div>
      <div><b>Sectors:</b> ${box("sectors", "swe", "Software")} ${box("sectors", "data", "Data / ML")} ${box("sectors", "finance", "Finance")}</div>
      <div><b>Where:</b> ${box("regions", "us", "🇺🇸 US")} ${box("regions", "india", "🇮🇳 India")} ${box("regions", "canada", "🇨🇦 Canada")} ${box("regions", "other", "🌍 Other")}</div>
      <label class="check"><input type="checkbox" data-k="sponsor_only" ${chk("sponsor_only")}> Only employers with H‑1B history</label>
      <div><b>Quiet hours:</b> from ${hours("quiet_start")} to ${hours("quiet_end")}</div>
      <div><b>Tapping an alert opens:</b> <input id="al-url" value="${esc(s.portal_url)}" size="34"></div>
      <div class="muted">Heads-ups for: ${esc((s.watch.length ? s.watch : ALERTS.watch_default).join(", ") || "none yet (not enough data)")}</div>
    </div>
    <div class="row"><button class="primary" id="al-save">Save</button><button id="al-test">Send test</button><span id="al-msg" class="muted"></span></div>
    ${ALERTS.history.length ? `<h4>Recent alerts</h4><ul class="al-hist">${ALERTS.history.slice(0, 8).map((h) => `<li>${h.ok ? "✓" : "✗"} ${esc(h.title)} <span class="muted">${ageText(Date.now() / 1000 - h.at)} ago</span></li>`).join("")}</ul>` : ""}
    <p class="muted">Text messages to a phone number aren't offered: they need a paid SMS service. ntfy and Telegram arrive on your phone the same way, for free.</p>`;
  $("#al-copy").onclick = () => { navigator.clipboard.writeText(s.topic); toast("Topic copied"); };
  $("#al-tg-connect").onclick = async () => {
    await saveAlerts();
    try { const r = await api("/api/alerts/telegram", { method: "POST" }); $("#al-tg-msg").textContent = `Connected: check Telegram, ${r.chat}.`; loadAlerts(); }
    catch (e) { $("#al-tg-msg").textContent = e.message; }
  };
  $("#al-save").onclick = saveAlerts;
  $("#al-test").onclick = async () => {
    await saveAlerts();
    try { await api("/api/alerts/test", { method: "POST" }); $("#al-msg").textContent = "Test sent: check your phone (and email)."; }
    catch (e) { $("#al-msg").textContent = e.message; }
  };
}
async function saveAlerts() {
  const s = { ...ALERTS.settings };
  $$("#alerts-card [data-k]").forEach((el) => (s[el.dataset.k] = el.type === "checkbox" ? el.checked : +el.value));
  ["levels", "sectors", "regions"].forEach((k) => (s[k] = $$(`#alerts-card [data-list="${k}"]:checked`).map((el) => el.value)));
  s.email = $("#al-email").value.trim();
  s.telegram_token = $("#al-tg").value.trim();
  s.portal_url = $("#al-url").value.trim();
  try { ALERTS.settings = await api("/api/alerts", { method: "POST", body: s }); $("#al-msg").textContent = "Saved."; }
  catch (e) { $("#al-msg").textContent = e.message; }
}

// ------------------------------------------------------------------ UNIVERSITIES
let UNIS = [];
const UF = { uni: "", type: "", age: "", q: "" };
let USHOWN = 200;
const UTYPES = [
  ["", "All roles"],
  ["tech", "Tech & Software", /software|developer|programmer|\b(it|ios|sre)\b|information technology|information systems|systems (engineer|admin|analyst)|devops|cloud|\bweb\b|application (developer|engineer|analyst)|database|network (engineer|admin)|cyber|information security|research computing|computer|full.?stack|front.?end|back.?end/i],
  ["data", "Data, AI & Analytics", /\bdata\b|analytic|machine learning|\bai\b|artificial intelligence|statistic|bioinformatic|computational|quantitative/i],
  ["research", "Research", /research|postdoc|scientist|\blab\b|laboratory|fellow/i],
  ["finance", "Finance & Business", /financ|budget|account|investment|grant|fiscal|business|operations analyst|procurement/i],
];
const UAGES = [["", "Any time"], [24, "≤ 24h"], [72, "≤ 3d"], [168, "≤ 7d"], [336, "≤ 14d"], [720, "≤ 30d"]];

async function loadUnis() {
  UNIS = await api("/api/universities");
  renderUnis();
}

function uniMatch(j, skip) {
  if (!j.uni) return false;
  if (skip !== "uni" && UF.uni && j.uni !== UF.uni) return false;
  if (skip !== "type" && UF.type && !UTYPES.find((t) => t[0] === UF.type)[2].test(j.title)) return false;
  if (skip !== "age" && UF.age && ageOf(j) > UF.age * 3600) return false;
  if (j.status === "hidden") return false;
  if (UF.q) {
    const hay = `${j.title} ${j.location} ${j.company}`.toLowerCase();
    if (!UF.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

function renderUnis() {
  const ALL = STORE.us || [];
  if (!UNIS.length || !ALL.length) return;
  const forCards = ALL.filter((j) => uniMatch(j, "uni"));
  $("#uni-cards").innerHTML = UNIS.map((u) => {
    const mine = forCards.filter((j) => j.uni === u.short);
    const fresh = mine.filter((j) => ageOf(j) <= 86400).length;
    const err = u.log && u.log.error;
    return `<div class="uni ${UF.uni === u.short ? "on" : ""}" data-u="${esc(u.short)}" title="${esc(u.name)}${err ? " — fetch error: " + esc(err) : ""}">
      <b>${esc(u.short)}</b>
      <span class="n">${mine.length}</span>
      <span class="meta"><span class="${fresh ? "fresh" : ""}">${fresh ? fresh + " new today" : u.feed ? "direct feed" : "link only"}${err ? " ⚠" : ""}</span>
      <a href="${esc(u.careers_url)}" target="_blank" rel="noopener" data-stop>Site ↗</a></span></div>`;
  }).join("");
  $$("#uni-cards [data-stop]").forEach((a) => a.addEventListener("click", (e) => e.stopPropagation()));
  $$("#uni-cards .uni").forEach((c) => (c.onclick = () => { UF.uni = UF.uni === c.dataset.u ? "" : c.dataset.u; USHOWN = 200; renderUnis(); }));

  const forType = ALL.filter((j) => uniMatch(j, "type")), forAge = ALL.filter((j) => uniMatch(j, "age"));
  const uchips = (el, items, key, counter) => {
    el.innerHTML = items.map(([v, label]) => `<button class="chip ${String(UF[key]) === String(v) ? "on" : ""}" data-v="${v}">${esc(label)}<small>${counter(v)}</small></button>`).join("");
    $$("button", el).forEach((b) => (b.onclick = () => { UF[key] = b.dataset.v === "" ? "" : isNaN(b.dataset.v) ? b.dataset.v : Number(b.dataset.v); USHOWN = 200; renderUnis(); }));
  };
  uchips($("#u-type"), UTYPES, "type", (v) => (v ? forType.filter((j) => UTYPES.find((t) => t[0] === v)[2].test(j.title)).length : forType.length));
  uchips($("#u-age"), UAGES, "age", (v) => (v ? forAge.filter((j) => ageOf(j) <= v * 3600).length : forAge.length));

  const rows = ALL.filter((j) => uniMatch(j)).sort((a, b) => ageOf(a) - ageOf(b));
  $("#uni-count").textContent = `${rows.length.toLocaleString()} jobs${UF.uni ? " at " + UF.uni : ""}`;
  $("#uni-table tbody").innerHTML = rows.slice(0, USHOWN).map((j) => {
    const types = UTYPES.slice(1).filter((t) => t[2].test(j.title)).map((t) => `<span class="tag">${esc(t[1])}</span>`).join("");
    return `<tr class="${rowClass(j)}" data-id="${j.id}">
      ${appliedBox(j)}
      ${postedCell(j)}
      <td class="company">${esc(j.uni)}<br><span class="tag cap">Cap-exempt</span></td>
      <td>${esc(j.title)}</td>
      <td class="loc">${esc(j.location)}</td>
      <td>${types}</td>
      ${sourceCell(j)}
      <td><div class="actions">
        ${j.url ? `<a class="btn" href="${esc(j.url)}" target="_blank" rel="noopener" data-act="apply" title="Opens the posting and marks the job Applied">Apply ↗</a>` : ""}
        ${statusSelect(j)}
      </div></td></tr>`;
  }).join("");
  $("#u-more").classList.toggle("hidden", rows.length <= USHOWN);
}
$("#uq").oninput = (e) => { UF.q = e.target.value; USHOWN = 200; renderUnis(); };
$("#u-more").onclick = () => { USHOWN += 300; renderUnis(); };

// ------------------------------------------------------------------ SETTINGS
function renderSettings() {
  $("#set-sources").innerHTML = STATUS.sources.map((s) => `<li><span><b>${esc(s.name)}</b> <span class="tag">${esc(LEVEL_LABEL[s.level] || s.level || "")}</span><br><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url)}</a></span><button data-del="${esc(s.url)}">Remove</button></li>`).join("");
  $$("#set-sources [data-del]").forEach((b) => (b.onclick = async () => { if (!confirm("Remove this source?")) return; await api(`/api/sources/github?url=${encodeURIComponent(b.dataset.del)}`, { method: "DELETE" }); loadStatus(); }));
  $("#set-apify").innerHTML = `<p><span class="tag ${STATUS.apify ? "yes" : "no"}">${STATUS.apify ? "APIFY_TOKEN set" : "APIFY_TOKEN missing"}</span> Searches (edit in <code>config/sources.yaml</code>):</p><ul>${STATUS.apify_searches.map((s) => `<li>${esc(s.keywords)} · ${esc(s.location || "")} · ${esc(s.datePosted || "")}</li>`).join("")}</ul>`;
  renderFirms();
  renderCompanies();
  $("#set-log tbody").innerHTML = STATUS.log.map((l) => `<tr><td>${esc(l.source)}</td><td>${l.count} jobs</td><td class="muted">${ageText(Date.now() / 1000 - l.last_run)} ago</td><td class="flag">${esc(l.error || "")}</td></tr>`).join("");
}
async function renderFirms() {
  const d = await api("/api/finance");
  $("#set-firms tbody").innerHTML = d.firms.map((f) => {
    const log = f.log;
    const feed = !f.feed ? `<a href="${esc(f.careers)}" target="_blank" rel="noopener">link only ↗</a>`
      : !log ? `<span class="muted">not fetched yet</span>`
      : log.error ? `<span class="flag" title="${esc(log.error)}">error ⚠</span>`
      : `<span class="tag yes">${log.count} US jobs</span> <span class="muted">${ageText(Date.now() / 1000 - log.last_run)} ago</span>`;
    return `<tr><td><b>${esc(f.name)}</b></td><td><span class="seg seg-${f.segment}">${esc(f.segment_label)}</span></td>
      <td>${f.h1b_count ? f.h1b_count.toLocaleString() : '<span class="muted">none found</span>'}</td><td>${feed}</td></tr>`;
  }).join("");
}

async function renderCompanies() {
  const list = await api("/api/companies");
  $("#set-companies tbody").innerHTML = list.map((c) => {
    const log = c.log;
    const feed = !log ? `<span class="muted">not fetched yet</span>`
      : log.error ? `<span class="flag" title="${esc(log.error)}">error ⚠</span>`
      : `<span class="tag yes">${log.count} jobs</span> <span class="muted">${ageText(Date.now() / 1000 - log.last_run)} ago</span>`;
    return `<tr><td><b>${esc(c.name)}</b></td><td>${esc(c.group)}</td>
      <td>${c.h1b_count ? c.h1b_count.toLocaleString() : '<span class="muted">none found</span>'}</td><td>${feed}</td></tr>`;
  }).join("");
}

$("#src-add").onclick = async () => {
  try {
    await api("/api/sources/github", { method: "POST", body: { url: $("#src-url").value, name: $("#src-name").value, level: $("#src-level").value } });
    $("#src-url").value = $("#src-name").value = "";
    await loadStatus();
    toast("Added — fetching it now");
    startRefresh(false);
  } catch (e) { toast(e.message, 4000); }
};

// ------------------------------------------------------------------ ANALYTICS
// Hand-built charts (no library): one accent hue for magnitude, an ordinal blue ramp for the funnel,
// thin marks with rounded data-ends, hover tooltips, and a table view under every chart.
let AN = null, AN_RANGE = 30;
const SECTOR = { swe: "Software Engineering", finance: "Finance & Banks", data: "Data Science & ML", hr: "HR & People", other: "Other" };
const REGION = { us: "🇺🇸 United States", india: "🇮🇳 India", canada: "🇨🇦 Canada", other: "🌍 Other countries" };
const DAY = 86400;

async function loadAnalytics() {
  $("#an").innerHTML = `<div class="card"><span class="spinner"></span>Crunching your numbers…</div>`;
  AN = await api("/api/analytics");
  renderAnalytics();
}

const fmt = (n) => (n >= 10000 ? `${(n / 1000).toFixed(1)}K` : n.toLocaleString());
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const dayStart = (t) => { const d = new Date(t * 1000); d.setHours(0, 0, 0, 0); return d.getTime() / 1000; };
function countBy(items, keyFn) {
  const m = new Map();
  items.forEach((x) => [].concat(keyFn(x)).filter(Boolean).forEach((k) => m.set(k, (m.get(k) || 0) + 1)));
  return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

// ---- chart pieces
function tableView(rows, cols) {
  return `<details class="tview"><summary>Show as table</summary><table class="small"><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></details>`;
}
function hbars(items, { total, ramp } = {}) {
  if (!items.length) return `<p class="muted">Nothing yet.</p>`;
  const max = Math.max(...items.map((i) => i.value)) || 1;
  return `<div class="hbars">${items.map((i, k) => {
    const share = total ? ` · ${pct(i.value, total)}%` : "";
    const color = ramp ? `var(--ord-${Math.min(k + 1, 4)})` : "var(--viz-accent)";
    return `<div class="hb" data-tip="${esc(i.label)}: ${i.value.toLocaleString()}${share}">
      <span class="hb-label">${esc(i.label)}</span>
      <span class="hb-track"><span class="hb-bar" style="width:${Math.max(2, (100 * i.value) / max)}%;background:${color}"></span>
      <span class="hb-val">${i.value.toLocaleString()}<span class="muted">${share}</span></span></span></div>`;
  }).join("")}</div>`;
}
function niceMax(v) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v)), n = v / p;
  return (n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
function columns(items, { width = 760, height = 190, labelEvery = 1 } = {}) {
  const W = width, H = height, padL = 34, padB = 26, padT = 14, n = items.length;
  const max = niceMax(Math.max(1, ...items.map((i) => i.value)));
  const band = (W - padL - 6) / n, bw = Math.min(24, band - 2), y = (v) => padT + (H - padT - padB) * (1 - v / max);
  const ticks = [0, max / 2, max].map((t) => Math.round(t));
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="cols" role="img" aria-label="Column chart" preserveAspectRatio="xMidYMid meet">`;
  ticks.forEach((t) => { svg += `<line x1="${padL}" x2="${W}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${padL - 6}" y="${y(t) + 4}" class="tick" text-anchor="end">${t}</text>`; });
  items.forEach((it, k) => {
    const x = padL + k * band + (band - bw) / 2, top = y(it.value), h = H - padB - top;
    if (it.value > 0) {
      const r = Math.min(4, h);  // rounded data-end, square at the baseline
      svg += `<path class="col" d="M${x},${H - padB} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${H - padB} Z"/>`;
    }
    svg += `<rect class="hit" x="${padL + k * band}" y="${padT}" width="${band}" height="${H - padT - padB}" data-tip="${esc(it.tip || `${it.label}: ${it.value}`)}"/>`;
    if (k % labelEvery === 0 || k === n - 1) svg += `<text x="${x + bw / 2}" y="${H - 8}" class="tick" text-anchor="middle">${esc(it.label)}</text>`;
  });
  svg += `<line x1="${padL}" x2="${W}" y1="${H - padB}" y2="${H - padB}" class="base"/></svg>`;
  return svg;
}
function card(title, sub, body, table, wide = false) {
  return `<div class="card an-card ${wide ? "wide" : ""}"><h3>${title}</h3>${sub ? `<p class="muted an-sub">${sub}</p>` : ""}${body}${table || ""}</div>`;
}
function tile(label, value, note, cls = "") {
  return `<div class="tile ${cls}"><span class="t-label">${label}</span><span class="t-value">${value}</span>${note ? `<span class="t-note">${note}</span>` : ""}</div>`;
}

function renderAnalytics() {
  const apps = AN.applied.filter((j) => j.applied_at), now = AN.now, today = dayStart(now);
  if (!apps.length) {
    $("#an").innerHTML = `<div class="card empty-state"><h3>No applications tracked yet</h3>
      <p>Tick the <b>Applied</b> box on the left of any job (Jobs, India, Other countries or Universities tabs). The date is saved automatically, and this page fills up with your stats.</p>
      <p class="muted">Later, change a job's stage to <b>interviewing</b>, <b>offer</b> or <b>rejected</b> from its dropdown to see your funnel.</p></div>`;
    return;
  }
  const inDays = (d) => apps.filter((j) => j.applied_at >= today - (d - 1) * DAY);
  const week = inDays(7).length, prevWeek = apps.filter((j) => j.applied_at >= today - 13 * DAY && j.applied_at < today - 6 * DAY).length;
  const last30 = inDays(30).length;
  const days = new Set(apps.map((j) => dayStart(j.applied_at)));
  let streak = 0, d = days.has(today) ? today : today - DAY;
  while (days.has(d)) { streak++; d -= DAY; }
  const interviews = apps.filter((j) => j.status === "interviewing" || j.status === "offer").length;
  const offers = apps.filter((j) => j.status === "offer").length, rejected = apps.filter((j) => j.status === "rejected").length;
  const usApps = apps.filter((j) => (j.regions || ["us"]).includes("us"));
  const sponsor = usApps.filter(hasSponsored).length;
  const delta = week - prevWeek;
  const deltaTxt = prevWeek || week ? `<span class="${delta >= 0 ? "up" : "down"}">${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta)}</span> vs previous 7 days` : "";

  // ---- time series
  const nDays = AN_RANGE;
  const series = [...Array(nDays)].map((_, k) => {
    const start = today - (nDays - 1 - k) * DAY, v = apps.filter((j) => j.applied_at >= start && j.applied_at < start + DAY).length;
    const dt = new Date(start * 1000);
    return { label: dt.toLocaleDateString(undefined, { month: "short", day: "numeric" }), value: v,
             tip: `${dt.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}: ${v} applied` };
  });

  // ---- breakdowns
  const sectors = countBy(apps, (j) => j.categories.split(",").map((c) => SECTOR[c] || c));
  const segs = countBy(apps.filter((j) => j.fin), (j) => j.fin.segment_label);
  const regions = countBy(apps, (j) => (j.regions || ["us"]).map((r) => REGION[r]));
  const levels = countBy(apps, (j) => LEVEL_LABEL[j.level] === "—" ? "Unspecified" : LEVEL_LABEL[j.level] || j.level);
  const companies = countBy(apps, (j) => j.uni || j.company).slice(0, 10);
  const sources = countBy(apps, (j) => STYPE[j.source_type] || j.source_type);
  const wd = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const weekdays = wd.map((w, k) => ({ label: w, value: apps.filter((j) => (new Date(j.applied_at * 1000).getDay() + 6) % 7 === k).length }));
  const buckets = [["< 1 day", 1], ["1–3 days", 3], ["3–7 days", 7], ["1–2 weeks", 14], ["2+ weeks", 1e9]];
  const withPost = apps.filter((j) => j.posted_at && j.applied_at >= j.posted_at);
  const speed = buckets.map(([label, maxD], k) => ({ label, value: withPost.filter((j) => {
    const age = (j.applied_at - j.posted_at) / DAY; return age < maxD && age >= (k ? buckets[k - 1][1] : 0);
  }).length }));
  const fast = withPost.length ? pct(speed[0].value + speed[1].value, withPost.length) : 0;
  const funnel = [{ label: "Applied", value: apps.length }, { label: "Interviewing or beyond", value: interviews }, { label: "Offer", value: offers }];
  const topSector = sectors[0];

  $("#an").innerHTML = `
  <div class="an-head">
    <div><h2>Your application analytics</h2><p class="muted">Based on the jobs you've ticked as applied. Updated live.</p></div>
    <button id="an-refresh">Refresh</button>
  </div>
  <div class="tiles">
    <div class="tile hero"><span class="t-label">Total applications</span><span class="t-value">${fmt(apps.length)}</span>
      <span class="t-note">since ${new Date(Math.min(...apps.map((j) => j.applied_at)) * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</span></div>
    ${tile("Last 7 days", week, deltaTxt)}
    ${tile("Daily average", (last30 / 30).toFixed(1), "last 30 days")}
    ${tile("Current streak", `${streak} day${streak === 1 ? "" : "s"}`, streak ? "keep it going" : "apply today to start one")}
    ${tile("Interview rate", `${pct(interviews, apps.length)}%`, `${interviews - offers} interviewing · ${offers} offer${offers === 1 ? "" : "s"} · ${rejected} rejected`)}
    ${tile("Checkpoints · declined", `${(AN.decisions || {}).waiting || 0} · ${(AN.decisions || {}).declined || 0}`, "jobs marked ⏸ wait / ✗ decline")}
    ${tile("To H-1B sponsors", `${pct(sponsor, usApps.length)}%`, `${sponsor} of ${usApps.length} US applications`)}
  </div>
  ${topSector ? `<div class="insight">You apply most to <b>${esc(topSector.label)}</b> (${pct(topSector.value, apps.length)}% of applications)${segs[0] ? `, and among finance firms mostly to <b>${esc(segs[0].label)}</b>` : ""}. ${withPost.length ? `<b>${fast}%</b> of your applications went in within 3 days of the posting.` : ""}</div>` : ""}

  <div class="an-grid">
    ${card("Applications per day", `<span class="seg-toggle">${[30, 90].map((n) => `<button class="chip ${AN_RANGE === n ? "on" : ""}" data-range="${n}">Last ${n} days</button>`).join("")}</span>`,
      columns(series, { width: 1320, height: 220, labelEvery: nDays > 30 ? 14 : 5 }), tableView(series.map((s) => [s.label, s.value]), ["Day", "Applied"]), true)}
    ${card("By sector", "A job can count in more than one sector", hbars(sectors, { total: apps.length }), tableView(sectors.map((s) => [s.label, s.value]), ["Sector", "Applied"]))}
    ${card("Finance firm categories", `${apps.filter((j) => j.fin).length} applications to finance firms`, hbars(segs, { total: apps.filter((j) => j.fin).length }), tableView(segs.map((s) => [s.label, s.value]), ["Category", "Applied"]))}
    ${card("Pipeline", "Change a job's stage from its dropdown", hbars(funnel, { ramp: true, total: apps.length }) + `<p class="muted an-foot">${rejected} rejected so far</p>`, tableView(funnel.map((s) => [s.label, s.value]), ["Stage", "Jobs"]))}
    ${card("Where", "", hbars(regions, { total: apps.length }), tableView(regions.map((s) => [s.label, s.value]), ["Region", "Applied"]))}
    ${card("Level", "", hbars(levels, { total: apps.length }), tableView(levels.map((s) => [s.label, s.value]), ["Level", "Applied"]))}
    ${card("Top companies", "Your 10 most-applied employers", hbars(companies), tableView(companies.map((s) => [s.label, s.value]), ["Company", "Applied"]))}
    ${card("How fast you apply", "Time from posting to your application", hbars(speed, { total: withPost.length }), tableView(speed.map((s) => [s.label, s.value]), ["After posting", "Applied"]))}
    ${card("By weekday", "When you tend to apply", columns(weekdays, { width: 420, height: 190 }), tableView(weekdays.map((s) => [s.label, s.value]), ["Day", "Applied"]))}
    ${card("Where you found them", "", hbars(sources, { total: apps.length }), tableView(sources.map((s) => [s.label, s.value]), ["Source", "Applied"]))}
    ${card("Recent applications", "", `<div class="table-wrap"><table class="small recent"><thead><tr><th>Applied</th><th>Company</th><th>Role</th><th>Sector</th><th>Stage</th><th></th></tr></thead><tbody>
      ${apps.slice(0, 25).map((j) => `<tr data-id="${j.id}"><td>${new Date(j.applied_at * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</td>
        <td><b>${esc(j.uni || j.company)}</b></td><td>${esc(j.title)}</td><td>${j.categories.split(",").map((c) => `<span class="tag">${esc(CAT_LABEL[c] || c)}</span>`).join("")}</td>
        <td>${statusSelect(j)}</td><td>${j.url ? `<a href="${esc(j.url)}" target="_blank" rel="noopener">Open ↗</a>` : ""}</td></tr>`).join("")}
      </tbody></table></div>`, "", true)}
  </div>`;

  $$("[data-range]").forEach((b) => (b.onclick = () => { AN_RANGE = +b.dataset.range; renderAnalytics(); }));
  $("#an-refresh").onclick = loadAnalytics;
  $$("#an .recent select").forEach((sel) => (sel.onchange = async () => {
    const id = sel.closest("tr").dataset.id;
    await postStatus(id, sel.value);
    toast(`Stage → ${sel.value}`);
    loadAnalytics();
  }));
}

// One tooltip for every chart mark with data-tip.
document.addEventListener("mousemove", (e) => {
  const t = e.target.closest?.("[data-tip]"), tip = $("#viz-tip");
  if (!t || !t.closest("#an")) { tip.classList.remove("show"); return; }
  tip.textContent = t.dataset.tip;
  tip.classList.add("show");
  const x = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8), y = e.clientY - tip.offsetHeight - 12;
  tip.style.left = `${x}px`; tip.style.top = `${y < 8 ? e.clientY + 18 : y}px`;
});

// ------------------------------------------------------------------ QUICK-COPY BAR
// Slides up from the bottom once you scroll; one click copies a link or saved answer. Everything autosaves.
let PROFILE = { links: [], snippets: [], notes: "" }, QPIN = false;
try { QPIN = localStorage.getItem("qpin") === "1"; } catch {}

async function loadProfile() {
  PROFILE = await api("/api/profile");
  renderQbar();
  $("#q-notes").value = PROFILE.notes || "";
}
let qTimer;
function saveProfile() {
  clearTimeout(qTimer);
  $("#q-saved").textContent = "saving…";
  qTimer = setTimeout(async () => {
    await api("/api/profile", { method: "POST", body: PROFILE });
    $("#q-saved").textContent = "saved";
    renderChips();
  }, 700);
}
function copy(text, what) {
  if (!text) return toast(`Add your ${what} first (Notes & edit ▴)`);
  navigator.clipboard.writeText(text);
  toast(`Copied ${what}`);
}
function renderChips() {
  const links = PROFILE.links.filter((l) => l.value), snips = PROFILE.snippets.filter((x) => x.value);
  $("#q-chips").innerHTML = (links.length || snips.length)
    ? links.map((l, i) => `<button class="qchip" data-l="${PROFILE.links.indexOf(l)}" title="${esc(l.value)}"><b>${esc(l.label)}</b> ${esc(l.value.replace(/^https?:\/\/(www\.)?/, "").slice(0, 34))}</button>`).join("")
      + snips.map((x) => `<button class="qchip snip" data-s="${PROFILE.snippets.indexOf(x)}" title="${esc(x.value.slice(0, 200))}">📝 ${esc(x.label)}</button>`).join("")
    : `<span class="muted">Add your LinkedIn, GitHub and saved answers → click “Notes &amp; edit”</span>`;
  $$("#q-chips [data-l]").forEach((b) => (b.onclick = () => copy(PROFILE.links[b.dataset.l].value, PROFILE.links[b.dataset.l].label)));
  $$("#q-chips [data-s]").forEach((b) => (b.onclick = () => copy(PROFILE.snippets[b.dataset.s].value, `"${PROFILE.snippets[b.dataset.s].label}"`)));
}
function renderQbar() {
  const row = (kind, x, i, big) => `<div class="qrow">
      <input class="ql" value="${esc(x.label)}" data-k="${kind}" data-i="${i}" data-f="label" placeholder="Label">
      ${big ? `<textarea rows="2" data-k="${kind}" data-i="${i}" data-f="value" placeholder="Your answer">${esc(x.value)}</textarea>`
            : `<input value="${esc(x.value)}" data-k="${kind}" data-i="${i}" data-f="value" placeholder="https://…">`}
      <button class="qcopy" data-copy="${kind}:${i}" title="Copy">⧉</button><button class="qdel" data-del="${kind}:${i}" title="Remove">×</button></div>`;
  $("#q-links").innerHTML = PROFILE.links.map((x, i) => row("links", x, i, false)).join("");
  $("#q-snips").innerHTML = PROFILE.snippets.map((x, i) => row("snippets", x, i, true)).join("");
  renderChips();
}
$("#qpanel").addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "q-notes") PROFILE.notes = t.value;
  else if (t.dataset.k) PROFILE[t.dataset.k][t.dataset.i][t.dataset.f] = t.value;
  else return;
  saveProfile();
});
$("#qpanel").addEventListener("click", (e) => {
  const c = e.target.dataset.copy, d = e.target.dataset.del;
  if (c) { const [k, i] = c.split(":"); copy(PROFILE[k][i].value, PROFILE[k][i].label); }
  if (d) { const [k, i] = d.split(":"); PROFILE[k].splice(+i, 1); renderQbar(); saveProfile(); }
});
$("#q-add-link").onclick = () => { PROFILE.links.push({ label: "", value: "" }); renderQbar(); $$("#q-links .ql").at(-1).focus(); };
$("#q-add-snip").onclick = () => { PROFILE.snippets.push({ label: "", value: "" }); renderQbar(); $$("#q-snips .ql").at(-1).focus(); };

function showQbar(on) { $("#qbar").classList.toggle("up", on); $("#q-fab").classList.toggle("hidden", on); }
function openPanel(on) {
  $("#qpanel").classList.toggle("hidden", !on);
  $("#q-toggle").innerHTML = on ? "Close ▾" : "Notes &amp; edit ▴";
  if (on) showQbar(true);
}
window.addEventListener("scroll", () => {
  if (QPIN || !$("#qpanel").classList.contains("hidden")) return;
  showQbar(window.scrollY > 120);
}, { passive: true });
$("#q-toggle").onclick = () => openPanel($("#qpanel").classList.contains("hidden"));
$("#q-fab").onclick = () => { showQbar(true); };
$("#q-pin").onclick = () => {
  QPIN = !QPIN;
  try { localStorage.setItem("qpin", QPIN ? "1" : "0"); } catch {}
  $("#q-pin").classList.toggle("on", QPIN);
  toast(QPIN ? "Bar pinned: always visible" : "Bar unpinned: shows when you scroll");
  if (!QPIN) showQbar(window.scrollY > 120);
};
$("#q-pin").classList.toggle("on", QPIN);
showQbar(QPIN);

// ------------------------------------------------------------------ users (admin) & your password
const when = (ts) => (ts ? `${ageText(Date.now() / 1000 - ts)} ago` : "never");
function genPassword() {
  const words = "maple river cedar falcon harbor quartz meadow comet orchid summit lantern pepper canyon velvet aurora".split(" ");
  const pick = () => words[crypto.getRandomValues(new Uint32Array(1))[0] % words.length];
  return `${pick()}-${pick()}-${pick()}-${crypto.getRandomValues(new Uint32Array(1))[0] % 90 + 10}`;
}
function renderUsers(users) {
  $("#users-body").innerHTML = users.map((u) => `<tr data-id="${u.id}" class="${u.active ? "" : "is-off"}">
    <td><b>${esc(u.username)}</b>${u.email ? `<br><span class="muted">${esc(u.email)}</span>` : ""}</td><td>${u.role === "admin" ? "Admin (you)" : "User"}</td>
    <td>${u.active ? '<span class="tag yes">Active</span>' : '<span class="tag no">Off</span>'}</td>
    <td>${u.applied}</td><td>${when(u.last_login)}</td><td>${when(u.last_active)}</td>
    <td class="extras">${u.role === "admin" ? "" : `<label class="check" title="Give this person the US citizen jobs tab"><input type="checkbox" data-u="citizen" ${u.features.includes("citizen") ? "checked" : ""}> 🇺🇸</label>
      <button data-u="welcome" data-note="${esc(u.welcome)}" title="${u.welcome ? esc(u.welcome) + (u.welcome_big ? " (big, every time the page opens)" : " (banner, once per sign-in)") : "Write a note this person sees after each sign-in"}">💬${u.welcome ? (u.welcome_big ? " ✓ big" : " ✓") : ""}</button>`}</td>
    <td class="acts">${u.role === "admin" ? "" : `<button data-u="reset">Reset password</button>
      <button data-u="toggle">${u.active ? "Turn off" : "Turn on"}</button><button data-u="del" class="danger">Delete</button>`}</td></tr>`).join("");
}
async function loadUsers() {
  try { renderUsers(await api("/api/users")); } catch (e) { toast(e.message); }
}
$("#nu-gen").onclick = () => { $("#nu-pass").value = genPassword(); };
$("#user-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const username = $("#nu-name").value.trim(), email = $("#nu-email").value.trim(), password = $("#nu-pass").value;
  try {
    renderUsers(await api("/api/users", { method: "POST", body: { username, email, password } }));
    $("#user-form").reset();
    navigator.clipboard?.writeText(`jobs.sharmajai.com\nUsername: ${username}\nPassword: ${password}`).catch(() => {});
    toast(`Account "${username}" created · sign-in details copied, send them privately`, 5000);
  } catch (err) { toast(err.message, 4000); }
});
$("#users-body").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-u]");
  if (!b) return;
  const tr = b.closest("tr"), id = tr.dataset.id, name = tr.querySelector("b").textContent;
  try {
    if (b.dataset.u === "reset") {
      const pw = prompt(`New password for ${name} (8+ characters):`, genPassword());
      if (!pw) return;
      renderUsers(await api(`/api/users/${id}`, { method: "POST", body: { password: pw } }));
      navigator.clipboard?.writeText(pw).catch(() => {});
      toast(`Password reset for ${name} (copied). They're signed out everywhere.`, 4000);
    } else if (b.dataset.u === "citizen") {
      renderUsers(await api(`/api/users/${id}`, { method: "POST", body: { features: b.checked ? ["citizen"] : [] } }));
      toast(b.checked ? `${name} now has the 🇺🇸 US citizen jobs tab` : `US citizen jobs tab removed for ${name}`);
    } else if (b.dataset.u === "welcome") {
      const note = prompt(`Welcome note for ${name} — shown after each sign-in until they close it. Leave empty to remove it.`, b.dataset.note);
      if (note === null) return;
      const big = !!note.trim() && confirm(`Show it BIG in the centre of the page every time ${name} opens the portal?\n\nOK = big, every time\nCancel = a banner at the top, once after each sign-in`);
      renderUsers(await api(`/api/users/${id}`, { method: "POST", body: { welcome: note, welcome_big: big } }));
      toast(!note.trim() ? `Welcome note removed for ${name}` : big ? `${name} will see it every time they open the portal` : `${name} will see it the next time they sign in`);
    } else if (b.dataset.u === "toggle") {
      const on = b.textContent === "Turn on";
      renderUsers(await api(`/api/users/${id}`, { method: "POST", body: { active: on } }));
      toast(on ? `${name} can sign in again` : `${name} is signed out and can't sign in`);
    } else if (b.dataset.u === "del") {
      if (!confirm(`Delete ${name}'s account and their applied / wait / decline marks? This can't be undone.`)) return;
      renderUsers(await api(`/api/users/${id}`, { method: "DELETE" }));
      toast(`Deleted ${name}`);
    }
  } catch (err) { toast(err.message, 4000); }
});
$("#pass-form").addEventListener("submit", async (e) => {
  if (e.submitter && e.submitter.value === "cancel") return;
  e.preventDefault();
  try {
    await api("/api/me/password", { method: "POST", body: { current: $("#pw-cur").value, new: $("#pw-new").value } });
    $("#dlg-pass").close();
    toast("Password changed ✓");
  } catch (err) { $("#pw-msg").textContent = err.message; }
});

// ------------------------------------------------------------------ Handshake (admin): bookmark + paste import
// The bookmark runs on Handshake's page, in your own signed-in browser: it reads the job cards on screen and copies them.
const HS_BOOKMARKLET = `javascript:(()=>{const seen=new Set(),out=[];for(const a of document.querySelectorAll('a[href*="/jobs/"]')){const m=a.href.match(/\\/jobs\\/(\\d+)/);if(!m||seen.has(m[1]))continue;let c=a;for(let i=0;i<7&&c.parentElement;i++){c=c.parentElement;if(c.innerText.split('\\n').filter(s=>s.trim()).length>=4)break}seen.add(m[1]);out.push({id:m[1],url:'https://app.joinhandshake.com/jobs/'+m[1],title:(a.innerText||'').trim().split('\\n')[0],lines:c.innerText.split('\\n').map(s=>s.trim()).filter(Boolean).slice(0,10)})}const t=JSON.stringify({handshake:out});const done=()=>alert('Copied '+out.length+' Handshake jobs. Paste them into the portal (Handshake tab).');navigator.clipboard.writeText(t).then(done,()=>prompt('Copy this, then paste it into the portal:',t))})()`;
$("#hs-bookmarklet").setAttribute("href", HS_BOOKMARKLET);
$("#hs-bookmarklet").addEventListener("click", (e) => { e.preventDefault(); toast("Drag this button to your bookmarks bar, then click it on a Handshake job-search page.", 5000); });
$("#hs-import").onclick = async () => {
  const text = $("#hs-text").value.trim();
  if (!text) return toast("Paste what the bookmark copied first.");
  try {
    const r = await api("/api/handshake/import", { method: "POST", body: { text } });
    $("#hs-text").value = "";
    $("#hs-msg").textContent = `Imported ${r.found} jobs (${r.new} new). The list updates in a minute.`;
    delete STORE.handshake;
    setTimeout(loadJobs, 8000);
  } catch (e) { $("#hs-msg").textContent = e.message; }
};

// ------------------------------------------------------------------ STARTUPS (startup radar, every user)
// Built once a day on the server from the YC directory, SEC Form D filings, funding news and Launch HN.
let SU = null, SUSHOWN = 60;
const SUF = { stage: "", cat: "", src: "", age: "", q: "", sort: "recent", hiring: false, jobs: false };
const SU_SRC = [["", "All sources"], ["yc", "Y Combinator"], ["sec", "SEC funding filings"], ["news", "In the news"]];
const SU_AGE = [["", "Any time"], [7, "New this week"], [30, "This month"], [90, "Last 3 months"], [365, "This year"]];
const money = (a) => !a ? "" : a >= 1e9 ? `$${(a / 1e9).toFixed(1)}B` : a >= 1e6 ? `$${(a / 1e6).toFixed(a >= 1e8 ? 0 : 1)}M` : `$${Math.round(a / 1e3)}K`;
const suWhen = (s) => s.raised_at || s.added || 0;
const liSearch = (q) => `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(q)}`;

async function loadStartups() {
  if (!SU) {
    $("#su-list").innerHTML = `<p class="muted"><span class="spinner"></span> Loading startups…</p>`;
    try { SU = await api("/api/startups"); } catch (e) { $("#su-list").innerHTML = `<p class="flag">${esc(e.message)}</p>`; return; }
    SU.catLabel = Object.fromEntries(SU.categories);
    SU.catLabel.other = "Other";
    $("#su-rec").innerHTML = SU.recommended.map((r) => `<li><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.name)} ↗</a><br><span class="muted">${esc(r.about)}</span></li>`).join("");
  }
  renderStartups();
}

function suMatch(s, skip) {
  const now = SU.now;
  if (skip !== "stage" && SUF.stage && (s.stage || "unknown") !== SUF.stage) return false;
  if (skip !== "cat" && SUF.cat && !s.cats.includes(SUF.cat)) return false;
  if (skip !== "src" && SUF.src && !s.src.includes(SUF.src)) return false;
  if (skip !== "age" && SUF.age && now - suWhen(s) > SUF.age * 86400) return false;
  if (SUF.hiring && !s.hiring) return false;
  if (SUF.jobs && !s.jobs) return false;
  if (SUF.q) {
    const hay = `${s.name} ${s.one_liner || ""} ${s.description || ""} ${s.tags || ""} ${s.location || ""} ${s.batch || ""} ${(s.people || []).map((p) => p.name).join(" ")}`.toLowerCase();
    if (!SUF.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

function suTrends() {
  // What's being started and funded right now: the last 30 days, by category, plus the biggest rounds.
  const recent = SU.startups.filter((s) => SU.now - suWhen(s) <= 30 * 86400);
  const funded = recent.filter((s) => s.amount);
  const by = {};
  recent.forEach((s) => s.cats.forEach((c) => (by[c] = (by[c] || 0) + 1)));
  const top = Object.entries(by).filter(([c]) => c !== "other").sort((a, b) => b[1] - a[1]).slice(0, 8);
  const max = Math.max(1, ...top.map(([, n]) => n));
  const big = [...funded].sort((a, b) => b.amount - a.amount).slice(0, 5);
  return `<div class="card su-trend"><h3>Where the action is · last 30 days</h3>
      <p class="muted">${recent.length.toLocaleString()} new or newly funded startups · ${money(funded.reduce((t, s) => t + s.amount, 0))} raised in rounds we saw</p>
      ${top.map(([c, n]) => `<button class="su-bar" data-cat="${c}"><span>${esc(SU.catLabel[c] || c)}</span><i style="width:${(n / max) * 100}%"></i><b>${n}</b></button>`).join("")}</div>
    <div class="card su-trend"><h3>Biggest rounds this month</h3>${big.map((s) => `<div class="su-big"><b>${esc(s.name)}</b> <span class="tag">${money(s.amount)}${s.round ? " · " + esc(s.round) : ""}</span><br><span class="muted">${esc((s.one_liner || "").slice(0, 90))}</span></div>`).join("") || `<p class="muted">No rounds yet.</p>`}</div>`;
}

function suCard(s) {
  const stage = s.stage ? `<span class="tag su-st ${s.stage}">${esc(SU.stages[s.stage])}</span>` : "";
  const raise = s.amount || s.round ? `<span class="tag">${[money(s.amount), s.round].filter(Boolean).join(" · ")}${s.raised_at ? " · " + new Date(s.raised_at * 1000).toLocaleDateString() : ""}</span>` : "";
  const cats = s.cats.filter((c) => c !== "other").map((c) => `<span class="tag">${esc(SU.catLabel[c] || c)}</span>`).join("");
  const facts = [s.location, s.batch && `YC ${s.batch}`, s.team_size && `${s.team_size} people`, s.founded && `founded ${s.founded}`].filter(Boolean).map(esc).join(" · ");
  const links = [
    s.website && `<a href="${esc(s.website)}" target="_blank" rel="noopener">Website ↗</a>`,
    s.yc_url && `<a href="${esc(s.yc_url)}" target="_blank" rel="noopener">YC page ↗</a>`,
    `<a href="${esc(s.linkedin || `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(s.name)}`)}" target="_blank" rel="noopener">LinkedIn ↗</a>`,
    s.jobs && `<a href="#jobs" data-jobs="${esc(s.name)}">💼 ${s.jobs} job${s.jobs > 1 ? "s" : ""} here</a>`,
    s.hiring && !s.jobs && `<span class="muted">Hiring (YC)</span>`,
    s.news && `<a href="#" data-news="${esc(s.id)}">📰 ${s.news} in the news</a>`,
  ].filter(Boolean).join(" · ");
  return `<div class="card su-card" data-id="${esc(s.id)}">
    <div class="su-top"><b class="su-name">${esc(s.name)}</b> ${stage} ${raise}</div>
    ${s.one_liner ? `<div>${esc(s.one_liner)}</div>` : ""}
    ${s.description && s.description !== s.one_liner ? `<div class="muted su-desc">${esc(s.description)}</div>` : ""}
    <div class="su-meta">${cats} <span class="muted">${facts}</span></div>
    <div class="su-links">${links}</div>
    <div class="su-people">${suPeople(s)}</div>
  </div>`;
}

function suPeople(s) {
  // Founders from the YC page / executives from the SEC filing; the company's own contact address and phone.
  const contact = [s.email && `<a href="mailto:${esc(s.email)}">✉ ${esc(s.email)}</a>`, s.phone && `☎ ${esc(s.phone)} <span class="muted">(SEC filing)</span>`].filter(Boolean).join(" · ");
  if (!s.people) {
    return `<button class="su-load" data-people="${esc(s.id)}">👤 Founders &amp; contacts</button>
      <a href="${esc(liSearch(`${s.name} CEO`))}" target="_blank" rel="noopener">🔍 CEO on LinkedIn</a>${contact ? " · " + contact : ""}`;
  }
  const ppl = s.people.map((p) => `<span class="su-person"><b>${esc(p.name)}</b> <span class="muted">${esc(p.title || "")}</span>
      <a href="${esc(p.linkedin || liSearch(`${p.name} ${s.name}`))}" target="_blank" rel="noopener">${p.linkedin ? "LinkedIn ↗" : "🔍 LinkedIn"}</a>${p.twitter ? ` <a href="${esc(p.twitter)}" target="_blank" rel="noopener">X ↗</a>` : ""}</span>`).join("");
  return `${ppl || `<span class="muted">No founders listed.</span> <a href="${esc(liSearch(`${s.name} founder`))}" target="_blank" rel="noopener">🔍 Founders on LinkedIn</a>`}${contact ? `<div>${contact}</div>` : ""}`;
}

function renderStartups() {
  if (!SU) return;
  SUF.q = $("#su-q").value.trim();
  const base = (skip) => SU.startups.filter((s) => suMatch(s, skip));
  const forStage = base("stage"), forCat = base("cat"), forSrc = base("src"), forAge = base("age");
  const ago = Math.round((Date.now() / 1000 - SU.now) / 3600);
  $("#su-sub").textContent = `${SU.startups.length.toLocaleString()} startups from the Y Combinator directory, SEC funding filings (Form D), TechCrunch, Crunchbase News, Sifted, EU-Startups, BetaKit, Inc42 and Launch HN · scanned ${ago < 1 ? "within the hour" : ago + "h ago"} · news every 3 hours, full scan daily`;
  $("#su-trends").innerHTML = suTrends();
  $$("#su-trends [data-cat]").forEach((b) => (b.onclick = () => { SUF.cat = SUF.cat === b.dataset.cat ? "" : b.dataset.cat; SUSHOWN = 60; renderStartups(); }));
  const suChips = (el, items, key, rows, test) => {
    el.innerHTML = items.map(([v, l]) => `<button class="chip ${String(SUF[key]) === String(v) ? "on" : ""}" data-v="${v}">${esc(l)}<small>${v === "" ? rows.length : rows.filter((s) => test(s, v)).length}</small></button>`).join("");
    $$("button", el).forEach((b) => (b.onclick = () => { SUF[key] = b.dataset.v === "" ? "" : isNaN(b.dataset.v) ? b.dataset.v : Number(b.dataset.v); SUSHOWN = 60; renderStartups(); }));
  };
  suChips($("#su-stage"), [["", "All stages"], ...Object.entries(SU.stages), ["unknown", "Stage unknown"]], "stage", forStage, (s, v) => (s.stage || "unknown") === v);
  suChips($("#su-cat"), [["", "All categories"], ...SU.categories], "cat", forCat, (s, v) => s.cats.includes(v));
  suChips($("#su-src"), SU_SRC, "src", forSrc, (s, v) => s.src.includes(v));
  suChips($("#su-age"), SU_AGE, "age", forAge, (s, v) => SU.now - suWhen(s) <= v * 86400);

  const rows = base();
  const sorts = { recent: (s) => -suWhen(s), amount: (s) => -(s.amount || 0), team: (s) => -(s.team_size || 0), name: (s) => s.name.toLowerCase() };
  const k = sorts[SUF.sort];
  rows.sort((a, b) => { const x = k(a), y = k(b); return x < y ? -1 : x > y ? 1 : 0; });
  $("#su-count").textContent = `${rows.length.toLocaleString()} startups`;
  $("#su-list").innerHTML = rows.slice(0, SUSHOWN).map(suCard).join("") || `<p class="muted">No startups match.</p>`;
  $("#su-more").classList.toggle("hidden", rows.length <= SUSHOWN);
  renderSuNews();
}

function renderSuNews(only) {
  const items = only ? SU.news.filter((n) => n.startup_id === only) : SU.news.slice(0, 60);
  $("#su-news").innerHTML = (only ? `<button class="chip" id="su-news-all">← All news</button>` : "") + items.map((n) => `<div class="su-item">
      <a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a>
      <div class="muted">${esc(n.source)} · ${new Date(n.published * 1000).toLocaleDateString()}${n.funding ? ` · <span class="tag su-st second">${[money(n.amount), n.round].filter(Boolean).join(" · ") || "funding"}</span>` : ""}</div></div>`).join("");
  const back = $("#su-news-all");
  if (back) back.onclick = () => renderSuNews();
}

$("#su-list").addEventListener("click", async (e) => {
  const load = e.target.closest("[data-people]"), jobs = e.target.closest("[data-jobs]"), news = e.target.closest("[data-news]");
  if (load) {
    const s = SU.startups.find((x) => x.id === load.dataset.people);
    load.disabled = true;
    load.innerHTML = `<span class="spinner"></span> Looking up…`;
    try {
      const r = await api(`/api/startups/${encodeURIComponent(s.id)}/people`);
      Object.assign(s, { people: r.people || [], linkedin: r.linkedin || s.linkedin, founded: r.founded || s.founded, email: r.email || s.email, phone: r.phone || s.phone });
    } catch { s.people = []; }
    load.closest(".su-card").outerHTML = suCard(s);
  } else if (jobs) {
    e.preventDefault();
    showTab("jobs");
    $("#q").value = jobs.dataset.jobs;
    F.q = jobs.dataset.jobs;
    renderJobs();
  } else if (news) {
    e.preventDefault();
    renderSuNews(news.dataset.news);
    $("#su-news").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
});
let SUQT = null;
$("#su-q").oninput = () => { clearTimeout(SUQT); SUQT = setTimeout(() => { SUSHOWN = 60; renderStartups(); }, 200); };
$("#su-sort").onchange = (e) => { SUF.sort = e.target.value; renderStartups(); };
$("#su-hiring").onchange = (e) => { SUF.hiring = e.target.checked; SUSHOWN = 60; renderStartups(); };
$("#su-jobs").onchange = (e) => { SUF.jobs = e.target.checked; SUSHOWN = 60; renderStartups(); };
$("#su-more").onclick = () => { SUSHOWN += 120; renderStartups(); };
$("#su-scan").onclick = async () => {
  const r = await api("/api/startups/refresh", { method: "POST", body: { full: true } });
  toast(r.started ? "Scanning — takes a few minutes; reopen the tab after" : "A scan is already running");
};

// ------------------------------------------------------------------ guests: what a free account adds
const JOIN = {
  apply: ["Create a free account to apply",
    "Apply links open the employer's own posting. With an account you also see which employers have sponsored H-1B visas, and the portal remembers every job you apply to."],
  analytics: ["Your analytics need an account",
    "Analytics shows every job you've marked as applied: how many a day, which companies and roles, and where you're waiting to hear back."],
  startups: ["The startup radar is for members",
    "A daily scan of new Y Combinator companies, SEC Form D filings and funding news: what each startup does, its stage, its founders and whether it's hiring."],
  unis: ["Universities are for members",
    "Jobs at universities, which are usually exempt from the H-1B lottery, with each university's own career site."],
  default: ["That needs a free account",
    "Create an account with your email to see apply links, H-1B sponsorship history and the finance-firm column, and to track your applications."],
};
function showJoin(key) {
  const [title, text] = JOIN[key] || JOIN.default;
  $("#join-title").textContent = title;
  $("#join-text").textContent = text;
  $("#join-signup").classList.toggle("hidden", !STATUS.signup);
  $("#dlg-join").showModal();
}
document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-join]");
  if (!a || !isGuest()) return;
  e.preventDefault();
  showJoin(a.dataset.join);
});

// ------------------------------------------------------------------ boot
(async () => {
  await loadStatus();
  const start = location.hash.slice(1);
  if (start in REGION_TABS) Object.assign(F, { view: Explore.views.includes(start) ? start : "", region: REGION_TABS[start], topset: start === "top", opt: start === "opt" && isAdmin(), cit: start === "citizen" && hasFeat("citizen"), cat: start === "canhr" ? "hr" : "" });
  if (F.cit) loadCitizen();
  if (!isGuest()) try { FIN_SEGMENTS = Object.entries((await api("/api/finance")).segments); } catch {}
  await loadPatterns();
  if (isAdmin()) loadApify();
  const jobsLoaded = loadJobs();
  window.JOBS_READY = jobsLoaded.catch(() => {});
  if (!isGuest()) {
    jobsLoaded.then(() => Me.init());
    loadUnis();
    pollRefresh();
    loadProfile();
  }
  if (start && openFromList(start)) { /* opened one company's jobs, or the starred ones */ }
  else if (start) showTab(start);
  else if (!isGuest()) showTab("today");
  else shellFor("jobs");
})();
