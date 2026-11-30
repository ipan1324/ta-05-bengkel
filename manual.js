// Modul Hitung Manual: Trace & Rumus, Worksheet Input Manual, dan Teori Distribusi + M/M/2
(function (global) {
  const DEFAULT_MANUAL_ROWS = [
    { iat: 0, svcReg: 2.0, svcRep: 14.0, svcPay: 2.0 },
    { iat: 6.0, svcReg: 1.8, svcRep: 18.0, svcPay: 2.5 },
    { iat: 8.0, svcReg: 2.2, svcRep: 12.0, svcPay: 1.8 },
    { iat: 4.0, svcReg: 2.5, svcRep: 20.0, svcPay: 3.0 },
    { iat: 9.0, svcReg: 1.5, svcRep: 15.0, svcPay: 2.2 },
    { iat: 5.0, svcReg: 2.1, svcRep: 16.0, svcPay: 2.4 }
  ];

  const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '–');
  const f4 = (v) => (Number.isFinite(v) ? v.toFixed(4) : '–');

  class ManualModule {
    constructor(root, opts = {}) {
      this.root = root;
      this.onRunManualInSim = opts.onRunManualInSim || (() => {});
      this.run = null;
      this.subTab = 'trace'; // 'trace' | 'input' | 'theory'
      this.selectedCarId = 1;
      this.manualRows = DEFAULT_MANUAL_ROWS.map((r) => ({ ...r }));
      this.manualShared = false;
      this.distState = {
        expMean: 10,
        expU: 0.42,
        triA: 6,
        triC: 12,
        triB: 27,
        triU: 0.65
      };

      this._bindDOM();
    }

    _bindDOM() {
      const subBtns = this.root.querySelectorAll('[data-msub]');
      subBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          this.subTab = btn.dataset.msub;
          subBtns.forEach((b) => b.classList.toggle('on', b === btn));
          this.root.querySelectorAll('.mpanel').forEach((p) => {
            p.classList.toggle('on', p.dataset.mpanel === this.subTab);
          });
          this.render();
        });
      });

      // CSV Export
      const csvBtn = this.root.querySelector('#m-csv');
      if (csvBtn) {
        csvBtn.addEventListener('click', () => this._exportCSV());
      }

      // Manual Input Toolbar
      const addBtn = this.root.querySelector('#m-add-row');
      const loadSimBtn = this.root.querySelector('#m-load-sim');
      const resetBtn = this.root.querySelector('#m-reset-rows');
      const sharedChk = this.root.querySelector('#m-shared');
      const playManualBtn = this.root.querySelector('#m-play-sim');

      if (addBtn) {
        addBtn.addEventListener('click', () => {
          if (this.manualRows.length >= 30) return;
          this.manualRows.push({ iat: 8.0, svcReg: 2.0, svcRep: 15.0, svcPay: 2.0 });
          this.renderInputMode();
        });
      }
      if (loadSimBtn) {
        loadSimBtn.addEventListener('click', () => {
          if (!this.run || !this.run.cars.length) return;
          this.manualRows = this.run.cars.slice(0, 10).map((c, idx) => ({
            iat: Number((idx === 0 ? c.ta : c.iat).toFixed(2)),
            svcReg: Number(c.svcReg.toFixed(2)),
            svcRep: Number(c.svcRep.toFixed(2)),
            svcPay: Number(c.svcPay.toFixed(2))
          }));
          this.manualShared = Boolean(this.run.params?.shared);
          if (sharedChk) sharedChk.checked = this.manualShared;
          this.renderInputMode();
        });
      }
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          this.manualRows = DEFAULT_MANUAL_ROWS.map((r) => ({ ...r }));
          this.manualShared = false;
          if (sharedChk) sharedChk.checked = false;
          this.renderInputMode();
        });
      }
      if (sharedChk) {
        sharedChk.addEventListener('change', () => {
          this.manualShared = sharedChk.checked;
          this.renderInputMode();
        });
      }
      if (playManualBtn) {
        playManualBtn.addEventListener('click', () => {
          const manualRun = global.simulateManual(this.manualRows, this.manualShared);
          this.onRunManualInSim(manualRun);
        });
      }

      // Distribution Calculator Inputs
      const distIds = ['d-exp-mean', 'd-exp-u', 'd-tri-a', 'd-tri-c', 'd-tri-b', 'd-tri-u'];
      distIds.forEach((id) => {
        const el = this.root.querySelector('#' + id);
        if (el) {
          el.addEventListener('input', () => {
            const numOr = (sel, def) => {
              const v = Number(this.root.querySelector(sel).value);
              return Number.isFinite(v) ? v : def;
            };
            this.distState.expMean = Math.max(0.5, numOr('#d-exp-mean', 10));
            this.distState.expU = Math.min(0.9999, Math.max(0.0001, numOr('#d-exp-u', 0.42)));
            this.distState.triA = Math.max(0, numOr('#d-tri-a', 6));
            this.distState.triC = Math.max(this.distState.triA, numOr('#d-tri-c', 12));
            this.distState.triB = Math.max(this.distState.triA + 0.5, numOr('#d-tri-b', 27));
            this.distState.triU = Math.min(0.9999, Math.max(0.0001, numOr('#d-tri-u', 0.65)));
            this.renderTheoryMode();
          });
        }
      });
    }

    setRun(run) {
      this.run = run;
      if (run && run.cars.length && !run.cars.some((c) => c.id === this.selectedCarId)) {
        this.selectedCarId = run.cars[0].id;
      }
      this.render();
    }

    render() {
      if (this.subTab === 'trace') this.renderTraceMode();
      else if (this.subTab === 'input') this.renderInputMode();
      else this.renderTheoryMode();
    }

    renderTraceMode() {
      const formulasEl = this.root.querySelector('#m-formulas');
      const tbodyEl = this.root.querySelector('#m-trace-body');
      const detailEl = this.root.querySelector('#m-car-detail');
      if (!this.run || !formulasEl || !tbodyEl || !detailEl) return;

      const S = this.run.stats;
      const cars = this.run.cars;

      formulasEl.innerHTML = `
        <div class="fcard">
          <div class="ftitle">Rata-rata Waktu Tunggu (W̄<sub>q</sub>)</div>
          <div class="feq">∑W<sub>q</sub> / N = ${f2(S.sumWaitAll)} / ${S.n} = <b>${f2(S.waitAll)} mnt</b></div>
        </div>
        <div class="fcard">
          <div class="ftitle">Rata-rata di Sistem (W̄<sub>s</sub>)</div>
          <div class="feq">∑(t<sub>keluar</sub> − t<sub>datang</sub>) / N = ${f2(S.sumInSystem)} / ${S.n} = <b>${f2(S.inSystem)} mnt</b></div>
        </div>
        <div class="fcard">
          <div class="ftitle">Utilitas 2 Montir (ρ)</div>
          <div class="feq">(${f2(S.busyM0)} + ${f2(S.busyM1)}) / (2 × ${f2(S.total)}) = <b>${f2(S.util)}%</b></div>
        </div>
        <div class="fcard">
          <div class="ftitle">Little's Law (L<sub>s</sub> = λ<sub>eff</sub> · W̄<sub>s</sub>)</div>
          <div class="feq">(${S.n} / ${f2(S.total)}) × ${f2(S.inSystem)} = <b>${f2(S.avgSys)} mobil</b></div>
        </div>
      `;

      tbodyEl.innerHTML = cars
        .map((c) => {
          const sel = c.id === this.selectedCarId ? ' class="sel"' : '';
          return `<tr data-cid="${c.id}"${sel}>
            <td><b>#${c.id}</b></td>
            <td>${c.id === 1 ? '0.00' : f2(c.iat)}</td>
            <td>${f2(c.ta)}</td>
            <td>${f2(c.regStart)}–${f2(c.regEnd)}</td>
            <td>${f2(c.wr)}</td>
            <td><span class="mbadge m${c.mechanic}">M${c.mechanic}</span></td>
            <td>${f2(c.repStart)}–${f2(c.repEnd)}</td>
            <td>${f2(c.ww)}</td>
            <td>${f2(c.payStart)}–${f2(c.payEnd)}</td>
            <td>${f2(c.wp)}</td>
            <td><b>${f2(c.totalWait)}</b></td>
            <td><b>${f2(c.inSystem)}</b></td>
          </tr>`;
        })
        .join('');

      tbodyEl.querySelectorAll('tr').forEach((tr) => {
        tr.addEventListener('click', () => {
          this.selectedCarId = Number(tr.dataset.cid);
          tbodyEl.querySelectorAll('tr').forEach((r) => r.classList.toggle('sel', Number(r.dataset.cid) === this.selectedCarId));
          this._renderCarDetail(detailEl);
        });
      });

      this._renderCarDetail(detailEl);
    }

    _renderCarDetail(el) {
      const c = this.run.cars.find((x) => x.id === this.selectedCarId) || this.run.cars[0];
      if (!c) {
        el.innerHTML = '';
        return;
      }
      const prev = this.run.cars.find((x) => x.id === c.id - 1);
      const step1 =
        c.id === 1
          ? `t<sub>datang</sub> = ${f2(c.ta)} mnt (entitas awal)`
          : `t<sub>datang</sub> = ${f2(prev.ta)} + ${f2(c.iat)} = <b>${f2(c.ta)} mnt</b>` +
            (c.uArr != null ? ` <span class="muted">(U=${f4(c.uArr)})</span>` : '');

      const step2 = `Mulai = max(${f2(c.ta)}, bebas_rec) = ${f2(c.regStart)} → W<sub>daftar</sub> = ${f2(c.regStart)} − ${f2(c.ta)} = <b>${f2(c.wr)}</b>; Selesai = ${f2(c.regStart)} + ${f2(c.svcReg)} = <b>${f2(c.regEnd)}</b>`;
      const step3 = `Montir ${c.mechanic}: Mulai = ${f2(c.repStart)} → W<sub>montir</sub> = ${f2(c.repStart)} − ${f2(c.tw)} = <b>${f2(c.ww)}</b>; Selesai = ${f2(c.repStart)} + ${f2(c.svcRep)} = <b>${f2(c.repEnd)}</b>`;
      const step4 = `${c.cashier}: Mulai = ${f2(c.payStart)} → W<sub>bayar</sub> = ${f2(c.payStart)} − ${f2(c.tp)} = <b>${f2(c.wp)}</b>; Keluar = ${f2(c.payStart)} + ${f2(c.svcPay)} = <b>${f2(c.td)}</b>`;
      const step5 = `W<sub>q</sub> = ${f2(c.wr)} + ${f2(c.ww)} + ${f2(c.wp)} = <b>${f2(c.totalWait)} mnt</b> · W<sub>sistem</sub> = ${f2(c.td)} − ${f2(c.ta)} = <b>${f2(c.inSystem)} mnt</b>`;

      el.innerHTML = `
        <div class="dhead"><span>Detail Langkah Hitung Manual · <b>Mobil #${c.id}</b></span><small>Klik baris tabel di atas untuk memeriksa mobil lain</small></div>
        <div class="dsteps">
          <div><b>1. Kedatangan:</b> ${step1}</div>
          <div><b>2. Pendaftaran:</b> ${step2}</div>
          <div><b>3. Perbaikan:</b> ${step3}</div>
          <div><b>4. Pembayaran:</b> ${step4}</div>
          <div><b>5. Total:</b> ${step5}</div>
        </div>
      `;
    }

    renderInputMode() {
      const tbody = this.root.querySelector('#m-input-body');
      const summary = this.root.querySelector('#m-input-summary');
      if (!tbody || !summary) return;

      const res = global.simulateManual(this.manualRows, this.manualShared);
      const S = res.stats;

      summary.innerHTML = `
        <div><span>Total Waktu</span><b>${f2(S.total)} mnt</b></div>
        <div><span>Rata-rata Tunggu</span><b>${f2(S.waitAll)} mnt</b></div>
        <div><span>Rata-rata di Sistem</span><b>${f2(S.inSystem)} mnt</b></div>
        <div><span>Utilitas Montir</span><b>${f2(S.util)}%</b></div>
      `;

      tbody.innerHTML = this.manualRows
        .map((row, idx) => {
          const c = res.cars[idx];
          return `<tr>
            <td><b>#${idx + 1}</b></td>
            <td><input type="number" step="0.5" min="0" data-idx="${idx}" data-field="iat" value="${row.iat}"></td>
            <td>${f2(c.ta)}</td>
            <td><input type="number" step="0.5" min="0.5" data-idx="${idx}" data-field="svcReg" value="${row.svcReg}"></td>
            <td>${f2(c.regStart)}–${f2(c.regEnd)}</td>
            <td><input type="number" step="0.5" min="0.5" data-idx="${idx}" data-field="svcRep" value="${row.svcRep}"></td>
            <td><span class="mbadge m${c.mechanic}">M${c.mechanic}</span> ${f2(c.repStart)}–${f2(c.repEnd)}</td>
            <td><input type="number" step="0.5" min="0.5" data-idx="${idx}" data-field="svcPay" value="${row.svcPay}"></td>
            <td>${f2(c.td)}</td>
            <td><b>${f2(c.totalWait)}</b></td>
            <td><b>${f2(c.inSystem)}</b></td>
            <td>${this.manualRows.length > 2 ? `<button class="del-row" data-del="${idx}" title="Hapus baris">×</button>` : ''}</td>
          </tr>`;
        })
        .join('');

      tbody.querySelectorAll('input').forEach((inp) => {
        inp.addEventListener('change', () => {
          const idx = Number(inp.dataset.idx);
          const field = inp.dataset.field;
          const val = Math.max(field === 'iat' ? 0 : 0.1, Number(inp.value) || 0);
          this.manualRows[idx][field] = val;
          this.renderInputMode();
        });
      });

      tbody.querySelectorAll('.del-row').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.del);
          this.manualRows.splice(idx, 1);
          this.renderInputMode();
        });
      });
    }

    renderTheoryMode() {
      const expOut = this.root.querySelector('#d-exp-out');
      const triOut = this.root.querySelector('#d-tri-out');
      const mm2Out = this.root.querySelector('#m-mm2-body');
      if (!expOut || !triOut || !mm2Out) return;

      const { expMean, expU, triA, triC, triB, triU } = this.distState;
      const expRes = global.calcExp(expU, expMean);
      expOut.innerHTML = `
        <div class="eq-line">X = −μ · ln(1 − U)</div>
        <div class="eq-line">X = −${expMean} · ln(1 − ${expU.toFixed(2)}) = −${expMean} · ln(${(1 - expU).toFixed(4)})</div>
        <div class="eq-res">Hasil IAT = <b>${f2(expRes)} menit</b></div>
      `;

      const fBound = (triC - triA) / Math.max(0.001, triB - triA);
      const cSafe = Math.min(triB, Math.max(triA, triC));
      const triRes = global.calcTri(triU, triA, cSafe, triB);
      const isLeft = triU < fBound;
      triOut.innerHTML = `
        <div class="eq-line">Batas f = (c − a)/(b − a) = (${cSafe} − ${triA})/(${triB} − ${triA}) = <b>${f4(fBound)}</b></div>
        <div class="eq-line">Karena U (${triU.toFixed(2)}) ${isLeft ? '<' : '≥'} f → pakai cabang ${isLeft ? 'kiri: a + √(U(b−a)(c−a))' : 'kanan: b − √((1−U)(b−a)(b−c))'}</div>
        <div class="eq-res">Hasil Durasi = <b>${f2(triRes)} menit</b></div>
      `;

      const iat = this.run?.params?.iat || 10;
      const rep = this.run?.params?.rep || 15;
      const S = this.run?.stats;
      const mm2 = global.calcMM2(iat, rep);

      mm2Out.innerHTML = `
        <tr><td>Laju Kedatangan (λ = 1/IAT)</td><td>${mm2.lambda.toFixed(4)} /mnt</td><td>${S ? (S.n / S.total).toFixed(4) : '–'} /mnt</td></tr>
        <tr><td>Laju Servis per Montir (μ = 1/Rep)</td><td>${mm2.mu.toFixed(4)} /mnt</td><td>${S ? (1 / S.svcRepAvg).toFixed(4) : '–'} /mnt</td></tr>
        <tr><td>Faktor Utilitas Montir (ρ = λ/2μ)</td><td>${(mm2.rho * 100).toFixed(1)}%</td><td>${S ? S.util.toFixed(1) + '%' : '–'}</td></tr>
        <tr><td>Peluang Bengkel Kosong (P₀)</td><td>${mm2.stable ? (mm2.p0 * 100).toFixed(1) + '%' : 'Tak stabil (ρ≥1)'}</td><td>–</td></tr>
        <tr><td>Rata-rata Antri Montir (Lq)</td><td>${mm2.stable ? mm2.lq.toFixed(2) + ' mobil' : '∞'}</td><td>${S ? S.avgQw.toFixed(2) + ' mobil' : '–'}</td></tr>
        <tr><td>Waktu Tunggu Montir (Wq)</td><td>${mm2.stable ? mm2.wq.toFixed(2) + ' mnt' : '∞'}</td><td>${S ? S.waitRepair.toFixed(2) + ' mnt' : '–'}</td></tr>
        <tr><td>Total Waktu di Sistem (W)</td><td>${mm2.stable ? mm2.w.toFixed(2) + ' mnt' : '∞'}</td><td>${S ? S.inSystem.toFixed(2) + ' mnt' : '–'}</td></tr>
      `;
    }

    _exportCSV() {
      if (!this.run || !this.run.cars.length) return;
      const header = [
        'Mobil', 'IAT', 't_datang',
        'Daftar_Mulai', 'Durasi_Daftar', 'Daftar_Selesai', 'Tunggu_Daftar',
        'Montir', 'Perbaikan_Mulai', 'Durasi_Perbaikan', 'Perbaikan_Selesai', 'Tunggu_Montir',
        'Bayar_Mulai', 'Durasi_Bayar', 't_keluar', 'Tunggu_Bayar',
        'Total_Tunggu', 'Total_Di_Sistem'
      ];
      const rows = this.run.cars.map((c) => [
        c.id,
        (c.id === 1 ? 0 : c.iat).toFixed(3),
        c.ta.toFixed(3),
        c.regStart.toFixed(3),
        c.svcReg.toFixed(3),
        c.regEnd.toFixed(3),
        c.wr.toFixed(3),
        'M' + c.mechanic,
        c.repStart.toFixed(3),
        c.svcRep.toFixed(3),
        c.repEnd.toFixed(3),
        c.ww.toFixed(3),
        c.payStart.toFixed(3),
        c.svcPay.toFixed(3),
        c.td.toFixed(3),
        c.wp.toFixed(3),
        c.totalWait.toFixed(3),
        c.inSystem.toFixed(3)
      ]);
      const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'hitung-manual-bengkel.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
  }

  global.ManualModule = ManualModule;
})(window);
