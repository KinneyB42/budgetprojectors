/* Budget Projectors, generic Share link + PNG export for the smaller
   calculator tools (placement, brightness, size comparison). Follows the
   pattern set by the throw calculator in js/main.js: a "Share link"
   button that copies a URL carrying the setup, an "Export PNG" button
   that renders a branded sheet (navy header, the plan as text, the
   tool's diagram, site footer) to a downloadable PNG, and a file name
   input whose typed name wins over the default.

   Usage:
     BPExport.attach({
       shareBtn, pngBtn, nameInput,   elements (any may be null)
       fallbackName: 'budgetprojectors-brightness-plan',
       title: 'Brightness Calculator',
       getState: function () { return {...}; },        // for the share link
       applyState: function (state) {},                // on #bp= load
       getSummary: function () { return ['line', ...]; },
       getSvg: function () { return svgElementOrNull; }
     });
   Share links encode state in the URL hash as #bp=<url-encoded JSON>,
   the same "link carries the setup" idea as the throw calculator's
   #calc= links. */
(function () {
  'use strict';

  function copyText(t, done) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = t;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      done();
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(done, fallback);
    } else {
      fallback();
    }
  }

  function sanitizeName(raw, fallback) {
    var s = String(raw == null ? '' : raw).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '');
    s = s.replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '');
    s = s.replace(/\.(png|jpe?g|pdf)$/i, '').replace(/[\s.]+$/g, '');
    if (s.length > 80) s = s.slice(0, 80).replace(/[\s.]+$/g, '');
    return s || fallback;
  }

  function downloadBlob(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
      document.body.removeChild(a);
    }, 400);
  }

  function wrapLines(cx, text, maxWidth) {
    var words = String(text).split(/\s+/), lines = [], cur = '';
    words.forEach(function (w) {
      var test = cur ? cur + ' ' + w : w;
      if (cx.measureText(test).width > maxWidth && cur) { lines.push(cur); cur = w; }
      else cur = test;
    });
    if (cur) lines.push(cur);
    return lines;
  }

  function exportPng(cfg) {
    var lines = [];
    (cfg.getSummary ? cfg.getSummary() : []).forEach(function (l) { if (l) lines.push(String(l)); });
    var svg = cfg.getSvg ? cfg.getSvg() : null;

    function compose(svgImg, svgW, svgH) {
      var CW = 1240, M = 56, HDR = 140, FOOT = 92;
      var bodyW = CW - M * 2;
      var meas = document.createElement('canvas').getContext('2d');
      meas.font = '400 24px Arial,sans-serif';
      var wrapped = [];
      lines.forEach(function (l) {
        if (l === '---') { wrapped.push(null); return; }
        wrapLines(meas, l, bodyW).forEach(function (w) { wrapped.push(w); });
      });
      var textH = wrapped.length * 36 + 24;
      var imgH = svgImg ? Math.min(560, bodyW * (svgH / svgW)) : 0;
      var CH = HDR + textH + (svgImg ? imgH + 30 : 0) + FOOT;
      var cv = document.createElement('canvas');
      cv.width = CW; cv.height = CH;
      var cx = cv.getContext('2d');
      cx.fillStyle = '#ffffff';
      cx.fillRect(0, 0, CW, CH);
      /* branded header */
      cx.fillStyle = '#0c2244';
      cx.fillRect(0, 0, CW, HDR);
      cx.fillStyle = '#ffffff';
      cx.font = '700 48px Arial,sans-serif';
      cx.fillText('BudgetProjectors', M, 76);
      cx.fillStyle = '#8fa3c8';
      cx.font = '400 20px Arial,sans-serif';
      cx.fillText(cfg.title || 'Calculator', M, 118);
      var dateStr = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
      cx.textAlign = 'right';
      cx.fillStyle = '#ffffff';
      cx.font = '600 22px Arial,sans-serif';
      cx.fillText('budgetprojectors.org', CW - M, 76);
      cx.fillStyle = '#8fa3c8';
      cx.font = '400 18px Arial,sans-serif';
      cx.fillText(dateStr, CW - M, 118);
      cx.textAlign = 'left';
      /* summary text */
      var y = HDR + 48;
      cx.fillStyle = '#0c2244';
      cx.font = '400 24px Arial,sans-serif';
      wrapped.forEach(function (l) {
        if (l === null) { y += 14; return; }
        cx.fillText(l, M, y);
        y += 36;
      });
      /* diagram */
      if (svgImg) {
        var dw = bodyW, dh = imgH;
        cx.strokeStyle = '#e7e2d6';
        cx.strokeRect(M, y + 6, dw, dh);
        cx.drawImage(svgImg, M, y + 6, dw, dh);
      }
      /* footer */
      cx.fillStyle = '#0c2244';
      cx.font = '700 20px Arial,sans-serif';
      cx.fillText('BudgetProjectors.org', M, CH - 52);
      cx.fillStyle = '#5c5c5c';
      cx.font = '400 15px Arial,sans-serif';
      cx.fillText('Made with the BudgetProjectors ' + (cfg.title || 'calculator'), M, CH - 24);
      cv.toBlob(function (blob) {
        if (blob) downloadBlob(blob, sanitizeName(cfg.nameInput ? cfg.nameInput.value : '', cfg.fallbackName || 'budgetprojectors-plan') + '.png');
      }, 'image/png');
    }

    if (svg) {
      try {
        var clone = svg.cloneNode(true);
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        var vb = (svg.getAttribute('viewBox') || '0 0 660 340').split(/\s+/).map(parseFloat);
        var sw = vb[2] || 660, sh = vb[3] || 340;
        var str = new XMLSerializer().serializeToString(clone);
        var url = URL.createObjectURL(new Blob([str], { type: 'image/svg+xml;charset=utf-8' }));
        var img = new Image();
        img.onload = function () { compose(img, sw, sh); URL.revokeObjectURL(url); };
        img.onerror = function () { compose(null, 0, 0); URL.revokeObjectURL(url); };
        img.src = url;
      } catch (e) {
        compose(null, 0, 0);
      }
    } else {
      compose(null, 0, 0);
    }
  }

  function attach(cfg) {
    /* Apply a shared setup from the URL hash, if one is present. */
    try {
      var h = window.location.hash || '';
      if (h.indexOf('#bp=') === 0 && cfg.applyState) {
        cfg.applyState(JSON.parse(decodeURIComponent(h.substring(4))));
      }
    } catch (e) { /* bad hash, ignore */ }

    if (cfg.shareBtn) {
      cfg.shareBtn.addEventListener('click', function () {
        var state = cfg.getState ? cfg.getState() : {};
        var link = window.location.href.split('#')[0] + '#bp=' + encodeURIComponent(JSON.stringify(state));
        try { history.replaceState(null, '', link); } catch (e) {}
        copyText(link, function () {
          var old = cfg.shareBtn.textContent;
          cfg.shareBtn.textContent = 'Copied!';
          setTimeout(function () { cfg.shareBtn.textContent = old; }, 1600);
        });
      });
    }
    if (cfg.pngBtn) {
      cfg.pngBtn.addEventListener('click', function () { exportPng(cfg); });
    }
  }

  window.BPExport = { attach: attach };
})();
