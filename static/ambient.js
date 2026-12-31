// Job Portal · built by JAI SHARMA
// The light / dark switch, and the quiet moving background: a field of ASCII dots ( · : • ) that drifts like slow
// water and brightens a little around the pointer. Clouds drift across it in light mode, butterflies in dark mode,
// and on the sign-in page (data-hero) deep-blue jellyfish swim up through the light-mode sky.
// Put <div class="ambient" data-hero><canvas></canvas></div> in the page. Stops while the tab is hidden; one still
// frame for people who ask for less motion.
(function () {
  const root = document.documentElement;
  const sys = matchMedia("(prefers-color-scheme: dark)");
  const saved = () => { try { return localStorage.getItem("theme"); } catch (e) { return null; } };

  function setTheme(t, save) {
    root.dataset.theme = t;
    if (save) try { localStorage.setItem("theme", t); } catch (e) { /* private mode */ }
    document.querySelectorAll(".theme-tg").forEach((b) => {
      b.setAttribute("aria-pressed", String(t === "dark"));
      b.title = t === "dark" ? "Switch to light mode" : "Switch to dark mode";
    });
    window.dispatchEvent(new Event("themechange"));
  }
  sys.addEventListener("change", (e) => { if (!saved()) setTheme(e.matches ? "dark" : "light"); });
  document.addEventListener("click", (e) => {
    if (e.target.closest(".theme-tg")) setTheme(root.dataset.theme === "dark" ? "light" : "dark", true);
  });
  const TG = `<svg class="sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></g></svg>`
    + `<svg class="moon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5a8.5 8.5 0 1 0 11.1 11.1z"/></svg>`;
  window.Theme = {
    // a ready switch: <button class="theme-tg"> with both icons
    button: () => `<button type="button" class="theme-tg" aria-label="Dark mode" aria-pressed="${root.dataset.theme === "dark"}">${TG}</button>`,
    fill: () => document.querySelectorAll(".theme-tg:empty").forEach((b) => { b.innerHTML = TG; setTheme(root.dataset.theme); }),
  };

  // ------------------------------------------------------------------ the dot field
  // Light mode: slow clouds outlined in ASCII dots drift across. Dark mode: a few glowing dot-matrix butterflies wander
  // over them, leaving a short trail of dots.
  function start(host) {
    const cv = host.querySelector("canvas") || host.appendChild(document.createElement("canvas"));
    const ctx = cv.getContext("2d");
    const GAP = +host.dataset.gap || 22, FPS = +host.dataset.fps || 20, HERO = "hero" in host.dataset;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const GLYPH = ["", "·", "·", ":", "•"];
    let W = 0, H = 0, cols = 0, rows = 0, dot = "#6c83ea", ink = "#22254a", dark = false, px = -1e4, py = -1e4, last = 0;
    const JELLY = "#2b3fae";                    // deep blue for the jellyfish
    const jellies = [], clouds = [], flies = [];

    function colors() {
      const cs = getComputedStyle(root);
      dot = cs.getPropertyValue("--dot").trim() || dot;
      ink = cs.getPropertyValue("--ink").trim() || ink;
      dark = root.dataset.theme === "dark";
    }
    function size() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = innerWidth; H = innerHeight;
      cv.width = W * dpr; cv.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(W / GAP) + 1; rows = Math.ceil(H / GAP) + 1;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      if (HERO && !jellies.length) seedJellies();
      if (!clouds.length) seedClouds();
      if (!flies.length) seedFlies();
    }
    // Sums of slow sine waves: smooth, never repeating in a way the eye catches. 0..1
    function wave(x, y, t) {
      return (Math.sin(x * .085 + t * .32) + Math.sin(y * .11 - t * .25) + Math.sin((x + y) * .045 + t * .18)
        + Math.sin(Math.hypot(x - cols * .3, y - rows * .65) * .13 - t * .45)) / 8 + .5;
    }

    // ---- clouds: a few round puffs side by side on a flat base, drifting left to right
    function cloud(x) {
      const s = (HERO ? 1.15 : .9) * (.75 + Math.random() * .5), n = 4 + (Math.random() * 3 | 0), puffs = [];
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1) - .5;                       // -0.5 .. 0.5 across the cloud
        puffs.push({ dx: u * 190 * s, dy: -(1 - Math.abs(u) * 1.6) * 34 * s, r: (46 - Math.abs(u) * 34 + Math.random() * 12) * s });
      }
      return { x, y: H * (.06 + Math.random() * .66), v: 5 + Math.random() * 5, puffs, base: 18 * s, w: 150 * s, ph: Math.random() * 6 };
    }
    function seedClouds() {
      const n = Math.max(2, Math.min(5, Math.round(W / 380)));
      for (let i = 0; i < n; i++) clouds.push(cloud((i + Math.random() * .6) * W / n));
    }
    // how far inside a cloud a point is: 0 outside, up to ~1 in the middle
    function inCloud(x, y, t) {
      let best = 0;
      for (const c of clouds) {
        const cy = c.y + Math.sin(t * .2 + c.ph) * 4;
        if (x < c.x - c.w - 60 || x > c.x + c.w + 60 || y < cy - 140 || y > cy + c.base + 10) continue;
        let f = 0;
        for (const p of c.puffs) {
          const d = Math.hypot(x - c.x - p.dx, y - cy - p.dy);
          if (d < p.r) f = Math.max(f, 1 - d / p.r);
        }
        if (y > cy + c.base * .4) f *= Math.max(0, 1 - (y - cy - c.base * .4) / (c.base * .6));   // flat underside
        best = Math.max(best, f);
      }
      return best;
    }

    // the white body of each cloud, painted under the dots
    function paintClouds(t) {
      ctx.save();
      ctx.fillStyle = "#ffffff";
      ctx.shadowColor = "rgba(108,131,234,.25)"; ctx.shadowBlur = 24; ctx.shadowOffsetY = 6;
      for (const c of clouds) {
        const cy = c.y + Math.sin(t * .2 + c.ph) * 4;
        ctx.beginPath();
        for (const p of c.puffs) { ctx.moveTo(c.x + p.dx + p.r * .92, cy + p.dy); ctx.arc(c.x + p.dx, cy + p.dy, p.r * .92, 0, 6.2832); }
        ctx.save();
        ctx.beginPath();
        ctx.rect(c.x - c.w - 80, cy - 200, (c.w + 80) * 2, 200 + c.base * .75);   // cut the bottom flat
        ctx.clip();
        ctx.beginPath();
        for (const p of c.puffs) { ctx.moveTo(c.x + p.dx + p.r * .92, cy + p.dy); ctx.arc(c.x + p.dx, cy + p.dy, p.r * .92, 0, 6.2832); }
        ctx.globalAlpha = .62;
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
      // the outline, drawn in ASCII dots: round tops, then a flat base of dashes
      ctx.fillStyle = dot;
      ctx.font = `700 13px ui-monospace, Menlo, monospace`;
      for (const c of clouds) {
        const cy = c.y + Math.sin(t * .2 + c.ph) * 4, floor = cy + c.base * .75;
        let lo = 1e9, hi = -1e9;
        for (const p of c.puffs) {
          const r = p.r * .92, step = 9 / r;
          for (let a = 0; a < 6.2832; a += step) {
            const x = c.x + p.dx + Math.cos(a) * r, y = cy + p.dy + Math.sin(a) * r;
            if (y > floor - 2) { lo = Math.min(lo, x); hi = Math.max(hi, x); continue; }
            if (c.puffs.some((q) => q !== p && Math.hypot(x - c.x - q.dx, y - cy - q.dy) < q.r * .92 - 2)) continue;
            ctx.globalAlpha = .8;
            ctx.fillText(y > cy ? ":" : "·", x, y);
          }
        }
        ctx.globalAlpha = .5;
        for (let x = lo + 4; x < hi; x += 10) ctx.fillText("-", x, floor);
      }
    }

    // ---- butterflies: wander on a slowly turning heading, flap, glow, and leave a trail of dots
    function seedFlies() {
      const n = HERO ? 5 : Math.max(2, Math.min(4, Math.round(W / 420)));
      for (let i = 0; i < n; i++) {
        flies.push({ x: Math.random() * W, y: H * (.1 + Math.random() * .8), a: Math.random() * 6.28, v: 16 + Math.random() * 14,
          s: (HERO ? 1.3 : 1) * (.8 + Math.random() * .4), ph: Math.random() * 6, turn: 0, trail: [] });
      }
    }
    function moveFlies(t, dt) {
      for (const f of flies) {
        f.turn += (Math.random() - .5) * 1.6 * dt;              // drift the turn rate, so paths curve and loop softly
        f.turn *= .985;
        f.a += f.turn * dt * 2;
        // steer back towards the middle when near an edge
        const cx = W / 2 - f.x, cy = H / 2 - f.y, edge = Math.min(f.x, W - f.x, f.y, H - f.y);
        if (edge < 90) { const want = Math.atan2(cy, cx); f.a += Math.sin(want - f.a) * dt * 1.5; }
        const flap = Math.abs(Math.sin(t * 3.4 + f.ph));
        const sp = f.v * (.6 + .6 * flap);                       // they lurch forward on each wing beat
        f.x += Math.cos(f.a) * sp * dt; f.y += Math.sin(f.a) * sp * dt;
        f.trail.push([f.x, f.y]); if (f.trail.length > 14) f.trail.shift();
      }
    }
    // one wing as a grid of dots, from the body outwards (top to bottom: big front wing, waist, small back wing)
    const WING = ["......XX", "....XXXX", "..XXX.XX", ".XXXXXXX", ".XXXXXX.", "..XXXX..", "..XXXXX.", "..XXXXX.", "...XXX.."]
      .flatMap((row, r) => [...row].map((ch, c) => (ch === "X" ? [c, r - 4] : null)).filter(Boolean));
    function butterfly(f, t) {
      const flap = .3 + .7 * Math.abs(Math.cos(t * 3.4 + f.ph)), sp = 3.2 * f.s, rd = 1.15 * f.s;
      f.trail.forEach(([x, y], i) => {                           // the trail: faint dots, fading out behind
        ctx.globalAlpha = (i / f.trail.length) * .35;
        ctx.fillText("·", x, y + 4);
      });
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(Math.cos(f.a) * .3);                            // lean the way it is flying
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#e4e8ff";
      ctx.shadowColor = dot; ctx.shadowBlur = 10;
      ctx.beginPath();
      for (const side of [-1, 1]) {
        for (const [c, r] of WING) {
          const x = side * (sp * .5 + c * sp * flap), y = r * sp;
          ctx.moveTo(x + rd, y); ctx.arc(x, y, rd, 0, 6.2832);
        }
        // antennae
        for (let k = 1; k <= 2; k++) { const x = side * k * sp * .6, y = -3.6 * sp - k * sp * .8; ctx.moveTo(x + rd * .8, y); ctx.arc(x, y, rd * .8, 0, 6.2832); }
      }
      for (let r = -3; r <= 3; r++) { ctx.moveTo(rd * .8, r * sp * .7); ctx.arc(0, r * sp * .7, rd * .8, 0, 6.2832); }   // body
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = dot;
    }

    // ---- jellyfish (light mode, sign-in page): deep-blue dot jellies that pulse and swim slowly upwards
    function seedJellies() {
      const n = W < 700 ? 3 : 5;
      for (let i = 0; i < n; i++) jellies.push(jellyfish(sideX(i), H * (.1 + (i / n) * .85 + Math.random() * .1)));
    }
    // keep them in the open space either side of the sign-in card, taking turns left and right
    let turn = 0;
    function sideX(i = turn++) {
      if (W < 700) return W * (.1 + Math.random() * .8);
      const left = i % 2 === 0, band = Math.max(80, (W - 460) / 2 - 40);
      return left ? 40 + Math.random() * band : W - 40 - Math.random() * band;
    }
    function jellyfish(x, y) {
      return { x, y, s: .95 + Math.random() * .55, v: 9 + Math.random() * 8, ph: Math.random() * 6, sway: Math.random() * 6 };
    }
    function moveJellies(t, dt) {
      for (const j of jellies) {
        const p = (Math.sin(t * 1.6 + j.ph) + 1) / 2;          // 0 squeezed … 1 relaxed
        j.y -= j.v * (.25 + 1.1 * (1 - p)) * dt;                // a push upwards on every squeeze
        j.x += Math.sin(t * .3 + j.sway) * 4 * dt;
        if (j.y < -90 * j.s) Object.assign(j, jellyfish(sideX(), H + 60 + Math.random() * 120));
      }
    }
    function jelly(j, t) {
      const p = (Math.sin(t * 1.6 + j.ph) + 1) / 2, S = 56 * j.s, G = S / 11, cx = j.x, by = j.y;
      const rx = S * (.34 + .1 * p), ry = S * 1.2 * (.3 - .05 * p);
      const dotAt = (x, y, r) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 6.2832); };
      ctx.fillStyle = JELLY;
      for (const rim of [false, true]) {                         // the bell: bold rim, faint inside
        ctx.beginPath();
        for (let k = 0; by - k * G * .85 >= by - ry - .5; k++) {
          const y = by - k * G * .85;
          for (let i = -6; i <= 6; i++) {
            const x = cx + i * G * (.85 + .15 * p), d = ((x - cx) / rx) ** 2 + ((y - by) / ry) ** 2;
            if (d > 1.1 || (d > .5) !== rim) continue;
            dotAt(x, y, rim ? G * .36 : G * .2);
          }
        }
        ctx.globalAlpha = rim ? .85 : .42;
        ctx.fill();
      }
      ctx.beginPath();                                           // the frilled skirt
      for (let i = -5; i <= 5; i++) dotAt(cx + i * rx / 5, by + G * .75 + Math.sin(t * 4 + i + j.ph) * G * .15, G * .22);
      ctx.globalAlpha = .62; ctx.fill();
      for (const k of [-1.5, -.5, .5, 1.5]) {                    // tentacles trailing below, waving
        const x0 = cx + k * rx * .4, len = Math.abs(k) < 1 ? 9 : 7;
        for (let i = 1; i <= len; i++) {
          const y = by + G * (1 + i * .8), x = x0 + Math.sin(i * .8 - t * 2.4 + k * 2 + j.ph) * G * .16 * i;
          ctx.beginPath(); dotAt(x, y, G * (.26 - .13 * i / len));
          ctx.globalAlpha = Math.max(.12, .7 - i / (len + 2)); ctx.fill();
        }
      }
      ctx.fillStyle = dot;
    }

    function draw(ms) {
      const t = ms / 1000;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = dot;
      const font = `600 ${Math.round(GAP * .9)}px ui-monospace, Menlo, monospace`;
      if (!dark) paintClouds(t);
      ctx.font = font;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = c * GAP, y = r * GAP;
          if (!dark) {
            const k = inCloud(x, y, t);
            if (k > 0) continue;                                 // the sky behind a cloud stays clear
          }
          let v = wave(c, r, t);
          const d = Math.hypot(x - px, y - py);
          if (d < 160) v += (1 - d / 160) * .28;
          if (v < .5) continue;
          const lvl = v < .58 ? 1 : v < .66 ? 2 : v < .76 ? 3 : 4;
          ctx.globalAlpha = Math.min(1, (v - .42) * 1.6);
          ctx.fillText(GLYPH[lvl], x, y);
        }
      }
      if (dark) {
        ctx.font = font;
        for (const f of flies) butterfly(f, t);
      } else if (HERO) {
        for (const j of jellies) jelly(j, t);
      }
      ctx.globalAlpha = 1;
    }
    function tick(ms) {
      requestAnimationFrame(tick);
      if (document.hidden || ms - last < 1000 / FPS) return;
      const dt = last ? Math.min(.1, (ms - last) / 1000) : 0;
      last = ms;
      if (dark) moveFlies(ms / 1000, dt);
      else {
        for (const c of clouds) if ((c.x += c.v * dt) > W + c.w + 80) Object.assign(c, cloud(-c.w - 80 - Math.random() * 200));
        if (HERO) moveJellies(ms / 1000, dt);
      }
      draw(ms);
    }
    colors(); size();
    addEventListener("resize", () => { size(); if (still) draw(0); });
    addEventListener("themechange", () => { colors(); if (still) draw(0); });
    addEventListener("pointermove", (e) => { px = e.clientX; py = e.clientY; }, { passive: true });
    document.addEventListener("pointerleave", () => { px = py = -1e4; });
    if (still) draw(0); else requestAnimationFrame(tick);
  }

  function boot() {
    Theme.fill();
    setTheme(root.dataset.theme);
    document.querySelectorAll(".ambient").forEach(start);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
