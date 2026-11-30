// Master Controller: Navigasi ala Showcase Video, Animasi Simulasi, Grafik, Hitung Manual & Event Log
(function () {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '0.0');

  const TRIMS = [
    {
      name: 'Simulasi Bengkel',
      year: '(Merah Klasik · 2 Montir · Event Calendar)',
      desc: 'Mobil datang, mendaftar di resepsionis, menunggu montir, diperbaiki secara paralel, lalu membayar di kasir.',
      top: '#e3223e',
      mid: '#c8102e',
      bot: '#7c081a',
      spoiler: 0
    },
    {
      name: 'Simulasi Bengkel',
      year: '(Putih Carrera · Antrean Multi-Server)',
      desc: 'Model Discrete-Event memantau panjang antrean pendaftaran, ruang tunggu, utilitas montir, hingga kasir secara akurat.',
      top: '#faf9f5',
      mid: '#e7e4db',
      bot: '#b8b3a6',
      spoiler: 0
    },
    {
      name: 'Simulasi Bengkel',
      year: '(Perak Turbo · Mode Kasir Terpisah / Gabung)',
      desc: 'Bandingkan langsung efisiensi operasional saat resepsionis bekerja terpisah atau merangkap sebagai kasir.',
      top: '#d4dade',
      mid: '#a8b0b8',
      bot: '#6e7680',
      spoiler: 1
    },
    {
      name: 'Simulasi Bengkel',
      year: '(Kuning Sport · Verifikasi & Grafik Real-Time)',
      desc: 'Dilengkapi floorplan bengkel 2D interaktif, 4 grafik analitik, serta kalkulator hitung manual & teori M/M/2.',
      top: '#f4c531',
      mid: '#e3a818',
      bot: '#9c6e06',
      spoiler: 1
    }
  ];

  const pills = $$('.nav button');
  const scenes = $$('.scene');
  const bgs = $$('.bg');

  let curTab = 0;
  let curTrim = 0;
  let trimBusy = false;

  // Simulation Playback State
  let run = null;
  let altRun = null; // opposite shared mode for Grafik comparison
  let simClock = 0;
  let isPlaying = false;
  let hasStarted = false;
  let speedMul = 4; // sim-minutes multiplier (base = 1.6 mnt/sec * speedMul)
  let rafId = null;
  let lastRafTs = 0;
  let lastFrameIdx = -1;

  // Event Log Filters
  let logFilter = 'ALL';
  let logSearch = '';

  // Modules
  let stage = null;
  let chartSuite = null;
  let manualMod = null;

  function st(val, lbl) {
    return `<div><b>${val}</b><small>${lbl}</small></div>`;
  }

  function readParams() {
    return {
      n: Math.max(5, Math.min(200, Math.round(Number($('#n').value) || 30))),
      iat: Math.max(0.5, Number($('#iat').value) || 10),
      rep: Math.max(3, Number($('#rep').value) || 15),
      seed: Math.round(Number($('#seed').value) || 42),
      shared: $('#shared').checked
    };
  }

  function frameIndexAt(t) {
    if (!run || !run.frames.length) return -1;
    let idx = -1;
    for (let i = 0; i < run.frames.length; i++) {
      if (run.frames[i].t <= t + 1e-9) idx = i;
      else break;
    }
    return idx;
  }

  function rebuildSimulation(customRun = null) {
    stopPlayback();
    hasStarted = false;
    simClock = 0;
    lastFrameIdx = -1;

    if (customRun) {
      run = customRun;
      altRun = null;
    } else {
      const p = readParams();
      $('#n').value = p.n;
      $('#iat').value = p.iat;
      $('#rep').value = p.rep;
      $('#seed').value = p.seed;
      run = simulate(p);
      altRun = simulate({ ...p, shared: !p.shared });
    }

    $('#simScrub').max = Math.max(0.1, run.stats.total).toFixed(2);
    $('#simScrub').value = '0';
    $('#play').textContent = '▶ Jalankan';

    stage.setRun(run);
    manualMod.setRun(run);
    syncCharts();
    renderLogTable();
    updateUIReadouts();
  }

  function syncCharts() {
    if (!chartSuite || !run) return;
    const midRun = hasStarted && simClock < run.stats.total - 1e-6;
    const cmpWanted = $('#cmpModeChk')?.checked;
    chartSuite.setData(
      run,
      cmpWanted && altRun ? altRun : null,
      midRun ? simClock : null
    );
    const sub = $('#grafikSub');
    if (sub) {
      sub.textContent = midRun
        ? `Pembaruan live pada t = ${f1(simClock)} / ${f1(run.stats.total)} menit`
        : `Analisis penuh ${run.params.mode === 'manual' ? 'Data Manual' : `N=${run.stats.n} · IAT=${run.params.iat}m · Rep=${run.params.rep}m`}`;
    }
  }

  function currentSnapshotAt(t) {
    if (!run || !run.frames.length) {
      return { out: 0, qr: [], qw: [], qp: [], inSys: 0, maxQw: 0, text: 'Siap dijalankan' };
    }
    if (!hasStarted && t <= 0) {
      return { out: 0, qr: [], qw: [], qp: [], inSys: 0, maxQw: 0, text: 'Siap — tekan Jalankan untuk memulai simulasi bengkel' };
    }
    const idx = frameIndexAt(t);
    if (idx < 0) {
      return { out: 0, qr: [], qw: [], qp: [], inSys: 0, maxQw: 0, text: `Menunggu mobil #1 tiba pada t = ${f1(run.frames[0].t)} mnt` };
    }
    const f = run.frames[idx];
    const evMap = {
      ARR: `Mobil #${f.id} tiba di antrean daftar`,
      REG_END: `Mobil #${f.id} selesai daftar → Ruang Tunggu`,
      REP_END: `Mobil #${f.id} selesai diperbaiki Montir ${f.mechanic || ''} → Antri Bayar`,
      PAY_END: `Mobil #${f.id} selesai bayar & keluar bengkel (${f.out}/${run.stats.n})`
    };
    return {
      out: f.out,
      qr: f.qr,
      qw: f.qw,
      qp: f.qp,
      inSys: f.inSys,
      maxQw: f.maxQw,
      text: `t = ${f1(f.t)} mnt · ${evMap[f.type] || ''}`
    };
  }

  function updateUIReadouts() {
    const snap = currentSnapshotAt(simClock);
    const totalT = run ? run.stats.total : 0;
    const S = run ? run.stats : null;

    // Nav status pill
    $('#navClock').textContent = `${f1(simClock)} mnt`;
    $('#navProgress').textContent = hasStarted
      ? `${snap.out} / ${S ? S.n : 0} mobil selesai`
      : 'Siap dijalankan';

    // Scrubber & Ticker
    $('#simScrub').value = String(simClock);
    $('#scrubLabel').textContent = `${f1(simClock)} / ${f1(totalT)} mnt`;
    $('#simTicker').textContent = snap.text;

    // Bottom 3-column stats bar
    let cols;
    if (curTab === 0) {
      cols = [
        st('2 Montir', 'Server perbaikan paralel'),
        st(run?.params?.shared ? '1 Gabungan' : '1 + 1 Terpisah', 'Resepsionis & Kasir'),
        st('FIFO', 'Disiplin antrean bengkel')
      ];
    } else if (curTab === 1) {
      cols = [
        st(`${f1(simClock)} mnt`, 'Clock simulasi'),
        st(S ? `${snap.out} / ${S.n}` : '–', 'Mobil selesai keluar'),
        st(`${snap.qw.length} mobil`, 'Di ruang tunggu saat ini')
      ];
    } else if (curTab === 2) {
      cols = S
        ? [
            st(`${f1(S.waitAll)} mnt`, 'Rata-rata waktu tunggu'),
            st(`${f1(S.util)}%`, 'Utilitas 2 montir'),
            st(`${f1(S.inSystem)} mnt`, 'Rata-rata di sistem')
          ]
        : [st('–', 'Waktu tunggu'), st('–', 'Utilitas'), st('–', 'Di sistem')];
    } else if (curTab === 3) {
      cols = S
        ? [
            st(`${S.n} mobil`, 'Total entitas dihitung'),
            st(`${f1(S.total)} mnt`, 'Durasi total simulasi'),
            st(`${f1(S.throughput)} /jam`, 'Throughput bengkel')
          ]
        : [st('–', 'Entitas'), st('–', 'Durasi'), st('–', 'Throughput')];
    } else {
      const idx = hasStarted ? frameIndexAt(simClock) + 1 : run ? run.frames.length : 0;
      cols = S
        ? [
            st(`${idx} / ${run.frames.length}`, 'Event calendar diproses'),
            st(`${S.maxQw} mobil`, 'Puncak ruang tunggu'),
            st(`${f1(S.waitRepair)} mnt`, 'Rata-rata tunggu montir')
          ]
        : [st('–', 'Event'), st('–', 'Puncak antri'), st('–', 'Tunggu montir')];
    }
    $('#stats').innerHTML = cols.join('');
  }

  function renderLogTable() {
    const tbody = $('#log');
    if (!tbody || !run) return;
    const maxIdx = hasStarted ? frameIndexAt(simClock) : run.frames.length - 1;
    const slice = maxIdx >= 0 ? run.frames.slice(0, maxIdx + 1) : [];

    const labelMap = {
      ARR: 'ARRIVAL',
      REG_END: 'SELESAI DAFTAR',
      REP_END: 'SELESAI PERBAIKAN',
      PAY_END: 'DEPARTURE'
    };

    const q = logSearch.trim().toLowerCase();
    const filtered = slice.filter((f) => {
      if (logFilter !== 'ALL' && f.type !== logFilter) return false;
      if (q && !String(f.id).includes(q) && !`#${f.id}`.includes(q)) return false;
      return true;
    });

    tbody.innerHTML = filtered
      .map(
        (f) => `<tr>
          <td>${f1(f.t)}</td>
          <td><span class="ev-tag ev-${f.type}">${labelMap[f.type]}${f.type === 'REP_END' && f.mechanic ? ` (M${f.mechanic})` : ''}</span></td>
          <td><b>#${f.id}</b></td>
          <td>${f.qr.length}</td>
          <td>${f.qw.length}</td>
          <td>${f.qp.length}</td>
          <td>${f.inSys}</td>
        </tr>`
      )
      .join('');

    if (isPlaying) {
      const wrap = $('.logw');
      if (wrap) wrap.scrollTop = wrap.scrollHeight;
    }
  }

  // Smooth Continuous Animation Loop for Workshop & Live Charts
  function startPlayback() {
    if (!run) return;
    if (simClock >= run.stats.total - 1e-6) {
      simClock = 0;
      lastFrameIdx = -1;
    }
    hasStarted = true;
    if (speedMul === 0) {
      finishInstant();
      return;
    }
    isPlaying = true;
    $('#play').textContent = '❚❚ Jeda';
    lastRafTs = performance.now();
    if (!rafId) rafId = requestAnimationFrame(tick);
  }

  function stopPlayback(done = false) {
    isPlaying = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (done) {
      $('#play').textContent = '✔ Selesai';
    } else {
      $('#play').textContent = hasStarted && simClock > 0 ? '▶ Lanjut' : '▶ Jalankan';
    }
    stage?.setClock(simClock, false, true);
  }

  function finishInstant() {
    hasStarted = true;
    simClock = run.stats.total;
    stopPlayback(true);
    stage.setClock(simClock, false, true);
    updateUIReadouts();
    syncCharts();
    renderLogTable();
  }

  function tick(ts) {
    if (!isPlaying) {
      rafId = null;
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastRafTs) / 1000));
    lastRafTs = ts;

    // 1.6 sim-minutes/sec at 1x speed
    simClock = Math.min(run.stats.total, simClock + dt * 1.6 * speedMul);
    stage.setClock(simClock, true, false);
    stage.render(dt, false);

    const idx = frameIndexAt(simClock);
    if (idx !== lastFrameIdx) {
      lastFrameIdx = idx;
      if (curTab === 4) renderLogTable();
      if (curTab === 2) syncCharts();
    }
    updateUIReadouts();

    if (simClock >= run.stats.total - 1e-6) {
      simClock = run.stats.total;
      stopPlayback(true);
      syncCharts();
      renderLogTable();
      updateUIReadouts();
      return;
    }

    rafId = requestAnimationFrame(tick);
  }

  function stepNextEvent() {
    if (!run || !run.frames.length) return;
    if (isPlaying) stopPlayback(false);
    hasStarted = true;
    const idx = frameIndexAt(simClock);
    const nextIdx = Math.min(run.frames.length - 1, idx + 1);
    simClock = run.frames[nextIdx].t;
    lastFrameIdx = nextIdx;
    stage.setClock(simClock, false, false);
    // Run brief smooth glide animation over 450ms
    const endAt = performance.now() + 450;
    const glide = (now) => {
      stage.render(0.016, false);
      if (now < endAt && !isPlaying) requestAnimationFrame(glide);
    };
    requestAnimationFrame(glide);

    if (simClock >= run.stats.total - 1e-6) $('#play').textContent = '✔ Selesai';
    else $('#play').textContent = '▶ Lanjut';

    updateUIReadouts();
    syncCharts();
    renderLogTable();
  }

  // Hero Car & Tab Navigation Choreography (matches Video)
  function applyTrimVisuals(t) {
    $('#bodyStopTop').setAttribute('stop-color', t.top);
    $('#bodyStopMid').setAttribute('stop-color', t.mid);
    $('#bodyStopBot').setAttribute('stop-color', t.bot);
    $('#carSpoiler').setAttribute('opacity', String(t.spoiler));
    $('#heroTitle').textContent = t.name;
    $('#heroYear').textContent = t.year;
    $('#heroDesc').textContent = t.desc;
  }

  function switchTrim(idx) {
    if (trimBusy || idx === curTrim) return;
    trimBusy = true;
    curTrim = idx;
    $$('.sw').forEach((b) => b.classList.toggle('on', Number(b.dataset.trim) === idx));

    const wrap = $('#heroCarWrap');
    const copy = $('.hero-copy');
    copy.classList.add('fading');
    wrap.classList.remove('is-in');
    wrap.classList.add('drive-out');

    setTimeout(() => {
      applyTrimVisuals(TRIMS[idx]);
      wrap.classList.remove('drive-out');
      wrap.classList.add('pre-enter');
      void wrap.offsetWidth; // force reflow so pre-enter snaps instantly left

      requestAnimationFrame(() => {
        wrap.classList.remove('pre-enter');
        wrap.classList.add('is-in');
        copy.classList.remove('fading');
        setTimeout(() => {
          trimBusy = false;
        }, 700);
      });
    }, 520);
  }

  function goTab(i) {
    const prev = curTab;
    if (i === prev) return;
    curTab = i;

    pills.forEach((p, k) => p.classList.toggle('on', k === i));
    bgs.forEach((b, k) => b.classList.toggle('on', k === i));

    const wrap = $('#heroCarWrap');
    if (prev === 0 && i !== 0 && wrap) {
      wrap.classList.remove('is-in');
      wrap.classList.add('drive-out');
    }

    scenes.forEach((s, k) => {
      s.classList.remove('on', 'l', 'r');
      if (k === i) s.classList.add('on');
      else if (k < i) s.classList.add('l');
      else s.classList.add('r');
    });

    if (i === 0 && wrap) {
      wrap.classList.remove('drive-out');
      wrap.classList.add('pre-enter');
      void wrap.offsetWidth;
      setTimeout(() => {
        wrap.classList.remove('pre-enter');
        wrap.classList.add('is-in');
      }, 140);
    }

    // Ensure canvas layouts compute proper dimensions once visible
    requestAnimationFrame(() => {
      if (i === 1) {
        stage.resize();
        stage.render(0.016, true);
      } else if (i === 2) {
        syncCharts();
      } else if (i === 3) {
        manualMod.render();
      } else if (i === 4) {
        renderLogTable();
      }
    });

    updateUIReadouts();
  }

  function init() {
    stage = new WorkshopStage($('#simCanvas'), {
      onInspect: (info) => {
        const el = $('#carInspector');
        if (!info) {
          el.classList.remove('on');
          return;
        }
        const { car, status } = info;
        el.innerHTML =
          `<b>Mobil #${car.id}</b> · ${status.label}<br>` +
          `Datang: ${f1(car.ta)}m · Daftar: ${f1(car.svcReg)}m<br>` +
          `Montir ${car.mechanic}: ${f1(car.svcRep)}m (Antri ${f1(car.ww)}m)<br>` +
          `Total di Sistem: <b>${f1(car.inSystem)} mnt</b>`;
        el.classList.add('on');
      }
    });

    chartSuite = new ChartSuite({
      canvases: {
        queue: $('#cQueue'),
        util: $('#cUtil'),
        cycle: $('#cCycle'),
        hist: $('#cHist')
      },
      tipEl: $('#chartTip')
    });

    manualMod = new ManualModule($('[data-scene="3"]'), {
      onRunManualInSim: (manualRun) => {
        rebuildSimulation(manualRun);
        goTab(1);
        setTimeout(() => startPlayback(), 240);
      }
    });

    // Navigation & Hero Actions
    pills.forEach((p, idx) => {
      p.addEventListener('click', () => goTab(idx));
    });
    $$('.sw').forEach((b) => {
      b.addEventListener('click', () => switchTrim(Number(b.dataset.trim)));
    });
    $('#goSimBtn').addEventListener('click', () => {
      goTab(1);
      setTimeout(() => {
        if (!isPlaying && !hasStarted) startPlayback();
      }, 280);
    });

    // Simulasi Controls
    $('#play').addEventListener('click', () => {
      if (isPlaying) stopPlayback(false);
      else startPlayback();
    });
    $('#stepBtn').addEventListener('click', stepNextEvent);
    $('#reset').addEventListener('click', () => {
      stopPlayback(false);
      hasStarted = false;
      simClock = 0;
      lastFrameIdx = -1;
      stage.setClock(0, false, true);
      syncCharts();
      renderLogTable();
      updateUIReadouts();
    });

    $('#simScrub').addEventListener('input', (e) => {
      if (isPlaying) stopPlayback(false);
      hasStarted = true;
      simClock = Number(e.target.value) || 0;
      lastFrameIdx = frameIndexAt(simClock);
      stage.setClock(simClock, false, true);
      if (simClock >= run.stats.total - 1e-6) $('#play').textContent = '✔ Selesai';
      else $('#play').textContent = '▶ Lanjut';
      updateUIReadouts();
      if (curTab === 2) syncCharts();
      if (curTab === 4) renderLogTable();
    });

    $$('.spd').forEach((b) => {
      b.addEventListener('click', () => {
        $$('.spd').forEach((x) => x.classList.toggle('on', x === b));
        speedMul = Number(b.dataset.spd);
        if (speedMul === 0 && isPlaying) finishInstant();
      });
    });

    // Parameters & Presets
    $('#applyParams').addEventListener('click', () => rebuildSimulation());
    $('#shared').addEventListener('change', () => {
      $$('.preset').forEach((x) => x.classList.remove('on'));
      rebuildSimulation();
    });
    ['n', 'iat', 'rep', 'seed'].forEach((id) => {
      $('#' + id).addEventListener('keydown', (e) => {
        if (e.key === 'Enter') rebuildSimulation();
      });
    });

    $$('.preset').forEach((b) => {
      b.addEventListener('click', () => {
        $$('.preset').forEach((x) => x.classList.toggle('on', x === b));
        const mode = b.dataset.preset;
        if (mode === 'std') {
          $('#n').value = 30;
          $('#iat').value = 10;
          $('#rep').value = 15;
          $('#seed').value = 42;
          $('#shared').checked = false;
        } else if (mode === 'busy') {
          $('#n').value = 45;
          $('#iat').value = 6.5;
          $('#rep').value = 16;
          $('#seed').value = 42;
          $('#shared').checked = false;
        } else {
          $('#n').value = 30;
          $('#iat').value = 10;
          $('#rep').value = 15;
          $('#seed').value = 42;
          $('#shared').checked = true;
        }
        rebuildSimulation();
      });
    });

    // Grafik Controls
    $$('#chartViewPills button').forEach((btn) => {
      btn.addEventListener('click', () => {
        $$('#chartViewPills button').forEach((b) => b.classList.toggle('on', b === btn));
        const v = btn.dataset.cview;
        const grid = $('#chartsGrid');
        if (v === 'grid') {
          grid.classList.remove('single');
          $$('.chart-card').forEach((c) => c.classList.remove('focus'));
        } else {
          grid.classList.add('single');
          $$('.chart-card').forEach((c) => c.classList.toggle('focus', c.dataset.card === v));
        }
        requestAnimationFrame(() => chartSuite.drawAll());
      });
    });

    $$('#seriesToggles .stog').forEach((btn) => {
      btn.addEventListener('click', () => {
        btn.classList.toggle('on');
        chartSuite.toggleSeries(btn.dataset.ser);
      });
    });

    $('#cmpModeChk').addEventListener('change', syncCharts);

    // Event Log Controls
    $$('#logFilters button').forEach((btn) => {
      btn.addEventListener('click', () => {
        $$('#logFilters button').forEach((b) => b.classList.toggle('on', b === btn));
        logFilter = btn.dataset.ev;
        renderLogTable();
      });
    });
    $('#logSearch').addEventListener('input', (e) => {
      logSearch = e.target.value;
      renderLogTable();
    });

    window.addEventListener('resize', () => {
      if (curTab === 1) stage.resize();
      if (curTab === 2) chartSuite.drawAll();
    });

    // Initial boot
    applyTrimVisuals(TRIMS[0]);
    rebuildSimulation();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const wrap = $('#heroCarWrap');
        if (wrap) {
          wrap.classList.remove('pre-enter');
          wrap.classList.add('is-in');
        }
      });
    });
  }

  init();
})();
