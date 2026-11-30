// Interactive 2D Workshop Floorplan Simulator (Canvas HiDPI + Smooth Car Motion)
(function (global) {
  const CAR_COLORS = [
    '#c8102e', // Guards Red
    '#2f6f5e', // British Racing Green
    '#d49317', // Speed Yellow
    '#2c6b9e', // Cobalt Blue
    '#b85435', // Terracotta
    '#575d72', // Slate Metallic
    '#8b3a52', // Carmine
    '#343a40'  // Graphite
  ];

  function carColor(id) {
    return CAR_COLORS[(id - 1) % CAR_COLORS.length];
  }

  function rrect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function lerpAngle(a, b, t) {
    let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }

  class WorkshopStage {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.onInspect = opts.onInspect || (() => {});
      this.run = null;
      this.clock = 0;
      this.isPlaying = false;
      this.dashOffset = 0;
      this.visuals = new Map(); // id -> { x, y, angle, alpha }
      this.hitBoxes = [];
      this.hoveredId = null;
      this.selectedId = null;
      this.width = 880;
      this.height = 330;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      this._bindEvents();
      this.resize();
    }

    _bindEvents() {
      this.canvas.addEventListener('mousemove', (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        let hit = null;
        for (let i = this.hitBoxes.length - 1; i >= 0; i--) {
          const b = this.hitBoxes[i];
          if (Math.hypot(mx - b.x, my - b.y) <= b.r) {
            hit = b.id;
            break;
          }
        }
        if (hit !== this.hoveredId) {
          this.hoveredId = hit;
          this.canvas.style.cursor = hit ? 'pointer' : 'default';
          if (hit) this._emitInspect(hit);
          else if (this.selectedId) this._emitInspect(this.selectedId);
          else this.onInspect(null);
        }
      });

      this.canvas.addEventListener('mouseleave', () => {
        this.hoveredId = null;
        this.canvas.style.cursor = 'default';
        if (this.selectedId) this._emitInspect(this.selectedId);
        else this.onInspect(null);
      });

      this.canvas.addEventListener('click', (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        let hit = null;
        for (let i = this.hitBoxes.length - 1; i >= 0; i--) {
          const b = this.hitBoxes[i];
          if (Math.hypot(mx - b.x, my - b.y) <= b.r) {
            hit = b.id;
            break;
          }
        }
        this.selectedId = hit === this.selectedId ? null : hit;
        if (this.selectedId) this._emitInspect(this.selectedId);
        else this.onInspect(null);
      });
    }

    _emitInspect(id) {
      if (!this.run) return;
      const car = this.run.cars.find((c) => c.id === id);
      if (!car) return;
      const status = this._carStatusAt(car, this.clock);
      this.onInspect({ car, status, clock: this.clock });
    }

    resize() {
      const rect = this.canvas.parentElement
        ? this.canvas.parentElement.getBoundingClientRect()
        : this.canvas.getBoundingClientRect();
      const w = Math.max(320, Math.floor(rect.width || 880));
      const h = Math.max(240, Math.floor(rect.height || 330));
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = w;
      this.height = h;
      this.canvas.width = Math.round(w * this.dpr);
      this.canvas.height = Math.round(h * this.dpr);
      this.render(0.016, true);
    }

    setRun(run) {
      this.run = run;
      this.visuals.clear();
      this.selectedId = null;
      this.hoveredId = null;
      this.clock = 0;
      this.onInspect(null);
      this.render(0.016, true);
    }

    setClock(t, playing = false, snap = false) {
      this.clock = Math.max(0, t);
      this.isPlaying = playing;
      if (this.selectedId) this._emitInspect(this.selectedId);
      if (snap) this.render(0.016, true);
    }

    _carStatusAt(c, t) {
      if (t < c.ta) return { label: 'Menuju Bengkel', phase: 'incoming', progress: 0 };
      if (t < c.regStart) return { label: 'Antri Daftar', phase: 'qr', progress: 0 };
      if (t < c.regEnd) {
        return {
          label: 'Mendaftar di Resepsionis',
          phase: 'rec',
          progress: (t - c.regStart) / Math.max(0.001, c.svcReg)
        };
      }
      if (t < c.repStart) return { label: 'Menunggu Montir', phase: 'qw', progress: 0 };
      if (t < c.repEnd) {
        return {
          label: `Diperbaiki Montir ${c.mechanic}`,
          phase: c.mechanic === 1 ? 'm0' : 'm1',
          progress: (t - c.repStart) / Math.max(0.001, c.svcRep)
        };
      }
      if (t < c.payStart) return { label: 'Antri Pembayaran', phase: 'qp', progress: 0 };
      if (t < c.payEnd) {
        return {
          label: c.cashier === 'Resepsionis' ? 'Bayar di Resepsionis' : 'Membayar di Kasir',
          phase: c.cashier === 'Resepsionis' ? 'recPay' : 'cash',
          progress: (t - c.payStart) / Math.max(0.001, c.svcPay)
        };
      }
      return { label: 'Selesai & Keluar', phase: 'done', progress: 1 };
    }

    _zones() {
      const W = this.width;
      const H = this.height;
      const pad = 12;
      const gap = 10;
      const innerW = W - pad * 2;
      const innerH = H - pad * 2;
      // 4 horizontal columns across floorplan
      const c1W = innerW * 0.175; // Antri Daftar
      const c2W = innerW * 0.215; // Resepsionis (top) / Ruang Tunggu (bottom)
      const c3W = innerW * 0.275; // Montir 1 (top) / Montir 2 (bottom)
      const c4W = innerW - c1W - c2W - c3W - gap * 3; // Kasir (top) / Antri Bayar (bottom)

      const x1 = pad;
      const x2 = x1 + c1W + gap;
      const x3 = x2 + c2W + gap;
      const x4 = x3 + c3W + gap;

      const rowGap = 12;
      const topH = (innerH - rowGap) * 0.48;
      const botH = innerH - rowGap - topH;
      const yTop = pad;
      const yBot = pad + topH + rowGap;

      return {
        qr: { x: x1, y: yTop, w: c1W, h: innerH, title: 'ANTRI DAFTAR' },
        rec: { x: x2, y: yTop, w: c2W, h: topH, title: 'RESEPSIONIS' },
        qw: { x: x2, y: yBot, w: c2W, h: botH, title: 'RUANG TUNGGU' },
        m0: { x: x3, y: yTop, w: c3W, h: topH, title: 'MONTIR 1' },
        m1: { x: x3, y: yBot, w: c3W, h: botH, title: 'MONTIR 2' },
        cash: { x: x4, y: yTop, w: c4W, h: topH, title: 'KASIR' },
        qp: { x: x4, y: yBot, w: c4W, h: botH, title: 'ANTRI BAYAR' }
      };
    }

    _computeLiveSnapshot() {
      const t = this.clock;
      const shared = Boolean(this.run?.params?.shared);
      const qr = [];
      const qw = [];
      const qp = [];
      let rec = null;
      let recMode = null;
      let cash = null;
      let m0 = null;
      let m1 = null;
      let out = 0;
      const departing = [];
      const incoming = [];

      if (!this.run) {
        return { qr, qw, qp, rec, recMode, cash, m0, m1, out, departing, incoming, busyM0: 0, busyM1: 0 };
      }

      let busyM0 = 0;
      let busyM1 = 0;

      for (const c of this.run.cars) {
        if (c.repStart < t) {
          const end = Math.min(t, c.repEnd);
          const dur = Math.max(0, end - c.repStart);
          if (c.mechanic === 1) busyM0 += dur;
          else busyM1 += dur;
        }

        if (t < c.ta) {
          if (c.ta - t <= 1.2 && t > 0) {
            incoming.push({ car: c, p: 1 - (c.ta - t) / 1.2 });
          }
          continue;
        }

        if (t < c.regStart) {
          qr.push(c);
        } else if (t < c.regEnd) {
          rec = { car: c, p: (t - c.regStart) / Math.max(0.001, c.svcReg), rem: c.regEnd - t };
          recMode = 'reg';
        } else if (t < c.repStart) {
          qw.push(c);
        } else if (t < c.repEnd) {
          const obj = { car: c, p: (t - c.repStart) / Math.max(0.001, c.svcRep), rem: c.repEnd - t };
          if (c.mechanic === 1) m0 = obj;
          else m1 = obj;
        } else if (t < c.payStart) {
          qp.push(c);
        } else if (t < c.payEnd) {
          const obj = { car: c, p: (t - c.payStart) / Math.max(0.001, c.svcPay), rem: c.payEnd - t };
          if (shared) {
            rec = obj;
            recMode = 'pay';
          } else {
            cash = obj;
          }
        } else {
          out++;
          if (t - c.payEnd <= 1.35) {
            departing.push({ car: c, p: (t - c.payEnd) / 1.35 });
          }
        }
      }

      return { qr, qw, qp, rec, recMode, cash, m0, m1, out, departing, incoming, busyM0, busyM1 };
    }

    render(dt = 0.016, snap = false) {
      const ctx = this.ctx;
      const W = this.width;
      const H = this.height;
      ctx.save();
      ctx.scale(this.dpr, this.dpr);
      ctx.clearRect(0, 0, W, H);

      if (this.isPlaying) {
        this.dashOffset = (this.dashOffset - dt * 28) % 24;
      }

      const z = this._zones();
      const s = this._computeLiveSnapshot();
      const shared = Boolean(this.run?.params?.shared);

      // Floor background & architectural grid
      this._drawFloor(ctx, W, H, z, shared);

      // Draw Stations
      this._drawQueueBox(ctx, z.qr, s.qr.length, 'Pintu Masuk');
      this._drawQueueBox(ctx, z.qw, s.qw.length, 'Parkir Tunggu');
      this._drawQueueBox(ctx, z.qp, s.qp.length, shared ? 'Kembali ke Resepsionis' : 'Menuju Kasir');

      this._drawServerBay(ctx, z.rec, {
        active: s.rec,
        subtitle: shared ? 'Daftar + Kasir' : 'Pendaftaran',
        accent: s.recMode === 'pay' ? '#c45d3b' : '#2d7a68',
        badge: s.recMode === 'pay' ? 'TERIMA BAYAR' : s.rec ? 'PROSES DAFTAR' : shared ? 'MODE GABUNG' : 'SIAP',
        isLift: false
      });

      const util0 = this.clock > 0.01 ? (s.busyM0 / this.clock) * 100 : 0;
      const util1 = this.clock > 0.01 ? (s.busyM1 / this.clock) * 100 : 0;

      this._drawServerBay(ctx, z.m0, {
        active: s.m0,
        subtitle: `Util ${util0.toFixed(0)}%`,
        accent: '#d98218',
        badge: s.m0 ? `SERVIS #${s.m0.car.id}` : 'TERSEDIA',
        isLift: true
      });

      this._drawServerBay(ctx, z.m1, {
        active: s.m1,
        subtitle: `Util ${util1.toFixed(0)}%`,
        accent: '#d98218',
        badge: s.m1 ? `SERVIS #${s.m1.car.id}` : 'TERSEDIA',
        isLift: true
      });

      this._drawServerBay(ctx, z.cash, {
        active: s.cash,
        subtitle: shared ? 'Digabung Resepsionis' : `Selesai: ${s.out}`,
        accent: '#c8102e',
        badge: shared ? 'NONAKTIF' : s.cash ? 'PEMBAYARAN' : 'SIAP',
        isLift: false,
        disabled: shared
      });

      // Compute target coordinates for visible cars & smoothly animate them
      this.hitBoxes = [];
      const activeIds = new Set();
      const targets = [];

      // Incoming cars
      s.incoming.forEach(({ car, p }) => {
        activeIds.add(car.id);
        targets.push({
          car,
          x: lerp(-24, z.qr.x + z.qr.w * 0.5, p),
          y: z.qr.y + 42,
          angle: Math.PI / 2,
          alpha: Math.min(1, p * 1.8)
        });
      });

      // Antri Daftar queue slots (proportional 2x4 inside qr)
      const qrCap = 8;
      const qrShow = s.qr.slice(0, qrCap);
      const qrRows = 4;
      const qrRowStep = Math.min(54, Math.max(32, (z.qr.h - 74) / qrRows));
      qrShow.forEach((car, idx) => {
        activeIds.add(car.id);
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        targets.push({
          car,
          x: z.qr.x + z.qr.w * (col === 0 ? 0.34 : 0.68),
          y: z.qr.y + 54 + row * qrRowStep,
          angle: 0,
          alpha: 1,
          scale: 0.86
        });
      });

      // Resepsionis active
      if (s.rec) {
        activeIds.add(s.rec.car.id);
        targets.push({
          car: s.rec.car,
          x: z.rec.x + z.rec.w * 0.5,
          y: z.rec.y + z.rec.h * 0.54,
          angle: 0,
          alpha: 1,
          scale: 1
        });
      }

      // Ruang Tunggu slots (proportional 3x2 inside qw)
      const qwCap = 6;
      const qwShow = s.qw.slice(0, qwCap);
      const qwStep = Math.min(40, Math.max(26, z.qw.h - 86));
      qwShow.forEach((car, idx) => {
        activeIds.add(car.id);
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        targets.push({
          car,
          x: z.qw.x + z.qw.w * (0.24 + col * 0.26),
          y: z.qw.y + 52 + row * qwStep,
          angle: -Math.PI / 2,
          alpha: 1,
          scale: 0.82
        });
      });

      // Montir 1 & Montir 2
      if (s.m0) {
        activeIds.add(s.m0.car.id);
        targets.push({
          car: s.m0.car,
          x: z.m0.x + z.m0.w * 0.5,
          y: z.m0.y + z.m0.h * 0.54,
          angle: 0,
          alpha: 1,
          scale: 1,
          working: true
        });
      }
      if (s.m1) {
        activeIds.add(s.m1.car.id);
        targets.push({
          car: s.m1.car,
          x: z.m1.x + z.m1.w * 0.5,
          y: z.m1.y + z.m1.h * 0.54,
          angle: 0,
          alpha: 1,
          scale: 1,
          working: true
        });
      }

      // Antri Bayar slots (proportional 2x2 inside qp)
      const qpCap = 4;
      const qpShow = s.qp.slice(0, qpCap);
      const qpStep = Math.min(40, Math.max(26, z.qp.h - 86));
      qpShow.forEach((car, idx) => {
        activeIds.add(car.id);
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        targets.push({
          car,
          x: z.qp.x + z.qp.w * (0.34 + col * 0.34),
          y: z.qp.y + 52 + row * qpStep,
          angle: -Math.PI / 2,
          alpha: 1,
          scale: 0.82
        });
      });

      // Kasir active
      if (s.cash) {
        activeIds.add(s.cash.car.id);
        targets.push({
          car: s.cash.car,
          x: z.cash.x + z.cash.w * 0.5,
          y: z.cash.y + z.cash.h * 0.54,
          angle: 0,
          alpha: 1,
          scale: 1
        });
      }

      // Departing cars driving out
      s.departing.forEach(({ car, p }) => {
        activeIds.add(car.id);
        const startX = shared ? z.rec.x + z.rec.w * 0.5 : z.cash.x + z.cash.w * 0.85;
        const startY = shared ? z.rec.y + 18 : z.cash.y + z.cash.h * 0.55;
        targets.push({
          car,
          x: lerp(startX, W + 34, p),
          y: startY,
          angle: 0,
          alpha: Math.max(0, 1 - Math.max(0, p - 0.55) * 2.2),
          scale: 0.95
        });
      });

      // Prune visuals no longer active
      for (const id of this.visuals.keys()) {
        if (!activeIds.has(id)) this.visuals.delete(id);
      }

      const smooth = snap ? 1 : Math.min(1, dt * 11);
      for (const tgt of targets) {
        let v = this.visuals.get(tgt.car.id);
        const sc = tgt.scale || 1;
        if (!v) {
          v = { x: tgt.x, y: tgt.y, angle: tgt.angle, alpha: tgt.alpha, scale: sc };
          this.visuals.set(tgt.car.id, v);
        } else {
          v.x = lerp(v.x, tgt.x, smooth);
          v.y = lerp(v.y, tgt.y, smooth);
          v.angle = lerpAngle(v.angle, tgt.angle, smooth);
          v.alpha = lerp(v.alpha, tgt.alpha, smooth);
          v.scale = lerp(v.scale || 1, sc, smooth);
        }
        this._drawTopCar(ctx, tgt.car.id, v.x, v.y, v.angle, v.alpha, tgt.working, v.scale);
        this.hitBoxes.push({ id: tgt.car.id, x: v.x, y: v.y, r: 21 * v.scale });
      }

      // Queue overflow pills
      if (s.qr.length > qrCap) this._drawOverflow(ctx, z.qr, `+${s.qr.length - qrCap} antri`);
      if (s.qw.length > qwCap) this._drawOverflow(ctx, z.qw, `+${s.qw.length - qwCap} antri`);
      if (s.qp.length > qpCap) this._drawOverflow(ctx, z.qp, `+${s.qp.length - qpCap} antri`);

      // Exit badge
      this._drawExitBadge(ctx, W, shared ? z.rec : z.cash, s.out);

      ctx.restore();
    }

    _drawFloor(ctx, W, H, z, shared) {
      // Subtle architectural blueprint grid
      ctx.save();
      ctx.strokeStyle = 'rgba(28, 28, 28, 0.045)';
      ctx.lineWidth = 1;
      for (let gx = 20; gx < W; gx += 28) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, H);
        ctx.stroke();
      }
      for (let gy = 20; gy < H; gy += 28) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(W, gy);
        ctx.stroke();
      }

      // Connecting route paths
      const link = (x1, y1, x2, y2, color = 'rgba(28,28,28,0.18)') => {
        ctx.beginPath();
        ctx.setLineDash([5, 5]);
        ctx.lineDashOffset = this.dashOffset;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8;
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.setLineDash([]);
      };

      // qr -> rec -> qw -> m0 & m1 -> qp -> cash/rec
      link(z.qr.x + z.qr.w, z.rec.y + z.rec.h * 0.5, z.rec.x, z.rec.y + z.rec.h * 0.5);
      link(z.rec.x + z.rec.w * 0.5, z.rec.y + z.rec.h, z.qw.x + z.qw.w * 0.5, z.qw.y);
      link(z.qw.x + z.qw.w, z.qw.y + z.qw.h * 0.35, z.m0.x, z.m0.y + z.m0.h * 0.65);
      link(z.qw.x + z.qw.w, z.qw.y + z.qw.h * 0.65, z.m1.x, z.m1.y + z.m1.h * 0.5);
      link(z.m0.x + z.m0.w, z.m0.y + z.m0.h * 0.65, z.qp.x, z.qp.y + z.qp.h * 0.35);
      link(z.m1.x + z.m1.w, z.m1.y + z.m1.h * 0.5, z.qp.x, z.qp.y + z.qp.h * 0.55);

      if (shared) {
        // Curved dashed return route from Antri Bayar back to Resepsionis
        ctx.beginPath();
        ctx.setLineDash([5, 5]);
        ctx.lineDashOffset = this.dashOffset;
        ctx.strokeStyle = 'rgba(196, 93, 59, 0.45)';
        ctx.lineWidth = 2;
        ctx.moveTo(z.qp.x + z.qp.w * 0.3, z.qp.y);
        ctx.bezierCurveTo(
          z.qp.x + z.qp.w * 0.1,
          z.cash.y + z.cash.h * 0.6,
          z.rec.x + z.rec.w * 0.9,
          z.rec.y - 10,
          z.rec.x + z.rec.w * 0.72,
          z.rec.y + 4
        );
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        link(z.qp.x + z.qp.w * 0.5, z.qp.y, z.cash.x + z.cash.w * 0.5, z.cash.y + z.cash.h);
      }

      ctx.restore();
    }

    _drawQueueBox(ctx, box, count, sub) {
      ctx.save();
      rrect(ctx, box.x, box.y, box.w, box.h, 14);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(28, 28, 28, 0.09)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Header
      ctx.fillStyle = '#1c1c1c';
      ctx.font = '700 10px "Plus Jakarta Sans", "Segoe UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(box.title, box.x + 10, box.y + 18);

      // Count pill
      const pillTxt = `${count}`;
      ctx.font = '700 10px "Plus Jakarta Sans", "Segoe UI", sans-serif';
      const pw = Math.max(20, ctx.measureText(pillTxt).width + 12);
      rrect(ctx, box.x + box.w - pw - 8, box.y + 7, pw, 16, 8);
      ctx.fillStyle = count > 0 ? '#1c1c1c' : 'rgba(28,28,28,0.08)';
      ctx.fill();
      ctx.fillStyle = count > 0 ? '#fff' : '#666';
      ctx.textAlign = 'center';
      ctx.fillText(pillTxt, box.x + box.w - pw / 2 - 8, box.y + 18);

      ctx.fillStyle = 'rgba(28, 28, 28, 0.45)';
      ctx.font = '500 9px "Plus Jakarta Sans", "Segoe UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(sub, box.x + 10, box.y + 31);

      ctx.restore();
    }

    _drawServerBay(ctx, box, opts) {
      ctx.save();
      const { active, subtitle, accent, badge, isLift, disabled } = opts;

      rrect(ctx, box.x, box.y, box.w, box.h, 16);
      if (disabled) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
        ctx.fill();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(28, 28, 28, 0.16)';
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.fillStyle = active ? 'rgba(255, 255, 255, 0.92)' : 'rgba(255, 255, 255, 0.68)';
        ctx.fill();
        ctx.strokeStyle = active ? accent : 'rgba(28, 28, 28, 0.1)';
        ctx.lineWidth = active ? 1.8 : 1;
        ctx.stroke();
      }

      // Hydraulic lift rails inside Montir bays
      if (isLift) {
        const lx = box.x + box.w * 0.2;
        const lw = box.w * 0.6;
        const ly = box.y + box.h * 0.36;
        const lh = box.h * 0.38;
        ctx.fillStyle = active ? 'rgba(217, 130, 24, 0.10)' : 'rgba(28, 28, 28, 0.04)';
        rrect(ctx, lx, ly, lw, lh, 8);
        ctx.fill();
        ctx.fillStyle = active ? 'rgba(217, 130, 24, 0.55)' : 'rgba(28, 28, 28, 0.15)';
        ctx.fillRect(lx + 6, ly + 4, lw - 12, 3);
        ctx.fillRect(lx + 6, ly + lh - 7, lw - 12, 3);
      }

      // Title
      ctx.fillStyle = disabled ? 'rgba(28,28,28,0.45)' : '#1c1c1c';
      ctx.font = '700 10.5px "Plus Jakarta Sans", "Segoe UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(box.title, box.x + 11, box.y + 19);

      // Subtitle
      ctx.fillStyle = 'rgba(28, 28, 28, 0.55)';
      ctx.font = '500 9.5px "Plus Jakarta Sans", "Segoe UI", sans-serif';
      ctx.fillText(subtitle, box.x + 11, box.y + 32);

      // Status pill top-right
      ctx.font = '700 8.5px "Plus Jakarta Sans", "Segoe UI", sans-serif';
      const bw = Math.min(box.w * 0.54, ctx.measureText(badge).width + 12);
      rrect(ctx, box.x + box.w - bw - 8, box.y + 8, bw, 16, 8);
      ctx.fillStyle = active ? accent : 'rgba(28,28,28,0.07)';
      ctx.fill();
      ctx.fillStyle = active ? '#fff' : 'rgba(28,28,28,0.55)';
      ctx.textAlign = 'center';
      ctx.fillText(badge, box.x + box.w - bw / 2 - 8, box.y + 19);

      // Progress bar at bottom when active
      if (active) {
        const barX = box.x + 11;
        const barY = box.y + box.h - 14;
        const barW = box.w - 22;
        const p = Math.max(0, Math.min(1, active.p));

        rrect(ctx, barX, barY, barW, 6, 3);
        ctx.fillStyle = 'rgba(28, 28, 28, 0.08)';
        ctx.fill();

        rrect(ctx, barX, barY, Math.max(6, barW * p), 6, 3);
        ctx.fillStyle = accent;
        ctx.fill();

        ctx.fillStyle = 'rgba(28, 28, 28, 0.68)';
        ctx.font = '600 9px "Plus Jakarta Sans", "Segoe UI", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`-${Math.max(0, active.rem).toFixed(1)} mnt`, box.x + box.w - 11, barY - 4);
      }

      ctx.restore();
    }

    _drawTopCar(ctx, id, x, y, angle, alpha = 1, working = false, scale = 1) {
      const col = carColor(id);
      const isSelected = id === this.selectedId || id === this.hoveredId;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.rotate(angle);

      if (isSelected) {
        ctx.beginPath();
        ctx.arc(0, 0, 22, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(200, 16, 46, 0.14)';
        ctx.fill();
        ctx.strokeStyle = '#1c1c1c';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Drop shadow
      ctx.fillStyle = 'rgba(20, 16, 8, 0.22)';
      rrect(ctx, -17, -8, 35, 19, 8);
      ctx.fill();

      // Tires
      ctx.fillStyle = '#1b1b1b';
      rrect(ctx, -13, -10.5, 8, 3, 1.5);
      ctx.fill();
      rrect(ctx, 5, -10.5, 8, 3, 1.5);
      ctx.fill();
      rrect(ctx, -13, 7.5, 8, 3, 1.5);
      ctx.fill();
      rrect(ctx, 5, 7.5, 8, 3, 1.5);
      ctx.fill();

      // Car body
      ctx.fillStyle = col;
      rrect(ctx, -17, -9, 34, 18, 7.5);
      ctx.fill();

      // Specular highlight
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      rrect(ctx, -14, -7, 28, 4, 2);
      ctx.fill();

      // Cabin / glass
      ctx.fillStyle = '#1f2933';
      rrect(ctx, -9, -6.5, 16, 13, 4.5);
      ctx.fill();

      // Roof cap
      ctx.fillStyle = col;
      rrect(ctx, -6, -5.2, 9, 10.4, 3);
      ctx.fill();

      // Headlights (front = +x)
      ctx.fillStyle = '#fff5cc';
      ctx.fillRect(14.5, -6.5, 2.2, 3.4);
      ctx.fillRect(14.5, 3.1, 2.2, 3.4);

      // Taillights (rear = -x)
      ctx.fillStyle = '#ff3b3b';
      ctx.fillRect(-16.8, -6, 1.8, 3.2);
      ctx.fillRect(-16.8, 2.8, 1.8, 3.2);

      // Subtle diagnostic pulse when being repaired
      if (working) {
        const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.01);
        ctx.beginPath();
        ctx.arc(11, 0, 2.5 + pulse * 2.5, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 224, 102, ${0.7 - pulse * 0.45})`;
        ctx.fill();
      }

      // Unrotated ID pill centered cleanly
      ctx.rotate(-angle);
      ctx.beginPath();
      ctx.arc(0, 0, 7.8, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.15)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#181818';
      ctx.font = '800 8.5px "Plus Jakarta Sans", "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(id), 0, 0.5);

      ctx.restore();
    }

    _drawOverflow(ctx, box, label) {
      ctx.save();
      const w = 68;
      const h = 18;
      const x = box.x + box.w / 2 - w / 2;
      const y = box.y + box.h - 24;
      rrect(ctx, x, y, w, h, 9);
      ctx.fillStyle = '#1c1c1c';
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '700 9px "Plus Jakarta Sans", "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + w / 2, y + h / 2 + 0.5);
      ctx.restore();
    }

    _drawExitBadge(ctx, W, refBox, outCount) {
      ctx.save();
      const label = `KELUAR · ${outCount}`;
      ctx.font = '700 9px "Plus Jakarta Sans", "Segoe UI", sans-serif';
      const w = ctx.measureText(label).width + 18;
      const x = W - w - 16;
      const y = refBox.y + refBox.h - 24;
      rrect(ctx, x, y, w, 18, 9);
      ctx.fillStyle = 'rgba(45, 122, 104, 0.14)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(45, 122, 104, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#205c4e';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + w / 2, y + 9.5);
      ctx.restore();
    }
  }

  global.WorkshopStage = WorkshopStage;
})(window);
