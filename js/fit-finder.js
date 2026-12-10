/* "Projectors that fit your throw distance" (distance-guide.html).
   The reverse of the throw calculator: the visitor fixes the screen size
   and the throw distance they actually have, and this lists every model
   in js/throw-data.js whose throw ratio range covers that spot.

   The database carries no prices (fields are brand, model, throw range,
   lumens, lens shift, lens options), so there is deliberately no price
   filter; the section points readers at Current Deals and the Classifieds
   for pricing instead. */
(function () {
  'use strict';

  var screenEl = document.getElementById('fit2-screen');
  if (!screenEl) return;
  var screenVal = document.getElementById('fit2-screen-val');
  var throwEl = document.getElementById('fit2-throw');
  var throwVal = document.getElementById('fit2-throw-val');
  var brandEl = document.getElementById('fit2-brand');
  var sortEl = document.getElementById('fit2-sort');
  var resultsEl = document.getElementById('fit2-results');
  var totalEl = document.getElementById('fit2-count-total');

  var THROW = window.THROW_DATA || [];
  var CAP = 20;

  if (totalEl) totalEl.textContent = THROW.length.toLocaleString('en-US');

  /* Brand filter, built from the database. */
  if (brandEl) {
    var brands = {};
    THROW.forEach(function (x) { brands[x.b] = true; });
    Object.keys(brands).sort().forEach(function (b) {
      var o = document.createElement('option');
      o.value = b; o.textContent = b;
      brandEl.appendChild(o);
    });
  }

  function throwRange(x) {
    if (x.l && x.l.length) {
      var mn = Infinity, mx = -Infinity;
      x.l.forEach(function (L) { if (L[1] < mn) mn = L[1]; if (L[2] > mx) mx = L[2]; });
      return { tmin: mn, tmax: mx, lenses: true };
    }
    return { tmin: x.t[0], tmax: x.t[1], lenses: false };
  }

  function fmtFt(ft) {
    if (window.BPRoom && BPRoom.get().units === 'm') {
      return (ft * 0.3048).toFixed(2).replace(/\.?0+$/, '') + ' m';
    }
    return (Math.round(ft * 10) / 10) + ' ft';
  }
  function fmt(n, d) {
    return Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function render() {
    var diag = parseFloat(screenEl.value, 10);
    var distFt = parseFloat(throwEl.value, 10);
    var aspect = window.BPRoom ? BPRoom.get().aspect : '16:9';
    var wf = window.BPRoom ? BPRoom.widthFactor(aspect) : 0.8716;
    var wIn = diag * wf;

    screenVal.textContent = window.BPRoom ? BPRoom.fmtDiag(diag) + ' (' + aspect + ')' : diag + '\u2033';
    throwVal.textContent = fmtFt(distFt);

    if (window.BPRoom) BPRoom.set({ diag: diag, throwFt: distFt });

    var brand = brandEl ? brandEl.value : 'all';
    var rows = [];
    THROW.forEach(function (x) {
      if (brand !== 'all' && x.b !== brand) return;
      var r = throwRange(x);
      if (!(r.tmin > 0) || !(r.tmax >= r.tmin)) return;
      var near = wIn * r.tmin / 12, far = wIn * r.tmax / 12;
      if (distFt < near - 0.02 || distFt > far + 0.02) return;
      rows.push({ x: x, r: r, near: near, far: far, flex: far - near });
    });

    var sort = sortEl ? sortEl.value : 'brand';
    rows.sort(function (a, b) {
      if (sort === 'zoom' && b.flex !== a.flex) return b.flex - a.flex;
      if (sort === 'lumens') {
        var bl = b.x.lm || -1, al = a.x.lm || -1;
        if (bl !== al) return bl - al;
      }
      return (a.x.b + ' ' + a.x.m).localeCompare(b.x.b + ' ' + b.x.m);
    });

    if (!rows.length) {
      resultsEl.innerHTML = '<p class="calc__hint">No models in the database can throw a ' +
        Math.round(diag) + '&Prime; (' + esc(aspect) + ') picture from ' + fmtFt(distFt) +
        (brand !== 'all' ? ' from ' + esc(brand) : '') +
        '. Try a different distance, a smaller screen, or clear the brand filter.</p>';
      return;
    }

    var shown = rows.slice(0, CAP);
    var html = '<p class="calc__hint">' + rows.length.toLocaleString('en-US') +
      ' projector' + (rows.length === 1 ? '' : 's') + ' fit a ' + Math.round(diag) + '&Prime; (' +
      esc(aspect) + ') picture from ' + fmtFt(distFt) +
      (rows.length > CAP ? ' \u2014 showing the first ' + CAP : '') + '.</p>';
    html += shown.map(function (r) {
      var name = r.x.b + ' ' + r.x.m;
      var throwTxt = 'needs ' + fmtFt(r.near) + (r.r.tmax !== r.r.tmin ? ' \u2013 ' + fmtFt(r.far) : '') +
        ' of throw for this screen';
      if (r.r.lenses) throwTxt += ' (across its lens options)';
      var lmTxt = r.x.lm ? ' \u00B7 ' + fmt(r.x.lm, 0) + ' lumens' : '';
      return '<div class="calc__fititem">' +
        '<span class="calc__fititem-name">' + esc(name) + '</span>' +
        '<span class="calc__fititem-throw">' + throwTxt + lmTxt + '</span>' +
        '<span class="calc__verdict v-ok">Fits</span>' +
        '</div>';
    }).join('');
    resultsEl.innerHTML = html;
  }

  [screenEl, throwEl].forEach(function (el) { el.addEventListener('input', render); });
  if (brandEl) brandEl.addEventListener('change', render);
  if (sortEl) sortEl.addEventListener('change', render);

  /* Start from the shared setup, and stay in step when the throw
     calculator above changes the screen size or aspect. */
  if (window.BPRoom) {
    var st = BPRoom.get();
    screenEl.value = st.diag;
    throwEl.value = st.throwFt;
    BPRoom.onChange(function (s) {
      if (parseFloat(screenEl.value, 10) !== s.diag) screenEl.value = s.diag;
      if (parseFloat(throwEl.value, 10) !== s.throwFt) throwEl.value = s.throwFt;
      render();
    });
  }

  render();
})();
