(() => {
  const D = window.CLOUT;
  const $ = (id) => document.getElementById(id);
  const fmt = (n) => Math.round(n).toLocaleString("en-US");
  const store = {
    get(k, d) { try { const v = localStorage.getItem("clout:" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem("clout:" + k, JSON.stringify(v)); } catch {} },
  };

  const MODES = D.modes;
  const items = D.items;
  items.forEach((it, i) => { it.i = i; });
  const todayKey = new Date().toISOString().slice(0, 10);

  // ---------- rng ----------
  function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function hashStr(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

  // ---------- home ----------
  $("windowLabel").textContent = `Views from ${D.window.label}`;
  $("poolCount").textContent = `${items.length.toLocaleString()} articles in the pool.`;

  let style = store.get("style", "classic");
  const STYLE_NOTES = { classic: "One miss ends the run.", infinite: "Misses reset your streak. Play as long as you like." };
  $("styleSeg").querySelectorAll("button").forEach((b) => b.onclick = () => { style = b.dataset.style; store.set("style", style); renderHome(); });
  const bestKeyFor = (mode, st) => (st === "infinite" ? "inf:" : "best:") + mode;

  function renderHome() {
    $("styleSeg").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.style === style));
    $("styleNote").textContent = STYLE_NOTES[style];
    const wrap = $("modes");
    wrap.innerHTML = "";
    for (const m of MODES) {
      const pool = poolFor(m.id);
      const best = store.get(bestKeyFor(m.id, style), 0);
      const top = pool.filter((x) => x.img).sort((a, b) => b.v - a.v).slice(0, 24);
      const r = mulberry32(hashStr(m.id + todayKey));
      const pics = [];
      while (pics.length < 3 && top.length) pics.push(top.splice(Math.floor(r() * Math.min(top.length, 12)), 1)[0]);
      const b = document.createElement("button");
      b.className = "mode";
      b.innerHTML = `<div class="bgimgs">${pics.map((p) => `<div style="background-image:url('${p.img}')"></div>`).join("")}</div>
        ${best ? `<span class="m-best">${style === "infinite" ? "Best streak" : "Best"} ${best}</span>` : ""}
        <span class="m-name">${m.name}</span><span class="m-sub">${m.sub} · ${pool.length}</span>`;
      b.onclick = () => start(m.id, false, style === "infinite");
      wrap.appendChild(b);
    }
    const db = store.get("daily:" + todayKey, null);
    $("dailyBest").textContent = db != null ? `Today: ${db}` : "Not played yet";
  }

  function poolFor(mode) { return mode === "all" ? items : items.filter((x) => x.c.includes(mode)); }

  // ---------- game state ----------
  let S = null;

  function start(mode, daily, infinite = false) {
    const pool = poolFor(daily ? "all" : mode).filter((x) => !daily || x.img);
    const seed = daily ? hashStr("clout-daily-" + todayKey) : (Math.random() * 2 ** 32) >>> 0;
    S = { mode, daily, pool, rnd: mulberry32(seed), used: new Set(), score: 0, history: [], busy: false, revealed: false, cap: daily ? 40 : Infinity, infinite: !daily && infinite, streak: 0, hits: 0 };
    S.bestKey = daily ? "daily:" + todayKey : bestKeyFor(mode, S.infinite ? "infinite" : "classic");
    S.best = store.get(S.bestKey, 0) || 0;
    const first = pickFirst();
    S.left = first; S.used.add(first.i);
    S.right = pickNext(S.left); S.used.add(S.right.i);
    S.after = pickNext(S.right); S.used.add(S.after.i);
    $("hudMode").textContent = daily ? `Daily · ${todayKey}` : MODES.find((m) => m.id === mode).name + (S.infinite ? " · Infinite" : "");
    $("score").textContent = 0; $("best").textContent = S.best;
    $("scoreLabel").textContent = S.infinite ? "Streak" : "Score";
    $("accBox").hidden = !S.infinite; $("acc").textContent = "0/0";
    show("game");
    renderTrack();
  }

  function pickFirst() {
    // start with something well known: top third by views
    const sorted = [...S.pool].sort((a, b) => b.v - a.v);
    const top = sorted.slice(0, Math.max(10, Math.floor(sorted.length / 3)));
    return top[Math.floor(S.rnd() * top.length)];
  }

  // Matchups tighten as the streak grows.
  function minRatioFor(score) {
    if (score < 4) return 2.6;
    if (score < 9) return 1.8;
    if (score < 16) return 1.45;
    if (score < 26) return 1.22;
    return 1.06;
  }
  function pickNext(prev) {
    S._picks = (S._picks || 0) + 1;
    const step = S.infinite ? S.streak : S._picks - 1;
    const want = minRatioFor(step);
    let tries = 0, ok = [];
    const avail = S.pool.filter((x) => !S.used.has(x.i) && x.i !== prev.i);
    if (!avail.length) { S.used = new Set([prev.i]); return pickNext(prev); }
    let lo = want;
    while (!ok.length && tries < 5) {
      ok = avail.filter((x) => { const r = Math.max(x.v, prev.v) / Math.max(1, Math.min(x.v, prev.v)); return r >= lo && (step < 26 ? true : r < 4) && x.v !== prev.v; });
      lo = 1 + (lo - 1) / 2; tries++;
    }
    if (!ok.length) ok = avail;
    // prefer items with pictures
    const withImg = ok.filter((x) => x.img);
    const src = withImg.length > 4 ? withImg : ok;
    return src[Math.floor(S.rnd() * src.length)];
  }

  // ---------- rendering ----------
  function sparkSVG(a, b) {
    const W = 340, H = 64, n = a.s.length;
    const max = Math.max(...a.s, ...b.s, 1);
    const path = (s) => s.map((v, i) => `${i ? "L" : "M"}${(i / (n - 1) * W).toFixed(1)},${(H - (v / max) * (H - 4) - 2).toFixed(1)}`).join("");
    const area = (s) => path(s) + `L${W},${H}L0,${H}Z`;
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <path d="${area(b.s)}" fill="rgba(124,196,255,.12)"/><path d="${path(b.s)}" fill="none" stroke="#7cc4ff" stroke-width="2" vector-effect="non-scaling-stroke"/>
      <path d="${area(a.s)}" fill="rgba(255,207,63,.14)"/><path d="${path(a.s)}" fill="none" stroke="#ffcf3f" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
    </svg>`;
  }
  function deltaHTML(it) {
    if (!it.p) return "";
    const pct = (it.v / it.p - 1) * 100;
    if (Math.abs(pct) < 3) return `About level with the 30 days before`;
    const cls = pct > 0 ? "up" : "down";
    if (pct >= 400) return `<span class="up">${fmt(it.v / it.p)}×</span> the 30 days before`;
    const txt = pct > 0 ? `+${fmt(pct)}%` : `${fmt(pct)}%`;
    return `<span class="${cls}">${txt}</span> vs the 30 days before`;
  }
  function esc(s) { return String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
  function chipFor(it, hide) {
    const hot = !hide && it.p && it.v / it.p > 3;
    return `<div class="chip${hot ? " hot" : ""}">${hot ? "Spiking" : esc(it.t || D.catNames[it.c[0]] || "")}</div>`;
  }
  function bgFor(it) {
    if (it.img) return `<div class="bg" style="background-image:url('${it.img}')"></div>`;
    const h = hashStr(it.n) % 360;
    return `<div class="bg fallback" style="background:linear-gradient(135deg,hsl(${h} 45% 22%),hsl(${(h + 60) % 360} 40% 12%))">${esc(it.n[0])}</div>`;
  }

  function knownPanel(it, slot, vsName) {
    return `<div class="panel" data-slot="${slot}">${bgFor(it)}
      <div class="content">${chipFor(it)}
        <div class="name">${esc(it.n)}</div>${it.d ? `<div class="desc">${esc(it.d)}</div>` : ""}
        <div class="had">had</div><div class="num">${fmt(it.v)}</div><div class="unit">views in the last 30 days</div>
        <div class="delta">${deltaHTML(it)}</div>
      </div></div>`;
  }
  function unknownPanel(it, slot, vs) {
    return `<div class="panel" data-slot="${slot}">${bgFor(it)}<div class="verdict"></div>
      <div class="content">${chipFor(it, true)}
        <div class="name">${esc(it.n)}</div>${it.d ? `<div class="desc">${esc(it.d)}</div>` : ""}
        <div class="had">had</div>
        <div class="slot-ans">
          <div class="choices"><button class="choice more" data-g="more">More <span>▲</span></button><button class="choice less" data-g="less">Fewer <span>▼</span></button></div>
          <div class="unit">views than <b>${esc(vs.n)}</b></div>
        </div>
      </div></div>`;
  }

  function renderTrack() {
    const t = $("track");
    t.className = "track noanim";
    t.innerHTML = knownPanel(S.left, 0) + unknownPanel(S.right, 1, S.left) + unknownPanel(S.after, 2, S.right);
    t.offsetHeight; t.classList.remove("noanim");
    t.querySelectorAll('.panel[data-slot="1"] .choice').forEach((b) => b.onclick = () => guess(b.dataset.g));
    $("seamDot").className = "seam-dot"; $("seamDot").textContent = "or";
    S.busy = false; S.revealed = false;
    preload(S.after);
  }
  function preload(it) { if (it && it.img) { const im = new Image(); im.src = it.img; } }

  function guess(g) {
    if (!S || S.busy || S.revealed) return;
    S.busy = true;
    const L = S.left, R = S.right;
    const correct = R.v === L.v || (g === "more" ? R.v > L.v : R.v < L.v);
    const panel = document.querySelector('.panel[data-slot="1"]');
    const ans = panel.querySelector(".slot-ans");
    ans.innerHTML = `<div class="reveal"><div class="num">0</div><div class="unit">views in the last 30 days</div>
      <div class="delta">${deltaHTML(R)}</div>
      <div class="spark">${sparkSVG(R, L)}<div class="lbl"><span>${D.window.startShort}</span><span style="color:#ffcf3f">● ${esc(R.n)}</span><span style="color:#7cc4ff">● ${esc(L.n)}</span><span>${D.window.endShort}</span></div></div>
</div>`;
    const numEl = ans.querySelector(".num");
    const dur = 900, t0 = performance.now();
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      numEl.textContent = fmt(R.v * e);
      if (k < 1) requestAnimationFrame(tick); else done();
    };
    requestAnimationFrame(tick);
    const done = () => {
      S.revealed = true;
      ans.querySelector(".spark").classList.add("show");
      panel.querySelector(".verdict").classList.add(correct ? "good" : "bad");
      const dot = $("seamDot"); dot.className = "seam-dot " + (correct ? "good" : "bad"); dot.textContent = correct ? "✓" : "✕";
      S.history.push({ a: L, b: R, g, ok: correct });
      if (S.infinite) {
        if (correct) { S.streak++; S.hits++; } else S.streak = 0;
        S.score = S.hits;
        const sc = $("score"); sc.textContent = S.streak;
        if (correct) { sc.classList.remove("bump"); sc.offsetWidth; sc.classList.add("bump"); }
        $("acc").textContent = `${S.hits}/${S.history.length}`;
        if (S.streak > S.best) { S.best = S.streak; $("best").textContent = S.best; store.set(S.bestKey, S.best); }
        S.timer = setTimeout(advance, correct ? 1500 : 2600);
        return;
      }
      if (correct) {
        S.score++;
        const sc = $("score"); sc.textContent = S.score; sc.classList.remove("bump"); sc.offsetWidth; sc.classList.add("bump");
        if (S.score > S.best) { S.best = S.score; $("best").textContent = S.best; }
        if (S.score >= S.cap) { setTimeout(() => over(true), 1200); return; }
        S.timer = setTimeout(advance, 1500);
      } else {
        setTimeout(() => over(false), 1700);
      }
    };
  }

  function advance() {
    clearTimeout(S.timer);
    if (!S.revealed || (!S.infinite && !S.history.at(-1)?.ok)) return;
    S.revealed = false;
    const t = $("track");
    // the panel in slot 1 becomes the known card; render it as known in place before sliding
    t.classList.add("shift");
    $("seamDot").className = "seam-dot"; $("seamDot").textContent = "or";
    setTimeout(() => {
      S.left = S.right; S.right = S.after;
      S.after = pickNext(S.right); S.used.add(S.after.i);
      renderTrack();
    }, 620);
  }

  function overInfinite() {
    clearTimeout(S.timer);
    const n = S.history.length;
    let bestRun = 0, run = 0;
    for (const h of S.history) { run = h.ok ? run + 1 : 0; bestRun = Math.max(bestRun, run); }
    $("overKicker").textContent = `Infinite · ${MODES.find((m) => m.id === S.mode).name}`;
    $("overScore").textContent = `${S.hits}/${n}`;
    $("overSub").textContent = `${Math.round((100 * S.hits) / n)}% right · longest streak this session ${bestRun} · best ever ${S.best}`;
    const misses = S.history.filter((h) => !h.ok);
    if (misses.length) {
      const worst = misses.map((h) => ({ h, r: Math.max(h.a.v, h.b.v) / Math.min(h.a.v, h.b.v) })).sort((x, y) => y.r - x.r)[0];
      $("overMiss").innerHTML = `Your worst miss: <b>${esc(worst.h.b.n)}</b> had ${fmt(worst.h.b.v)} views against <b>${esc(worst.h.a.n)}</b>'s ${fmt(worst.h.a.v)}, a ${fmt(worst.r)}× gap.`;
      $("overMiss").style.display = "";
    } else $("overMiss").style.display = "none";
    renderRecap(S.history.slice(-60).reverse());
    show("over");
  }
  function renderRecap(list) {
    $("recap").innerHTML = list.map((h) => `<div class="recap-row"><span class="${h.ok ? "ok" : "no"}">${h.ok ? "✓" : "✕"}</span>
      <span>${esc(h.a.n)}<br><span class="n">${fmt(h.a.v)}</span></span><span class="mid">${h.b.v >= h.a.v ? "<" : ">"}</span>
      <span class="r">${esc(h.b.n)}<br><span class="n">${fmt(h.b.v)}</span></span></div>`).join("");
  }

  function over(finishedDaily) {
    const prevBest = store.get(S.bestKey, 0) || 0;
    store.set(S.bestKey, Math.max(prevBest, S.score));
    $("overKicker").textContent = finishedDaily ? "Daily run cleared" : (S.daily ? `Daily run · ${todayKey}` : "Run over");
    $("overScore").textContent = S.score;
    const isBest = S.score > prevBest && S.score > 0;
    $("overSub").textContent = isBest ? "New personal best" : `Best: ${Math.max(prevBest, S.score)}`;
    const last = S.history.at(-1);
    if (last && !last.ok) {
      const r = last.b.v / last.a.v;
      const how = r > 1 ? `${r >= 2 ? fmt(r) + "×" : fmt((r - 1) * 100) + "%"} more` : `${(1 / r) >= 2 ? fmt(1 / r) + "×" : fmt((1 / r - 1) * 100) + "%"} fewer`;
      $("overMiss").innerHTML = `<b>${esc(last.b.n)}</b> had ${fmt(last.b.v)} views, ${how} than <b>${esc(last.a.n)}</b> (${fmt(last.a.v)}).`;
      $("overMiss").style.display = "";
    } else $("overMiss").style.display = "none";
    $("recap").innerHTML = S.history.map((h) => `<div class="recap-row"><span class="${h.ok ? "ok" : "no"}">${h.ok ? "✓" : "✕"}</span>
      <span>${esc(h.a.n)}<br><span class="n">${fmt(h.a.v)}</span></span><span class="mid">${h.b.v >= h.a.v ? "<" : ">"}</span>
      <span class="r">${esc(h.b.n)}<br><span class="n">${fmt(h.b.v)}</span></span></div>`).join("");
    show("over");
  }

  function share() {
    const grid = S.history.slice(-100).map((h) => (h.ok ? "🟩" : "🟥")).join("");
    const name = S.daily ? "" : MODES.find((m) => m.id === S.mode).name;
    const head = S.daily ? `Clout daily ${todayKey}: ${S.score}` : S.infinite ? `Clout infinite (${name}): ${S.hits}/${S.history.length}, best streak ${S.best}` : `Clout (${name}): ${S.score}`;
    const txt = `${head}\n${grid}`;
    const done = () => toast("Copied");
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(done, () => toast(txt));
    else toast(txt);
  }
  function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 1800); }

  function show(id) { document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === id)); if (id === "home") renderHome(); }

  $("dailyBtn").onclick = () => start("all", true);
  const quit = () => { if (!S) return show("home"); clearTimeout(S.timer); if (S.infinite && S.history.length) overInfinite(); else show("home"); };
  $("quitBtn").onclick = quit;
  $("againBtn").onclick = () => start(S.mode, S.daily, S.infinite);
  $("menuBtn").onclick = () => show("home");
  $("shareBtn").onclick = share;
  document.addEventListener("keydown", (e) => {
    const game = $("game").classList.contains("active");
    if (game) {
      if (["ArrowUp", "h", "H", "m", "M"].includes(e.key)) { e.preventDefault(); guess("more"); }
      else if (["ArrowDown", "l", "L", "f", "F"].includes(e.key)) { e.preventDefault(); guess("less"); }
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); advance(); }
      else if (e.key === "Escape") quit();
    } else if ($("over").classList.contains("active") && e.key === "Enter") start(S.mode, S.daily, S.infinite);
  });
  $("stage").addEventListener("click", (e) => { if (S && S.revealed && !e.target.closest(".choice")) advance(); });

  // expose for tests
  window.__clout = { start, guess, advance, get S() { return S; } };
  renderHome();
})();
