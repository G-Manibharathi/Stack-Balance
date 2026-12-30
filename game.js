(() => {
  "use strict";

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
  const nextWeightEl = document.getElementById("next-weight");
  const restartIconBtn = document.getElementById("restart-icon-btn");
  const toastEl = document.getElementById("toast");

  const startOverlay = document.getElementById("start-overlay");
  const startBtn = document.getElementById("start-btn");
  const gameoverOverlay = document.getElementById("gameover-overlay");
  const gameoverTitleEl = document.getElementById("gameover-title");
  const retryBtn = document.getElementById("retry-btn");
  const finalHeightEl = document.getElementById("final-height");
  const finalBestEl = document.getElementById("final-best");
  const finalStabilityEl = document.getElementById("final-stability");
  const finalPerfectEl = document.getElementById("final-perfect");

  // ---------------------------------------------------------------------------
  // Constants
  // ---------------------------------------------------------------------------
  const STORAGE_KEY = "stack_balance_original_best";
  const BASE_WIDTH = 220;
  const BASE_HEIGHT = 44;
  const WORLD_GROUND_Y = 0; // Top surface of the pedestal
  const PERFECT_TOLERANCE = 6;
  const MIN_BLOCK_WIDTH = 16;
  const GRAVITY = 1550;
  const MAX_FALL_SPEED = 1100;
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
  let width = 0;
  let height = 0;
  let dpr = 1;

  // "menu" | "playing" | "dropping" | "collapsing" | "gameover"
  let mode = "menu";

  let blocks = [];
  let debris = [];
  let particles = [];
  let clouds = [];
  let stars = [];
  let birds = [];
  let grassBlades = [];

  let activeBlock = null;
  let moveDir = 1;
  let autoSpeed = 210;
  let manualControl = false;
  const keys = { left: false, right: false };

  let best = parseInt(localStorage.getItem(STORAGE_KEY) || "0", 10) || 0;
  let perfectCount = 0;
  let lastStabilityPct = 100;
  let collapseReason = "Tower Collapsed";
  let collapseTimer = 0;

  let cameraY = 0;
  let targetCameraY = 0;
  let towerTilt = 0;
  let towerTiltTarget = 0;
  let towerTiltVel = 0;
  let screenShake = 0;
  let toastTimer = 0;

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

  // ---------------------------------------------------------------------------
  // Environment Setup & Resize
  // ---------------------------------------------------------------------------
  function initEnvironment() {
    clouds = [];
    for (let i = 0; i < 8; i++) {
      clouds.push({
        x: Math.random() * width,
        y: Math.random() * height * 0.68,
        scale: 0.55 + Math.random() * 0.9,
        speed: 8 + Math.random() * 12,
        alpha: 0.55 + Math.random() * 0.35,
        bob: Math.random() * Math.PI * 2
      });
    }
    stars = [];
    for (let i = 0; i < 70; i++) {
      stars.push({
        x: Math.random() * width,
        y: Math.random() * height * 0.72,
        r: 0.8 + Math.random() * 1.7,
        phase: Math.random() * Math.PI * 2
      });
    }
    birds = [];
    for (let i = 0; i < 4; i++) {
      birds.push({
        x: Math.random() * width,
        y: height * (0.14 + Math.random() * 0.28),
        speed: 24 + Math.random() * 22,
        scale: 0.7 + Math.random() * 0.45,
        phase: Math.random() * Math.PI * 2
      });
    }
    grassBlades = [];
    for (let x = -460; x <= 460; x += 14) {
      grassBlades.push({
        x: x + (Math.random() - 0.5) * 6,
        h: 7 + Math.random() * 8,
        phase: Math.random() * Math.PI * 2
      });
    }
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    initEnvironment();
  }

  window.addEventListener("resize", resize);
  resize();

  // ---------------------------------------------------------------------------
  // Tower Stability Calculation (Weighted Center of Mass)
  // ---------------------------------------------------------------------------
  function computeStability() {
    if (blocks.length <= 1) {
      return { comX: 0, offsetRatio: 0, pct: 100 };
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

    const comX = totalMass > 0 ? sumX / totalMass : 0;
    const halfSupport = Math.max(base.w * 0.5, 20);
    const offsetRatio = (comX - base.x) / halfSupport;
    const pct = Math.round(clamp((1 - Math.abs(offsetRatio)) * 100, 0, 100));
    return { comX, offsetRatio, pct };
  }

  function updateHUD() {
    const towerHeight = Math.max(0, blocks.length - 1);
    heightEl.textContent = towerHeight;
    bestEl.textContent = best;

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
  function spawnBlock() {
    const top = blocks[blocks.length - 1];
    const shape = SHAPES[Math.floor(Math.random() * SHAPES.length)];
    const weight = WEIGHTS[Math.floor(Math.random() * WEIGHTS.length)];
    const h = Math.round(22 + Math.random() * 18);
    const wFactor = 0.78 + Math.random() * 0.42;
    const w = clamp(Math.round(top.w * wFactor), 44, Math.min(BASE_WIDTH, width * 0.54));
    const travelRange = Math.min(width * 0.42, 230);

    moveDir = Math.random() < 0.5 ? 1 : -1;
    autoSpeed = 200 + Math.min((blocks.length - 1) * 8, 220);

    activeBlock = {
      x: manualControl ? 0 : -moveDir * travelRange,
      y: top.y - (h * 3 + 40),
      w,
      h,
      shape,
      weight,
      color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
      vy: 0,
      travelRange
    };
    updateHUD();
  }

  function startGame() {
    blocks = [
      {
        x: 0,
        y: WORLD_GROUND_Y,
        w: Math.min(BASE_WIDTH, width * 0.58),
        h: BASE_HEIGHT,
        shape: "rect",
        weight: WEIGHTS[1],
        color: "#334155",
        isBase: true,
        perfect: false
      }
    ];
    debris = [];
    particles = [];
    perfectCount = 0;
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
    hudEl.classList.remove("hidden");

    spawnBlock();
  }

  function triggerCollapse(reason) {
    if (mode === "collapsing" || mode === "gameover") return;
    collapseReason = reason;
    mode = "collapsing";
    collapseTimer = 1.05;
    screenShake = 11;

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

  function showGameOver() {
    mode = "gameover";
    const towerHeight = Math.max(0, blocks.length - 1);
    if (towerHeight > best) {
      best = towerHeight;
      localStorage.setItem(STORAGE_KEY, String(best));
    }
    gameoverTitleEl.textContent = collapseReason;
    finalHeightEl.textContent = towerHeight;
    finalBestEl.textContent = best;
    finalStabilityEl.textContent = `${lastStabilityPct}%`;
    finalPerfectEl.textContent = perfectCount;
    bestEl.textContent = best;
    gameoverOverlay.classList.remove("hidden");
  }

  function dropBlock() {
    if (mode !== "playing" || !activeBlock) return;
    mode = "dropping";
    activeBlock.vy = DROP_IMPULSE;
  }

  function resolveLanding() {
    const top = blocks[blocks.length - 1];
    const b = activeBlock;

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
      blocks.push({
        x: top.x,
        y: landingY,
        w: b.w,
        h: b.h,
        shape: b.shape,
        weight: b.weight,
        color: b.color,
        isBase: false,
        perfect: true
      });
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

      blocks.push({
        x: (overlapLeft + overlapRight) / 2,
        y: landingY,
        w: overlapW,
        h: b.h,
        shape: b.shape,
        weight: b.weight,
        color: b.color,
        isBase: false,
        perfect: false
      });

      spawnParticles((overlapLeft + overlapRight) / 2, landingY + b.h / 2, b.color, 9);
      screenShake = 4 * b.weight.mult;
    }

    const towerHeight = Math.max(0, blocks.length - 1);
    if (towerHeight > best) {
      best = towerHeight;
      localStorage.setItem(STORAGE_KEY, String(best));
    }

    activeBlock = null;
    const stab = computeStability();
    towerTiltTarget = clamp(stab.offsetRatio, -1.1, 1.1) * MAX_TILT;
    targetCameraY = Math.max(0, (blocks.length - 5) * 30);

    if (Math.abs(stab.offsetRatio) >= 1) {
      updateHUD();
      triggerCollapse("Tower Tipped Over!");
      return;
    }

    mode = "playing";
    spawnBlock();
  }

  // ---------------------------------------------------------------------------
  // Single Update Step
  // ---------------------------------------------------------------------------
  function update(dt) {
    // Environment drift
    for (const c of clouds) {
      c.x += c.speed * dt;
      if (c.x - 130 * c.scale > width) {
        c.x = -150 * c.scale;
        c.y = Math.random() * height * 0.65;
      }
    }
    for (const bd of birds) {
      bd.x += bd.speed * dt;
      if (bd.x > width + 40) {
        bd.x = -40;
        bd.y = height * (0.12 + Math.random() * 0.3);
      }
    }

    cameraY = lerp(cameraY, targetCameraY, Math.min(1, dt * 6));

    // Tower balance sway
    if (mode === "playing" || mode === "dropping") {
      const force = (towerTiltTarget - towerTilt) * 14;
      towerTiltVel = (towerTiltVel + force * dt) * Math.pow(0.99, dt * 60);
      towerTilt += towerTiltVel * dt;
    }

    // Active block control / physics
    if (mode === "playing" && activeBlock) {
      const kDir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      if (kDir !== 0) {
        manualControl = true;
        activeBlock.x = clamp(activeBlock.x + kDir * 360 * dt, -activeBlock.travelRange, activeBlock.travelRange);
      } else if (!manualControl) {
        activeBlock.x += moveDir * autoSpeed * dt;
        if (activeBlock.x > activeBlock.travelRange) {
          activeBlock.x = activeBlock.travelRange;
          moveDir = -1;
        } else if (activeBlock.x < -activeBlock.travelRange) {
          activeBlock.x = -activeBlock.travelRange;
          moveDir = 1;
        }
      }
    } else if (mode === "dropping" && activeBlock) {
      const prevBottom = activeBlock.y + activeBlock.h;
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
      } else if (newBottom >= WORLD_GROUND_Y + BASE_HEIGHT) {
        activeBlock.y = WORLD_GROUND_Y + BASE_HEIGHT - activeBlock.h;
        activeBlock.vy = 0;
        resolveLanding();
      }
    } else if (mode === "collapsing") {
      collapseTimer -= dt;
      if (collapseTimer <= 0) {
        showGameOver();
      }
    }

    // Debris with ground bounce
    const floorY = WORLD_GROUND_Y + BASE_HEIGHT;
    for (let i = debris.length - 1; i >= 0; i--) {
      const d = debris[i];
      d.vy += GRAVITY * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.angle += d.vAngle * dt;
      if (d.y + d.h > floorY && Math.abs(d.x) < width) {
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
      if (d.y > cameraY + height + 300) {
        debris.splice(i, 1);
      }
    }

    // Particles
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
  // Drawing Helpers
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

  function drawBlock(x, y, w, h, color, shape = "rect", isBase = false, perfect = false, weight = null) {
    const left = x - w / 2;
    buildBlockPath(left, y, w, h, shape, isBase);
    ctx.fillStyle = color;
    ctx.fill();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = "rgba(255,255,255,0.24)";
    ctx.fillRect(left, y, w, 6);
    ctx.fillStyle = shadeHex(color, -32);
    ctx.fillRect(left, y + h - 5, w, 5);
    ctx.restore();

    if (perfect) {
      buildBlockPath(left, y, w, h, shape, isBase);
      ctx.strokeStyle = "rgba(254, 240, 138, 0.92)";
      ctx.lineWidth = 2;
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

  function drawBackground(tNow) {
    const altitude = clamp(cameraY / 1400, 0, 1);
    const grad = ctx.createLinearGradient(0, 0, 0, height);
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
    ctx.fillRect(0, 0, width, height);

    // Sun
    if (altitude < 0.7) {
      const sunAlpha = clamp(1 - altitude / 0.7, 0, 1);
      const sx = width * 0.78;
      const sy = height * 0.22 + altitude * 120;
      const pulse = 1 + Math.sin(tNow * 1.4) * 0.04;
      const halo = ctx.createRadialGradient(sx, sy, 10, sx, sy, 140 * pulse);
      halo.addColorStop(0, `rgba(255, 247, 194, ${0.9 * sunAlpha})`);
      halo.addColorStop(0.35, `rgba(253, 224, 71, ${0.35 * sunAlpha})`);
      halo.addColorStop(1, "rgba(251, 146, 60, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(sx, sy, 140 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 251, 220, ${sunAlpha})`;
      ctx.beginPath();
      ctx.arc(sx, sy, 30, 0, Math.PI * 2);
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

    // Fluffy clouds
    for (const c of clouds) {
      const yPos = c.y + Math.sin(tNow * 0.7 + c.bob) * 5 + (cameraY * 0.12) % (height * 1.3);
      if (yPos > height + 80) continue;
      ctx.save();
      ctx.translate(c.x, yPos);
      ctx.scale(c.scale, c.scale);
      ctx.globalAlpha = c.alpha * (1 - starAlpha * 0.55);
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.arc(28, -8, 32, 0, Math.PI * 2);
      ctx.arc(60, 0, 24, 0, Math.PI * 2);
      ctx.arc(-22, 5, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // Distant birds
    const birdAlpha = clamp(1 - altitude / 0.65, 0, 1) * 0.55;
    if (birdAlpha > 0.02) {
      ctx.strokeStyle = `rgba(30, 41, 59, ${birdAlpha})`;
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      for (const bd of birds) {
        const flap = Math.sin(tNow * 6 + bd.phase) * 5;
        ctx.save();
        ctx.translate(bd.x, bd.y + cameraY * 0.1);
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

    const originX = width / 2;
    const originY = height - 115;
    const shakeX = screenShake > 0 ? (Math.random() - 0.5) * screenShake : 0;
    const shakeY = screenShake > 0 ? (Math.random() - 0.5) * screenShake : 0;

    ctx.save();
    ctx.translate(originX + shakeX, originY + cameraY + shakeY);

    // Ground platform
    const groundGrad = ctx.createLinearGradient(0, BASE_HEIGHT, 0, BASE_HEIGHT + 180);
    groundGrad.addColorStop(0, "#334155");
    groundGrad.addColorStop(0.3, "#1e293b");
    groundGrad.addColorStop(1, "#0f172a");
    ctx.fillStyle = groundGrad;
    ctx.fillRect(-width, BASE_HEIGHT, width * 2, 260);

    const turfGrad = ctx.createLinearGradient(0, BASE_HEIGHT - 4, 0, BASE_HEIGHT + 12);
    turfGrad.addColorStop(0, "#4ade80");
    turfGrad.addColorStop(1, "#15803d");
    ctx.fillStyle = turfGrad;
    ctx.fillRect(-width, BASE_HEIGHT - 4, width * 2, 14);

    ctx.strokeStyle = "#86efac";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    for (const g of grassBlades) {
      const sway = Math.sin(tNow * 2.2 + g.phase) * 3.5;
      ctx.beginPath();
      ctx.moveTo(g.x, BASE_HEIGHT - 2);
      ctx.quadraticCurveTo(g.x + sway * 0.4, BASE_HEIGHT - 2 - g.h * 0.6, g.x + sway, BASE_HEIGHT - 2 - g.h);
      ctx.stroke();
    }

    // Pedestal base
    if (blocks.length > 0) {
      const base = blocks[0];
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.beginPath();
      ctx.ellipse(base.x, BASE_HEIGHT + 2, base.w * 0.56, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      drawBlock(base.x, base.y, base.w, base.h, base.color, "rect", true, false, null);
    }

    // Stacked tower with balance tilt
    ctx.save();
    ctx.translate(0, WORLD_GROUND_Y);
    ctx.rotate(towerTilt);
    for (let i = 1; i < blocks.length; i++) {
      const b = blocks[i];
      drawBlock(b.x, b.y - WORLD_GROUND_Y, b.w, b.h, b.color, b.shape, false, b.perfect, b.weight);
    }
    ctx.restore();

    // Active block + transparent landing preview
    if (activeBlock) {
      if (mode === "playing") {
        const top = blocks[blocks.length - 1];
        const hits =
          activeBlock.x + activeBlock.w / 2 > top.x - top.w / 2 &&
          activeBlock.x - activeBlock.w / 2 < top.x + top.w / 2;
        const previewY = hits ? top.y - activeBlock.h : WORLD_GROUND_Y + BASE_HEIGHT - activeBlock.h;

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
      }
      drawBlock(activeBlock.x, activeBlock.y, activeBlock.w, activeBlock.h, activeBlock.color, activeBlock.shape, false, false, activeBlock.weight);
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
  // Input Events
  // ---------------------------------------------------------------------------
  canvas.addEventListener("pointermove", (e) => {
    if (mode !== "playing" || !activeBlock || e.pointerType === "touch") return;
    const rect = canvas.getBoundingClientRect();
    activeBlock.x = clamp(e.clientX - rect.left - rect.width / 2, -activeBlock.travelRange, activeBlock.travelRange);
    manualControl = true;
  });

  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (mode === "playing") dropBlock();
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
      if (mode === "playing") dropBlock();
      else if (mode === "menu" || mode === "gameover") startGame();
    } else if (e.code === "KeyR" && (mode === "playing" || mode === "gameover")) {
      startGame();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = false;
    else if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = false;
  });

  startBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    startGame();
  });

  retryBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    startGame();
  });

  restartIconBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    startGame();
  });

  // Initial decorative stack on the title screen
  bestEl.textContent = best;
  blocks = [
    { x: 0, y: WORLD_GROUND_Y, w: Math.min(BASE_WIDTH, width * 0.58), h: BASE_HEIGHT, shape: "rect", weight: WEIGHTS[1], color: "#334155", isBase: true, perfect: false },
    { x: 0, y: WORLD_GROUND_Y - 30, w: 176, h: 30, shape: "bevel", weight: WEIGHTS[2], color: PALETTE[0], isBase: false, perfect: false },
    { x: 8, y: WORLD_GROUND_Y - 58, w: 152, h: 28, shape: "trapezoid", weight: WEIGHTS[1], color: PALETTE[3], isBase: false, perfect: false },
    { x: -6, y: WORLD_GROUND_Y - 90, w: 132, h: 32, shape: "notch", weight: WEIGHTS[0], color: PALETTE[6], isBase: false, perfect: true }
  ];

  requestAnimationFrame(tick);
})();
