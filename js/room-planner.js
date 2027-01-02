/* Home Theater Room Planner: one room-first flow that merges the
   placement, brightness and seating tools. Room dimensions, a screen,
   and a real projector from js/throw-data.js (window.THROW_DATA) drive
   two live drawings (top view and side view) with toggleable layers:
   projector throw window + foot-lamberts (math mirrors js/brightness.js:
   fL = lumens x gain / screen area in sq ft), Dolby speaker placement,
   seating vs THX/SMPTE viewing angles + second-row riser sightline
   (math mirrors js/placement-seats.js: seated eye 44 in, head top 48 in),
   and first reflection points by the mirror method.
   Shared setup is read from / written to js/room-state.js (window.BPRoom)
   when present, and export uses js/tool-export.js (window.BPExport). */
(function () {
  'use strict';

  var THROW = window.THROW_DATA || [];

  /* Colors mirror js/placement.js so the drawings read as one family. */
  var NAVY = '#0c2244', MUTED = '#5c5c5c', PANEL = '#f6f3ec';
  var BG = '#fbf9f4', FLOORC = '#e9e4d8', FURN = '#ddd5c2';
  var BEAM_FILL = 'rgba(37,99,235,0.14)', BEAM_STROKE = 'rgba(37,99,235,0.55)';
  var GOLD = '#b8860b', GOLD_FILL = 'rgba(184,134,11,0.18)';
  var GREEN = '#2e7d5b', RED = '#c0392b';

  var EYE = 44, HEAD = 48; /* inches above the viewer's own floor */

  function $(id) { return document.getElementById(id); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function f1(n) { return (Math.round(n * 10) / 10).toString(); }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  var topSvg = $('rp-top'), sideSvg = $('rp-side');
  if (!topSvg || !sideSvg) return;

  /* The mount distance can never exceed the depth of the room: the
     slider's ceiling is the smaller of its hard max and the room
     length, re-applied on every render (room changes, model changes,
     share-link restores all flow through render). */
  var MOUNT_HARD_MAX = parseFloat($('rp-mount').max, 10) || 30;
  function mountCapFt() {
    var rl = parseFloat($('rp-roomlen').value, 10);
    return isFinite(rl) ? Math.min(MOUNT_HARD_MAX, rl) : MOUNT_HARD_MAX;
  }
  function syncMountCap() {
    var cap = mountCapFt();
    var mEl = $('rp-mount');
    if (parseFloat(mEl.max, 10) !== cap) mEl.max = cap;
    var v = parseFloat(mEl.value, 10);
    if (isFinite(v) && v > cap) mEl.value = cap;
    var ends = $('rp-mount-ends');
    if (ends && ends.lastElementChild) ends.lastElementChild.textContent = f1(cap) + ' ft';
  }

  var S = {
    entry: null,
    aspect: '16:9',
    mountStyle: 'ceiling',
    layout: '5.1.4',
    rows: 1,
    layers: { projector: true, speakers: true, seating: true, acoustics: true },
    env: 'dedicated',
    inventory: [],
    spkType: 'box',
    wiring: 'wired'
  };

  /* Environment profiles: presentation targets on the same math. Each
     profile sets the foot-lambert figure the brightness verdict aims
     for, a default screen gain, and short notes. Dedicated keeps the
     SMPTE 12-22 fL cinema band; golf follows the golf calculator's
     foot-lambert guidance on a grey impact screen. */
  var ENVS = {
    dedicated: {
      label: 'Dedicated theater', flTarget: 22, gainDefault: 1.0,
      blurb: 'Judged on the SMPTE cinema range, 12\u201322 foot-lamberts.',
      gainNote: 'For a dedicated theater, a 1.0 gain matte white screen is the standard suggestion.',
      brightNote: '', spkNote: ''
    },
    living: {
      label: 'Living room', flTarget: 30, gainDefault: 0.9,
      blurb: 'Brighter target: about 30 foot-lamberts or more, and an ALR screen is the usual suggestion.',
      gainNote: 'For a living room, an ALR screen around 0.8 to 1.0 gain is the usual suggestion.',
      brightNote: 'Ambient light washes the picture out, so a living room needs more brightness than a dark theater.',
      spkNote: ''
    },
    bedroom: {
      label: 'Bedroom', flTarget: 25, gainDefault: 1.0,
      blurb: 'Brighter target: about 25 foot-lamberts or more.',
      gainNote: 'For a bedroom, a plain 1.0 gain white screen is the usual suggestion.',
      brightNote: 'A bedroom rarely goes fully dark, so it needs more brightness than a dedicated theater.',
      spkNote: ''
    },
    backyard: {
      label: 'Backyard / outdoors', flTarget: 40, gainDefault: 1.0,
      blurb: 'Brightest target: about 40 foot-lamberts or more, and really an after-dark setup.',
      gainNote: 'Outdoors, a portable screen is the typical pick.',
      brightNote: 'Outdoor projection is really an after-dark activity unless the projector is very bright.',
      spkNote: 'Outdoors, a portable speaker or soundbar is typical \u2014 a full Dolby layout is not drawn.'
    },
    golf: {
      label: 'Golf simulator', flTarget: 30, gainDefault: 1.0,
      blurb: 'Judged on foot-lamberts like the golf simulator calculator: about 30 or more.',
      gainNote: 'A golf sim uses an impact screen; brightness is judged on foot-lamberts, like the golf calculator.',
      brightNote: 'On a grey impact screen with any light in the room, under about 30 foot-lamberts looks dim \u2014 the same guidance the golf simulator calculator uses.',
      spkNote: 'In a golf sim, a portable speaker or soundbar is typical \u2014 a full Dolby layout is not drawn.'
    }
  };

  var INV_LABELS = {
    projector: 'Projector', receiver: 'Receiver', screen: 'Screen',
    speakers: 'Speakers', subwoofer: 'Subwoofer', streamer: 'Streaming device'
  };
  var SPK_TYPE_LABELS = {
    box: 'Regular box speakers (bookshelf/floor-standing)',
    inceiling: 'In-ceiling', inwall: 'In-wall', mix: 'A mix'
  };
  var WIRING_LABELS = {
    wired: 'Speaker wire (wired)', wireless: 'Wireless', unsure: 'Not sure yet'
  };

  /* ---------- Units / formatting (canonical values are imperial) ---------- */
  function units() { return (window.BPRoom && BPRoom.get().units === 'm') ? 'm' : 'ft'; }
  function fmtFt(ft) {
    return units() === 'm' ? (ft * 0.3048).toFixed(2).replace(/\.?0+$/, '') + ' m'
                           : f1(ft) + ' ft';
  }
  function fmtIn(v) {
    return units() === 'm' ? Math.round(v * 2.54) + ' cm' : Math.round(v) + ' in';
  }
  function fmtDiag(v) {
    return units() === 'm' ? Math.round(v * 2.54) + ' cm' : Math.round(v) + '\u2033';
  }

  /* ---------- Model data helpers (mirror js/placement.js) ---------- */
  function displayName(e) { return e.b + ' ' + e.m; }

  function throwRange(e) {
    if (e.l && e.l.length) {
      var mn = Infinity, mx = -Infinity, i;
      for (i = 0; i < e.l.length; i++) {
        if (e.l[i][1] < mn) mn = e.l[i][1];
        if (e.l[i][2] > mx) mx = e.l[i][2];
      }
      return { tmin: mn, tmax: mx, lenses: true, count: e.l.length };
    }
    if (e.t && e.t.length >= 2) return { tmin: e.t[0], tmax: e.t[1], lenses: false, count: 0 };
    return null;
  }

  function ratioLabel(tr) {
    if (!tr) return 'no throw data';
    var a = (Math.round(tr.tmin * 100) / 100).toString();
    var b = (Math.round(tr.tmax * 100) / 100).toString();
    return tr.tmin === tr.tmax ? a + ':1' : a + '\u2013' + b + ':1';
  }

  function findByName(name) {
    if (!name) return null;
    for (var i = 0; i < THROW.length; i++) if (displayName(THROW[i]) === name) return THROW[i];
    return null;
  }

  /* ---------- Derived geometry ---------- */
  function geom() {
    var roomL = parseFloat($('rp-roomlen').value, 10);
    var roomW = parseFloat($('rp-roomwid').value, 10);
    var ceil = parseFloat($('rp-ceil').value, 10);
    var diag = parseFloat($('rp-diag').value, 10);
    var wf = window.BPRoom ? BPRoom.widthFactor(S.aspect) : 0.8716;
    var hf = Math.sqrt(Math.max(0.05, 1 - wf * wf));
    var wIn = diag * wf, hIn = diag * hf;
    var wFt = wIn / 12;
    var area = (wIn * hIn) / 144;
    var gain = parseFloat($('rp-gain').value, 10);
    var seat = parseFloat($('rp-seat').value, 10);
    var mount = parseFloat($('rp-mount').value, 10);
    var screenBottom = parseFloat($('rp-screenbottom').value, 10);
    var bandE = S.entry || S.bandEntry;
    var tr = bandE ? throwRange(bandE) : null;
    var tWin = tr ? { lo: tr.tmin * wFt, hi: tr.tmax * wFt } : null;
    var lumens = null;
    if (S.entry) {
      if (S.entry.lm) lumens = S.entry.lm;
      else {
        var mv = parseFloat($('rp-lumens').value, 10);
        if (isFinite(mv) && mv > 0) lumens = mv;
      }
    }
    return {
      roomL: roomL, roomW: roomW, ceil: ceil, diag: diag, aspect: S.aspect,
      wIn: wIn, hIn: hIn, wFt: wFt, area: area, gain: gain,
      seat: seat, mount: mount, screenBottom: screenBottom,
      tr: tr, tWin: tWin, lumens: lumens,
      bandFromPick: !S.entry && !!S.bandEntry,
      bandName: bandE ? displayName(bandE) : null,
      /* The model's nearest throw for this screen lands past the back
         wall: it physically cannot fill the screen in this room. */
      cantFit: !!(tWin && tWin.lo > roomL + 0.001),
      fl: lumens ? (lumens * gain) / area : null,
      dist2: parseFloat($('rp-dist2').value, 10),
      riser: parseFloat($('rp-riser').value, 10)
    };
  }

  function angleAt(g, ft) {
    return 2 * Math.atan((g.wIn / 2) / (ft * 12)) * 180 / Math.PI;
  }
  function distForAngle(g, deg) {
    return (g.wIn / 2) / Math.tan(deg * Math.PI / 360) / 12;
  }

  /* Brightness verdict for the chosen environment. Same foot-lambert
     figure everywhere; only the target it is judged against changes. */
  function brightnessBand(g) {
    var env = ENVS[S.env] || ENVS.dedicated, fl = g.fl;
    if (S.env === 'dedicated') {
      if (fl < 12) return 'Under SMPTE\u2019s 12\u201322 fL cinema range \u2014 expect a dim picture in a dark room. A smaller screen or a brighter projector fixes it.';
      if (fl <= 22) return 'Inside SMPTE\u2019s 12\u201322 fL cinema range \u2014 right where a dark theater should be.';
      if (fl <= 35) return 'Brighter than the cinema range \u2014 in the dark you will likely run a lower lamp or eco mode.';
      return 'Very bright for this screen \u2014 in the dark, contrast matters more than more lumens.';
    }
    var t = env.flTarget, name = env.label.toLowerCase();
    if (fl >= t) return 'Bright enough for a ' + name + ' \u2014 the target here is about ' + t + ' foot-lamberts or more. ' + env.brightNote;
    if (fl >= t * 0.75) return 'Close, but under the roughly ' + t + ' foot-lamberts a ' + name + ' wants. A smaller screen or a brighter projector gets you there. ' + env.brightNote;
    return 'Not bright enough for a ' + name + ' \u2014 you want roughly ' + t + ' foot-lamberts or more here. ' + env.brightNote;
  }

  /* Up to three database projectors whose throw window fits this room
     and screen, ranked brightness-target first, then closest to the
     ideal mount spot. Shared by the guided "Your plan" results, the
     guided pick-for-me list, and the manual pick-for-me list, so all
     three always agree. */
  function fittingModels(g) {
    var env = ENVS[S.env] || ENVS.dedicated;
    var target = env.flTarget;
    var ideal = clamp(g.roomL * 0.68, 4, Math.max(4, g.roomL - 1.5));
    /* Brightness sweet spot: enough headroom over the room's target
       without rewarding sheer overkill, which is how commercial install
       units (100,000+ lumens) used to top home-room pick lists. */
    var sweet = target * 1.6;
    function collect(cap) {
      var out = [];
      THROW.forEach(function (e) {
        var tr = throwRange(e);
        if (!tr || !e.lm) return;
        if (cap && e.lm > cap) return;
        var lo = tr.tmin * g.wFt, hi = tr.tmax * g.wFt;
        if (lo > g.roomL - 1 || hi < 4) return;
        var mountAt = clamp(ideal, lo, hi);
        var fl = e.lm * g.gain / g.area;
        out.push({ e: e, tr: tr, lo: lo, hi: hi, off: Math.abs(mountAt - ideal), bright: fl >= target, fl: fl, over: Math.abs(fl - sweet) });
      });
      return out;
    }
    /* Home and sim rooms are served first by models up to 12,000 lumens;
       the full database is only consulted when nothing in that range fits. */
    var out = collect(12000);
    if (!out.length) out = collect(0);
    out.sort(function (a, b) {
      if (a.bright !== b.bright) return a.bright ? -1 : 1;
      if (a.off !== b.off) return a.off - b.off;
      return a.over - b.over;
    });
    return out.slice(0, 3);
  }

  /* ---------- Speakers (Dolby angles from the main listening position) ---------- */
  /* Room coords in feet: x = 0..roomW left to right facing the screen,
     z = 0 at the screen wall, growing toward the back wall. Angles are
     azimuth from the seat's forward axis: 0 ahead, 90 at the side,
     180 directly behind. */
  function rayPoint(mlp, thetaDeg, maxR, g) {
    var th = thetaDeg * Math.PI / 180;
    var dx = Math.sin(th), dz = -Math.cos(th), inset = 0.4, t = maxR;
    if (dx > 0.001) t = Math.min(t, (g.roomW - inset - mlp.x) / dx);
    else if (dx < -0.001) t = Math.min(t, (inset - mlp.x) / dx);
    if (dz > 0.001) t = Math.min(t, (g.roomL - inset - mlp.z) / dz);
    else if (dz < -0.001) t = Math.min(t, (inset - mlp.z) / dz);
    if (!(t > 0)) t = 0;
    return { x: mlp.x + dx * t, z: mlp.z + dz * t };
  }
  function angleOf(mlp, p) {
    return Math.atan2(Math.abs(p.x - mlp.x), -(p.z - mlp.z)) * 180 / Math.PI;
  }

  function speakerSet(g) {
    if (S.layout === 'none') return [];
    var mlp = { x: g.roomW / 2, z: g.seat };
    var spk = [];
    function add(label, p, kind) {
      spk.push({ label: label, x: p.x, z: p.z, kind: kind, ang: angleOf(mlp, p) });
    }
    var arc = Math.max(2, g.seat - 0.45);
    var L = rayPoint(mlp, -25, arc, g), R = rayPoint(mlp, 25, arc, g);
    add('C', { x: g.roomW / 2, z: 0.45 }, 'front');
    add('L', L, 'front');
    add('R', R, 'front');
    add('SUB', { x: clamp(g.roomW * 0.22, 0.8, g.roomW - 0.8), z: 0.65 }, 'sub');
    add('SL', rayPoint(mlp, -100, 60, g), 'surr');
    add('SR', rayPoint(mlp, 100, 60, g), 'surr');
    if (S.layout === '7.1' || S.layout === '7.1.4') {
      add('RL', rayPoint(mlp, -140, 60, g), 'surr');
      add('RR', rayPoint(mlp, 140, 60, g), 'surr');
    }
    if (S.layout === '5.1.4' || S.layout === '7.1.4') {
      /* In-wall heights sit on the front and rear walls; every other
         speaker type uses the ceiling positions. */
      var hF = S.spkType === 'inwall' ? 0.15 : 0.65;
      var hR = S.spkType === 'inwall' ? Math.max(0.15, g.roomL - 0.15)
                                      : Math.min(g.roomL - 0.6, g.seat + 2.5);
      add('H', { x: L.x, z: hF }, 'height');
      add('H', { x: R.x, z: hF }, 'height');
      add('H', { x: L.x, z: hR }, 'height');
      add('H', { x: R.x, z: hR }, 'height');
    }
    return spk;
  }

  /* First reflection points on the side walls, mirror method: mirror the
     seat across the wall, draw speaker -> mirror; where the line crosses
     the wall is where that speaker's sound first bounces to the seat. */
  function reflectionPoints(g, spk) {
    var mlp = { x: g.roomW / 2, z: g.seat }, pts = [];
    spk.forEach(function (s) {
      if (s.label !== 'L' && s.label !== 'R') return;
      var t, z;
      t = s.x / (s.x + mlp.x); /* left wall, x = 0 */
      z = s.z + t * (mlp.z - s.z);
      if (t > 0 && t < 1 && z > 0.2 && z < g.roomL - 0.2) pts.push({ x: 0, z: z, from: s });
      t = (g.roomW - s.x) / ((2 * g.roomW - mlp.x) - s.x); /* right wall */
      z = s.z + t * (mlp.z - s.z);
      if (t > 0 && t < 1 && z > 0.2 && z < g.roomL - 0.2) pts.push({ x: g.roomW, z: z, from: s });
    });
    return pts;
  }

  /* ---------- Top view ---------- */
  function drawTop(g, spk, refl) {
    var W = 640, H = 460, mL = 48, mR = 18, mT = 36, mB = 42;
    var plotW = W - mL - mR, plotH = H - mT - mB;
    var sc = Math.min(plotW / g.roomW, plotH / g.roomL);
    var ox = mL + (plotW - g.roomW * sc) / 2, oy = mT;
    function X(x) { return ox + x * sc; }
    function Z(z) { return oy + z * sc; }
    var cx = g.roomW / 2;
    var out = '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="' + BG + '"/>';
    out += '<rect x="' + f1(ox) + '" y="' + f1(oy) + '" width="' + f1(g.roomW * sc) + '" height="' + f1(g.roomL * sc) + '" fill="#ffffff" stroke="' + MUTED + '" stroke-width="1.5"/>';

    /* Screen bar on the front wall */
    var sx1 = X(cx - g.wFt / 2), sx2 = X(cx + g.wFt / 2);
    out += '<rect x="' + f1(sx1) + '" y="' + f1(oy) + '" width="' + f1(sx2 - sx1) + '" height="6" fill="' + NAVY + '"/>';
    out += '<text x="' + f1(X(cx)) + '" y="' + f1(oy - 10) + '" font-size="11" fill="' + MUTED + '" text-anchor="middle">SCREEN ' + Math.round(g.diag) + '\u2033 \u00B7 ' + f1(g.wFt) + ' ft wide</text>';

    /* Projector layer */
    if (S.layers.projector && g.tWin) {
      var wz1 = Z(Math.min(g.tWin.lo, g.roomL)), wz2 = Z(Math.min(g.tWin.hi, g.roomL));
      out += '<rect x="' + f1(X(cx) - 13) + '" y="' + f1(wz1) + '" width="26" height="' + f1(Math.max(2, wz2 - wz1)) + '" fill="' + BEAM_FILL + '" stroke="' + BEAM_STROKE + '" stroke-width="1" stroke-dasharray="4 3"/>';
      if (S.entry) {
        out += '<polygon points="' + f1(X(cx)) + ',' + f1(Z(g.mount)) + ' ' + f1(sx1) + ',' + f1(oy + 4) + ' ' + f1(sx2) + ',' + f1(oy + 4) + '" fill="' + BEAM_FILL + '" stroke="' + BEAM_STROKE + '" stroke-width="1"/>';
        var inWin = g.mount >= g.tWin.lo - 0.01 && g.mount <= g.tWin.hi + 0.01;
        out += '<rect x="' + f1(X(cx) - 10) + '" y="' + f1(Z(g.mount) - 7) + '" width="20" height="14" rx="2" fill="' + NAVY + '" stroke="' + (inWin ? NAVY : RED) + '" stroke-width="' + (inWin ? 1 : 2.5) + '"/>';
        out += '<circle cx="' + f1(X(cx)) + '" cy="' + f1(Z(g.mount) - 8) + '" r="2.8" fill="#ffffff" stroke="' + NAVY + '" stroke-width="1.2"/>';
        out += '<text x="' + f1(X(cx)) + '" y="' + f1(Z(g.mount) + 22) + '" font-size="10" fill="' + MUTED + '" text-anchor="middle">PROJECTOR \u00B7 ' + f1(g.mount) + ' ft back</text>';
      }
      out += '<text x="' + f1(X(cx) + 20) + '" y="' + f1((wz1 + wz2) / 2 + 3) + '" font-size="9.5" fill="' + MUTED + '">mount window' + (g.bandFromPick ? ' \u00B7 top pick' : '') + '</text>';
    }

    /* Seating layer */
    if (S.layers.seating) {
      var couchW = Math.min(7.5, g.roomW - 1.5);
      function couch(zc, riserIn) {
        var x1 = X(cx - couchW / 2), x2 = X(cx + couchW / 2);
        var z1 = Z(zc - 0.8), z2 = Z(zc + 2.4);
        var s = '';
        if (riserIn > 0) {
          s += '<rect x="' + f1(x1 - 8) + '" y="' + f1(z1 - 5) + '" width="' + f1(x2 - x1 + 16) + '" height="' + f1(z2 - z1 + 10) + '" fill="' + GOLD_FILL + '" stroke="' + GOLD + '" stroke-width="1" stroke-dasharray="5 3"/>';
          s += '<text x="' + f1(x2 + 12) + '" y="' + f1((z1 + z2) / 2 + 3) + '" font-size="9.5" fill="' + GOLD + '">RISER ' + Math.round(riserIn) + ' in</text>';
        }
        s += '<rect x="' + f1(x1) + '" y="' + f1(z1) + '" width="' + f1(x2 - x1) + '" height="' + f1(z2 - z1) + '" rx="5" fill="' + FURN + '" stroke="' + MUTED + '" stroke-width="1"/>';
        return s;
      }
      out += couch(g.seat, 0);
      if (S.rows === 2) out += couch(g.dist2, g.riser);
      out += '<circle cx="' + f1(X(cx)) + '" cy="' + f1(Z(g.seat)) + '" r="4" fill="' + NAVY + '"/>';
      out += '<text x="' + f1(X(cx)) + '" y="' + f1(Z(g.seat) - 10) + '" font-size="9.5" fill="' + MUTED + '" text-anchor="middle">MAIN SEAT</text>';
    }

    /* Speaker layer */
    if (S.layers.speakers && spk.length) {
      var mlp = { x: cx, z: g.seat };
      spk.forEach(function (s) {
        if (s.kind === 'front' && s.label !== 'C') {
          out += '<line x1="' + f1(X(mlp.x)) + '" y1="' + f1(Z(mlp.z)) + '" x2="' + f1(X(s.x)) + '" y2="' + f1(Z(s.z)) + '" stroke="' + MUTED + '" stroke-width="0.75" stroke-dasharray="3 3" opacity="0.6"/>';
        }
      });
      spk.forEach(function (s) {
        if (s.kind === 'sub') {
          out += '<rect x="' + f1(X(s.x) - 11) + '" y="' + f1(Z(s.z) - 11) + '" width="22" height="22" rx="3" fill="' + NAVY + '"/>';
          out += '<text x="' + f1(X(s.x)) + '" y="' + f1(Z(s.z) + 3) + '" font-size="8" font-weight="700" fill="#ffffff" text-anchor="middle">SUB</text>';
        } else if (s.kind === 'height') {
          out += '<circle cx="' + f1(X(s.x)) + '" cy="' + f1(Z(s.z)) + '" r="10" fill="#ffffff" stroke="' + NAVY + '" stroke-width="1.5" stroke-dasharray="4 2"/>';
          out += '<text x="' + f1(X(s.x)) + '" y="' + f1(Z(s.z) + 3.5) + '" font-size="9" font-weight="700" fill="' + NAVY + '" text-anchor="middle">H</text>';
        } else {
          out += '<circle cx="' + f1(X(s.x)) + '" cy="' + f1(Z(s.z)) + '" r="11" fill="' + NAVY + '"/>';
          out += '<text x="' + f1(X(s.x)) + '" y="' + f1(Z(s.z) + 3.5) + '" font-size="' + (s.label.length > 1 ? 8 : 10) + '" font-weight="700" fill="#ffffff" text-anchor="middle">' + s.label + '</text>';
        }
      });
    }

    /* Acoustics layer */
    if (S.layers.acoustics) {
      var cs = 15;
      [[ox, oy], [ox + g.roomW * sc - cs, oy], [ox, oy + g.roomL * sc - cs], [ox + g.roomW * sc - cs, oy + g.roomL * sc - cs]].forEach(function (c) {
        out += '<rect x="' + f1(c[0]) + '" y="' + f1(c[1]) + '" width="' + cs + '" height="' + cs + '" fill="' + GOLD_FILL + '" stroke="' + GOLD + '" stroke-width="1"/>';
      });
      out += '<text x="' + f1(ox + cs + 5) + '" y="' + f1(oy + 12) + '" font-size="9.5" fill="' + GOLD + '">bass traps in corners</text>';
      refl.forEach(function (p) {
        var px = X(p.x), pz = Z(p.z);
        out += '<line x1="' + f1(X(p.from.x)) + '" y1="' + f1(Z(p.from.z)) + '" x2="' + f1(px) + '" y2="' + f1(pz) + '" stroke="' + GOLD + '" stroke-width="0.75" stroke-dasharray="3 3" opacity="0.45"/>';
        out += '<line x1="' + f1(px) + '" y1="' + f1(pz) + '" x2="' + f1(X(cx)) + '" y2="' + f1(Z(g.seat)) + '" stroke="' + GOLD + '" stroke-width="0.75" stroke-dasharray="3 3" opacity="0.45"/>';
        out += '<polygon points="' + f1(px) + ',' + f1(pz - 7) + ' ' + f1(px + 7) + ',' + f1(pz) + ' ' + f1(px) + ',' + f1(pz + 7) + ' ' + f1(px - 7) + ',' + f1(pz) + '" fill="' + GOLD + '"/>';
      });
      if (refl.length) {
        out += '<text x="' + f1(X(cx)) + '" y="' + f1(oy + g.roomL * sc + 26) + '" font-size="10" fill="' + GOLD + '" text-anchor="middle">gold diamonds: first reflection points, absorber panels go here</text>';
      }
    }

    out += '<text x="' + f1(X(cx)) + '" y="' + (H - 8) + '" font-size="10.5" fill="' + MUTED + '" text-anchor="middle">Room ' + f1(g.roomL) + ' ft long \u00D7 ' + f1(g.roomW) + ' ft wide</text>';
    topSvg.innerHTML = out;
  }

  /* ---------- Side view ---------- */
  function drawSide(g) {
    var W = 640, H = 330;
    var wallX = 598, backX = 36, floorY = 284;
    var scX = (wallX - backX) / g.roomL;
    var scY = 232 / g.ceil;
    var ceilY = floorY - g.ceil * scY;
    function X(d) { return wallX - d * scX; } /* d = distance from screen wall */
    var scrBot = floorY - (g.screenBottom / 12) * scY;
    var scrTop = scrBot - (g.hIn / 12) * scY;
    var out = '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="' + BG + '"/>';
    out += '<rect x="' + backX + '" y="' + f1(ceilY) + '" width="' + (wallX - backX) + '" height="' + f1(floorY - ceilY) + '" fill="#ffffff" stroke="' + MUTED + '" stroke-width="1"/>';
    out += '<rect x="' + backX + '" y="' + floorY + '" width="' + (wallX - backX) + '" height="' + (H - floorY) + '" fill="' + FLOORC + '"/>';
    out += '<line x1="' + backX + '" y1="' + floorY + '" x2="' + wallX + '" y2="' + floorY + '" stroke="' + MUTED + '" stroke-width="1"/>';

    /* Screen on the right wall */
    out += '<rect x="' + (wallX - 4) + '" y="' + f1(scrTop) + '" width="7" height="' + f1(scrBot - scrTop) + '" fill="' + NAVY + '"/>';
    out += '<text x="' + (W - 6) + '" y="' + (floorY + 24) + '" font-size="10" fill="' + MUTED + '" text-anchor="end">SCREEN WALL</text>';
    out += '<text x="' + backX + '" y="' + (floorY + 24) + '" font-size="10" fill="' + MUTED + '">BACK WALL</text>';

    var lensY = null, pjX = null;
    if (S.layers.projector && g.tWin) {
      /* Mount window band just under the ceiling */
      var bx1 = X(Math.min(g.tWin.hi, g.roomL)), bx2 = X(g.tWin.lo);
      out += '<rect x="' + f1(bx1) + '" y="' + f1(ceilY + 5) + '" width="' + f1(Math.max(3, bx2 - bx1)) + '" height="11" fill="' + BEAM_FILL + '" stroke="' + BEAM_STROKE + '" stroke-width="1"/>';
      out += '<text x="' + f1((bx1 + bx2) / 2) + '" y="' + f1(ceilY + 30) + '" font-size="9.5" fill="' + MUTED + '" text-anchor="middle">mount window ' + f1(g.tWin.lo) + '\u2013' + f1(g.tWin.hi) + ' ft' + (g.bandFromPick ? ' \u00B7 top pick' : '') + '</text>';

      if (S.entry) {
      pjX = X(g.mount);
      lensY = S.mountStyle === 'ceiling' ? ceilY + (8 / 12) * scY : floorY - (48 / 12) * scY;
      out += '<polygon points="' + f1(pjX + 17) + ',' + f1(lensY) + ' ' + (wallX - 4) + ',' + f1(scrTop) + ' ' + (wallX - 4) + ',' + f1(scrBot) + '" fill="' + BEAM_FILL + '" stroke="' + BEAM_STROKE + '" stroke-width="1"/>';
      if (S.mountStyle === 'ceiling') {
        out += '<line x1="' + f1(pjX) + '" y1="' + f1(ceilY) + '" x2="' + f1(pjX) + '" y2="' + f1(lensY - 9) + '" stroke="' + NAVY + '" stroke-width="3"/>';
      } else {
        out += '<rect x="' + f1(pjX - 24) + '" y="' + f1(lensY + 9) + '" width="48" height="' + f1(floorY - lensY - 9) + '" fill="' + PANEL + '" stroke="' + MUTED + '" stroke-width="1"/>';
      }
      var inWin = g.mount >= g.tWin.lo - 0.01 && g.mount <= g.tWin.hi + 0.01;
      out += '<rect x="' + f1(pjX - 17) + '" y="' + f1(lensY - 9) + '" width="34" height="18" rx="3" fill="' + NAVY + '" stroke="' + (inWin ? NAVY : RED) + '" stroke-width="' + (inWin ? 1 : 2.5) + '"/>';
      out += '<circle cx="' + f1(pjX + 17) + '" cy="' + f1(lensY) + '" r="4" fill="#ffffff" stroke="' + NAVY + '" stroke-width="1.5"/>';
      out += '<text x="' + f1(pjX) + '" y="' + (floorY + 24) + '" font-size="10" fill="' + MUTED + '" text-anchor="middle">PROJECTOR \u00B7 ' + f1(g.mount) + ' ft back</text>';
      }
    }

    /* Seating in profile + sightline */
    if (S.layers.seating) {
      function seatProfile(dist, riserIn) {
        var base = floorY - (riserIn / 12) * scY;
        var cxp = X(dist);
        var s = '';
        if (riserIn > 0) {
          s += '<rect x="' + f1(X(dist + 2.1)) + '" y="' + f1(base) + '" width="' + f1(X(dist - 1.9) - X(dist + 2.1)) + '" height="' + f1(floorY - base) + '" fill="' + GOLD_FILL + '" stroke="' + GOLD + '" stroke-width="1"/>';
        }
        s += '<rect x="' + f1(cxp - 1.35 * scX) + '" y="' + f1(base - 1.5 * scY) + '" width="' + f1(2.9 * scX) + '" height="' + f1(1.5 * scY) + '" rx="4" fill="' + FURN + '" stroke="' + MUTED + '" stroke-width="1"/>';
        s += '<rect x="' + f1(cxp + 0.95 * scX) + '" y="' + f1(base - 3.1 * scY) + '" width="' + f1(0.85 * scX) + '" height="' + f1(3.1 * scY) + '" rx="4" fill="' + FURN + '" stroke="' + MUTED + '" stroke-width="1"/>';
        s += '<circle cx="' + f1(cxp) + '" cy="' + f1(base - (EYE / 12) * scY) + '" r="3.5" fill="' + NAVY + '"/>';
        return { svg: s, eyeX: cxp, eyeY: base - (EYE / 12) * scY };
      }
      var r1 = seatProfile(g.seat, 0);
      out += r1.svg;
      var eye = r1;
      if (S.rows === 2) {
        var r2 = seatProfile(g.dist2, g.riser);
        out += r2.svg;
        eye = r2;
      }
      out += '<line x1="' + f1(eye.eyeX) + '" y1="' + f1(eye.eyeY) + '" x2="' + (wallX - 6) + '" y2="' + f1(scrBot) + '" stroke="' + NAVY + '" stroke-width="1" stroke-dasharray="5 4" opacity="0.65"/>';
      out += '<text x="' + f1(X(g.seat)) + '" y="' + (floorY + 24) + '" font-size="10" fill="' + MUTED + '" text-anchor="middle">ROW 1 \u00B7 ' + f1(g.seat) + ' ft</text>';
      if (S.rows === 2) {
        out += '<text x="' + f1(X(g.dist2)) + '" y="' + (floorY + 24) + '" font-size="10" fill="' + MUTED + '" text-anchor="middle">ROW 2 \u00B7 ' + f1(g.dist2) + ' ft</text>';
      }
    }
    sideSvg.innerHTML = out;
  }

  /* ---------- Readouts ---------- */
  function renderReadouts(g, spk) {
    /* Projector */
    var pj = $('rp-pj-readout'), lines = [];
    if (!S.entry) {
      pj.innerHTML = 'Pick a projector to see throw and brightness for your screen.';
    } else if (!g.tr) {
      pj.innerHTML = 'No throw ratio is published for this model in the database, so there is no throw window to check against.';
    } else {
      var name = displayName(S.entry);
      lines.push('<li><strong>' + esc(name) + '</strong> \u00B7 throw ' + ratioLabel(g.tr) +
        (g.tr.lenses ? ' across ' + g.tr.count + ' lenses' : '') +
        '. For a ' + f1(g.wFt) + ' ft wide screen, the lens has to sit <strong>' + fmtFt(g.tWin.lo) + ' to ' + fmtFt(g.tWin.hi) + '</strong> from the screen.</li>');
      if (g.cantFit) {
        lines.push('<li style="color:' + RED + '"><strong>This model can\u2019t fill your screen in a room this size</strong> \u2014 it needs at least ' + fmtFt(g.tWin.lo) + ' of throw and the room is ' + fmtFt(g.roomL) + ' deep. Pick a shorter-throw model, or go with a smaller screen.</li>');
      } else if (g.mount < g.tWin.lo - 0.01) {
        lines.push('<li style="color:' + RED + '"><strong>Too close.</strong> At ' + fmtFt(g.mount) + ' the image cannot shrink enough to fit the screen, even at the widest zoom. Move the mount back or pick a shorter-throw model.</li>');
      } else if (g.mount > g.tWin.hi + 0.01) {
        lines.push('<li style="color:' + RED + '"><strong>Too far.</strong> At ' + fmtFt(g.mount) + ' the image cannot grow enough to fill the screen, even at full zoom. Move the mount forward or pick a longer-throw model.</li>');
      } else {
        lines.push('<li style="color:' + GREEN + '"><strong>The mount fits.</strong> ' + fmtFt(g.mount) + ' is inside this model\u2019s throw window for your screen.</li>');
      }
      if (g.mount > g.roomL) {
        lines.push('<li style="color:' + RED + '"><strong>Past the back wall.</strong> The mount distance is longer than the room. The projector cannot sit there.</li>');
      }
      if (g.fl) {
        lines.push('<li><strong>Brightness: about ' + Math.round(g.fl) + ' foot-lamberts</strong> from ' + g.lumens.toLocaleString('en-US') + ' published lumens on a ' + f1(g.gain) + ' gain screen. ' + brightnessBand(g) + '</li>');
      } else {
        lines.push('<li>No published lumen figure for this model \u2014 type the manufacturer\u2019s number in the lumens box above and the brightness line appears here.</li>');
      }
      if (g.wFt > g.roomW - 0.25) {
        lines.push('<li style="color:' + RED + '"><strong>Screen wider than the room.</strong> The picture is ' + f1(g.wFt) + ' ft wide and the room is ' + f1(g.roomW) + ' ft wide. Go smaller or turn the room around.</li>');
      }
      pj.innerHTML = '<ul>' + lines.join('') + '</ul>';
    }
    $('rp-mount-note').textContent = (S.entry && g.tWin)
      ? 'This model\u2019s window for your screen: ' + fmtFt(g.tWin.lo) + ' to ' + fmtFt(g.tWin.hi) + '.' +
        (g.cantFit
          ? ' This model can\u2019t fill your screen in a room this size \u2014 it needs at least ' + fmtFt(g.tWin.lo) + ' and the room is ' + fmtFt(g.roomL) + ' deep.'
          : '')
      : 'Pick a model and its throw window for your screen shows here.';

    /* Seating */
    var ang = angleAt(g, g.seat);
    var d30 = distForAngle(g, 30), d36 = distForAngle(g, 36), d40 = distForAngle(g, 40);
    var bandTxt;
    if (ang >= 40) bandTxt = 'That is wider than THX\u2019s 40\u00B0 top end \u2014 very immersive, and some viewers find it tiring for everyday TV.';
    else if (ang >= 36) bandTxt = 'That lands inside the THX sweet spot (36\u201340\u00B0).';
    else if (ang >= 30) bandTxt = 'That meets SMPTE\u2019s 30\u00B0 minimum, but sits under the THX range \u2014 movies will feel a little less immersive.';
    else bandTxt = 'That is under SMPTE\u2019s 30\u00B0 minimum \u2014 from here the picture will feel small. Move the seat closer or go bigger.';
    var seatWarn = g.seat > g.roomL - 0.5 ? ' <strong>Careful: the main seat is at or past the back wall of this room.</strong>' : '';
    $('rp-seat-readout').innerHTML = 'Viewing angle from the main seat: <strong>' + f1(ang) + '&deg;</strong>. ' + bandTxt +
      '<br>THX range for this screen: ' + fmtFt(d40) + ' to ' + fmtFt(d36) + ' \u00B7 SMPTE 30&deg; out to ' + fmtFt(d30) + '.' + seatWarn;

    var AXMIN = 4, AXMAX = 30;
    function pct(v) { return clamp((v - AXMIN) / (AXMAX - AXMIN) * 100, 0, 100); }
    $('rp-seatbar').innerHTML =
      '<div class="bp-rangebar__band bp-rangebar__band--smpte" style="left:0;width:' + pct(d30) + '%"></div>' +
      '<div class="bp-rangebar__band bp-rangebar__band--thx" style="left:' + pct(d40) + '%;width:' + Math.max(0, pct(d36) - pct(d40)) + '%"></div>' +
      '<div class="bp-rangebar__marker" style="left:' + pct(g.seat) + '%"></div>';

    /* Row 2 sightline (same math as js/placement-seats.js) */
    var r2 = $('rp-row2-readout');
    if (S.rows === 2 && r2) {
      var d1 = g.seat * 12, d2 = g.dist2 * 12, bottom = g.screenBottom;
      if (!(d2 > d1)) {
        r2.textContent = 'Row 2 has to sit behind row 1 \u2014 move the row 2 distance past ' + fmtFt(g.seat) + '.';
      } else if (g.dist2 > g.roomL - 0.5) {
        r2.textContent = 'Row 2 is at or past the back wall of this room \u2014 the room is ' + fmtFt(g.roomL) + ' long.';
      } else {
        var eyeH = g.riser + EYE;
        var hAtD1 = bottom + (eyeH - bottom) * (d1 / d2);
        var clearance = hAtD1 - HEAD;
        if (clearance >= 0) {
          r2.innerHTML = '<strong>Row 2 sees the whole screen.</strong> The sightline to the bottom of the screen passes ' +
            fmtIn(clearance) + ' above the heads in row 1' + (g.riser > 0 ? ' with a ' + fmtIn(g.riser) + ' riser' : ' with no riser at all') + '.';
        } else {
          var need = Math.max(0, (HEAD - bottom) * (d2 / d1) - EYE + bottom);
          r2.innerHTML = '<strong>Row 2 is partly blocked.</strong> The bottom ' + fmtIn(-clearance) +
            ' of the picture hides behind row 1\u2019s heads. A riser of about ' + fmtIn(Math.ceil(need)) +
            ' under row 2 fixes it \u2014 or raise the screen, or move row 2 closer.';
        }
      }
    }

    /* Speakers */
    var sk = $('rp-spk-readout');
    if (S.layout === 'none' || !spk.length) {
      sk.innerHTML = '';
    } else {
      function byLabel(l) { for (var i = 0; i < spk.length; i++) if (spk[i].label === l) return spk[i]; return null; }
      var L = byLabel('L'), SL = byLabel('SL'), RL = byLabel('RL');
      var parts = [];
      if (L) parts.push('front left and right land at <strong>' + Math.round(L.ang) + '&deg;</strong> (Dolby 22\u201330&deg;)');
      if (SL) parts.push('side surrounds at <strong>' + Math.round(SL.ang) + '&deg;</strong> (Dolby 90\u2013110&deg;)');
      if (RL) parts.push('rear surrounds at <strong>' + Math.round(RL.ang) + '&deg;</strong> (Dolby 135\u2013150&deg;)');
      var hNote = '';
      if (S.layout === '5.1.4' || S.layout === '7.1.4') {
        if (S.spkType === 'inwall') hNote = ' The four H markers are the height channels, drawn on the front and rear walls for in-wall mounting.';
        else if (S.spkType === 'inceiling') hNote = ' The four H markers are the in-ceiling height channels, at their ceiling positions.';
        else hNote = ' The four H markers are the height channels: front pair over the front speakers, rear pair just behind the main seat, on or in the ceiling, angled down at the seats.';
      }
      sk.innerHTML = 'Speaker angles from the main seat: ' + parts.join(' \u00B7 ') + '.' + hNote +
        ' Positions stop at the walls, so in a narrow room the angles land where the room allows.';
    }

    /* Summary result box */
    var res = $('rp-result');
    var strong = fmtDiag(g.diag) + ' ' + g.aspect + ' screen' + (S.entry ? ' \u00B7 ' + esc(displayName(S.entry)) : '');
    var span = 'Room ' + fmtFt(g.roomL) + ' \u00D7 ' + fmtFt(g.roomW) + ', ceiling ' + fmtFt(g.ceil) + '.';
    if (S.entry && g.tWin) {
      var fits = g.mount >= g.tWin.lo - 0.01 && g.mount <= g.tWin.hi + 0.01 && g.mount <= g.roomL;
      span += ' Mount at ' + fmtFt(g.mount) + ' ' + (fits ? 'fits' : 'does NOT fit') +
        ' the throw window (' + fmtFt(g.tWin.lo) + '\u2013' + fmtFt(g.tWin.hi) + ').';
      if (g.cantFit) {
        span += ' This model can\u2019t fill the screen in a room this size \u2014 it needs at least ' +
          fmtFt(g.tWin.lo) + ' of throw and the room is ' + fmtFt(g.roomL) + ' deep.';
      }
    }
    if (g.fl) span += ' About ' + Math.round(g.fl) + ' fL on screen.';
    span += ' Main seat ' + fmtFt(g.seat) + ' \u00B7 ' + f1(ang) + '\u00B0 viewing angle.';
    if (S.layout !== 'none') span += ' Speakers: ' + S.layout + '.';
    res.innerHTML = '<strong>' + strong + '</strong><span>' + span + '</span>';
  }

  /* ---------- Spec sheet (print) + export summary ---------- */
  function specLines(g, spk, refl) {
    var lines = [];
    lines.push('Room: ' + fmtFt(g.roomL) + ' long \u00D7 ' + fmtFt(g.roomW) + ' wide, ceiling ' + fmtFt(g.ceil) + '.');
    lines.push('Room type: ' + (ENVS[S.env] || ENVS.dedicated).label + '.');
    lines.push('Already owned: ' + (S.inventory.length ? S.inventory.map(function (k) { return INV_LABELS[k] || k; }).join(', ') : 'nothing yet') + '.');
    lines.push('Screen: ' + fmtDiag(g.diag) + ' diagonal, ' + g.aspect + ', ' + f1(g.wFt) + ' ft wide \u00D7 ' + f1(g.hIn / 12) + ' ft tall, gain ' + f1(g.gain) + ', bottom edge ' + fmtIn(g.screenBottom) + ' off the floor.');
    if (S.entry && g.tWin) {
      lines.push('Projector: ' + displayName(S.entry) + ', throw ' + ratioLabel(g.tr) + ', mount window ' + fmtFt(g.tWin.lo) + '\u2013' + fmtFt(g.tWin.hi) + ' from the screen.');
      lines.push('Planned mount: ' + fmtFt(g.mount) + ' from the screen (' + (S.mountStyle === 'ceiling' ? 'ceiling mount' : 'rear shelf') + ').');
      if (g.cantFit) {
        lines.push('Fit check: this model can\u2019t fill the screen in this room \u2014 it needs at least ' + fmtFt(g.tWin.lo) + ' of throw and the room is ' + fmtFt(g.roomL) + ' deep.');
      }
    } else if (S.entry) {
      lines.push('Projector: ' + displayName(S.entry) + ' (no published throw ratio in the database).');
    } else {
      lines.push('Projector: not selected yet.');
    }
    if (g.fl) lines.push('Brightness: about ' + Math.round(g.fl) + ' foot-lamberts (' + Math.round(g.fl * 3.426) + ' nits) from ' + g.lumens.toLocaleString('en-US') + ' lumens.');
    lines.push('Main seat: ' + fmtFt(g.seat) + ' from the screen, ' + f1(angleAt(g, g.seat)) + '\u00B0 viewing angle (SMPTE minimum 30\u00B0, THX range 36\u201340\u00B0).');
    if (S.rows === 2) lines.push('Row 2: ' + fmtFt(g.dist2) + ' from the screen on a ' + fmtIn(g.riser) + ' riser.');
    if (spk.length) {
      lines.push('---');
      lines.push('Speaker layout ' + S.layout + ' (distances from the screen wall, offset from room center):');
      lines.push('Speaker type: ' + (SPK_TYPE_LABELS[S.spkType] || S.spkType) + '. Connection: ' + (WIRING_LABELS[S.wiring] || S.wiring) + '.');
      spk.forEach(function (s) {
        var off = s.x - g.roomW / 2;
        var offTxt = Math.abs(off) < 0.05 ? 'centered' : f1(Math.abs(off)) + ' ft ' + (off < 0 ? 'left' : 'right') + ' of center';
        var kind = s.kind === 'height' ? ' (ceiling height channel)' : s.kind === 'sub' ? ' (subwoofer)' : '';
        lines.push('  ' + s.label + ': ' + f1(s.z) + ' ft from screen wall, ' + offTxt + kind + (s.kind === 'front' || s.kind === 'surr' ? ', ' + Math.round(s.ang) + '\u00B0 from the main seat' : ''));
      });
    }
    if (refl.length) {
      lines.push('---');
      lines.push('First reflection points (absorber panels): ' + refl.map(function (p) {
        return (p.x === 0 ? 'left' : 'right') + ' wall, ' + f1(p.z) + ' ft from the screen wall';
      }).join('; ') + '. Bass traps in all four corners.');
    }
    return lines;
  }

  function renderSpec(g, spk, refl) {
    var rows = specLines(g, spk, refl).map(function (l) {
      if (l === '---') return '';
      var idx = l.indexOf(':');
      if (idx > 0 && l.indexOf('  ') !== 0) {
        return '<tr><th>' + esc(l.slice(0, idx)) + '</th><td>' + esc(l.slice(idx + 1).trim()) + '</td></tr>';
      }
      return '<tr><td colspan="2">' + esc(l) + '</td></tr>';
    }).join('');
    $('rp-spec').innerHTML =
      '<h2>Home Theater Room Plan</h2>' +
      '<p>BudgetProjectors.org \u00B7 Room Planner \u00B7 ' +
      new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) + '</p>' +
      '<table>' + rows + '</table>' +
      '<p>Estimation only, from published manufacturer specifications, Dolby placement angles, and THX/SMPTE seating guidance. Measure the room before buying or mounting.</p>';
  }

  /* ---------- Render ---------- */
  function render() {
    syncMountCap();
    var g = geom();
    var spk = speakerSet(g);
    var refl = (S.layers.acoustics && spk.length) ? reflectionPoints(g, spk) : (spk.length ? reflectionPoints(g, spk) : []);

    $('rp-roomlen-val').textContent = fmtFt(g.roomL);
    $('rp-roomwid-val').textContent = fmtFt(g.roomW);
    $('rp-ceil-val').textContent = fmtFt(g.ceil);
    $('rp-diag-val').textContent = fmtDiag(g.diag) + ' (' + f1(g.wFt) + ' ft wide)';
    $('rp-gain-val').textContent = f1(g.gain);
    $('rp-screenbottom-val').textContent = fmtIn(g.screenBottom);
    $('rp-mount-val').textContent = fmtFt(g.mount);
    $('rp-seat-val').textContent = fmtFt(g.seat);
    $('rp-dist2-val').textContent = fmtFt(g.dist2);
    $('rp-riser-val').textContent = fmtIn(g.riser);

    var wn = $('rp-wire-note');
    if (wn) {
      wn.textContent = S.layout === 'none' ? '' :
        S.wiring === 'wired' ? 'Wired speakers: plan speaker wire runs from the receiver to each drawn position.' :
        S.wiring === 'wireless' ? 'Wireless speakers: the positions still follow the same Dolby angles \u2014 each speaker just needs power nearby instead of a wire run.' :
        'Wiring undecided: wired speakers need a wire run to each drawn position; wireless speakers sit at the same angles but need power nearby.';
    }
    var gn = $('rp-gain-note');
    if (gn) gn.textContent = (ENVS[S.env] || ENVS.dedicated).gainNote;
    var esn = $('rp-env-spk-note');
    if (esn) esn.textContent = (ENVS[S.env] || ENVS.dedicated).spkNote || '';

    drawTop(g, spk, refl);
    drawSide(g);
    renderReadouts(g, spk);
    renderSpec(g, spk, refl);
    renderPanels(g, spk);

    if (window.BPRoom) {
      var patch = { diag: g.diag, seatFt: g.seat, gain: g.gain };
      if (S.entry) patch.model = displayName(S.entry);
      BPRoom.set(patch);
    }
  }

  /* ---------- Model picker (mirrors js/placement.js) ---------- */
  var modelInput = $('rp-model'), suggest = $('rp-suggest'), selectedLine = $('rp-selected');
  $('rp-model-count').textContent = THROW.length.toLocaleString('en-US');

  function refreshSelectedLine() {
    if (!S.entry) { selectedLine.hidden = true; $('rp-lumens-wrap').hidden = true; return; }
    var e = S.entry, tr = throwRange(e);
    var txt = displayName(e) + ' \u00B7 throw ' + ratioLabel(tr);
    if (e.lm) txt += ' \u00B7 ' + e.lm.toLocaleString('en-US') + ' lumens';
    if (tr && tr.lenses) txt += ' \u00B7 ' + tr.count + ' lenses';
    if (e.sv || e.sh) txt += ' \u00B7 has published lens shift';
    selectedLine.textContent = txt;
    selectedLine.hidden = false;
    $('rp-lumens-wrap').hidden = !!e.lm;
  }

  /* Panasonic-style panels: a spec table for the projector in play
     (yours, or the top pick) and a labeled plan summary. Both live
     inside the views section, so the guided plan step shows them too. */
  function specRow(k, v) { return '<tr><th>' + k + '</th><td>' + v + '</td></tr>'; }
  function pctSigned(v) { return (v > 0 ? '+' : '') + Math.round(v) + '%'; }
  function renderPanels(g, spk) {
    var panel = $('rp-specpanel');
    if (panel) {
      var e = S.entry || S.bandEntry;
      if (!e) { panel.hidden = true; panel.innerHTML = ''; }
      else {
        var trE = throwRange(e);
        var rows = specRow('Model', esc(displayName(e)));
        if (trE) rows += specRow('Throw ratio', ratioLabel(trE) + (trE.lenses ? ' \u00B7 ' + trE.count + ' interchangeable lenses' : ''));
        if (e.l && e.l.length) rows += specRow('Lenses', e.l.map(function (L) { return esc(L[0]) + ' ' + L[1] + '\u2013' + L[2]; }).join('; '));
        rows += specRow('Brightness', e.lm ? e.lm.toLocaleString('en-US') + ' lumens (published)' : 'Not published');
        if (e.sv) rows += specRow('Lens shift, vertical', pctSigned(e.sv[0]) + ' to ' + pctSigned(e.sv[1]) + ' of image height');
        if (e.sh) rows += specRow('Lens shift, horizontal', pctSigned(e.sh[0]) + ' to ' + pctSigned(e.sh[1]) + ' of image width');
        if (g.tWin) rows += specRow('Throw window, this screen', fmtFt(g.tWin.lo) + ' \u2013 ' + fmtFt(g.tWin.hi) + ' from the screen');
        if (e.lm) rows += specRow('Brightness at screen', Math.round(e.lm * g.gain / g.area) + ' fL at gain ' + f1(g.gain));
        panel.innerHTML = '<div class="rp-panel-h">' + (S.entry ? 'Your projector' : 'Top pick for this room') + '<span class="rp-panel-sub">' + (S.entry ? 'from the database' : 'from the database') + '</span></div><table class="rp-spec-table">' + rows + '</table>';
        panel.hidden = false;
      }
    }
    var tbl = $('rp-result-table');
    if (tbl) {
      var pe = S.entry || S.bandEntry;
      var r2 = specRow('Room', fmtFt(g.roomL) + ' long \u00D7 ' + fmtFt(g.roomW) + ' wide \u00B7 ' + fmtFt(g.ceil) + ' ceiling');
      r2 += specRow('Screen', Math.round(g.diag) + '\u2033 \u00B7 ' + f1(g.wIn) + ' \u00D7 ' + f1(g.hIn) + ' in \u00B7 gain ' + f1(g.gain));
      r2 += specRow('Projector', pe ? esc(displayName(pe)) + (S.entry ? '' : ' (top pick)') : 'Not chosen yet');
      r2 += specRow('Mount distance', fmtFt(g.mount) + ' from the screen');
      r2 += specRow('Throw window', g.tWin ? fmtFt(g.tWin.lo) + ' \u2013 ' + fmtFt(g.tWin.hi) : 'Choose a projector to see its window');
      if (g.fl) r2 += specRow('Brightness at screen', Math.round(g.fl) + ' fL');
      r2 += specRow('Front row', fmtFt(g.seat) + ' from the screen');
      if (S.rows === 2) r2 += specRow('Second row', fmtFt(g.dist2) + ' \u00B7 ' + Math.round(g.riser) + ' in riser');
      if (spk && spk.length) r2 += specRow('Speakers', spk.length + ' placed \u00B7 ' + esc(S.layout || ''));
      tbl.innerHTML = '<div class="rp-panel-h">Plan summary</div><table class="rp-spec-table">' + r2 + '</table>';
    }
  }

  function chooseModel(entry, setMount) {
    S.entry = entry;
    modelInput.value = displayName(entry);
    suggest.hidden = true;
    suggest.innerHTML = '';
    modelInput.setAttribute('aria-expanded', 'false');
    refreshSelectedLine();
    if (setMount && entry) {
      var g = geom();
      if (g.tWin) {
        var mid = (g.tWin.lo + g.tWin.hi) / 2;
        var mEl = $('rp-mount');
        mEl.value = clamp(mid, parseFloat(mEl.min, 10), parseFloat(mEl.max, 10));
      }
    }
    render();
  }

  function renderSuggest(q) {
    if (q.length < 2) { suggest.hidden = true; suggest.innerHTML = ''; return; }
    var matches = THROW.filter(function (x) {
      return displayName(x).toLowerCase().indexOf(q) !== -1;
    }).slice(0, 20);
    if (!matches.length) { suggest.hidden = true; suggest.innerHTML = ''; return; }
    suggest.innerHTML = '';
    matches.forEach(function (x) {
      var tr = throwRange(x);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'option');
      var brand = document.createElement('span');
      brand.className = 'calc__suggest-brand';
      brand.textContent = x.b;
      btn.appendChild(brand);
      btn.appendChild(document.createTextNode(
        x.m + ' \u00B7 ' + ratioLabel(tr) + (tr && tr.lenses ? ' \u00B7 ' + tr.count + ' lenses' : '')
      ));
      btn.addEventListener('click', function () { chooseModel(x, true); });
      suggest.appendChild(btn);
    });
    suggest.hidden = false;
    modelInput.setAttribute('aria-expanded', 'true');
  }

  modelInput.addEventListener('input', function () {
    S.entry = null;
    refreshSelectedLine();
    renderSuggest(modelInput.value.trim().toLowerCase());
    render();
  });
  modelInput.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') suggest.hidden = true;
  });
  document.addEventListener('click', function (ev) {
    if (!suggest.hidden && !suggest.contains(ev.target) && ev.target !== modelInput) suggest.hidden = true;
  });
  $('rp-lumens').addEventListener('input', render);

  /* "Let the calculator pick for me" (manual mode): the same fitting-
     models ranking the guided results use, surfaced next to the model
     field. Tapping a model selects it like the search picker does. */
  var pickBtn = $('rp-pick-btn'), pickWrap = $('rp-pick-wrap'),
      pickList = $('rp-pick-list'), pickNote = $('rp-pick-note');
  function renderPickList() {
    var fits = fittingModels(geom());
    S.bandEntry = fits.length ? fits[0].e : null;
    pickList.innerHTML = '';
    if (!fits.length) {
      pickNote.textContent = 'No model in the database fits this room and screen. A smaller screen widens the choice.';
      return;
    }
    pickNote.textContent = 'From the database, by throw window and brightness for your room and screen. Tap one to use it:';
    fits.forEach(function (m) {
      var btn = document.createElement('button');
      btn.type = 'button';
      var brand = document.createElement('span');
      brand.className = 'calc__suggest-brand';
      brand.textContent = m.e.b;
      btn.appendChild(brand);
      btn.appendChild(document.createTextNode(
        m.e.m + ' \u00B7 throw ' + ratioLabel(m.tr) + ', mounts ' + f1(m.lo) + '\u2013' + f1(m.hi) +
        ' ft for your screen, ' + m.e.lm.toLocaleString('en-US') + ' lumens'
      ));
      btn.addEventListener('click', function () {
        chooseModel(m.e, true);
        pickWrap.hidden = true;
      });
      pickList.appendChild(btn);
    });
  }
  if (pickBtn) {
    pickBtn.addEventListener('click', function () {
      pickWrap.hidden = !pickWrap.hidden;
      if (!pickWrap.hidden) renderPickList();
    });
  }

  /* ---------- Controls ---------- */
  ['rp-roomlen', 'rp-roomwid', 'rp-ceil', 'rp-diag', 'rp-gain', 'rp-screenbottom',
   'rp-mount', 'rp-seat', 'rp-dist2', 'rp-riser'].forEach(function (id) {
    $(id).addEventListener('input', render);
  });

  function chipGroup(id, attr, fn) {
    var wrap = $(id);
    wrap.addEventListener('click', function (e) {
      var b = e.target.closest('.calc__chip');
      if (!b) return;
      wrap.querySelectorAll('.calc__chip').forEach(function (c) { c.classList.remove('chosen'); });
      b.classList.add('chosen');
      fn(b.getAttribute(attr));
      render();
    });
  }
  chipGroup('rp-aspect', 'data-ar', function (v) { S.aspect = v; });
  chipGroup('rp-mountstyle', 'data-style', function (v) { S.mountStyle = v; });
  chipGroup('rp-layout', 'data-layout', function (v) { S.layout = v; });
  chipGroup('rp-rows', 'data-rows', function (v) {
    S.rows = v === '2' ? 2 : 1;
    $('rp-row2-controls').hidden = S.rows !== 2;
  });

  $('rp-layers').addEventListener('click', function (e) {
    var b = e.target.closest('.calc__chip');
    if (!b) return;
    var key = b.getAttribute('data-layer');
    S.layers[key] = !S.layers[key];
    b.classList.toggle('chosen', S.layers[key]);
    render();
  });

  $('rp-print').addEventListener('click', function () { window.print(); });

  /* ---------- Export (share link + PNG via js/tool-export.js) ---------- */
  function getState() {
    return {
      roomL: $('rp-roomlen').value, roomW: $('rp-roomwid').value, ceil: $('rp-ceil').value,
      diag: $('rp-diag').value, aspect: S.aspect, gain: $('rp-gain').value,
      screenBottom: $('rp-screenbottom').value,
      model: S.entry ? displayName(S.entry) : '',
      lumens: $('rp-lumens').value, mount: $('rp-mount').value, mountStyle: S.mountStyle,
      layout: S.layout, seat: $('rp-seat').value, rows: S.rows,
      dist2: $('rp-dist2').value, riser: $('rp-riser').value,
      layers: S.layers,
      env: S.env, inventory: S.inventory.slice(),
      spkType: S.spkType, wiring: S.wiring
    };
  }
  function setChips(id, attr, value) {
    $(id).querySelectorAll('.calc__chip').forEach(function (c) {
      c.classList.toggle('chosen', c.getAttribute(attr) === String(value));
    });
  }
  var hashApplied = false;
  function applyState(s) {
    if (!s) return;
    hashApplied = true;
    function num(id, v) { if (isFinite(parseFloat(v, 10))) $(id).value = v; }
    num('rp-roomlen', s.roomL); num('rp-roomwid', s.roomW); num('rp-ceil', s.ceil);
    num('rp-diag', s.diag); num('rp-gain', s.gain); num('rp-screenbottom', s.screenBottom);
    num('rp-mount', s.mount); num('rp-seat', s.seat); num('rp-dist2', s.dist2); num('rp-riser', s.riser);
    if (s.lumens) $('rp-lumens').value = s.lumens;
    if (s.aspect) { S.aspect = s.aspect; setChips('rp-aspect', 'data-ar', s.aspect); }
    if (s.mountStyle) { S.mountStyle = s.mountStyle; setChips('rp-mountstyle', 'data-style', s.mountStyle); }
    if (s.layout) { S.layout = s.layout; setChips('rp-layout', 'data-layout', s.layout); }
    if (s.rows) {
      S.rows = s.rows === 2 || s.rows === '2' ? 2 : 1;
      setChips('rp-rows', 'data-rows', S.rows);
      $('rp-row2-controls').hidden = S.rows !== 2;
    }
    if (s.layers) {
      for (var k in S.layers) if (typeof s.layers[k] === 'boolean') S.layers[k] = s.layers[k];
      $('rp-layers').querySelectorAll('.calc__chip').forEach(function (c) {
        c.classList.toggle('chosen', !!S.layers[c.getAttribute('data-layer')]);
      });
    }
    if (s.env && ENVS[s.env]) {
      S.env = s.env;
      var es = $('rp-env');
      if (es) es.value = s.env;
    }
    if (Object.prototype.toString.call(s.inventory) === '[object Array]') {
      S.inventory = s.inventory.filter(function (k) { return !!INV_LABELS[k]; });
    }
    if (s.spkType && SPK_TYPE_LABELS[s.spkType]) S.spkType = s.spkType;
    if (s.wiring && WIRING_LABELS[s.wiring]) S.wiring = s.wiring;
    var entry = findByName(s.model);
    if (entry) {
      S.entry = entry;
      modelInput.value = displayName(entry);
      refreshSelectedLine();
    }
    render();
  }

  if (window.BPExport) {
    BPExport.attach({
      shareBtn: $('rp-share'),
      pngBtn: $('rp-png'),
      nameInput: $('rp-export-name'),
      fallbackName: 'budgetprojectors-room-plan',
      title: 'Home Theater Room Planner',
      getState: getState,
      applyState: applyState,
      getSummary: function () {
        var g = geom();
        return specLines(g, speakerSet(g), reflectionPoints(g, speakerSet(g)));
      },
      getSvg: function () { return topSvg; }
    });
  }

  /* ---------- Environment profile ---------- */
  /* A user-picked environment also applies the profile defaults (screen
     gain suggestion; backyard and golf sim drop the Dolby layout, since
     a portable speaker or soundbar is typical there). Restoring a share
     link sets S.env directly in applyState and never touches these. */
  function setEnv(v, user) {
    if (!ENVS[v]) return;
    S.env = v;
    var sel = $('rp-env');
    if (sel) sel.value = v;
    if (user) {
      $('rp-gain').value = ENVS[v].gainDefault;
      if (v === 'backyard' || v === 'golf') {
        S.layout = 'none';
        setChips('rp-layout', 'data-layout', 'none');
      }
    }
    render();
  }
  var envSel = $('rp-env');
  if (envSel) {
    envSel.value = S.env;
    envSel.addEventListener('change', function () { setEnv(envSel.value, true); });
  }

  /* ---------- API for the guided setup (js/room-planner-guided.js) ----------
     The guided flow is a front end on this same state: it writes through
     these setters and the manual form controls, so the diagrams, spec
     sheet, BPRoom sync and share links all stay in sync. */
  window.BPPlanner = {
    S: S, ENVS: ENVS, THROW: THROW,
    INV_LABELS: INV_LABELS, SPK_TYPE_LABELS: SPK_TYPE_LABELS, WIRING_LABELS: WIRING_LABELS,
    geom: geom, throwRange: throwRange, displayName: displayName,
    findByName: findByName, ratioLabel: ratioLabel,
    fittingModels: fittingModels,
    render: render, specLines: specLines, speakerSet: speakerSet,
    setEntry: function (e, setMount) { chooseModel(e, setMount); },
    clearEntry: function () {
      S.entry = null;
      modelInput.value = '';
      suggest.hidden = true;
      suggest.innerHTML = '';
      refreshSelectedLine();
      render();
    },
    setEnv: function (v) { setEnv(v, true); },
    setInventory: function (arr) { S.inventory = arr.slice(); render(); },
    setSpkType: function (v) { if (SPK_TYPE_LABELS[v]) { S.spkType = v; render(); } },
    setWiring: function (v) { if (WIRING_LABELS[v]) { S.wiring = v; render(); } },
    setLayout: function (v) { S.layout = v; setChips('rp-layout', 'data-layout', v); render(); },
    setRows: function (n) {
      S.rows = n === 2 ? 2 : 1;
      setChips('rp-rows', 'data-rows', S.rows);
      $('rp-row2-controls').hidden = S.rows !== 2;
      render();
    },
    setLayer: function (k, on) {
      if (!(k in S.layers)) return;
      S.layers[k] = !!on;
      $('rp-layers').querySelectorAll('.calc__chip').forEach(function (c) {
        if (c.getAttribute('data-layer') === k) c.classList.toggle('chosen', S.layers[k]);
      });
      render();
    }
  };

  /* ---------- Init: a share link (#bp=) applied by BPExport above wins
     over the carried-in BPRoom setup. There is NO default projector:
     the model field starts empty and the readouts prompt for a pick
     until the user chooses one (by name, by pick-for-me, or by throw
     ratio). The only model that can pre-fill is the user's own, carried
     in from another calculator through BPRoom or restored from a
     share link. ---------- */
  var startEntry = null;
  if (hashApplied) {
    render();
    return;
  }
  if (window.BPRoom && BPRoom.hasIncoming()) {
    var inc = BPRoom.incoming();
    if (inc.diag >= 60 && inc.diag <= 180) $('rp-diag').value = inc.diag;
    if (inc.seatFt >= 4 && inc.seatFt <= 25) $('rp-seat').value = inc.seatFt;
    if (inc.gain >= 0.7 && inc.gain <= 1.6) $('rp-gain').value = inc.gain;
    if (inc.aspect === '16:9' || inc.aspect === '2.35:1') {
      S.aspect = inc.aspect;
      setChips('rp-aspect', 'data-ar', inc.aspect);
    }
    startEntry = findByName(inc.model);
  }
  if (startEntry) {
    S.entry = startEntry;
    modelInput.value = displayName(startEntry);
    refreshSelectedLine();
    var g0 = geom();
    if (g0.tWin) {
      var mEl0 = $('rp-mount');
      mEl0.value = clamp((g0.tWin.lo + g0.tWin.hi) / 2, parseFloat(mEl0.min, 10), parseFloat(mEl0.max, 10));
    }
  } else {
    refreshSelectedLine();
  }
  render();
})();
