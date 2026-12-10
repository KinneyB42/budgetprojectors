/* Budget Projectors, calculator glue: shared room state (js/room-state.js),
   the imperial/metric toggle, and Share/PNG export wiring
   (js/tool-export.js) for the tools that do not have their own:
   placement, brightness and the size comparison. The throw calculator
   (distance-guide.html) already has its own units toggle and export;
   here it only gets the shared-state sync.

   Apply rule: a carried-in setup (localStorage or ?rs_* URL params) is
   applied once on load. A tool's own share hash (#calc= on the throw
   calculator, #bp= elsewhere) always wins over the shared state. */
(function () {
  'use strict';
  if (!window.BPRoom) return;

  function $(id) { return document.getElementById(id); }
  function textOf(el) { return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; }
  function fireInput(el) {
    if (!el) return;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /* ---------- Units toggle (placement + brightness pages) ---------- */
  function refreshPageUnits() {
    var u = BPRoom.get().units;
    if (window.BPPlacement) BPPlacement.setUnits(u);
    if (window.BPBrightness) BPBrightness.refresh();
    if (window.BPSeats) BPSeats.refresh();
  }
  document.querySelectorAll('.bp-units').forEach(function (wrap) {
    function syncChips() {
      var u = BPRoom.get().units;
      wrap.querySelectorAll('.calc__chip').forEach(function (c) {
        c.classList.toggle('chosen', c.getAttribute('data-unit') === u);
      });
    }
    wrap.addEventListener('click', function (e) {
      var b = e.target.closest('.calc__chip');
      if (!b) return;
      BPRoom.set({ units: b.getAttribute('data-unit') });
      syncChips();
      refreshPageUnits();
    });
    syncChips();
  });
  var lastUnits = BPRoom.get().units;
  BPRoom.onChange(function (s) {
    if (s.units !== lastUnits) { lastUnits = s.units; refreshPageUnits(); }
  });
  if (document.querySelector('.bp-units')) refreshPageUnits();

  /* Apply the setup as it arrived on the page (snapshot), not the live
     state: the tools' own init code may already have written its
     defaults back into the live state by the time this runs. */
  var stored = BPRoom.hasIncoming() ? BPRoom.incoming() : null;

  /* ---------- Throw calculator (distance-guide.html) ---------- */
  var sizeInput = $('calc-size');
  if (sizeInput) {
    var seatInput = $('calc-seat'), gainInput = $('calc-gain'), modelInput = $('calc-model');

    /* Its own units chips also drive the shared state. */
    document.querySelectorAll('#calc-units .calc__chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        BPRoom.set({ units: chip.getAttribute('data-unit') === 'm' ? 'm' : 'ft' });
      });
    });
    function dgUnit() {
      var c = document.querySelector('#calc-units .calc__chip.chosen');
      return c ? c.getAttribute('data-unit') : 'ft';
    }

    /* Write-back: keep the shared setup in step with this tool. */
    sizeInput.addEventListener('input', function () {
      BPRoom.set({ diag: parseFloat(sizeInput.value, 10) });
    });
    if (seatInput) seatInput.addEventListener('input', function () {
      var v = parseFloat(seatInput.value, 10);
      if (v > 0) BPRoom.set({ seatFt: dgUnit() === 'm' ? v / 0.3048 : v });
    });
    if (gainInput) gainInput.addEventListener('input', function () {
      BPRoom.set({ gain: parseFloat(gainInput.value, 10) });
    });
    document.querySelectorAll('#calc-aspect-std .calc__chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        BPRoom.set({ aspect: chip.getAttribute('data-ar') });
      });
    });
    document.addEventListener('click', function (e) {
      if (e.target.closest && (e.target.closest('#calc-suggest') || e.target.closest('.calc__chip[data-model]'))) {
        setTimeout(function () {
          var v = modelInput ? modelInput.value.trim() : '';
          if (v) BPRoom.set({ model: v });
        }, 0);
      }
    });

    /* Apply the carried-in setup once, unless this page was opened from
       one of its own share links (#calc=), which main.js has applied. */
    if (stored && (window.location.hash || '').indexOf('#calc=') !== 0) {
      sizeInput.value = stored.diag;
      fireInput(sizeInput);
      if (seatInput) {
        seatInput.value = dgUnit() === 'm'
          ? Math.round(stored.seatFt * 0.3048 * 2) / 2
          : stored.seatFt;
        fireInput(seatInput);
      }
      if (gainInput) { gainInput.value = stored.gain; fireInput(gainInput); }
      var arChip = document.querySelector('#calc-aspect-std .calc__chip[data-ar="' + stored.aspect + '"]');
      if (arChip && !arChip.classList.contains('chosen')) arChip.click();
      if (stored.model && window.BPChooseModel && window.THROW_DATA) {
        var found = null;
        window.THROW_DATA.forEach(function (x) {
          if ((x.b + ' ' + x.m) === stored.model) found = x;
        });
        if (found) BPChooseModel(found, null);
      }
    }
  }

  /* ---------- Placement calculator ---------- */
  if ($('place-share') && window.BPExport && window.BPPlacement) {
    if (stored) BPPlacement.applyState({ model: stored.model, size: stored.diag });
    BPExport.attach({
      shareBtn: $('place-share'),
      pngBtn: $('place-export-png'),
      nameInput: $('place-export-name'),
      fallbackName: 'budgetprojectors-placement-plan',
      title: 'Placement Calculator',
      getState: function () { return BPPlacement.getState(); },
      applyState: function (s) { BPPlacement.applyState(s); },
      getSummary: function () {
        var st = BPPlacement.getState();
        return [
          'Projector: ' + (st.model || 'not picked yet'),
          'Screen: ' + st.size + ' in diagonal (16:9)',
          'Placement: ' + st.dist + ' ft from the screen, ' + st.offset +
            ' in off center, lens ' + st.height + ' in high, screen bottom ' +
            st.screenBottom + ' in, pointing ' + (st.aim === 'turned' ? 'turned toward the screen' : 'straight ahead'),
          '---',
          textOf($('place-result'))
        ];
      },
      getSvg: function () { return $('place-side'); }
    });
  }

  /* ---------- Brightness calculator ---------- */
  if ($('bright-share') && window.BPExport && window.BPBrightness) {
    if (stored) {
      BPBrightness.applyState({ diag: stored.diag, light: stored.light, gain: stored.gain });
    }
    BPExport.attach({
      shareBtn: $('bright-share'),
      pngBtn: $('bright-export-png'),
      nameInput: $('bright-export-name'),
      fallbackName: 'budgetprojectors-brightness-plan',
      title: 'Brightness Calculator',
      getState: function () { return BPBrightness.getState(); },
      applyState: function (s) { BPBrightness.applyState(s); },
      getSummary: function () {
        var st = BPBrightness.getState();
        var lightNames = { dark: 'Dark theater', ambient: 'Some ambient light', bright: 'Bright living room' };
        var lines = [
          'Screen: ' + st.diag + ' in diagonal (16:9)',
          'Room light: ' + (lightNames[st.light] || st.light),
          'Screen gain: ' + st.gain,
          'Target: ' + textOf($('bright-result'))
        ];
        var v = textOf($('bright-verdict'));
        if (v) lines.push(v);
        var h = textOf($('bright-have-result'));
        if (h) lines.push('Your projector: ' + h);
        return lines;
      },
      getSvg: function () { return null; }
    });
  }

  /* ---------- Size comparison (compare-sizes.html) ---------- */
  var csScreen = $('cs-screen');
  if (csScreen && window.BPExport) {
    var csTv = $('cs-tv'), csSeat = $('cs-seat');
    function csState() {
      var b = document.querySelector('#cs-ar .calc__chip.chosen');
      return {
        tv: parseFloat(csTv.value, 10),
        screen: parseFloat(csScreen.value, 10),
        ar: b ? b.getAttribute('data-ar') : '16:9',
        seat: parseFloat(csSeat.value, 10)
      };
    }
    function csApply(s) {
      if (!s) return;
      if (isFinite(parseFloat(s.tv, 10))) { csTv.value = s.tv; fireInput(csTv); }
      if (isFinite(parseFloat(s.screen, 10))) { csScreen.value = s.screen; fireInput(csScreen); }
      if (isFinite(parseFloat(s.seat, 10))) { csSeat.value = s.seat; fireInput(csSeat); }
      if (s.ar) {
        var chip = document.querySelector('#cs-ar .calc__chip[data-ar="' + s.ar + '"]');
        if (chip && !chip.classList.contains('chosen')) chip.click();
      }
    }
    if (stored) {
      csApply({
        screen: Math.max(60, Math.min(200, stored.diag)),
        seat: Math.max(4, Math.min(30, stored.seatFt))
      });
    }
    [csScreen, csSeat].forEach(function (el) {
      el.addEventListener('input', function () {
        BPRoom.set({ diag: parseFloat(csScreen.value, 10), seatFt: parseFloat(csSeat.value, 10) });
      });
    });
    BPExport.attach({
      shareBtn: $('cs-share'),
      pngBtn: $('cs-export-png'),
      nameInput: $('cs-export-name'),
      fallbackName: 'budgetprojectors-size-comparison',
      title: 'TV vs Projector Screen Size Comparison',
      getState: csState,
      applyState: csApply,
      getSummary: function () {
        var st = csState();
        return [
          'TV: ' + st.tv + ' in \u00B7 Screen: ' + st.screen + ' in (' + st.ar + ') \u00B7 Seat: ' + st.seat + ' ft',
          '---',
          textOf($('cs-result'))
        ];
      },
      getSvg: function () { return $('cs-svg'); }
    });
  }
})();
