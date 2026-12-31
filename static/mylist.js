// Job Portal · built by JAI SHARMA
// Your company list: the companies you star on the company-list page. Kept in this browser, and on your account
// when you're signed in (so it follows you to another device). The job list can show only these companies' jobs.
const MyList = (() => {
  const KEY = "myco", MAX = 600;
  const subs = new Set();
  let ids = read(), idset = new Set(ids), account = false, timer = 0;

  function read() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "[]");
      return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, MAX) : [];
    } catch (e) { return []; }
  }
  function keep() { try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch (e) { /* private mode */ } }
  function emit() {
    idset = new Set(ids);
    document.querySelectorAll("#tb-list-n, [data-mylist-n]").forEach((el) => { el.textContent = ids.length ? String(ids.length) : ""; });
    subs.forEach((f) => f(ids));
  }
  function upload() {
    if (!account) return;
    clearTimeout(timer);
    timer = setTimeout(() => fetch("/api/me/companies", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Portal": "1" }, body: JSON.stringify({ ids }),
    }).catch(() => {}), 500);
  }
  function set(list) { ids = [...new Set(list)].slice(0, MAX); idset = new Set(ids); keep(); emit(); upload(); }

  const api = {
    ids: () => ids.slice(),
    count: () => ids.length,
    has: (id) => idset.has(id),
    set,
    toggle(id) { set(api.has(id) ? ids.filter((x) => x !== id) : [...ids, id]); return api.has(id); },
    add(list) { set([...ids, ...list]); },
    remove(list) { const out = new Set(list); set(ids.filter((x) => !out.has(x))); },
    clear() { set([]); },
    on(f) { subs.add(f); },
    signedIn: () => account,
    // Call once the page knows who's here: merges this browser's list with the account's.
    async sync() {
      try {
        const r = await fetch("/api/me/companies", { headers: { "X-Portal": "1" } });
        if (!r.ok) return;
        account = true;
        const saved = (await r.json()).ids || [];
        const merged = [...new Set([...saved, ...ids])].slice(0, MAX);
        ids = merged; idset = new Set(ids); keep(); emit();
        if (merged.length !== saved.length) upload();
      } catch (e) { /* offline: the browser's copy still works */ }
    },
  };
  addEventListener("storage", (e) => { if (e.key === KEY) { ids = read(); emit(); } });  // another tab changed it
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", emit); else emit();
  return api;
})();
