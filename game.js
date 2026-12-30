(() => {
  "use strict";

  // ---------------------------------------------------------------------------
  // Logical Canvas Dimensions (fixed 960 x 540 playfield)
  // ---------------------------------------------------------------------------
  const LOGICAL_W = 960;
  const LOGICAL_H = 540;
  const CENTER_X = LOGICAL_W / 2;
  const GROUND_Y = LOGICAL_H - 92; // Top surface of the pedestal base

  // ---------------------------------------------------------------------------
  // DOM Elements
  // ---------------------------------------------------------------------------
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const hudEl = document.getElementById("hud");
  const heightEl = document.getElementById("height-value");
  const bestEl = document.getElementById("best-value");
  const stabilityValueEl = document.getElementById("stability-value");
  const stabilityNeedleEl = document.getElementById("stability-needle");
  const stageGoalEl = document.getElementById("stage-goal");
  const capPillEl = document.getElementById("cap-pill");
  const windPillEl = document.getElementById("wind-pill");
  const timerValueEl = document.getElementById("timer-value");
  const nextWeightEl = document.getElementById("next-weight");
  const retryTopBtn = document.getElementById("retry-top-btn");
  const toastEl = document.getElementById("toast");

  const startOverlay = document.getElementById("start-overlay");
  const startBtn = document.getElementById("start-btn");
  const gameoverOverlay = document.getElementById("gameover-overlay");
  const gameoverTitleEl = document.getElementById("gameover-title");
  const gameoverReasonEl = document.getElementById("gameover-reason");
  const nextLevelBtn = document.getElementById("next-level-btn");
  const retryBtn = document.getElementById("retry-btn");
  const finalHeightEl = document.getElementById("final-height");
  const finalBestEl = document.getElementById("final-best");
  const finalStabilityEl = document.getElementById("final-stability");
  const finalPerfectEl = document.getElementById("final-perfect");

  const pointerReadoutEl = document.getElementById("pointer-readout");
  const sizeReadoutEl = document.getElementById("size-readout");

  // ---------------------------------------------------------------------------
  // Constants
  // ---------------------------------------------------------------------------
  const STORAGE_KEY = "stack_balance_960_best";
  const BASE_WIDTH = 220;
  const BASE_HEIGHT = 40;
  const PERFECT_TOLERANCE = 6;
  const MIN_BLOCK_WIDTH = 16;
  const GRAVITY = 1500;
  const MAX_FALL_SPEED = 1050;
  const DROP_IMPULSE = 85;
  const MAX_TILT = 0.24;

  const SHAPES = ["rect", "trapezoid", "bevel", "chamfer", "notch", "rounded"];
  const WEIGHTS = [
    { label: "LIGHT", mult: 0.72, gravityMult: 0.86, dots: 1 },
    { label: "MED",   mult: 1.0,  gravityMult: 1.0,  dots: 2 },
    { label: "HEAVY", mult: 1.45, gravityMult: 1.28, dots: 3 }
  ];
  const PALETTE = [
    "#38bdf8", "#818cf8", "#c084fc", "#f472b6",
    "#fb7185", "#fb923c", "#facc15", "#4ade80",
    "#2dd4bf"
  ];

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  let mode = "menu"; // "menu" | "playing" | "dropping" | "collapsing" | "gameover"

  let blocks = [];
  let debris = [];
  let particles = [];
  let clouds = [];
  let stars = [];
  let birds = [];
  let grassBlades = [];

  let activeBlock = null;
  let moveDir = 1;
  let autoSpeed = 200;
  let manualControl = false;
  const keys = { left: false, right: false };

  let best = parseInt(localStorage.getItem(STORAGE_KEY) || "0", 10) || 0;
  let perfectCount = 0;
  let lastStabilityPct = 100;
  let collapseReason = "Tower Collapsed";
  let collapseTimer = 0;
  let firstDropDone = false; // short hint shown until first successful landing
  let hazardsActive = false; // kept inactive during the guided starter stage
  let elapsedSec = 0; // elapsed run time, frozen on completion/collapse
  let timerFrozen = false;
  const STARTER_GOAL = 3;
  const LEVEL1_GOAL = 8; // winnable Level 1 target: 8 stable stacked blocks
  const LEVELS = {
    1: {
      id: 1,
      name: "Level 1",
      goal: LEVEL1_GOAL,
      baseWidth: BASE_WIDTH,
      starterBlocks: STARTER_GOAL,
      blockCap: null,
      windEnabled: false
    },
    2: {
      id: 2,
      name: "Level 2",
      goal: 10,
      baseWidth: 185,
      starterBlocks: 0,
      blockCap: 12, // strict resource cap
      windEnabled: true // secondary environmental wind switch
    }
  };
  let currentLevel = 1;
  let blocksUsed = 0;
  let windForce = 0; // px/s^2 horizontal push during dropping in Level 2
  let windTimer = 0;
  let outcomeReason = "";
  let lastRunWon = false;

  let cameraY = 0;
  let targetCameraY = 0;
  let towerTilt = 0;
  let towerTiltTarget = 0;
  let towerTiltVel = 0;
  let screenShake = 0;
  let toastTimer = 0;

  // ---------------------------------------------------------------------------
  // DPR Setup for crisp 960x540 logical canvas
  // ---------------------------------------------------------------------------
  function configureCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(LOGICAL_W * dpr);
    canvas.height = Math.round(LOGICAL_H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const rect = canvas.getBoundingClientRect();
    sizeReadoutEl.textContent = `View: ${Math.round(rect.width)}×${Math.round(rect.height)} (${window.innerWidth}×${window.innerHeight})`;
  }

  window.addEventListener("resize", configureCanvas);

  // Map pointer event through canvas bounding rectangle into 960x540 logical space
  function mapPointerToLogical(e) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = LOGICAL_W / rect.width;
    const scaleY = LOGICAL_H / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY
    };
  }

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------
  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function shadeHex(hex, amt) {
    const num = parseInt(hex.slice(1), 16);
    const r = clamp((num >> 16) + amt, 0, 255);
    const g = clamp(((num >> 8) & 0xff) + amt, 0, 255);
    const b = clamp((num & 0xff) + amt, 0, 255);
    return `rgb(${r},${g},${b})`;
  }

  function showToast(text, color = "#fde047") {
    toastEl.textContent = text;
    toastEl.style.color = color;
    toastEl.classList.add("show");
    toastTimer = 0.75;
  }

  function spawnParticles(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 60 + Math.random() * 190;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 60,
        r: 2.5 + Math.random() * 3.5,
        life: 0.4 + Math.random() * 0.35,
        maxLife: 0.75,
        color
      });
    }
  }

  function initEnvironment() {
    clouds = [];
    for (let i = 0; i < 8; i++) {
      clouds.push({
        x: Math.random() * LOGICAL_W,
        y: 45 + Math.random() * 250,
        scale: 0.55 + Math.random() * 0.7,
        speed: 10 + Math.random() * 14,
        alpha: 0.55 + Math.random() * 0.32,
        bob: Math.random() * Math.PI * 2
      });
    }
    stars = [];
    for (let i = 0; i < 65; i++) {
      stars.push({
        x: Math.random() * LOGICAL_W,
        y: Math.random() * (LOGICAL_H * 0.72),
        r: 0.8 + Math.random() * 1.6,
        phase: Math.random() * Math.PI * 2
      });
    }
    birds = [];
    for (let i = 0; i < 4; i++) {
      birds.push({
        x: Math.random() * LOGICAL_W,
        y: 70 + Math.random() * 160,
        speed: 24 + Math.random() * 22,
        scale: 0.65 + Math.random() * 0.45,
        phase: Math.random() * Math.PI * 2
      });
    }
    grassBlades = [];
    for (let x = 8; x < LOGICAL_W; x += 16) {
      grassBlades.push({
        x: x + (Math.random() - 0.5) * 6,
        h: 7 + Math.random() * 7,
        phase: Math.random() * Math.PI * 2
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Weighted Center-of-Mass Stability Calculation
  // ---------------------------------------------------------------------------
  function computeStability() {
    if (blocks.length <= 1) {
      return { comX: CENTER_X, offsetRatio: 0, pct: 100 };
    }
    const base = blocks[0];
    let totalMass = 0;
    let sumX = 0;

    for (let i = 1; i < blocks.length; i++) {
      const b = blocks[i];
      const wMult = b.weight ? b.weight.mult : 1;
      const leverage = 1 + (i - 1) * 0.04;
      const mass = b.w * b.h * wMult * leverage;
      totalMass += mass;
      sumX += b.x * mass;
    }

    const comX = totalMass > 0 ? sumX / totalMass : CENTER_X;
    const halfSupport = Math.max(base.w * 0.5, 20);
    const offsetRatio = (comX - base.x) / halfSupport;
    const pct = Math.round(clamp((1 - Math.abs(offsetRatio)) * 100, 0, 100));
    return { comX, offsetRatio, pct };
  }

  function formatTime(sec) {
    const whole = Math.max(0, Math.floor(sec));
    const m = Math.floor(whole / 60);
    const s = whole % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function updateHUD() {
    const towerHeight = Math.max(0, blocks.length - 1);
    heightEl.textContent = towerHeight;
    bestEl.textContent = best;

    const cfg = LEVELS[currentLevel];
    if (stageGoalEl) {
      stageGoalEl.textContent = hazardsActive
        ? `L${cfg.id} ${Math.min(towerHeight, cfg.goal)}/${cfg.goal}`
        : `STARTER ${Math.min(towerHeight, STARTER_GOAL)}/${STARTER_GOAL}`;
    }
    if (capPillEl) {
      if (cfg.blockCap !== null) {
        const left = Math.max(0, cfg.blockCap - blocksUsed);
        capPillEl.textContent = `LEFT ${left}`;
        capPillEl.classList.remove("hidden");
      } else {
        capPillEl.classList.add("hidden");
      }
    }
    if (windPillEl) {
      if (cfg.windEnabled) {
        const arrow = windForce > 10 ? "→" : windForce < -10 ? "←" : "•";
        windPillEl.textContent = `WIND ${arrow}`;
        windPillEl.classList.remove("hidden");
      } else {
        windPillEl.classList.add("hidden");
      }
    }
    if (timerValueEl) {
      timerValueEl.textContent = formatTime(elapsedSec);
    }

    const stab = computeStability();
    lastStabilityPct = stab.pct;
    stabilityValueEl.textContent = `${stab.pct}%`;
    const needlePct = 50 + clamp(stab.offsetRatio, -1, 1) * 46;
    stabilityNeedleEl.style.left = `${needlePct}%`;

    if (stab.pct >= 60) {
      stabilityNeedleEl.style.backgroundColor = "#34d399";
      stabilityNeedleEl.style.boxShadow = "0 0 10px rgba(52, 211, 153, 0.8)";
    } else if (stab.pct >= 30) {
      stabilityNeedleEl.style.backgroundColor = "#fbbf24";
      stabilityNeedleEl.style.boxShadow = "0 0 12px rgba(251, 191, 36, 0.85)";
    } else {
      stabilityNeedleEl.style.backgroundColor = "#f87171";
      stabilityNeedleEl.style.boxShadow = "0 0 14px rgba(248, 113, 113, 0.95)";
    }

    if (activeBlock && activeBlock.weight) {
      nextWeightEl.textContent = activeBlock.weight.label;
    }
  }

  // ---------------------------------------------------------------------------
  // Gameplay Lifecycle
  // ---------------------------------------------------------------------------
  function makeBlockObject({ x, y, w, h, shape, weight, color, isBase = false, perfect = false, state = "idle" }) {
    return {
      x,
      y,
      w,
      h,
      shape,
      weight,
      color,
      isBase,
      perfect,
      state, // "idle" | "selected" | "completed"
      reset: { x, y, w, h, shape, weight, color, isBase, perfect, state }
    };
  }

  function spawnBlock() {
    const cfg = LEVELS[currentLevel];
    const top = blocks[blocks.length - 1];
    const placed = Math.max(0, blocks.length - 1);
    const isStarter = placed < cfg.starterBlocks;

    // Guided starter stage uses friendly shapes, widths, and Light/Med weights;
    // heavier blocks & irregular extremes unlock only after the starter stage.
    const shape = isStarter
      ? (placed === 0 ? "rect" : placed === 1 ? "bevel" : "trapezoid")
      : SHAPES[Math.floor(Math.random() * SHAPES.length)];
    const weight = isStarter
      ? WEIGHTS[placed === 0 ? 0 : 1]
      : WEIGHTS[Math.floor(Math.random() * WEIGHTS.length)];
    const h = isStarter ? 28 : Math.round(22 + Math.random() * 16);
    const wFactor = isStarter ? 0.92 : (0.78 + Math.random() * 0.42);
    const w = clamp(Math.round(top.w * wFactor), 44, cfg.baseWidth);

    moveDir = isStarter ? 1 : (Math.random() < 0.5 ? 1 : -1);
    autoSpeed = isStarter ? 150 : (200 + Math.min(placed * 8, 220) + (cfg.id === 2 ? 25 : 0));

    const minX = 120 + w / 2;
    const maxX = LOGICAL_W - 120 - w / 2;
    const startX = placed === 0 ? CENTER_X : (manualControl ? CENTER_X : (moveDir > 0 ? minX : maxX));
    const startY = top.y - (h * 3 + 38);

    activeBlock = {
      x: startX,
      y: startY,
      w,
      h,
      shape,
      weight,
      color: isStarter ? PALETTE[placed * 2] : PALETTE[Math.floor(Math.random() * PALETTE.length)],
      state: "selected",
      resolved: false, // prevents double credit on a single drop
      vy: 0,
      minX,
      maxX,
      reset: { x: startX, y: startY, w, h, shape, weight, state: "selected" }
    };
    updateHUD();
  }

  function startGame(levelId = currentLevel) {
    currentLevel = LEVELS[levelId] ? levelId : 1;
    const cfg = LEVELS[currentLevel];

    // Always clears transient state and reproduces the exact opening arrangement
    blocks = [
      makeBlockObject({
        x: CENTER_X,
        y: GROUND_Y,
        w: cfg.baseWidth,
        h: BASE_HEIGHT,
        shape: "rect",
        weight: WEIGHTS[1],
        color: currentLevel === 2 ? "#475569" : "#334155",
        isBase: true,
        perfect: false,
        state: "completed"
      })
    ];
    debris = [];
    particles = [];
    perfectCount = 0;
    blocksUsed = 0;
    windForce = cfg.windEnabled ? 115 : 0;
    windTimer = 0;
    firstDropDone = currentLevel !== 1; // hint only in Level 1 tutorial
    hazardsActive = !cfg.starterBlocks; // Level 2 starts with hazards live
    lastRunWon = false;
    elapsedSec = 0;
    timerFrozen = false;
    cameraY = 0;
    targetCameraY = 0;
    towerTilt = 0;
    towerTiltTarget = 0;
    towerTiltVel = 0;
    screenShake = 0;
    manualControl = false;
    mode = "playing";

    startOverlay.classList.add("hidden");
    gameoverOverlay.classList.add("hidden");
    if (nextLevelBtn) nextLevelBtn.classList.add("hidden");
    hudEl.classList.remove("hidden");

    spawnBlock();
  }

  function triggerCollapse(reason) {
    if (mode === "collapsing" || mode === "gameover") return;
    collapseReason = reason;
    outcomeReason = reason === "Missed the Stack!"
      ? "The dropped block missed the tower's supporting edge."
      : reason === "Too Narrow!"
        ? "The remaining overlap fell below the minimum safe width."
        : "The tower's centre of mass crossed outside the base pedestal.";
    mode = "collapsing";
    timerFrozen = true; // freeze elapsed readout on completion/collapse
    collapseTimer = 1.05;
    screenShake = 10;

    const dir = towerTilt >= 0 ? 1 : -1;
    const startIdx = Math.max(1, blocks.length - 14);
    for (let i = blocks.length - 1; i >= startIdx; i--) {
      const b = blocks.pop();
      debris.push({
        x: b.x,
        y: b.y,
        w: b.w,
        h: b.h,
        shape: b.shape,
        color: b.color,
        vx: dir * (65 + (i - startIdx) * 20 + Math.random() * 45),
        vy: -110 - Math.random() * 130,
        angle: towerTilt,
        vAngle: dir * (1.8 + Math.random() * 2.5)
      });
    }
    if (activeBlock) {
      debris.push({
        x: activeBlock.x,
        y: activeBlock.y,
        w: activeBlock.w,
        h: activeBlock.h,
        shape: activeBlock.shape,
        color: activeBlock.color,
        vx: moveDir * 85,
        vy: -40,
        angle: 0,
        vAngle: moveDir * 2.4
      });
      activeBlock = null;
    }
  }

  function triggerWin(towerHeight) {
    if (mode === "gameover") return;
    const cfg = LEVELS[currentLevel];
    mode = "gameover";
    lastRunWon = true;
    timerFrozen = true;
    activeBlock = null;
    if (towerHeight > best) {
      best = towerHeight;
      localStorage.setItem(STORAGE_KEY, String(best));
    }
    collapseReason = `${cfg.name} Complete!`;
    outcomeReason = `You built a stable ${towerHeight}-block tower in ${formatTime(elapsedSec)}.`;
    showToast("YOU WIN!", "#34d399");
    showGameOver();
  }

  function showGameOver() {
    mode = "gameover";
    const towerHeight = Math.max(0, blocks.length - 1);
    if (towerHeight > best) {
      best = towerHeight;
      localStorage.setItem(STORAGE_KEY, String(best));
    }
    gameoverTitleEl.textContent = collapseReason;
    if (gameoverReasonEl) gameoverReasonEl.textContent = outcomeReason;
    if (nextLevelBtn) {
      if (lastRunWon && LEVELS[currentLevel + 1]) nextLevelBtn.classList.remove("hidden");
      else nextLevelBtn.classList.add("hidden");
    }
    finalHeightEl.textContent = towerHeight;
    finalBestEl.textContent = best;
    finalStabilityEl.textContent = `${lastStabilityPct}%`;
    finalPerfectEl.textContent = perfectCount;
    bestEl.textContent = best;
    gameoverOverlay.classList.remove("hidden");
  }

  function dropBlock() {
    if (mode !== "playing" || !activeBlock) return;
    blocksUsed += 1;
    mode = "dropping";
    activeBlock.vy = DROP_IMPULSE;
    updateHUD();
  }

  function resolveLanding() {
    const top = blocks[blocks.length - 1];
    const b = activeBlock;
    // Exact state & double-credit guard: a dropped block can only resolve once
    if (mode !== "dropping" || !b || b.resolved) return;
    b.resolved = true;

    const bLeft = b.x - b.w / 2;
    const bRight = b.x + b.w / 2;
    const tLeft = top.x - top.w / 2;
    const tRight = top.x + top.w / 2;

    const overlapLeft = Math.max(bLeft, tLeft);
    const overlapRight = Math.min(bRight, tRight);
    const overlapW = overlapRight - overlapLeft;

    if (overlapW <= 0) {
      debris.push({
        x: b.x,
        y: b.y,
        w: b.w,
        h: b.h,
        shape: b.shape,
        color: b.color,
        vx: (b.x >= top.x ? 1 : -1) * 75,
        vy: -60,
        angle: 0,
        vAngle: (b.x >= top.x ? 1 : -1) * 3.0
      });
      activeBlock = null;
      triggerCollapse("Missed the Stack!");
      return;
    }

    const delta = b.x - top.x;
    const landingY = top.y - b.h;
    const isPerfect = Math.abs(delta) <= PERFECT_TOLERANCE;

    if (isPerfect) {
      perfectCount += 1;
      blocks.push(makeBlockObject({
        x: top.x,
        y: landingY,
        w: b.w,
        h: b.h,
        shape: b.shape,
        weight: b.weight,
        color: b.color,
        isBase: false,
        perfect: true,
        state: "completed"
      }));
      spawnParticles(top.x, landingY, "#fde047", 16);
      showToast("PERFECT!", "#fde047");
      screenShake = 3 * b.weight.mult;
    } else {
      if (overlapW < MIN_BLOCK_WIDTH) {
        debris.push({
          x: b.x,
          y: landingY,
          w: b.w,
          h: b.h,
          shape: b.shape,
          color: b.color,
          vx: (delta > 0 ? 1 : -1) * 95,
          vy: -40,
          angle: 0,
          vAngle: (delta > 0 ? 1 : -1) * 3.2
        });
        activeBlock = null;
        triggerCollapse("Too Narrow!");
        return;
      }

      const sliceW = b.w - overlapW;
      const sliceX = delta > 0 ? overlapRight + sliceW / 2 : overlapLeft - sliceW / 2;
      debris.push({
        x: sliceX,
        y: landingY,
        w: sliceW,
        h: b.h,
        shape: "rect",
        color: b.color,
        vx: (delta > 0 ? 1 : -1) * (60 + Math.random() * 50),
        vy: -55,
        angle: 0,
        vAngle: (delta > 0 ? 1 : -1) * (2.2 + Math.random() * 1.8)
      });

      blocks.push(makeBlockObject({
        x: (overlapLeft + overlapRight) / 2,
        y: landingY,
        w: overlapW,
        h: b.h,
        shape: b.shape,
        weight: b.weight,
        color: b.color,
        isBase: false,
        perfect: false,
        state: "completed"
      }));

      spawnParticles((overlapLeft + overlapRight) / 2, landingY + b.h / 2, b.color, 9);
      screenShake = 4 * b.weight.mult;
    }

    // Check centre of mass against supporting edges BEFORE recording tower height / best
    activeBlock = null;
    const base = blocks[0];
    const leftEdge = base.x - base.w / 2;
    const rightEdge = base.x + base.w / 2;
    const stab = computeStability();
    const isStable = stab.comX >= leftEdge && stab.comX <= rightEdge;

    // Keep strong tilt hazard gentle/inactive during the guided starter stage
    towerTiltTarget = hazardsActive
      ? clamp(stab.offsetRatio, -1.1, 1.1) * MAX_TILT
      : clamp(stab.offsetRatio, -0.3, 0.3) * MAX_TILT * 0.45;
    targetCameraY = Math.max(0, (blocks.length - 5) * 30);

    if (hazardsActive && !isStable) {
      updateHUD();
      triggerCollapse("Tower Tipped Over!");
      return;
    }

    const towerHeight = Math.max(0, blocks.length - 1);
    if (towerHeight >= 1 && !firstDropDone) {
      firstDropDone = true;
    }
    if (towerHeight >= 3 && !hazardsActive) {
      hazardsActive = true;
      showToast("STAGE LIVE!", "#38bdf8");
    }
    if (towerHeight > best) {
      best = towerHeight;
      localStorage.setItem(STORAGE_KEY, String(best));
    }

    const cfg = LEVELS[currentLevel];
    // Detect current level win directly from play
    if (towerHeight >= cfg.goal) {
      updateHUD();
      triggerWin(towerHeight);
      return;
    }

    // Strict resource cap check in Level 2
    if (cfg.blockCap !== null && blocksUsed >= cfg.blockCap) {
      updateHUD();
      triggerCollapse("Out of Blocks!");
      return;
    }

    mode = "playing";
    spawnBlock();
  }

  // ---------------------------------------------------------------------------
  // Update
  // ---------------------------------------------------------------------------
  function update(dt) {
    for (const c of clouds) {
      c.x += c.speed * dt;
      if (c.x - 120 * c.scale > LOGICAL_W) {
        c.x = -140 * c.scale;
        c.y = 45 + Math.random() * 240;
      }
    }
    for (const bd of birds) {
      bd.x += bd.speed * dt;
      if (bd.x > LOGICAL_W + 40) {
        bd.x = -40;
        bd.y = 70 + Math.random() * 150;
      }
    }

    cameraY = lerp(cameraY, targetCameraY, Math.min(1, dt * 6));

    // Level 1 & 2 mechanics in update(): elapsed timer, wind switch, & live stability
    if (mode === "playing" || mode === "dropping") {
      if (!timerFrozen) {
        elapsedSec += dt;
        if (timerValueEl) timerValueEl.textContent = formatTime(elapsedSec);
      }
      const cfg = LEVELS[currentLevel];
      if (cfg.windEnabled) {
        windTimer += dt;
        if (windTimer >= 4.2) {
          windTimer = 0;
          windForce = windForce >= 0 ? -115 : 115;
          updateHUD();
        }
      }
      const stab = computeStability();
      const base = blocks[0];
      if (base) {
        lastStabilityPct = stab.pct;
        towerTiltTarget = hazardsActive
          ? clamp(stab.offsetRatio, -1.1, 1.1) * MAX_TILT
          : clamp(stab.offsetRatio, -0.3, 0.3) * MAX_TILT * 0.45;
      }
      const force = (towerTiltTarget - towerTilt) * 14;
      towerTiltVel = (towerTiltVel + force * dt) * Math.pow(0.99, dt * 60);
      towerTilt += towerTiltVel * dt;
    }

    if (mode === "playing" && activeBlock) {
      const kDir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      if (kDir !== 0) {
        manualControl = true;
        activeBlock.x = clamp(activeBlock.x + kDir * 360 * dt, activeBlock.minX, activeBlock.maxX);
      } else if (!manualControl) {
        activeBlock.x += moveDir * autoSpeed * dt;
        if (activeBlock.x > activeBlock.maxX) {
          activeBlock.x = activeBlock.maxX;
          moveDir = -1;
        } else if (activeBlock.x < activeBlock.minX) {
          activeBlock.x = activeBlock.minX;
          moveDir = 1;
        }
      }
    } else if (mode === "dropping" && activeBlock) {
      const prevBottom = activeBlock.y + activeBlock.h;
      const cfg = LEVELS[currentLevel];
      if (cfg.windEnabled) {
        activeBlock.x = clamp(activeBlock.x + windForce * dt * 0.45, activeBlock.minX, activeBlock.maxX);
      }
      activeBlock.vy = Math.min(MAX_FALL_SPEED, activeBlock.vy + GRAVITY * activeBlock.weight.gravityMult * dt);
      activeBlock.y += activeBlock.vy * dt;
      const newBottom = activeBlock.y + activeBlock.h;

      const top = blocks[blocks.length - 1];
      const overlapsX =
        activeBlock.x + activeBlock.w / 2 > top.x - top.w / 2 &&
        activeBlock.x - activeBlock.w / 2 < top.x + top.w / 2;

      if (overlapsX && prevBottom <= top.y + 1 && newBottom >= top.y) {
        activeBlock.y = top.y - activeBlock.h;
        resolveLanding();
      } else if (newBottom >= GROUND_Y + BASE_HEIGHT) {
        activeBlock.y = GROUND_Y + BASE_HEIGHT - activeBlock.h;
        activeBlock.vy = 0;
        resolveLanding();
      }
    } else if (mode === "collapsing") {
      collapseTimer -= dt;
      if (collapseTimer <= 0) {
        showGameOver();
      }
    }

    const floorY = GROUND_Y + BASE_HEIGHT;
    for (let i = debris.length - 1; i >= 0; i--) {
      const d = debris[i];
      d.vy += GRAVITY * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.angle += d.vAngle * dt;
      if (d.y + d.h > floorY && d.x > -40 && d.x < LOGICAL_W + 40) {
        d.y = floorY - d.h;
        if (Math.abs(d.vy) > 95) {
          d.vy *= -0.28;
          d.vx *= 0.72;
          d.vAngle *= 0.55;
        } else {
          d.vy = 0;
          d.vx *= 0.86;
          d.vAngle *= 0.5;
        }
      }
      if (d.y > cameraY + LOGICAL_H + 260) {
        debris.splice(i, 1);
      }
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.vy += 420 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    if (screenShake > 0) screenShake = Math.max(0, screenShake - dt * 28);
    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) toastEl.classList.remove("show");
    }
  }

  // ---------------------------------------------------------------------------
  // Rendering (960 x 540 logical space)
  // ---------------------------------------------------------------------------
  function buildBlockPath(left, y, w, h, shape, isBase) {
    ctx.beginPath();
    if (isBase || shape === "rect") {
      ctx.roundRect(left, y, w, h, isBase ? 8 : 5);
    } else if (shape === "rounded") {
      ctx.roundRect(left, y, w, h, Math.min(h * 0.45, w * 0.24, 15));
    } else if (shape === "trapezoid") {
      const inset = Math.min(w * 0.13, 13);
      ctx.moveTo(left + inset, y);
      ctx.lineTo(left + w - inset, y);
      ctx.lineTo(left + w, y + h);
      ctx.lineTo(left, y + h);
      ctx.closePath();
    } else if (shape === "bevel") {
      const c = Math.min(h * 0.3, w * 0.16, 9);
      ctx.moveTo(left + c, y);
      ctx.lineTo(left + w - c, y);
      ctx.lineTo(left + w, y + c);
      ctx.lineTo(left + w, y + h - c);
      ctx.lineTo(left + w - c, y + h);
      ctx.lineTo(left + c, y + h);
      ctx.lineTo(left, y + h - c);
      ctx.lineTo(left, y + c);
      ctx.closePath();
    } else if (shape === "chamfer") {
      const s = Math.min(w * 0.12, 12);
      ctx.moveTo(left, y + 3);
      ctx.lineTo(left + w - s, y);
      ctx.lineTo(left + w, y + h);
      ctx.lineTo(left, y + h);
      ctx.closePath();
    } else if (shape === "notch") {
      const nw = Math.min(w * 0.22, 18);
      const nh = Math.min(h * 0.26, 7);
      const cx = left + w / 2;
      ctx.moveTo(left + 4, y);
      ctx.lineTo(cx - nw / 2, y);
      ctx.lineTo(cx - nw / 2 + 3, y + nh);
      ctx.lineTo(cx + nw / 2 - 3, y + nh);
      ctx.lineTo(cx + nw / 2, y);
      ctx.lineTo(left + w - 4, y);
      ctx.lineTo(left + w, y + 4);
      ctx.lineTo(left + w, y + h);
      ctx.lineTo(left, y + h);
      ctx.lineTo(left, y + 4);
      ctx.closePath();
    }
  }

  function drawBlock(x, y, w, h, color, shape = "rect", isBase = false, perfect = false, weight = null, state = "idle") {
    const left = x - w / 2;
    buildBlockPath(left, y, w, h, shape, isBase);
    ctx.fillStyle = color;
    ctx.fill();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = state === "selected" ? "rgba(255,255,255,0.34)" : "rgba(255,255,255,0.22)";
    ctx.fillRect(left, y, w, 6);
    ctx.fillStyle = shadeHex(color, -32);
    ctx.fillRect(left, y + h - 5, w, 5);
    ctx.restore();

    // Distinct visual states: idle | selected | completed
    if (state === "selected") {
      buildBlockPath(left, y, w, h, shape, isBase);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Subtle selection focus frame around active block
      ctx.save();
      ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(left - 4, y - 4, w + 8, h + 8);
      ctx.restore();
    } else if (state === "completed") {
      buildBlockPath(left, y, w, h, shape, isBase);
      ctx.strokeStyle = perfect ? "rgba(254, 240, 138, 0.96)" : "rgba(15, 23, 42, 0.62)";
      ctx.lineWidth = perfect ? 2.5 : 1.75;
      ctx.stroke();
    } else {
      // Idle state
      buildBlockPath(left, y, w, h, shape, isBase);
      ctx.strokeStyle = "rgba(15, 23, 42, 0.55)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    if (!isBase && weight && w >= 36) {
      const spacing = 8;
      const startX = x - ((weight.dots - 1) * spacing) / 2;
      ctx.fillStyle = "rgba(15, 23, 42, 0.36)";
      for (let i = 0; i < weight.dots; i++) {
        ctx.beginPath();
        ctx.arc(startX + i * spacing, y + h * 0.54, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawCornerMarkers() {
    const m = 8;
    const len = 14;
    ctx.save();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    // Top-left
    ctx.moveTo(m, m + len); ctx.lineTo(m, m); ctx.lineTo(m + len, m);
    // Top-right
    ctx.moveTo(LOGICAL_W - m - len, m); ctx.lineTo(LOGICAL_W - m, m); ctx.lineTo(LOGICAL_W - m, m + len);
    // Bottom-left
    ctx.moveTo(m, LOGICAL_H - m - len); ctx.lineTo(m, LOGICAL_H - m); ctx.lineTo(m + len, LOGICAL_H - m);
    // Bottom-right
    ctx.moveTo(LOGICAL_W - m - len, LOGICAL_H - m); ctx.lineTo(LOGICAL_W - m, LOGICAL_H - m); ctx.lineTo(LOGICAL_W - m, LOGICAL_H - m - len);
    ctx.stroke();
    ctx.restore();
  }

  function drawBackground(tNow) {
    const altitude = clamp(cameraY / 1200, 0, 1);
    const grad = ctx.createLinearGradient(0, 0, 0, LOGICAL_H);
    if (altitude < 0.5) {
      const t = altitude / 0.5;
      grad.addColorStop(0, `rgb(${Math.round(lerp(42, 24, t))},${Math.round(lerp(168, 52, t))},${Math.round(lerp(245, 130, t))})`);
      grad.addColorStop(0.55, `rgb(${Math.round(lerp(125, 118, t))},${Math.round(lerp(211, 92, t))},${Math.round(lerp(252, 184, t))})`);
      grad.addColorStop(1, `rgb(${Math.round(lerp(255, 248, t))},${Math.round(lerp(222, 148, t))},${Math.round(lerp(178, 178, t))})`);
    } else {
      const t = (altitude - 0.5) / 0.5;
      grad.addColorStop(0, `rgb(${Math.round(lerp(24, 10, t))},${Math.round(lerp(52, 16, t))},${Math.round(lerp(130, 38, t))})`);
      grad.addColorStop(1, `rgb(${Math.round(lerp(248, 58, t))},${Math.round(lerp(148, 52, t))},${Math.round(lerp(178, 116, t))})`);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // Sun
    if (altitude < 0.7) {
      const sunAlpha = clamp(1 - altitude / 0.7, 0, 1);
      const sx = LOGICAL_W * 0.8;
      const sy = 120 + altitude * 90;
      const pulse = 1 + Math.sin(tNow * 1.4) * 0.04;
      const halo = ctx.createRadialGradient(sx, sy, 8, sx, sy, 120 * pulse);
      halo.addColorStop(0, `rgba(255, 247, 194, ${0.9 * sunAlpha})`);
      halo.addColorStop(0.35, `rgba(253, 224, 71, ${0.35 * sunAlpha})`);
      halo.addColorStop(1, "rgba(251, 146, 60, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(sx, sy, 120 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 251, 220, ${sunAlpha})`;
      ctx.beginPath();
      ctx.arc(sx, sy, 26, 0, Math.PI * 2);
      ctx.fill();
    }

    // Stars
    const starAlpha = clamp((altitude - 0.3) / 0.5, 0, 1);
    if (starAlpha > 0.01) {
      for (const s of stars) {
        const tw = 0.55 + 0.45 * Math.sin(tNow * 2.2 + s.phase);
        ctx.fillStyle = `rgba(255,255,255,${starAlpha * tw})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Clouds
    for (const c of clouds) {
      const yPos = c.y + Math.sin(tNow * 0.7 + c.bob) * 4 + (cameraY * 0.12) % 600;
      if (yPos > LOGICAL_H + 80) continue;
      ctx.save();
      ctx.translate(c.x, yPos);
      ctx.scale(c.scale, c.scale);
      ctx.globalAlpha = c.alpha * (1 - starAlpha * 0.55);
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.beginPath();
      ctx.arc(0, 0, 24, 0, Math.PI * 2);
      ctx.arc(26, -7, 30, 0, Math.PI * 2);
      ctx.arc(56, 0, 22, 0, Math.PI * 2);
      ctx.arc(-20, 4, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // Birds
    const birdAlpha = clamp(1 - altitude / 0.65, 0, 1) * 0.55;
    if (birdAlpha > 0.02) {
      ctx.strokeStyle = `rgba(30, 41, 59, ${birdAlpha})`;
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      for (const bd of birds) {
        const flap = Math.sin(tNow * 6 + bd.phase) * 5;
        ctx.save();
        ctx.translate(bd.x, bd.y + cameraY * 0.08);
        ctx.scale(bd.scale, bd.scale);
        ctx.beginPath();
        ctx.moveTo(-10, flap);
        ctx.quadraticCurveTo(-4, -5, 0, 0);
        ctx.quadraticCurveTo(4, -5, 10, flap);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  function render(tNow) {
    drawBackground(tNow);

    const shakeX = screenShake > 0 ? (Math.random() - 0.5) * screenShake : 0;
    const shakeY = screenShake > 0 ? (Math.random() - 0.5) * screenShake : 0;

    ctx.save();
    ctx.translate(shakeX, cameraY + shakeY);

    // Ground platform
    const groundTop = GROUND_Y + BASE_HEIGHT;
    const groundGrad = ctx.createLinearGradient(0, groundTop, 0, groundTop + 120);
    groundGrad.addColorStop(0, "#334155");
    groundGrad.addColorStop(0.45, "#1e293b");
    groundGrad.addColorStop(1, "#0f172a");
    ctx.fillStyle = groundGrad;
    ctx.fillRect(-100, groundTop, LOGICAL_W + 200, 260);

    const turfGrad = ctx.createLinearGradient(0, groundTop - 4, 0, groundTop + 12);
    turfGrad.addColorStop(0, "#4ade80");
    turfGrad.addColorStop(1, "#15803d");
    ctx.fillStyle = turfGrad;
    ctx.fillRect(-100, groundTop - 4, LOGICAL_W + 200, 12);

    ctx.strokeStyle = "#86efac";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    for (const g of grassBlades) {
      const sway = Math.sin(tNow * 2.2 + g.phase) * 3.5;
      ctx.beginPath();
      ctx.moveTo(g.x, groundTop - 2);
      ctx.quadraticCurveTo(g.x + sway * 0.4, groundTop - 2 - g.h * 0.6, g.x + sway, groundTop - 2 - g.h);
      ctx.stroke();
    }

    // Pedestal base
    if (blocks.length > 0) {
      const base = blocks[0];
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.beginPath();
      ctx.ellipse(base.x, groundTop + 2, base.w * 0.56, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      drawBlock(base.x, base.y, base.w, base.h, base.color, "rect", true, false, null, base.state || "completed");

      // Visible Centre-of-Mass (COM) marker relative to the supporting edges
      if (blocks.length > 1) {
        const stab = computeStability();
        const leftEdge = base.x - base.w / 2;
        const rightEdge = base.x + base.w / 2;
        const comClampedX = clamp(stab.comX, leftEdge - 14, rightEdge + 14);
        const inside = stab.comX >= leftEdge && stab.comX <= rightEdge;
        const markerColor = inside ? (stab.pct >= 50 ? "#34d399" : "#fbbf24") : "#f87171";

        ctx.save();
        ctx.strokeStyle = markerColor;
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(comClampedX, base.y - 26);
        ctx.lineTo(comClampedX, base.y + base.h - 6);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = markerColor;
        ctx.beginPath();
        ctx.moveTo(comClampedX, base.y + base.h - 14);
        ctx.lineTo(comClampedX + 5, base.y + base.h - 8);
        ctx.lineTo(comClampedX, base.y + base.h - 2);
        ctx.lineTo(comClampedX - 5, base.y + base.h - 8);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // Stacked tower with balance tilt
    ctx.save();
    ctx.translate(CENTER_X, GROUND_Y);
    ctx.rotate(towerTilt);
    for (let i = 1; i < blocks.length; i++) {
      const b = blocks[i];
      drawBlock(b.x - CENTER_X, b.y - GROUND_Y, b.w, b.h, b.color, b.shape, false, b.perfect, b.weight, b.state || "completed");
    }
    ctx.restore();

    // Active block + transparent landing preview
    if (activeBlock) {
      if (mode === "playing") {
        const top = blocks[blocks.length - 1];
        const hits =
          activeBlock.x + activeBlock.w / 2 > top.x - top.w / 2 &&
          activeBlock.x - activeBlock.w / 2 < top.x + top.w / 2;
        const previewY = hits ? top.y - activeBlock.h : groundTop - activeBlock.h;

        ctx.save();
        ctx.strokeStyle = hits ? "rgba(255,255,255,0.24)" : "rgba(248,113,113,0.32)";
        ctx.setLineDash([5, 6]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(activeBlock.x, activeBlock.y + activeBlock.h);
        ctx.lineTo(activeBlock.x, previewY);
        ctx.stroke();

        ctx.globalAlpha = 0.28;
        drawBlock(activeBlock.x, previewY, activeBlock.w, activeBlock.h, hits ? activeBlock.color : "#f87171", activeBlock.shape, false, false, null);
        ctx.globalAlpha = 0.72;
        ctx.strokeStyle = hits ? "rgba(255,255,255,0.85)" : "rgba(248,113,113,0.92)";
        buildBlockPath(activeBlock.x - activeBlock.w / 2, previewY, activeBlock.w, activeBlock.h, activeBlock.shape, false);
        ctx.stroke();
        ctx.restore();

        // Short first-interaction hint removed automatically after the first successful drop
        if (!firstDropDone) {
          ctx.save();
          const hx = clamp(activeBlock.x, 150, LOGICAL_W - 150);
          const hy = Math.max(58, activeBlock.y - 18);
          const label = "Align & click or press Space to drop";
          ctx.font = "700 13px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
          const tw = ctx.measureText(label).width;
          ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
          ctx.beginPath();
          ctx.roundRect(hx - tw / 2 - 12, hy - 14, tw + 24, 26, 8);
          ctx.fill();
          ctx.strokeStyle = "rgba(56, 189, 248, 0.75)";
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = "#f8fafc";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(label, hx, hy - 1);
          ctx.restore();
        }
      }
      drawBlock(activeBlock.x, activeBlock.y, activeBlock.w, activeBlock.h, activeBlock.color, activeBlock.shape, false, false, activeBlock.weight, activeBlock.state || "selected");
    }

    // Debris
    for (const d of debris) {
      ctx.save();
      ctx.translate(d.x, d.y + d.h / 2);
      ctx.rotate(d.angle);
      drawBlock(0, -d.h / 2, d.w, d.h, d.color, d.shape || "rect", false, false, null);
      ctx.restore();
    }

    // Particles
    for (const p of particles) {
      const a = clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // Subtle 960x540 corner ticks so all 4 corners can be verified at any size
    drawCornerMarkers();
  }

  // ---------------------------------------------------------------------------
  // Single requestAnimationFrame Loop
  // ---------------------------------------------------------------------------
  let lastFrame = performance.now();

  function tick(now) {
    const dt = Math.min((now - lastFrame) / 1000, 0.05);
    lastFrame = now;

    update(dt);
    render(now * 0.001);

    requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------------------
  // Unified Actions (shared by keyboard & pointer)
  // ---------------------------------------------------------------------------
  function clearHeldInputs() {
    keys.left = false;
    keys.right = false;
  }

  function actionMoveTo(logicalX) {
    if (mode !== "playing" || !activeBlock) return;
    activeBlock.x = clamp(logicalX, activeBlock.minX, activeBlock.maxX);
    manualControl = true;
  }

  function actionPrimary() {
    if (mode === "playing") dropBlock();
    else if (mode === "menu" || mode === "gameover") startGame();
  }

  function actionRetry() {
    clearHeldInputs();
    startGame(currentLevel);
  }

  function actionNextLevel() {
    clearHeldInputs();
    startGame(currentLevel + 1);
  }

  // Clear stuck held inputs on window blur / tab switch
  window.addEventListener("blur", clearHeldInputs);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearHeldInputs();
  });

  // ---------------------------------------------------------------------------
  // Input Events (mapped through canvas bounding rectangle -> unified actions)
  // ---------------------------------------------------------------------------
  canvas.addEventListener("pointermove", (e) => {
    const pt = mapPointerToLogical(e);
    pointerReadoutEl.textContent = `Pointer: ${Math.round(pt.x)}, ${Math.round(pt.y)}`;

    if (e.pointerType === "touch") return;
    actionMoveTo(pt.x);
  });

  canvas.addEventListener("pointerleave", () => {
    pointerReadoutEl.textContent = "Pointer: —";
  });

  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const pt = mapPointerToLogical(e);
    pointerReadoutEl.textContent = `Pointer: ${Math.round(pt.x)}, ${Math.round(pt.y)}`;
    if (mode === "playing") {
      actionPrimary();
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.code === "ArrowLeft" || e.code === "KeyA") {
      e.preventDefault();
      keys.left = true;
    } else if (e.code === "ArrowRight" || e.code === "KeyD") {
      e.preventDefault();
      keys.right = true;
    } else if (e.code === "Space" || e.code === "ArrowDown") {
      e.preventDefault();
      if (e.repeat) return;
      actionPrimary();
    } else if (e.code === "KeyR" && (mode === "playing" || mode === "gameover")) {
      actionRetry();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = false;
    else if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = false;
  });

  startBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    clearHeldInputs();
    startGame(1);
  });

  if (nextLevelBtn) {
    nextLevelBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      actionNextLevel();
    });
  }

  retryBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    actionRetry();
  });

  retryTopBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    actionRetry();
  });

  // Initial setup
  bestEl.textContent = best;
  initEnvironment();
  configureCanvas();

  blocks = [
    { x: CENTER_X, y: GROUND_Y, w: BASE_WIDTH, h: BASE_HEIGHT, shape: "rect", weight: WEIGHTS[1], color: "#334155", isBase: true, perfect: false },
    { x: CENTER_X, y: GROUND_Y - 28, w: 176, h: 28, shape: "bevel", weight: WEIGHTS[2], color: PALETTE[0], isBase: false, perfect: false },
    { x: CENTER_X + 8, y: GROUND_Y - 54, w: 150, h: 26, shape: "trapezoid", weight: WEIGHTS[1], color: PALETTE[3], isBase: false, perfect: false },
    { x: CENTER_X - 6, y: GROUND_Y - 84, w: 130, h: 30, shape: "notch", weight: WEIGHTS[0], color: PALETTE[6], isBase: false, perfect: true }
  ];

  requestAnimationFrame(tick);
})();
