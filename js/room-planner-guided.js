/* Guided setup for the Home Theater Room Planner: a step-by-step front
   end on the SAME planner state as the manual controls
   (js/room-planner.js). Every answer writes through to the manual form
   controls or the BPPlanner setters, so the diagrams, readouts, spec
   sheet, BPRoom sync and share links all stay in sync, and switching to
   manual mode (or back) keeps every value. The last step is a "Your
   plan" results view: the plan summary, a "What you need" list (their
   answers minus what they already own, from the equipment step), and
   up to three database projectors whose throw window fits the room. */
(function () {
  'use strict';

  var BP = window.BPPlanner;
  if (!BP) return;
  var tool = document.getElementById('rp-tool');
  if (!tool) return;

  var S = BP.S;
  var BRAND_PAGES = { 'BenQ': 'benq-projectors.html', 'JMGO': 'jmgo-projectors.html', 'XGIMI': 'xgimi-projectors.html' };

  function $(id) { return document.getElementById(id); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function f1(n) { return (Math.round(n * 10) / 10).toString(); }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function fmtDist(ft) { return window.BPRoom ? BPRoom.fmtDist(ft) : f1(ft) + ' ft'; }
  function fmtIn(v) { return window.BPRoom ? BPRoom.fmtIn(v) : Math.round(v) + ' in'; }
  function fmtDiag(v) { return window.BPRoom ? BPRoom.fmtDiag(v) : Math.round(v) + '\u2033'; }

  var G = {
    step: 0, furthest: 0, active: false,
    screenHave: null, pjHave: null, pjMode: 'list',
    spkDraw: null, screenAnswered: false
  };

  /* ---------- Write-through helpers ---------- */
  function setRange(id, v) {
    var el = $(id);
    if (!el) return;
    el.value = v;
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  }
  function markChip(wrapId, attr, val) {
    var wrap = $(wrapId);
    if (!wrap) return;
    wrap.querySelectorAll('.calc__chip').forEach(function (c) {
      c.classList.toggle('chosen', c.getAttribute(attr) === String(val));
    });
  }
  function chipVal(wrapId, attr) {
    var wrap = $(wrapId);
    if (!wrap) return null;
    var c = wrap.querySelector('.calc__chip.chosen');
    return c ? c.getAttribute(attr) : null;
  }
  function singleChips(wrapId, attr, cb) {
    var wrap = $(wrapId);
    if (!wrap) return;
    wrap.addEventListener('click', function (e) {
      var b = e.target.closest('.calc__chip');
      if (!b) return;
      markChip(wrapId, attr, b.getAttribute(attr));
      cb(b.getAttribute(attr));
    });
  }

  /* ---------- Step 1: room + environment ---------- */
  function ftIn(prefix, manualId) {
    var ft = parseFloat($(prefix + '-ft').value, 10) || 0;
    var inch = parseFloat($(prefix + '-in').value, 10) || 0;
    var el = $(manualId);
    var total = Math.round((ft + inch / 12) * 2) / 2;
    setRange(manualId, clamp(total, parseFloat(el.min, 10), parseFloat(el.max, 10)));
    maybeReapplyBig();
  }
  function splitFt(prefix, v) {
    var ft = Math.floor(v), inch = Math.round((v - ft) * 12);
    if (inch === 12) { ft += 1; inch = 0; }
    $(prefix + '-ft').value = ft;
    $(prefix + '-in').value = inch;
  }
  [['rp-g-roomlen', 'rp-roomlen'], ['rp-g-roomwid', 'rp-roomwid'], ['rp-g-ceil', 'rp-ceil']].forEach(function (pair) {
    $(pair[0] + '-ft').addEventListener('input', function () { ftIn(pair[0], pair[1]); });
    $(pair[0] + '-in').addEventListener('input', function () { ftIn(pair[0], pair[1]); });
  });
  /* Room-size presets: one tap fills all three measurements, so nobody
     has to type a number to get a plan. Exact measurements stay one tap
     away, pre-filled from whichever preset was picked last. */
  var ROOM_PRESETS = {
    small: [12, 10, 8], medium: [18, 13, 9],
    large: [20, 14, 9], xl: [24, 16, 10]
  };
  function applyRoomPreset(key) {
    var p = ROOM_PRESETS[key];
    $('rp-g-exact').hidden = !!p;
    if (!p) return;
    [['rp-g-roomlen', 'rp-roomlen', p[0]], ['rp-g-roomwid', 'rp-roomwid', p[1]], ['rp-g-ceil', 'rp-ceil', p[2]]].forEach(function (t) {
      splitFt(t[0], t[2]);
      ftIn(t[0], t[1]);
    });
  }
  singleChips('rp-g-roomsize', 'data-size', applyRoomPreset);

  singleChips('rp-g-env', 'data-env', function (v) {
    BP.setEnv(v);
    syncGuided();
  });

  /* ---------- Step 2: equipment inventory ---------- */
  $('rp-g-inv').addEventListener('click', function (e) {
    var b = e.target.closest('.calc__chip');
    if (!b) return;
    var v = b.getAttribute('data-inv');
    if (v === 'none') {
      $('rp-g-inv').querySelectorAll('.calc__chip').forEach(function (c) {
        c.classList.toggle('chosen', c === b);
      });
    } else {
      b.classList.toggle('chosen');
      var noneChip = $('rp-g-inv').querySelector('[data-inv="none"]');
      if (noneChip) noneChip.classList.remove('chosen');
    }
    var owned = [];
    $('rp-g-inv').querySelectorAll('.calc__chip.chosen').forEach(function (c) {
      var k = c.getAttribute('data-inv');
      if (k !== 'none') owned.push(k);
    });
    BP.setInventory(owned);
    /* Until the user has moved past this step, the inventory pre-answers
       the screen and projector branch questions. */
    if (G.furthest <= 2) {
      G.screenHave = owned.indexOf('screen') !== -1 ? 'yes' : 'no';
      G.pjHave = owned.indexOf('projector') !== -1 ? 'yes' : 'no';
      refreshScreenBranch();
      refreshPjBranch();
    }
  });

  /* ---------- Step 3: screen ---------- */
  function autoDiag() {
    var g = BP.geom();
    var wf = window.BPRoom ? BPRoom.widthFactor(S.aspect) : 0.8716;
    var hf = Math.sqrt(Math.max(0.05, 1 - wf * wf));
    var byWidth = (g.roomW - 1) * 12 / wf;
    var byHeight = (g.ceil * 12 - g.screenBottom - 6) / hf;
    return clamp(Math.floor(Math.min(byWidth, byHeight)), 60, 180);
  }
  function refreshBigNote(apply) {
    var big = chipVal('rp-g-screen-big', 'data-v') !== 'no';
    $('rp-g-diag-wrap').hidden = big;
    if (!big) return;
    var d = autoDiag();
    var wf = window.BPRoom ? BPRoom.widthFactor(S.aspect) : 0.8716;
    $('rp-g-big-note').textContent = 'Biggest that fits this room: a ' + d + '\u2033 screen (' +
      f1(d * wf / 12) + ' ft wide), leaving room at the sides and under the ceiling.';
    if (apply) setRange('rp-diag', d);
  }
  function maybeReapplyBig() {
    if (G.active && G.screenAnswered && G.screenHave !== 'yes' &&
        chipVal('rp-g-screen-big', 'data-v') !== 'no') {
      setRange('rp-diag', autoDiag());
    }
  }
  function refreshScreenBranch() {
    markChip('rp-g-screen-have', 'data-v', G.screenHave || 'no');
    $('rp-g-screen-yes').hidden = G.screenHave !== 'yes';
    $('rp-g-screen-no').hidden = G.screenHave === 'yes';
    if (G.screenHave !== 'yes') refreshBigNote(false);
  }
  singleChips('rp-g-screen-have', 'data-v', function (v) {
    G.screenHave = v;
    G.screenAnswered = true;
    refreshScreenBranch();
    if (v !== 'yes') refreshBigNote(true);
  });
  singleChips('rp-g-screen-big', 'data-v', function () {
    G.screenAnswered = true;
    refreshBigNote(true);
  });
  $('rp-g-diag').addEventListener('input', function () {
    var v = parseFloat(this.value, 10);
    if (isFinite(v)) setRange('rp-diag', clamp(v, 60, 180));
  });
  $('rp-g-diag-slider').addEventListener('input', function () {
    setRange('rp-diag', this.value);
    $('rp-g-diag-slider-val').textContent = fmtDiag(parseFloat(this.value, 10));
  });
  $('rp-g-gain').addEventListener('input', function () {
    setRange('rp-gain', this.value);
    $('rp-g-gain-val').textContent = f1(parseFloat(this.value, 10));
  });

  /* Owned-screen size as tappable chips; the typed box stays for
     sizes that are not on the list. */
  singleChips('rp-g-diag-chips', 'data-d', function (v) {
    G.screenAnswered = true;
    $('rp-g-diag-other').hidden = v !== 'other';
    if (v !== 'other') setRange('rp-diag', parseFloat(v, 10));
  });
  /* Screen gain in plain language: surface chips instead of a number. */
  singleChips('rp-g-gain-chips', 'data-g', function (v) {
    setRange('rp-g-gain', parseFloat(v, 10));
  });

  /* ---------- Step 4: projector ---------- */
  function refreshPjBranch() {
    markChip('rp-g-pj-have', 'data-v', G.pjHave || 'no');
    markChip('rp-g-pj-mode', 'data-v', G.pjMode);
    var own = G.pjHave === 'yes';
    $('rp-g-pj-how').hidden = own;
    var useList = own || G.pjMode === 'list';
    $('rp-g-pj-list').hidden = !useList;
    $('rp-g-pj-pick').hidden = own || G.pjMode !== 'pick';
    $('rp-g-ratio').hidden = own || G.pjMode !== 'ratio';
    if (!own && G.pjMode === 'pick') renderPickList();
  }

  /* "Let the calculator pick for me": the shared fitting-models
     ranking, listed right in the step. Tapping one selects it and
     drops the user back on the name path with the model filled in. */
  function renderPickList() {
    var fits = fittingModels(BP.geom());
    BP.S.bandEntry = fits.length ? fits[0].e : null;
    if (BP.S.bandEntry) BP.render();
    var list = $('rp-g-pick-list');
    list.innerHTML = '';
    if (!fits.length) {
      $('rp-g-pick-note').textContent = 'No model in the database fits this room and screen. A smaller screen widens the choice \u2014 or type the name of a model you have in mind.';
      return;
    }
    $('rp-g-pick-note').textContent = '';
    fits.forEach(function (m) {
      var btn = document.createElement('button');
      btn.type = 'button';
      var brand = document.createElement('span');
      brand.className = 'calc__suggest-brand';
      brand.textContent = m.e.b;
      btn.appendChild(brand);
      btn.appendChild(document.createTextNode(
        m.e.m + ' \u00B7 throw ' + BP.ratioLabel(m.tr) + ', mounts ' + f1(m.lo) + '\u2013' + f1(m.hi) +
        ' ft for your screen, ' + m.e.lm.toLocaleString('en-US') + ' lumens'
      ));
      btn.addEventListener('click', function () {
        BP.setEntry(m.e, true);
        G.pjMode = 'list';
        refreshPjBranch();
        syncGuided();
      });
      list.appendChild(btn);
    });
  }
  singleChips('rp-g-pj-have', 'data-v', function (v) { G.pjHave = v; refreshPjBranch(); });
  singleChips('rp-g-pj-mode', 'data-v', function (v) { G.pjMode = v; refreshPjBranch(); });

  var gModel = $('rp-g-model'), gSuggest = $('rp-g-suggest'), gSelected = $('rp-g-selected');
  gModel.addEventListener('input', function () {
    var q = gModel.value.trim().toLowerCase();
    if (q.length < 2) { gSuggest.hidden = true; gSuggest.innerHTML = ''; return; }
    var matches = BP.THROW.filter(function (x) {
      return BP.displayName(x).toLowerCase().indexOf(q) !== -1;
    }).slice(0, 20);
    gSuggest.innerHTML = '';
    matches.forEach(function (x) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'option');
      var brand = document.createElement('span');
      brand.className = 'calc__suggest-brand';
      brand.textContent = x.b;
      btn.appendChild(brand);
      btn.appendChild(document.createTextNode(x.m + ' \u00B7 ' + BP.ratioLabel(BP.throwRange(x))));
      btn.addEventListener('click', function () {
        BP.setEntry(x, true);
        gSuggest.hidden = true;
        gSuggest.innerHTML = '';
        gModel.setAttribute('aria-expanded', 'false');
        syncGuided();
      });
      gSuggest.appendChild(btn);
    });
    gSuggest.hidden = !matches.length;
    gModel.setAttribute('aria-expanded', matches.length ? 'true' : 'false');
  });
  gModel.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') gSuggest.hidden = true; });
  document.addEventListener('click', function (ev) {
    if (!gSuggest.hidden && !gSuggest.contains(ev.target) && ev.target !== gModel) gSuggest.hidden = true;
  });

  function applyRatio() {
    var a = parseFloat($('rp-g-trmin').value, 10);
    var b = parseFloat($('rp-g-trmax').value, 10);
    if (!(a > 0) || !(b >= a)) return;
    var lm = parseFloat($('rp-g-lumens').value, 10);
    BP.setEntry({
      b: 'Manual throw ratio', m: a + '\u2013' + b + ':1',
      t: [a, b], lm: (isFinite(lm) && lm > 0) ? lm : null
    }, true);
    syncGuided();
  }
  ['rp-g-trmin', 'rp-g-trmax', 'rp-g-lumens'].forEach(function (id) {
    $(id).addEventListener('input', applyRatio);
  });
  $('rp-g-mount').addEventListener('input', function () {
    setRange('rp-mount', this.value);
    $('rp-g-mount-val').textContent = fmtDist(parseFloat(this.value, 10));
    $('rp-g-mount-note').textContent = $('rp-mount-note').textContent;
  });

  /* ---------- Step 5: speakers ---------- */
  var COUNT_MAP = { '2': 'none', '3': 'none', '5': '5.1', '7': '7.1', '5a': '5.1.4', '7a': '7.1.4', 'unsure': '5.1' };
  var COUNT_REV = { '5.1': '5', '7.1': '7', '5.1.4': '5a', '7.1.4': '7a' };
  var COUNT_NOTES = {
    '2': 'A stereo pair is just the front left and right \u2014 there is no surround layout to draw, so the plan skips speaker positions.',
    '3': 'Three speakers is a front trio (left, center, right) \u2014 no surrounds to place, so the plan skips the speaker drawing.',
    '5': '', '7': '', '5a': '', '7a': '',
    'unsure': 'Not sure defaults to 5.1 \u2014 the most common home theater layout.'
  };
  singleChips('rp-g-spk-draw', 'data-v', function (v) {
    G.spkDraw = v;
    $('rp-g-spk-body').hidden = v !== 'yes';
    if (v === 'no') BP.setLayout('none');
    else if (S.layout === 'none') {
      BP.setLayout('5.1');
      markChip('rp-g-layout', 'data-layout', '5.1');
      markChip('rp-g-spk-count', 'data-v', '5');
    }
  });
  singleChips('rp-g-spk-count', 'data-v', function (v) {
    BP.setLayout(COUNT_MAP[v]);
    markChip('rp-g-layout', 'data-layout', COUNT_MAP[v]);
    $('rp-g-spk-note').textContent = COUNT_NOTES[v] || '';
  });
  singleChips('rp-g-layout', 'data-layout', function (v) {
    BP.setLayout(v);
    if (COUNT_REV[v]) markChip('rp-g-spk-count', 'data-v', COUNT_REV[v]);
    $('rp-g-spk-note').textContent = '';
  });
  singleChips('rp-g-spk-type', 'data-v', function (v) { BP.setSpkType(v); });
  singleChips('rp-g-wiring', 'data-v', function (v) { BP.setWiring(v); });

  /* ---------- Step 6: seating ---------- */
  $('rp-g-seat').addEventListener('input', function () {
    setRange('rp-seat', this.value);
    $('rp-g-seat-val').textContent = fmtDist(parseFloat(this.value, 10));
  });
  singleChips('rp-g-rows', 'data-v', function (v) {
    BP.setRows(v === 'yes' ? 2 : 1);
    $('rp-g-row2').hidden = v !== 'yes';
  });
  $('rp-g-dist2').addEventListener('input', function () {
    setRange('rp-dist2', this.value);
    $('rp-g-dist2-val').textContent = fmtDist(parseFloat(this.value, 10));
  });
  $('rp-g-riser').addEventListener('input', function () {
    setRange('rp-riser', this.value);
    $('rp-g-riser-val').textContent = fmtIn(parseFloat(this.value, 10));
  });

  /* ---------- Step 7: acoustics ---------- */
  singleChips('rp-g-acou', 'data-v', function (v) {
    BP.setLayer('acoustics', v === 'yes');
  });

  /* ---------- Sync guided controls from planner state ---------- */
  function syncGuided() {
    var g = BP.geom();
    splitFt('rp-g-roomlen', g.roomL);
    splitFt('rp-g-roomwid', g.roomW);
    splitFt('rp-g-ceil', g.ceil);
    markChip('rp-g-env', 'data-env', S.env);
    $('rp-g-env-note').textContent = (BP.ENVS[S.env] || BP.ENVS.dedicated).blurb;

    $('rp-g-inv').querySelectorAll('.calc__chip').forEach(function (c) {
      var v = c.getAttribute('data-inv');
      c.classList.toggle('chosen', v === 'none' ? S.inventory.length === 0 : S.inventory.indexOf(v) !== -1);
    });
    if (G.screenHave === null) G.screenHave = S.inventory.indexOf('screen') !== -1 ? 'yes' : 'no';
    if (G.pjHave === null) G.pjHave = S.inventory.indexOf('projector') !== -1 ? 'yes' : 'no';
    refreshScreenBranch();
    refreshPjBranch();

    $('rp-g-diag').value = Math.round(g.diag);
    $('rp-g-diag-slider').value = g.diag;
    $('rp-g-diag-slider-val').textContent = fmtDiag(g.diag);
    $('rp-g-gain').value = g.gain;
    $('rp-g-gain-val').textContent = f1(g.gain);
    markChip('rp-g-diag-chips', 'data-d', Math.round(g.diag));
    markChip('rp-g-gain-chips', 'data-g', g.gain);

    if (S.entry) {
      gModel.value = BP.displayName(S.entry);
      var tr = BP.throwRange(S.entry);
      var line = BP.displayName(S.entry) + ' \u00B7 throw ' + BP.ratioLabel(tr);
      if (S.entry.lm) line += ' \u00B7 ' + S.entry.lm.toLocaleString('en-US') + ' lumens';
      gSelected.textContent = line;
      gSelected.hidden = false;
    } else {
      gSelected.hidden = true;
    }
    /* The guided mount slider shares the room cap: its max is the room
       length, same as the manual slider it writes through to. */
    var gMount = $('rp-g-mount');
    var mCap = Math.min(30, g.roomL);
    if (parseFloat(gMount.max, 10) !== mCap) gMount.max = mCap;
    gMount.value = g.mount;
    $('rp-g-mount-val').textContent = fmtDist(g.mount);
    $('rp-g-mount-note').textContent = $('rp-mount-note').textContent;
    var mEnds = $('rp-g-mount-ends');
    if (mEnds && mEnds.lastElementChild) mEnds.lastElementChild.textContent = f1(mCap) + ' ft';

    var draw = G.spkDraw !== null ? G.spkDraw === 'yes' : S.layout !== 'none';
    markChip('rp-g-spk-draw', 'data-v', draw ? 'yes' : 'no');
    $('rp-g-spk-body').hidden = !draw;
    markChip('rp-g-layout', 'data-layout', S.layout);
    if (COUNT_REV[S.layout]) markChip('rp-g-spk-count', 'data-v', COUNT_REV[S.layout]);
    markChip('rp-g-spk-type', 'data-v', S.spkType);
    markChip('rp-g-wiring', 'data-v', S.wiring);
    $('rp-g-spk-env-note').textContent = (BP.ENVS[S.env] || BP.ENVS.dedicated).spkNote || '';

    $('rp-g-seat').value = g.seat;
    $('rp-g-seat-val').textContent = fmtDist(g.seat);
    markChip('rp-g-rows', 'data-v', S.rows === 2 ? 'yes' : 'no');
    $('rp-g-row2').hidden = S.rows !== 2;
    $('rp-g-dist2').value = g.dist2;
    $('rp-g-dist2-val').textContent = fmtDist(g.dist2);
    $('rp-g-riser').value = g.riser;
    $('rp-g-riser-val').textContent = fmtIn(g.riser);
    markChip('rp-g-acou', 'data-v', S.layers.acoustics ? 'yes' : 'no');
  }

  /* ---------- Step 8: Your plan ---------- */
  function owns(k) { return S.inventory.indexOf(k) !== -1; }

  /* The fitting-models ranking lives in js/room-planner.js
     (BP.fittingModels) so the guided results, the guided pick-for-me
     list, and the manual pick-for-me list always agree. */
  function fittingModels(g) { return BP.fittingModels(g); }

  function renderPlan() {
    var g = BP.geom();
    var env = BP.ENVS[S.env] || BP.ENVS.dedicated;
    var sum = [];
    sum.push('<li><strong>Room:</strong> ' + f1(g.roomL) + ' ft \u00D7 ' + f1(g.roomW) + ' ft, ' + f1(g.ceil) + ' ft ceiling \u00B7 ' + esc(env.label) + '</li>');
    sum.push('<li><strong>Screen:</strong> ' + Math.round(g.diag) + '\u2033 ' + g.aspect + ', gain ' + f1(g.gain) + '</li>');
    if (S.entry && g.tWin) {
      sum.push('<li><strong>Projector:</strong> ' + esc(BP.displayName(S.entry)) + ' \u00B7 mount ' + f1(g.mount) + ' ft (window ' + f1(g.tWin.lo) + '\u2013' + f1(g.tWin.hi) + ' ft)' +
        (g.cantFit ? ' \u2014 <strong>can\u2019t fill your screen in a room this size</strong> (needs at least ' + f1(g.tWin.lo) + ' ft, room is ' + f1(g.roomL) + ' ft deep)' : '') + '</li>');
    } else if (S.entry) {
      sum.push('<li><strong>Projector:</strong> ' + esc(BP.displayName(S.entry)) + '</li>');
    } else {
      sum.push('<li><strong>Projector:</strong> not selected yet</li>');
    }
    if (g.fl) sum.push('<li><strong>Brightness:</strong> about ' + Math.round(g.fl) + ' foot-lamberts</li>');
    sum.push('<li><strong>Main seat:</strong> ' + f1(g.seat) + ' ft' + (S.rows === 2 ? ' \u00B7 row 2 at ' + f1(g.dist2) + ' ft on a ' + Math.round(g.riser) + ' in riser' : '') + '</li>');
    sum.push('<li><strong>Speakers:</strong> ' + (S.layout === 'none' ? 'no layout drawn' : S.layout + ' \u00B7 ' + BP.SPK_TYPE_LABELS[S.spkType] + ' \u00B7 ' + BP.WIRING_LABELS[S.wiring]) + '</li>');
    $('rp-g-summary').innerHTML = sum.join('');

    var need = [];
    function L(html) { need.push('<li>' + html + '</li>'); }
    if (!owns('projector')) {
      if (S.entry && g.tWin && g.cantFit) {
        L('<strong>Projector</strong> \u2014 the ' + esc(BP.displayName(S.entry)) + ' you picked can\u2019t fill your screen in a room this size: it needs at least ' + f1(g.tWin.lo) + ' ft of throw and the room is ' + f1(g.roomL) + ' ft deep. The projectors listed below fit this room instead. <a href="compare.html">Compare projectors</a> \u00B7 <a href="current-deals.html">Current Deals</a> \u00B7 <a href="classifieds.html">Classifieds</a>');
      } else if (S.entry && g.tWin) {
        L('<strong>Projector</strong> \u2014 ' + esc(BP.displayName(S.entry)) + ' fits this room at ' + f1(g.tWin.lo) + '\u2013' + f1(g.tWin.hi) + ' ft from the screen. <a href="compare.html">Compare projectors</a> \u00B7 <a href="current-deals.html">Current Deals</a> \u00B7 <a href="classifieds.html">Classifieds</a>');
      } else {
        L('<strong>Projector</strong> \u2014 sized for a ' + Math.round(g.diag) + '\u2033 screen in this room. <a href="compare.html">Compare projectors</a> \u00B7 <a href="current-deals.html">Current Deals</a> \u00B7 <a href="classifieds.html">Classifieds</a>');
      }
    }
    if (!owns('screen')) {
      if (S.env === 'backyard') L('<strong>Portable screen</strong> \u2014 ' + Math.round(g.diag) + '\u2033, something that sets up fast and packs away. <a href="projector-screens.html">Screen guide</a>');
      else if (S.env === 'golf') L('<strong>Impact screen</strong> \u2014 ' + Math.round(g.diag) + '\u2033, built to take ball strikes. <a href="projector-screens.html">Screen guide</a>');
      else L('<strong>Screen</strong> \u2014 ' + Math.round(g.diag) + '\u2033 ' + g.aspect + ', gain ' + f1(g.gain) + '. <a href="projector-screens.html">Screen guide</a>');
    } else if (S.env === 'backyard') {
      L('<strong>Portable screen</strong> \u2014 a fixed indoor screen does not travel; a portable ' + Math.round(g.diag) + '\u2033 is the outdoor pick. <a href="projector-screens.html">Screen guide</a>');
    } else if (S.env === 'golf') {
      L('<strong>Impact screen</strong> \u2014 a regular screen will not take ball strikes; a ' + Math.round(g.diag) + '\u2033 impact screen will. <a href="projector-screens.html">Screen guide</a>');
    }
    if (S.mountStyle === 'ceiling' && S.entry) {
      L('<strong>Ceiling mount</strong> \u2014 the projector sits ' + f1(g.mount) + ' ft from the screen. <a href="current-deals.html">Current Deals</a>');
    }
    if (S.layout !== 'none' && !owns('receiver')) {
      L('<strong>AV receiver</strong> \u2014 to run a ' + S.layout + ' system. <a href="current-deals.html">Current Deals</a>');
    }
    if (S.layout !== 'none' && !owns('speakers')) {
      L('<strong>Speakers</strong> \u2014 a ' + S.layout + ' set (' + BP.SPK_TYPE_LABELS[S.spkType].toLowerCase() + '). <a href="current-deals.html">Current Deals</a>');
    }
    if (S.layout !== 'none' && !owns('subwoofer')) {
      L('<strong>Subwoofer</strong> \u2014 the .1 in your ' + S.layout + '. <a href="current-deals.html">Current Deals</a>');
    }
    if ((S.env === 'backyard' || S.env === 'golf') && S.layout === 'none' && !owns('speakers')) {
      L('<strong>Portable speaker or soundbar</strong> \u2014 the typical pick for this setup. <a href="current-deals.html">Current Deals</a>');
    }
    if (!owns('streamer')) {
      L('<strong>Streaming device</strong> \u2014 Fire TV, Apple TV, or similar, unless your projector has the apps built in. <a href="current-deals.html">Current Deals</a>');
    }
    $('rp-g-need').innerHTML = need.length ? need.join('') : '<li>You already own everything in this plan.</li>';

    var fw = $('rp-g-fitwrap');
    if (!owns('projector')) {
      var fits = fittingModels(g);
      fw.hidden = !fits.length;
      $('rp-g-fit').innerHTML = fits.map(function (m) {
        var page = BRAND_PAGES[m.e.b];
        var link = page
          ? '<a href="' + page + '">' + esc(m.e.b) + ' projectors</a>'
          : '<a href="compare.html">Compare</a>';
        return '<li><strong>' + esc(BP.displayName(m.e)) + '</strong> \u2014 throw ' + BP.ratioLabel(m.tr) +
          ', mounts ' + f1(m.lo) + '\u2013' + f1(m.hi) + ' ft for your screen, ' +
          m.e.lm.toLocaleString('en-US') + ' lumens. ' + link + '</li>';
      }).join('');
    } else {
      fw.hidden = true;
    }
  }

  /* ---------- Plan-step diagrams ----------
     The room views (top + side SVGs) live in the manual flow below the
     guided panel, where the guided-mode CSS hides them along with the
     rest of the manual sections. On the plan step the whole views
     section moves into the results view (same nodes, one source of
     truth for the SVGs) and moves back home when the user leaves the
     step or switches to manual. */
  var viewsSec = $('rp-views-sec');
  var viewsHome = viewsSec ? viewsSec.parentNode : null;
  var viewsNext = viewsSec ? viewsSec.nextSibling : null;
  var viewsSlot = $('rp-g-views-slot');
  function placeViews(inPlan) {
    if (!viewsSec || !viewsHome || !viewsSlot) return;
    if (inPlan) {
      if (viewsSec.parentNode !== viewsSlot) viewsSlot.appendChild(viewsSec);
      viewsSec.classList.remove('rp-manual-sec');
    } else {
      if (viewsSec.parentNode !== viewsHome) viewsHome.insertBefore(viewsSec, viewsNext);
      viewsSec.classList.add('rp-manual-sec');
    }
  }

  /* ---------- Stepper + mode switch ---------- */
  var steps = Array.prototype.slice.call(tool.querySelectorAll('.rp-g-step'));
  var QSTEPS = steps.length - 2; /* first step is the start card, last is the plan */

  function showStep(i) {
    G.step = clamp(i, 0, steps.length - 1);
    G.furthest = Math.max(G.furthest, G.step);
    steps.forEach(function (s, j) { s.hidden = j !== G.step; });
    var isPlan = G.step === steps.length - 1;
    var isStart = G.step === 0;
    placeViews(isPlan);
    $('rp-g-progress').hidden = isStart;
    $('rp-g-bar').hidden = isStart;
    $('rp-g-progress').textContent = isPlan ? 'Your plan' : 'Step ' + G.step + ' of ' + QSTEPS;
    $('rp-g-bar-fill').style.width = (isPlan ? 100 : (G.step / QSTEPS) * 100) + '%';
    $('rp-g-back').style.visibility = G.step === 0 ? 'hidden' : 'visible';
    $('rp-g-next').hidden = isPlan || isStart;
    $('rp-g-next').textContent = G.step === QSTEPS ? 'See your plan' : 'Next';
    syncGuided();
    if (isPlan) renderPlan();
  }
  $('rp-g-next').addEventListener('click', function () {
    if (G.step === 3) { /* leaving the screen step: apply the biggest-fit choice */
      G.screenAnswered = true;
      if (G.screenHave !== 'yes') refreshBigNote(true);
    }
    showStep(G.step + 1);
  });
  $('rp-g-back').addEventListener('click', function () { showStep(G.step - 1); });

  function setMode(guided) {
    G.active = guided;
    /* Manual mode shows the planner in its home layout: put the views
       section back before the hiding class comes off. Entering guided
       mode is covered by showStep, which places the views for the
       current step. */
    if (!guided) placeViews(false);
    tool.classList.toggle('rp-guided-on', guided);
    $('rp-mode-guided').classList.toggle('chosen', guided);
    $('rp-mode-manual').classList.toggle('chosen', !guided);
    if (guided) showStep(G.step);
  }
  /* ---------- Start card: the two paths, like the app ---------- */
  $('rp-path-looking').addEventListener('click', function () {
    G.pjHave = 'no';
    G.pjMode = 'pick';
    refreshPjBranch();
    showStep(1);
  });
  $('rp-path-have').addEventListener('click', function () {
    G.pjHave = 'yes';
    refreshPjBranch();
    showStep(1);
  });
  $('rp-path-golf').addEventListener('click', function () {
    BP.setEnv('golf');
    G.pjHave = 'no';
    G.pjMode = 'pick';
    refreshPjBranch();
    syncGuided();
    showStep(1);
  });
  $('rp-path-demo').addEventListener('click', function () {
    BP.setEnv('living');
    applyRoomPreset('medium');
    G.screenHave = 'no';
    G.screenAnswered = true;
    refreshScreenBranch();
    refreshBigNote(true);
    G.pjHave = 'no';
    G.pjMode = 'pick';
    refreshPjBranch();
    syncGuided();
    showStep(steps.length - 1);
  });

  $('rp-mode-guided').addEventListener('click', function () { setMode(true); });
  $('rp-mode-manual').addEventListener('click', function () { setMode(false); });
  $('rp-g-tomanual').addEventListener('click', function () { setMode(false); });
  $('rp-g-print').addEventListener('click', function () { $('rp-print').click(); });

  /* A shared link (#bp=) already carries a finished plan: land on the
     manual planner with it, not on question 1. */
  var startGuided = (window.location.hash || '').indexOf('#bp=') !== 0;
  if (startGuided) showStep(0);
  setMode(startGuided);
})();
