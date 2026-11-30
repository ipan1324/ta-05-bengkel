// Interactive HiDPI Canvas Charts for Simulasi Bengkel
(function (global) {
  function rrect(ctx, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function prepCanvas(canvas) {
    const rect = canvas.parentElement
      ? canvas.parentElement.getBoundingClientRect()
      : canvas.getBoundingClientRect();
    const w = Math.max(240, Math.floor(rect.width || 420));
    const h = Math.max(150, Math.floor(rect.height || 200));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  function drawEmpty(ctx, w, h, msg) {
    ctx.fillStyle = 'rgba(28,28,28,0.45)';
    ctx.font = '500 12px "Plus Jakarta Sans", "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(msg || 'Menunggu data simulasi...', w / 2, h / 2);
  }

  function showTip(tipEl, clientX, clientY, html) {
    if (!tipEl) return;
    tipEl.innerHTML = html;
    tipEl.classList.add('on');
    const pad = 14;
    const parent = tipEl.offsetParent;
    if (!parent) return;
    const pr = parent.getBoundingClientRect();
    let left = clientX - pr.left + pad;
    let top = clientY - pr.top - 12;
    if (left + 190 > pr.width) left = clientX - pr.left - 195;
    if (top + 95 > pr.height) top = pr.height - 100;
    if (top < 6) top = 6;
    tipEl.style.left = left + 'px';
    tipEl.style.top = top + 'px';
  }

  function hideTip(tipEl) {
    if (tipEl) tipEl.classList.remove('on');
  }

  class ChartSuite {
    constructor(opts) {
      this.canvases = opts.canvases; // { queue, util, cycle, hist }
      this.tipEl = opts.tipEl;
      this.run = null;
      this.compareRun = null;
      this.maxClock = null; // null = full run, number = live snapshot up to maxClock
      this.seriesVisible = { qw: true, qr: true, qp: true, sys: true };
      this.hover = { queue: null, cycle: null, hist: null };
      this._bindHover();
    }

    _bindHover() {
      const qC = this.canvases.queue;
      if (qC) {
        qC.addEventListener('mousemove', (e) => {
          const r = qC.getBoundingClientRect();
          this.hover.queue = { x: e.clientX - r.left, y: e.clientY - r.top, cx: e.clientX, cy: e.clientY };
          this.drawQueue();
        });
        qC.addEventListener('mouseleave', () => {
          this.hover.queue = null;
          hideTip(this.tipEl);
          this.drawQueue();
        });
      }

      const cC = this.canvases.cycle;
      if (cC) {
        cC.addEventListener('mousemove', (e) => {
          const r = cC.getBoundingClientRect();
          this.hover.cycle = { x: e.clientX - r.left, y: e.clientY - r.top, cx: e.clientX, cy: e.clientY };
          this.drawCycle();
        });
        cC.addEventListener('mouseleave', () => {
          this.hover.cycle = null;
          hideTip(this.tipEl);
          this.drawCycle();
        });
      }

      const hC = this.canvases.hist;
      if (hC) {
        hC.addEventListener('mousemove', (e) => {
          const r = hC.getBoundingClientRect();
          this.hover.hist = { x: e.clientX - r.left, y: e.clientY - r.top, cx: e.clientX, cy: e.clientY };
          this.drawHist();
        });
        hC.addEventListener('mouseleave', () => {
          this.hover.hist = null;
          hideTip(this.tipEl);
          this.drawHist();
        });
      }
    }

    setData(run, compareRun = null, maxClock = null) {
      this.run = run;
      this.compareRun = compareRun;
      this.maxClock = maxClock;
      this.drawAll();
    }

    toggleSeries(key) {
      this.seriesVisible[key] = !this.seriesVisible[key];
      this.drawQueue();
    }

    drawAll() {
      this.drawQueue();
      this.drawUtil();
      this.drawCycle();
      this.drawHist();
    }

    _filteredFrames() {
      if (!this.run || !this.run.frames.length) return [];
      if (this.maxClock == null) return this.run.frames;
      return this.run.frames.filter((f) => f.t <= this.maxClock + 1e-9);
    }

    drawQueue() {
      const canvas = this.canvases.queue;
      if (!canvas) return;
      const { ctx, w, h } = prepCanvas(canvas);
      const frames = this._filteredFrames();
      if (!frames.length) {
        drawEmpty(ctx, w, h);
        ctx.restore();
        return;
      }

      const pad = { l: 34, r: 14, t: 16, b: 24 };
      const pw = w - pad.l - pad.r;
      const ph = h - pad.t - pad.b;
      const maxT = Math.max(1, this.maxClock != null ? this.maxClock : this.run.stats.total);

      let maxY = 4;
      for (const f of frames) {
        if (this.seriesVisible.sys) maxY = Math.max(maxY, f.inSys);
        if (this.seriesVisible.qw) maxY = Math.max(maxY, f.qw.length);
        if (this.seriesVisible.qr) maxY = Math.max(maxY, f.qr.length);
        if (this.seriesVisible.qp) maxY = Math.max(maxY, f.qp.length);
      }
      maxY = Math.ceil(maxY * 1.15);

      const xOf = (t) => pad.l + (t / maxT) * pw;
      const yOf = (v) => pad.t + ph - (v / maxY) * ph;

      // Grid & Y labels
      ctx.strokeStyle = 'rgba(28,28,28,0.08)';
      ctx.lineWidth = 1;
      ctx.fillStyle = 'rgba(28,28,28,0.5)';
      ctx.font = '500 9.5px "Plus Jakarta Sans", "Segoe UI", sans-serif';
      const ticks = 4;
      for (let i = 0; i <= ticks; i++) {
        const v = Math.round((maxY * i) / ticks);
        const y = yOf(v);
        ctx.beginPath();
        ctx.moveTo(pad.l, y);
        ctx.lineTo(w - pad.r, y);
        ctx.stroke();
        ctx.textAlign = 'right';
        ctx.fillText(String(v), pad.l - 6, y + 3);
      }

      // X axis ticks
      for (let i = 0; i <= 4; i++) {
        const t = (maxT * i) / 4;
        const x = xOf(t);
        ctx.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center';
        ctx.fillText(`${t.toFixed(0)}m`, x, h - 7);
      }

      const drawStepSeries = (getter, color, fillAlpha = 0, dashed = false) => {
        ctx.save();
        ctx.beginPath();
        let prevY = yOf(getter(frames[0]));
        ctx.moveTo(xOf(frames[0].t), prevY);
        for (let i = 1; i < frames.length; i++) {
          const fx = xOf(frames[i].t);
          ctx.lineTo(fx, prevY);
          prevY = yOf(getter(frames[i]));
          ctx.lineTo(fx, prevY);
        }
        ctx.lineTo(xOf(maxT), prevY);

        if (fillAlpha > 0) {
          ctx.save();
          ctx.lineTo(xOf(maxT), yOf(0));
          ctx.lineTo(xOf(frames[0].t), yOf(0));
          ctx.closePath();
          ctx.fillStyle = color;
          ctx.globalAlpha = fillAlpha;
          ctx.fill();
          ctx.restore();
        }

        if (dashed) ctx.setLineDash([4, 3]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.restore();
      };

      if (this.seriesVisible.sys) drawStepSeries((f) => f.inSys, '#1c1c1c', 0.06, true);
      if (this.seriesVisible.qr) drawStepSeries((f) => f.qr.length, '#2d7a68', 0.08, false);
      if (this.seriesVisible.qp) drawStepSeries((f) => f.qp.length, '#4f5d95', 0.08, false);
      if (this.seriesVisible.qw) drawStepSeries((f) => f.qw.length, '#d98218', 0.16, false);

      // Hover crosshair
      if (this.hover.queue && this.hover.queue.x >= pad.l && this.hover.queue.x <= w - pad.r) {
        const ht = ((this.hover.queue.x - pad.l) / pw) * maxT;
        let snap = frames[0];
        for (let i = 0; i < frames.length; i++) {
          if (frames[i].t <= ht) snap = frames[i];
          else break;
        }
        ctx.save();
        ctx.strokeStyle = 'rgba(200,16,46,0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(this.hover.queue.x, pad.t);
        ctx.lineTo(this.hover.queue.x, pad.t + ph);
        ctx.stroke();
        ctx.restore();

        showTip(
          this.tipEl,
          this.hover.queue.cx,
          this.hover.queue.cy,
          `<b>Clock: ${ht.toFixed(1)} mnt</b>` +
            `<div>Ruang Tunggu: <b>${snap.qw.length}</b></div>` +
            `<div>Antri Daftar: <b>${snap.qr.length}</b> · Bayar: <b>${snap.qp.length}</b></div>` +
            `<div>Dalam Sistem: <b>${snap.inSys}</b> · Keluar: <b>${snap.out}</b></div>`
        );
      }

      ctx.restore();
    }

    drawUtil() {
      const canvas = this.canvases.util;
      if (!canvas) return;
      const { ctx, w, h } = prepCanvas(canvas);
      if (!this.run) {
        drawEmpty(ctx, w, h);
        ctx.restore();
        return;
      }

      const frames = this._filteredFrames();
      const last = frames[frames.length - 1];
      const curT = this.maxClock != null ? Math.max(0.1, this.maxClock) : Math.max(0.1, this.run.stats.total);
      const shared = this.run.params.shared;

      let uM0, uM1, uRec, uCash;
      if (this.maxClock != null && last) {
        uM0 = (last.busySnap.m0 / curT) * 100;
        uM1 = (last.busySnap.m1 / curT) * 100;
        uRec = (last.busySnap.rec / curT) * 100;
        uCash = shared ? uRec : (last.busySnap.cash / curT) * 100;
      } else {
        uM0 = this.run.stats.utilM0;
        uM1 = this.run.stats.utilM1;
        uRec = this.run.stats.utilRec;
        uCash = this.run.stats.utilCash;
      }

      const items = [
        { label: 'Montir 1', val: uM0, col: '#d98218' },
        { label: 'Montir 2', val: uM1, col: '#c45d3b' },
        { label: shared ? 'Resepsionis+Kasir' : 'Resepsionis', val: uRec, col: '#2d7a68' },
        ...(shared ? [] : [{ label: 'Kasir', val: uCash, col: '#4f5d95' }])
      ];

      const padX = 14;
      const hasCmp = Boolean(this.compareRun && this.maxClock == null);
      const barAreaH = hasCmp ? h * 0.64 : h - 18;
      const rowH = Math.min(34, (barAreaH - 12) / items.length);
      const labelW = Math.min(120, w * 0.34);
      const barW = w - padX * 2 - labelW - 50;

      items.forEach((it, idx) => {
        const y = 12 + idx * rowH;
        const pct = Math.max(0, Math.min(100, it.val));
        ctx.fillStyle = '#1c1c1c';
        ctx.font = '600 11px "Plus Jakarta Sans", "Segoe UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(it.label, padX, y + 14);

        const bx = padX + labelW;
        const by = y + 4;
        rrect(ctx, bx, by, barW, 13, 6.5);
        ctx.fillStyle = 'rgba(28,28,28,0.08)';
        ctx.fill();

        rrect(ctx, bx, by, Math.max(6, (barW * pct) / 100), 13, 6.5);
        ctx.fillStyle = it.col;
        ctx.fill();

        ctx.fillStyle = '#1c1c1c';
        ctx.font = '700 11px "Plus Jakarta Sans", "Segoe UI", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`${pct.toFixed(1)}%`, w - padX, y + 14);
      });

      if (hasCmp) {
        const cy = barAreaH + 6;
        const ch = h - cy - 8;
        rrect(ctx, padX, cy, w - padX * 2, ch, 10);
        ctx.fillStyle = 'rgba(28, 28, 28, 0.045)';
        ctx.fill();

        const curS = this.run.stats;
        const cmpS = this.compareRun.stats;
        const curName = shared ? 'Gabung' : 'Terpisah';
        const cmpName = shared ? 'Terpisah' : 'Gabung';

        ctx.fillStyle = '#1c1c1c';
        ctx.font = '700 10px "Plus Jakarta Sans", "Segoe UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(`Komparasi Mode (${curName} vs ${cmpName})`, padX + 10, cy + 16);

        ctx.font = '500 10px "Plus Jakarta Sans", "Segoe UI", sans-serif';
        ctx.fillStyle = 'rgba(28,28,28,0.78)';
        ctx.fillText(
          `Rata-rata Tunggu: ${curS.waitAll.toFixed(1)}m vs ${cmpS.waitAll.toFixed(1)}m  ·  Di Sistem: ${curS.inSystem.toFixed(1)}m vs ${cmpS.inSystem.toFixed(1)}m`,
          padX + 10,
          cy + 33
        );
      }

      ctx.restore();
    }

    drawCycle() {
      const canvas = this.canvases.cycle;
      if (!canvas) return;
      const { ctx, w, h } = prepCanvas(canvas);
      if (!this.run || !this.run.cars.length) {
        drawEmpty(ctx, w, h);
        ctx.restore();
        return;
      }

      const cars =
        this.maxClock != null
          ? this.run.cars.filter((c) => c.td <= this.maxClock + 1e-9)
          : this.run.cars;

      if (!cars.length) {
        drawEmpty(ctx, w, h, 'Belum ada mobil selesai pada clock ini...');
        ctx.restore();
        return;
      }

      const pad = { l: 34, r: 12, t: 14, b: 22 };
      const pw = w - pad.l - pad.r;
      const ph = h - pad.t - pad.b;
      const maxSys = Math.max(10, ...cars.map((c) => c.inSystem));

      // Grid
      ctx.strokeStyle = 'rgba(28,28,28,0.08)';
      ctx.fillStyle = 'rgba(28,28,28,0.5)';
      ctx.font = '500 9.5px "Plus Jakarta Sans", "Segoe UI", sans-serif';
      for (let i = 0; i <= 4; i++) {
        const v = (maxSys * i) / 4;
        const y = pad.t + ph - (v / maxSys) * ph;
        ctx.beginPath();
        ctx.moveTo(pad.l, y);
        ctx.lineTo(w - pad.r, y);
        ctx.stroke();
        ctx.textAlign = 'right';
        ctx.fillText(`${v.toFixed(0)}m`, pad.l - 5, y + 3);
      }

      const step = pw / cars.length;
      const bw = Math.max(2, Math.min(20, step * 0.72));
      const parts = [
        { k: 'wr', col: '#84b5a6', name: 'Tunggu Daftar' },
        { k: 'svcReg', col: '#2d7a68', name: 'Daftar' },
        { k: 'ww', col: '#f2b866', name: 'Tunggu Montir' },
        { k: 'svcRep', col: '#d98218', name: 'Perbaikan' },
        { k: 'wp', col: '#9aa4cf', name: 'Tunggu Bayar' },
        { k: 'svcPay', col: '#4f5d95', name: 'Kasir' }
      ];

      let hoverCar = null;
      cars.forEach((c, i) => {
        const cx = pad.l + i * step + (step - bw) / 2;
        let curY = pad.t + ph;
        parts.forEach((pt) => {
          const val = c[pt.k] || 0;
          const segH = (val / maxSys) * ph;
          if (segH > 0.3) {
            ctx.fillStyle = pt.col;
            ctx.fillRect(cx, curY - segH, bw, segH);
            curY -= segH;
          }
        });

        if (
          this.hover.cycle &&
          this.hover.cycle.x >= pad.l + i * step &&
          this.hover.cycle.x < pad.l + (i + 1) * step
        ) {
          hoverCar = { c, x: cx + bw / 2 };
          ctx.strokeStyle = '#1c1c1c';
          ctx.lineWidth = 1.4;
          ctx.strokeRect(cx - 0.5, curY, bw + 1, pad.t + ph - curY);
        }

        if (cars.length <= 35 || i % Math.ceil(cars.length / 15) === 0 || i === cars.length - 1) {
          ctx.fillStyle = 'rgba(28,28,28,0.55)';
          ctx.font = '500 8.5px "Plus Jakarta Sans", "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`#${c.id}`, cx + bw / 2, h - 7);
        }
      });

      if (hoverCar) {
        const c = hoverCar.c;
        showTip(
          this.tipEl,
          this.hover.cycle.cx,
          this.hover.cycle.cy,
          `<b>Mobil #${c.id} (Montir ${c.mechanic})</b>` +
            `<div>Tunggu Total: <b>${c.totalWait.toFixed(1)} mnt</b> (Montir ${c.ww.toFixed(1)}m)</div>` +
            `<div>Servis Total: <b>${(c.svcReg + c.svcRep + c.svcPay).toFixed(1)} mnt</b></div>` +
            `<div>Di Sistem: <b>${c.inSystem.toFixed(1)} mnt</b></div>`
        );
      }

      ctx.restore();
    }

    drawHist() {
      const canvas = this.canvases.hist;
      if (!canvas) return;
      const { ctx, w, h } = prepCanvas(canvas);
      if (!this.run || !this.run.cars.length) {
        drawEmpty(ctx, w, h);
        ctx.restore();
        return;
      }

      const cars =
        this.maxClock != null
          ? this.run.cars.filter((c) => c.td <= this.maxClock + 1e-9)
          : this.run.cars;

      if (!cars.length) {
        drawEmpty(ctx, w, h, 'Menunggu mobil keluar...');
        ctx.restore();
        return;
      }

      const vals = cars.map((c) => c.inSystem);
      const minV = Math.floor(Math.min(...vals));
      const maxV = Math.ceil(Math.max(...vals, minV + 5));
      const binsCount = Math.min(10, Math.max(5, Math.ceil(Math.sqrt(cars.length))));
      const binSize = Math.max(1, (maxV - minV) / binsCount);
      const bins = Array.from({ length: binsCount }, (_, i) => ({
        lo: minV + i * binSize,
        hi: minV + (i + 1) * binSize,
        count: 0
      }));

      vals.forEach((v) => {
        let idx = Math.floor((v - minV) / binSize);
        if (idx >= binsCount) idx = binsCount - 1;
        if (idx < 0) idx = 0;
        bins[idx].count++;
      });

      const pad = { l: 30, r: 12, t: 16, b: 24 };
      const pw = w - pad.l - pad.r;
      const ph = h - pad.t - pad.b;
      const maxC = Math.max(2, ...bins.map((b) => b.count));

      ctx.strokeStyle = 'rgba(28,28,28,0.08)';
      ctx.fillStyle = 'rgba(28,28,28,0.5)';
      ctx.font = '500 9.5px "Plus Jakarta Sans", "Segoe UI", sans-serif';
      for (let i = 0; i <= 3; i++) {
        const cVal = Math.round((maxC * i) / 3);
        const y = pad.t + ph - (cVal / maxC) * ph;
        ctx.beginPath();
        ctx.moveTo(pad.l, y);
        ctx.lineTo(w - pad.r, y);
        ctx.stroke();
        ctx.textAlign = 'right';
        ctx.fillText(String(cVal), pad.l - 5, y + 3);
      }

      const step = pw / binsCount;
      const bw = Math.max(10, step * 0.72);
      let hoverBin = null;

      bins.forEach((b, i) => {
        const bx = pad.l + i * step + (step - bw) / 2;
        const bh = (b.count / maxC) * ph;
        const by = pad.t + ph - bh;

        const isHov =
          this.hover.hist &&
          this.hover.hist.x >= pad.l + i * step &&
          this.hover.hist.x < pad.l + (i + 1) * step;

        if (isHov) hoverBin = b;

        rrect(ctx, bx, by, bw, Math.max(2, bh), 5);
        ctx.fillStyle = isHov ? '#c8102e' : '#2f6f5e';
        ctx.fill();

        if (b.count > 0) {
          ctx.fillStyle = '#1c1c1c';
          ctx.font = '700 9px "Plus Jakarta Sans", "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(String(b.count), bx + bw / 2, Math.max(pad.t + 8, by - 4));
        }

        ctx.fillStyle = 'rgba(28,28,28,0.55)';
        ctx.font = '500 8.5px "Plus Jakarta Sans", "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${b.lo.toFixed(0)}-${b.hi.toFixed(0)}`, bx + bw / 2, h - 7);
      });

      // Mean line
      const mean = vals.reduce((a, v) => a + v, 0) / vals.length;
      const mx = pad.l + ((mean - minV) / Math.max(0.1, maxV - minV)) * pw;
      if (mx >= pad.l && mx <= w - pad.r) {
        ctx.save();
        ctx.strokeStyle = '#c8102e';
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(mx, pad.t);
        ctx.lineTo(mx, pad.t + ph);
        ctx.stroke();
        ctx.fillStyle = '#c8102e';
        ctx.font = '700 9px "Plus Jakarta Sans", "Segoe UI", sans-serif';
        ctx.textAlign = mx > w - 65 ? 'right' : 'left';
        ctx.fillText(`Mean ${mean.toFixed(1)}m`, mx + (mx > w - 65 ? -4 : 4), pad.t + 10);
        ctx.restore();
      }

      if (hoverBin) {
        showTip(
          this.tipEl,
          this.hover.hist.cx,
          this.hover.hist.cy,
          `<b>Rentang ${hoverBin.lo.toFixed(1)}–${hoverBin.hi.toFixed(1)} mnt</b>` +
            `<div>Jumlah Mobil: <b>${hoverBin.count}</b> (${((hoverBin.count / cars.length) * 100).toFixed(1)}%)</div>`
        );
      }

      ctx.restore();
    }
  }

  global.ChartSuite = ChartSuite;
})(window);
