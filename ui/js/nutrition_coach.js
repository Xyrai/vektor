/* Vektor Smart Progress Coach, Trend Charts & Halal/Budget Meal Plan + Worldwide Nearby Stores & Weekly Discounts */
(function () {
  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* =====================================================================
     1. AUTOMATIC ISO-WEEK ROLLOVER KEY (e.g. "2026-W52")
     ===================================================================== */
  function getIsoWeekKey(dateObj = new Date()) {
    const d = new Date(Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
  }

  /* =====================================================================
     2. SVG TREND LINE CHART BUILDER + UP/DOWN DELTA BADGE
     ===================================================================== */
  function deltaBadge(points, unit = "") {
    if (!points || points.length < 2) {
      return `<span class="badge">Week 1 Baseline</span>`;
    }
    const prev = Number(points[points.length - 2].val) || 0;
    const cur = Number(points[points.length - 1].val) || 0;
    if (prev <= 0 && cur > 0) {
      return `<span class="badge good">+${cur}${unit} New</span>`;
    }
    if (prev <= 0) {
      return `<span class="badge">Steady</span>`;
    }
    const pct = Math.round(((cur - prev) / prev) * 100);
    if (pct > 0) return `<span class="badge good">▲ +${pct}% vs last wk</span>`;
    if (pct < 0) return `<span class="badge rose">▼ ${pct}% vs last wk</span>`;
    return `<span class="badge">● 0% steady</span>`;
  }

  function renderLineChartSvg(points, color = "#5865f2", unit = "") {
    const W = 380;
    const H = 132;
    const padL = 40;
    const padR = 16;
    const padT = 16;
    const padB = 24;
    if (!points.length) {
      return `<div class="muted" style="padding:18px;text-align:center;">Log workouts to populate your progress curve.</div>`;
    }
    const maxV = Math.max(1, ...points.map((p) => Number(p.val) || 0));
    const minV = Math.min(0, ...points.map((p) => Number(p.val) || 0));
    const span = Math.max(1, maxV - minV);

    const coords = points.map((p, idx) => {
      const x = points.length === 1 ? (padL + W - padR) / 2 : padL + (idx / (points.length - 1)) * (W - padL - padR);
      const y = H - padB - ((Number(p.val) - minV) / span) * (H - padT - padB);
      return { ...p, x, y };
    });

    const linePts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
    const areaPts = `${coords[0].x.toFixed(1)},${H - padB} ${linePts} ${coords[coords.length - 1].x.toFixed(1)},${H - padB}`;
    const gid = "grad_" + Math.random().toString(36).slice(2, 8);

    return `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:132px;background:var(--bg-deep);border:1px solid var(--border);border-radius:7px;display:block;">
        <defs>
          <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${color}" stop-opacity="0.32"/>
            <stop offset="100%" stop-color="${color}" stop-opacity="0.01"/>
          </linearGradient>
        </defs>
        <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="#1c202c" stroke-dasharray="3 3"/>
        <line x1="${padL}" y1="${(padT + H - padB) / 2}" x2="${W - padR}" y2="${(padT + H - padB) / 2}" stroke="#1c202c" stroke-dasharray="3 3"/>
        <line x1="${padL}" y1="${H - padB}" x2="${W - padR}" y2="${H - padB}" stroke="#282d3c"/>
        <polygon points="${areaPts}" fill="url(#${gid})"/>
        ${coords.length > 1 ? `<polyline fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" points="${linePts}"/>` : ""}
        ${coords
          .map(
            (c, i) => `
          <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="${i === coords.length - 1 ? 4.2 : 3.2}" fill="${i === coords.length - 1 ? "#23a55a" : color}" stroke="#08090b" stroke-width="1.4"/>
          <text x="${c.x.toFixed(1)}" y="${(c.y - 7).toFixed(1)}" text-anchor="middle" fill="#d8dce8" font-size="9">${c.val}${unit}</text>
          <text x="${c.x.toFixed(1)}" y="${H - 7}" text-anchor="middle" fill="#7d8596" font-size="9">${esc(c.label)}</text>`
          )
          .join("")}
        <text x="${padL - 5}" y="${padT + 4}" text-anchor="end" fill="#7d8596" font-size="8.5">${Math.round(maxV)}</text>
        <text x="${padL - 5}" y="${H - padB}" text-anchor="end" fill="#7d8596" font-size="8.5">0</text>
      </svg>
    `;
  }

  /* =====================================================================
     3. SMART PERFORMANCE COACH ("WHAT TO WORK ON & HOW TO IMPROVE")
     ===================================================================== */
  function buildCoachingInsights(state, metrics, Prog) {
    const tips = [];

    // 1. V-Taper Pillar Balance Analysis (Push vs Lats vs Side Delts vs Legs)
    let pushSets = 0;
    let latSets = 0;
    let deltSets = 0;
    let liftSets = 0;

    for (const [k, log] of Object.entries(state.weekLogs || {})) {
      const exId = k.split(":")[1];
      const ex = Prog.getExercise(exId);
      const done = exId === "pushup_volume" ? Math.ceil((log.pushupTotal || 0) / 25) : (log.sets || []).filter((s) => s.done).length;
      if (["pushup_volume", "decline_pushup", "db_floor_squeeze_press"].includes(exId)) pushSets += done;
      else if (["db_lat_row", "db_pullover", "db_gorilla_row"].includes(exId)) latSets += done;
      else if (["db_lateral_raise", "db_leaning_lat_raise", "db_rear_delt_flye"].includes(exId)) deltSets += done;
      else if (ex.pillar === "person_lift") liftSets += done;
    }

    if (pushSets >= 4 && latSets < Math.ceil(pushSets * 0.65)) {
      tips.push({
        tone: "amber",
        tag: "V-Taper Width Gap",
        title: "Your Push volume is outpacing your No-Pullup Lats",
        body: `This week: ${pushSets} chest/push sets vs ${latSets} lat sets. To build wide V-taper lats without pullups and prevent rounded shoulders, add 2 extra sets of Hip-Arc One-Arm PowerBlock Row and PowerBlock Lat Pullover.`,
        actionEx: "db_lat_row",
      });
    }
    if (deltSets < 4) {
      tips.push({
        tone: "sky",
        tag: "Fastest Aesthetic Lever",
        title: "Prioritize High-Rep Side Delts (18-25 reps)",
        body: `Only ${deltSets} shoulder isolation sets logged this week. Side delts recover fast and give the sharpest V-taper frame - hit 4 light sets of Strict Lateral Raises (18-25 reps) twice a week.`,
        actionEx: "db_lateral_raise",
      });
    }

    // 2. Lift-a-Person Bottleneck Finder
    const liftLifts = [
      { id: "db_rdl", name: "PowerBlock RDL", cur: state.bestPR.db_rdl?.maxWeightKg || 0, target: 22 },
      { id: "db_bulgarian_split", name: "Bulgarian Split Squat", cur: state.bestPR.db_bulgarian_split?.maxWeightKg || 0, target: 16 },
      { id: "db_goblet_squat", name: "Deep Goblet Squat", cur: state.bestPR.db_goblet_squat?.maxWeightKg || 0, target: 22 },
      { id: "db_cradle_carry", name: "Front-Rack / Cradle Carry", cur: state.bestPR.db_cradle_carry?.maxWeightKg || 0, target: 20 },
      { id: "db_farmers_walk", name: "Heavy Farmer's Walk", cur: state.bestPR.db_farmers_walk?.maxWeightKg || 0, target: 22 },
    ];
    liftLifts.sort((a, b) => a.cur / a.target - b.cur / b.target);
    const weakest = liftLifts[0];
    tips.push({
      tone: "accent",
      tag: "Lift-a-Person Bottleneck",
      title: `Biggest strength unlock: ${weakest.name}`,
      body: `Your current carry estimate is ${metrics.liftEstKg} kg (goal ${state.liftPersonGoalKg} kg). Pushing ${weakest.name} up by just +1 PowerBlock rail (+2.5 lb/hand) with controlled 3s negatives yields the biggest real-world person-lifting jump.`,
      actionEx: weakest.id,
    });

    // 3. Week-over-Week Trend Diagnosis
    const hist = state.weeklyHistory || [];
    if (hist.length >= 1) {
      const prev = hist[hist.length - 1];
      if (metrics.weekVolumeKg > prev.totalVolumeKg && metrics.weekVolumeKg > 0) {
        tips.push({
          tone: "good",
          tag: "Progressive Overload Active",
          title: `Tonnage is UP vs Week ${prev.weekNumber}`,
          body: `You moved ${metrics.weekVolumeKg.toLocaleString()} kg this week vs ${prev.totalVolumeKg.toLocaleString()} kg last week. Keep adding +1 rep per set or +1 PowerBlock adder weight once you hit the top of the rep range.`,
        });
      } else if (metrics.daysDone >= 2 && metrics.weekVolumeKg < prev.totalVolumeKg * 0.85) {
        tips.push({
          tone: "rose",
          tag: "Volume Dip Detected",
          title: "Weekly volume is trailing last week",
          body: `Check sleep (7.5h+), daily protein (1.8-2.0g/kg), and carbs 60 min before lifting. If joints feel tired, keep weights lighter and chase clean 18-25 rep pump sets.`,
        });
      }
    }

    // 4. High-Rep Pushup Progression
    if (metrics.weekPushups >= 300) {
      tips.push({
        tone: "good",
        tag: "High-Rep Engine Strong",
        title: `${metrics.weekPushups} pushups already this week`,
        body: "Great metabolic chest volume! To keep building thick upper pecs without stalling, elevate your hands on your PowerBlock handles for a deeper chest stretch or do 2 sets as Feet-Elevated Decline Pushups.",
        actionEx: "decline_pushup",
      });
    } else if (liftSets === 0) {
      tips.push({
        tone: "sky",
        tag: "Next Session Focus",
        title: "Don't skip Wednesday's Lift-a-Person Lower & Carry day",
        body: "Upper-body pushups build aesthetics, while Bulgarian Split Squats + RDLs + Cradle Carries build the raw hip and core torque to pick someone up effortlessly.",
        actionEx: "db_bulgarian_split",
      });
    }

    return tips.slice(0, 4);
  }

  let selectedChartExId = "db_lat_row";

  function renderSmartProgress(hostEl, state, metrics, Prog, displayWeight, onJumpToEx, onUpdateMeasurements) {
    if (!hostEl) return;
    const goal = Math.max(45, Number(state.liftPersonGoalKg) || 75);
    const liftPct = Math.min(100, Math.round((metrics.liftEstKg / goal) * 100));
    const ms = state.measurements;
    const ratio = ms.waistCm > 0 ? (ms.shouldersCm / ms.waistCm).toFixed(2) : "1.45";
    const ratioPct = Math.min(100, Math.round((Number(ratio) / 1.618) * 100));

    const historyAll = [
      ...(state.weeklyHistory || []).slice(-7),
      {
        weekNumber: state.weekNumber,
        date: "Now",
        daysDone: metrics.daysDone,
        totalPushups: metrics.weekPushups,
        totalVolumeKg: metrics.weekVolumeKg,
        liftEstKg: metrics.liftEstKg,
      },
    ];

    const volPts = historyAll.map((w) => ({ label: `W${w.weekNumber}`, val: Math.round(w.totalVolumeKg || 0) }));
    const puPts = historyAll.map((w) => ({ label: `W${w.weekNumber}`, val: Math.round(w.totalPushups || 0) }));
    const liftPts = historyAll.map((w) => ({ label: `W${w.weekNumber}`, val: Math.round(w.liftEstKg || 40) }));

    // Per-exercise session history
    const exHist = (state.exerciseHistory && state.exerciseHistory[selectedChartExId]) || [];
    const exPts = exHist.slice(-8).map((pt, i) => ({
      label: pt.date ? pt.date.slice(5) : `S${i + 1}`,
      val: state.unit === "lb" ? Math.round((pt.weightKg || 0) * 2.20462) : +(pt.weightKg || 0).toFixed(1),
    }));
    const insights = buildCoachingInsights(state, metrics, Prog);

    hostEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:8px;">
        <div>
          <div class="muted" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;">Auto-Tracked Progress &amp; Smart Coaching</div>
          <h1 style="font-size:22px;margin-top:2px;">Progress Charts, Weak Links &amp; Lift-a-Person Power</h1>
        </div>
        <span class="badge good">Auto-Saved · Auto-Resets Every Monday (${esc(state.activeWeekKey || getIsoWeekKey())})</span>
      </div>

      <div class="kpi-grid">
        <div class="kpi-tile">
          <div class="kpi-k">This Week's Split</div>
          <div class="kpi-v" style="color:var(--green);">${metrics.daysDone} / ${metrics.targetDays}</div>
          <div class="muted" style="font-size:11px;">Week ${state.weekNumber} · ${metrics.setsCompleted} sets done</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-k">Weekly Pushups</div>
          <div class="kpi-v" style="color:var(--sky);">${metrics.weekPushups}</div>
          <div style="margin-top:4px;">${deltaBadge(puPts)}</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-k">PowerBlock Tonnage</div>
          <div class="kpi-v">${metrics.weekVolumeKg.toLocaleString()} kg</div>
          <div style="margin-top:4px;">${deltaBadge(volPts)}</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-k">V-Taper Ratio</div>
          <div class="kpi-v" style="color:var(--violet);">${ratio}</div>
          <div class="muted" style="font-size:11px;">Golden Target: 1.62 (${ratioPct}%)</div>
        </div>
      </div>

      <!-- Smart Performance Coach -->
      <div class="card">
        <div class="card-head">
          <div>
            <h2>What To Work On &amp; How To Perform Better</h2>
            <div class="muted" style="font-size:12px;">Live diagnostic from your logged sets, pushup volume, and PowerBlock PRs.</div>
          </div>
          <span class="badge accent">Coach Engine</span>
        </div>
        <div class="coach-tips-grid">
          ${insights
            .map(
              (t) => `
            <div class="coach-tip-card tone-${t.tone}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <span class="badge ${t.tone === "rose" ? "rose" : t.tone === "good" ? "good" : t.tone === "amber" ? "amber" : "sky"}">${esc(t.tag)}</span>
                ${t.actionEx ? `<button class="btn xs ghost" data-jump-ex="${esc(t.actionEx)}">Open Form -&gt;</button>` : ""}
              </div>
              <strong style="font-size:13px;margin-top:4px;">${esc(t.title)}</strong>
              <p class="muted" style="font-size:12px;">${esc(t.body)}</p>
            </div>`
            )
            .join("")}
        </div>
      </div>

      <!-- Interactive Progress Charts (Up / Down Trends) -->
      <div class="two-col">
        <div class="card">
          <div class="card-head">
            <h2>Weekly PowerBlock Tonnage (kg)</h2>
            ${deltaBadge(volPts)}
          </div>
          ${renderLineChartSvg(volPts, "#5865f2")}
        </div>

        <div class="card">
          <div class="card-head">
            <h2>Weekly Pushup Volume Trend</h2>
            ${deltaBadge(puPts)}
          </div>
          ${renderLineChartSvg(puPts, "#38bdf8")}
        </div>
      </div>

      <div class="two-col">
        <div class="card">
          <div class="card-head">
            <h2>Lift-a-Person Strength Curve (kg)</h2>
            ${deltaBadge(liftPts, " kg")}
          </div>
          ${renderLineChartSvg(liftPts, "#23a55a", "kg")}
        </div>

        <div class="card">
          <div class="card-head">
            <h2>Per-Exercise Weight Progression</h2>
            <select class="select sm" id="chart-ex-select" style="width:auto;max-width:210px;">
              ${Prog.EXERCISES.filter((e) => !e.isBodyweight)
                .map((e) => `<option value="${e.id}" ${e.id === selectedChartExId ? "selected" : ""}>${esc(e.name)}</option>`)
                .join("")}
            </select>
          </div>
          ${
            exPts.length
              ? renderLineChartSvg(exPts, "#a78bfa", state.unit)
              : `<div class="muted" style="padding:26px 12px;text-align:center;font-size:12px;">Complete sets of <strong>${esc(Prog.getExercise(selectedChartExId).name)}</strong> in Weekly Split to track its exact weight progression curve here.</div>`
          }
        </div>
      </div>

      <!-- Lift-a-Person Functional Readiness Milestones -->
      <div class="card">
        <div class="card-head">
          <div>
            <h2>Lift-a-Person Carry Milestones</h2>
            <div class="muted" style="font-size:12px;">Estimated safe cradle-lift capacity from Bulgarian Split Squat, RDL, Goblet Squat, Cradle Carry, and Farmer's Walk.</div>
          </div>
          <span class="badge good mono" style="font-size:12.5px;">Est. ${metrics.liftEstKg} kg (${Math.round(metrics.liftEstKg * 2.205)} lb) / ${goal} kg Goal</span>
        </div>
        <div class="progress-track" style="height:10px;"><div class="progress-fill" style="width:${liftPct}%"></div></div>
        <div class="milestone-row">
          ${[
            [45, "Foundation Carry", "Solid core & hinge base"],
            [60, "Compact Adult", "Smooth scoop & hold"],
            [75, "Average Adult", "Effortless cradle carry"],
            [90, "Strongman Home", "Carry anyone cleanly"],
          ]
            .map(
              ([kg, title, sub]) => `
            <div class="milestone ${metrics.liftEstKg >= kg ? "hit" : ""}">
              <div style="display:flex;justify-content:space-between;font-weight:700;">
                <span>${kg} kg</span>
                <span>${metrics.liftEstKg >= kg ? "Unlocked ✓" : "Locked"}</span>
              </div>
              <div style="font-weight:600;margin-top:2px;">${title}</div>
              <div class="muted" style="font-size:10.5px;">${sub}</div>
            </div>`
            )
            .join("")}
        </div>
      </div>

      <!-- V-Taper Measurements + Measurement Ratio History Chart -->
      <div class="two-col">
        <div class="card">
          <div class="card-head">
            <h2>V-Taper Body Ratio Tracker</h2>
            <div style="display:flex;gap:6px;align-items:center;">
              <span class="badge accent">${ratioPct}% of 1.618 Ratio</span>
              <button class="btn xs primary" id="btn-log-measure">Log Snapshot</button>
            </div>
          </div>
          <div class="measure-grid">
            <label class="muted" style="font-size:11px;">Shoulders (cm)<input class="input sm" type="number" step="0.5" data-meas="shouldersCm" value="${ms.shouldersCm}" style="margin-top:3px;"/></label>
            <label class="muted" style="font-size:11px;">Waist (cm)<input class="input sm" type="number" step="0.5" data-meas="waistCm" value="${ms.waistCm}" style="margin-top:3px;"/></label>
            <label class="muted" style="font-size:11px;">Chest (cm)<input class="input sm" type="number" step="0.5" data-meas="chestCm" value="${ms.chestCm}" style="margin-top:3px;"/></label>
            <label class="muted" style="font-size:11px;">Weight (kg)<input class="input sm" type="number" step="0.5" data-meas="bodyweightKg" value="${ms.bodyweightKg}" style="margin-top:3px;"/></label>
          </div>
          ${(() => {
            const mh = (state.measurementHistory || []).slice(-8);
            const rPts = mh.map((x) => ({ label: (x.date || "").slice(5), val: Number(x.ratio) || 1.4 }));
            return rPts.length
              ? `<div style="margin-top:6px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                    <span class="muted" style="font-size:11px;">V-Taper Ratio History (Target 1.62)</span>
                    ${deltaBadge(rPts)}
                  </div>
                  ${renderLineChartSvg(rPts, "#a78bfa")}
                </div>`
              : `<div class="muted" style="font-size:11.5px;">Click <strong>Log Snapshot</strong> weekly to chart your Shoulders-to-Waist V-Taper ratio over time.</div>`;
          })()}
        </div>

        <div class="card">
          <div class="card-head">
            <h2>Archived Weekly History</h2>
            <span class="muted" style="font-size:11px;">Auto-archived every Monday</span>
          </div>
          ${
            (state.weeklyHistory || []).length
              ? `<div style="display:flex;flex-direction:column;gap:6px;max-height:240px;overflow-y:auto;">
                  ${state.weeklyHistory
                    .slice()
                    .reverse()
                    .map(
                      (w) => `
                    <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 9px;background:var(--bg-deep);border:1px solid var(--border);border-radius:6px;font-size:11.5px;">
                      <strong>W${w.weekNumber} <span class="muted">(${esc(w.date)})</span></strong>
                      <span class="mono">${w.daysDone}/5d · ${w.totalPushups} pu · ${w.totalVolumeKg.toLocaleString()} kg</span>
                    </div>`
                    )
                    .join("")}
                </div>`
              : `<div class="muted" style="font-size:12px;">Your completed weeks archive automatically every Monday (or when clicking Reset Week).</div>`
          }
        </div>
      </div>
    `;

    hostEl.querySelector("#chart-ex-select")?.addEventListener("change", (e) => {
      selectedChartExId = e.target.value;
      renderSmartProgress(hostEl, state, metrics, Prog, displayWeight, onJumpToEx, onUpdateMeasurements);
    });
    hostEl.querySelectorAll("[data-jump-ex]").forEach((btn) => {
      btn.onclick = () => onJumpToEx && onJumpToEx(btn.dataset.jumpEx);
    });
    hostEl.querySelectorAll("[data-meas]").forEach((inp) => {
      inp.onchange = () => onUpdateMeasurements && onUpdateMeasurements(inp.dataset.meas, Number(inp.value), false);
    });
    hostEl.querySelector("#btn-log-measure")?.addEventListener("click", () => {
      if (onUpdateMeasurements) onUpdateMeasurements("__snapshot__", 0, true);
    });
  }

  /* =====================================================================
     4. DAILY MEAL PLAN HELPER (HALAL + ULTRA-BUDGET) + LIVE STORE DEALS
     ===================================================================== */
  const MEAL_SLOTS = {
    breakfast: [
      {
        id: "b_kwark",
        name: "Magere Kwark / Skyr + Oats + Banana + Peanut Butter",
        halal: true,
        budget: true,
        kcal: 540,
        protein: 46,
        carbs: 64,
        fat: 11,
        costEur: 1.45,
        keywords: ["kwark", "skyr", "havermout", "banaan", "pindakaas"],
        shopping: [
          { name: "Magere Kwark / Skyr", qty: 350, unit: "g", kw: ["kwark", "skyr"] },
          { name: "Havermout (Oats)", qty: 60, unit: "g", kw: ["havermout", "haver"] },
          { name: "Bananas", qty: 1, unit: "pcs", kw: ["banaan", "bananen"] },
          { name: "100% Peanut Butter", qty: 15, unit: "g", kw: ["pindakaas"] },
        ],
        ingredients: "350g Magere Kwark or Skyr, 60g Havermout (oats), 1 banana, 15g 100% peanut butter, cinnamon.",
      },
      {
        id: "b_eggs",
        name: "4-Egg High-Protein Omelette + Wholegrain Toast",
        halal: true,
        budget: true,
        kcal: 510,
        protein: 36,
        carbs: 42,
        fat: 21,
        costEur: 1.55,
        keywords: ["eieren", "scharrelei", "brood", "volkoren", "spinazie"],
        shopping: [
          { name: "Eggs (Scharreleieren)", qty: 4, unit: "pcs", kw: ["eieren", "scharrelei"] },
          { name: "Wholegrain Bread", qty: 2, unit: "slices", kw: ["brood", "volkoren"] },
          { name: "Fresh Spinach", qty: 60, unit: "g", kw: ["spinazie"] },
        ],
        ingredients: "4 large eggs (2 whole + 2 whites if cutting), 2 slices wholegrain bread, handful spinach, tomatoes.",
      },
      {
        id: "b_overnight",
        name: "Overnight Protein Oats + Berries (Zero Cook)",
        halal: true,
        budget: true,
        kcal: 560,
        protein: 42,
        carbs: 70,
        fat: 10,
        costEur: 1.65,
        keywords: ["havermout", "yoghurt", "melk", "bessen", "whey"],
        shopping: [
          { name: "Havermout (Oats)", qty: 80, unit: "g", kw: ["havermout", "haver"] },
          { name: "Milk / Soy Milk", qty: 250, unit: "ml", kw: ["melk", "sojadrink"] },
          { name: "Frozen Berries", qty: 75, unit: "g", kw: ["bessen", "framboos", "aardbei"] },
        ],
        ingredients: "80g oats, 250ml milk/soy milk, 1 scoop halal whey or 200g Greek yogurt, frozen berries.",
      },
    ],
    lunch: [
      {
        id: "l_chicken_rice",
        name: "Halal Kipfilet / Chicken Thighs + Basmati Rice + Broccoli",
        halal: true,
        budget: true,
        kcal: 640,
        protein: 52,
        carbs: 74,
        fat: 13,
        costEur: 2.35,
        keywords: ["kipfilet", "kip", "rijst", "basmati", "broccoli"],
        shopping: [
          { name: "Halal Chicken Breast / Thighs", qty: 200, unit: "g", kw: ["kipfilet", "kipdij", "kip "] },
          { name: "Basmati Rice", qty: 100, unit: "g", kw: ["rijst", "basmati"] },
          { name: "Broccoli", qty: 150, unit: "g", kw: ["broccoli"] },
        ],
        ingredients: "200g halal chicken breast or thighs (check Dirk/Lidl/Halal Slagerij deals!), 100g dry basmati rice, 150g broccoli, garlic + paprika.",
      },
      {
        id: "l_tuna_wraps",
        name: "Double Tuna & Cottage Cheese Wholegrain Wraps",
        halal: true,
        budget: true,
        kcal: 590,
        protein: 54,
        carbs: 56,
        fat: 14,
        costEur: 2.15,
        keywords: ["tonijn", "wrap", "huttenkase", "cottage", "komkommer"],
        shopping: [
          { name: "Canned Tuna in Water", qty: 1, unit: "can", kw: ["tonijn"] },
          { name: "Huttenkase / Cottage Cheese", qty: 120, unit: "g", kw: ["huttenkase", "hüttenkäse", "cottage"] },
          { name: "Wholegrain Wraps", qty: 2, unit: "pcs", kw: ["wrap"] },
        ],
        ingredients: "1 can tuna in water (130g drained), 120g huttenkase/cottage cheese, 2 wholegrain wraps, cucumber, lettuce, sriracha.",
      },
      {
        id: "l_lentil_egg",
        name: "Ultra-Cheap Spiced Red Lentil & Egg Power Bowl",
        halal: true,
        budget: true,
        kcal: 580,
        protein: 38,
        carbs: 76,
        fat: 12,
        costEur: 1.35,
        keywords: ["linzen", "eieren", "rijst", "tomaat", "spinazie"],
        shopping: [
          { name: "Red Lentils (Dry)", qty: 120, unit: "g", kw: ["linzen"] },
          { name: "Eggs (Scharreleieren)", qty: 2, unit: "pcs", kw: ["eieren", "scharrelei"] },
          { name: "Diced Tomatoes", qty: 150, unit: "g", kw: ["tomaat"] },
        ],
        ingredients: "120g red lentils (dry), 2 boiled eggs, diced tomatoes, cumin, turmeric, spinach.",
      },
    ],
    snack: [
      {
        id: "s_kwark_pot",
        name: "500g Magere Kwark + Frozen Berries (Dutch Cheat Code)",
        halal: true,
        budget: true,
        kcal: 310,
        protein: 44,
        carbs: 28,
        fat: 1,
        costEur: 1.15,
        keywords: ["kwark", "skyr", "bessen", "framboos", "aardbei"],
        shopping: [
          { name: "Magere Kwark / Skyr", qty: 500, unit: "g", kw: ["kwark", "skyr"] },
          { name: "Frozen Berries", qty: 60, unit: "g", kw: ["bessen", "framboos", "aardbei"] },
        ],
        ingredients: "500g Dutch Magere Kwark (44g protein for ~EUR 1.09 at Dirk/Lidl/Aldi/Vomar!) + handful berries or zero-cal syrup.",
      },
      {
        id: "s_shake",
        name: "Post-Workout Banana Oat Protein Shake",
        halal: true,
        budget: true,
        kcal: 380,
        protein: 34,
        carbs: 48,
        fat: 6,
        costEur: 1.30,
        keywords: ["melk", "banaan", "havermout", "whey", "pindakaas"],
        shopping: [
          { name: "Milk / Soy Milk", qty: 300, unit: "ml", kw: ["melk", "sojadrink"] },
          { name: "Bananas", qty: 1, unit: "pcs", kw: ["banaan", "bananen"] },
          { name: "Havermout (Oats)", qty: 30, unit: "g", kw: ["havermout"] },
        ],
        ingredients: "300ml milk, 1 banana, 30g oats, 1 scoop whey (or 250g Skyr).",
      },
      {
        id: "s_nuts_eggs",
        name: "3 Boiled Eggs + Apple + Handful Unsalted Nuts",
        halal: true,
        budget: true,
        kcal: 360,
        protein: 24,
        carbs: 24,
        fat: 19,
        costEur: 1.25,
        keywords: ["eieren", "appel", "amandel", "notenmix", "walnoten"],
        shopping: [
          { name: "Eggs (Scharreleieren)", qty: 3, unit: "pcs", kw: ["eieren", "scharrelei"] },
          { name: "Apples", qty: 1, unit: "pcs", kw: ["appel"] },
          { name: "Unsalted Nuts", qty: 25, unit: "g", kw: ["amandel", "notenmix", "walnoten"] },
        ],
        ingredients: "3 boiled eggs, 1 crisp apple, 25g unsalted almonds or walnuts.",
      },
    ],
    dinner: [
      {
        id: "d_beef_potato",
        name: "Halal Lean Beef (Rundergehakt) + Sweet Potato + Green Beans",
        halal: true,
        budget: true,
        kcal: 680,
        protein: 48,
        carbs: 68,
        fat: 20,
        costEur: 2.65,
        keywords: ["runder", "gehakt", "aardappel", "zoete aardappel", "sperziebonen"],
        shopping: [
          { name: "Halal Lean Beef Mince", qty: 200, unit: "g", kw: ["runder", "gehakt", "tartaar"] },
          { name: "Sweet Potatoes / Potatoes", qty: 300, unit: "g", kw: ["aardappel", "zoete aardappel"] },
          { name: "Green Beans", qty: 200, unit: "g", kw: ["sperziebonen"] },
        ],
        ingredients: "200g lean halal beef mince (tartaar / mager rundergehakt), 300g potatoes or sweet potatoes, 200g green beans, herbs.",
      },
      {
        id: "d_salmon_rice",
        name: "Pan-Seared Salmon / Mackerel + Rice + Stir-Fry Veg",
        halal: true,
        budget: false,
        kcal: 690,
        protein: 46,
        carbs: 66,
        fat: 24,
        costEur: 3.40,
        keywords: ["zalm", "makreel", "rijst", "roerbak", "groentemix"],
        shopping: [
          { name: "Salmon / Mackerel Fillet", qty: 180, unit: "g", kw: ["zalm", "makreel"] },
          { name: "Basmati Rice", qty: 90, unit: "g", kw: ["rijst", "basmati"] },
          { name: "Wok Stir-Fry Veg Mix", qty: 250, unit: "g", kw: ["roerbak", "groentemix"] },
        ],
        ingredients: "180g salmon or budget smoked mackerel fillet, 90g rice, 250g wok stir-fry vegetables, soy sauce (halal/alcohol-free).",
      },
      {
        id: "d_chicken_pasta",
        name: "High-Protein Halal Chicken Pasta (Wholegrain + Tomato Sauce)",
        halal: true,
        budget: true,
        kcal: 670,
        protein: 52,
        carbs: 82,
        fat: 12,
        costEur: 2.25,
        keywords: ["kipfilet", "kip", "pasta", "volkoren", "tomaat"],
        shopping: [
          { name: "Halal Chicken Breast / Thighs", qty: 200, unit: "g", kw: ["kipfilet", "kipdij", "kip "] },
          { name: "Wholegrain Pasta", qty: 100, unit: "g", kw: ["pasta", "volkoren"] },
          { name: "Passata / Tomatoes", qty: 150, unit: "g", kw: ["tomaat"] },
        ],
        ingredients: "200g halal chicken breast, 100g dry wholegrain pasta, passata tomato sauce, garlic, bell pepper.",
      },
    ],
  };

  function buildWeeklyShoppingList(chosenMeals, deals, halalOnly) {
    const map = new Map();
    for (const { meal } of chosenMeals) {
      for (const s of meal.shopping || []) {
        const key = `${s.name}|${s.unit}`;
        if (!map.has(key)) {
          map.set(key, { key, name: s.name, qty: 0, unit: s.unit, kw: s.kw || [] });
        }
        map.get(key).qty += s.qty * 7;
      }
    }
    const items = Array.from(map.values()).map((it) => {
      let dispQty = `${it.qty} ${it.unit}`;
      if (it.unit === "g" && it.qty >= 1000) dispQty = `${+(it.qty / 1000).toFixed(2)} kg`;
      if (it.unit === "ml" && it.qty >= 1000) dispQty = `${+(it.qty / 1000).toFixed(2)} L`;
      // Find matching live deal this week
      const liveDeal = (deals || []).find((d) => {
        if (halalOnly && !d.halal_safe) return false;
        const tl = (d.title || "").toLowerCase();
        return it.kw.some((k) => tl.includes(k));
      });
      return { ...it, dispQty, liveDeal: liveDeal || null };
    });
    return items.sort((a, b) => Number(Boolean(b.liveDeal)) - Number(Boolean(a.liveDeal)));
  }

  const NL_STORE_PORTALS = [
    ["Dirk Deals", "https://www.dirk.nl/aanbiedingen"],
    ["AH Bonus", "https://www.ah.nl/bonus"],
    ["Lidl NL", "https://www.lidl.nl/c/aanbiedingen/a10008785"],
    ["Jumbo Deals", "https://www.jumbo.com/aanbiedingen"],
    ["Vomar Deals", "https://www.vomar.nl/aanbiedingen"],
    ["ALDI NL", "https://www.aldi.nl/aanbiedingen.html"],
    ["Plus Deals", "https://www.plus.nl/aanbiedingen"],
  ];

  let dealsCache = null;
  let dealsLoading = false;
  let storesCache = null;
  let storesLoading = false;
  let dealCatFilter = "All";
  let dealStoreFilter = "All";
  let dealSearch = "";

  function calcNutritionTargets(state) {
    const bw = Math.max(45, Number(state.measurements?.bodyweightKg) || 74);
    const goal = state.nutrition?.goal || "recomp";
    const maint = Math.round(bw * 32.5);
    const kcal = goal === "bulk" ? maint + 260 : goal === "cut" ? maint - 300 : maint - 80;
    const protein = Math.round(bw * (goal === "cut" ? 2.1 : 1.95));
    const fat = Math.round((kcal * 0.24) / 9);
    const carbs = Math.max(120, Math.round((kcal - protein * 4 - fat * 9) / 4));
    return { kcal, protein, carbs, fat, bw, goal };
  }

  function renderNutritionView({ hostEl, state, invoke, isTauri, onPersist, onOpenUrl, onToast }) {
    if (!hostEl) return;
    if (!state.nutrition) {
      state.nutrition = {
        goal: "recomp", // "recomp" | "bulk" | "cut"
        halalOnly: true,
        budgetOnly: true,
        cityQuery: "Haarlem, Netherlands",
        mealIdx: { breakfast: 0, lunch: 0, snack: 0, dinner: 0 },
        eatenToday: {},
        eatenDate: new Date().toISOString().slice(0, 10),
      };
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    if (state.nutrition.eatenDate !== todayIso) {
      state.nutrition.eatenDate = todayIso;
      state.nutrition.eatenToday = {};
    }

    const n = state.nutrition;
    const targets = calcNutritionTargets(state);

    const slotOrder = [
      ["breakfast", "Breakfast"],
      ["lunch", "Lunch"],
      ["snack", "V-Taper Protein Boost"],
      ["dinner", "Dinner"],
    ];

    const chosenMeals = slotOrder.map(([key, label]) => {
      const pool = MEAL_SLOTS[key];
      const idx = (Number(n.mealIdx?.[key]) || 0) % pool.length;
      return { key, label, meal: pool[idx] };
    });

    const planKcal = chosenMeals.reduce((s, m) => s + m.meal.kcal, 0);
    const planPro = chosenMeals.reduce((s, m) => s + m.meal.protein, 0);
    const planCost = chosenMeals.reduce((s, m) => s + m.meal.costEur, 0);
    const eatenPro = chosenMeals.reduce((s, m) => s + (n.eatenToday?.[m.key] ? m.meal.protein : 0), 0);
    const eatenKcal = chosenMeals.reduce((s, m) => s + (n.eatenToday?.[m.key] ? m.meal.kcal : 0), 0);
    const proPct = Math.min(100, Math.round((eatenPro / Math.max(1, targets.protein)) * 100));

    // Match live weekly deals against meal plan keywords & Halal filter
    const planKeywords = new Set(chosenMeals.flatMap((m) => m.meal.keywords || []));
    const rawDeals = (dealsCache && Array.isArray(dealsCache.deals)) ? dealsCache.deals : [];
    const filteredDeals = rawDeals.filter((d) => {
      if (n.halalOnly && !d.halal_safe) return false;
      if (dealCatFilter !== "All" && d.category !== dealCatFilter) return false;
      if (dealStoreFilter !== "All" && d.store !== dealStoreFilter) return false;
      if (dealSearch) {
        const hay = `${d.title} ${d.store} ${d.category}`.toLowerCase();
        if (!hay.includes(dealSearch.toLowerCase())) return false;
      }
      return true;
    });

    const isMealMatch = (deal) => {
      const t = (deal.title || "").toLowerCase();
      for (const kw of planKeywords) {
        if (t.includes(kw)) return true;
      }
      return false;
    };
    const sortedDeals = filteredDeals.slice().sort((a, b) => Number(isMealMatch(b)) - Number(isMealMatch(a)));
    const shoppingList = buildWeeklyShoppingList(chosenMeals, rawDeals, n.halalOnly);
    if (!n.shopChecked) n.shopChecked = {};
    const shopDoneCount = shoppingList.filter((s) => n.shopChecked[s.key]).length;

    hostEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:10px;">
        <div>
          <div class="muted" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;">Halal &amp; Budget Fuel + Live Supermarket Discounts</div>
          <h1 style="font-size:22px;margin-top:2px;">Daily Meal Plan &amp; Nearby Store Deals</h1>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <div class="segmented" id="nut-goal-switch">
            <button class="seg-btn ${n.goal === "cut" ? "active" : ""}" data-ngoal="cut">Lean Cut</button>
            <button class="seg-btn ${n.goal === "recomp" ? "active" : ""}" data-ngoal="recomp">V-Taper Recomp</button>
            <button class="seg-btn ${n.goal === "bulk" ? "active" : ""}" data-ngoal="bulk">Lean Bulk</button>
          </div>
          <button class="btn sm ${n.halalOnly ? "good" : "ghost"}" id="btn-nut-halal">${n.halalOnly ? "Halal Only: ON ✓" : "Halal Only: OFF"}</button>
        </div>
      </div>

      <!-- Daily Macro Targets & Today's Eaten Progress -->
      <div class="kpi-grid">
        <div class="kpi-tile">
          <div class="kpi-k">Daily Protein Goal (${targets.bw} kg)</div>
          <div class="kpi-v" style="color:var(--green);">${eatenPro} / ${targets.protein}g</div>
          <div class="progress-track" style="margin-top:6px;"><div class="progress-fill" style="width:${proPct}%"></div></div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-k">Daily Calories Target</div>
          <div class="kpi-v" style="color:var(--sky);">${eatenKcal} / ${targets.kcal}</div>
          <div class="muted" style="font-size:11px;">Plan total: ${planKcal} kcal · ${planPro}g P</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-k">Est. Daily Grocery Cost</div>
          <div class="kpi-v" style="color:var(--amber);">EUR ${planCost.toFixed(2)}</div>
          <div class="muted" style="font-size:11px;">~EUR ${(planCost * 7).toFixed(0)}/wk (NL discount prices)</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-k">Macro Split</div>
          <div class="kpi-v" style="font-size:17px;">${targets.protein}P / ${targets.carbs}C / ${targets.fat}F</div>
          <div class="muted" style="font-size:11px;">Tap meals below as you eat</div>
        </div>
      </div>

      <!-- Daily 4-Meal Blueprint -->
      <div class="card">
        <div class="card-head">
          <div>
            <h2>What To Eat Today (${n.halalOnly ? "100% Halal · High-Protein &amp; Cheap" : "High-Protein &amp; Budget"})</h2>
            <div class="muted" style="font-size:12px;">Click Swap on any meal for instant variety, or check it off as you eat to track daily protein.</div>
          </div>
          <span class="badge good">EUR ${planCost.toFixed(2)} / day · ${planPro}g Protein</span>
        </div>
        <div class="meal-grid">
          ${chosenMeals
            .map(({ key, label, meal }) => {
              const eaten = Boolean(n.eatenToday?.[key]);
              return `
              <div class="meal-card ${eaten ? "done" : ""}">
                <div class="meal-photo-wrap">
                  <img class="meal-photo" src="/meals/${esc(meal.id)}.jpg" alt="${esc(meal.name)}" loading="lazy" onerror="this.style.display='none';" />
                  <div class="meal-photo-overlay">
                    <div style="display:flex;gap:5px;align-items:center;">
                      <span class="badge accent">${label}</span>
                      ${meal.halal ? '<span class="badge good">Halal</span>' : ""}
                      <span class="badge">~EUR ${meal.costEur.toFixed(2)}</span>
                    </div>
                    <div style="display:flex;gap:5px;">
                      <button class="btn xs ghost" style="background:rgba(8,9,11,0.78);" data-swap-meal="${key}">Swap</button>
                      <button class="btn xs ${eaten ? "good" : "primary"}" data-eat-meal="${key}">${eaten ? "Eaten ✓" : "Log"}</button>
                    </div>
                  </div>
                </div>
                <strong style="font-size:13.5px;margin-top:4px;">${esc(meal.name)}</strong>
                <div class="mono" style="font-size:11.5px;color:var(--sky);">${meal.kcal} kcal · ${meal.protein}g P · ${meal.carbs}g C · ${meal.fat}g F</div>
                <div class="muted" style="font-size:11.5px;">${esc(meal.ingredients)}</div>
              </div>`;
            })
            .join("")}
        </div>
      </div>

      <!-- Auto-Generated 7-Day Shopping List (Matched with This Week's Live Store Discounts!) -->
      <div class="card">
        <div class="card-head">
          <div>
            <h2>Auto-Generated 7-Day Grocery List (${shopDoneCount} / ${shoppingList.length} in cart)</h2>
            <div class="muted" style="font-size:12px;">Auto-calculated from your 4 daily meals above and cross-checked against this week's live supermarket discounts.</div>
          </div>
          <div style="display:flex;gap:6px;">
            <button class="btn xs ghost" id="btn-shop-copy">Copy List</button>
            <button class="btn xs ghost" id="btn-shop-clear">Uncheck All</button>
          </div>
        </div>
        <div class="shop-grid">
          ${shoppingList
            .map((s) => {
              const chk = Boolean(n.shopChecked[s.key]);
              return `
              <label class="shop-row ${chk ? "done" : ""} ${s.liveDeal ? "on-sale" : ""}">
                <input type="checkbox" data-shop-chk="${esc(s.key)}" ${chk ? "checked" : ""} />
                <div style="flex:1;min-width:0;">
                  <div style="display:flex;justify-content:space-between;gap:6px;align-items:center;">
                    <strong style="font-size:12.5px;${chk ? "text-decoration:line-through;opacity:0.6;" : ""}">${esc(s.name)}</strong>
                    <span class="mono" style="font-size:12px;color:var(--sky);font-weight:700;">${esc(s.dispQty)}</span>
                  </div>
                  ${
                    s.liveDeal
                      ? `<div style="margin-top:3px;font-size:11px;color:var(--green);">On sale: <strong>${esc(s.liveDeal.store)}</strong> - ${esc(s.liveDeal.title)} (${esc(s.liveDeal.price_label)} ${esc(s.liveDeal.promo_badge)})</div>`
                      : `<div class="muted" style="font-size:10.5px;">Best everyday price: Dirk / Lidl / Aldi / Halal Slagerij</div>`
                  }
                </div>
              </label>`;
            })
            .join("")}
        </div>
      </div>

      <!-- Live Weekly Supermarket Discounts (NL + Quick Links) -->
      <div class="card">
        <div class="card-head">
          <div>
            <h2>This Week's High-Protein &amp; Cheap Supermarket Discounts</h2>
            <div class="muted" style="font-size:12px;">${
              dealsCache
                ? `${sortedDeals.length} live fitness deals from ${(dealsCache.stores_live || []).join(", ")}${n.halalOnly ? " (pork & alcohol filtered out)" : ""}. Items matching your meal plan are pinned to the top.`
                : "Click Refresh Live Deals to scan this week's Dirk, Albert Heijn Bonus, and ALDI discounts."
            }</div>
          </div>
          <button class="btn sm primary" id="btn-deals-refresh" ${dealsLoading ? "disabled" : ""}>${dealsLoading ? "Scanning Stores..." : "Refresh Live Deals"}</button>
        </div>

        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <span class="muted" style="font-size:11px;">Direct Weekly Flyers:</span>
          ${NL_STORE_PORTALS.map(([nm, u]) => `<button class="btn xs ghost" data-ext-url="${esc(u)}">${esc(nm)}</button>`).join("")}
        </div>

        <div style="display:grid;grid-template-columns:1.5fr 1fr 1fr;gap:8px;">
          <input id="deal-search-in" class="input sm" type="text" autocomplete="off" value="${esc(dealSearch)}" placeholder="Filter kipfilet, kwark, skyr, eieren, tonijn, zalm, rijst..." />
          <select id="deal-cat-sel" class="select sm">
            ${["All", "Protein", "Dairy & Eggs", "Carbs & Grains", "Fruit & Veg", "Healthy Fats"]
              .map((c) => `<option value="${c}" ${dealCatFilter === c ? "selected" : ""}>${c === "All" ? "All Fitness Categories" : c}</option>`)
              .join("")}
          </select>
          <select id="deal-store-sel" class="select sm">
            ${["All", "Dirk", "Albert Heijn", "ALDI"]
              .map((s) => `<option value="${s}" ${dealStoreFilter === s ? "selected" : ""}>${s === "All" ? "All Live Stores" : s}</option>`)
              .join("")}
          </select>
        </div>

        <div class="deals-grid">
          ${
            dealsLoading
              ? `<div class="muted" style="padding:14px;">Fetching live weekly discounts from Dirk, Albert Heijn, and ALDI...</div>`
              : sortedDeals.length
              ? sortedDeals
                  .slice(0, 36)
                  .map((d) => {
                    const match = isMealMatch(d);
                    return `
                    <div class="deal-tile ${match ? "match" : ""}">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                        <div style="display:flex;gap:4px;flex-wrap:wrap;">
                          <span class="badge accent">${esc(d.store)}</span>
                          <span class="badge">${esc(d.category)}</span>
                          ${match ? '<span class="badge good">Meal Plan Match</span>' : ""}
                        </div>
                        <span class="badge sky mono">${esc(d.promo_badge)}</span>
                      </div>
                      <div style="font-weight:700;font-size:12.5px;margin-top:4px;">${esc(d.title)}</div>
                      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:6px;">
                        <div>
                          <strong class="mono" style="color:var(--green);font-size:13.5px;">${esc(d.price_label)}</strong>
                          ${d.old_price_label ? `<span class="muted mono" style="font-size:11px;text-decoration:line-through;margin-left:5px;">${esc(d.old_price_label)}</span>` : ""}
                          ${d.unit_size ? `<span class="muted" style="font-size:11px;margin-left:5px;">${esc(d.unit_size)}</span>` : ""}
                        </div>
                        <button class="btn xs ghost" data-ext-url="${esc(d.url)}">Open</button>
                      </div>
                    </div>`;
                  })
                  .join("")
              : `<div class="muted" style="padding:14px;">No deals loaded yet or none match the current filter. Press Refresh Live Deals above.</div>`
          }
        </div>
      </div>

      <!-- Nearby Supermarkets & Halal Butchers (Worldwide via OpenStreetMap!) -->
      <div class="card">
        <div class="card-head">
          <div>
            <h2>Find Nearby Supermarkets &amp; Halal Butchers (Worldwide)</h2>
            <div class="muted" style="font-size:12px;">Enter any city or postcode in the Netherlands or anywhere worldwide to find the closest Albert Heijn, Lidl, Dirk, Vomar, Jumbo, Aldi, and Halal Slagerij.</div>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <input id="store-city-in" class="input" style="flex:1;min-width:220px;" type="text" value="${esc(n.cityQuery || "")}" placeholder="e.g. Haarlem, Amsterdam, Rotterdam, Utrecht, Berlin, London, New York..." />
          <button class="btn primary" id="btn-find-stores" ${storesLoading ? "disabled" : ""}>${storesLoading ? "Searching..." : "Find Nearby Stores"}</button>
        </div>
        ${
          storesCache && storesCache.stores
            ? `
            <div class="muted" style="font-size:11.5px;">Found <strong>${storesCache.stores.length}</strong> nearby stores around ${esc(storesCache.location)}</div>
            <div class="stores-grid">
              ${storesCache.stores
                .map(
                  (st) => `
                <div class="store-tile ${st.is_halal_shop ? "halal" : ""}">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                    <strong style="font-size:13px;">${esc(st.name)}</strong>
                    <span class="badge ${st.is_halal_shop ? "good" : ""}">${st.distance_km} km</span>
                  </div>
                  <div class="muted" style="font-size:11.5px;">${esc(st.shop_type)}${st.address ? ` · ${esc(st.address)}` : ""}</div>
                  <div style="display:flex;gap:6px;margin-top:6px;">
                    <button class="btn xs ghost" data-ext-url="${esc(st.maps_url)}">Directions</button>
                    ${st.deals_url ? `<button class="btn xs primary" data-ext-url="${esc(st.deals_url)}">Weekly Deals</button>` : ""}
                  </div>
                </div>`
                )
                .join("")}
            </div>`
            : `<div class="muted" style="font-size:12px;">Enter your city or postcode and click <strong>Find Nearby Stores</strong> to map local supermarkets and halal butchers near you.</div>`
        }
      </div>
    `;

    const rerender = () => renderNutritionView({ hostEl, state, invoke, isTauri, onPersist, onOpenUrl, onToast });

    // Wire goal & halal toggles
    hostEl.querySelectorAll("[data-ngoal]").forEach((b) => {
      b.onclick = () => {
        n.goal = b.dataset.ngoal;
        onPersist();
        rerender();
      };
    });
    hostEl.querySelector("#btn-nut-halal").onclick = () => {
      n.halalOnly = !n.halalOnly;
      onPersist();
      rerender();
    };

    // Wire meal swap & eat log
    hostEl.querySelectorAll("[data-swap-meal]").forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.swapMeal;
        if (!n.mealIdx) n.mealIdx = { breakfast: 0, lunch: 0, snack: 0, dinner: 0 };
        n.mealIdx[k] = ((Number(n.mealIdx[k]) || 0) + 1) % MEAL_SLOTS[k].length;
        onPersist();
        rerender();
      };
    });
    hostEl.querySelectorAll("[data-eat-meal]").forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.eatMeal;
        if (!n.eatenToday) n.eatenToday = {};
        n.eatenToday[k] = !n.eatenToday[k];
        onPersist();
        rerender();
      };
    });

    // Wire weekly shopping list checkboxes, copy & reset
    hostEl.querySelectorAll("[data-shop-chk]").forEach((cb) => {
      cb.onchange = () => {
        n.shopChecked[cb.dataset.shopChk] = cb.checked;
        onPersist();
        rerender();
      };
    });
    hostEl.querySelector("#btn-shop-clear")?.addEventListener("click", () => {
      n.shopChecked = {};
      onPersist();
      rerender();
    });
    hostEl.querySelector("#btn-shop-copy")?.addEventListener("click", () => {
      const txt = shoppingList
        .map((s) => `[${n.shopChecked[s.key] ? "x" : " "}] ${s.name} - ${s.dispQty}${s.liveDeal ? ` (Sale: ${s.liveDeal.store} ${s.liveDeal.price_label})` : ""}`)
        .join("\n");
      if (navigator.clipboard) {
        navigator.clipboard.writeText(txt).then(() => onToast && onToast("Copied 7-day shopping list!", "good")).catch(() => {});
      }
    });

    // Wire deal filters
    hostEl.querySelector("#deal-search-in")?.addEventListener("input", (e) => {
      dealSearch = e.target.value;
      rerender();
    });
    hostEl.querySelector("#deal-cat-sel")?.addEventListener("change", (e) => {
      dealCatFilter = e.target.value;
      rerender();
    });
    hostEl.querySelector("#deal-store-sel")?.addEventListener("change", (e) => {
      dealStoreFilter = e.target.value;
      rerender();
    });

    const loadDeals = async (force) => {
      if (dealsLoading) return;
      dealsLoading = true;
      rerender();
      try {
        if (isTauri && invoke) {
          dealsCache = await invoke("get_grocery_deals", { forceRefresh: force });
        } else {
          const r = await fetch("/api/deals");
          dealsCache = await r.json();
        }
        if (force && onToast) onToast(`Synced ${dealsCache?.count || 0} live supermarket fitness deals!`, "good");
      } catch (err) {
        if (onToast) onToast(`Could not load deals: ${err}`, "warn");
      } finally {
        dealsLoading = false;
        rerender();
      }
    };
    hostEl.querySelector("#btn-deals-refresh").onclick = () => loadDeals(true);
    if (!dealsCache && !dealsLoading) {
      loadDeals(false);
    }

    // Wire nearby stores search
    const runStoreSearch = async () => {
      const q = (hostEl.querySelector("#store-city-in")?.value || "").trim();
      if (!q) return;
      n.cityQuery = q;
      onPersist();
      storesLoading = true;
      rerender();
      try {
        if (isTauri && invoke) {
          storesCache = await invoke("find_nearby_stores", { query: q });
        } else {
          const r = await fetch(`/api/stores?q=${encodeURIComponent(q)}`);
          storesCache = await r.json();
        }
        if (onToast) onToast(`Found ${storesCache?.count || 0} nearby stores.`, "good");
      } catch (err) {
        if (onToast) onToast(`Store search error: ${err}`, "warn");
      } finally {
        storesLoading = false;
        rerender();
      }
    };
    hostEl.querySelector("#btn-find-stores").onclick = runStoreSearch;
    hostEl.querySelector("#store-city-in")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") runStoreSearch();
    });

    // External URL links
    hostEl.querySelectorAll("[data-ext-url]").forEach((btn) => {
      btn.onclick = () => onOpenUrl && onOpenUrl(btn.dataset.extUrl);
    });
  }

  window.VektorCoach = {
    getIsoWeekKey,
    renderSmartProgress,
    renderNutritionView,
  };
})();
