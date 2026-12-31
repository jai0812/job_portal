// Job Portal · built by JAI SHARMA
// Dot-matrix lettering and the jellyfish mark.
//   <span data-dots data-cell="3">Job Search Engine</span>   → the words drawn as a 5×7 grid of dots (SVG); the
//                                                              real text stays in the page for screen readers.
//   DotText.set(el, "Welcome back")                           → change the words later.
//   <canvas class="jelly"></canvas>                           → a small ASCII jellyfish that pulses and drifts.
(function () {
  // 5×7 letters, row by row
  const F = {
    A: ".XXX.X...XX...XXXXXXX...XX...XX...X", B: "XXXX.X...XX...XXXXX.X...XX...XXXXX.", C: ".XXX.X...XX....X....X....X...X.XXX.",
    D: "XXXX.X...XX...XX...XX...XX...XXXXX.", E: "XXXXXX....X....XXXX.X....X....XXXXX", F: "XXXXXX....X....XXXX.X....X....X....",
    G: ".XXX.X...XX....X.XXXX...XX...X.XXXX", H: "X...XX...XX...XXXXXXX...XX...XX...X", I: ".XXX...X....X....X....X....X...XXX.",
    J: "..XXX...X....X....X....X.X..X..XX..", K: "X...XX..X.X.X..XX...X.X..X..X.X...X", L: "X....X....X....X....X....X....XXXXX",
    M: "X...XXX.XXX.X.XX.X.XX...XX...XX...X", N: "X...XX...XXX..XX.X.XX..XXX...XX...X", O: ".XXX.X...XX...XX...XX...XX...X.XXX.",
    P: "XXXX.X...XX...XXXXX.X....X....X....", Q: ".XXX.X...XX...XX...XX.X.XX..X..XX.X", R: "XXXX.X...XX...XXXXX.X.X..X..X.X...X",
    S: ".XXXXX....X.....XXX.....X....XXXXX.", T: "XXXXX..X....X....X....X....X....X..", U: "X...XX...XX...XX...XX...XX...X.XXX.",
    V: "X...XX...XX...XX...XX...X.X.X...X..", W: "X...XX...XX...XX.X.XX.X.XX.X.X.X.X.", X: "X...XX...X.X.X...X...X.X.X...XX...X",
    Y: "X...XX...X.X.X...X....X....X....X..", Z: "XXXXX....X...X...X...X...X....XXXXX",
    "'": "..X....X..........................", "-": "...............XXXXX...............", ".": "..........................X........",
    "!": "..X....X....X....X....X.........X..", "?": ".XXX.X...X....X...X...X.........X..", ",": ".....................X....X...X....",
  };
  const NS = "http://www.w3.org/2000/svg";
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  function lines(words, max) {
    const out = [];
    for (const w of words) {
      const cur = out[out.length - 1];
      if (cur && cur.length + 1 + w.length <= max) out[out.length - 1] = cur + " " + w; else out.push(w);
    }
    return out;
  }
  function draw(el) {
    const text = (el.dataset.dotsText || "").toUpperCase();
    let cell = +el.dataset.cell || 3;
    // the room it has: the window less a reserve (data-reserve, for a bar), or the inside of its parent
    let avail = 0;
    if ("max" in el.dataset) avail = +el.dataset.max;
    else if ("reserve" in el.dataset) avail = innerWidth - +el.dataset.reserve;
    else if (el.parentElement) {
      const cs = getComputedStyle(el.parentElement);
      avail = el.parentElement.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    }
    const longest = Math.max(...text.split(" ").map((w) => w.length));
    // shrink the dots so that at least data-chars letters fit on a line (or the longest word, if that is longer)
    const fit = Math.max(longest, +el.dataset.chars || 0);
    if (avail && fit * 6 * cell > avail) cell = Math.max(1.6, avail / (fit * 6));
    const max = avail ? Math.max(longest, Math.floor((avail / cell + 1) / 6)) : 99;
    const rows = lines(text.split(/\s+/).filter(Boolean), max);
    const cols = Math.max(...rows.map((l) => l.length)) * 6 - 1;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${cols * cell} ${(rows.length * 9 - 2) * cell}`);
    svg.setAttribute("width", cols * cell);
    svg.setAttribute("height", (rows.length * 9 - 2) * cell);
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("dots-svg");
    const depth = "depth" in el.dataset, r = cell * (depth ? .46 : .4);
    let html = "", back = "";
    rows.forEach((line, li) => {
      [...line].forEach((ch, ci) => {
        const g = F[ch];
        if (!g) return;
        for (let i = 0; i < 35; i++) {
          if (g[i] !== "X") continue;
          const c = ci * 6 + (i % 5), y = li * 9 + ((i / 5) | 0);
          const x0 = (c + .5) * cell, y0 = (y + .5) * cell, delay = `animation-delay:${still ? 0 : c * 9 + li * 100}ms`;
          if (depth) back += `<circle cx="${x0 + cell * .5}" cy="${y0 + cell * .7}" r="${r}" style="${delay}"/>`;
          html += `<circle cx="${x0}" cy="${y0}" r="${r}" style="${delay}"/>`;
        }
      });
    });
    if (depth) {
      // a raised look: a darker copy of the dots just below and to the right, and a colour sweep across the front ones
      const id = "dg" + Math.random().toString(36).slice(2, 8), w = cols * cell;
      svg.setAttribute("viewBox", `0 0 ${w + cell} ${(rows.length * 9 - 1) * cell}`);
      svg.setAttribute("width", w + cell); svg.setAttribute("height", (rows.length * 9 - 1) * cell);
      html = `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${w}" y2="${7 * cell}">`
        + `<stop offset="0" style="stop-color:var(--dots-a)"/><stop offset=".55" style="stop-color:var(--dots-b)"/><stop offset="1" style="stop-color:var(--dots-c)"/></linearGradient></defs>`
        + `<g class="dots-back">${back}</g><g class="dots-front" fill="url(#${id})">${html}</g>`;
    }
    svg.innerHTML = html;
    el.replaceChildren(svg, Object.assign(document.createElement("span"), { className: "dots-sr", textContent: el.dataset.dotsText }));
  }
  window.DotText = {
    set(el, text) { el.dataset.dotsText = text; el.setAttribute("data-dots", ""); draw(el); },
    jelly: (cv) => jelly(cv),
  };
  let rt;
  addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => document.querySelectorAll("[data-dots]").forEach(draw), 150); });

  // ------------------------------------------------------------------ the jellyfish
  // A bell of dots that squeezes and relaxes (rising a little on each squeeze) and four tentacles that wave behind.
  function jelly(cv) {
    const ctx = cv.getContext("2d");
    const W = cv.clientWidth || 40, H = cv.clientHeight || 48, dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cx = W / 2;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    let color = "#6c83ea", dark = false;
    const colors = () => {
      const cs = getComputedStyle(document.documentElement);
      dark = document.documentElement.dataset.theme === "dark";
      color = dark ? cs.getPropertyValue("--accent").trim() || color : "#2b3fae";   // deep blue by day
    };
    const dotAt = (x, y, r) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 6.2832); };
    function frame(ms) {
      const t = ms / 1000, p = (Math.sin(t * 2) + 1) / 2;     // 0 squeezed … 1 relaxed
      const bob = Math.sin(t * 2 - .9) * H * .04;              // it rises a little on each squeeze
      const G = W / 11, by = H * .42 + bob, rx = W * (.34 + .1 * p), ry = H * (.3 - .05 * p);
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = color;
      ctx.shadowColor = color; ctx.shadowBlur = dark ? 5 : 0;
      // the bell: a dome of dots, bright and bold at the rim, small and faint inside
      for (const rim of [false, true]) {
        ctx.beginPath();
        for (let j = 0; by - j * G * .85 >= by - ry - .5; j++) {
          const y = by - j * G * .85;
          for (let i = -6; i <= 6; i++) {
            const x = cx + i * G * (.85 + .15 * p);
            const d = ((x - cx) / rx) ** 2 + ((y - by) / ry) ** 2;
            if (d > 1.1 || (d > .5) !== rim) continue;
            dotAt(x, y, rim ? G * .36 : G * .2);
          }
        }
        ctx.globalAlpha = rim ? 1 : .5;
        ctx.fill();
      }
      // the frilled skirt, then four tentacles waving behind (the middle two longer)
      ctx.beginPath();
      for (let i = -5; i <= 5; i++) {
        const x = cx + i * rx / 5;
        dotAt(x, by + G * .75 + Math.sin(t * 5 + i) * G * .15, G * .22);
      }
      ctx.globalAlpha = .85; ctx.fill();
      for (const k of [-1.5, -.5, .5, 1.5]) {
        const x0 = cx + k * rx * .4, len = Math.abs(k) < 1 ? 7 : 5;
        for (let i = 1; i <= len; i++) {
          const y = by + G * (1 + i * .8), x = x0 + Math.sin(i * .9 - t * 3 + k * 2) * G * .18 * i;
          if (y > H - 1) break;
          ctx.beginPath(); dotAt(x, y, G * (.26 - .12 * i / len));
          ctx.globalAlpha = Math.max(.2, 1 - i / (len + 1.5)); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }
    let last = 0;
    function tick(ms) {
      requestAnimationFrame(tick);
      if (document.hidden || ms - last < 1000 / 24) return;
      last = ms; frame(ms);
    }
    colors();
    addEventListener("themechange", () => { colors(); if (still) frame(0); });
    if (still) frame(800); else requestAnimationFrame(tick);
  }

  function boot() {
    document.querySelectorAll("[data-dots]").forEach((el) => { el.dataset.dotsText = el.dataset.dotsText || el.textContent.trim(); draw(el); });
    document.querySelectorAll("canvas.jelly").forEach(jelly);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
