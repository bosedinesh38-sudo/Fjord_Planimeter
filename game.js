/* ============================================================
   FJORD PLANIMETER — Glacier-Floe Trace-Driven Arcade Game
   Pure HTML5 Canvas + Web Audio API + Exact Planimeter Math
   ============================================================ */

(() => {
  'use strict';

  const STORAGE_KEY = 'fjord_planimeter_best_v1';

  const COLORS = {
    skyTop: '#16354d',
    skyMid: '#3f7696',
    skyLow: '#9ac6d8',
    skyHorizon: '#f2d9bf',
    waterTop: '#1a5a75',
    waterMid: '#0e3a52',
    waterDeep: '#071d2c',
    iceTop: '#e7f5fb',
    iceTopAlt: '#dceef6',
    iceSide: '#63b4cc',
    iceSideDark: '#2c7691',
    iceSubmerged: 'rgba(26, 98, 124, 0.55)',
    gridLine: 'rgba(25, 78, 104, 0.22)',
    gridDot: 'rgba(18, 66, 90, 0.42)',
    capturedFill: 'rgba(30, 108, 134, 0.42)',
    capturedBorder: 'rgba(217, 173, 95, 0.6)',
    holeDeep: '#0b354a',
    holeRim: '#8ad2e6',
    brass: '#d9ad5f',
    brassBright: '#f4d38c',
    brassDark: '#7a5820',
    steel: '#264457',
    steelLight: '#9bc4d8',
    traceLine: '#57e0f2',
    traceExact: '#5ef0a8',
    traceOver: '#ff6e6e',
    pinRed: '#f06449',
    crystal: '#ffd26b',
  };

  /* ------------------------------------------------------------
     1. PROCEDURAL WEB AUDIO FOLEY ENGINE
     ------------------------------------------------------------ */
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.unlocked = false;
    }

    unlock() {
      if (this.unlocked) {
        if (this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        return;
      }
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this.unlocked = true;
      } catch {
        // Web Audio unavailable — fail silently
      }
    }

    toggleMute() {
      this.muted = !this.muted;
      return this.muted;
    }

    _canPlay() {
      return !this.muted && this.ctx && this.ctx.state === 'running';
    }

    _tone(freq, endFreq, dur, type = 'sine', vol = 0.08, delay = 0) {
      if (!this._canPlay()) return;
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq && endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    _noise(dur, filterFreq, vol = 0.05, delay = 0) {
      if (!this._canPlay()) return;
      const sampleRate = this.ctx.sampleRate;
      const length = Math.max(1, Math.floor(sampleRate * dur));
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / length);
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(filterFreq, this.ctx.currentTime + delay);
      const gain = this.ctx.createGain();
      const now = this.ctx.currentTime + delay;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(now);
    }

    playPinPlant() {
      this._tone(340, 190, 0.09, 'triangle', 0.11);
      this._tone(680, 520, 0.06, 'sine', 0.06);
    }

    playStep(stepIndex) {
      const semitones = Math.min(stepIndex, 14);
      const base = 440 * Math.pow(2, (semitones % 12) / 12);
      this._tone(base, base * 1.06, 0.055, 'triangle', 0.055);
    }

    playUndo() {
      this._tone(300, 210, 0.055, 'sine', 0.05);
    }

    playCancel() {
      this._tone(260, 150, 0.1, 'triangle', 0.06);
    }

    playExactMatch(combo) {
      const root = 392 * Math.pow(2, Math.min(combo - 1, 6) * 0.08);
      this._tone(root, root, 0.34, 'triangle', 0.11, 0);
      this._tone(root * 1.25, root * 1.25, 0.38, 'sine', 0.09, 0.055);
      this._tone(root * 1.5, root * 1.5, 0.44, 'sine', 0.09, 0.11);
      this._tone(root * 2.0, root * 2.0, 0.55, 'sine', 0.07, 0.16);
      this._noise(0.22, 2600, 0.03, 0.02);
    }

    playCrystalBonus() {
      this._tone(1046, 1568, 0.25, 'sine', 0.08, 0.08);
      this._tone(1318, 1975, 0.3, 'sine', 0.06, 0.14);
    }

    playMismatch() {
      this._tone(195, 118, 0.24, 'sawtooth', 0.07);
      this._tone(155, 98, 0.28, 'triangle', 0.09, 0.04);
      this._noise(0.18, 650, 0.055);
    }

    playSectorClear() {
      const notes = [392, 493.88, 587.33, 783.99];
      notes.forEach((n, idx) => {
        this._tone(n, n * 1.005, 0.5, 'triangle', 0.095, idx * 0.08);
      });
      this._noise(0.45, 900, 0.045, 0.05);
    }

    playCalvingDistant() {
      this._noise(0.95, 220, 0.038);
      this._tone(78, 46, 0.65, 'sine', 0.04);
    }

    playCrackWarning() {
      this._tone(520, 320, 0.12, 'square', 0.025);
    }

    playTick(urgent) {
      this._tone(urgent ? 980 : 720, urgent ? 660 : 540, 0.03, 'triangle', urgent ? 0.048 : 0.025);
    }

    playGameOver() {
      const notes = [392, 349.23, 311.13, 261.63];
      notes.forEach((n, idx) => {
        this._tone(n, n * 0.98, 0.42, 'triangle', 0.085, idx * 0.14);
      });
    }
  }

  /* ------------------------------------------------------------
     2. EXACT PLANIMETER & GRID GEOMETRY MATH
     ------------------------------------------------------------ */
  const GridMath = {
    vertexKey(x, y) {
      return `${x},${y}`;
    },

    // Exact signed Shoelace area for any polyline (closed)
    signedShoelace(points) {
      if (points.length < 3) return 0;
      let sum = 0;
      for (let i = 0; i < points.length; i++) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        sum += a.x * b.y - b.x * a.y;
      }
      return sum * 0.5;
    },

    // Point-in-polygon (ray casting) for cell center test
    pointInPolygon(px, py, poly) {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i].x, yi = poly[i].y;
        const xj = poly[j].x, yj = poly[j].y;
        const intersect =
          yi > py !== yj > py &&
          px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
        if (intersect) inside = !inside;
      }
      return inside;
    },

    // Analyze enclosed grid cells for a closed polygon
    evaluateLoop(poly, cells, cols, rows) {
      if (poly.length < 3) {
        return { rawArea: 0, solidCells: [], allCells: [], solidCount: 0, hasCrystal: false, crystalCells: [] };
      }
      const rawArea = Math.abs(this.signedShoelace(poly));
      const allCells = [];
      const solidCells = [];
      let minX = cols, maxX = 0, minY = rows, maxY = 0;
      for (const p of poly) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const cStart = Math.max(0, Math.floor(minX));
      const cEnd = Math.min(cols - 1, Math.ceil(maxX) - 1);
      const rStart = Math.max(0, Math.floor(minY));
      const rEnd = Math.min(rows - 1, Math.ceil(maxY) - 1);

      for (let r = rStart; r <= rEnd; r++) {
        for (let c = cStart; c <= cEnd; c++) {
          if (this.pointInPolygon(c + 0.5, r + 0.5, poly)) {
            const cell = cells[r][c];
            allCells.push({ c, r });
            if (cell.state === 'solid') {
              solidCells.push({ c, r });
            }
          }
        }
      }
      return {
        rawArea,
        solidCells,
        allCells,
        solidCount: solidCells.length,
      };
    },

    // Check if grid edge between adjacent vertices is allowed (touches at least one non-hole cell)
    isEdgeTraversable(x1, y1, x2, y2, cells, cols, rows) {
      if (Math.abs(x1 - x2) + Math.abs(y1 - y2) !== 1) return false;
      if (x1 < 0 || x1 > cols || x2 < 0 || x2 > cols) return false;
      if (y1 < 0 || y1 > rows || y2 < 0 || y2 > rows) return false;
      if (y1 === y2) {
        // Horizontal edge at row y1 between col min(x1,x2)
        const c = Math.min(x1, x2);
        const topOk = y1 - 1 >= 0 && cells[y1 - 1][c].state !== 'hole';
        const botOk = y1 < rows && cells[y1][c].state !== 'hole';
        return topOk || botOk;
      } else {
        // Vertical edge at col x1 between row min(y1,y2)
        const r = Math.min(y1, y2);
        const leftOk = x1 - 1 >= 0 && cells[r][x1 - 1].state !== 'hole';
        const rightOk = x1 < cols && cells[r][x1].state !== 'hole';
        return leftOk || rightOk;
      }
    },

    // Check if vertex sits on the corner of at least one non-hole cell
    isVertexValid(x, y, cells, cols, rows) {
      if (x < 0 || x > cols || y < 0 || y > rows) return false;
      const checks = [
        [x - 1, y - 1],
        [x, y - 1],
        [x - 1, y],
        [x, y],
      ];
      for (const [c, r] of checks) {
        if (c >= 0 && c < cols && r >= 0 && r < rows && cells[r][c].state !== 'hole') {
          return true;
        }
      }
      return false;
    },

    // Generate a guaranteed-solvable target area on remaining solid cells
    pickSolvableTarget(cells, cols, rows, minArea, maxArea) {
      const solidList = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (cells[r][c].state === 'solid') {
            solidList.push({ c, r });
          }
        }
      }
      if (solidList.length === 0) return 0;

      // Try several clean candidate shapes: rectangles & grown polyominoes
      const targetDesired = Math.min(
        solidList.length,
        minArea + Math.floor(Math.random() * Math.max(1, maxArea - minArea + 1))
      );

      // Shuffle seeds
      for (let attempt = 0; attempt < 28; attempt++) {
        const seed = solidList[Math.floor(Math.random() * solidList.length)];
        const visited = new Set([`${seed.c},${seed.r}`]);
        const cluster = [seed];
        const goal = Math.max(2, Math.min(targetDesired, solidList.length));

        while (cluster.length < goal) {
          const candidates = [];
          for (const node of cluster) {
            const dirs = [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ];
            for (const [dc, dr] of dirs) {
              const nc = node.c + dc;
              const nr = node.r + dr;
              if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
              const k = `${nc},${nr}`;
              if (visited.has(k)) continue;
              if (cells[nr][nc].state === 'solid') {
                candidates.push({ c: nc, r: nr, k });
              }
            }
          }
          if (candidates.length === 0) break;
          // Prefer compact shapes slightly so targets feel crisp & rewarding
          const pick = candidates[Math.floor(Math.random() * candidates.length)];
          visited.add(pick.k);
          cluster.push({ c: pick.c, r: pick.r });
        }

        if (cluster.length >= Math.min(minArea, solidList.length)) {
          return cluster.length;
        }
      }

      // Fallback: largest connected component count capped by maxArea
      const seen = new Set();
      let best = 0;
      for (const s of solidList) {
        const sk = `${s.c},${s.r}`;
        if (seen.has(sk)) continue;
        const queue = [s];
        seen.add(sk);
        let size = 0;
        while (queue.length > 0) {
          const cur = queue.shift();
          size++;
          for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nc = cur.c + dc, nr = cur.r + dr;
            if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
            const nk = `${nc},${nr}`;
            if (!seen.has(nk) && cells[nr][nc].state === 'solid') {
              seen.add(nk);
              queue.push({ c: nc, r: nr });
            }
          }
        }
        if (size > best) best = size;
      }
      return Math.min(best, maxArea);
    },

    // Helper: pick an outer solid cell suitable for a calving tremor
    findEdgeSolidCell(cells, cols, rows) {
      const edge = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (cells[r][c].state !== 'solid' || cells[r][c].crystal) continue;
          const adjHoleOrEdge =
            c === 0 ||
            c === cols - 1 ||
            r === 0 ||
            r === rows - 1 ||
            cells[r - 1][c].state === 'hole' ||
            cells[r + 1][c].state === 'hole' ||
            cells[r][c - 1].state === 'hole' ||
            cells[r][c + 1].state === 'hole';
          if (adjHoleOrEdge) edge.push({ c, r });
        }
      }
      if (edge.length === 0) return null;
      return edge[Math.floor(Math.random() * edge.length)];
    },
  };

  /* ------------------------------------------------------------
     3. FROZEN FJORD SCENERY & CALVING ICEBERGS
     ------------------------------------------------------------ */
  class FjordEnvironment {
    constructor() {
      this.w = 1280;
      this.h = 720;
      this.snow = [];
      this.icebergs = [];
      this.brashIce = [];
      this.splashes = [];
      this.calvingChunks = [];
      this.mountainsFar = [];
      this.mountainsMid = [];
      this.mountainsNear = [];
      this.calvingCooldown = 5.5;
      this.resize(this.w, this.h);
    }

    resize(w, h) {
      this.w = w;
      this.h = h;
      this._buildMountains();
      this._buildSnow();
      this._buildIcebergs();
      this._buildBrashIce();
    }

    _buildMountains() {
      const makeRange = (seed, count, baseRatio, ampRatio, peakSharpness) => {
        const pts = [];
        for (let i = 0; i <= count; i++) {
          const t = i / count;
          // Higher along left & right fjord walls, lower open glacial valley in center
          const valley = Math.pow(Math.abs(t - 0.5) * 2, 1.35);
          const n1 = Math.sin(t * Math.PI * 5 + seed) * 0.5 + 0.5;
          const n2 = Math.cos(t * Math.PI * 11 + seed * 2.1) * 0.5 + 0.5;
          const height = (0.28 + valley * 0.72) * (n1 * 0.65 + n2 * 0.35);
          const ridge = Math.pow(height, peakSharpness) * ampRatio;
          pts.push({
            x: t * this.w,
            y: this.h * baseRatio - this.h * ridge,
          });
        }
        return pts;
      };

      this.mountainsFar = makeRange(1.2, 18, 0.38, 0.28, 1.05);
      this.mountainsMid = makeRange(4.7, 14, 0.43, 0.24, 1.2);
      this.mountainsNear = makeRange(8.3, 12, 0.47, 0.21, 1.15);
    }

    _buildSnow() {
      const count = Math.min(130, Math.max(55, Math.floor((this.w * this.h) / 11000)));
      this.snow = [];
      for (let i = 0; i < count; i++) {
        const depth = 0.25 + Math.random() * 0.75;
        this.snow.push({
          x: Math.random() * this.w,
          y: Math.random() * this.h,
          r: 0.9 + depth * 2.2,
          vy: 14 + depth * 36,
          vx: -10 - depth * 12,
          phase: Math.random() * Math.PI * 2,
          alpha: 0.28 + depth * 0.48,
        });
      }
    }

    _buildIcebergs() {
      this.icebergs = [
        // Left side mid-distance tabular bergs
        this._makeBerg(0.08, 0.47, 92, 34, 1, 0.2),
        this._makeBerg(0.14, 0.72, 68, 22, -1, 1.4),
        // Right side calving glacier bergs
        this._makeBerg(0.9, 0.49, 108, 42, -1, 0.7),
        this._makeBerg(0.87, 0.78, 76, 26, 1, 2.2),
        // Distant tiny bergs
        this._makeBerg(0.28, 0.43, 46, 15, 1, 1.9),
        this._makeBerg(0.73, 0.42, 52, 17, -1, 3.1),
      ];
    }

    _makeBerg(xRatio, yRatio, width, height, dir, phase) {
      return {
        x: xRatio * this.w,
        y: yRatio * this.h,
        baseX: xRatio * this.w,
        baseY: yRatio * this.h,
        w: width,
        h: height,
        dir,
        phase,
        bobAmp: 2.5 + Math.random() * 2.8,
        driftRange: 10 + Math.random() * 14,
        driftSpeed: 0.16 + Math.random() * 0.14,
        tilt: (Math.random() - 0.5) * 0.05,
        calveFlash: 0,
      };
    }

    _buildBrashIce() {
      this.brashIce = [];
      for (let i = 0; i < 24; i++) {
        this.brashIce.push({
          x: Math.random() * this.w,
          y: this.h * (0.43 + Math.random() * 0.55),
          w: 6 + Math.random() * 18,
          h: 3 + Math.random() * 5,
          speed: 3 + Math.random() * 7,
          dir: Math.random() > 0.5 ? 1 : -1,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }

    triggerCalving(sound, count = 1) {
      for (let c = 0; c < count; c++) {
        const candidates = this.icebergs.filter((b) => b.w > 60);
        const berg = candidates[Math.floor(Math.random() * candidates.length)] || this.icebergs[0];
        if (!berg) return;
        berg.calveFlash = 1;
        const side = berg.baseX < this.w * 0.5 ? 1 : -1;
        const spawnX = berg.x + side * berg.w * 0.42;
        const spawnY = berg.y - berg.h * 0.15;
        for (let i = 0; i < 5; i++) {
          this.calvingChunks.push({
            x: spawnX + (Math.random() - 0.5) * 10,
            y: spawnY + (Math.random() - 0.5) * 6,
            vx: side * (22 + Math.random() * 34),
            vy: -38 - Math.random() * 36,
            size: 3 + Math.random() * 5.5,
            rot: Math.random() * Math.PI,
            vRot: (Math.random() - 0.5) * 4,
            waterY: berg.y + 4,
            life: 1.4 + Math.random() * 0.6,
            age: 0,
            splashed: false,
          });
        }
        this.splashes.push({
          x: spawnX + side * 14,
          y: berg.y + 5,
          rx: 6,
          ry: 2,
          alpha: 0.72,
          maxRx: 44 + Math.random() * 20,
        });
      }
      if (sound) sound.playCalvingDistant();
    }

    addRipple(x, y, maxRx = 52) {
      this.splashes.push({ x, y, rx: 4, ry: 1.6, alpha: 0.68, maxRx });
    }

    update(dt, time, sound, isPlaying) {
      // Snow particles
      for (const s of this.snow) {
        s.x += (s.vx + Math.sin(time * 0.9 + s.phase) * 12) * dt;
        s.y += s.vy * dt;
        if (s.y > this.h + 10) {
          s.y = -10;
          s.x = Math.random() * this.w;
        }
        if (s.x < -12) s.x = this.w + 12;
        if (s.x > this.w + 12) s.x = -12;
      }

      // Icebergs drift & bob gently
      for (const b of this.icebergs) {
        b.x = b.baseX + Math.sin(time * b.driftSpeed + b.phase) * b.driftRange;
        b.y = b.baseY + Math.sin(time * 0.85 + b.phase * 1.4) * b.bobAmp;
        b.calveFlash = Math.max(0, b.calveFlash - dt * 1.6);
      }

      // Brash ice chips
      for (const chip of this.brashIce) {
        chip.x += chip.speed * chip.dir * dt;
        if (chip.x < -30) chip.x = this.w + 30;
        if (chip.x > this.w + 30) chip.x = -30;
      }

      // Periodic ambient calving
      this.calvingCooldown -= dt;
      if (this.calvingCooldown <= 0) {
        this.calvingCooldown = isPlaying ? 7 + Math.random() * 6 : 9 + Math.random() * 5;
        this.triggerCalving(isPlaying ? sound : null, 1);
      }

      // Calving chunks physics
      for (let i = this.calvingChunks.length - 1; i >= 0; i--) {
        const ch = this.calvingChunks[i];
        ch.age += dt;
        ch.vy += 170 * dt;
        ch.x += ch.vx * dt;
        ch.y += ch.vy * dt;
        ch.rot += ch.vRot * dt;
        if (!ch.splashed && ch.y >= ch.waterY) {
          ch.splashed = true;
          ch.y = ch.waterY;
          ch.vy = -18;
          ch.vx *= 0.25;
          this.splashes.push({
            x: ch.x,
            y: ch.waterY + 2,
            rx: 4,
            ry: 1.5,
            alpha: 0.6,
            maxRx: 26,
          });
        }
        if (ch.age >= ch.life) this.calvingChunks.splice(i, 1);
      }

      // Ripple rings
      for (let i = this.splashes.length - 1; i >= 0; i--) {
        const sp = this.splashes[i];
        sp.rx += dt * 38;
        sp.ry = sp.rx * 0.3;
        sp.alpha -= dt * 0.55;
        if (sp.alpha <= 0 || sp.rx >= sp.maxRx) {
          this.splashes.splice(i, 1);
        }
      }
    }

    drawBackdrop(ctx, time) {
      const { w, h } = this;
      const horizonY = h * 0.39;

      // 1. Arctic daylight sky gradient
      const sky = ctx.createLinearGradient(0, 0, 0, horizonY + 30);
      sky.addColorStop(0, COLORS.skyTop);
      sky.addColorStop(0.45, COLORS.skyMid);
      sky.addColorStop(0.82, COLORS.skyLow);
      sky.addColorStop(1, COLORS.skyHorizon);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, horizonY + 40);

      // Soft low Arctic sun halo in valley gap
      const sunX = w * 0.52;
      const sunY = horizonY * 0.78;
      const halo = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, Math.min(w, h) * 0.34);
      halo.addColorStop(0, 'rgba(255, 246, 224, 0.75)');
      halo.addColorStop(0.25, 'rgba(250, 224, 190, 0.28)');
      halo.addColorStop(1, 'rgba(250, 224, 190, 0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, w, horizonY + 40);

      // Crisp pale sun disc
      ctx.beginPath();
      ctx.arc(sunX, sunY, Math.min(w, h) * 0.036, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 250, 236, 0.7)';
      ctx.fill();

      // Subtle high-altitude aurora / cirrus ribbons
      ctx.save();
      ctx.globalAlpha = 0.16;
      for (let band = 0; band < 2; band++) {
        ctx.beginPath();
        const baseY = h * (0.11 + band * 0.065);
        ctx.moveTo(0, baseY);
        for (let x = 0; x <= w; x += 48) {
          const y = baseY + Math.sin(x * 0.004 + time * 0.22 + band * 2.4) * 18;
          ctx.lineTo(x, y);
        }
        ctx.strokeStyle = band === 0 ? '#a8f2e8' : '#e6f7ff';
        ctx.lineWidth = band === 0 ? 18 : 10;
        ctx.stroke();
      }
      ctx.restore();

      // 2. Layered snow-capped fjord mountains with sunlit facets
      this._drawMountainRange(ctx, this.mountainsFar, horizonY + 25, '#648fa8', '#9ec5d8', '#eef7fb', 0.42);
      this._drawMountainRange(ctx, this.mountainsMid, horizonY + 45, '#3b6782', '#6fa1bb', '#e4f3f9', 0.56);
      this._drawMountainRange(ctx, this.mountainsNear, horizonY + 60, '#22475f', '#4e7d98', '#d9eef7', 0.65);

      // Soft fjord mist band at waterline
      const mist = ctx.createLinearGradient(0, horizonY - 22, 0, horizonY + 40);
      mist.addColorStop(0, 'rgba(224, 244, 252, 0)');
      mist.addColorStop(0.55, 'rgba(218, 241, 249, 0.34)');
      mist.addColorStop(1, 'rgba(26, 90, 117, 0)');
      ctx.fillStyle = mist;
      ctx.fillRect(0, horizonY - 22, w, 62);

      // 3. Icy fjord water
      const water = ctx.createLinearGradient(0, horizonY, 0, h);
      water.addColorStop(0, '#2c7591');
      water.addColorStop(0.18, COLORS.waterTop);
      water.addColorStop(0.6, COLORS.waterMid);
      water.addColorStop(1, COLORS.waterDeep);
      ctx.fillStyle = water;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      // Sun reflection shimmer path on the fjord water
      ctx.save();
      for (let i = 0; i < 26; i++) {
        const t = i / 25;
        const ry = horizonY + 4 + t * (h - horizonY) * 0.65;
        const spread = 24 + t * 140;
        const rx = sunX + Math.sin(time * 1.1 + i * 1.7) * (10 + t * 18);
        const rw = (spread * (0.45 + 0.55 * Math.abs(Math.sin(time * 0.9 + i)))) * 0.9;
        ctx.fillStyle = `rgba(255, 238, 206, ${(1 - t) * 0.22})`;
        ctx.fillRect(rx - rw * 0.5, ry, rw, 1.5 + t * 1.4);
      }
      ctx.restore();

      // Animated water wave bands / caustics
      ctx.save();
      for (let i = 0; i < 16; i++) {
        const y = horizonY + 12 + (i / 16) * (h - horizonY);
        const drift = Math.sin(time * 0.55 + i * 0.9) * 32;
        ctx.strokeStyle = `rgba(155, 224, 242, ${0.06 + (i / 16) * 0.05})`;
        ctx.lineWidth = 1.2 + (i / 16) * 1.4;
        ctx.beginPath();
        for (let x = -40; x <= w + 40; x += 56) {
          const wy = y + Math.sin((x + drift) * 0.015 + i * 1.3 + time * 0.7) * (2.5 + (i / 16) * 2.8);
          if (x === -40) ctx.moveTo(x, wy);
          else ctx.lineTo(x, wy);
        }
        ctx.stroke();
      }
      ctx.restore();

      // 4. Drifting brash ice chunks
      for (const chip of this.brashIce) {
        ctx.save();
        ctx.translate(chip.x, chip.y + Math.sin(time * 1.3 + chip.phase) * 1.2);
        ctx.fillStyle = 'rgba(220, 244, 252, 0.36)';
        ctx.beginPath();
        ctx.ellipse(0, 0, chip.w * 0.5, chip.h * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 5. Distant icebergs (behind the main floe)
      for (const b of this.icebergs) {
        if (b.baseY < h * 0.62) this._drawIceberg(ctx, b);
      }
    }

    drawForeground(ctx) {
      // Foreground icebergs
      for (const b of this.icebergs) {
        if (b.baseY >= this.h * 0.62) this._drawIceberg(ctx, b);
      }

      // Water ripple rings
      ctx.save();
      for (const sp of this.splashes) {
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, sp.rx, sp.ry, 0, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(218, 247, 255, ${sp.alpha})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      ctx.restore();

      // Falling calving ice chunks
      for (const ch of this.calvingChunks) {
        const alpha = Math.max(0, 1 - ch.age / ch.life);
        ctx.save();
        ctx.translate(ch.x, ch.y);
        ctx.rotate(ch.rot);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#e5f7fc';
        ctx.strokeStyle = '#5eb6d0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-ch.size * 0.6, -ch.size * 0.4);
        ctx.lineTo(ch.size * 0.7, -ch.size * 0.25);
        ctx.lineTo(ch.size * 0.45, ch.size * 0.6);
        ctx.lineTo(-ch.size * 0.5, ch.size * 0.45);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Falling snow layer
      ctx.save();
      for (const s of this.snow) {
        ctx.globalAlpha = s.alpha;
        ctx.fillStyle = '#f2fbff';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawMountainRange(ctx, pts, baseY, shadowCol, litCol, snowCol, snowLineRatio) {
      if (pts.length < 2) return;
      // Full silhouette
      ctx.beginPath();
      ctx.moveTo(0, baseY);
      for (const p of pts) ctx.lineTo(p.x, p.y);
      ctx.lineTo(this.w, baseY);
      ctx.closePath();
      ctx.fillStyle = shadowCol;
      ctx.fill();

      // Sunlit eastern facets & crisp snow caps
      for (let i = 1; i < pts.length - 1; i++) {
        const prev = pts[i - 1];
        const peak = pts[i];
        const next = pts[i + 1];
        if (peak.y < prev.y && peak.y < next.y) {
          // Right-facing lit slope
          ctx.beginPath();
          ctx.moveTo(peak.x, peak.y);
          ctx.lineTo(next.x, next.y);
          ctx.lineTo(next.x, baseY);
          ctx.lineTo(peak.x + (next.x - peak.x) * 0.08, baseY);
          ctx.closePath();
          ctx.fillStyle = litCol;
          ctx.fill();

          // Snow cap
          const capY = peak.y + (baseY - peak.y) * (1 - snowLineRatio) * 0.52;
          const tL = (capY - peak.y) / Math.max(1, prev.y - peak.y);
          const tR = (capY - peak.y) / Math.max(1, next.y - peak.y);
          const lx = peak.x + (prev.x - peak.x) * Math.min(1, tL);
          const rx = peak.x + (next.x - peak.x) * Math.min(1, tR);
          ctx.beginPath();
          ctx.moveTo(peak.x, peak.y);
          ctx.lineTo(rx, capY);
          ctx.lineTo(peak.x + 2, capY + 6);
          ctx.lineTo(lx, capY + 3);
          ctx.closePath();
          ctx.fillStyle = snowCol;
          ctx.fill();
        }
      }
    }

    _drawIceberg(ctx, b) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.tilt);

      // Submerged cyan glow reflection
      ctx.fillStyle = 'rgba(46, 152, 178, 0.34)';
      ctx.beginPath();
      ctx.ellipse(0, 7, b.w * 0.54, b.h * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();

      // Main cliff face
      ctx.beginPath();
      ctx.moveTo(-b.w * 0.5, 4);
      ctx.lineTo(-b.w * 0.38, -b.h * 0.72);
      ctx.lineTo(-b.w * 0.08, -b.h);
      ctx.lineTo(b.w * 0.24, -b.h * 0.85);
      ctx.lineTo(b.w * 0.44, -b.h * 0.42);
      ctx.lineTo(b.w * 0.5, 4);
      ctx.closePath();
      ctx.fillStyle = '#6db8cf';
      ctx.fill();

      // Shadowed left facet
      ctx.beginPath();
      ctx.moveTo(-b.w * 0.5, 4);
      ctx.lineTo(-b.w * 0.38, -b.h * 0.72);
      ctx.lineTo(-b.w * 0.08, -b.h);
      ctx.lineTo(-b.w * 0.04, 4);
      ctx.closePath();
      ctx.fillStyle = '#367c96';
      ctx.fill();

      // Snow top highlight
      ctx.beginPath();
      ctx.moveTo(-b.w * 0.38, -b.h * 0.72);
      ctx.lineTo(-b.w * 0.08, -b.h);
      ctx.lineTo(b.w * 0.24, -b.h * 0.85);
      ctx.lineTo(b.w * 0.14, -b.h * 0.58);
      ctx.lineTo(-b.w * 0.2, -b.h * 0.56);
      ctx.closePath();
      ctx.fillStyle = b.calveFlash > 0 ? '#ffffff' : '#e6f6fc';
      ctx.fill();

      // Waterline foam strip
      ctx.strokeStyle = 'rgba(232, 250, 255, 0.52)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-b.w * 0.48, 3.5);
      ctx.lineTo(b.w * 0.48, 3.5);
      ctx.stroke();

      ctx.restore();
    }
  }

  /* ------------------------------------------------------------
     4. MECHANICAL TWO-ARM PLANIMETER RIG (2-Bone IK + Integrating Wheel)
     ------------------------------------------------------------ */
  class PlanimeterRig {
    constructor() {
      this.pole = { x: 160, y: 200 };
      this.stylus = { x: 500, y: 360 };
      this.targetStylus = { x: 500, y: 360 };
      this.elbow = { x: 320, y: 180 };
      this.arm1 = 280; // Pole arm length
      this.arm2 = 280; // Tracer arm length
      this.wheelAngle = 0;
      this.prevStylus = { x: 500, y: 360 };
    }

    configure(floeRect, viewportW, viewportH) {
      // Mount heavy brass pole anchor just to the upper-left off the glacier floe
      this.pole.x = Math.max(46, floeRect.x - Math.min(115, viewportW * 0.095));
      this.pole.y = Math.max(115, floeRect.y + floeRect.h * 0.22);

      // Size arms so the tracer effortlessly reaches the far corner of the floe
      const farCornerX = floeRect.x + floeRect.w;
      const farCornerY = floeRect.y + floeRect.h;
      const maxDist = Math.hypot(farCornerX - this.pole.x, farCornerY - this.pole.y);
      const len = Math.max(210, maxDist * 0.62);
      this.arm1 = len;
      this.arm2 = len;
      this.viewportH = viewportH;
    }

    setTarget(x, y) {
      this.targetStylus.x = x;
      this.targetStylus.y = y;
    }

    update(dt) {
      const lerp = 1 - Math.exp(-dt * 24);
      this.prevStylus.x = this.stylus.x;
      this.prevStylus.y = this.stylus.y;
      this.stylus.x += (this.targetStylus.x - this.stylus.x) * lerp;
      this.stylus.y += (this.targetStylus.y - this.stylus.y) * lerp;

      // 2-bone IK (law of cosines), elbow bends upward/away for clean view
      const dx = this.stylus.x - this.pole.x;
      const dy = this.stylus.y - this.pole.y;
      const distRaw = Math.hypot(dx, dy);
      const maxReach = (this.arm1 + this.arm2) * 0.992;
      const minReach = Math.abs(this.arm1 - this.arm2) + 8;
      const d = Math.max(minReach, Math.min(maxReach, distRaw));

      const baseAngle = Math.atan2(dy, dx);
      const cosAngle = (this.arm1 * this.arm1 + d * d - this.arm2 * this.arm2) / (2 * this.arm1 * d);
      const offsetAngle = Math.acos(Math.max(-1, Math.min(1, cosAngle)));
      // Choose upper elbow bend so arms arch elegantly over the fjord
      const elbowAngle = baseAngle - offsetAngle;
      this.elbow.x = this.pole.x + Math.cos(elbowAngle) * this.arm1;
      this.elbow.y = this.pole.y + Math.sin(elbowAngle) * this.arm1;

      // Real planimeter physics: wheel rotates proportional to displacement perpendicular to tracer arm
      const mdx = this.stylus.x - this.prevStylus.x;
      const mdy = this.stylus.y - this.prevStylus.y;
      const armDx = this.stylus.x - this.elbow.x;
      const armDy = this.stylus.y - this.elbow.y;
      const armLen = Math.max(1, Math.hypot(armDx, armDy));
      const perpX = -armDy / armLen;
      const perpY = armDx / armLen;
      const roll = mdx * perpX + mdy * perpY;
      this.wheelAngle += roll * 0.085;
    }

    draw(ctx, modeColor = COLORS.traceLine, isTracing = false) {
      const { pole, elbow, stylus } = this;
      ctx.save();

      // Subtle cast shadows onto water/ice
      ctx.strokeStyle = 'rgba(5, 22, 34, 0.24)';
      ctx.lineCap = 'round';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(pole.x + 5, pole.y + 10);
      ctx.lineTo(elbow.x + 5, elbow.y + 10);
      ctx.lineTo(stylus.x + 3, stylus.y + 6);
      ctx.stroke();

      // 1. Pole Arm (brushed brass & dark slate edge)
      ctx.lineWidth = 11;
      ctx.strokeStyle = COLORS.brassDark;
      ctx.beginPath();
      ctx.moveTo(pole.x, pole.y);
      ctx.lineTo(elbow.x, elbow.y);
      ctx.stroke();

      ctx.lineWidth = 7;
      const armGrad = ctx.createLinearGradient(pole.x, pole.y, elbow.x, elbow.y);
      armGrad.addColorStop(0, COLORS.brass);
      armGrad.addColorStop(0.5, COLORS.brassBright);
      armGrad.addColorStop(1, '#c79748');
      ctx.strokeStyle = armGrad;
      ctx.beginPath();
      ctx.moveTo(pole.x, pole.y);
      ctx.lineTo(elbow.x, elbow.y);
      ctx.stroke();

      // Engraved center groove
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(42, 28, 8, 0.45)';
      ctx.beginPath();
      ctx.moveTo(pole.x, pole.y);
      ctx.lineTo(elbow.x, elbow.y);
      ctx.stroke();

      // 2. Tracer Arm (calibrated steel + vernier ticks)
      ctx.lineWidth = 9;
      ctx.strokeStyle = '#152b38';
      ctx.beginPath();
      ctx.moveTo(elbow.x, elbow.y);
      ctx.lineTo(stylus.x, stylus.y);
      ctx.stroke();

      ctx.lineWidth = 5;
      ctx.strokeStyle = COLORS.steelLight;
      ctx.beginPath();
      ctx.moveTo(elbow.x, elbow.y);
      ctx.lineTo(stylus.x, stylus.y);
      ctx.stroke();

      // Calibrated vernier hash ticks along tracer arm
      const tdx = stylus.x - elbow.x;
      const tdy = stylus.y - elbow.y;
      const tLen = Math.hypot(tdx, tdy);
      const ux = tdx / Math.max(1, tLen);
      const uy = tdy / Math.max(1, tLen);
      const px = -uy;
      const py = ux;
      ctx.strokeStyle = 'rgba(18, 44, 60, 0.65)';
      ctx.lineWidth = 1.1;
      for (let d = 28; d < tLen - 26; d += 18) {
        const tx = elbow.x + ux * d;
        const ty = elbow.y + uy * d;
        ctx.beginPath();
        ctx.moveTo(tx - px * 2.5, ty - py * 2.5);
        ctx.lineTo(tx + px * 2.5, ty + py * 2.5);
        ctx.stroke();
      }

      // 3. Heavy Brass Pole Anchor Base
      const poleGrad = ctx.createRadialGradient(pole.x - 5, pole.y - 5, 3, pole.x, pole.y, 24);
      poleGrad.addColorStop(0, '#fae0a0');
      poleGrad.addColorStop(0.55, COLORS.brass);
      poleGrad.addColorStop(1, '#5d4115');
      ctx.beginPath();
      ctx.arc(pole.x, pole.y, 22, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(8, 28, 42, 0.55)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(pole.x, pole.y, 17, 0, Math.PI * 2);
      ctx.fillStyle = poleGrad;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#3d2a0d';
      ctx.stroke();

      // Anchor rivets
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(pole.x + Math.cos(a) * 11.5, pole.y + Math.sin(a) * 11.5, 1.7, 0, Math.PI * 2);
        ctx.fillStyle = '#3c280c';
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(pole.x, pole.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#1d3647';
      ctx.fill();

      // 4. Elbow Pivot + Integrating Planimeter Wheel Housing
      const wheelX = elbow.x + ux * 28;
      const wheelY = elbow.y + uy * 28;
      ctx.save();
      ctx.translate(wheelX, wheelY);
      ctx.rotate(Math.atan2(tdy, tdx));
      // Brass carriage block
      ctx.fillStyle = COLORS.brassDark;
      ctx.strokeStyle = COLORS.brassBright;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(-14, -13, 28, 26, 5);
      ctx.fill();
      ctx.stroke();
      // Rotating serrated integrating wheel
      ctx.fillStyle = '#0e2330';
      ctx.fillRect(-10, -5, 20, 10);
      ctx.save();
      ctx.beginPath();
      ctx.rect(-10, -5, 20, 10);
      ctx.clip();
      ctx.strokeStyle = '#e7f5fb';
      ctx.lineWidth = 1.6;
      const offset = ((this.wheelAngle * 6) % 6 + 6) % 6;
      for (let x = -14 + offset; x <= 14; x += 6) {
        ctx.beginPath();
        ctx.moveTo(x, -5);
        ctx.lineTo(x, 5);
        ctx.stroke();
      }
      ctx.restore();
      ctx.restore();

      // Elbow joint disc
      ctx.beginPath();
      ctx.arc(elbow.x, elbow.y, 11, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.steel;
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = COLORS.brassBright;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(elbow.x, elbow.y, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.brassBright;
      ctx.fill();

      // 5. Magnifying Tracer Stylus Lens
      ctx.beginPath();
      ctx.arc(stylus.x, stylus.y, isTracing ? 15 : 13, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(200, 246, 255, 0.16)';
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = modeColor;
      ctx.stroke();

      // Outer brass bezel
      ctx.beginPath();
      ctx.arc(stylus.x, stylus.y, isTracing ? 18 : 16, 0, Math.PI * 2);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = COLORS.brassBright;
      ctx.stroke();

      // Crosshair
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = modeColor;
      ctx.beginPath();
      ctx.moveTo(stylus.x - 8, stylus.y);
      ctx.lineTo(stylus.x + 8, stylus.y);
      ctx.moveTo(stylus.x, stylus.y - 8);
      ctx.lineTo(stylus.x, stylus.y + 8);
      ctx.stroke();

      // Center pin tip
      ctx.beginPath();
      ctx.arc(stylus.x, stylus.y, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = isTracing ? modeColor : '#ffffff';
      ctx.fill();

      ctx.restore();
    }
  }

  /* ------------------------------------------------------------
     5. MAIN ARCADE GAME CONTROLLER
     ------------------------------------------------------------ */
  class FjordPlanimeterGame {
    constructor() {
      this.canvas = document.getElementById('game-canvas');
      this.ctx = this.canvas.getContext('2d');
      this.sound = new SoundEngine();
      this.fjord = new FjordEnvironment();
      this.rig = new PlanimeterRig();

      // DOM elements
      this.elHud = document.getElementById('hud');
      this.elBottomBar = document.getElementById('bottom-bar');
      this.elControlHint = document.getElementById('control-hint');
      this.elSector = document.getElementById('hud-sector');
      this.elScore = document.getElementById('hud-score');
      this.elCombo = document.getElementById('hud-combo');
      this.elComboVal = document.getElementById('hud-combo-val');
      this.elPinsList = document.getElementById('hud-pins-list');
      this.elDial = document.getElementById('planimeter-dial');
      this.elDialProgress = document.getElementById('dial-ring-progress');
      this.elNeedleGroup = document.getElementById('dial-needle-group');
      this.elArea = document.getElementById('hud-area');
      this.elTarget = document.getElementById('hud-target');
      this.elProgressLabel = document.getElementById('hud-progress-label');
      this.elTimerPill = document.getElementById('hud-timer-pill');
      this.elTime = document.getElementById('hud-time');
      this.elTimerBar = document.getElementById('hud-timer-bar');
      this.elBtnUndo = document.getElementById('btn-undo');
      this.elBtnCancel = document.getElementById('btn-cancel');
      this.elSectorBanner = document.getElementById('sector-banner');
      this.elBannerKicker = document.getElementById('sector-banner-kicker');
      this.elBannerTitle = document.getElementById('sector-banner-title');
      this.elBannerSub = document.getElementById('sector-banner-sub');

      this.elOverlayTitle = document.getElementById('overlay-title');
      this.elOverlayPause = document.getElementById('overlay-pause');
      this.elOverlayGameOver = document.getElementById('overlay-gameover');
      this.elTitleBest = document.getElementById('title-best-badge');

      this.elGoKicker = document.getElementById('go-kicker');
      this.elGoTitle = document.getElementById('go-title');
      this.elGoScore = document.getElementById('go-score');
      this.elGoBest = document.getElementById('go-best');
      this.elGoSector = document.getElementById('go-sector');
      this.elGoCaptures = document.getElementById('go-captures');

      // State
      this.state = 'title'; // 'title' | 'playing' | 'sector_clear' | 'paused' | 'gameover'
      this.bestScore = this._loadBest();
      this.score = 0;
      this.sector = 1;
      this.pins = 3;
      this.maxPins = 3;
      this.combo = 0;
      this.totalCaptures = 0;
      this.capturesInSector = 0;
      this.capturesNeeded = 3;
      this.timeLeft = 75;
      this.maxTime = 75;
      this.lastTickSec = -1;

      // Grid & floelayout
      this.cols = 9;
      this.rows = 6;
      this.cells = [];
      this.floeRect = { x: 0, y: 0, w: 0, h: 0, cellSize: 64 };
      this.targetArea = 6;

      // Tracing state
      this.cursorV = { x: 2, y: 2 };
      this.trace = []; // array of {x, y}
      this.isPointerDown = false;
      this.previewEval = null;
      this.hintFaded = false;

      // Dynamic sector effects
      this.particles = [];
      this.floatTexts = [];
      this.captureFlashes = [];
      this.shakeMag = 0;
      this.sectorTransitionTimer = 0;
      this.calveCrack = null; // { c, r, timer, maxTimer }
      this.calveEventCooldown = 14;
      this.hazards = []; // moving calving icebergs patrolling the floe
      this.hazardHitCooldown = 0;
      this.comboTimer = 0;

      // Timekeeping
      this.time = 0;
      this.lastFrame = performance.now();
      this.dpr = 1;
      this.vw = 1280;
      this.vh = 720;

      this._bindEvents();
      this._handleResize();
      this._setupSector(1, true);
      this._updateTitleBest();
      requestAnimationFrame((ts) => this._loop(ts));
    }

    _loadBest() {
      try {
        return parseInt(localStorage.getItem(STORAGE_KEY) || '0', 10) || 0;
      } catch {
        return 0;
      }
    }

    _saveBest() {
      if (this.score > this.bestScore) {
        this.bestScore = this.score;
        try {
          localStorage.setItem(STORAGE_KEY, String(this.bestScore));
        } catch {
          // ignore storage failure
        }
      }
    }

    _updateTitleBest() {
      if (this.elTitleBest) {
        this.elTitleBest.textContent = `BEST ${this.bestScore}`;
      }
    }

    /* ---------------- Event Binding ---------------- */
    _bindEvents() {
      window.addEventListener('resize', () => this._handleResize());
      window.addEventListener('keydown', (e) => this._onKeyDown(e));

      this.canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
      window.addEventListener('pointermove', (e) => this._onPointerMove(e));
      window.addEventListener('pointerup', () => this._onPointerUp());
      this.canvas.addEventListener('contextmenu', (e) => {
        if (this.state === 'playing') {
          e.preventDefault();
          this.cancelTrace();
        }
      });

      document.getElementById('btn-play').addEventListener('click', () => {
        this.sound.unlock();
        this.startNewGame();
      });
      document.getElementById('btn-restart').addEventListener('click', () => {
        this.sound.unlock();
        this.startNewGame();
      });
      document.getElementById('btn-pause-restart').addEventListener('click', () => {
        this.sound.unlock();
        this.startNewGame();
      });
      document.getElementById('btn-resume').addEventListener('click', () => this.togglePause());
      document.getElementById('btn-pause').addEventListener('click', () => this.togglePause());
      document.getElementById('btn-sound').addEventListener('click', () => {
        this.sound.unlock();
        const muted = this.sound.toggleMute();
        document.getElementById('icon-sound-on').classList.toggle('hidden', muted);
        document.getElementById('icon-sound-off').classList.toggle('hidden', !muted);
      });
      this.elBtnUndo.addEventListener('click', () => this.undoSegment());
      this.elBtnCancel.addEventListener('click', () => this.cancelTrace());
    }

    _handleResize() {
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.vw = window.innerWidth;
      this.vh = window.innerHeight;
      this.canvas.width = Math.floor(this.vw * this.dpr);
      this.canvas.height = Math.floor(this.vh * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.fjord.resize(this.vw, this.vh);
      this._layoutFloe();
    }

    _layoutFloe() {
      const topPad = this.vw < 780 ? 132 : 108;
      const bottomPad = 68;
      const sidePad = Math.max(46, this.vw * 0.13);
      const availW = Math.max(260, this.vw - sidePad * 2);
      const availH = Math.max(220, this.vh - topPad - bottomPad);
      const cellSize = Math.floor(Math.min(availW / this.cols, availH / this.rows, 76));
      const w = cellSize * this.cols;
      const h = cellSize * this.rows;
      const x = Math.round((this.vw - w) * 0.5);
      const y = Math.round(topPad + (availH - h) * 0.52);
      this.floeRect = { x, y, w, h, cellSize };
      this.rig.configure(this.floeRect, this.vw, this.vh);
      this._syncRigTarget();
    }

    /* ---------------- Sector & Game Lifecycle ---------------- */
    startNewGame() {
      this.score = 0;
      this.sector = 1;
      this.pins = this.maxPins;
      this.combo = 0;
      this.totalCaptures = 0;
      this.timeLeft = 75;
      this.maxTime = 75;
      this.lastTickSec = -1;
      this.particles = [];
      this.floatTexts = [];
      this.captureFlashes = [];
      this.hintFaded = false;
      this.elControlHint.classList.remove('faded');

      this.elOverlayTitle.classList.add('hidden');
      this.elOverlayPause.classList.add('hidden');
      this.elOverlayGameOver.classList.add('hidden');
      this.elSectorBanner.classList.add('hidden');
      this.elHud.classList.remove('hidden');
      this.elBottomBar.classList.remove('hidden');

      this.state = 'playing';
      this._setupSector(1, false);
      this.sound.playPinPlant();
      this._updateHud();
    }

    togglePause() {
      if (this.state === 'playing') {
        this.state = 'paused';
        this.elOverlayPause.classList.remove('hidden');
      } else if (this.state === 'paused') {
        this.state = 'playing';
        this.elOverlayPause.classList.add('hidden');
        this.lastFrame = performance.now();
      }
    }

    _setupSector(sectorNum, isTitlePreview) {
      this.sector = sectorNum;
      this.capturesInSector = 0;
      this.capturesNeeded = sectorNum === 1 ? 3 : Math.min(5, 3 + Math.floor(sectorNum / 2));

      // Medium-difficulty progressive grid sizing
      if (sectorNum === 1) {
        this.cols = 8;
        this.rows = 6;
      } else if (sectorNum === 2) {
        this.cols = 9;
        this.rows = 6;
      } else if (sectorNum <= 4) {
        this.cols = 10;
        this.rows = 7;
      } else {
        this.cols = 11;
        this.rows = 7;
      }

      this.cells = [];
      for (let r = 0; r < this.rows; r++) {
        const row = [];
        for (let c = 0; c < this.cols; c++) {
          row.push({ state: 'solid', crystal: false, tint: (c + r) % 2 === 0 ? 0 : 1 });
        }
        this.cells.push(row);
      }

      // Carve organic glacier sea-holes starting Sector 2+
      const holeCount = sectorNum === 1 ? 0 : Math.min(8, sectorNum + 1);
      for (let h = 0; h < holeCount; h++) {
        const c = 1 + Math.floor(Math.random() * (this.cols - 2));
        const r = 1 + Math.floor(Math.random() * (this.rows - 2));
        this.cells[r][c].state = 'hole';
      }
      // Subtle sculpted outer corner notch on Sector 3+
      if (sectorNum >= 3) {
        if (Math.random() > 0.35) this.cells[0][this.cols - 1].state = 'hole';
        if (Math.random() > 0.35) this.cells[this.rows - 1][0].state = 'hole';
      }

      // Place 1–2 Bonus Frozen Core Crystals
      const crystalCount = Math.min(3, 1 + Math.floor(sectorNum / 2));
      this._placeCrystals(crystalCount);

      this.trace = [];
      this.previewEval = null;
      this.calveCrack = null;
      this.calveEventCooldown = Math.max(10, 18 - sectorNum * 1.4);
      this.hazardHitCooldown = 0;

      this._layoutFloe();
      this._spawnHazards(sectorNum);
      this.cursorV = { x: Math.floor(this.cols / 2), y: Math.floor(this.rows / 2) };
      this._syncRigTarget();
      this._rollNewTarget();

      if (!isTitlePreview) {
        this._updateHud();
      }
    }

    _placeCrystals(count) {
      let placed = 0;
      for (let tries = 0; tries < 40 && placed < count; tries++) {
        const c = Math.floor(Math.random() * this.cols);
        const r = Math.floor(Math.random() * this.rows);
        if (this.cells[r][c].state === 'solid' && !this.cells[r][c].crystal) {
          this.cells[r][c].crystal = true;
          placed++;
        }
      }
    }

    _rollNewTarget() {
      const minA = this.sector === 1 ? 3 : Math.min(6, 3 + Math.floor(this.sector * 0.5));
      const maxA = this.sector === 1 ? 8 : Math.min(15, 7 + this.sector * 2);
      const t = GridMath.pickSolvableTarget(this.cells, this.cols, this.rows, minA, maxA);
      if (t <= 0) {
        this._advanceSector();
        return;
      }
      this.targetArea = t;
    }

    _advanceSector() {
      const bonus = 200 + this.sector * 75;
      const timeAdd = 14;
      this.score += bonus;
      this.timeLeft = Math.min(this.maxTime + 15, this.timeLeft + timeAdd);
      this.maxTime = Math.max(this.maxTime, this.timeLeft);
      this.state = 'sector_clear';
      this.sectorTransitionTimer = 1.65;
      this.trace = [];
      this.previewEval = null;
      this.calveCrack = null;

      this.elBannerKicker.textContent = `SECTOR ${this.sector}`;
      this.elBannerTitle.textContent = 'CHARTED';
      this.elBannerSub.textContent = `+${bonus} Bonus · +${timeAdd}s`;
      this.elSectorBanner.classList.remove('hidden');

      this.sound.playSectorClear();
      this.fjord.triggerCalving(null, 2);
      this._spawnFloatText(this.floeRect.x + this.floeRect.w * 0.5, this.floeRect.y + this.floeRect.h * 0.45, `SECTOR ${this.sector} CLEAR`, '#5ef0a8', 1.2);
      this._saveBest();
      this._updateHud();
    }

    _triggerGameOver(reason) {
      this.state = 'gameover';
      this.trace = [];
      this.previewEval = null;
      this._saveBest();
      this._updateTitleBest();
      this.sound.playGameOver();

      this.elGoKicker.textContent = reason === 'time' ? 'TIME EXPIRED' : 'PINS FRACTURED';
      this.elGoTitle.textContent = this.score >= this.bestScore && this.score > 0 ? 'New Best Survey!' : 'Survey Complete';
      this.elGoScore.textContent = String(this.score);
      this.elGoBest.textContent = String(this.bestScore);
      this.elGoSector.textContent = String(this.sector);
      this.elGoCaptures.textContent = String(this.totalCaptures);

      this.elOverlayGameOver.classList.remove('hidden');
      this.elHud.classList.add('hidden');
      this.elBottomBar.classList.add('hidden');
    }

    /* ---------------- Coordinate & Input Helpers ---------------- */
    _vertexToScreen(vx, vy) {
      const { x, y, cellSize } = this.floeRect;
      return { x: x + vx * cellSize, y: y + vy * cellSize };
    }

    _screenToVertex(sx, sy) {
      const { x, y, cellSize } = this.floeRect;
      const vx = Math.round((sx - x) / cellSize);
      const vy = Math.round((sy - y) / cellSize);
      if (vx < 0 || vx > this.cols || vy < 0 || vy > this.rows) return null;
      const dist = Math.hypot(sx - (x + vx * cellSize), sy - (y + vy * cellSize));
      if (dist > cellSize * 0.62) return null;
      return { x: vx, y: vy };
    }

    _syncRigTarget() {
      const p = this._vertexToScreen(this.cursorV.x, this.cursorV.y);
      this.rig.setTarget(p.x, p.y);
    }

    _onPointerDown(e) {
      if (this.state !== 'playing' || e.button === 2) return;
      this.sound.unlock();
      const v = this._screenToVertex(e.clientX, e.clientY);
      if (!v) return;
      if (!GridMath.isVertexValid(v.x, v.y, this.cells, this.cols, this.rows)) return;

      this.isPointerDown = true;
      if (this.trace.length === 0) {
        this.cursorV = { ...v };
        this.trace = [{ ...v }];
        this._syncRigTarget();
        this.sound.playPinPlant();
        this._updatePreview();
        this._updateHud();
      } else {
        // Click on start pin to close, or step smoothly toward clicked vertex
        this._moveTracerToward(v.x, v.y);
      }
    }

    _onPointerMove(e) {
      if (this.state !== 'playing') return;
      const v = this._screenToVertex(e.clientX, e.clientY);
      if (!v) return;
      if (!GridMath.isVertexValid(v.x, v.y, this.cells, this.cols, this.rows)) return;

      if (this.trace.length === 0) {
        if (v.x !== this.cursorV.x || v.y !== this.cursorV.y) {
          this.cursorV = { ...v };
          this._syncRigTarget();
        }
      } else if (this.isPointerDown) {
        this._moveTracerToward(v.x, v.y);
      } else {
        // Also allow smooth hover-tracing once start pin is planted!
        const last = this.trace[this.trace.length - 1];
        if (Math.abs(v.x - last.x) + Math.abs(v.y - last.y) === 1) {
          this._stepToVertex(v.x, v.y);
        }
      }
    }

    _onPointerUp() {
      this.isPointerDown = false;
    }

    _onKeyDown(e) {
      if (e.key === 'm' || e.key === 'M') {
        this.sound.unlock();
        const muted = this.sound.toggleMute();
        document.getElementById('icon-sound-on').classList.toggle('hidden', muted);
        document.getElementById('icon-sound-off').classList.toggle('hidden', !muted);
        return;
      }
      if (e.key === 'p' || e.key === 'P') {
        if (this.state === 'playing' || this.state === 'paused') {
          this.togglePause();
        }
        return;
      }
      if (this.state === 'gameover' && (e.key === 'r' || e.key === 'R' || e.key === 'Enter')) {
        this.startNewGame();
        return;
      }
      if (this.state === 'title' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        this.sound.unlock();
        this.startNewGame();
        return;
      }
      if (this.state !== 'playing') return;

      let dx = 0, dy = 0;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') dx = -1;
      else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') dx = 1;
      else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') dy = -1;
      else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') dy = 1;
      else if (e.key === ' ') {
        e.preventDefault();
        this.sound.unlock();
        if (this.trace.length === 0) {
          if (GridMath.isVertexValid(this.cursorV.x, this.cursorV.y, this.cells, this.cols, this.rows)) {
            this.trace = [{ ...this.cursorV }];
            this.sound.playPinPlant();
            this._updatePreview();
            this._updateHud();
          }
        }
        return;
      } else if (e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') {
        e.preventDefault();
        this.undoSegment();
        return;
      } else if (e.key === 'Escape' || e.key === 'c' || e.key === 'C') {
        this.cancelTrace();
        return;
      }

      if (dx !== 0 || dy !== 0) {
        e.preventDefault();
        this.sound.unlock();
        const nx = this.cursorV.x + dx;
        const ny = this.cursorV.y + dy;
        if (nx < 0 || nx > this.cols || ny < 0 || ny > this.rows) return;
        if (this.trace.length === 0) {
          if (GridMath.isVertexValid(nx, ny, this.cells, this.cols, this.rows)) {
            this.cursorV = { x: nx, y: ny };
            this._syncRigTarget();
          }
        } else {
          this._stepToVertex(nx, ny);
        }
      }
    }

    _moveTracerToward(tx, ty) {
      let guard = 0;
      while (guard++ < 20 && this.trace.length > 0) {
        const last = this.trace[this.trace.length - 1];
        if (last.x === tx && last.y === ty) break;
        const dx = tx - last.x;
        const dy = ty - last.y;
        const stepX = Math.abs(dx) >= Math.abs(dy) ? last.x + Math.sign(dx) : last.x;
        const stepY = Math.abs(dx) >= Math.abs(dy) ? last.y : last.y + Math.sign(dy);
        const ok = this._stepToVertex(stepX, stepY);
        if (!ok) {
          // Try alternate orthogonal axis if blocked
          const altX = Math.abs(dx) < Math.abs(dy) && dx !== 0 ? last.x + Math.sign(dx) : last.x;
          const altY = Math.abs(dx) >= Math.abs(dy) && dy !== 0 ? last.y + Math.sign(dy) : last.y;
          if ((altX !== last.x || altY !== last.y) && this._stepToVertex(altX, altY)) {
            continue;
          }
          break;
        }
      }
    }

    _stepToVertex(nx, ny) {
      if (this.trace.length === 0) return false;
      const last = this.trace[this.trace.length - 1];
      if (!GridMath.isEdgeTraversable(last.x, last.y, nx, ny, this.cells, this.cols, this.rows)) {
        return false;
      }

      // 1. Backtrack check: returning to previous vertex cleanly unwinds segment
      if (this.trace.length >= 2) {
        const prev = this.trace[this.trace.length - 2];
        if (prev.x === nx && prev.y === ny) {
          this.trace.pop();
          this.cursorV = { x: nx, y: ny };
          this._syncRigTarget();
          this.sound.playUndo();
          this._updatePreview();
          this._updateHud();
          return true;
        }
      }

      // 2. Closing loop check: returned to start pin!
      const start = this.trace[0];
      if (nx === start.x && ny === start.y && this.trace.length >= 4) {
        this.cursorV = { x: nx, y: ny };
        this._syncRigTarget();
        this._evaluateClosedLoop();
        return true;
      }

      // 3. Prevent self-crossing
      const hit = this.trace.some((p) => p.x === nx && p.y === ny);
      if (hit) {
        return false;
      }

      this.trace.push({ x: nx, y: ny });
      this.cursorV = { x: nx, y: ny };
      this._syncRigTarget();
      this.sound.playStep(this.trace.length - 1);
      this._updatePreview();
      this._updateHud();
      return true;
    }

    undoSegment() {
      if (this.state !== 'playing' || this.trace.length === 0) return;
      if (this.trace.length === 1) {
        this.trace = [];
      } else {
        this.trace.pop();
        const last = this.trace[this.trace.length - 1];
        this.cursorV = { ...last };
        this._syncRigTarget();
      }
      this.sound.playUndo();
      this._updatePreview();
      this._updateHud();
    }

    cancelTrace() {
      if (this.state !== 'playing' || this.trace.length === 0) return;
      this.trace = [];
      this.previewEval = null;
      this.sound.playCancel();
      this._updateHud();
    }

    _updatePreview() {
      if (this.trace.length < 3) {
        this.previewEval = null;
        return;
      }
      this.previewEval = GridMath.evaluateLoop(this.trace, this.cells, this.cols, this.rows);
    }

    _evaluateClosedLoop() {
      const result = GridMath.evaluateLoop(this.trace, this.cells, this.cols, this.rows);
      const polyScreen = this.trace.map((v) => this._vertexToScreen(v.x, v.y));

      // Compute centroid for floating text & particles
      let cx = 0, cy = 0;
      for (const p of polyScreen) { cx += p.x; cy += p.y; }
      cx /= polyScreen.length;
      cy /= polyScreen.length;

      if (result.solidCount === 0) {
        this._spawnFloatText(cx, cy, 'EMPTY AREA', '#f7be59', 0.95);
        this.sound.playCancel();
        this.trace = [];
        this.previewEval = null;
        this._updateHud();
        return;
      }

      if (result.solidCount === this.targetArea) {
        // EXACT PLANIMETER MATCH!
        this.combo++;
        this.comboTimer = 14;
        this.totalCaptures++;
        this.capturesInSector++;

        let crystalsHit = 0;
        for (const sc of result.solidCells) {
          this.cells[sc.r][sc.c].state = 'captured';
          if (this.cells[sc.r][sc.c].crystal) {
            this.cells[sc.r][sc.c].crystal = false;
            crystalsHit++;
          }
          // Cancel calving crack if player captured that cell safely
          if (this.calveCrack && this.calveCrack.c === sc.c && this.calveCrack.r === sc.r) {
            this.calveCrack = null;
          }
        }

        const basePts = 100 * this.targetArea;
        const comboBonus = this.combo > 1 ? (this.combo - 1) * 75 : 0;
        const crystalPts = crystalsHit * 150;
        const gained = basePts + comboBonus + crystalPts;
        this.score += gained;
        const timeGain = 6 + (this.combo > 2 ? 2 : 0);
        this.timeLeft = Math.min(this.maxTime, this.timeLeft + timeGain);

        this.captureFlashes.push({ cells: result.solidCells, age: 0, dur: 0.65 });
        this._spawnCaptureParticles(result.solidCells, crystalsHit > 0);
        this.fjord.addRipple(this.floeRect.x + this.floeRect.w * 0.5, this.floeRect.y + this.floeRect.h + 18, 95);
        this.sound.playExactMatch(this.combo);
        if (crystalsHit > 0) this.sound.playCrystalBonus();

        const label = crystalsHit > 0 ? `EXACT! +${gained} ★` : `EXACT! +${gained}`;
        this._spawnFloatText(cx, cy - 8, label, '#5ef0a8', 1.15);
        if (this.combo >= 2) {
          this._spawnFloatText(cx, cy + 20, `STREAK ×${this.combo} · +${timeGain}s`, '#f4d38c', 0.85);
        }

        if (!this.hintFaded) {
          this.hintFaded = true;
          this.elControlHint.classList.add('faded');
        }

        this.trace = [];
        this.previewEval = null;
        this._saveBest();

        if (this.capturesInSector >= this.capturesNeeded) {
          this._advanceSector();
        } else {
          this._rollNewTarget();
        }
      } else {
        // MISMATCH — costs 1 Integrity Pin & resets streak
        const diff = result.solidCount - this.targetArea;
        this.combo = 0;
        this.pins = Math.max(0, this.pins - 1);
        this.shakeMag = 9;
        this.sound.playMismatch();
        const msg = diff > 0 ? `OVER BY +${diff}` : `UNDER BY ${diff}`;
        this._spawnFloatText(cx, cy, msg, '#ff7d7d', 1.1);
        this.captureFlashes.push({ cells: result.solidCells, age: 0, dur: 0.4, bad: true });
        this.trace = [];
        this.previewEval = null;

        if (this.pins <= 0) {
          this._triggerGameOver('pins');
          return;
        }
      }

      this._updateHud();
    }

    _spawnCaptureParticles(cells, hasCrystal) {
      const { x, y, cellSize } = this.floeRect;
      for (const sc of cells) {
        const cx = x + (sc.c + 0.5) * cellSize;
        const cy = y + (sc.r + 0.5) * cellSize;
        for (let i = 0; i < 6; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 45 + Math.random() * 110;
          this.particles.push({
            x: cx,
            y: cy,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 35,
            size: 2.5 + Math.random() * 3.5,
            color: hasCrystal && Math.random() > 0.45 ? COLORS.crystal : Math.random() > 0.5 ? '#5ef0a8' : '#e6f9ff',
            age: 0,
            life: 0.55 + Math.random() * 0.35,
          });
        }
      }
    }

    _spawnFloatText(x, y, text, color, scale = 1) {
      this.floatTexts.push({ x, y, text, color, scale, age: 0, life: 1.2 });
    }

    /* ---------------- HUD Sync ---------------- */
    _updateHud() {
      this.elSector.textContent = String(this.sector);
      this.elScore.textContent = String(this.score);
      this.elTarget.textContent = String(this.targetArea);
      this.elProgressLabel.textContent = `SURVEY ${this.capturesInSector}/${this.capturesNeeded}`;

      if (this.combo >= 2) {
        this.elCombo.classList.add('active');
        this.elComboVal.textContent = `×${this.combo}`;
      } else {
        this.elCombo.classList.remove('active');
        this.elComboVal.textContent = '×1';
      }

      // Integrity pins
      const pinDots = this.elPinsList.querySelectorAll('.pin-dot');
      pinDots.forEach((dot, idx) => {
        dot.classList.toggle('active', idx < this.pins);
        dot.classList.toggle('lost', idx >= this.pins);
      });

      // Live area readout & planimeter dial needle
      const curArea = this.previewEval ? this.previewEval.solidCount : null;
      this.elArea.textContent = curArea !== null ? String(curArea) : '—';

      this.elDial.classList.remove('state-exact', 'state-over', 'state-under');
      const circumference = 169.65;
      let ratio = 0;
      if (curArea !== null && this.targetArea > 0) {
        ratio = Math.min(1.25, curArea / this.targetArea);
        if (curArea === this.targetArea) {
          this.elDial.classList.add('state-exact');
          this.elDialProgress.style.stroke = '#5ef0a8';
        } else if (curArea > this.targetArea) {
          this.elDial.classList.add('state-over');
          this.elDialProgress.style.stroke = '#ff6e6e';
        } else {
          this.elDial.classList.add('state-under');
          this.elDialProgress.style.stroke = '#57e0f2';
        }
      } else {
        this.elDialProgress.style.stroke = '#57e0f2';
      }

      const clampedRing = Math.min(1, ratio);
      this.elDialProgress.style.strokeDashoffset = String(circumference * (1 - clampedRing));
      const needleDeg = -120 + Math.min(1.18, ratio) * 240;
      this.elNeedleGroup.setAttribute('transform', `rotate(${needleDeg.toFixed(1)} 32 32)`);

      this.elBtnUndo.disabled = this.trace.length === 0;
      this.elBtnCancel.disabled = this.trace.length === 0;
      this._updateTimerHud();
    }

    _updateTimerHud() {
      const sec = Math.max(0, Math.ceil(this.timeLeft));
      this.elTime.textContent = String(sec);
      const pct = Math.max(0, Math.min(100, (this.timeLeft / Math.max(1, this.maxTime)) * 100));
      this.elTimerBar.style.width = `${pct.toFixed(1)}%`;
      this.elTimerPill.classList.toggle('low', sec <= 12 && this.state === 'playing');
    }

    /* ---------------- Fixed-Clamped Loop ---------------- */
    _loop(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
      this.lastFrame = now;

      if (this.state !== 'paused') {
        this.time += dt;
        this._update(dt);
      }
      this._render();
      requestAnimationFrame((ts) => this._loop(ts));
    }

    _update(dt) {
      this.fjord.update(dt, this.time, this.sound, this.state === 'playing');

      // Gentle ambient planimeter rig motion on title screen
      if (this.state === 'title') {
        const cx = this.floeRect.x + this.floeRect.w * 0.5 + Math.cos(this.time * 0.65) * this.floeRect.w * 0.22;
        const cy = this.floeRect.y + this.floeRect.h * 0.5 + Math.sin(this.time * 0.9) * this.floeRect.h * 0.2;
        this.rig.setTarget(cx, cy);
      }

      this.rig.update(dt);
      this.shakeMag = Math.max(0, this.shakeMag - dt * 28);

      // Update particles & floating texts
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.age += dt;
        p.vy += 200 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.age >= p.life) this.particles.splice(i, 1);
      }

      for (let i = this.floatTexts.length - 1; i >= 0; i--) {
        const ft = this.floatTexts[i];
        ft.age += dt;
        ft.y -= dt * 34;
        if (ft.age >= ft.life) this.floatTexts.splice(i, 1);
      }

      for (let i = this.captureFlashes.length - 1; i >= 0; i--) {
        const fl = this.captureFlashes[i];
        fl.age += dt;
        if (fl.age >= fl.dur) this.captureFlashes.splice(i, 1);
      }

      // Sector clear transition
      if (this.state === 'sector_clear') {
        this.sectorTransitionTimer -= dt;
        if (this.sectorTransitionTimer <= 0) {
          this.elSectorBanner.classList.add('hidden');
          this.state = 'playing';
          this._setupSector(this.sector + 1, false);
        }
        return;
      }

      if (this.state !== 'playing') return;

      // Arcade countdown timer
      this.timeLeft -= dt;
      if (this.combo > 0) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) {
          this.combo = 0;
          this.comboTimer = 0;
          this._updateHud();
        }
      }
      this.hazardHitCooldown = Math.max(0, this.hazardHitCooldown - dt);
      this._updateHazards(dt);
      const curSec = Math.ceil(this.timeLeft);
      if (curSec !== this.lastTickSec) {
        this.lastTickSec = curSec;
        if (curSec <= 10 && curSec > 0) {
          this.sound.playTick(curSec <= 5);
        }
      }
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this._updateTimerHud();
        this._triggerGameOver('time');
        return;
      }
      this._updateTimerHud();

      // Medium-difficulty edge glacier fracture tremor (Sector 2+)
      if (this.sector >= 2) {
        if (this.calveCrack) {
          this.calveCrack.timer -= dt;
          if (this.calveCrack.timer <= 0) {
            const { c, r } = this.calveCrack;
            this.calveCrack = null;
            if (this.cells[r] && this.cells[r][c] && this.cells[r][c].state === 'solid') {
              this.cells[r][c].state = 'hole';
              const fx = this.floeRect.x + (c + 0.5) * this.floeRect.cellSize;
              const fy = this.floeRect.y + (r + 0.5) * this.floeRect.cellSize;
              this.fjord.addRipple(fx, fy + 16, 48);
              this.sound.playCalvingDistant();
              this._spawnFloatText(fx, fy, 'CALVED!', '#9ec4d6', 0.8);
              // Keep active trace intact unless an edge became non-traversable
              let traceBroken = false;
              for (let i = 0; i < this.trace.length - 1; i++) {
                const a = this.trace[i];
                const b = this.trace[i + 1];
                if (!GridMath.isEdgeTraversable(a.x, a.y, b.x, b.y, this.cells, this.cols, this.rows)) {
                  traceBroken = true;
                  break;
                }
              }
              if (traceBroken) {
                this.trace = [];
                this.previewEval = null;
              } else {
                this._updatePreview();
              }
              // Re-roll target only if fewer solid cells remain than current target
              let solidLeft = 0;
              for (let rr = 0; rr < this.rows; rr++) {
                for (let cc = 0; cc < this.cols; cc++) {
                  if (this.cells[rr][cc].state === 'solid') solidLeft++;
                }
              }
              if (solidLeft < this.targetArea) {
                this._rollNewTarget();
              }
              this._updateHud();
            }
          }
        } else {
          this.calveEventCooldown -= dt;
          if (this.calveEventCooldown <= 0) {
            this.calveEventCooldown = Math.max(11, 18 - this.sector);
            const candidate = GridMath.findEdgeSolidCell(this.cells, this.cols, this.rows);
            if (candidate) {
              this.calveCrack = { c: candidate.c, r: candidate.r, timer: 4.5, maxTimer: 4.5 };
              this.sound.playCrackWarning();
            }
          }
        }
      }
    }

    /* ---------------- Rendering ---------------- */
    _render() {
      const ctx = this.ctx;
      ctx.save();
      if (this.shakeMag > 0.2) {
        const sx = (Math.random() - 0.5) * this.shakeMag * 2;
        const sy = (Math.random() - 0.5) * this.shakeMag * 2;
        ctx.translate(sx, sy);
      }

      // 1. Fjord sky, mountains, water, distant icebergs
      this.fjord.drawBackdrop(ctx, this.time);

      // 2. Main floating glacier floe platform (subtle bobbing visual feel)
      const floeBob = Math.sin(this.time * 0.9) * 2.2;
      ctx.save();
      ctx.translate(0, floeBob);
      this._drawGlacierFloe(ctx);
      this._drawActiveTrace(ctx);
      this._drawHazards(ctx);
      ctx.restore();

      // 3. Foreground icebergs, ripples, calving chunks, falling snow
      this.fjord.drawForeground(ctx);

      // 4. Mechanical Planimeter Rig floating above the floe
      let rigColor = COLORS.traceLine;
      if (this.previewEval) {
        if (this.previewEval.solidCount === this.targetArea) rigColor = COLORS.traceExact;
        else if (this.previewEval.solidCount > this.targetArea) rigColor = COLORS.traceOver;
      }
      ctx.save();
      ctx.translate(0, floeBob);
      this.rig.draw(ctx, rigColor, this.trace.length > 0);
      ctx.restore();

      // 5. Particles & floating feedback
      this._drawParticles(ctx);
      this._drawFloatTexts(ctx);

      ctx.restore();
    }

    _drawGlacierFloe(ctx) {
      const { x, y, w, h, cellSize } = this.floeRect;
      const cliffH = Math.max(18, Math.round(cellSize * 0.36));
      const pad = 16;

      // Submerged icy shadow into fjord water
      ctx.save();
      ctx.fillStyle = COLORS.iceSubmerged;
      ctx.beginPath();
      ctx.roundRect(x - pad - 6, y + cliffH + 4, w + (pad + 6) * 2, h + 14, 24);
      ctx.fill();

      // Translucent turquoise submerged cliff wall (3D thickness)
      const cliffGrad = ctx.createLinearGradient(0, y + h - 8, 0, y + h + cliffH + pad);
      cliffGrad.addColorStop(0, COLORS.iceSide);
      cliffGrad.addColorStop(1, COLORS.iceSideDark);
      ctx.fillStyle = cliffGrad;
      ctx.beginPath();
      ctx.roundRect(x - pad, y - pad + 10, w + pad * 2, h + pad * 2 + cliffH - 6, 18);
      ctx.fill();

      // Vertical ice-cliff facets along the front face
      ctx.fillStyle = 'rgba(20, 74, 96, 0.25)';
      for (let c = 0; c < this.cols; c += 2) {
        ctx.fillRect(x + c * cellSize, y + h + pad - 2, cellSize, cliffH);
      }

      // Main crisp snow deck rim
      ctx.fillStyle = '#cbe6f2';
      ctx.beginPath();
      ctx.roundRect(x - pad, y - pad, w + pad * 2, h + pad * 2, 16);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.stroke();

      // Subtle brass corner survey plates on the floe deck
      const corners = [
        [x - pad + 10, y - pad + 10],
        [x + w + pad - 10, y - pad + 10],
        [x - pad + 10, y + h + pad - 10],
        [x + w + pad - 10, y + h + pad - 10],
      ];
      for (const [cx, cy] of corners) {
        ctx.beginPath();
        ctx.arc(cx, cy, 4, 0, Math.PI * 2);
        ctx.fillStyle = COLORS.brass;
        ctx.fill();
        ctx.strokeStyle = COLORS.brassDark;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();

      // Individual glacier grid cells
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          const cell = this.cells[r][c];
          const cx = x + c * cellSize;
          const cy = y + r * cellSize;

          if (cell.state === 'hole') {
            // Open sea fissure carved into glacier floe
            ctx.fillStyle = COLORS.holeDeep;
            ctx.fillRect(cx, cy, cellSize, cellSize);
            // Ice cliff edge along top inside hole
            ctx.fillStyle = '#2d7a95';
            ctx.fillRect(cx, cy, cellSize, Math.min(10, cellSize * 0.18));
            ctx.strokeStyle = 'rgba(138, 210, 230, 0.45)';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(cx + 0.75, cy + 0.75, cellSize - 1.5, cellSize - 1.5);
            // Gentle water shimmer inside hole
            const shimmer = Math.sin(this.time * 2 + c * 1.1 + r * 0.8) * 6;
            ctx.fillStyle = 'rgba(138, 210, 230, 0.16)';
            ctx.fillRect(cx + cellSize * 0.22 + shimmer, cy + cellSize * 0.56, cellSize * 0.38, 2.2);
          } else if (cell.state === 'captured') {
            ctx.fillStyle = '#7bb8ce';
            ctx.fillRect(cx, cy, cellSize, cellSize);
            ctx.fillStyle = 'rgba(20, 74, 96, 0.16)';
            ctx.fillRect(cx + 2, cy + 2, cellSize - 4, cellSize - 4);
            // Subtle engraved brass surveyor diagonal hatching
            ctx.strokeStyle = 'rgba(217, 173, 95, 0.34)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(cx + 8, cy + cellSize - 8);
            ctx.lineTo(cx + cellSize - 8, cy + 8);
            ctx.stroke();
            ctx.strokeStyle = COLORS.capturedBorder;
            ctx.lineWidth = 1;
            ctx.strokeRect(cx + 0.5, cy + 0.5, cellSize - 1, cellSize - 1);
          } else {
            // Solid uncaptured snow glacier tile with sculpted frost sheen
            ctx.fillStyle = cell.tint === 0 ? COLORS.iceTop : COLORS.iceTopAlt;
            ctx.fillRect(cx, cy, cellSize, cellSize);
            // Soft sunlit top-left bevel highlight
            ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
            ctx.fillRect(cx + 1, cy + 1, cellSize - 2, 2);
            ctx.fillRect(cx + 1, cy + 1, 2, cellSize - 2);
            // Subtle shadow bottom-right inner edge
            ctx.fillStyle = 'rgba(54, 126, 154, 0.14)';
            ctx.fillRect(cx + 1, cy + cellSize - 2, cellSize - 2, 1.5);
            ctx.strokeStyle = COLORS.gridLine;
            ctx.lineWidth = 1;
            ctx.strokeRect(cx + 0.5, cy + 0.5, cellSize - 1, cellSize - 1);

            // Bonus Frozen Core Crystal
            if (cell.crystal) {
              this._drawCrystal(ctx, cx + cellSize * 0.5, cy + cellSize * 0.5, cellSize * 0.22);
            }
          }
        }
      }

      // Live preview shading inside candidate loop
      if (this.previewEval && this.previewEval.solidCells.length > 0) {
        const cnt = this.previewEval.solidCount;
        const fill =
          cnt === this.targetArea
            ? 'rgba(94, 240, 168, 0.38)'
            : cnt > this.targetArea
            ? 'rgba(255, 110, 110, 0.32)'
            : 'rgba(87, 224, 242, 0.24)';
        ctx.fillStyle = fill;
        for (const sc of this.previewEval.solidCells) {
          ctx.fillRect(x + sc.c * cellSize + 1, y + sc.r * cellSize + 1, cellSize - 2, cellSize - 2);
        }
      }

      // Capture / mismatch flashes
      for (const fl of this.captureFlashes) {
        const alpha = Math.max(0, 1 - fl.age / fl.dur);
        ctx.fillStyle = fl.bad
          ? `rgba(255, 100, 100, ${alpha * 0.55})`
          : `rgba(94, 240, 168, ${alpha * 0.65})`;
        for (const sc of fl.cells) {
          ctx.fillRect(x + sc.c * cellSize, y + sc.r * cellSize, cellSize, cellSize);
        }
      }

      // Calving fracture warning telegraph on edge cell
      if (this.calveCrack) {
        const { c, r, timer, maxTimer } = this.calveCrack;
        const cx = x + c * cellSize;
        const cy = y + r * cellSize;
        const urgency = 1 - timer / maxTimer;
        const pulse = 0.5 + 0.5 * Math.sin(this.time * (8 + urgency * 12));
        ctx.fillStyle = `rgba(255, 155, 70, ${0.18 + pulse * 0.22})`;
        ctx.fillRect(cx, cy, cellSize, cellSize);
        ctx.strokeStyle = `rgba(255, 112, 67, ${0.6 + pulse * 0.4})`;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(cx + 2, cy + 2, cellSize - 4, cellSize - 4);
        ctx.setLineDash([]);
        // Hairline crack diagonal
        ctx.beginPath();
        ctx.moveTo(cx + 8, cy + 10);
        ctx.lineTo(cx + cellSize * 0.48, cy + cellSize * 0.44);
        ctx.lineTo(cx + cellSize - 10, cy + cellSize - 12);
        ctx.strokeStyle = '#6b2a19';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      // Crisp engraved vertex rivet dots
      for (let vy = 0; vy <= this.rows; vy++) {
        for (let vx = 0; vx <= this.cols; vx++) {
          if (!GridMath.isVertexValid(vx, vy, this.cells, this.cols, this.rows)) continue;
          const sx = x + vx * cellSize;
          const sy = y + vy * cellSize;
          ctx.beginPath();
          ctx.arc(sx, sy, 2.3, 0, Math.PI * 2);
          ctx.fillStyle = COLORS.gridDot;
          ctx.fill();
        }
      }
    }

    _drawCrystal(ctx, cx, cy, r) {
      const pulse = 1 + Math.sin(this.time * 3.4 + cx * 0.05) * 0.08;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(pulse, pulse);

      // Soft warm glow
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 1.9);
      glow.addColorStop(0, 'rgba(255, 214, 107, 0.55)');
      glow.addColorStop(1, 'rgba(255, 214, 107, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.9, 0, Math.PI * 2);
      ctx.fill();

      // Hex diamond crystal
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.15);
      ctx.lineTo(r * 0.78, 0);
      ctx.lineTo(0, r * 1.15);
      ctx.lineTo(-r * 0.78, 0);
      ctx.closePath();
      ctx.fillStyle = COLORS.crystal;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#996410';
      ctx.stroke();

      // Inner facet highlight
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.85);
      ctx.lineTo(r * 0.42, 0);
      ctx.lineTo(0, r * 0.15);
      ctx.lineTo(-r * 0.42, 0);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 252, 224, 0.78)';
      ctx.fill();

      ctx.restore();
    }

    _drawActiveTrace(ctx) {
      if (this.trace.length === 0) return;

      const pts = this.trace.map((v) => this._vertexToScreen(v.x, v.y));
      let lineCol = COLORS.traceLine;
      if (this.previewEval) {
        if (this.previewEval.solidCount === this.targetArea) lineCol = COLORS.traceExact;
        else if (this.previewEval.solidCount > this.targetArea) lineCol = COLORS.traceOver;
      }

      ctx.save();
      // Dashed closing guide segment back to start anchor pin
      if (pts.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
        ctx.lineTo(pts[0].x, pts[0].y);
        ctx.strokeStyle = lineCol;
        ctx.globalAlpha = 0.45;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([7, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }

      // Main traced boundary line
      if (pts.length >= 2) {
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.strokeStyle = 'rgba(8, 32, 48, 0.6)';
        ctx.lineWidth = 7.5;
        ctx.stroke();

        // Luminous glowing planimeter trail
        ctx.save();
        ctx.shadowColor = lineCol;
        ctx.shadowBlur = 16;
        ctx.strokeStyle = lineCol;
        ctx.lineWidth = 4.2;
        ctx.stroke();
        ctx.restore();

        // Crisp bright inner core
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Diegetic live area badge right near centroid while tracing
      if (this.previewEval && this.previewEval.solidCount > 0) {
        let cx = 0, cy = 0;
        for (const p of pts) { cx += p.x; cy += p.y; }
        cx /= pts.length;
        cy /= pts.length;
        const txt = `${this.previewEval.solidCount} / ${this.targetArea}`;
        ctx.font = '800 14px "SFMono-Regular", Consolas, monospace';
        const tw = ctx.measureText(txt).width + 16;
        ctx.fillStyle = 'rgba(9, 25, 38, 0.85)';
        ctx.strokeStyle = lineCol;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(cx - tw * 0.5, cy - 13, tw, 26, 99);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = lineCol;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, cx, cy + 0.5);
      }

      // Start anchor pin (pulsing brass + crimson target)
      const start = pts[0];
      const canClose = this.trace.length >= 4;
      const pulse = canClose ? 1 + Math.sin(this.time * 7) * 0.16 : 1;
      ctx.beginPath();
      ctx.arc(start.x, start.y, 11 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = canClose ? 'rgba(94, 240, 168, 0.25)' : 'rgba(240, 100, 73, 0.25)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(start.x, start.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = canClose && this.previewEval && this.previewEval.solidCount === this.targetArea
        ? COLORS.traceExact
        : COLORS.pinRed;
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = COLORS.brassBright;
      ctx.stroke();

      ctx.restore();
    }

    _drawParticles(ctx) {
      ctx.save();
      for (const p of this.particles) {
        const a = Math.max(0, 1 - p.age / p.life);
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * a + 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawFloatTexts(ctx) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const ft of this.floatTexts) {
        const a = Math.max(0, 1 - ft.age / ft.life);
        ctx.globalAlpha = a;
        ctx.font = `800 ${Math.round(18 * ft.scale)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(7, 22, 34, 0.85)';
        ctx.strokeText(ft.text, ft.x, ft.y);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
      }
      ctx.restore();
    }

    /* ---------------- Moving Calving Iceberg Hazards ---------------- */
    _spawnHazards(sectorNum) {
      const { x, y, w, h, cellSize } = this.floeRect;
      const count = sectorNum === 1 ? 1 : Math.min(3, 1 + Math.floor(sectorNum / 2));
      this.hazards = [];
      for (let i = 0; i < count; i++) {
        const baseSpeed = 38 + sectorNum * 9 + i * 8;
        const angle = (i * 2.1 + 0.65) % (Math.PI * 2);
        const radius = Math.max(12, Math.round(cellSize * 0.28));
        // Spawn near outer edges away from center cursor
        const hx = i % 2 === 0 ? x + w * 0.16 : x + w * 0.84;
        const hy = i < 2 ? y + h * (0.2 + i * 0.6) : y + h * 0.5;
        this.hazards.push({
          x: hx,
          y: hy,
          vx: Math.cos(angle) * baseSpeed,
          vy: Math.sin(angle) * baseSpeed,
          r: radius,
          rot: Math.random() * Math.PI * 2,
          vRot: (i % 2 === 0 ? 1 : -1) * (0.45 + Math.random() * 0.35),
          pulse: Math.random() * Math.PI * 2,
        });
      }
    }

    _distPointToSegment(px, py, x1, y1, x2, y2) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const lenSq = dx * dx + dy * dy;
      if (lenSq === 0) return Math.hypot(px - x1, py - y1);
      let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    }

    _updateHazards(dt) {
      const { x, y, w, h } = this.floeRect;
      for (const hz of this.hazards) {
        hz.x += hz.vx * dt;
        hz.y += hz.vy * dt;
        hz.rot += hz.vRot * dt;
        hz.pulse += dt * 4.5;

        // Bounce cleanly within the glacier floe bounds
        if (hz.x - hz.r < x) { hz.x = x + hz.r; hz.vx = Math.abs(hz.vx); }
        if (hz.x + hz.r > x + w) { hz.x = x + w - hz.r; hz.vx = -Math.abs(hz.vx); }
        if (hz.y - hz.r < y) { hz.y = y + hz.r; hz.vy = Math.abs(hz.vy); }
        if (hz.y + hz.r > y + h) { hz.y = y + h - hz.r; hz.vy = -Math.abs(hz.vy); }

        // Check collision only while player is actively tracing a boundary
        if (this.hazardHitCooldown <= 0 && this.trace.length > 0) {
          let hit = false;
          const pts = this.trace.map((v) => this._vertexToScreen(v.x, v.y));
          // Check active stylus tip / start pin
          for (const p of pts) {
            if (Math.hypot(hz.x - p.x, hz.y - p.y) < hz.r + 5) { hit = true; break; }
          }
          // Check every traced boundary segment
          if (!hit) {
            for (let i = 0; i < pts.length - 1; i++) {
              const d = this._distPointToSegment(hz.x, hz.y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
              if (d < hz.r + 2) { hit = true; break; }
            }
          }
          if (hit) {
            this.hazardHitCooldown = 1.8;
            this.combo = 0;
            this.comboTimer = 0;
            this.pins = Math.max(0, this.pins - 1);
            this.trace = [];
            this.previewEval = null;
            this.shakeMag = 11;
            this.sound.playMismatch();
            this.fjord.addRipple(hz.x, hz.y + 8, 60);
            this._spawnFloatText(hz.x, hz.y - 16, 'BERG HIT!', '#ff6e6e', 1.1);
            if (this.pins <= 0) {
              this._triggerGameOver('pins');
              return;
            }
            this._updateHud();
            return;
          }
        }
      }
    }

    _drawHazards(ctx) {
      if (!this.hazards || this.hazards.length === 0) return;
      ctx.save();
      for (const hz of this.hazards) {
        ctx.save();
        ctx.translate(hz.x, hz.y);

        // Pulsing danger ring
        const ringAlpha = this.hazardHitCooldown > 0 ? 0.25 : 0.45 + 0.25 * Math.sin(hz.pulse);
        ctx.beginPath();
        ctx.arc(0, 0, hz.r + 5 + Math.sin(hz.pulse) * 2, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 110, 110, ${ringAlpha})`;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Shadow on ice
        ctx.fillStyle = 'rgba(8, 32, 48, 0.34)';
        ctx.beginPath();
        ctx.ellipse(2, 5, hz.r * 0.96, hz.r * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();

        // Rotating jagged calving iceberg chunk
        ctx.rotate(hz.rot);
        ctx.beginPath();
        ctx.moveTo(-hz.r * 0.88, -hz.r * 0.22);
        ctx.lineTo(-hz.r * 0.32, -hz.r * 0.92);
        ctx.lineTo(hz.r * 0.48, -hz.r * 0.74);
        ctx.lineTo(hz.r * 0.92, -hz.r * 0.08);
        ctx.lineTo(hz.r * 0.56, hz.r * 0.78);
        ctx.lineTo(-hz.r * 0.44, hz.r * 0.84);
        ctx.closePath();
        ctx.fillStyle = '#d9f4fc';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ff7d7d';
        ctx.stroke();

        // Inner icy facet
        ctx.beginPath();
        ctx.moveTo(-hz.r * 0.28, -hz.r * 0.58);
        ctx.lineTo(hz.r * 0.36, -hz.r * 0.38);
        ctx.lineTo(hz.r * 0.12, hz.r * 0.34);
        ctx.lineTo(-hz.r * 0.42, hz.r * 0.08);
        ctx.closePath();
        ctx.fillStyle = '#73c6de';
        ctx.fill();

        ctx.restore();
      }
      ctx.restore();
    }
  }

  // Boot the game once DOM is ready
  window.addEventListener('DOMContentLoaded', () => {
    window.__fjordGame = new FjordPlanimeterGame();
  });
})();
