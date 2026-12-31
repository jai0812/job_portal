// Job Portal · built by JAI SHARMA
// My company list: every company in config/directory, ranked inside each field (tier first, then the order the
// lists give). Three views: Rankings (names only, field by field), A–Z (a dictionary of every company with every
// field it ranks in) and My list (the starred ones, with their open jobs). Stars live in MyList (mylist.js).
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const fmt = (n) => Number(n || 0).toLocaleString();
  const MODEL = { product: "Product", service: "Service", both: "Product + service" };
  const MK = { b2b: "B2B", b2c: "B2C", b2g: "Government" };
  const REGION = { us: "US", india: "India", canada: "Canada", other: "other countries" };
  const ORDER = ["us", "india", "canada", "other"];
  const jobList = (c) => Object.entries(c.jobs || {}).filter(([, n]) => n).sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]));

  // Ready-made lists at the top of Rankings. keys: "sector" or "sector.sub", merged and re-ranked by tier.
  const POPULAR = [
    { id: "maang", label: "MAANG / FAANG", note: "Big tech's best-known names", names: ["Google", "Meta", "Apple", "Microsoft", "Amazon", "Netflix", "NVIDIA"] },
    { id: "frontier", label: "AI · frontier labs", keys: ["ai.frontier"] },
    { id: "aihealth", label: "AI + health", keys: ["ai.health"] },
    { id: "aifin", label: "AI + finance", keys: ["ai.finance"] },
    { id: "quant", label: "Trading & quant", note: "Market makers, prop shops and quant funds", keys: ["trading.mm", "trading.quant"] },
    { id: "ib", label: "Investment banks", note: "Bulge bracket and elite boutiques", keys: ["ib.bulge", "ib.elite"] },
    { id: "health", label: "Healthcare", note: "Insurers, pharma, biotech, devices, hospitals", keys: ["health"] },
    { id: "fintech", label: "Fintech", keys: ["fintech"] },
    { id: "consult", label: "Consulting", note: "MBB, strategy and the Big 4", keys: ["consulting.mbb", "consulting.strategy", "consulting.big4"] },
  ];

  let DIR = null, SEC = {}, SUB = {}, BY = {}, LISTS = [], STATUS = {};
  const S = { view: "rank", q: "", tier: 3, open: new Set() };

  // ------------------------------------------------------------------ data
  async function load() {
    const [dir, status] = await Promise.all([
      fetch("/api/directory").then((r) => r.json()),
      fetch("/api/status", { headers: { "X-Portal": "1" } }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
    ]);
    DIR = dir; STATUS = status;
    for (const s of DIR.sectors) { SEC[s.key] = s; for (const u of s.subs) SUB[`${s.key}.${u.key}`] = { ...u, sector: s.key }; }
    for (const c of DIR.companies) {
      BY[c.id] = c;
      c.places = [];  // every field this company ranks in: its own, then the "also" ones
      c.text = [c.n, ...(c.a || []), c.hq, c.r].join(" ").toLowerCase();
    }
    // One ranking per sub-field: tier first, then the order of the list (companies listed under "also" after
    // the ones that belong there, inside each tier).
    for (const s of DIR.sectors) {
      for (const u of s.subs) {
        const key = `${s.key}.${u.key}`, rows = [];
        for (const c of DIR.companies) {
          if (c.sector === s.key && c.s === u.key) rows.push({ c, t: c.t, r: c.r, also: false });
          for (const a of c.also || []) if (a.sector === s.key && a.s === u.key) rows.push({ c, t: a.t || c.t, r: a.r || c.r, also: true });
        }
        rows.sort((x, y) => x.t - y.t || x.also - y.also || x.c.rank - y.c.rank);
        rows.forEach((e, i) => { e.n = i + 1; e.c.places.push({ key, n: i + 1, t: e.t, r: e.r, of: rows.length, also: e.also }); });
        LISTS.push({ key, sector: s.key, label: u.label, rows });
      }
    }
    for (const c of DIR.companies) {
      c.places.sort((a, b) => a.also - b.also);
      c.text += " " + c.places.map((p) => `${SUB[p.key].label} ${SEC[SUB[p.key].sector].label}`).join(" ").toLowerCase();
    }
  }
  const listFor = (key) => LISTS.find((l) => l.key === key);
  function popularRows(p) {
    if (p.names) {
      const byName = Object.fromEntries(DIR.companies.map((c) => [c.n, c]));
      return p.names.map((n) => byName[n]).filter(Boolean).map((c, i) => ({ c, t: c.t, n: i + 1 }));
    }
    const seen = new Set(), rows = [];
    for (const k of p.keys) {
      const lists = k.includes(".") ? [listFor(k)] : LISTS.filter((l) => l.sector === k);
      for (const l of lists) for (const e of l.rows) if (!seen.has(e.c.id)) { seen.add(e.c.id); rows.push({ ...e, sub: l.label }); }
    }
    rows.sort((a, b) => a.t - b.t || a.n - b.n);
    return rows.map((e, i) => ({ ...e, n: i + 1 }));
  }
  const jobsOf = (c) => Object.values(c.jobs || {}).reduce((a, b) => a + b, 0);
  const hit = (c) => !S.q || S.q.split(/\s+/).every((w) => c.text.includes(w));

  // ------------------------------------------------------------------ pieces
  const star = (c) => {
    const on = MyList.has(c.id);
    return `<button class="star${on ? " on" : ""}" data-star="${c.id}" aria-pressed="${on}" aria-label="${on ? "Remove" : "Add"} ${esc(c.n)} ${on ? "from" : "to"} your list" title="${on ? "In your list" : "Add to your list"}">${on ? "★" : "☆"}</button>`;
  };
  const tierDot = (t) => `<i class="td t${t}" title="Tier ${t}" aria-label="Tier ${t}"></i>`;
  function rankList(rows, limit, key) {
    const shown = rows.filter((e) => e.t <= S.tier && hit(e.c));
    if (!shown.length) return "";
    const open = S.q || S.open.has(key), cut = open ? shown : shown.slice(0, limit);
    const more = shown.length - cut.length;
    return `<ol class="rk-list">${cut.map((e) => `<li class="${MyList.has(e.c.id) ? "is-on" : ""}">
        <span class="rk-n${e.n <= 3 ? " top" : ""}">${e.n}</span>
        <button class="rk-name" data-open="${e.c.id}">${esc(e.c.n)}${e.also ? `<small class="also" title="Main listing elsewhere">also</small>` : ""}</button>
        ${tierDot(e.t)}${star(e.c)}</li>`).join("")}</ol>
      ${more > 0 ? `<button class="rk-more" data-more="${key}">Show all ${shown.length}</button>` : ""}`;
  }
  function card(key, title, note, rows, limit = 10) {
    const body = rankList(rows, limit, key);
    if (!body) return "";
    const ids = rows.filter((e) => e.t <= S.tier).slice(0, limit).map((e) => e.c.id);
    return `<article class="rk" id="rk-${key.replace(/\./g, "-")}">
      <header><div><h3>${esc(title)}</h3>${note ? `<p>${esc(note)}</p>` : ""}</div>
        <button class="rk-all" data-addall="${ids.join(",")}" title="Star the top ${ids.length}">+ Top ${ids.length}</button></header>
      ${body}</article>`;
  }

  // ------------------------------------------------------------------ views
  function renderRank() {
    const pop = POPULAR.map((p) => card(`pop.${p.id}`, p.label, p.note || "", popularRows(p), 8)).join("");
    const secs = DIR.sectors.map((s) => {
      const cards = LISTS.filter((l) => l.sector === s.key).map((l) => card(l.key, l.label, "", l.rows)).join("");
      return cards ? `<section class="sec" id="sec-${s.key}"><div class="sec-h"><h2>${esc(s.label)}</h2><p>${esc(s.blurb || "")}</p></div>
        <div class="rk-grid">${cards}</div></section>` : "";
    }).join("");
    const jump = DIR.sectors.map((s) => `<a href="#sec-${s.key}" data-jump="${s.key}">${esc(s.label)}</a>`).join("");
    return (pop && !S.q ? `<section class="sec"><div class="sec-h"><h2>Popular lists</h2><p>Ready-made rankings people ask for most. Star one company or the whole top.</p></div>
        <div class="rk-grid pop">${pop}</div></section>` : "")
      + `<nav class="jump" aria-label="Jump to a field">${jump}</nav>`
      + (secs || empty());
  }

  function renderAZ() {
    const rows = DIR.companies.filter((c) => c.t <= S.tier && hit(c)).sort((a, b) => a.n.localeCompare(b.n, "en", { sensitivity: "base" }));
    if (!rows.length) return empty();
    const groups = {};
    for (const c of rows) { const L = /[a-z]/i.test(c.n[0]) ? c.n[0].toUpperCase() : "#"; (groups[L] ||= []).push(c); }
    const letters = Object.keys(groups).sort((a, b) => (a === "#") - (b === "#") || a.localeCompare(b));
    return `<nav class="jump az" aria-label="Jump to a letter">${letters.map((L) => `<a href="#L-${L === "#" ? "num" : L}">${L}</a>`).join("")}</nav>
      <div class="dict">${letters.map((L) => `<section class="dl" id="L-${L === "#" ? "num" : L}"><h2 class="dl-h">${L}</h2>
        <ul>${groups[L].map((c) => `<li class="${MyList.has(c.id) ? "is-on" : ""}">${star(c)}
          <div class="dl-main"><button class="rk-name" data-open="${c.id}">${esc(c.n)}</button>
            <span class="dl-places">${c.places.map((p) => `<span class="place${p.also ? " also" : ""}"><b>#${p.n}</b> ${esc(SUB[p.key].label)}</span>`).join("")}</span></div>
          ${tierDot(c.t)}${jobsOf(c) ? `<span class="dl-jobs">${fmt(jobsOf(c))} jobs</span>` : `<span class="dl-jobs none">—</span>`}</li>`).join("")}</ul></section>`).join("")}</div>`;
  }

  function renderMine() {
    const ids = MyList.ids().filter((id) => BY[id]);
    const note = MyList.signedIn() ? "Saved to your account." : STATUS.guest
      ? `Saved in this browser. <a href="/login">Sign in</a> to keep it on every device.` : "Saved in this browser.";
    if (!ids.length) {
      return `<div class="mine-empty"><h2>Your list is empty</h2>
        <p>Star companies in Rankings or A–Z, or start from a ready-made set:</p>
        <div class="quick">${POPULAR.slice(0, 6).map((p) => `<button data-addpop="${p.id}">+ ${esc(p.label)}</button>`).join("")}</div>
        <p class="muted small">${note}</p></div>`;
    }
    const all = ids.map((id) => BY[id]).filter(hit);
    const total = all.reduce((a, c) => a + jobsOf(c), 0);
    const bySec = {};
    for (const c of all) (bySec[c.sector] ||= []).push(c);
    const order = DIR.sectors.map((s) => s.key).filter((k) => bySec[k]);
    return `<div class="mine-head">
        <div><h2>${fmt(ids.length)} ${ids.length === 1 ? "company" : "companies"} <span class="muted">· ${fmt(total)} open jobs</span></h2><p class="muted small">${note}</p></div>
        <div class="mine-acts"><a class="btn primary" href="/jobs#mine">See their jobs →</a><button class="btn" id="copy">Copy names</button><button class="btn ghost" id="clear">Clear</button></div>
      </div>
      ${order.map((k) => `<section class="mine-sec"><h3>${esc(SEC[k].label)} <span class="muted">${bySec[k].length}</span></h3>
        <ul class="mine-list">${bySec[k].sort((a, b) => a.places[0].n - b.places[0].n).map((c) => {
          const p = c.places[0], jobs = jobList(c);
          const link = (c.links || [])[0];
          return `<li>${star(c)}
            <div class="ml-main"><button class="rk-name" data-open="${c.id}">${esc(c.n)}</button>
              <span class="muted small">#${p.n} of ${p.of} in ${esc(SUB[p.key].label)}${c.hq ? ` · ${esc(c.hq)}` : ""}</span></div>
            <div class="ml-jobs">${jobs.length ? jobs.map(([r, n]) => `<a href="/jobs#co=${c.id}@${r}">${fmt(n)} ${REGION[r] || r}</a>`).join("") : `<span class="muted small">No open jobs in the portal now</span>`}</div>
            ${link ? `<a class="ml-site" href="${esc(link.u)}" target="_blank" rel="noopener">Careers ↗</a>` : ""}</li>`;
        }).join("")}</ul></section>`).join("") || empty()}`;
  }
  const empty = () => `<p class="cl-empty">Nothing matches “${esc(S.q)}”. Try a shorter word, or show every tier.</p>`;

  function render() {
    if (!DIR) return;
    const y = scrollY;
    $("#view").innerHTML = S.view === "az" ? renderAZ() : S.view === "mine" ? renderMine() : renderRank();
    $("#view").dataset.view = S.view;
    $$(".cl-seg button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.view === S.view)));
    scrollTo({ top: y });
  }

  // ------------------------------------------------------------------ the details panel
  function openDrawer(id) {
    const c = BY[id];
    if (!c) return;
    const tags = [MODEL[c.m], ...(c.mk || "").split("+").map((x) => MK[x])].filter(Boolean);
    const jobs = jobList(c);
    $("#drawer-body").innerHTML = `
      <p class="dr-eyebrow">${esc(SEC[c.sector].label)}</p>
      <h2>${esc(c.n)}</h2>
      <p class="dr-meta">${c.hq ? esc(c.hq) : ""}${tags.map((t) => `<span class="pill">${esc(t)}</span>`).join("")}</p>
      <div class="dr-star">${star(c)}<span>${MyList.has(c.id) ? "In your list" : "Add to your list"}</span></div>
      <h4>Where it ranks</h4>
      <ul class="dr-places">${c.places.map((p) => `<li><span class="rk-n${p.n <= 3 ? " top" : ""}">${p.n}</span>
        <div><b>${esc(SUB[p.key].label)}</b> <span class="muted">of ${p.of} · Tier ${p.t}</span>
        <p class="muted small">Roles: ${esc(p.r)}</p></div></li>`).join("")}</ul>
      ${jobs.length ? `<h4>Open jobs in the portal</h4><p class="dr-jobs">${jobs.map(([r, n]) => `<a class="btn" href="/jobs#co=${c.id}@${r}">${fmt(n)} in ${REGION[r] || r} →</a>`).join("")}</p>` : ""}
      ${(c.links || []).length ? `<h4>Career sites</h4><p class="dr-links">${c.links.map((l) => `<a href="${esc(l.u)}" target="_blank" rel="noopener">${esc(l.label)} ↗</a>`).join("")}</p>` : ""}
      ${c.note ? `<p class="muted small">${esc(c.note)}</p>` : ""}`;
    $("#drawer").hidden = false; $("#scrim").hidden = false;
    requestAnimationFrame(() => $("#drawer").classList.add("open"));
    $("#drawer-x").focus();
  }
  function closeDrawer() {
    $("#drawer").classList.remove("open"); $("#scrim").hidden = true;
    setTimeout(() => { if (!$("#drawer").classList.contains("open")) $("#drawer").hidden = true; }, 250);
  }

  function toast(text) {
    const t = $("#toast");
    t.textContent = text; t.classList.add("show");
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 2200);
  }

  // ------------------------------------------------------------------ events
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-star],[data-open],[data-more],[data-addall],[data-addpop],#copy,#clear,.cl-seg button");
    if (!b) return;
    if (b.dataset.star) {
      const on = MyList.toggle(b.dataset.star);
      toast(`${BY[b.dataset.star].n} ${on ? "added to" : "removed from"} your list`);
      if ($("#drawer").classList.contains("open") && b.closest("#drawer")) openDrawer(b.dataset.star);
    } else if (b.dataset.open) openDrawer(b.dataset.open);
    else if (b.dataset.more) { S.open.add(b.dataset.more); render(); }
    else if (b.dataset.addall) { const ids = b.dataset.addall.split(","); MyList.add(ids); toast(`Added ${ids.length} companies`); }
    else if (b.dataset.addpop) { const ids = popularRows(POPULAR.find((p) => p.id === b.dataset.addpop)).slice(0, 10).map((e) => e.c.id); MyList.add(ids); }
    else if (b.id === "copy") {
      navigator.clipboard.writeText(MyList.ids().map((id) => BY[id] && BY[id].n).filter(Boolean).join("\n")).then(() => toast("Copied the names"));
    } else if (b.id === "clear") { if (confirm("Remove every company from your list?")) MyList.clear(); }
    else if (b.dataset.view) setView(b.dataset.view);
  });
  function setView(v) {
    S.view = v;
    history.replaceState(null, "", v === "rank" ? location.pathname : `#${v}`);
    render(); scrollTo({ top: 0 });
  }
  $("#drawer-x").onclick = closeDrawer;
  $("#scrim").onclick = closeDrawer;
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDrawer();
    if (e.key === "/" && document.activeElement !== $("#q")) { e.preventDefault(); $("#q").focus(); }
  });
  let qt = 0;
  $("#q").addEventListener("input", (e) => { clearTimeout(qt); qt = setTimeout(() => { S.q = e.target.value.trim().toLowerCase(); render(); }, 120); });
  $("#tier").onchange = (e) => { S.tier = Number(e.target.value); render(); };
  MyList.on(() => render());

  function account() {
    const el = $("#acct");
    if (!STATUS.guest && STATUS.me) {
      el.innerHTML = `<span class="me"><i aria-hidden="true">${esc(STATUS.me.username.charAt(0).toUpperCase())}</i>${esc(STATUS.me.username)}</span>`;
    } else if (STATUS.guest) {
      el.innerHTML = `<a class="btn" href="/login">Sign in</a>${STATUS.signup ? `<a class="btn primary" href="/signup">Create<span class="lbl-long"> free</span> account</a>` : ""}`;
    }
  }

  (async () => {
    try { await load(); } catch (e) { $("#view").innerHTML = `<p class="cl-empty">Couldn't load the companies. Refresh to try again.</p>`; return; }
    account();
    if (!STATUS.guest) await MyList.sync();
    const fields = LISTS.length;
    $("#stats").innerHTML = `<b>${fmt(DIR.companies.length)}</b> companies · <b>${DIR.sectors.length}</b> industries · <b>${fields}</b> rankings`;
    const h = location.hash.slice(1);
    S.view = h === "mine" ? "mine" : h === "az" ? "az" : "rank";
    render();
  })();
})();
