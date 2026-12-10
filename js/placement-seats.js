/* Placement calculator, step 5: seating standards + second row sightline.
   Reads the picture size and screen bottom height from the placement
   tool's own sliders (#place-size, #place-screenbottom) so it always
   matches the setup above. Standards: SMPTE's 30-degree minimum viewing
   angle and THX's 36-to-40-degree range, computed from the image width
   (16:9, width = diagonal x 0.8716, the same math as the rest of the site).

   Sightline assumptions (stated on the page): a seated viewer's eye is
   about 44 in above the floor they sit on, and the top of a seated head
   is about 48 in. Row 2 clears row 1 when the straight line from row 2's
   eye to the bottom of the screen passes at or above 48 in at row 1's
   distance. */
(function () {
  'use strict';

  var seatEl = document.getElementById('seats-dist');
  if (!seatEl) return;
  var seatVal = document.getElementById('seats-dist-val');
  var angleEl = document.getElementById('seats-angle');
  var barEl = document.getElementById('seats-bar');
  var row2Chips = document.getElementById('seats-row2');
  var row2Controls = document.getElementById('seats-row2-controls');
  var dist2El = document.getElementById('seats-dist2');
  var dist2Val = document.getElementById('seats-dist2-val');
  var riserEl = document.getElementById('seats-riser');
  var riserVal = document.getElementById('seats-riser-val');
  var verdictEl = document.getElementById('seats-verdict');
  var sizeEl = document.getElementById('place-size');
  var bottomEl = document.getElementById('place-screenbottom');

  var EYE = 44, HEAD = 48; /* inches above the viewer's own floor */
  var AXIS_MIN = 4, AXIS_MAX = 30; /* feet, for the range bar */

  var twoRows = false;

  function units() { return (window.BPRoom && BPRoom.get().units === 'm') ? 'm' : 'ft'; }
  function fmtFt(ft) {
    return units() === 'm' ? (ft * 0.3048).toFixed(2).replace(/\.?0+$/, '') + ' m'
                           : (Math.round(ft * 10) / 10) + ' ft';
  }
  function fmtIn(v) {
    return units() === 'm' ? Math.round(v * 2.54) + ' cm' : Math.round(v) + ' in';
  }
  function f1(n) { return (Math.round(n * 10) / 10).toString(); }

  function screenW() {
    var diag = sizeEl ? parseFloat(sizeEl.value, 10) : 100;
    return diag * 0.8716; /* inches, 16:9 */
  }
  function distForAngle(deg) {
    var w = screenW();
    return (w / 2) / Math.tan(deg * Math.PI / 360) / 12; /* feet */
  }
  function angleAt(ft) {
    var w = screenW();
    return 2 * Math.atan((w / 2) / (ft * 12)) * 180 / Math.PI;
  }
  function pct(v) {
    var p = (v - AXIS_MIN) / (AXIS_MAX - AXIS_MIN) * 100;
    return Math.max(0, Math.min(100, p));
  }

  function render() {
    var seatFt = parseFloat(seatEl.value, 10);
    var ang = angleAt(seatFt);
    seatVal.textContent = fmtFt(seatFt);

    var d30 = distForAngle(30), d36 = distForAngle(36), d40 = distForAngle(40);

    var band;
    if (ang >= 40) band = 'That is wider than THX\u2019s 40\u00B0 top end \u2014 very immersive, and some viewers find it tiring for everyday TV.';
    else if (ang >= 36) band = 'That lands inside the THX sweet spot (36\u201340\u00B0).';
    else if (ang >= 30) band = 'That meets SMPTE\u2019s 30\u00B0 minimum, but sits under the THX range \u2014 movies will feel a little less immersive.';
    else band = 'That is under SMPTE\u2019s 30\u00B0 minimum \u2014 from here the picture will feel small. Move the seat closer or go bigger.';
    angleEl.innerHTML = 'Viewing angle from row 1: <strong>' + f1(ang) + '&deg;</strong>. ' + band +
      '<br>SMPTE 30&deg; reaches out to ' + fmtFt(d30) + '. The THX range for this screen is ' +
      fmtFt(d40) + ' to ' + fmtFt(d36) + '.';

    barEl.innerHTML =
      '<div class="bp-rangebar__band bp-rangebar__band--smpte" style="left:0;width:' + pct(d30) + '%"></div>' +
      '<div class="bp-rangebar__band bp-rangebar__band--thx" style="left:' + pct(d40) + '%;width:' + Math.max(0, pct(d36) - pct(d40)) + '%"></div>' +
      '<div class="bp-rangebar__marker" style="left:' + pct(seatFt) + '%"></div>';

    if (window.BPRoom) BPRoom.set({ seatFt: seatFt });
    renderRow2();
  }

  function renderRow2() {
    if (!twoRows || !dist2El || !riserEl) { if (verdictEl) verdictEl.textContent = ''; return; }
    var d1 = parseFloat(seatEl.value, 10) * 12;
    var d2 = parseFloat(dist2El.value, 10) * 12;
    var riser = parseFloat(riserEl.value, 10);
    var bottom = bottomEl ? parseFloat(bottomEl.value, 10) : 24;
    dist2Val.textContent = fmtFt(d2 / 12);
    riserVal.textContent = fmtIn(riser);

    if (!(d2 > d1)) {
      verdictEl.textContent = 'Row 2 has to sit behind row 1 \u2014 move the row 2 distance past ' + fmtFt(d1 / 12) + '.';
      return;
    }
    /* Height of the eye-to-screen-bottom sightline at row 1's distance. */
    var eyeH = riser + EYE;
    var hAtD1 = bottom + (eyeH - bottom) * (d1 / d2);
    var clearance = hAtD1 - HEAD;
    if (clearance >= 0) {
      verdictEl.innerHTML = '<strong>Row 2 sees the whole screen.</strong> The sightline to the bottom of the screen passes ' +
        fmtIn(clearance) + ' above the heads in row 1' + (riser > 0 ? ' with a ' + fmtIn(riser) + ' riser' : ' with no riser at all') + '.';
    } else {
      var need = Math.max(0, (HEAD - bottom) * (d2 / d1) - EYE + bottom);
      verdictEl.innerHTML = '<strong>Row 2 is partly blocked.</strong> The bottom ' + fmtIn(-clearance) +
        ' of the picture hides behind row 1\u2019s heads. A riser of about ' + fmtIn(Math.ceil(need)) +
        ' under row 2 fixes it \u2014 or raise the screen, or move row 2 closer.';
    }
  }

  seatEl.addEventListener('input', render);
  if (sizeEl) sizeEl.addEventListener('input', render);
  if (bottomEl) bottomEl.addEventListener('input', render);
  if (dist2El) dist2El.addEventListener('input', renderRow2);
  if (riserEl) riserEl.addEventListener('input', renderRow2);

  if (row2Chips) {
    row2Chips.addEventListener('click', function (e) {
      var b = e.target.closest('.calc__chip');
      if (!b) return;
      row2Chips.querySelectorAll('.calc__chip').forEach(function (c) { c.classList.remove('chosen'); });
      b.classList.add('chosen');
      twoRows = b.getAttribute('data-rows') === '2';
      if (row2Controls) row2Controls.hidden = !twoRows;
      renderRow2();
    });
  }

  /* Start from the shared setup when one was carried in. */
  if (window.BPRoom && BPRoom.hasIncoming()) {
    var st = BPRoom.incoming();
    if (st.seatFt >= parseFloat(seatEl.min, 10) && st.seatFt <= parseFloat(seatEl.max, 10)) {
      seatEl.value = st.seatFt;
    }
  }
  if (dist2El) dist2El.value = Math.min(parseFloat(dist2El.max, 10), parseFloat(seatEl.value, 10) + 5.5);

  if (window.BPRoom) BPRoom.onChange(function (s) {
    if (Math.abs(s.seatFt - parseFloat(seatEl.value, 10)) > 0.001 &&
        s.seatFt >= parseFloat(seatEl.min, 10) && s.seatFt <= parseFloat(seatEl.max, 10)) {
      seatEl.value = s.seatFt;
    }
    render();
  });

  render();

  window.BPSeats = { refresh: render };
})();
