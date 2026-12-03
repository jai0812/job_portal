// Job Portal · built by JAI SHARMA
// "You" features for signed-in people: the momentum bar (applications so far, today's goal, the day streak),
// their own job alerts, and the resume match. The resume never leaves the browser: it's read here, kept in
// this browser's storage, and compared with job titles and descriptions here.
const Me = (() => {
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };
  let STREAK = null, ALERTS = null, GOAL = store.get("sj_goal", 5), RESUME = store.get("sj_resume", null);
  const DETAIL = {};  // job id → full match against the description
  const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  // ---------------------------------------------------------------- applications: so far, this week, today
  function counts() {
    const now = new Date(), today = new Date(now); today.setHours(0, 0, 0, 0);
    const week = new Date(today); week.setDate(week.getDate() - ((week.getDay() + 6) % 7));  // since Monday
    let total = 0, wk = 0, td = 0;
    for (const m of Object.values(MARKS)) {
      if (!m || !APPLIED.has(m[0])) continue;
      total++;
      const t = (m[2] || 0) * 1000;
      if (t >= week.getTime()) wk++;
      if (t >= today.getTime()) td++;
    }
    return { total, week: wk, today: td };
  }
  const MILESTONES = [1, 5, 10, 25, 50, 75, 100, 150, 200, 300, 500];
  function nudge(c) {
    const left = Math.max(0, GOAL - c.today);
    if (!c.total) return ["Your first application is the hardest one.", "Pick one job below and hit Apply ↗. It counts the moment you do."];
    if (left === 0) return ["Today's goal done. 🎉", c.today > GOAL ? `${c.today} today, ${c.today - GOAL} past your goal. Every extra one is a free lottery ticket.` : "Anything more today is a bonus."];
    const next = MILESTONES.find((m) => m > c.total);
    const tail = next && next - c.total <= left ? ` That also gets you to <b>${next}</b> in total.` : "";
    return [c.today ? `${left} more to hit today's goal.` : "Let's do more today.", `${left === 1 ? "One more application" : `${left} applications`} and today's done.${tail}`];
  }

  // ---------------------------------------------------------------- the bar
  function ring(done, goal) {
    const r = 22, c = 2 * Math.PI * r, p = Math.min(1, goal ? done / goal : 0);
    return `<svg class="me-ring" viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="${r}" class="track"/>
      <circle cx="28" cy="28" r="${r}" class="fill${p >= 1 ? " done" : ""}" stroke-dasharray="${(c * p).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 28 28)"/>
      <text x="28" y="33" text-anchor="middle">${done}/${goal}</text></svg>`;
  }
  function weekDots() {
    const have = new Set((STREAK && STREAK.days) || []), out = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const k = localDay(d), label = "MTWTFSS"[(d.getDay() + 6) % 7];
      out.push(`<span class="dot${have.has(k) ? " on" : ""}${i === 0 ? " today" : ""}" title="${d.toDateString()}">${label}</span>`);
    }
    return out.join("");
  }
  function render() {
    const bar = $("#me-bar");
    if (!bar || isGuest()) return;
    const c = counts(), [head, sub] = nudge(c), s = STREAK || { streak: 1, best: 1 };
    const tomorrow = s.streak >= 1 ? `Open the portal tomorrow to make it <b>${s.streak + 1}</b>.` : "";
    const nAlerts = ALERTS ? ALERTS.searches.length : 0;
    bar.innerHTML = `
      <div class="me-card me-apps">
        <div class="me-big"><span class="n">${c.total.toLocaleString()}</span><span class="l">application${c.total === 1 ? "" : "s"} so far</span></div>
        <div class="me-msg"><b>${head}</b><span>${sub}</span><span class="muted">${c.week} this week · ${c.today} today</span></div>
      </div>
      <div class="me-card me-goal" title="Today's goal: click to change it">
        ${ring(c.today, GOAL)}
        <div><b>Today's goal</b><span class="muted">${c.today >= GOAL ? "Done ✓" : `${GOAL - c.today} to go`} · <button class="link-btn" id="me-goal">change</button></span></div>
      </div>
      <div class="me-card me-streak${s.streak >= 3 ? " hot" : ""}">
        <div class="flame" aria-hidden="true">🔥</div>
        <div><b>${s.streak}-day streak</b><span class="muted">${s.best > s.streak ? `Best: ${s.best} days · ` : s.streak > 1 ? "Your best yet · " : ""}${tomorrow}</span>
          <div class="dots">${weekDots()}</div></div>
      </div>
      <div class="me-card me-tools">
        <button id="me-alert" class="me-tool"><span>🔔</span><span><b>${nAlerts ? `${nAlerts} alert${nAlerts > 1 ? "s" : ""} on` : "Alert me"}</b><span class="muted">${nAlerts ? "Manage your alerts" : "for jobs like these"}</span></span></button>
        <button id="me-resume" class="me-tool"><span>📄</span><span><b>${RESUME ? "Resume match on" : "Resume match"}</b><span class="muted">${RESUME ? `${RESUME.skills.length} skills · update` : "See how well you fit"}</span></span></button>
      </div>`;
    $("#me-goal").onclick = () => {
      const v = prompt("How many applications a day do you want to aim for?", GOAL);
      const n = parseInt(v, 10);
      if (n > 0 && n <= 100) { GOAL = n; store.set("sj_goal", n); render(); }
    };
    $("#me-alert").onclick = openAlerts;
    $("#me-resume").onclick = openResume;
  }

  // a cheer when today's goal or a milestone is reached (once per day / once per milestone)
  let lastToday = null, lastTotal = null;
  function cheer() {
    const c = counts();
    if (lastToday != null && c.today > lastToday) {
      if (c.today === GOAL) celebrate(`🎉 Daily goal hit: ${GOAL} applications today!`);
      else if (MILESTONES.includes(c.total) && c.total > lastTotal) celebrate(`🏁 ${c.total} applications in total. Keep going!`);
    }
    lastToday = c.today; lastTotal = c.total;
  }
  function celebrate(msg) {
    toast(msg, 4200);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const box = document.createElement("div");
    box.className = "confetti";
    box.innerHTML = Array.from({ length: 36 }, (_, i) => `<i style="--x:${(Math.random() * 100).toFixed(1)}vw;--d:${(0.9 + Math.random() * 1.2).toFixed(2)}s;--r:${Math.round(Math.random() * 720)}deg;--c:${["#ffc629", "#36cf7b", "#2f5bd3", "#ff6b6b", "#b17cff"][i % 5]}"></i>`).join("");
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 2600);
  }

  // ---------------------------------------------------------------- streak (counted by the server, per calendar day here)
  async function visit() {
    try {
      STREAK = await api("/api/me/visit", { method: "POST", body: { day: localDay() } });
      if (STREAK.gained && STREAK.streak > 1 && [3, 7, 14, 30, 50, 100].includes(STREAK.streak)) celebrate(`🔥 ${STREAK.streak}-day streak! You're on a roll.`);
      else if (STREAK.gained) {
        const c = counts();
        if (c.total) toast(`👋 Welcome back! ${c.total} application${c.total === 1 ? "" : "s"} so far. Let's add a few more today.`, 4200);
      }
    } catch { STREAK = null; }
  }

  // ---------------------------------------------------------------- alerts
  const HOURS = Array.from({ length: 18 }, (_, i) => i + 5);
  async function openAlerts() {
    const dlg = $("#dlg-alerts");
    try { ALERTS = await api("/api/me/alerts"); } catch (e) { return toast(e.message); }
    drawAlerts();
    dlg.showModal();
  }
  function currentSearch() {
    return { region: F.region === "handshake" ? "us" : F.region, cat: F.cat, level: F.level, q: F.q, h1b: F.h1b, top: F.top || F.topset, imm: F.imm, fin: F.fin };
  }
  function drawAlerts() {
    const a = ALERTS, box = $("#al-body");
    const cur = currentSearch(), curName = describe(cur);
    const has = a.searches.some((s) => ["region", "cat", "level", "q", "h1b", "fin"].every((k) => (s[k] || "") === (cur[k] || "")) && !!s.top === !!cur.top && !!s.imm === !!cur.imm);
    box.innerHTML = `
      <section class="al-step">
        <h4><span class="num">1</span> What to watch</h4>
        <ul class="al-list">${a.searches.map((s, i) => `<li><span>🔎 ${esc(s.name)}</span><button class="link-btn" data-del="${i}">Remove</button></li>`).join("") || `<li class="muted">No searches yet.</li>`}</ul>
        ${has ? `<p class="muted">The list you're looking at is already saved.</p>` : a.searches.length < a.max
          ? `<button id="al-add" class="primary">+ Save the list I'm looking at: <b>${esc(curName)}</b></button>`
          : `<p class="muted">That's the most (${a.max}). Remove one to add another.</p>`}
      </section>
      <section class="al-step">
        <h4><span class="num">2</span> Where to send them</h4>
        <div class="al-ch">
          <label class="al-opt ${a.channel === "telegram" ? "on" : ""}"><input type="radio" name="al-ch" value="telegram" ${a.channel === "telegram" ? "checked" : ""} ${a.telegram_available ? "" : "disabled"}>
            <span><b>Telegram</b><span class="muted">${a.telegram_ready ? "Connected ✓" : a.telegram_available ? "Free. Takes 20 seconds." : "Not set up on this portal yet"}</span></span></label>
          <label class="al-opt ${a.channel === "ntfy" ? "on" : ""}"><input type="radio" name="al-ch" value="ntfy" ${a.channel === "ntfy" ? "checked" : ""}>
            <span><b>ntfy phone app</b><span class="muted">Free, no account. iPhone and Android.</span></span></label>
        </div>
        <div id="al-ch-help"></div>
      </section>
      <section class="al-step">
        <h4><span class="num">3</span> How often</h4>
        <div class="row"><label class="check"><input type="radio" name="al-mode" value="instant" ${a.mode === "instant" ? "checked" : ""}> As they come (checked every 10 to 30 minutes)</label></div>
        <div class="row"><label class="check"><input type="radio" name="al-mode" value="daily" ${a.mode === "daily" ? "checked" : ""}> One summary a day at
          <select id="al-hour">${HOURS.map((h) => `<option value="${h}" ${h === a.digest_hour ? "selected" : ""}>${h % 12 || 12} ${h < 12 ? "AM" : "PM"}</option>`).join("")}</select> Eastern</label></div>
      </section>
      <div class="al-foot">
        <label class="check"><input type="checkbox" id="al-on" ${a.enabled ? "checked" : ""} ${a.searches.length ? "" : "disabled"}> <b>Alerts on</b></label>
        <button id="al-test" ${a.channel ? "" : "disabled"}>Send a test</button>
      </div>`;
    const help = $("#al-ch-help");
    const fixButtons = () => $$("button:not([type])", box).forEach((b) => (b.type = "button"));
    if (a.channel === "telegram") help.innerHTML = a.telegram_ready ? `<p class="muted">Alerts go to your Telegram chat with the portal's bot.</p>`
      : `<ol class="al-how"><li><button id="al-tg" class="primary">Open Telegram</button> and press <b>Start</b> there.</li><li>Come back and <button id="al-tg-check">I pressed Start</button></li></ol>`;
    else if (a.channel === "ntfy") help.innerHTML = `<ol class="al-how"><li>Install <b>ntfy</b> (free) from the <a href="https://apps.apple.com/app/ntfy/id1625396347" target="_blank" rel="noopener">App Store</a> or <a href="https://play.google.com/store/apps/details?id=io.heckel.ntfy" target="_blank" rel="noopener">Google Play</a>.</li>
      <li>Tap <b>+</b> and subscribe to this topic: <code class="copyable" id="al-topic" title="Click to copy">${esc(a.ntfy_topic)}</code></li>
      <li>Press <b>Send a test</b> below.</li></ol><p class="muted small">The topic name works like a password: don't share it.</p>`;
    fixButtons();
    $("#al-add") && ($("#al-add").onclick = async () => { ALERTS = await api("/api/me/alerts/add", { method: "POST", body: currentSearch() }).catch((e) => (toast(e.message), ALERTS)); drawAlerts(); render(); });
    $$("[data-del]", box).forEach((b) => (b.onclick = () => save({ searches: a.searches.filter((_, i) => i !== +b.dataset.del) })));
    $$("input[name=al-ch]", box).forEach((r) => (r.onchange = () => save({ channel: r.value })));
    $$("input[name=al-mode]", box).forEach((r) => (r.onchange = () => save({ mode: r.value })));
    $("#al-hour").onchange = (e) => save({ digest_hour: +e.target.value, mode: "daily" });
    $("#al-on").onchange = (e) => save({ enabled: e.target.checked });
    $("#al-test").onclick = async () => { try { await api("/api/me/alerts/test", { method: "POST" }); toast("Test sent. Check your phone 📱"); } catch (e) { toast(e.message, 5000); } };
    $("#al-topic") && ($("#al-topic").onclick = () => { navigator.clipboard.writeText(a.ntfy_topic); toast("Topic copied"); });
    $("#al-tg") && ($("#al-tg").onclick = async () => { try { const r = await api("/api/me/alerts/telegram", { method: "POST" }); window.open(r.url, "_blank", "noopener"); } catch (e) { toast(e.message, 5000); } });
    $("#al-tg-check") && ($("#al-tg-check").onclick = async () => { try { ALERTS = await api("/api/me/alerts/telegram/check", { method: "POST" }); toast("Telegram connected ✓"); drawAlerts(); render(); } catch (e) { toast(e.message, 5000); } });
  }
  async function save(patch) {
    try { ALERTS = await api("/api/me/alerts", { method: "POST", body: patch }); } catch (e) { toast(e.message); }
    drawAlerts(); render();
  }
  const CATN = { swe: "Software", data: "Data", finance: "Finance", hr: "HR", it: "IT support", other: "Other" };
  const LVN = { internship: "Internships", early_career: "Early career", experienced: "Experienced" };
  function describe(s) {
    return [s.q ? `"${s.q}"` : "", CATN[s.cat] || "", LVN[s.level] || "", { us: "US", india: "India", canada: "Canada", other: "Other countries" }[s.region] || "",
      ["sponsor", "yes"].includes(s.h1b) ? "has sponsored" : "", s.top ? "top companies" : "", s.imm ? "starts now" : ""].filter(Boolean).join(" · ") || "All new jobs";
  }

  // ---------------------------------------------------------------- resume match
  // Skills we look for in resumes and job descriptions: [label, pattern]. Plain words match as whole words.
  const SK = [
    ["Python", "python"], ["Java", "java(?!script)"], ["JavaScript", "javascript|\\bjs\\b"], ["TypeScript", "typescript"], ["C++", "c\\+\\+"], ["C#", "c#|\\.net\\b"],
    ["Go", "golang|\\bgo\\b(?= ?(lang|developer|engineer|services))"], ["Rust", "rust\\b"], ["Scala", "scala\\b"], ["Kotlin", "kotlin"], ["Swift", "swift\\b"], ["R", "\\br\\b(?=[ ,/)]| programming| studio)|rstudio"],
    ["SQL", "\\bsql\\b|t-sql|pl/sql"], ["PostgreSQL", "postgres"], ["MySQL", "mysql"], ["MongoDB", "mongo"], ["NoSQL", "nosql"], ["Snowflake", "snowflake"], ["BigQuery", "bigquery"], ["Redshift", "redshift"], ["Databricks", "databricks"],
    ["Spark", "\\bspark\\b|pyspark"], ["Hadoop", "hadoop"], ["Kafka", "kafka"], ["Airflow", "airflow"], ["dbt", "\\bdbt\\b"], ["ETL", "\\betl\\b|\\belt\\b"],
    ["React", "react(?!ive)"], ["Angular", "angular"], ["Vue", "vue\\.?js|\\bvue\\b"], ["Node.js", "node\\.?js"], ["Next.js", "next\\.?js"], ["HTML/CSS", "\\bhtml|\\bcss\\b"], ["Django", "django"], ["Flask", "flask"], ["FastAPI", "fastapi"], ["Spring", "spring boot|\\bspring\\b"],
    ["REST APIs", "rest(ful)? api|\\bapis?\\b"], ["GraphQL", "graphql"], ["Microservices", "microservice"],
    ["AWS", "\\baws\\b|amazon web services"], ["Azure", "azure"], ["GCP", "\\bgcp\\b|google cloud"], ["Docker", "docker"], ["Kubernetes", "kubernetes|\\bk8s\\b"], ["Terraform", "terraform"], ["CI/CD", "ci/cd|continuous integration|jenkins|github actions"], ["Linux", "linux|unix"], ["Git", "\\bgit\\b|github|gitlab"],
    ["Machine learning", "machine learning|\\bml\\b"], ["Deep learning", "deep learning|neural net"], ["NLP", "\\bnlp\\b|natural language"], ["Computer vision", "computer vision|opencv"], ["LLMs", "\\bllms?\\b|large language model|generative ai|genai|gpt"],
    ["PyTorch", "pytorch"], ["TensorFlow", "tensorflow|keras"], ["scikit-learn", "scikit|sklearn"], ["Pandas", "pandas"], ["NumPy", "numpy"], ["Statistics", "statistic"], ["A/B testing", "a/b test|experimentation"], ["Regression", "regression"], ["Forecasting", "forecast"],
    ["Tableau", "tableau"], ["Power BI", "power ?bi"], ["Looker", "looker"], ["Excel", "excel"], ["VBA", "\\bvba\\b|macros"], ["Google Sheets", "google sheets"], ["Data visualization", "data visuali[sz]ation|dashboards?"],
    ["Financial modeling", "financial model"], ["Valuation", "valuation|\\bdcf\\b"], ["Accounting", "accounting|gaap|ifrs"], ["FP&A", "fp&a|budgeting"], ["Bloomberg", "bloomberg"], ["Risk management", "risk management|market risk|credit risk"], ["Derivatives", "derivative|options pricing"], ["Fixed income", "fixed income|bonds?\\b"], ["Equity research", "equity research"], ["Portfolio management", "portfolio"], ["Quantitative analysis", "quantitative|\\bquant\\b"], ["Audit", "\\baudit"], ["Tax", "\\btax\\b"], ["SAP", "\\bsap\\b"], ["CFA", "\\bcfa\\b"], ["CPA", "\\bcpa\\b"],
    ["Agile", "agile|scrum|jira"], ["Product management", "product management|roadmap"], ["Project management", "project management|\\bpmp\\b"], ["Stakeholder management", "stakeholder"], ["Communication", "communication skills|presentation"],
    ["Salesforce", "salesforce"], ["Workday", "workday"], ["Recruiting", "recruit|talent acquisition|sourcing"], ["HRIS", "\\bhris\\b"], ["Payroll", "payroll"], ["Onboarding", "onboarding"],
    ["Help desk", "help ?desk|service desk|desktop support"], ["Active Directory", "active directory"], ["Networking", "\\btcp/ip|\\bnetworking\\b|\\bdns\\b|\\bvpn\\b"], ["Cybersecurity", "cyber ?security|\\bsoc\\b|siem"], ["ServiceNow", "servicenow"],
    ["Data structures", "data structures|algorithms"], ["System design", "system design|distributed systems"], ["Testing", "unit test|pytest|selenium|\\bqa\\b"], ["MATLAB", "matlab"], ["SAS", "\\bsas\\b"], ["Stata", "stata"], ["Figma", "figma"],
  ].map(([label, p]) => [label, new RegExp(/^[a-z ]+$/.test(p) ? `\\b${p}\\b` : p, "i")]);
  const ROLE = [  // what someone's resume says they are (or want to be) → words a matching job title has
    ["data analyst", /\b(data|business|analytics|bi|reporting|insights?|operations|product) analyst|analytics (engineer|associate)/i, "data"],
    ["data scientist", /data scien|machine learning|\bml\b|\bai\b|research scien/i, "data"],
    ["data engineer", /data engineer|analytics engineer|etl/i, "data"],
    ["software engineer", /software|developer|engineer(?!ing manager)|\bswe\b|full ?stack|back ?end|front ?end|mobile|devops|\bsre\b|platform/i, "swe"],
    ["financial analyst", /financ|investment|equity|credit|risk|treasury|fp&a|valuation|portfolio|quant|trading|banking|accounting|audit/i, "finance"],
    ["quant", /quant|trader|trading|strategist/i, "finance"],
    ["hr", /\bhr\b|human resources|people|talent|recruit/i, "hr"],
    ["it support", /it support|help ?desk|service desk|desktop|technician|systems administrator|network/i, "it"],
    ["product manager", /product manager|program manager|product owner/i, "other"],
    ["consultant", /consult|strategy|advisory/i, "other"],
  ];
  function skillsIn(text) {
    const t = ` ${text} `;
    return SK.filter(([, re]) => re.test(t)).map(([l]) => l);
  }
  function profile(text) {
    const lower = text.toLowerCase();
    // what the resume calls the person (job titles, objective), most-mentioned first; skills alone don't make a role
    const SAYS = {
      "data analyst": /\b(data|business|analytics|bi|reporting|product|operations) analyst/g, "data scientist": /data scientist|machine learning engineer|\bml engineer/g,
      "data engineer": /data engineer|analytics engineer/g, "software engineer": /software (engineer|developer|engineering)|full ?stack|back ?end developer|front ?end developer/g,
      "financial analyst": /(investment|financial|equity research|credit|risk|fp&a) analyst|investment banking/g, quant: /quant(itative)? (researcher|analyst|trader|developer)/g,
      hr: /human resources|talent acquisition|recruiter|\bhr (generalist|coordinator|assistant)/g, "it support": /help ?desk|desktop support|it support|service desk/g,
      "product manager": /product manager|program manager/g, consultant: /consultant\b|consulting analyst/g,
    };
    const ranked = Object.entries(SAYS).map(([n, re]) => [n, (lower.match(re) || []).length]).filter(([, c]) => c).sort((a, b) => b[1] - a[1]);
    const roles = ranked.map(([n]) => ROLE.find((r) => r[0] === n));
    const yrs = Math.max(0, ...[...lower.matchAll(/(\d{1,2})\+?\s*(years|yrs)/g)].map((m) => +m[1]).filter((n) => n < 30));
    const student = /\b(b\.?s\.?|m\.?s\.?|bachelor|master|mba|ph\.?d)\b.*\b(20(2[4-9]|3\d))\b|expected (graduation|20)|\bintern(ship)?\b/i.test(text);
    const level = yrs >= 3 ? "experienced" : student || yrs < 3 ? "early_career" : "early_career";
    return { skills: skillsIn(text), roles: roles.map((r) => r[0]), cats: [...new Set(roles.map((r) => r[2]))], level, years: yrs };
  }
  function score(j) {  // from the title, category and level only (the list has no descriptions)
    if (!RESUME) return null;
    if (j._fit != null && j._fitv === RESUME.at) return j._fit;
    const title = j.title || "";
    // the main role counts fully, later ones less; a title that only shares the field counts a little
    const roles = RESUME.roles.map((n) => ROLE.find((r) => r[0] === n)).filter(Boolean);
    const at = roles.findIndex(([, re]) => re.test(title));
    let role = at < 0 ? 0 : at === 0 ? 1 : at === 1 ? 0.7 : 0.5;
    const cats = (j.categories || "").split(",");
    const cat = RESUME.cats.some((c) => cats.includes(c)) ? 1 : 0;
    if (!role && cat) role = 0.3;
    const inTitle = skillsIn(title).filter((s) => RESUME.skills.includes(s)).length;
    const lv = j.level === RESUME.level ? 1 : j.level === "unspecified" ? 0.6 : j.level === "internship" && RESUME.level === "early_career" ? 0.7
      : j.level === "experienced" && RESUME.level !== "experienced" ? 0 : 0.5;
    // from the title alone the portal can't be sure, so it never says more than 90%
    const s = Math.round(100 * Math.min(0.9, 0.5 * role + 0.2 * cat + 0.18 * lv + Math.min(0.12, 0.06 * inTitle)));
    j._fit = Math.max(3, s); j._fitv = RESUME.at;
    return j._fit;
  }
  const band = (n) => (n >= 75 ? "hi" : n >= 50 ? "mid" : "lo");
  function pill(j) {
    if (!RESUME || isGuest()) return "";
    const d = DETAIL[j.id], n = d ? d.score : score(j);
    return `<button class="tag fit ${band(n)}" data-fit="${j.id}" title="${d ? "Checked against the job description" : "From the title and level. Click to check the description"}">${n}% match${d ? " ✓" : ""}</button>`;
  }
  async function detail(j) {
    if (DETAIL[j.id]) return DETAIL[j.id];
    const full = await api(`/api/jobs/${encodeURIComponent(j.id)}`);
    const text = `${full.title || ""}\n${full.description || ""}`;
    const want = skillsIn(text);
    const have = new Set(RESUME.skills);
    const matched = want.filter((s) => have.has(s)), missing = want.filter((s) => !have.has(s));
    const base = score(j);
    const sk = want.length >= 3 ? matched.length / want.length : null;
    const n = sk == null ? base : Math.round(0.6 * sk * 100 + 0.4 * base);
    return (DETAIL[j.id] = { score: Math.max(3, Math.min(98, n)), matched, missing, described: !!full.description, base });
  }
  async function showFit(btn) {
    const j = JOBS.find((x) => x.id === btn.dataset.fit);
    if (!j) return;
    const pop = $("#fit-pop");
    pop.innerHTML = `<p class="muted">Checking the description…</p>`;
    place(pop, btn);
    try {
      const d = await detail(j);
      pop.innerHTML = `<div class="fit-head"><span class="fit-n ${band(d.score)}">${d.score}%</span><div><b>${esc(j.title)}</b><span class="muted">${esc(j.company)}</span></div></div>
        ${d.described ? `${d.matched.length ? `<p class="fit-l">You have</p><div class="fit-chips">${d.matched.map((s) => `<span class="ok">✓ ${esc(s)}</span>`).join("")}</div>` : ""}
          ${d.missing.length ? `<p class="fit-l">They also ask for</p><div class="fit-chips">${d.missing.map((s) => `<span class="no">${esc(s)}</span>`).join("")}</div>
            <p class="muted small">If you have one of these, add it to your resume before applying. Recruiters' filters look for the exact words.</p>` : `<p class="muted">Your resume covers every skill this posting names. 💪</p>`}`
          : `<p class="muted">This posting has no description in the portal, so the score comes from the title and level only.</p>`}
        ${j.url ? `<a class="btn primary-link" href="${esc(j.url)}" target="_blank" rel="noopener" data-fit-apply="${j.id}">Apply ↗</a>` : ""}`;
      place(pop, btn);
      const a = $("[data-fit-apply]", pop);
      if (a) a.onclick = () => { if (stateOf(j) !== "applied") setStatus(j.id, "applied"); hideFit(); };
      btn.outerHTML = pill(j);
    } catch (e) { pop.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
  }
  function place(pop, btn) {
    pop.classList.add("show");
    const r = btn.getBoundingClientRect(), w = Math.min(360, innerWidth - 24);
    pop.style.width = w + "px";
    pop.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left)) + "px";
    const below = r.bottom + 8 + pop.offsetHeight < innerHeight;
    pop.style.top = (below ? r.bottom + 8 : Math.max(12, r.top - pop.offsetHeight - 8)) + "px";
  }
  function hideFit() { $("#fit-pop").classList.remove("show"); }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fit]");
    if (b) { e.preventDefault(); return showFit(b); }
    if (!e.target.closest("#fit-pop")) hideFit();
  });
  document.addEventListener("scroll", hideFit, { passive: true });

  // reading the file, here in the browser
  async function readFile(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith(".txt") || file.type === "text/plain") return file.text();
    if (name.endsWith(".docx")) return docxText(await file.arrayBuffer());
    if (name.endsWith(".pdf") || file.type === "application/pdf") return pdfText(await file.arrayBuffer());
    throw new Error("Use a PDF, Word (.docx) or text file, or paste the text.");
  }
  function loadScript(src) {
    return new Promise((ok, fail) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => fail(new Error("Couldn't load the PDF reader")); document.head.appendChild(s); });
  }
  async function pdfText(buf) {
    if (!window.pdfjsLib) await loadScript("/vendor/pdf.min.js");
    pdfjsLib.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.js";
    const pdf = await pdfjsLib.getDocument({ data: buf, isEvalSupported: false }).promise;
    const pages = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 6); i++) {
      const c = await (await pdf.getPage(i)).getTextContent();
      pages.push(c.items.map((it) => it.str + (it.hasEOL ? "\n" : " ")).join(""));
    }
    return pages.join("\n");
  }
  async function docxText(buf) {  // a .docx is a zip: find word/document.xml in its central directory and inflate it
    const v = new DataView(buf), u8 = new Uint8Array(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error("That Word file looks damaged.");
    let p = v.getUint32(eocd + 16, true);
    const n = v.getUint16(eocd + 10, true);
    for (let k = 0; k < n; k++) {
      const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
      const local = v.getUint32(p + 42, true), fname = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
      if (fname === "word/document.xml") {
        const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
        let data = u8.subarray(start, start + size);
        if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
        const xml = new TextDecoder().decode(data);
        return xml.replace(/<\/w:p>/g, "\n").replace(/<w:tab\/>/g, " ").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
      }
      p += 46 + nl + xl + cl;
    }
    throw new Error("Couldn't find the text in that Word file.");
  }
  function openResume() {
    drawResume();
    $("#dlg-resume").showModal();
  }
  function drawResume(msg = "") {
    const box = $("#rs-body");
    box.innerHTML = RESUME ? `
      <p>Matched against every job using these <b>${RESUME.skills.length} skills</b>${RESUME.roles.length ? ` and the roles <b>${RESUME.roles.map(esc).join(", ")}</b>` : ""}. Click a skill to remove it.</p>
      <div class="fit-chips rs-skills">${RESUME.skills.map((s) => `<button class="ok" data-rm="${esc(s)}">✓ ${esc(s)} ×</button>`).join("")}</div>
      <div class="row rs-add"><input id="rs-skill" placeholder="Add a skill the reader missed (e.g. Tableau)"><button id="rs-skill-go">Add</button></div>
      <div class="row"><button class="primary" id="rs-sort">Show my best matches first</button><button id="rs-new">Use a different resume</button><button id="rs-clear" class="link-btn">Remove my resume</button></div>
      <p class="muted small">🔒 Your resume stays in this browser. It's never uploaded to the portal.</p>`
      : `
      <p>Add your resume and every job gets a <b>match score</b>: how well your skills and experience fit, and which skills a posting asks for that your resume doesn't mention.</p>
      <label class="drop" id="rs-drop"><input type="file" id="rs-file" accept=".pdf,.docx,.txt,application/pdf,text/plain">
        <span>📄 <b>Choose your resume</b> or drop it here</span><span class="muted">PDF, Word (.docx) or text</span></label>
      <details><summary>Or paste the text</summary><textarea id="rs-text" rows="6" placeholder="Paste your resume"></textarea><button id="rs-paste">Use this text</button></details>
      <p class="muted small">🔒 Read on your device. Your resume never leaves this browser.</p>`;
    if (msg) box.insertAdjacentHTML("afterbegin", `<p class="rs-msg">${msg}</p>`);
    $$("button:not([type])", box).forEach((b) => (b.type = "button"));
    const use = async (getText) => {
      try {
        const text = await getText();
        if (!text || text.trim().length < 80) throw new Error("Couldn't read enough text from that file. Try pasting it instead.");
        const p = profile(text);
        RESUME = { ...p, at: Date.now() };
        store.set("sj_resume", RESUME);
        for (const k in DETAIL) delete DETAIL[k];
        drawResume(`✓ Found ${p.skills.length} skills${p.roles.length ? ` and ${p.roles.length} role${p.roles.length > 1 ? "s" : ""}` : ""}.`);
        render(); renderJobs();
      } catch (e) { drawResume(`⚠️ ${esc(e.message)}`); }
    };
    $("#rs-file") && ($("#rs-file").onchange = (e) => e.target.files[0] && use(() => readFile(e.target.files[0])));
    const drop = $("#rs-drop");
    if (drop) {
      drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
      drop.ondragleave = () => drop.classList.remove("over");
      drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); const f = e.dataTransfer.files[0]; if (f) use(() => readFile(f)); };
    }
    $("#rs-paste") && ($("#rs-paste").onclick = () => use(async () => $("#rs-text").value));
    const changed = () => { RESUME.at = Date.now(); store.set("sj_resume", RESUME); for (const k in DETAIL) delete DETAIL[k]; drawResume(); render(); renderJobs(); };
    $$("[data-rm]", box).forEach((b) => (b.onclick = () => { RESUME.skills = RESUME.skills.filter((s) => s !== b.dataset.rm); changed(); }));
    $("#rs-skill-go") && ($("#rs-skill-go").onclick = () => { const v = $("#rs-skill").value.trim(); if (v && !RESUME.skills.includes(v)) { RESUME.skills.push(v); changed(); } });
    $("#rs-sort") && ($("#rs-sort").onclick = () => { SORT = { key: "match", asc: false }; renderJobs(); $("#dlg-resume").close(); toast("Best matches first ✓"); });
    $("#rs-new") && ($("#rs-new").onclick = () => { const keep = RESUME; RESUME = null; drawResume(); RESUME = keep; });
    $("#rs-clear") && ($("#rs-clear").onclick = () => { RESUME = null; store.del("sj_resume"); drawResume(); render(); renderJobs(); });
  }
  // equal scores: the newer job first (the fraction never outweighs a whole point)
  sorters.match = (j) => (DETAIL[j.id] ? DETAIL[j.id].score : score(j) || 0) + Math.min(0.99, (j.posted_at || j.first_seen || 0) / 2e9);

  // ---------------------------------------------------------------- start
  async function init() {
    if (isGuest()) return;
    ALERTS = await api("/api/me/alerts").catch(() => null);
    await visit();
    render();
  }
  return { init, render, cheer, pill, score, onRender() { render(); cheer(); } };
})();
