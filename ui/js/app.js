/* Vektor Main Controller - Desktop Native (Tauri) + Mobile Offline PWA */
(() => {
  const Prog = window.VektorProgram;
  const Skel = window.VektorSkeleton;
  const QR = window.VektorQR;
  const Coach = window.VektorCoach;
  const invoke = window.__TAURI__?.core?.invoke || null;
  const isTauri = Boolean(invoke);

  if (!isTauri) {
    document.body.classList.add("is-web");
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }

  const ICONS = {
    flame: `<path d="M12 2.5c1.5 3 4.5 4.8 4.5 9a4.5 4.5 0 1 1-9 0c0-2 1-4 2.2-5.5.2 1.5 1 2.3 1.8 2.5-.3-2 .1-4.2.5-6z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>`,
    dumbbell: `<path d="M6.5 7v10M17.5 7v10M4 9v6M20 9v6M6.5 12h11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>`,
    chart: `<line x1="4" y1="19.5" x2="20" y2="19.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><rect x="6" y="12" width="3" height="7.5" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="10.5" y="8" width="3" height="11.5" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="15" y="5" width="3" height="14.5" rx="0.8" fill="none" stroke="currentColor" stroke-width="1.5"/>`,
    meal: `<path d="M5 4v7a3 3 0 0 0 6 0V4M8 4v16M16 4v16M16 4c2.5 0 3.5 2.5 3.5 5.5S18 13 16 13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
    phone: `<rect x="7" y="2.5" width="10" height="19" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="10.5" y1="18" x2="13.5" y2="18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`,
  };

  function icon(name, size = 16) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ""}</svg>`;
  }

  const $ = (id) => document.getElementById(id);
  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const DEFAULT_STATE = () => ({
    weekNumber: 1,
    activeWeekKey: Coach ? Coach.getIsoWeekKey() : "",
    pbModel: "elite_exp_90",
    unit: "kg", // "kg" | "lb"
    pushupGoalDaily: 150,
    liftPersonGoalKg: 75,
    completedDays: {}, // dayIdx -> true (auto-resets every Monday)
    weekLogs: {}, // `${dayIdx}:${exId}` -> { sets: [{ w, reps, done }], pushupTotal, pushupHistory: [] }
    lastUsedWeight: {}, // exId -> { railIdx, adders }
    bestPR: {}, // exId -> { maxWeightKg, maxReps, maxSessionPushups }
    exerciseHistory: {}, // exId -> [{ date, weightKg, reps }]
    weeklyHistory: [], // [{ weekNumber, weekKey, date, daysDone, totalPushups, totalVolumeKg, liftEstKg }]
    customSchedule: {}, // dayIdx -> [exId, ...]
    customExercises: [], // [{ id, name, muscleGroup, sets, repRange, defaultWeightKg, isBodyweight, animType, ... }]
    measurementHistory: [], // [{ date, shouldersCm, waistCm, chestCm, bodyweightKg, ratio }]
    measurements: {
      shouldersCm: 118,
      waistCm: 80,
      chestCm: 98,
      bodyweightKg: 74,
    },
    nutrition: null,
  });

  let state = DEFAULT_STATE();
  let activeView = "today";
  let selectedDayIdx = (() => {
    const d = new Date().getDay();
    return d === 0 ? 6 : d - 1; // Mon=0 .. Sun=6
  })();
  let selectedExId = null;
  let splitEditMode = false;
  let guidedSession = null; // { dayIdx, step: "warmup"|"active"|"summary", exIdx, startSetsDone, startPushups }
  let libPillar = "all";
  let libSelectedId = Prog.EXERCISES[0].id;
  let mobileSyncStatus = { running: false, url: "", ip: "" };
  let saveTimer = null;

  // Built-in Rest Timer
  let restDuration = 60;
  let restLeft = 60;
  let restInterval = null;

  function toast(msg, kind = "good") {
    const stack = $("toast-stack");
    if (!stack) return;
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.2s";
      setTimeout(() => el.remove(), 220);
    }, 2800);
  }

  function playBeep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 660;
      g.gain.value = 0.08;
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start();
      setTimeout(() => {
        osc.stop();
        ctx.close();
      }, 220);
    } catch (_) {}
  }

  /* Persistence (Desktop Tauri + Mobile LAN API + LocalStorage offline fallback) */
  function mergeState(raw) {
    const b = DEFAULT_STATE();
    if (!raw || typeof raw !== "object") return b;
    // Migrate older model ids cleanly to official PowerBlock EXP models
    let modelId = raw.pbModel || b.pbModel;
    if (modelId === "pb50") modelId = "elite_exp_50";
    else if (modelId === "pb70") modelId = "elite_exp_70";
    else if (modelId === "pb90") modelId = "elite_exp_90";
    else if (modelId === "pb24kg" || modelId === "pb32kg" || modelId === "pb41kg") modelId = "elite_exp_90";
    if (!Prog.POWERBLOCK_MODELS[modelId]) modelId = "elite_exp_90";
    return {
      ...b,
      ...raw,
      pbModel: modelId,
      completedDays: raw.completedDays && typeof raw.completedDays === "object" ? raw.completedDays : {},
      weekLogs: raw.weekLogs && typeof raw.weekLogs === "object" ? raw.weekLogs : {},
      lastUsedWeight: raw.lastUsedWeight && typeof raw.lastUsedWeight === "object" ? raw.lastUsedWeight : {},
      bestPR: raw.bestPR && typeof raw.bestPR === "object" ? raw.bestPR : {},
      exerciseHistory: raw.exerciseHistory && typeof raw.exerciseHistory === "object" ? raw.exerciseHistory : {},
      weeklyHistory: Array.isArray(raw.weeklyHistory) ? raw.weeklyHistory : [],
      customSchedule: raw.customSchedule && typeof raw.customSchedule === "object" ? raw.customSchedule : {},
      customExercises: Array.isArray(raw.customExercises) ? raw.customExercises : [],
      measurementHistory: Array.isArray(raw.measurementHistory) ? raw.measurementHistory : [],
      measurements: { ...b.measurements, ...(raw.measurements || {}) },
      nutrition: raw.nutrition && typeof raw.nutrition === "object" ? raw.nutrition : null,
      activeWeekKey: typeof raw.activeWeekKey === "string" && raw.activeWeekKey ? raw.activeWeekKey : b.activeWeekKey,
    };
  }

  async function persistState(immediate = false) {
    const run = async () => {
      try {
        localStorage.setItem("vektor_state_v1", JSON.stringify(state));
      } catch (_) {}
      if (isTauri) {
        try {
          await invoke("save_state", { state });
        } catch (e) {
          console.error(e);
        }
      } else if (location.protocol.startsWith("http")) {
        fetch("/api/state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(state),
        }).catch(() => {});
      }
    };
    if (immediate) {
      if (saveTimer) clearTimeout(saveTimer);
      await run();
    } else {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(run, 300);
    }
  }

  /* Custom Exercise & Schedule Helpers */
  function getAllExercises() {
    return [...Prog.EXERCISES, ...(state.customExercises || [])];
  }

  function resolveExercise(id) {
    return getAllExercises().find((e) => e.id === id) || Prog.EXERCISES[0];
  }

  function getDayExercises(dayIdx) {
    if (state.customSchedule && Array.isArray(state.customSchedule[dayIdx])) {
      return state.customSchedule[dayIdx].filter((id) => getAllExercises().some((e) => e.id === id));
    }
    return (Prog.WEEKLY_SCHEDULE[dayIdx]?.exercises || []).slice();
  }

  /* PowerBlock Official EXP Weight Helpers (Exact 0 / 1 / 2 Chrome Adder Math!) */
  function getModel() {
    return Prog.POWERBLOCK_MODELS[state.pbModel] || Prog.POWERBLOCK_MODELS.elite_exp_90;
  }

  function lbToKgExact(lb) {
    return +(lb * 0.45359237).toFixed(1);
  }

  function formatLbInUserUnit(lb) {
    if (state.unit === "lb") {
      return +Number(lb).toFixed(1).replace(/\.0$/, "");
    }
    return +lbToKgExact(lb).toFixed(1).replace(/\.0$/, "");
  }

  function displayWeight(kgVal) {
    const v = Number(kgVal) || 0;
    if (state.unit === "lb") {
      return `${Math.round(v * 2.20462 * 2) / 2} lb`;
    }
    return `${+v.toFixed(1)} kg`;
  }

  function getPowerBlockSelection(exId) {
    const model = getModel();
    const maxAdders = model.adderLb > 0 ? 2 : 0;
    const saved = state.lastUsedWeight[exId];
    if (saved && typeof saved.railIdx === "number") {
      return {
        railIdx: Math.min(model.rails.length - 1, Math.max(0, saved.railIdx)),
        adders: Math.min(maxAdders, Math.max(0, Number(saved.adders) || 0)),
      };
    }
    const ex = resolveExercise(exId);
    const targetKg = ex.defaultWeightKg || 13.6;
    const defAdd = model.defaultAdders ?? maxAdders;
    let bestIdx = 0;
    let bestDiff = 999;
    model.rails.forEach((r, idx) => {
      const kg = lbToKgExact(r.baseLb + defAdd * model.adderLb);
      const d = Math.abs(kg - targetKg);
      if (d < bestDiff) {
        bestDiff = d;
        bestIdx = idx;
      }
    });
    return { railIdx: bestIdx, adders: defAdd };
  }

  function getSelectedPowerBlockWeightKg(exId) {
    const ex = resolveExercise(exId);
    if (ex.isBodyweight) return 0;
    const model = getModel();
    const sel = getPowerBlockSelection(exId);
    const rail = model.rails[sel.railIdx];
    const totalLb = rail.baseLb + sel.adders * model.adderLb;
    return lbToKgExact(totalLb);
  }

  /* Metrics: Weekly Pushups, Volume & Lift-a-Person Functional Strength Estimate */
  function computeMetrics() {
    let weekPushups = 0;
    let weekVolumeKg = 0;
    let setsCompleted = 0;

    for (const [k, log] of Object.entries(state.weekLogs || {})) {
      const exId = k.split(":")[1];
      const ex = Prog.getExercise(exId);
      if (exId === "pushup_volume") {
        weekPushups += Number(log.pushupTotal) || 0;
      } else if (exId === "decline_pushup") {
        for (const s of log.sets || []) {
          if (s.done) weekPushups += Number(s.reps) || 0;
        }
      }
      for (const s of log.sets || []) {
        if (s.done) {
          setsCompleted += 1;
          const mult = ex.equipment.includes("2x") ? 2 : 1;
          weekVolumeKg += (Number(s.w) || 0) * mult * (Number(s.reps) || 0);
        }
      }
    }

    // Lift-a-Person Functional Carry Estimate (kg) from key compound PRs
    const prRdl = (state.bestPR.db_rdl?.maxWeightKg || 16) * 2;
    const prBss = (state.bestPR.db_bulgarian_split?.maxWeightKg || 10) * 2;
    const prGob = state.bestPR.db_goblet_squat?.maxWeightKg || 16;
    const prCradle = (state.bestPR.db_cradle_carry?.maxWeightKg || 16) * 2;
    const prFarm = (state.bestPR.db_farmers_walk?.maxWeightKg || 18) * 2;

    // Biomechanical composite: single-leg drive + hip hinge + front-rack carry + grip
    const liftEstKg = Math.round(
      Math.max(
        38,
        prRdl * 0.55 + prBss * 0.72 + prGob * 0.45 + prCradle * 0.42 + prFarm * 0.28
      )
    );

    const daysDone = Prog.WEEKLY_SCHEDULE.filter((d) => !d.isRest && state.completedDays[d.dayIdx]).length;
    const targetDays = Prog.WEEKLY_SCHEDULE.filter((d) => !d.isRest).length;

    return {
      weekPushups,
      weekVolumeKg: Math.round(weekVolumeKg),
      setsCompleted,
      liftEstKg,
      daysDone,
      targetDays,
    };
  }

  function updateHud() {
    const m = computeMetrics();
    const goal = Math.max(45, Number(state.liftPersonGoalKg) || 75);
    const pct = Math.min(100, Math.round((m.liftEstKg / goal) * 100));

    if ($("hud-week-pill")) $("hud-week-pill").textContent = `${m.daysDone} / ${m.targetDays} Days`;
    if ($("hud-pushup-pill")) $("hud-pushup-pill").textContent = `${m.weekPushups} Pushups This Week`;
    if ($("hud-lift-pill")) $("hud-lift-pill").textContent = `Carry Est: ${m.liftEstKg} kg`;
    if ($("mob-lift-pill")) $("mob-lift-pill").textContent = `Carry: ${m.liftEstKg} kg`;
    if ($("mob-week-pill")) $("mob-week-pill").textContent = `${m.daysDone}/${m.targetDays}`;
    if ($("side-lift-pct")) $("side-lift-pct").textContent = `${pct}%`;
    if ($("side-lift-bar")) $("side-lift-bar").style.width = `${pct}%`;
    if ($("side-lift-cur")) $("side-lift-cur").textContent = `${m.liftEstKg} kg est.`;
    if ($("side-lift-goal")) $("side-lift-goal").textContent = `Target ${goal} kg`;
    if ($("week-num-label")) $("week-num-label").textContent = `Week ${state.weekNumber}`;
  }

  /* Rest Timer Controls */
  function updateRestUi() {
    const mm = String(Math.floor(restLeft / 60)).padStart(2, "0");
    const ss = String(restLeft % 60).padStart(2, "0");
    const el = $("rest-timer-val");
    if (el) {
      el.textContent = `${mm}:${ss}`;
      el.style.color = restLeft <= 10 && restInterval ? "var(--green)" : "var(--ink)";
    }
    const mobBtn = $("btn-mobile-rest");
    if (mobBtn) {
      mobBtn.textContent = restInterval ? `Rest ${mm}:${ss}` : `Rest ${restDuration}s`;
      mobBtn.classList.toggle("primary", Boolean(restInterval));
    }
    const goBtn = $("btn-rest-toggle");
    if (goBtn) goBtn.textContent = restInterval ? "Stop" : "Go";
    const gdRest = $("gd-rest-time");
    if (gdRest) gdRest.textContent = `${mm}:${ss}`;
  }

  function startRestTimer(secs) {
    if (secs) {
      restDuration = secs;
      restLeft = secs;
    }
    if (restInterval) clearInterval(restInterval);
    restInterval = setInterval(() => {
      if (restLeft > 1) {
        restLeft -= 1;
        updateRestUi();
      } else {
        clearInterval(restInterval);
        restInterval = null;
        restLeft = restDuration;
        updateRestUi();
        if (guidedSession) renderGuidedOverlay();
        playBeep();
        toast("Rest complete! Hit your next set cleanly.", "good");
      }
    }, 1000);
    updateRestUi();
  }

  function stopRestTimer() {
    if (restInterval) {
      clearInterval(restInterval);
      restInterval = null;
    }
    restLeft = restDuration;
    updateRestUi();
  }

  /* Log Helpers */
  function getDayLog(dayIdx, exId) {
    const key = `${dayIdx}:${exId}`;
    if (!state.weekLogs[key]) {
      const ex = resolveExercise(exId);
      const wKg = getSelectedPowerBlockWeightKg(exId);
      const repNum = parseInt(String(ex.repRange).match(/\d+/)?.[0] || "12", 10);
      state.weekLogs[key] = {
        pushupTotal: 0,
        pushupHistory: [],
        sets: Array.from({ length: ex.sets || 3 }, () => ({ w: wKg, reps: repNum, done: false })),
      };
    }
    return state.weekLogs[key];
  }

  function recordPR(exId, wKg, reps, pushupSessionTotal = 0) {
    if (!state.bestPR[exId]) {
      state.bestPR[exId] = { maxWeightKg: 0, maxReps: 0, maxSessionPushups: 0 };
    }
    const pr = state.bestPR[exId];
    let hit = false;
    if (wKg > pr.maxWeightKg) {
      pr.maxWeightKg = wKg;
      hit = true;
    }
    if (reps > pr.maxReps) {
      pr.maxReps = reps;
    }
    if (pushupSessionTotal > pr.maxSessionPushups) {
      pr.maxSessionPushups = pushupSessionTotal;
      hit = true;
    }
    // Log per-exercise session history point (deduped by today's date, keeping peak weight/reps)
    if (wKg > 0) {
      if (!state.exerciseHistory) state.exerciseHistory = {};
      if (!Array.isArray(state.exerciseHistory[exId])) state.exerciseHistory[exId] = [];
      const today = new Date().toISOString().slice(0, 10);
      const list = state.exerciseHistory[exId];
      const existing = list.find((p) => p.date === today);
      if (existing) {
        existing.weightKg = Math.max(existing.weightKg || 0, wKg);
        existing.reps = Math.max(existing.reps || 0, reps);
      } else {
        list.push({ date: today, weightKg: wKg, reps });
        if (list.length > 30) list.shift();
      }
    }
    return hit;
  }

  /* VIEW 1: WEEKLY SCHEDULE, CUSTOM SPLIT EDITOR & EXERCISE WORKSPACE */
  function renderTodayView() {
    const strip = $("week-day-strip");
    strip.innerHTML = Prog.WEEKLY_SCHEDULE.map((d) => {
      const done = Boolean(state.completedDays[d.dayIdx]);
      const act = d.dayIdx === selectedDayIdx;
      const exList = getDayExercises(d.dayIdx);
      return `
        <button class="day-pill ${act ? "active" : ""} ${done ? "done" : ""}" data-day="${d.dayIdx}">
          <span class="day-pill-name">${d.dayShort}</span>
          <span class="day-pill-dot">${done ? "Done ✓" : !exList.length ? "Rest" : `${exList.length} ex`}</span>
        </button>
      `;
    }).join("");

    strip.querySelectorAll("[data-day]").forEach((btn) => {
      btn.onclick = () => {
        selectedDayIdx = Number(btn.dataset.day);
        selectedExId = null;
        splitEditMode = false;
        renderTodayView();
      };
    });

    const day = Prog.WEEKLY_SCHEDULE[selectedDayIdx];
    const dayExIds = getDayExercises(day.dayIdx);
    const dayDone = Boolean(state.completedDays[day.dayIdx]);

    $("day-hero-card").innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
        <div>
          <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">
            <span class="badge accent">${day.dayName}</span>
            ${dayExIds.length ? `<span class="badge">${dayExIds.length} exercises</span>` : `<span class="badge">Recovery</span>`}
          </div>
          <h2>${esc(day.title)}</h2>
          <div class="muted" style="font-size:12px;margin-top:2px;">${esc(day.focus)}</div>
        </div>
        <button class="btn sm ${dayDone ? "good" : "ghost"}" id="btn-toggle-day-done">${dayDone ? "Done ✓" : "Complete"}</button>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;">
        ${dayExIds.length ? `<button class="btn sm primary" id="btn-start-guided" style="flex:1;">Start Guided Session</button>` : ""}
        <button class="btn sm ${splitEditMode ? "primary" : "ghost"}" id="btn-edit-split">${splitEditMode ? "Done Editing" : "Edit Split"}</button>
      </div>
    `;

    $("btn-toggle-day-done").onclick = () => {
      state.completedDays[day.dayIdx] = !state.completedDays[day.dayIdx];
      persistState();
      updateHud();
      renderTodayView();
      toast(
        state.completedDays[day.dayIdx]
          ? `${day.dayName} marked complete! Great work.`
          : `${day.dayName} unmarked.`,
        "good"
      );
    };
    if ($("btn-start-guided")) {
      $("btn-start-guided").onclick = () => startGuidedSession(day.dayIdx);
    }
    $("btn-edit-split").onclick = () => {
      splitEditMode = !splitEditMode;
      renderTodayView();
    };

    const listEl = $("day-exercise-list");

    // Inline Custom Split Editor Mode
    if (splitEditMode) {
      const allEx = getAllExercises();
      listEl.innerHTML = `
        <div class="split-editor">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:12px;">Customize ${day.dayName} Exercises</strong>
            <button class="btn xs ghost" id="btn-split-reset-day">Reset Default</button>
          </div>
          ${dayExIds
            .map((eid, i) => {
              const ex = resolveExercise(eid);
              return `
              <div class="split-ed-row">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${i + 1}. ${esc(ex.name)}</span>
                <div style="display:flex;gap:3px;flex-shrink:0;">
                  <button class="btn xs ghost" data-mv-up="${i}" ${i === 0 ? "disabled" : ""}>▲</button>
                  <button class="btn xs ghost" data-mv-dn="${i}" ${i === dayExIds.length - 1 ? "disabled" : ""}>▼</button>
                  <button class="btn xs danger" data-rm-ex="${i}">&times;</button>
                </div>
              </div>`;
            })
            .join("")}
          <div style="display:flex;gap:5px;margin-top:4px;">
            <select class="select sm" id="sel-add-ex" style="flex:1;">
              ${allEx.map((e) => `<option value="${e.id}">${esc(e.name)} (${esc(e.muscleGroup)})</option>`).join("")}
            </select>
            <button class="btn xs primary" id="btn-add-ex-day">+ Add</button>
          </div>
          <div style="border-top:1px solid var(--border);padding-top:8px;margin-top:4px;display:flex;flex-direction:column;gap:5px;">
            <strong style="font-size:11.5px;color:var(--sky);">Create Custom PowerBlock Exercise</strong>
            <input class="input sm" id="cust-ex-name" placeholder="e.g. PowerBlock Arnold Press" />
            <div style="display:grid;grid-template-columns:1fr 70px 80px;gap:5px;">
              <input class="input sm" id="cust-ex-musc" placeholder="Muscle (e.g. Delts)" />
              <input class="input sm" id="cust-ex-sets" type="number" min="1" max="10" value="4" title="Sets" />
              <input class="input sm" id="cust-ex-reps" placeholder="12-15" value="12-15" title="Reps" />
            </div>
            <button class="btn xs good" id="btn-create-custom-ex">+ Create &amp; Add to ${day.dayShort}</button>
          </div>
        </div>
      `;

      const saveDayList = (nextList) => {
        if (!state.customSchedule) state.customSchedule = {};
        state.customSchedule[day.dayIdx] = nextList;
        persistState();
        renderTodayView();
      };

      listEl.querySelectorAll("[data-mv-up]").forEach((b) => {
        b.onclick = () => {
          const i = Number(b.dataset.mvUp);
          const arr = dayExIds.slice();
          [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
          saveDayList(arr);
        };
      });
      listEl.querySelectorAll("[data-mv-dn]").forEach((b) => {
        b.onclick = () => {
          const i = Number(b.dataset.mvDn);
          const arr = dayExIds.slice();
          [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]];
          saveDayList(arr);
        };
      });
      listEl.querySelectorAll("[data-rm-ex]").forEach((b) => {
        b.onclick = () => {
          const i = Number(b.dataset.rmEx);
          const arr = dayExIds.slice();
          arr.splice(i, 1);
          saveDayList(arr);
        };
      });
      listEl.querySelector("#btn-add-ex-day").onclick = () => {
        const eid = listEl.querySelector("#sel-add-ex").value;
        if (eid && !dayExIds.includes(eid)) {
          saveDayList([...dayExIds, eid]);
        }
      };
      listEl.querySelector("#btn-split-reset-day").onclick = () => {
        if (state.customSchedule) delete state.customSchedule[day.dayIdx];
        persistState();
        renderTodayView();
        toast(`Restored default ${day.dayName} split.`, "good");
      };
      listEl.querySelector("#btn-create-custom-ex").onclick = () => {
        const name = (listEl.querySelector("#cust-ex-name").value || "").trim();
        if (!name) return;
        const musc = (listEl.querySelector("#cust-ex-musc").value || "Custom PowerBlock").trim();
        const sets = Math.max(1, Number(listEl.querySelector("#cust-ex-sets").value) || 4);
        const reps = (listEl.querySelector("#cust-ex-reps").value || "12-15").trim() + " reps";
        const cid = "custom_" + Date.now();
        if (!state.customExercises) state.customExercises = [];
        state.customExercises.push({
          id: cid,
          name,
          muscleGroup: musc,
          pillar: "v_taper",
          equipment: "2x PowerBlocks",
          replacesPullup: false,
          sets,
          repRange: reps,
          restSec: 60,
          tempo: "2-1-1-0",
          highRepFriendly: true,
          isBodyweight: false,
          defaultWeightKg: 13.6,
          animType: "lateral_raise",
          targetMuscles: ["side_delts"],
          whyItWorks: "Custom exercise added to your personal PowerBlock training plan.",
          formCues: ["Maintain crisp posture and controlled eccentric tempo.", "Brace core before initiating every rep.", "Track weight and reps consistently to overload weekly."],
          mistakeToAvoid: "Using momentum instead of strict muscular control.",
          progressionTip: "Add +1 chrome adder weight (+1.1 kg) once you complete all sets at the top of your rep range.",
        });
        saveDayList([...dayExIds, cid]);
        toast(`Created "${name}" and added to ${day.dayShort}!`, "good");
      };
      return;
    }

    if (!dayExIds.length) {
      Skel.stop();
      listEl.innerHTML = `<div class="muted" style="padding:14px;">Full Recovery Day. Walk 8k steps, hit protein, hydrate, or click Edit Split to add exercises.</div>`;
      $("exercise-workspace").innerHTML = `
        <div class="card">
          <div class="card-head"><h2>Sunday Recovery &amp; Weekly Reset</h2><span class="badge good">Grow Phase</span></div>
          <p class="muted">Muscles grow when recovering from training. Vektor automatically rolls over to a fresh week every Monday (archiving this week into your Charts), or you can reset early below.</p>
          <div><button class="btn primary" id="btn-sunday-reset">Archive Week ${state.weekNumber} &amp; Start Week ${state.weekNumber + 1}</button></div>
        </div>
      `;
      $("btn-sunday-reset").onclick = () => resetWeekWithArchive(false);
      return;
    }

    if (!selectedExId || !dayExIds.includes(selectedExId)) {
      selectedExId = dayExIds[0];
    }

    listEl.innerHTML = dayExIds
      .map((eid) => {
        const ex = resolveExercise(eid);
        const log = getDayLog(day.dayIdx, eid);
        const doneSets = (log.sets || []).filter((s) => s.done).length;
        const isDone = eid === "pushup_volume" ? log.pushupTotal >= state.pushupGoalDaily : doneSets >= (log.sets || []).length;
        const statusTxt =
          eid === "pushup_volume"
            ? `${log.pushupTotal} / ${state.pushupGoalDaily} reps`
            : `${doneSets} / ${log.sets.length} sets`;
        return `
          <div class="ex-row ${eid === selectedExId ? "active" : ""} ${isDone ? "completed" : ""}" data-ex="${eid}">
            <div class="ex-row-top">
              <span class="ex-row-title">${esc(ex.name)}</span>
              <span class="badge ${isDone ? "good" : ""}">${statusTxt}</span>
            </div>
            <div class="ex-row-sub">
              <span>${esc(ex.muscleGroup)}</span>
              <span>${ex.replacesPullup ? "Pullup Alt" : ex.isBodyweight ? "Bodyweight" : displayWeight(getSelectedPowerBlockWeightKg(eid))}</span>
            </div>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll("[data-ex]").forEach((row) => {
      row.onclick = () => {
        selectedExId = row.dataset.ex;
        renderTodayView();
      };
    });

    renderExerciseWorkspace(day.dayIdx, selectedExId);
  }

  function renderPowerBlockPickerHtml(exId) {
    const model = getModel();
    const sel = getPowerBlockSelection(exId);
    const activeRail = model.rails[sel.railIdx];
    const totalLb = activeRail.baseLb + sel.adders * model.adderLb;
    const perHandKg = lbToKgExact(totalLb);
    const ex = resolveExercise(exId);
    const dual = (ex.equipment || "").includes("2x");
    const hasAdders = model.adderLb > 0;
    const adderStepDisp = hasAdders ? formatLbInUserUnit(model.adderLb) : 0;

    return `
      <div class="card">
        <div class="card-head">
          <div>
            <h2>PowerBlock Pin Selector (${esc(model.name)})</h2>
            <div class="muted" style="font-size:11.5px;">Exact ${esc(activeRail.label)} rail + ${sel.adders} chrome adder${sel.adders === 1 ? "" : "s"} in handle. Switch KG / LB anytime.</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <div class="segmented" title="Switch all PowerBlock weights between Kilograms and Pounds">
              <button class="seg-btn ${state.unit === "kg" ? "active" : ""}" data-pb-unit="kg">KG</button>
              <button class="seg-btn ${state.unit === "lb" ? "active" : ""}" data-pb-unit="lb">LB</button>
            </div>
            <span class="badge sky mono">${displayWeight(perHandKg)} / hand${dual ? ` (${displayWeight(perHandKg * 2)} total)` : ""}</span>
          </div>
        </div>
        <div class="pb-picker">
          <div class="pb-rails">
            ${model.rails
              .map((r, idx) => {
                const effLb = r.baseLb + sel.adders * model.adderLb;
                return `
                <button class="pb-rail-btn ${idx === sel.railIdx ? "active" : ""}" data-pb-rail="${idx}" title="${esc(r.label)} rail (${r.baseLb}-${r.baseLb + (hasAdders ? 5 : 0)} lb)">
                  <span class="pb-rail-stripe" style="background:${r.color};"></span>
                  <span>${formatLbInUserUnit(effLb)}</span>
                  <span class="muted" style="font-size:9px;font-weight:600;">${state.unit} · ${esc(r.label)}</span>
                </button>`;
              })
              .join("")}
          </div>
          <div class="pb-adders-row">
            ${
              hasAdders
                ? `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <span class="muted" style="font-size:11.5px;">Handle Chrome Adders (+${adderStepDisp} ${state.unit} each):</span>
                    <div class="segmented">
                      ${[0, 1, 2]
                        .map(
                          (a) =>
                            `<button class="seg-btn ${sel.adders === a ? "active" : ""}" data-pb-adder="${a}">${
                              a === 0 ? "0 Out" : a === 1 ? `1 In (+${formatLbInUserUnit(model.adderLb)} ${state.unit})` : `2 In (+${formatLbInUserUnit(model.adderLb * 2)} ${state.unit})`
                            }</button>`
                        )
                        .join("")}
                    </div>
                  </div>`
                : `<span class="muted" style="font-size:11.5px;">Fixed pin steps (no handle adders on ${esc(model.name)})</span>`
            }
            <button class="btn xs primary" id="btn-pb-apply-sets">Apply to Sets</button>
          </div>
        </div>
      </div>
    `;
  }

  /* HANDS-FREE GUIDED WORKOUT MODE + 3-MIN WARM-UP */
  function startGuidedSession(dayIdx) {
    const m = computeMetrics();
    guidedSession = {
      dayIdx,
      step: "warmup", // "warmup" | "active" | "summary"
      exIdx: 0,
      startSets: m.setsCompleted,
      startPushups: m.weekPushups,
      startVol: m.weekVolumeKg,
    };
    renderGuidedOverlay();
  }

  function closeGuidedSession() {
    guidedSession = null;
    Skel.stop();
    const ov = $("guided-overlay");
    if (ov) {
      ov.classList.add("hidden");
      ov.innerHTML = "";
    }
    renderTodayView();
  }

  function renderGuidedOverlay() {
    const ov = $("guided-overlay");
    if (!ov || !guidedSession) return;
    ov.classList.remove("hidden");

    const day = Prog.WEEKLY_SCHEDULE[guidedSession.dayIdx];
    const exIds = getDayExercises(day.dayIdx);
    const restMm = String(Math.floor(restLeft / 60)).padStart(2, "0");
    const restSs = String(restLeft % 60).padStart(2, "0");

    if (guidedSession.step === "warmup") {
      Skel.stop();
      ov.innerHTML = `
        <div class="guided-card">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <div>
              <span class="badge accent">Guided Session · ${day.dayName}</span>
              <h2 style="font-size:20px;margin-top:4px;">3-Minute Shoulder, Wrist &amp; Hip Warm-Up</h2>
            </div>
            <button class="btn xs ghost" id="btn-gd-close">Exit</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:7px;">
            <div class="warmup-row"><span>1. Large Arm Circles (Forward + Backward)</span><span class="badge">40 sec</span></div>
            <div class="warmup-row"><span>2. Wall Scapular Slides (Open Chest &amp; Lats)</span><span class="badge">40 sec</span></div>
            <div class="warmup-row"><span>3. Wrist Circles + Deep Squat Hold / Hip Hinge</span><span class="badge">50 sec</span></div>
            <div class="warmup-row"><span>4. Slow Controlled Warm-Up Pushups (RPE 4)</span><span class="badge">15 reps</span></div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn primary guided-big-btn" id="btn-gd-go-ex">Start Exercise 1 (${esc(resolveExercise(exIds[0]).name)}) -&gt;</button>
          </div>
        </div>
      `;
      ov.querySelector("#btn-gd-close").onclick = closeGuidedSession;
      ov.querySelector("#btn-gd-go-ex").onclick = () => {
        guidedSession.step = "active";
        guidedSession.exIdx = 0;
        renderGuidedOverlay();
      };
      return;
    }

    if (guidedSession.step === "summary") {
      Skel.stop();
      const m = computeMetrics();
      const sesSets = Math.max(0, m.setsCompleted - guidedSession.startSets);
      const sesPu = Math.max(0, m.weekPushups - guidedSession.startPushups);
      const sesVol = Math.max(0, m.weekVolumeKg - guidedSession.startVol);
      ov.innerHTML = `
        <div class="guided-card">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="badge good">Session Complete</span>
            <button class="btn xs ghost" id="btn-gd-close">Close</button>
          </div>
          <h2 style="font-size:22px;">${esc(day.title)} Crushed!</h2>
          <div class="kpi-grid" style="grid-template-columns:repeat(3,1fr);">
            <div class="kpi-tile"><div class="kpi-k">Sets Logged</div><div class="kpi-v" style="color:var(--green);">${sesSets}</div></div>
            <div class="kpi-tile"><div class="kpi-k">Pushups</div><div class="kpi-v" style="color:var(--sky);">${sesPu}</div></div>
            <div class="kpi-tile"><div class="kpi-k">PowerBlock Vol</div><div class="kpi-v">${sesVol.toLocaleString()} kg</div></div>
          </div>
          <button class="btn good guided-big-btn" id="btn-gd-finish">Mark ${day.dayName} Complete &amp; Save ✓</button>
        </div>
      `;
      ov.querySelector("#btn-gd-close").onclick = closeGuidedSession;
      ov.querySelector("#btn-gd-finish").onclick = () => {
        state.completedDays[day.dayIdx] = true;
        persistState(true);
        updateHud();
        closeGuidedSession();
        toast(`${day.dayName} complete! Great session.`, "good");
      };
      return;
    }

    // Active Exercise Focus Card
    const exId = exIds[guidedSession.exIdx] || exIds[0];
    const ex = resolveExercise(exId);
    const log = getDayLog(day.dayIdx, exId);
    const model = getModel();
    const sel = getPowerBlockSelection(exId);
    const rail = model.rails[sel.railIdx];
    const perHandKg = getSelectedPowerBlockWeightKg(exId);
    const isPushup = exId === "pushup_volume";
    const nextUndoneIdx = (log.sets || []).findIndex((s) => !s.done);
    const doneSets = (log.sets || []).filter((s) => s.done).length;

    ov.innerHTML = `
      <div class="guided-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span class="badge accent">Exercise ${guidedSession.exIdx + 1} / ${exIds.length}</span>
          <div style="display:flex;gap:6px;">
            <button class="btn xs ghost" id="btn-gd-prev" ${guidedSession.exIdx === 0 ? "disabled" : ""}>&lt;- Prev</button>
            <button class="btn xs ghost" id="btn-gd-next">${guidedSession.exIdx < exIds.length - 1 ? "Next -&gt;" : "Finish -&gt;"}</button>
            <button class="btn xs danger" id="btn-gd-close">Exit</button>
          </div>
        </div>

        <div>
          <h2 style="font-size:21px;">${esc(ex.name)}</h2>
          <div class="muted" style="font-size:12px;">${esc(ex.muscleGroup)} · ${ex.sets} sets · ${esc(ex.repRange)} · Tempo ${esc(ex.tempo)}</div>
        </div>

        ${
          !ex.isBodyweight
            ? `<div class="guided-pb-banner">
                <div>
                  <div class="muted" style="font-size:10.5px;text-transform:uppercase;font-weight:700;">Set Your ${esc(model.name)}</div>
                  <strong style="font-size:14px;"><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${rail.color};margin-right:6px;"></span>${esc(rail.label)} Rail${model.adderLb > 0 ? ` + ${sel.adders} Adders` : ""}</strong>
                </div>
                <div class="mono" style="font-size:18px;font-weight:800;color:var(--sky);">${displayWeight(perHandKg)} / hand</div>
              </div>`
            : ""
        }

        <div id="guided-skel-mount"></div>

        ${
          restInterval
            ? `<div class="guided-rest-banner" id="gd-rest-box">
                <div>
                  <div style="font-size:11px;font-weight:700;color:var(--green);text-transform:uppercase;">Resting</div>
                  <div class="mono" id="gd-rest-time" style="font-size:24px;font-weight:800;">${restMm}:${restSs}</div>
                </div>
                <div style="display:flex;gap:6px;">
                  <button class="btn sm ghost" id="btn-gd-rest15">+15s</button>
                  <button class="btn sm primary" id="btn-gd-restskip">Skip Rest</button>
                </div>
              </div>`
            : ""
        }

        ${
          isPushup
            ? `
            <div class="pushup-hero">
              <div class="pushup-count-row">
                <div><span class="pushup-big-num">${log.pushupTotal || 0}</span><span class="muted mono"> / ${state.pushupGoalDaily} reps</span></div>
                <button class="btn xs ghost" id="btn-gd-pu-undo">Undo</button>
              </div>
              <div class="pushup-tap-grid">
                ${[10, 15, 20, 25, 50].map((n) => `<button class="pushup-tap-btn" data-gd-pu="${n}">+${n}</button>`).join("")}
              </div>
            </div>`
            : nextUndoneIdx >= 0
            ? `<button class="btn good guided-big-btn" id="btn-gd-logset">Complete Set ${nextUndoneIdx + 1} of ${log.sets.length} (${log.sets[nextUndoneIdx].reps} reps${ex.isBodyweight ? "" : ` @ ${displayWeight(log.sets[nextUndoneIdx].w)}`}) ✓</button>`
            : `<button class="btn primary guided-big-btn" id="btn-gd-advance">${
                guidedSession.exIdx < exIds.length - 1 ? `All ${doneSets} Sets Done! Next Exercise -&gt;` : "All Sets Done! View Session Summary -&gt;"
              }</button>`
        }

        <ul class="cue-list" style="font-size:12px;">${ex.formCues.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
      </div>
    `;

    Skel.mount($("guided-skel-mount"), ex.animType);

    ov.querySelector("#btn-gd-close").onclick = closeGuidedSession;
    ov.querySelector("#btn-gd-prev").onclick = () => {
      if (guidedSession.exIdx > 0) {
        guidedSession.exIdx -= 1;
        renderGuidedOverlay();
      }
    };
    const goNext = () => {
      if (guidedSession.exIdx < exIds.length - 1) {
        guidedSession.exIdx += 1;
        renderGuidedOverlay();
      } else {
        guidedSession.step = "summary";
        renderGuidedOverlay();
      }
    };
    ov.querySelector("#btn-gd-next").onclick = goNext;
    if (ov.querySelector("#btn-gd-advance")) ov.querySelector("#btn-gd-advance").onclick = goNext;

    if (ov.querySelector("#btn-gd-rest15")) {
      ov.querySelector("#btn-gd-rest15").onclick = () => {
        restLeft += 15;
        updateRestUi();
      };
    }
    if (ov.querySelector("#btn-gd-restskip")) {
      ov.querySelector("#btn-gd-restskip").onclick = () => {
        stopRestTimer();
        renderGuidedOverlay();
      };
    }
    if (ov.querySelector("#btn-gd-logset")) {
      ov.querySelector("#btn-gd-logset").onclick = () => {
        const s = log.sets[nextUndoneIdx];
        s.done = true;
        recordPR(exId, s.w, s.reps, 0);
        persistState();
        updateHud();
        startRestTimer(ex.restSec);
        renderGuidedOverlay();
      };
    }
    ov.querySelectorAll("[data-gd-pu]").forEach((btn) => {
      btn.onclick = () => {
        const add = Number(btn.dataset.gdPu);
        log.pushupTotal = (log.pushupTotal || 0) + add;
        if (!Array.isArray(log.pushupHistory)) log.pushupHistory = [];
        log.pushupHistory.push(add);
        recordPR(exId, 0, add, log.pushupTotal);
        persistState();
        updateHud();
        startRestTimer(ex.restSec);
        renderGuidedOverlay();
      };
    });
    if (ov.querySelector("#btn-gd-pu-undo")) {
      ov.querySelector("#btn-gd-pu-undo").onclick = () => {
        if (log.pushupHistory && log.pushupHistory.length) {
          log.pushupTotal = Math.max(0, (log.pushupTotal || 0) - log.pushupHistory.pop());
          persistState();
          updateHud();
          renderGuidedOverlay();
        }
      };
    }
  }

  function renderExerciseWorkspace(dayIdx, exId) {
    const host = $("exercise-workspace");
    const ex = resolveExercise(exId);
    const log = getDayLog(dayIdx, exId);
    const pr = state.bestPR[exId];

    const isHighRepPushup = exId === "pushup_volume";
    const pushupPct = Math.min(100, Math.round(((log.pushupTotal || 0) / Math.max(20, state.pushupGoalDaily)) * 100));

    host.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
              <span class="badge accent">${esc(ex.muscleGroup)}</span>
              ${ex.replacesPullup ? '<span class="badge good">No-Pullup V-Taper Lat Builder</span>' : ""}
              ${ex.pillar === "person_lift" ? '<span class="badge amber">Lift-a-Person Power</span>' : ""}
              ${ex.highRepFriendly ? '<span class="badge sky">High-Rep Friendly</span>' : ""}
            </div>
            <h2 style="font-size:19px;">${esc(ex.name)}</h2>
          </div>
          <div style="text-align:right;">
            <div class="mono" style="font-size:13px;font-weight:700;color:var(--green);">${ex.sets} sets · ${esc(ex.repRange)}</div>
            <div class="muted" style="font-size:11.5px;">Rest ${ex.restSec}s · Tempo ${esc(ex.tempo)}${pr && pr.maxWeightKg > 0 ? ` · PR ${displayWeight(pr.maxWeightKg)}` : ""}</div>
          </div>
        </div>

        <div class="coach-grid">
          <div id="active-skel-mount"></div>
          <div style="display:flex;flex-direction:column;gap:9px;justify-content:space-between;">
            <div>
              <div class="muted" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:4px;">Why This Builds Your Goal</div>
              <p style="font-size:12.5px;color:var(--ink-2);">${esc(ex.whyItWorks)}</p>
            </div>
            <div>
              <div class="muted" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:4px;">Exact Form Cues</div>
              <ul class="cue-list">${ex.formCues.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
            </div>
            <div class="mistake-box"><strong>Avoid:</strong> ${esc(ex.mistakeToAvoid)}</div>
          </div>
        </div>
      </div>

      ${!ex.isBodyweight ? renderPowerBlockPickerHtml(exId) : ""}

      ${
        isHighRepPushup
          ? `
        <div class="card">
          <div class="card-head">
            <div>
              <h2>High-Rep Pushup Volume Counter (100-200 Rep Method)</h2>
              <div class="muted" style="font-size:11.5px;">Tap each set you knock out to accumulate high-volume chest &amp; shoulder growth smoothly.</div>
            </div>
            <button class="btn xs ghost" id="btn-pushup-undo">Undo Last</button>
          </div>
          <div class="pushup-hero">
            <div class="pushup-count-row">
              <div>
                <span class="pushup-big-num">${log.pushupTotal || 0}</span>
                <span class="muted mono" style="font-size:14px;"> / ${state.pushupGoalDaily} reps</span>
              </div>
              <span class="badge ${pushupPct >= 100 ? "good" : "accent"}">${pushupPct}% of Daily Goal</span>
            </div>
            <div class="progress-track" style="height:8px;"><div class="progress-fill" style="width:${pushupPct}%"></div></div>
            <div class="pushup-tap-grid">
              ${[10, 15, 20, 25, 50].map((n) => `<button class="pushup-tap-btn" data-add-pu="${n}">+${n}</button>`).join("")}
            </div>
            <div class="muted" style="font-size:11.5px;">
              Sets logged today: ${(log.pushupHistory || []).length ? log.pushupHistory.map((n) => `+${n}`).join(" · ") : "None yet - tap +20 or +25 after your first clean set."}
            </div>
          </div>
        </div>
      `
          : `
        <div class="card">
          <div class="card-head">
            <div>
              <h2>Set &amp; Rep Logger</h2>
              <div class="muted" style="font-size:11.5px;">Checking a set automatically starts your ${ex.restSec}s rest timer and updates your PRs.</div>
            </div>
            <button class="btn xs ghost" id="btn-add-set">+ Add Set</button>
          </div>
          <div class="set-rows">
            ${(log.sets || [])
              .map(
                (s, idx) => `
              <div class="set-row ${s.done ? "done" : ""}">
                <strong class="mono muted" style="font-size:12px;">SET ${idx + 1}</strong>
                ${
                  ex.isBodyweight
                    ? `<div class="muted mono" style="font-size:12px;">Bodyweight</div>`
                    : `<div class="stepper">
                        <button class="step-btn" data-st-w="-1" data-si="${idx}">-</button>
                        <input class="step-input" type="number" step="0.5" data-in-w="${idx}" value="${state.unit === "lb" ? +(s.w * 2.20462).toFixed(1) : +s.w.toFixed(1)}" />
                        <button class="step-btn" data-st-w="1" data-si="${idx}">+</button>
                        <span class="muted" style="font-size:10.5px;">${state.unit}</span>
                      </div>`
                }
                <div class="stepper">
                  <button class="step-btn" data-st-r="-1" data-si="${idx}">-</button>
                  <input class="step-input" type="number" step="1" data-in-r="${idx}" value="${s.reps}" />
                  <button class="step-btn" data-st-r="1" data-si="${idx}">+</button>
                  <span class="muted" style="font-size:10.5px;">reps</span>
                </div>
                <button class="set-check-btn ${s.done ? "done" : ""}" data-chk-set="${idx}">${s.done ? "✓" : "○"}</button>
              </div>`
              )
              .join("")}
          </div>
        </div>
      `
      }

      <div class="card">
        <div class="card-head"><h2>Progression Rule</h2><span class="badge">Auto-Progress</span></div>
        <p style="font-size:12.5px;color:var(--ink-2);">${esc(ex.progressionTip)}</p>
      </div>
    `;

    // Mount live 60fps kinematic skeleton
    Skel.mount($("active-skel-mount"), ex.animType);

    // Wire inline KG / LB unit switcher right on PowerBlock Picker
    host.querySelectorAll("[data-pb-unit]").forEach((btn) => {
      btn.onclick = () => {
        const nextU = btn.dataset.pbUnit;
        if (nextU === state.unit) return;
        state.unit = nextU;
        persistState();
        updateHud();
        renderTodayView();
        toast(`PowerBlock units switched to ${nextU.toUpperCase()}.`, "good");
      };
    });

    // Wire PowerBlock rail picker
    host.querySelectorAll("[data-pb-rail]").forEach((btn) => {
      btn.onclick = () => {
        const cur = getPowerBlockSelection(exId);
        state.lastUsedWeight[exId] = { railIdx: Number(btn.dataset.pbRail), adders: cur.adders };
        const wKg = getSelectedPowerBlockWeightKg(exId);
        log.sets.forEach((s) => {
          if (!s.done) s.w = wKg;
        });
        persistState();
        renderTodayView();
      };
    });
    host.querySelectorAll("[data-pb-adder]").forEach((btn) => {
      btn.onclick = () => {
        const cur = getPowerBlockSelection(exId);
        state.lastUsedWeight[exId] = { railIdx: cur.railIdx, adders: Number(btn.dataset.pbAdder) };
        const wKg = getSelectedPowerBlockWeightKg(exId);
        log.sets.forEach((s) => {
          if (!s.done) s.w = wKg;
        });
        persistState();
        renderTodayView();
      };
    });
    if ($("btn-pb-apply-sets")) {
      $("btn-pb-apply-sets").onclick = () => {
        const wKg = getSelectedPowerBlockWeightKg(exId);
        log.sets.forEach((s) => (s.w = wKg));
        persistState();
        renderTodayView();
        toast(`Applied ${displayWeight(wKg)}/hand to all sets.`, "good");
      };
    }

    // Wire High-Rep Pushup Volume Tapper
    host.querySelectorAll("[data-add-pu]").forEach((btn) => {
      btn.onclick = () => {
        const add = Number(btn.dataset.addPu);
        log.pushupTotal = (log.pushupTotal || 0) + add;
        if (!Array.isArray(log.pushupHistory)) log.pushupHistory = [];
        log.pushupHistory.push(add);
        recordPR(exId, 0, add, log.pushupTotal);
        persistState();
        updateHud();
        renderTodayView();
        startRestTimer(ex.restSec);
        if (log.pushupTotal >= state.pushupGoalDaily && log.pushupTotal - add < state.pushupGoalDaily) {
          toast(`Hit ${state.pushupGoalDaily}+ pushups today! Incredible chest volume.`, "good");
        }
      };
    });
    if ($("btn-pushup-undo")) {
      $("btn-pushup-undo").onclick = () => {
        if (log.pushupHistory && log.pushupHistory.length) {
          const last = log.pushupHistory.pop();
          log.pushupTotal = Math.max(0, (log.pushupTotal || 0) - last);
          persistState();
          updateHud();
          renderTodayView();
        }
      };
    }

    // Wire Set Logger
    if ($("btn-add-set")) {
      $("btn-add-set").onclick = () => {
        const last = log.sets[log.sets.length - 1] || { w: getSelectedPowerBlockWeightKg(exId), reps: 12 };
        log.sets.push({ w: last.w, reps: last.reps, done: false });
        persistState();
        renderTodayView();
      };
    }
    host.querySelectorAll("[data-st-w]").forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.si);
        const dir = Number(btn.dataset.stW);
        const deltaKg = state.unit === "lb" ? 2.5 * 0.453592 : 1.0;
        log.sets[idx].w = Math.max(0, +(log.sets[idx].w + dir * deltaKg).toFixed(1));
        persistState();
        renderExerciseWorkspace(dayIdx, exId);
      };
    });
    host.querySelectorAll("[data-in-w]").forEach((inp) => {
      inp.onchange = () => {
        const idx = Number(inp.dataset.inW);
        const val = Math.max(0, Number(inp.value) || 0);
        log.sets[idx].w = state.unit === "lb" ? +(val * 0.453592).toFixed(1) : +val.toFixed(1);
        persistState();
      };
    });
    host.querySelectorAll("[data-st-r]").forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.si);
        const dir = Number(btn.dataset.stR);
        log.sets[idx].reps = Math.max(1, (log.sets[idx].reps || 1) + dir);
        persistState();
        renderExerciseWorkspace(dayIdx, exId);
      };
    });
    host.querySelectorAll("[data-in-r]").forEach((inp) => {
      inp.onchange = () => {
        const idx = Number(inp.dataset.inR);
        log.sets[idx].reps = Math.max(1, Number(inp.value) || 1);
        persistState();
      };
    });
    host.querySelectorAll("[data-chk-set]").forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.chkSet);
        const s = log.sets[idx];
        s.done = !s.done;
        if (s.done) {
          const isPr = recordPR(exId, s.w, s.reps, 0);
          startRestTimer(ex.restSec);
          if (isPr && s.w > 0) toast(`New PowerBlock PR on ${ex.name}: ${displayWeight(s.w)}/hand!`, "good");
        }
        persistState();
        updateHud();
        renderTodayView();
      };
    });
  }

  function resetWeekWithArchive(silentAuto = false) {
    const m = computeMetrics();
    const hasActivity = m.daysDone > 0 || m.weekPushups > 0 || m.weekVolumeKg > 0 || m.setsCompleted > 0;
    if (hasActivity || !silentAuto) {
      state.weeklyHistory.push({
        weekNumber: state.weekNumber,
        weekKey: state.activeWeekKey || "",
        date: new Date().toISOString().slice(0, 10),
        daysDone: m.daysDone,
        totalPushups: m.weekPushups,
        totalVolumeKg: m.weekVolumeKg,
        liftEstKg: m.liftEstKg,
      });
      state.weekNumber += 1;
    }
    state.activeWeekKey = Coach ? Coach.getIsoWeekKey() : state.activeWeekKey;
    state.completedDays = {};
    state.weekLogs = {};
    selectedDayIdx = (() => {
      const d = new Date().getDay();
      return d === 0 ? 6 : d - 1;
    })();
    selectedExId = null;
    persistState(true);
    updateHud();
    if (!silentAuto) {
      renderTodayView();
      toast(`Archived Week ${state.weekNumber - 1}! Welcome to Week ${state.weekNumber}.`, "good");
    } else if (hasActivity) {
      toast(`New week started! Auto-archived Week ${state.weekNumber - 1} to Progress Charts.`, "good");
    }
  }

  /* VIEW 2: FULL BIOMECHANICS & EXERCISE LIBRARY */
  function renderLibraryView() {
    const q = ($("lib-search")?.value || "").trim().toLowerCase();
    const filtered = Prog.EXERCISES.filter((ex) => {
      if (libPillar === "nopullup" && !ex.replacesPullup) return false;
      if (libPillar !== "all" && libPillar !== "nopullup" && ex.pillar !== libPillar) return false;
      if (q) {
        const hay = `${ex.name} ${ex.muscleGroup} ${ex.equipment} ${ex.whyItWorks}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const listEl = $("lib-exercise-list");
    if (!filtered.length) {
      listEl.innerHTML = `<div class="muted" style="padding:14px;">No exercises match that search.</div>`;
      return;
    }
    if (!filtered.some((e) => e.id === libSelectedId)) {
      libSelectedId = filtered[0].id;
    }

    listEl.innerHTML = filtered
      .map(
        (ex) => `
      <div class="ex-row ${ex.id === libSelectedId ? "active" : ""}" data-lib-ex="${ex.id}">
        <div class="ex-row-top">
          <span class="ex-row-title">${esc(ex.name)}</span>
          <span class="badge ${ex.replacesPullup ? "good" : ""}">${ex.replacesPullup ? "No-Pullup Lat" : `${ex.sets}x${ex.repRange.split(" ")[0]}`}</span>
        </div>
        <div class="ex-row-sub">
          <span>${esc(ex.muscleGroup)}</span>
          <span>${esc(ex.equipment)}</span>
        </div>
      </div>`
      )
      .join("");

    listEl.querySelectorAll("[data-lib-ex]").forEach((row) => {
      row.onclick = () => {
        libSelectedId = row.dataset.libEx;
        renderLibraryView();
      };
    });

    const ex = Prog.getExercise(libSelectedId);
    const pr = state.bestPR[ex.id];
    const pane = $("lib-detail-pane");
    pane.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
              <span class="badge accent">${esc(ex.muscleGroup)}</span>
              <span class="badge">${esc(ex.equipment)}</span>
              ${ex.replacesPullup ? '<span class="badge good">Replaces Pullups</span>' : ""}
            </div>
            <h2 style="font-size:20px;">${esc(ex.name)}</h2>
          </div>
          <div style="text-align:right;">
            <div class="mono" style="font-size:13.5px;font-weight:700;color:var(--green);">${ex.sets} sets · ${esc(ex.repRange)}</div>
            <div class="muted" style="font-size:11.5px;">Rest ${ex.restSec}s · Tempo ${esc(ex.tempo)}</div>
          </div>
        </div>

        <div class="coach-grid">
          <div id="lib-skel-mount"></div>
          <div style="display:flex;flex-direction:column;gap:10px;">
            <div>
              <div class="muted" style="font-size:11px;font-weight:700;text-transform:uppercase;margin-bottom:4px;">Biomechanical Benefit</div>
              <p style="font-size:12.5px;color:var(--ink-2);">${esc(ex.whyItWorks)}</p>
            </div>
            <div>
              <div class="muted" style="font-size:11px;font-weight:700;text-transform:uppercase;margin-bottom:4px;">How To Perform</div>
              <ul class="cue-list">${ex.formCues.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
            </div>
            <div class="mistake-box"><strong>Common Mistake:</strong> ${esc(ex.mistakeToAvoid)}</div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h2>Progression &amp; Personal Record</h2>
          <span class="badge sky">${pr && pr.maxWeightKg > 0 ? `Best: ${displayWeight(pr.maxWeightKg)}/hand` : pr && pr.maxSessionPushups > 0 ? `Best Session: ${pr.maxSessionPushups} reps` : "No PR logged yet"}</span>
        </div>
        <p style="font-size:12.5px;color:var(--ink-2);">${esc(ex.progressionTip)}</p>
      </div>
    `;

    Skel.mount($("lib-skel-mount"), ex.animType);
  }

  function openExternalUrl(url) {
    if (!url) return;
    if (isTauri && invoke) {
      invoke("open_url", { url }).catch(() => window.open(url, "_blank", "noopener"));
    } else {
      window.open(url, "_blank", "noopener");
    }
  }

  /* VIEW 3: SMART PROGRESS CHARTS, WEAK LINKS & LIFT-A-PERSON */
  function renderProgressView() {
    Skel.stop();
    const m = computeMetrics();
    if (Coach) {
      Coach.renderSmartProgress(
        $("progress-content"),
        state,
        m,
        Prog,
        displayWeight,
        (exId) => {
          libSelectedId = exId;
          showView("library");
        },
        (k, val, logSnapshot) => {
          if (logSnapshot) {
            if (!state.measurementHistory) state.measurementHistory = [];
            const ms = state.measurements;
            const today = new Date().toISOString().slice(0, 10);
            const ratio = ms.waistCm > 0 ? +(ms.shouldersCm / ms.waistCm).toFixed(2) : 1.45;
            const entry = { date: today, ...ms, ratio };
            const idx = state.measurementHistory.findIndex((x) => x.date === today);
            if (idx >= 0) state.measurementHistory[idx] = entry;
            else state.measurementHistory.push(entry);
            persistState(true);
            renderProgressView();
            toast(`Logged V-Taper snapshot (${ratio} ratio, ${ms.bodyweightKg} kg).`, "good");
            return;
          }
          state.measurements[k] = Math.max(20, val || 0);
          persistState();
          renderProgressView();
        }
      );
    }
  }

  /* VIEW 4: HALAL & BUDGET MEAL PLAN + LIVE NEARBY SUPERMARKET DEALS */
  function renderNutritionView() {
    Skel.stop();
    if (Coach) {
      Coach.renderNutritionView({
        hostEl: $("nutrition-content"),
        state,
        invoke,
        isTauri,
        onPersist: () => persistState(),
        onOpenUrl: openExternalUrl,
        onToast: toast,
      });
    }
  }

  /* VIEW 4: POWERBLOCK SETUP, MOBILE SYNC (QR CODE) & BACKUP */
  function renderSetupView() {
    Skel.stop();
    const host = $("setup-content");
    const syncUrl = mobileSyncStatus.running && mobileSyncStatus.url ? mobileSyncStatus.url : "";

    host.innerHTML = `
      <div>
        <div class="muted" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;">Equipment, Phone PWA &amp; Data</div>
        <h1 style="font-size:22px;margin-top:2px;">PowerBlock Setup &amp; Mobile Sync</h1>
      </div>

      <div class="two-col">
        <div class="card">
          <div class="card-head"><h2>Your PowerBlock Dumbbells</h2><span class="badge accent">${esc(getModel().name)}</span></div>
          <label class="muted" style="font-size:11.5px;">PowerBlock Model
            <select class="select" id="set-pb-model" style="margin-top:4px;">
              ${Object.values(Prog.POWERBLOCK_MODELS)
                .map((m) => `<option value="${m.id}" ${state.pbModel === m.id ? "selected" : ""}>${esc(m.name)}</option>`)
                .join("")}
            </select>
          </label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <label class="muted" style="font-size:11.5px;">Display Unit
              <select class="select" id="set-unit" style="margin-top:4px;">
                <option value="kg" ${state.unit === "kg" ? "selected" : ""}>Kilograms (kg)</option>
                <option value="lb" ${state.unit === "lb" ? "selected" : ""}>Pounds (lb)</option>
              </select>
            </label>
            <label class="muted" style="font-size:11.5px;">Daily Pushup Goal
              <input class="input" id="set-pu-goal" type="number" min="30" max="500" step="10" value="${state.pushupGoalDaily}" style="margin-top:4px;"/>
            </label>
          </div>
          <label class="muted" style="font-size:11.5px;">Lift-a-Person Target Weight (kg)
            <input class="input" id="set-lift-goal" type="number" min="45" max="120" step="5" value="${state.liftPersonGoalKg}" style="margin-top:4px;"/>
          </label>
        </div>

        <div class="card">
          <div class="card-head">
            <h2>Backup &amp; Restore</h2>
            <span class="badge">100% Local JSON</span>
          </div>
          <p class="muted" style="font-size:12px;">All workouts, PowerBlock PRs, body ratios, and archived weeks stay privately on your device. Export anytime to move between Desktop and Phone.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn primary" id="btn-export-json">Export Backup (JSON)</button>
            <button class="btn ghost" id="btn-import-json">Import Backup</button>
          </div>
        </div>
      </div>

      <!-- Mobile Phone PWA & Live Wi-Fi Sync -->
      <div class="card">
        <div class="card-head">
          <div>
            <h2>Use Vektor on Your Phone (iOS &amp; Android PWA)</h2>
            <div class="muted" style="font-size:12px;">${
              isTauri
                ? "Start the built-in Wi-Fi sync server, scan the QR code with your phone camera, and tap Add to Home Screen for a full-screen offline mobile app that syncs with Desktop."
                : "You are viewing Vektor in Web / Mobile mode. Tap your browser Share / Menu icon -> Add to Home Screen to install it as a native full-screen app!"
            }</div>
          </div>
          ${
            isTauri
              ? `<button class="btn ${mobileSyncStatus.running ? "danger" : "primary"}" id="btn-toggle-mobile-srv">${
                  mobileSyncStatus.running ? "Stop Phone Server" : "Start Phone Sync Server"
                }</button>`
              : `<span class="badge good">Mobile PWA Ready</span>`
          }
        </div>
        ${
          syncUrl
            ? `
          <div class="qr-box">
            <div>${QR ? QR.renderSvg(syncUrl, 152) : ""}</div>
            <div style="display:flex;flex-direction:column;gap:6px;flex:1;min-width:220px;">
              <span class="badge good" style="align-self:flex-start;">Live on Local Wi-Fi</span>
              <div class="mono" style="font-size:16px;font-weight:700;color:var(--sky);user-select:text;">${esc(syncUrl)}</div>
              <div class="muted" style="font-size:12px;">
                1. Connect your phone to the same Wi-Fi network.<br/>
                2. Scan this QR code (or type the URL above in Safari / Chrome).<br/>
                3. Tap <strong>Share -> Add to Home Screen</strong> (iPhone) or <strong>Menu -> Install App</strong> (Android).<br/>
                4. Every set logged on your phone syncs automatically to Desktop!
              </div>
            </div>
          </div>`
            : isTauri
            ? `<div class="muted" style="font-size:12px;">Click <strong>Start Phone Sync Server</strong> above to generate your instant QR code and LAN URL.</div>`
            : ""
        }
      </div>
    `;

    $("set-pb-model").onchange = (e) => {
      state.pbModel = e.target.value;
      persistState();
      renderSetupView();
      toast(`Switched PowerBlock model to ${getModel().name}.`, "good");
    };
    $("set-unit").onchange = (e) => {
      state.unit = e.target.value;
      persistState();
      updateHud();
      renderSetupView();
      toast(`Units set to ${state.unit.toUpperCase()}.`, "good");
    };
    $("set-pu-goal").onchange = (e) => {
      state.pushupGoalDaily = Math.max(30, Number(e.target.value) || 150);
      persistState();
      updateHud();
    };
    $("set-lift-goal").onchange = (e) => {
      state.liftPersonGoalKg = Math.max(45, Number(e.target.value) || 75);
      persistState();
      updateHud();
    };

    if ($("btn-toggle-mobile-srv")) {
      $("btn-toggle-mobile-srv").onclick = async () => {
        try {
          mobileSyncStatus = mobileSyncStatus.running
            ? await invoke("stop_mobile_sync")
            : await invoke("start_mobile_sync");
          renderSetupView();
          toast(
            mobileSyncStatus.running ? `Phone Sync active at ${mobileSyncStatus.url}` : "Phone Sync stopped.",
            "good"
          );
        } catch (err) {
          toast(`Mobile sync error: ${err}`, "warn");
        }
      };
    }

    $("btn-export-json").onclick = () => {
      const blob = new Blob([JSON.stringify({ app: "Vektor", version: 1, state }, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `vektor-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast("Exported Vektor JSON backup.", "good");
    };
    $("btn-import-json").onclick = () => $("input-import-json").click();
  }

  /* Navigation */
  function showView(viewId) {
    activeView = viewId;
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${viewId}`));
    document.querySelectorAll("[data-view]").forEach((b) => b.classList.toggle("active", b.dataset.view === viewId));
    if (viewId === "today") renderTodayView();
    else if (viewId === "library") renderLibraryView();
    else if (viewId === "progress") renderProgressView();
    else if (viewId === "nutrition") renderNutritionView();
    else if (viewId === "setup") renderSetupView();
  }

  function wireEvents() {
    document.querySelectorAll("[data-ico]").forEach((el) => {
      el.innerHTML = icon(el.dataset.ico, 16);
    });
    document.querySelectorAll("[data-view]").forEach((btn) => {
      btn.onclick = () => showView(btn.dataset.view);
    });

    // Desktop frameless titlebar drag (6px threshold) + maximize/fullscreen
    if (isTauri) {
      const tb = $("titlebar");
      let dragOrigin = null;
      tb.addEventListener("mousedown", (e) => {
        if (e.button !== 0 || e.detail > 1 || e.target.closest("button")) return;
        dragOrigin = { x: e.screenX, y: e.screenY };
      });
      window.addEventListener("mousemove", (e) => {
        if (!dragOrigin) return;
        if (Math.hypot(e.screenX - dragOrigin.x, e.screenY - dragOrigin.y) >= 6) {
          dragOrigin = null;
          invoke("window_start_drag").catch(() => {});
        }
      });
      window.addEventListener("mouseup", () => (dragOrigin = null));
      tb.addEventListener("dblclick", (e) => {
        if (!e.target.closest("button")) invoke("window_toggle_maximize").catch(() => {});
      });
      $("btn-win-min").onclick = () => invoke("window_minimize").catch(() => {});
      $("btn-win-max").onclick = () => invoke("window_toggle_maximize").catch(() => {});
      $("btn-win-close").onclick = () => invoke("window_close").catch(() => {});
    }

    // Rest timer buttons
    document.querySelectorAll("[data-rest-set]").forEach((b) => {
      b.onclick = () => startRestTimer(Number(b.dataset.restSet));
    });
    $("btn-rest-toggle").onclick = () => (restInterval ? stopRestTimer() : startRestTimer(restDuration));
    $("btn-mobile-rest").onclick = () => (restInterval ? stopRestTimer() : startRestTimer(60));

    // Reset week
    let resetArmed = false;
    $("btn-reset-week").onclick = () => {
      if (!resetArmed) {
        resetArmed = true;
        $("btn-reset-week").textContent = "Confirm Reset?";
        setTimeout(() => {
          resetArmed = false;
          if ($("btn-reset-week")) $("btn-reset-week").textContent = "Reset Week";
        }, 3500);
        return;
      }
      resetArmed = false;
      $("btn-reset-week").textContent = "Reset Week";
      resetWeekWithArchive();
    };

    // Library filters
    $("lib-pillar-switch").querySelectorAll(".seg-btn").forEach((b) => {
      b.onclick = () => {
        libPillar = b.dataset.pil;
        $("lib-pillar-switch").querySelectorAll(".seg-btn").forEach((x) => x.classList.toggle("active", x === b));
        renderLibraryView();
      };
    });
    $("lib-search").oninput = () => renderLibraryView();

    // JSON Import
    $("input-import-json").onchange = (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = async () => {
        try {
          const parsed = JSON.parse(String(r.result || "{}"));
          state = mergeState(parsed.state || parsed);
          await persistState(true);
          updateHud();
          showView(activeView);
          toast("Restored Vektor progress from JSON backup.", "good");
        } catch (err) {
          toast(`Import failed: ${err.message}`, "warn");
        } finally {
          e.target.value = "";
        }
      };
      r.readAsText(f);
    };

    // Keyboard shortcuts (Desktop)
    const views = ["today", "library", "progress", "nutrition", "setup"];
    window.addEventListener("keydown", (e) => {
      if (e.key === "F11" && isTauri) {
        e.preventDefault();
        invoke("window_toggle_fullscreen").catch(() => {});
        return;
      }
      if (document.activeElement && ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
      const n = Number(e.key);
      if (n >= 1 && n <= views.length) showView(views[n - 1]);
    });
  }

  async function boot() {
    wireEvents();
    let loaded = null;
    if (isTauri) {
      try {
        const res = await invoke("load_state");
        if (res?.state) loaded = res.state;
        if (res?.mobile) mobileSyncStatus = res.mobile;
      } catch (e) {
        console.error(e);
      }
    } else {
      if (location.protocol.startsWith("http")) {
        try {
          const r = await fetch("/api/state");
          if (r.ok) {
            const j = await r.json();
            if (j && Object.keys(j).length > 0) loaded = j;
          }
        } catch (_) {}
      }
      if (!loaded) {
        try {
          const raw = localStorage.getItem("vektor_state_v1");
          if (raw) loaded = JSON.parse(raw);
        } catch (_) {}
      }
    }
    state = mergeState(loaded);
    // Automatic Monday ISO-week rollover: archive previous week & start fresh cleanly!
    const currentWeekKey = Coach ? Coach.getIsoWeekKey() : "";
    if (currentWeekKey && state.activeWeekKey && state.activeWeekKey !== currentWeekKey) {
      resetWeekWithArchive(true);
    } else if (currentWeekKey && !state.activeWeekKey) {
      state.activeWeekKey = currentWeekKey;
      persistState();
    }
    updateHud();
    updateRestUi();
    window.__VEKTOR_API__ = {
      showView,
      getActiveView: () => activeView,
      selectDay: (idx) => {
        activeDayIdx = idx;
        showView("today");
      },
      openExerciseInLibrary: (exId) => {
        selectedLibExId = exId;
        showView("library");
      },
      startRest: (sec) => startRestTimer(sec),
      toggleRest: () => $("btn-rest-toggle")?.click(),
      toggleUnits: () => {
        state.unit = state.unit === "lb" ? "kg" : "lb";
        persistState();
        updateHud();
        showView(activeView);
        toast(`Switched PowerBlock units to ${state.unit.toUpperCase()}`, "good");
      },
      toast,
    };
    showView("today");
  }

  window.addEventListener("DOMContentLoaded", boot);
})();
