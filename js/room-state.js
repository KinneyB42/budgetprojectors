/* Budget Projectors, shared room state for the calculator tools.
   One setup (screen, seat, projector, gain, light, units) shared by the
   throw calculator (distance-guide.html), the placement calculator
   (placement-calculator.html) and the brightness calculator
   (brightness.html), so a visitor enters their room once and every tool
   starts from it.

   Storage: localStorage key "bp-room-v1".
   URL override: query params rs_diag, rs_ar, rs_seat, rs_model, rs_gain,
   rs_light, rs_units, rs_throw win over the stored state when present.
   Canonical units inside the state are imperial (inches, feet); each tool
   converts for display when state.units is "m". */
(function () {
  'use strict';

  var KEY = 'bp-room-v1';
  var DEFAULTS = {
    diag: 100,        /* screen diagonal, inches */
    aspect: '16:9',   /* aspect ratio label */
    seatFt: 10,       /* seating distance, feet */
    model: '',        /* "Brand Model" exactly as in js/throw-data.js */
    gain: 1.0,        /* screen gain */
    light: 'dark',    /* dark | ambient | bright */
    units: 'ft',      /* ft | m (display preference) */
    throwFt: 12       /* available throw distance, feet (fit finder) */
  };

  /* Width of the image per unit of diagonal, by aspect ratio label. */
  var WIDTH_FACTORS = {
    '16:9': 0.8716,
    '16:10': 0.8292,
    '2.35:1': 0.9154,
    '2.39:1': 0.9193,
    '4:3': 0.8,
    '1:1': 0.7071
  };

  function widthFactor(aspect) {
    if (WIDTH_FACTORS[aspect]) return WIDTH_FACTORS[aspect];
    var m = /^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/.exec(String(aspect || ''));
    if (m) {
      var a = parseFloat(m[1]) / parseFloat(m[2]);
      return a / Math.sqrt(a * a + 1);
    }
    return WIDTH_FACTORS['16:9'];
  }

  function sanitize(raw) {
    var s = {}, k, v;
    for (k in DEFAULTS) s[k] = DEFAULTS[k];
    if (!raw || typeof raw !== 'object') return s;
    if (isFinite(v = parseFloat(raw.diag)) && v >= 20 && v <= 400) s.diag = v;
    if (typeof raw.aspect === 'string' && raw.aspect) s.aspect = raw.aspect;
    if (isFinite(v = parseFloat(raw.seatFt)) && v > 0 && v <= 100) s.seatFt = v;
    if (typeof raw.model === 'string') s.model = raw.model;
    if (isFinite(v = parseFloat(raw.gain)) && v >= 0.1 && v <= 4) s.gain = v;
    if (raw.light === 'dark' || raw.light === 'ambient' || raw.light === 'bright') s.light = raw.light;
    if (raw.units === 'ft' || raw.units === 'm') s.units = raw.units;
    if (isFinite(v = parseFloat(raw.throwFt)) && v > 0 && v <= 100) s.throwFt = v;
    return s;
  }

  var stored = null, hasStored = false;
  try {
    var rawStored = localStorage.getItem(KEY);
    if (rawStored) { stored = JSON.parse(rawStored); hasStored = true; }
  } catch (e) { /* storage unavailable */ }

  var state = sanitize(stored);

  /* URL query params override the stored state. */
  try {
    var q = new URLSearchParams(window.location.search);
    var fromUrl = {}, anyUrl = false;
    function qp(name, key) {
      if (q.has(name)) { fromUrl[key] = q.get(name); anyUrl = true; }
    }
    qp('rs_diag', 'diag'); qp('rs_ar', 'aspect'); qp('rs_seat', 'seatFt');
    qp('rs_model', 'model'); qp('rs_gain', 'gain'); qp('rs_light', 'light');
    qp('rs_units', 'units'); qp('rs_throw', 'throwFt');
    if (anyUrl) { state = sanitize(Object.assign({}, state, fromUrl)); hasStored = true; }
  } catch (e) { /* no URLSearchParams, skip */ }

  /* Snapshot of the setup as it arrived (storage / URL) before any tool
     writes its own defaults back. Tools' init code often recalculates and
     re-saves state on load, which would clobber the carried-in values
     before the sync layer reads them; the one-time apply on each page
     therefore reads this snapshot, not the live state. */
  var incomingSnapshot = sanitize(state);
  var hasIncoming = hasStored;

  var listeners = [];

  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
    /* The throw calculator keeps its own unit key; keep it in step so it
       boots in the shared unit on distance-guide.html. */
    try { localStorage.setItem('calc-unit', state.units === 'm' ? 'm' : 'ft'); } catch (e) {}
  }

  persist();

  window.BPRoom = {
    get: function () {
      var out = {}, k;
      for (k in state) out[k] = state[k];
      return out;
    },
    set: function (patch) {
      if (!patch || typeof patch !== 'object') return;
      var merged = {}, k;
      for (k in state) merged[k] = state[k];
      for (k in patch) merged[k] = patch[k];
      var next = sanitize(merged);
      var changed = false;
      for (k in next) if (next[k] !== state[k]) changed = true;
      state = next;
      hasStored = true;
      persist();
      if (changed) {
        listeners.slice().forEach(function (fn) {
          try { fn(window.BPRoom.get()); } catch (e) {}
        });
      }
    },
    /* True when a setup was actually carried in (storage or URL), as
       opposed to pure defaults. Tools use this to leave their own
       defaults alone on a first visit. */
    hasStored: function () { return hasStored; },
    /* The setup exactly as it arrived on this page load, before any
       tool wrote back. Use for the one-time apply; use get() for the
       live, current setup. */
    hasIncoming: function () { return hasIncoming; },
    incoming: function () {
      var out = {}, k;
      for (k in incomingSnapshot) out[k] = incomingSnapshot[k];
      return out;
    },
    onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); },
    widthFactor: widthFactor,
    /* Display helpers: canonical values are imperial. */
    fmtDist: function (ft) {
      if (state.units === 'm') return (ft * 0.3048).toFixed(2).replace(/\.?0+$/, '') + ' m';
      return (Math.round(ft * 10) / 10) + ' ft';
    },
    fmtIn: function (inches) {
      if (state.units === 'm') return Math.round(inches * 2.54) + ' cm';
      return Math.round(inches) + ' in';
    },
    fmtDiag: function (inches) {
      if (state.units === 'm') return Math.round(inches * 2.54) + ' cm';
      return Math.round(inches) + '\u2033';
    }
  };
})();
