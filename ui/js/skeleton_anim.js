/* Vektor Kinematic SVG Biomechanical Skeleton Animator (60fps Offline, PowerBlock-Aware) */
(function () {
  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function lerpPt(p1, p2, t) {
    return [lerp(p1[0], p2[0], t), lerp(p1[1], p2[1], t)];
  }

  function easeInOut(t) {
    return 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, t)));
  }

  // Computes phase (0..1 -> 0) and phase text for realistic rep tempo
  function cycleProgress(rawPhase) {
    // 0.00 - 0.42: eccentric/drive to peak, 0.42 - 0.56: peak hold, 0.56 - 0.94: controlled return, 0.94 - 1.0: reset pause
    if (rawPhase < 0.42) {
      return { k: easeInOut(rawPhase / 0.42), label: "Concentric / Drive" };
    } else if (rawPhase < 0.56) {
      return { k: 1.0, label: "Peak Contraction (Squeeze)" };
    } else if (rawPhase < 0.94) {
      return { k: 1.0 - easeInOut((rawPhase - 0.56) / 0.38), label: "Controlled Eccentric" };
    } else {
      return { k: 0.0, label: "Full Stretch / Reset" };
    }
  }

  function pbBlockSvg(x, y, rotDeg = 0, scale = 1.0) {
    const w = 18 * scale;
    const h = 11 * scale;
    return `
      <g transform="translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${rotDeg.toFixed(1)})">
        <rect x="${(-w / 2).toFixed(1)}" y="${(-h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="2.5" fill="#181b24" stroke="#5865f2" stroke-width="1.5"/>
        <line x1="${(-w * 0.28).toFixed(1)}" y1="${(-h / 2 + 1).toFixed(1)}" x2="${(-w * 0.28).toFixed(1)}" y2="${(h / 2 - 1).toFixed(1)}" stroke="#38bdf8" stroke-width="1.5"/>
        <line x1="${(w * 0.28).toFixed(1)}" y1="${(-h / 2 + 1).toFixed(1)}" x2="${(w * 0.28).toFixed(1)}" y2="${(h / 2 - 1).toFixed(1)}" stroke="#23a55a" stroke-width="1.5"/>
      </g>`;
  }

  function bone(p1, p2, w = 4.2, color = "#d6dbe8") {
    return `<line x1="${p1[0].toFixed(1)}" y1="${p1[1].toFixed(1)}" x2="${p2[0].toFixed(1)}" y2="${p2[1].toFixed(1)}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`;
  }

  function joint(p, r = 3.2, color = "#38bdf8") {
    return `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${r}" fill="#0a0c10" stroke="${color}" stroke-width="1.6"/>`;
  }

  function headSvg(p, r = 10.5) {
    return `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${r}" fill="#141720" stroke="#e4e8f2" stroke-width="2.2"/>`;
  }

  function muscleGlow(x, y, rx, ry, intensity = 0.65, rot = 0) {
    return `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${rx}" ry="${ry}" transform="rotate(${rot} ${x.toFixed(1)} ${y.toFixed(1)})" fill="#23a55a" fill-opacity="${(0.18 + intensity * 0.36).toFixed(2)}" stroke="#23a55a" stroke-opacity="0.55" stroke-width="1.1"/>`;
  }

  // Side-view kinematic builder (interpolates pose A -> pose B)
  function renderSidePose(poseA, poseB, k, opts = {}) {
    const p = {};
    for (const key of Object.keys(poseA)) {
      p[key] = lerpPt(poseA[key], poseB[key], k);
    }
    let out = "";
    if (opts.propSvg) out += opts.propSvg;
    if (opts.glowFn) out += opts.glowFn(p, k);

    // Back leg / arm (slightly dimmer for 3D depth)
    if (p.hip2 && p.knee2 && p.ankle2) {
      out += bone(p.hip2, p.knee2, 4, "#6f778c");
      out += bone(p.knee2, p.ankle2, 3.6, "#6f778c");
    }
    if (p.sh2 && p.elb2 && p.hand2) {
      out += bone(p.sh2, p.elb2, 3.6, "#6f778c");
      out += bone(p.elb2, p.hand2, 3.2, "#6f778c");
      if (opts.pbHand2) out += pbBlockSvg(p.hand2[0], p.hand2[1], opts.pbRot || 0, 0.9);
    }

    // Core spine & front leg
    out += bone(p.hip, p.knee, 4.8, "#c9d0e0");
    out += bone(p.knee, p.ankle, 4.2, "#c9d0e0");
    out += bone(p.hip, p.sh, 6.0, "#eef1f8");
    out += headSvg(p.head, 10.5);

    // Front arm
    out += bone(p.sh, p.elb, 4.2, "#dce2f0");
    out += bone(p.elb, p.hand, 3.8, "#dce2f0");

    // PowerBlock in active hand
    if (opts.pbHand) out += pbBlockSvg(p.hand[0], p.hand[1], opts.pbRot || 0, opts.pbScale || 1.0);

    // Path arc hint
    if (opts.arcPath) out += opts.arcPath;

    // Articulated joints
    out += joint(p.hip, 3.4, "#5865f2");
    out += joint(p.knee, 3.0, "#38bdf8");
    out += joint(p.sh, 3.6, "#5865f2");
    out += joint(p.elb, 3.0, "#38bdf8");
    out += joint(p.hand, 2.6, "#23a55a");
    return out;
  }

  // Front-view V-taper kinematic builder (symmetrical or leaning)
  function renderFrontPose(poseA, poseB, k, opts = {}) {
    const p = {};
    for (const key of Object.keys(poseA)) {
      p[key] = lerpPt(poseA[key], poseB[key], k);
    }
    let out = "";
    if (opts.propSvg) out += opts.propSvg;
    if (opts.glowFn) out += opts.glowFn(p, k);

    // Tapered torso polygon (shows V-taper silhouette cleanly!)
    out += `<polygon points="${p.shL[0].toFixed(1)},${p.shL[1].toFixed(1)} ${p.shR[0].toFixed(1)},${p.shR[1].toFixed(1)} ${p.hipR[0].toFixed(1)},${p.hipR[1].toFixed(1)} ${p.hipL[0].toFixed(1)},${p.hipL[1].toFixed(1)}" fill="#161a24" stroke="#d6dbe8" stroke-width="2" stroke-linejoin="round"/>`;
    out += headSvg(p.head, 10.5);

    // Legs
    out += bone(p.hipL, p.kneeL, 4.6, "#c9d0e0");
    out += bone(p.kneeL, p.ankL, 4.0, "#c9d0e0");
    out += bone(p.hipR, p.kneeR, 4.6, "#c9d0e0");
    out += bone(p.kneeR, p.ankR, 4.0, "#c9d0e0");

    // Arms
    out += bone(p.shL, p.elbL, 4.2, "#eef1f8");
    out += bone(p.elbL, p.handL, 3.8, "#eef1f8");
    out += bone(p.shR, p.elbR, 4.2, "#eef1f8");
    out += bone(p.elbR, p.handR, 3.8, "#eef1f8");

    if (opts.pbLeft) out += pbBlockSvg(p.handL[0], p.handL[1], opts.pbRotL ? opts.pbRotL(k) : 0, opts.pbScale || 1.0);
    if (opts.pbRight) out += pbBlockSvg(p.handR[0], p.handR[1], opts.pbRotR ? opts.pbRotR(k) : 0, opts.pbScale || 1.0);
    if (opts.pbCenter) {
      const cx = (p.handL[0] + p.handR[0]) / 2;
      const cy = (p.handL[1] + p.handR[1]) / 2;
      out += pbBlockSvg(cx, cy, 0, opts.pbScale || 1.3);
    }

    // Joints
    [p.shL, p.shR].forEach((pt) => (out += joint(pt, 3.6, "#5865f2")));
    [p.elbL, p.elbR, p.kneeL, p.kneeR].forEach((pt) => (out += joint(pt, 2.8, "#38bdf8")));
    return out;
  }

  function renderFrame(animType, rawPhase) {
    const { k, label } = cycleProgress(rawPhase);
    let body = "";
    let customLabel = label;

    switch (animType) {
      case "pushup": {
        const top = { head: [236, 118], sh: [216, 126], elb: [215, 158], hand: [216, 188], hip: [148, 146], knee: [108, 165], ankle: [68, 186] };
        const bot = { head: [238, 164], sh: [218, 170], elb: [195, 152], hand: [216, 188], hip: [148, 174], knee: [108, 180], ankle: [68, 186] };
        customLabel = k > 0.6 ? "Chest Touch & Drive Up" : "Lower Controlled Plank";
        body = renderSidePose(top, bot, k, {
          glowFn: (p, val) => muscleGlow(p.sh[0] - 8, p.sh[1] + 9, 14, 7, val, 14),
        });
        break;
      }

      case "decline_pushup": {
        const box = `<rect x="44" y="138" width="44" height="50" rx="5" fill="#151822" stroke="#2c3140" stroke-width="1.4"/>`;
        const top = { head: [238, 126], sh: [218, 134], elb: [216, 162], hand: [216, 188], hip: [146, 132], knee: [104, 134], ankle: [68, 136] };
        const bot = { head: [240, 170], sh: [218, 173], elb: [194, 154], hand: [216, 188], hip: [146, 152], knee: [104, 144], ankle: [68, 136] };
        customLabel = k > 0.6 ? "Upper Pec Stretch & Press" : "Slow 3s Decline Negative";
        body = renderSidePose(top, bot, k, {
          propSvg: box,
          glowFn: (p, val) => muscleGlow(p.sh[0] - 6, p.sh[1] + 7, 15, 8, val, 8),
        });
        break;
      }

      case "one_arm_row": {
        // #1 Pullup Replacement: Tripod row with J-arc toward hip pocket
        const bench = `<rect x="206" y="134" width="66" height="54" rx="5" fill="#151822" stroke="#2c3140" stroke-width="1.4"/>`;
        const stretch = {
          head: [218, 86], sh: [196, 98], elb: [204, 134], hand: [210, 166],
          sh2: [200, 100], elb2: [222, 118], hand2: [232, 134],
          hip: [130, 118], knee: [120, 154], ankle: [112, 188],
          hip2: [136, 120], knee2: [152, 154], ankle2: [162, 188],
        };
        const squeeze = {
          head: [218, 86], sh: [196, 98], elb: [156, 86], hand: [152, 118],
          sh2: [200, 100], elb2: [222, 118], hand2: [232, 134],
          hip: [130, 118], knee: [120, 154], ankle: [112, 188],
          hip2: [136, 120], knee2: [152, 154], ankle2: [162, 188],
        };
        const arc = `<path d="M210,166 Q180,154 152,118" fill="none" stroke="#38bdf8" stroke-width="1.4" stroke-dasharray="4 3" opacity="0.7"/>`;
        customLabel = k > 0.6 ? "Sweep Elbow Back to Hip (Lat Squeeze)" : "Reach Forward (Full Lat Stretch)";
        body = renderSidePose(stretch, squeeze, k, {
          propSvg: bench,
          pbHand: true,
          pbRot: -12,
          arcPath: arc,
          glowFn: (p, val) => muscleGlow(lerp(p.sh[0], p.hip[0], 0.45), lerp(p.sh[1], p.hip[1], 0.45) + 6, 20, 9, val, -16),
        });
        break;
      }

      case "pullover": {
        // #2 Pullup Replacement: Overhead lat pullover across couch edge
        const bench = `<rect x="132" y="138" width="90" height="50" rx="5" fill="#151822" stroke="#2c3140" stroke-width="1.4"/>`;
        const overChest = {
          head: [224, 122], sh: [196, 128], elb: [192, 92], hand: [186, 62],
          hip: [126, 136], knee: [94, 146], ankle: [88, 188],
        };
        const behindHead = {
          head: [224, 122], sh: [196, 128], elb: [232, 112], hand: [264, 126],
          hip: [126, 136], knee: [94, 146], ankle: [88, 188],
        };
        const arc = `<path d="M186,62 Q242,68 264,126" fill="none" stroke="#38bdf8" stroke-width="1.4" stroke-dasharray="4 3" opacity="0.7"/>`;
        customLabel = k > 0.6 ? "Deep Overhead Lat Stretch" : "Pull Elbows Toward Hips";
        body = renderSidePose(overChest, behindHead, k, {
          propSvg: bench,
          pbHand: true,
          pbRot: k * 75,
          arcPath: arc,
          glowFn: (p, val) => muscleGlow(175, 134, 22, 8, 1 - val * 0.3, 6),
        });
        break;
      }

      case "bent_row": {
        const low = {
          head: [216, 86], sh: [192, 98], elb: [196, 134], hand: [198, 166],
          hip: [130, 122], knee: [142, 156], ankle: [132, 188],
        };
        const high = {
          head: [216, 86], sh: [192, 98], elb: [152, 92], hand: [154, 126],
          hip: [130, 122], knee: [142, 156], ankle: [132, 188],
        };
        customLabel = k > 0.6 ? "Elbows Tight to Ribs (1s Hold)" : "Controlled Lower";
        body = renderSidePose(low, high, k, {
          pbHand: true,
          glowFn: (p, val) => muscleGlow(164, 112, 22, 9, val, -18),
        });
        break;
      }

      case "lateral_raise": {
        const down = {
          head: [160, 42], shL: [132, 66], shR: [188, 66], hipL: [144, 122], hipR: [176, 122],
          kneeL: [143, 156], kneeR: [177, 156], ankL: [142, 188], ankR: [178, 188],
          elbL: [122, 98], elbR: [198, 98], handL: [124, 128], handR: [196, 128],
        };
        const up = {
          head: [160, 42], shL: [132, 66], shR: [188, 66], hipL: [144, 122], hipR: [176, 122],
          kneeL: [143, 156], kneeR: [177, 156], ankL: [142, 188], ankR: [178, 188],
          elbL: [94, 70], elbR: [226, 70], handL: [62, 68], handR: [258, 68],
        };
        customLabel = k > 0.6 ? "Push Wide to Parallel (Side Delts)" : "Control Down (No Swinging)";
        body = renderFrontPose(down, up, k, {
          pbLeft: true,
          pbRight: true,
          pbScale: 0.9,
          glowFn: (p, val) => muscleGlow(p.shL[0] - 4, p.shL[1] + 2, 10, 8, val) + muscleGlow(p.shR[0] + 4, p.shR[1] + 2, 10, 8, val),
        });
        break;
      }

      case "leaning_lat_raise": {
        const post = `<line x1="106" y1="22" x2="106" y2="190" stroke="#343a4d" stroke-width="6" stroke-linecap="round"/>`;
        const down = {
          head: [172, 46], shL: [142, 66], shR: [194, 76], hipL: [134, 122], hipR: [164, 128],
          kneeL: [124, 156], kneeR: [152, 158], ankL: [118, 188], ankR: [144, 188],
          elbL: [124, 72], handL: [106, 76], elbR: [198, 108], handR: [192, 138],
        };
        const up = {
          head: [172, 46], shL: [142, 66], shR: [194, 76], hipL: [134, 122], hipR: [164, 128],
          kneeL: [124, 156], kneeR: [152, 158], ankL: [118, 188], ankR: [144, 188],
          elbL: [124, 72], handL: [106, 76], elbR: [232, 76], handR: [264, 72],
        };
        customLabel = k > 0.6 ? "Constant Tension at Parallel" : "Zero Dead-Zone Stretch";
        body = renderFrontPose(down, up, k, {
          propSvg: post,
          pbRight: true,
          pbScale: 0.9,
          glowFn: (p, val) => muscleGlow(p.shR[0] + 5, p.shR[1] + 2, 11, 8, val),
        });
        break;
      }

      case "rear_delt_flye": {
        const low = {
          head: [224, 96], sh: [198, 100], elb: [198, 134], hand: [198, 166],
          hip: [128, 106], knee: [138, 148], ankle: [128, 188],
        };
        const high = {
          head: [224, 96], sh: [198, 100], elb: [182, 74], hand: [168, 56],
          hip: [128, 106], knee: [138, 148], ankle: [128, 188],
        };
        customLabel = k > 0.6 ? "Sweep Wide (Rear Delts)" : "Slow 2s Lower";
        body = renderSidePose(low, high, k, {
          pbHand: true,
          pbScale: 0.85,
          glowFn: (p, val) => muscleGlow(p.sh[0] - 8, p.sh[1] - 2, 12, 9, val),
        });
        break;
      }

      case "floor_press": {
        const down = {
          head: [242, 174], sh: [212, 178], elb: [204, 184], hand: [200, 154],
          hip: [144, 180], knee: [108, 148], ankle: [82, 186],
        };
        const up = {
          head: [242, 174], sh: [212, 178], elb: [208, 146], hand: [206, 114],
          hip: [144, 180], knee: [108, 148], ankle: [82, 186],
        };
        customLabel = k > 0.6 ? "Press Blocks Tightly Together" : "Soft Elbow Tap on Floor";
        body = renderSidePose(down, up, k, {
          pbHand: true,
          pbScale: 1.15,
          glowFn: (p, val) => muscleGlow(204, 168, 14, 8, val),
        });
        break;
      }

      case "split_squat": {
        const bench = `<rect x="52" y="146" width="46" height="42" rx="5" fill="#151822" stroke="#2c3140" stroke-width="1.4"/>`;
        const top = {
          head: [178, 42], sh: [174, 68], elb: [172, 102], hand: [172, 134],
          hip: [164, 116], knee: [176, 152], ankle: [176, 188],
          hip2: [158, 118], knee2: [126, 148], ankle2: [88, 144],
        };
        const bot = {
          head: [182, 74], sh: [176, 98], elb: [174, 132], hand: [174, 162],
          hip: [158, 146], knee: [194, 152], ankle: [176, 188],
          hip2: [152, 146], knee2: [128, 178], ankle2: [88, 144],
        };
        customLabel = k > 0.6 ? "Deep Single-Leg Drive (Lift Power)" : "Control 3s Descent";
        body = renderSidePose(top, bot, k, {
          propSvg: bench,
          pbHand: true,
          glowFn: (p, val) => muscleGlow(lerp(p.hip[0], p.knee[0], 0.5), lerp(p.hip[1], p.knee[1], 0.5), 16, 9, val, 18),
        });
        break;
      }

      case "rdl": {
        const stand = {
          head: [166, 38], sh: [162, 64], elb: [164, 98], hand: [168, 128],
          hip: [156, 114], knee: [160, 152], ankle: [158, 188],
        };
        const hinge = {
          head: [224, 92], sh: [198, 98], elb: [194, 132], hand: [190, 162],
          hip: [126, 112], knee: [154, 152], ankle: [158, 188],
        };
        customLabel = k > 0.6 ? "Hips Back (Hamstring Stretch)" : "Drive Hips Forward Tall";
        body = renderSidePose(stand, hinge, k, {
          pbHand: true,
          pbScale: 1.1,
          glowFn: (p, val) => muscleGlow(lerp(p.hip[0], p.knee[0], 0.45) - 6, lerp(p.hip[1], p.knee[1], 0.45), 14, 10, val, -35),
        });
        break;
      }

      case "goblet_squat": {
        const stand = {
          head: [160, 42], shL: [134, 66], shR: [186, 66], hipL: [144, 118], hipR: [176, 118],
          kneeL: [140, 154], kneeR: [180, 154], ankL: [138, 188], ankR: [182, 188],
          elbL: [138, 96], elbR: [182, 96], handL: [152, 82], handR: [168, 82],
        };
        const deep = {
          head: [160, 86], shL: [134, 110], shR: [186, 110], hipL: [140, 158], hipR: [180, 158],
          kneeL: [116, 156], kneeR: [204, 156], ankL: [136, 188], ankR: [184, 188],
          elbL: [138, 138], elbR: [182, 138], handL: [152, 124], handR: [168, 124],
        };
        customLabel = k > 0.6 ? "Sink Deep & Brace Front Core" : "Explode Up Through Heels";
        body = renderFrontPose(stand, deep, k, {
          pbCenter: true,
          pbScale: 1.3,
          glowFn: (p, val) => muscleGlow(160, lerp(p.hipL[1], p.kneeL[1], 0.3), 26, 11, val),
        });
        break;
      }

      case "cradle_carry": {
        const stepA = {
          head: [160, 40], shL: [134, 64], shR: [186, 64], hipL: [144, 118], hipR: [176, 118],
          kneeL: [140, 144], kneeR: [178, 154], ankL: [140, 174], ankR: [178, 188],
          elbL: [130, 94], elbR: [190, 94], handL: [144, 74], handR: [176, 74],
        };
        const stepB = {
          head: [160, 40], shL: [134, 64], shR: [186, 64], hipL: [144, 118], hipR: [176, 118],
          kneeL: [142, 154], kneeR: [180, 144], ankL: [142, 188], ankR: [180, 174],
          elbL: [130, 94], elbR: [190, 94], handL: [144, 74], handR: [176, 74],
        };
        customLabel = "Braced Front-Rack / Cradle March";
        body = renderFrontPose(stepA, stepB, k, {
          pbLeft: true,
          pbRight: true,
          pbScale: 1.15,
          glowFn: (p, val) => muscleGlow(160, 96, 18, 16, 0.6 + val * 0.2),
        });
        break;
      }

      case "farmers_walk": {
        const stepA = {
          head: [160, 40], shL: [134, 66], shR: [186, 66], hipL: [144, 118], hipR: [176, 118],
          kneeL: [142, 148], kneeR: [178, 156], ankL: [142, 178], ankR: [178, 188],
          elbL: [126, 98], elbR: [194, 98], handL: [124, 130], handR: [196, 130],
        };
        const stepB = {
          head: [160, 40], shL: [134, 66], shR: [186, 66], hipL: [144, 118], hipR: [176, 118],
          kneeL: [142, 156], kneeR: [178, 148], ankL: [142, 188], ankR: [178, 178],
          elbL: [126, 98], elbR: [194, 98], handL: [124, 130], handR: [196, 130],
        };
        customLabel = "Tall Posture · Crush Handles Tight";
        body = renderFrontPose(stepA, stepB, k, {
          pbLeft: true,
          pbRight: true,
          pbScale: 1.2,
          glowFn: (p, val) => muscleGlow(p.handL[0], p.handL[1] - 12, 8, 14, 0.7) + muscleGlow(p.handR[0], p.handR[1] - 12, 8, 14, 0.7),
        });
        break;
      }

      case "overhead_tricep": {
        const stretch = {
          head: [164, 52], sh: [158, 76], elb: [164, 42], hand: [138, 66],
          hip: [156, 126], knee: [158, 158], ankle: [156, 188],
        };
        const lock = {
          head: [164, 52], sh: [158, 76], elb: [160, 42], hand: [160, 14],
          hip: [156, 126], knee: [158, 158], ankle: [156, 188],
        };
        customLabel = k > 0.6 ? "Extend Cleanly Overhead" : "Deep Long-Head Stretch";
        body = renderSidePose(stretch, lock, k, {
          pbHand: true,
          glowFn: (p, val) => muscleGlow(lerp(p.sh[0], p.elb[0], 0.5) - 4, lerp(p.sh[1], p.elb[1], 0.5), 7, 14, val),
        });
        break;
      }

      case "hammer_curl":
      case "bicep_curl": {
        const down = {
          head: [164, 42], sh: [158, 68], elb: [158, 104], hand: [166, 136],
          hip: [156, 120], knee: [158, 156], ankle: [156, 188],
        };
        const up = {
          head: [164, 42], sh: [158, 68], elb: [160, 104], hand: [182, 74],
          hip: [156, 120], knee: [158, 156], ankle: [156, 188],
        };
        customLabel = k > 0.6 ? "1s Peak Bicep Squeeze" : animType === "bicep_curl" ? "Slow 3s Pronated Lower" : "Controlled 2s Lower";
        body = renderSidePose(down, up, k, {
          pbHand: true,
          pbRot: animType === "hammer_curl" ? 90 : 0,
          glowFn: (p, val) => muscleGlow(p.sh[0] + 5, lerp(p.sh[1], p.elb[1], 0.5), 8, 13, val),
        });
        break;
      }

      case "hollow_body":
      default: {
        const tuck = {
          head: [224, 152], sh: [204, 166], elb: [228, 148], hand: [252, 134],
          hip: [148, 182], knee: [112, 158], ankle: [82, 146],
        };
        const extend = {
          head: [228, 158], sh: [206, 170], elb: [236, 160], hand: [266, 150],
          hip: [148, 182], knee: [104, 170], ankle: [62, 156],
        };
        customLabel = "Lower Back Flat · Deep Waist Brace";
        body = renderSidePose(tuck, extend, k, {
          glowFn: (p, val) => muscleGlow(174, 174, 24, 9, 0.55 + val * 0.35),
        });
        break;
      }
    }

    const svg = `
      <svg class="skel-svg" viewBox="0 0 320 205" role="img" aria-label="Animated exercise biomechanics">
        <defs>
          <pattern id="skelGrid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#181b23" stroke-width="0.8"/>
          </pattern>
        </defs>
        <rect width="320" height="205" fill="#090a0d"/>
        <rect width="320" height="205" fill="url(#skelGrid)"/>
        <line x1="20" y1="190" x2="300" y2="190" stroke="#292e3d" stroke-width="1.5"/>
        ${body}
      </svg>
    `;
    return { svg, label: customLabel };
  }

  let activeRaf = null;
  let activeMount = null;

  function stop() {
    if (activeRaf) {
      cancelAnimationFrame(activeRaf);
      activeRaf = null;
    }
    activeMount = null;
  }

  function mount(containerEl, animType, opts = {}) {
    stop();
    if (!containerEl) return;
    activeMount = containerEl;
    let playing = true;
    let speed = 1.0; // 1.0 normal (~2.8s/rep), 0.5 slow-mo
    let phase = 0;
    let lastTs = performance.now();

    containerEl.innerHTML = `
      <div class="skel-stage-wrap">
        <div class="skel-canvas-host"></div>
        <div class="skel-hud">
          <span class="skel-phase-badge">Loading...</span>
          <div style="display:flex;gap:5px;">
            <button class="btn xs ghost" data-skel-speed="1">1x</button>
            <button class="btn xs ghost" data-skel-play="1">Pause</button>
          </div>
        </div>
      </div>
    `;

    const canvasHost = containerEl.querySelector(".skel-canvas-host");
    const phaseEl = containerEl.querySelector(".skel-phase-badge");
    const speedBtn = containerEl.querySelector("[data-skel-speed]");
    const playBtn = containerEl.querySelector("[data-skel-play]");

    speedBtn.onclick = () => {
      speed = speed === 1.0 ? 0.5 : 1.0;
      speedBtn.textContent = speed === 1.0 ? "1x" : "0.5x Slow";
    };
    playBtn.onclick = () => {
      playing = !playing;
      playBtn.textContent = playing ? "Pause" : "Play";
      lastTs = performance.now();
    };

    const tick = (now) => {
      if (activeMount !== containerEl || !document.body.contains(containerEl)) {
        stop();
        return;
      }
      const dt = Math.min(0.08, (now - lastTs) / 1000);
      lastTs = now;
      if (playing) {
        phase = (phase + (dt * speed) / 2.8) % 1.0;
      }
      const { svg, label } = renderFrame(animType, phase);
      canvasHost.innerHTML = svg;
      if (phaseEl) phaseEl.textContent = label;
      activeRaf = requestAnimationFrame(tick);
    };

    activeRaf = requestAnimationFrame(tick);
  }

  window.VektorSkeleton = { mount, stop, renderFrame };
})();
