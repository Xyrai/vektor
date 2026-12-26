/* Vektor Pro Suite - Ctrl+K Command Palette, Mouse Back/Forward History, Pro Rest Shortcuts & 60fps Boost */
(() => {
  let open = false;
  let activeIdx = 0;
  let results = [];
  let overlay = null;
  const viewHist = ["today"];
  let histIdx = 0;

  function esc(s) {
    return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function pushHist(viewName) {
    if (!viewName || viewHist[histIdx] === viewName) return;
    viewHist.splice(histIdx + 1);
    viewHist.push(viewName);
    if (viewHist.length > 40) viewHist.shift();
    histIdx = viewHist.length - 1;
  }

  function navGo(delta) {
    const next = histIdx + delta;
    if (next < 0 || next >= viewHist.length) return;
    histIdx = next;
    window.__VEKTOR_API__?.showView(viewHist[histIdx]);
  }

  function ensureOverlay() {
    if (overlay) return overlay;
    overlay = document.createElement("div");
    overlay.className = "cmdk-backdrop hidden";
    overlay.innerHTML = `
      <div class="cmdk-dialog" role="dialog" aria-label="Vektor Command Palette">
        <div class="cmdk-input-row">
          <span class="cmdk-ico">⚡</span>
          <input id="vk-cmdk-input" class="cmdk-input" type="text" placeholder="Jump to any PowerBlock exercise, split day, meal, or timer..." autocomplete="off" spellcheck="false" />
          <kbd class="cmdk-esc">ESC</kbd>
        </div>
        <div class="cmdk-list" id="vk-cmdk-list"></div>
        <div class="cmdk-foot">
          <span><kbd>↑↓</kbd> Navigate</span>
          <span><kbd>Enter</kbd> Open</span>
          <span><kbd>R</kbd> 60s Rest</span>
          <span><kbd>Space</kbd> Toggle Timer</span>
          <span><kbd>Alt+←/→</kbd> Back / Forward</span>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) closePalette(); });
    const inp = overlay.querySelector("#vk-cmdk-input");
    inp.addEventListener("input", () => { activeIdx = 0; renderResults(inp.value); });
    inp.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); activeIdx = Math.min(Math.max(0, results.length - 1), activeIdx + 1); highlight(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); activeIdx = Math.max(0, activeIdx - 1); highlight(); }
      else if (e.key === "Enter") { e.preventDefault(); if (results[activeIdx]) runItem(results[activeIdx]); }
      else if (e.key === "Escape") { e.preventDefault(); closePalette(); }
    });
    return overlay;
  }

  function buildIndex() {
    const api = window.__VEKTOR_API__;
    const prog = window.VektorProgram || {};
    const items = [
      { kind: "Timer", title: "Start 45s Rest Timer (Hypertrophy / Pump)", sub: "Audio chime at 3-2-1-GO", run: () => api?.startRest(45) },
      { kind: "Timer", title: "Start 60s Rest Timer (Standard)", sub: "Audio chime at 3-2-1-GO", run: () => api?.startRest(60) },
      { kind: "Timer", title: "Start 90s Rest Timer (Heavy PowerBlock)", sub: "For heavy rows, RDL, and carry sets", run: () => api?.startRest(90) },
      { kind: "Action", title: "Toggle PowerBlock Units (KG / LB)", sub: "Switch Elite EXP 90 plates between kg and lb", run: () => api?.toggleUnits() },
      { kind: "View", title: "Weekly Split & Workout Logger", sub: "Log PowerBlock weights, sets, and pushups", run: () => { pushHist("today"); api?.showView("today"); } },
      { kind: "View", title: "Form & Biomechanics Skeleton Library", sub: "Live animated movement guides for every exercise", run: () => { pushHist("library"); api?.showView("library"); } },
      { kind: "View", title: "Charts, Volume & Lift-a-Person Coach", sub: "Weekly trends, V-taper ratio & progression", run: () => { pushHist("progress"); api?.showView("progress"); } },
      { kind: "View", title: "Halal Meals & Dutch Supermarket Deals", sub: "AH, Lidl, Jumbo, Dirk, Vomar, Aldi protein deals", run: () => { pushHist("nutrition"); api?.showView("nutrition"); } },
      { kind: "View", title: "PowerBlock Model & Phone Sync", sub: "LAN QR phone sync & JSON backup", run: () => { pushHist("setup"); api?.showView("setup"); } },
    ];

    (prog.WEEKLY_SPLIT || []).forEach((day, idx) => {
      items.push({
        kind: "Day",
        title: `${day.short || day.day} - ${day.title || "Workout"}`,
        sub: day.focus || "Weekly training split day",
        run: () => { pushHist("today"); api?.selectDay(idx); },
      });
    });

    const exMap = prog.EXERCISES || {};
    Object.values(exMap).forEach((ex) => {
      items.push({
        kind: ex.replacesPullup ? "Lat Alt" : (ex.isBodyweight ? "Bodyweight" : "PowerBlock"),
        title: ex.name,
        sub: `${ex.muscles || ""} · ${ex.targetSets || ""} ${ex.targetReps || ""}`.trim(),
        run: () => { pushHist("library"); api?.openExerciseInLibrary(ex.id); },
      });
    });

    return items;
  }

  function renderResults(q) {
    const terms = String(q || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    results = buildIndex()
      .map((it) => {
        if (!terms.length) return { it, s: it.kind === "Timer" || it.kind === "View" ? 50 : 10 };
        const t = it.title.toLowerCase();
        const s = `${it.kind} ${it.sub}`.toLowerCase();
        let score = 0;
        for (const w of terms) {
          if (t.startsWith(w)) score += 30;
          else if (t.includes(w)) score += 20;
          else if (s.includes(w)) score += 10;
          else return { it, s: -1 };
        }
        return { it, s: score };
      })
      .filter((x) => x.s >= 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 16)
      .map((x) => x.it);

    const listEl = overlay.querySelector("#vk-cmdk-list");
    if (!results.length) {
      listEl.innerHTML = `<div class="cmdk-empty">No matches for "${esc(q)}".</div>`;
      return;
    }
    listEl.innerHTML = results.map((it, i) => `
      <button class="cmdk-row ${i === activeIdx ? "active" : ""}" data-vk-idx="${i}" type="button">
        <span class="cmdk-badge">${esc(it.kind)}</span>
        <span class="cmdk-main"><strong>${esc(it.title)}</strong><small>${esc(it.sub)}</small></span>
      </button>
    `).join("");
    listEl.querySelectorAll("[data-vk-idx]").forEach((b) => {
      b.addEventListener("click", () => runItem(results[Number(b.dataset.vkIdx)]));
      b.addEventListener("mouseenter", () => { activeIdx = Number(b.dataset.vkIdx); highlight(); });
    });
  }

  function highlight() {
    if (!overlay) return;
    overlay.querySelectorAll(".cmdk-row").forEach((r, i) => {
      r.classList.toggle("active", i === activeIdx);
      if (i === activeIdx) r.scrollIntoView({ block: "nearest" });
    });
  }

  function runItem(it) { closePalette(); try { it.run && it.run(); } catch (_) {} }
  function openPalette() {
    ensureOverlay();
    open = true;
    activeIdx = 0;
    overlay.classList.remove("hidden");
    const inp = overlay.querySelector("#vk-cmdk-input");
    inp.value = "";
    renderResults("");
    setTimeout(() => inp.focus(), 10);
  }
  function closePalette() { if (!overlay) return; open = false; overlay.classList.add("hidden"); }

  window.addEventListener("DOMContentLoaded", () => {
    const trig = document.getElementById("btn-vektor-cmdk");
    if (trig) trig.addEventListener("click", openPalette);
    document.querySelectorAll("[data-view]").forEach((b) => {
      b.addEventListener("click", () => pushHist(b.dataset.view));
    });
  });

  // Mouse Back / Forward side buttons
  window.addEventListener("mouseup", (e) => {
    if (e.button === 3) { e.preventDefault(); navGo(-1); }
    else if (e.button === 4) { e.preventDefault(); navGo(1); }
  });

  window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (open) closePalette(); else openPalette();
      return;
    }
    if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      navGo(e.key === "ArrowLeft" ? -1 : 1);
      return;
    }
    if (open) return;
    if (document.activeElement && ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.toLowerCase() === "r") {
      e.preventDefault();
      window.__VEKTOR_API__?.startRest(60);
    } else if (e.code === "Space") {
      e.preventDefault();
      window.__VEKTOR_API__?.toggleRest();
    }
  });

  // Disable WebView2 / browser autofill popups on all static and dynamic inputs
  const scrubAutofill = (root) => {
    (root || document).querySelectorAll("input, textarea").forEach((el) => {
      if (["checkbox", "radio", "file", "range", "button", "submit"].includes(el.type)) return;
      el.setAttribute("autocomplete", "chrome-off");
      el.setAttribute("autocorrect", "off");
      el.setAttribute("autocapitalize", "off");
      el.setAttribute("spellcheck", "false");
      el.setAttribute("aria-autocomplete", "none");
      el.setAttribute("data-form-type", "other");
      el.removeAttribute("name");
      el.removeAttribute("list");
    });
    (root || document).querySelectorAll("form").forEach((f) => f.setAttribute("autocomplete", "off"));
  };
  if (document.readyState !== "loading") scrubAutofill(document);
  else window.addEventListener("DOMContentLoaded", () => scrubAutofill(document));
  const scrubTarget = (e) => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) {
      scrubAutofill(e.target.parentElement || document);
    }
  };
  document.addEventListener("mousedown", scrubTarget, { capture: true });
  document.addEventListener("focusin", scrubTarget, { capture: true });
})();
