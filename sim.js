// Mesin DES Bengkel + Simulasi Manual + Utilitas Distribusi & Teori Antrean M/M/2
function rng(s) {
  return () => {
    s |= 0;
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function calcExp(u, mean) {
  const safeU = Math.min(0.999999999, Math.max(1e-9, u));
  return -mean * Math.log(1 - safeU);
}

function calcTri(u, a, c, b) {
  const safeU = Math.min(0.999999999, Math.max(0, u));
  const f = (c - a) / (b - a);
  return safeU < f
    ? a + Math.sqrt(safeU * (b - a) * (c - a))
    : b - Math.sqrt((1 - safeU) * (b - a) * (b - c));
}

function simulate(params) {
  const p = {
    n: Math.max(1, Math.min(200, Math.round(Number(params.n) || 30))),
    iat: Math.max(0.5, Number(params.iat) || 10),
    rep: Math.max(3, Number(params.rep) || 15),
    seed: Math.round(Number(params.seed) || 42),
    shared: Boolean(params.shared)
  };

  const R = rng(p.seed);
  const exp = (m) => {
    const u = R();
    return { u, val: -m * Math.log(1 - u) };
  };
  const tri = (a, c, b) => {
    const u = R();
    const f = (c - a) / (b - a);
    const val =
      u < f
        ? a + Math.sqrt(u * (b - a) * (c - a))
        : b - Math.sqrt((1 - u) * (b - a) * (b - c));
    return { u, val };
  };

  return runDesCore({
    n: p.n,
    shared: p.shared,
    meta: { ...p, mode: 'stochastic' },
    drawArrIat: () => exp(p.iat),
    drawReg: () => tri(1, 2, 3),
    drawRep: () => {
      const r = tri(0.4 * p.rep, 0.8 * p.rep, 1.8 * p.rep);
      return { u: r.u, rawVal: r.val, val: Math.max(3, r.val) };
    },
    drawPay: () => tri(1, 2, 4)
  });
}

function simulateManual(rows, shared = false) {
  const cleanRows = (rows || []).map((r, i) => ({
    id: i + 1,
    iat: i === 0 ? Math.max(0, Number(r.iat) || 0) : Math.max(0, Number(r.iat) || 0),
    svcReg: Math.max(0.1, Number(r.svcReg) || 1),
    svcRep: Math.max(0.5, Number(r.svcRep) || 1),
    svcPay: Math.max(0.1, Number(r.svcPay) || 1)
  }));

  if (!cleanRows.length) {
    return simulate({ n: 5, iat: 10, rep: 15, seed: 42, shared });
  }

  let arrIdx = 0;
  return runDesCore({
    n: cleanRows.length,
    shared: Boolean(shared),
    firstArrival: cleanRows[0].iat,
    meta: {
      n: cleanRows.length,
      iat:
        cleanRows.length > 1
          ? cleanRows.slice(1).reduce((s, r) => s + r.iat, 0) / (cleanRows.length - 1)
          : cleanRows[0].iat,
      rep: cleanRows.reduce((s, r) => s + r.svcRep, 0) / cleanRows.length,
      seed: null,
      shared: Boolean(shared),
      mode: 'manual'
    },
    drawArrIat: () => {
      arrIdx++;
      const row = cleanRows[arrIdx] || cleanRows[cleanRows.length - 1];
      return { u: null, val: row.iat };
    },
    drawReg: (id) => ({ u: null, val: cleanRows[id - 1].svcReg }),
    drawRep: (id) => ({ u: null, rawVal: cleanRows[id - 1].svcRep, val: cleanRows[id - 1].svcRep }),
    drawPay: (id) => ({ u: null, val: cleanRows[id - 1].svcPay })
  });
}

function runDesCore(cfg) {
  const cal = [];
  const S = {
    qr: [],
    qw: [],
    qp: [],
    m: [null, null],
    rec: null,
    recMode: null, // 'reg' | 'pay'
    cash: null,
    out: 0
  };
  const endTimes = {
    rec: null,
    cash: null,
    m: [null, null]
  };
  const car = {};
  const frames = [];
  let seq = 0;
  let clock = 0;
  let lastT = 0;
  let busyM0 = 0;
  let busyM1 = 0;
  let busyRec = 0;
  let busyCash = 0;
  let maxQw = 0;
  let maxQr = 0;
  let maxQp = 0;
  let areaQr = 0;
  let areaQw = 0;
  let areaQp = 0;
  let areaSys = 0;

  const add = (t, type, id, m) => {
    cal.push({ t, type, id, m, s: seq++ });
    cal.sort((a, b) => a.t - b.t || a.s - b.s);
  };

  const pay = (id, viaShared) => {
    const draw = cfg.drawPay(id);
    const dur = draw.val;
    car[id].wp = clock - car[id].tp;
    car[id].payStart = clock;
    car[id].svcPay = dur;
    car[id].uPay = draw.u;
    car[id].payEnd = clock + dur;
    car[id].cashier = viaShared ? 'Resepsionis' : 'Kasir';
    if (viaShared) endTimes.rec = clock + dur;
    else endTimes.cash = clock + dur;
    add(clock + dur, 'PAY_END', id);
  };

  const disp = () => {
    if (!S.rec) {
      if (cfg.shared && S.qp.length) {
        const id = S.qp.shift();
        S.rec = id;
        S.recMode = 'pay';
        pay(id, true);
      } else if (S.qr.length) {
        const id = S.qr.shift();
        const draw = cfg.drawReg(id);
        const dur = draw.val;
        car[id].wr = clock - car[id].ta;
        car[id].regStart = clock;
        car[id].svcReg = dur;
        car[id].uReg = draw.u;
        car[id].regEnd = clock + dur;
        S.rec = id;
        S.recMode = 'reg';
        endTimes.rec = clock + dur;
        add(clock + dur, 'REG_END', id);
      }
    }
    if (!cfg.shared && !S.cash && S.qp.length) {
      const id = S.qp.shift();
      S.cash = id;
      pay(id, false);
    }
    for (let m = 0; m < 2; m++) {
      if (S.m[m] == null && S.qw.length) {
        const id = S.qw.shift();
        const draw = cfg.drawRep(id);
        const dur = draw.val;
        car[id].ww = clock - car[id].tw;
        car[id].repStart = clock;
        car[id].svcRep = dur;
        car[id].uRep = draw.u;
        car[id].repEnd = clock + dur;
        car[id].mechanic = m + 1;
        S.m[m] = id;
        endTimes.m[m] = clock + dur;
        add(clock + dur, 'REP_END', id, m);
      }
    }
  };

  const t0 = cfg.firstArrival || 0;
  car[1] = { id: 1, iat: t0, uArr: null };
  add(t0, 'ARR', 1);

  while (cal.length) {
    const e = cal.shift();
    const dt = e.t - lastT;
    if (dt > 0) {
      if (S.m[0] != null) busyM0 += dt;
      if (S.m[1] != null) busyM1 += dt;
      if (S.rec != null) busyRec += dt;
      if (S.cash != null) busyCash += dt;
      areaQr += S.qr.length * dt;
      areaQw += S.qw.length * dt;
      areaQp += S.qp.length * dt;
      const activeInSys =
        S.qr.length +
        S.qw.length +
        S.qp.length +
        (S.rec != null ? 1 : 0) +
        (S.cash != null ? 1 : 0) +
        (S.m[0] != null ? 1 : 0) +
        (S.m[1] != null ? 1 : 0);
      areaSys += activeInSys * dt;
    }
    lastT = clock = e.t;

    if (e.type === 'ARR') {
      if (!car[e.id]) car[e.id] = { id: e.id, iat: 0, uArr: null };
      car[e.id].ta = clock;
      S.qr.push(e.id);
      if (e.id < cfg.n) {
        const nextId = e.id + 1;
        const draw = cfg.drawArrIat(nextId);
        car[nextId] = { id: nextId, iat: draw.val, uArr: draw.u };
        add(clock + draw.val, 'ARR', nextId);
      }
    } else if (e.type === 'REG_END') {
      S.rec = null;
      S.recMode = null;
      endTimes.rec = null;
      car[e.id].tw = clock;
      S.qw.push(e.id);
    } else if (e.type === 'REP_END') {
      S.m[e.m] = null;
      endTimes.m[e.m] = null;
      car[e.id].tp = clock;
      S.qp.push(e.id);
    } else {
      if (cfg.shared) {
        S.rec = null;
        S.recMode = null;
        endTimes.rec = null;
      } else {
        S.cash = null;
        endTimes.cash = null;
      }
      car[e.id].td = clock;
      car[e.id].totalWait = car[e.id].wr + car[e.id].ww + car[e.id].wp;
      car[e.id].inSystem = car[e.id].td - car[e.id].ta;
      S.out++;
    }

    disp();
    maxQr = Math.max(maxQr, S.qr.length);
    maxQw = Math.max(maxQw, S.qw.length);
    maxQp = Math.max(maxQp, S.qp.length);

    const inSys =
      S.qr.length +
      S.qw.length +
      S.qp.length +
      (S.rec != null ? 1 : 0) +
      (S.cash != null ? 1 : 0) +
      (S.m[0] != null ? 1 : 0) +
      (S.m[1] != null ? 1 : 0);

    frames.push({
      t: clock,
      type: e.type,
      id: e.id,
      mechanic: e.m != null ? e.m + 1 : null,
      qr: [...S.qr],
      qw: [...S.qw],
      qp: [...S.qp],
      m: [...S.m],
      rec: S.rec,
      recMode: S.recMode,
      cash: S.cash,
      out: S.out,
      arr: e.type === 'ARR' ? e.id : null,
      inSys,
      maxQw,
      endTimes: {
        rec: endTimes.rec,
        cash: endTimes.cash,
        m: [...endTimes.m]
      },
      busySnap: {
        m0: busyM0,
        m1: busyM1,
        rec: busyRec,
        cash: busyCash
      }
    });
  }

  const ids = Object.keys(car)
    .map(Number)
    .sort((a, b) => a - b);
  const cars = ids.map((id) => car[id]);
  const avg = (fn) => (cars.length ? cars.reduce((a, c) => a + fn(c), 0) / cars.length : 0);
  const sum = (fn) => cars.reduce((a, c) => a + fn(c), 0);
  const totalT = clock > 0 ? clock : 1;
  const busyTotal = busyM0 + busyM1;

  return {
    params: cfg.meta,
    cars,
    frames,
    stats: {
      waitReg: avg((c) => c.wr),
      waitRepair: avg((c) => c.ww),
      waitPay: avg((c) => c.wp),
      waitAll: avg((c) => c.totalWait),
      svcRegAvg: avg((c) => c.svcReg),
      svcRepAvg: avg((c) => c.svcRep),
      svcPayAvg: avg((c) => c.svcPay),
      inSystem: avg((c) => c.inSystem),
      sumWaitAll: sum((c) => c.totalWait),
      sumInSystem: sum((c) => c.inSystem),
      sumSvcRep: sum((c) => c.svcRep),
      sumSvcReg: sum((c) => c.svcReg),
      sumSvcPay: sum((c) => c.svcPay),
      busyM0,
      busyM1,
      busyTotal,
      busyRec,
      busyCash,
      util: (busyTotal / (2 * totalT)) * 100,
      utilM0: (busyM0 / totalT) * 100,
      utilM1: (busyM1 / totalT) * 100,
      utilRec: (busyRec / totalT) * 100,
      utilCash: cfg.shared ? (busyRec / totalT) * 100 : (busyCash / totalT) * 100,
      avgQr: areaQr / totalT,
      avgQw: areaQw / totalT,
      avgQp: areaQp / totalT,
      avgSys: areaSys / totalT,
      maxQr,
      maxQw,
      maxQp,
      total: clock,
      throughput: (cars.length / totalT) * 60, // mobil per jam
      n: cars.length
    }
  };
}

// Perhitungan Teoritis Antrean M/M/2 (Erlang-C) untuk pembandingan di Hitung Manual
function calcMM2(meanIat, meanRep) {
  const iat = Math.max(0.1, Number(meanIat) || 10);
  const rep = Math.max(0.1, Number(meanRep) || 15);
  const lambda = 1 / iat;
  const mu = 1 / rep;
  const c = 2;
  const a = lambda / mu; // offered traffic (Erlang)
  const rho = a / c;
  const stable = rho < 1;

  if (!stable) {
    return {
      lambda,
      mu,
      a,
      rho,
      stable: false,
      p0: 0,
      pWait: 1,
      lq: Infinity,
      wq: Infinity,
      l: Infinity,
      w: Infinity
    };
  }

  // P0 untuk M/M/2: 1 / (1 + a + a^2 / (2*(1-rho)))
  const p0 = 1 / (1 + a + (a * a) / (2 * (1 - rho)));
  const pWait = ((a * a) / (2 * (1 - rho))) * p0;
  const lq = (pWait * rho) / (1 - rho);
  const wq = lq / lambda;
  const w = wq + rep;
  const l = lambda * w;

  return { lambda, mu, a, rho, stable: true, p0, pWait, lq, wq, l, w };
}

if (typeof module !== 'undefined') {
  module.exports = { simulate, simulateManual, calcExp, calcTri, calcMM2 };
}
