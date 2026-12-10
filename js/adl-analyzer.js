/* Budget Projectors, ADL Image Analyzer.

   ADL (Average Display Luminance) is the average brightness of a picture,
   as a percentage: add up the relative luminance of every pixel and
   average it. This tool computes it entirely in the visitor's browser
   from the image file supplied; nothing is uploaded anywhere.

   Method: each pixel's relative luminance uses the Rec. 709 luma
   coefficients (0.2126 R + 0.7152 G + 0.0722 B) on the image's sRGB
   values, and ADL % is the mean of that, times 100. Large images are
   downscaled to a maximum dimension of 512 px before analysis, which
   does not change the average in any meaningful way.

   The pure math is exposed as window.BPADL so it can be tested and
   reused; the UI wiring at the bottom only runs on adl-analyzer.html. */
(function () {
  'use strict';

  var LADDER = [0.25, 0.5, 1, 2, 5, 10, 20, 50];
  var MAX_DIM = 512;
  var BINS = 32;

  function luma(r, g, b) {
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  /* data: RGBA array (Uint8ClampedArray from getImageData). Alpha is
     ignored; callers composite onto black first, so transparent pixels
     count as black, which is what a projector would show. */
  function computeStats(data) {
    var n = data.length / 4;
    var sum = 0, nearBlack = 0, nearWhite = 0;
    var bins = [];
    for (var b = 0; b < BINS; b++) bins.push(0);
    for (var i = 0; i < data.length; i += 4) {
      var l = luma(data[i], data[i + 1], data[i + 2]);
      sum += l;
      if (l < 5.1) nearBlack++;        /* under 2% luminance */
      if (l > 249.9) nearWhite++;      /* over 98% luminance */
      var bin = Math.floor(l / (256 / BINS));
      if (bin > BINS - 1) bin = BINS - 1;
      if (bin < 0) bin = 0;
      bins[bin]++;
    }
    return {
      adl: n ? (sum / n) / 255 * 100 : 0,
      nearBlack: n ? nearBlack / n * 100 : 0,
      nearWhite: n ? nearWhite / n * 100 : 0,
      bins: bins,
      pixels: n
    };
  }

  function closestLadder(adl) {
    var best = LADDER[0], bestDiff = Infinity;
    LADDER.forEach(function (step) {
      var d = Math.abs(step - adl);
      if (d < bestDiff) { bestDiff = d; best = step; }
    });
    return best;
  }

  function fmtPct(v, digits) {
    if (digits == null) digits = v < 10 ? 2 : 1;
    return v.toFixed(digits) + '%';
  }

  function fmtStep(step) {
    return (step < 1 ? step.toFixed(2) : step < 10 ? step.toFixed(1).replace(/\.0$/, '') : String(step)) + '%';
  }

  /* Analyze any canvas or image source. Returns the stats plus a
     thumbnail data URL of the (possibly downscaled) analysis copy. */
  function analyzeSource(source) {
    var w = source.naturalWidth || source.width;
    var h = source.naturalHeight || source.height;
    if (!w || !h) throw new Error('That image has no size to analyze.');
    var scale = Math.min(1, MAX_DIM / Math.max(w, h));
    var cw = Math.max(1, Math.round(w * scale));
    var ch = Math.max(1, Math.round(h * scale));
    var cv = document.createElement('canvas');
    cv.width = cw; cv.height = ch;
    var cx = cv.getContext('2d');
    cx.fillStyle = '#000';
    cx.fillRect(0, 0, cw, ch);
    cx.drawImage(source, 0, 0, cw, ch);
    var img = cx.getImageData(0, 0, cw, ch);
    var stats = computeStats(img.data);
    stats.ladder = closestLadder(stats.adl);
    stats.width = w;
    stats.height = h;
    stats.thumb = cv.toDataURL('image/png');
    /* Keep the analysis canvas itself: the PNG export draws it next to
       the numbers, so the sheet shows the actual image that was measured. */
    stats.source = cv;
    return stats;
  }

  /* ---------- Synthetic sample scenes (drawn in-browser) ---------- */

  function mkCanvas(w, h) {
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    return cv;
  }

  /* Deterministic pseudo-random so the samples are the same every visit. */
  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  /* Night street: near-black frame, one moon, one lit window. ~1-2% ADL. */
  function makeDarkScene() {
    var cv = mkCanvas(640, 360), x = cv.getContext('2d');
    var sky = x.createLinearGradient(0, 0, 0, 230);
    sky.addColorStop(0, '#010106');
    sky.addColorStop(1, '#02040a');
    x.fillStyle = sky;
    x.fillRect(0, 0, 640, 230);
    var rand = rng(42);
    x.fillStyle = '#aebadd';
    for (var i = 0; i < 130; i++) {
      x.globalAlpha = 0.25 + rand() * 0.6;
      var s = rand() < 0.85 ? 1 : 2;
      x.fillRect(Math.floor(rand() * 640), Math.floor(rand() * 200), s, s);
    }
    x.globalAlpha = 1;
    var glow = x.createRadialGradient(538, 56, 4, 538, 56, 46);
    glow.addColorStop(0, 'rgba(233,237,245,0.38)');
    glow.addColorStop(1, 'rgba(233,237,245,0)');
    x.fillStyle = glow;
    x.fillRect(486, 4, 104, 104);
    x.fillStyle = '#e9edf5';
    x.beginPath(); x.arc(538, 56, 13, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#010102';
    x.fillRect(0, 230, 640, 130);
    x.fillStyle = '#020208';
    x.fillRect(40, 196, 120, 52);
    x.fillRect(430, 204, 150, 44);
    x.fillStyle = '#05050a';
    x.fillRect(210, 214, 90, 34);
    x.fillStyle = '#d9a94f';
    x.fillRect(120, 262, 15, 11);
    x.fillStyle = '#0a0a10';
    x.fillRect(0, 330, 640, 30);
    return cv;
  }

  /* Evening living room: dim walls, a grey window, a dark sofa. ~15-20% ADL. */
  function makeMidScene() {
    var cv = mkCanvas(640, 360), x = cv.getContext('2d');
    x.fillStyle = '#38322b';
    x.fillRect(0, 0, 640, 360);
    x.fillStyle = '#292420';
    x.fillRect(0, 245, 640, 115);
    x.fillStyle = '#232620';
    x.fillRect(0, 245, 640, 6);
    var win = x.createLinearGradient(0, 40, 0, 180);
    win.addColorStop(0, '#79838e');
    win.addColorStop(1, '#59636e');
    x.fillStyle = win;
    x.fillRect(52, 42, 128, 92);
    x.strokeStyle = '#191512';
    x.lineWidth = 6;
    x.strokeRect(52, 42, 128, 92);
    x.beginPath(); x.moveTo(116, 42); x.lineTo(116, 134); x.stroke();
    x.fillStyle = '#14161c';
    x.fillRect(300, 52, 210, 118);
    var tv = x.createLinearGradient(0, 58, 0, 164);
    tv.addColorStop(0, '#39424f');
    tv.addColorStop(1, '#232a35');
    x.fillStyle = tv;
    x.fillRect(308, 60, 194, 102);
    x.fillStyle = '#101216';
    x.fillRect(392, 170, 26, 14);
    x.fillStyle = '#1f1b17';
    x.beginPath();
    x.moveTo(120, 360);
    x.lineTo(120, 292);
    x.quadraticCurveTo(120, 268, 152, 268);
    x.lineTo(468, 268);
    x.quadraticCurveTo(500, 268, 500, 292);
    x.lineTo(500, 360);
    x.closePath(); x.fill();
    x.fillStyle = '#282219';
    x.fillRect(150, 282, 90, 44);
    x.fillRect(380, 282, 90, 44);
    x.fillStyle = '#c9973f';
    x.beginPath(); x.arc(576, 96, 13, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#0d0b09';
    x.fillRect(570, 109, 12, 66);
    return cv;
  }

  /* Bright overcast day: pale sky, mid grass, a tree. ~50% ADL. */
  function makeBrightScene() {
    var cv = mkCanvas(640, 360), x = cv.getContext('2d');
    var sky = x.createLinearGradient(0, 0, 0, 190);
    sky.addColorStop(0, '#969da6');
    sky.addColorStop(1, '#a7aeb6');
    x.fillStyle = sky;
    x.fillRect(0, 0, 640, 190);
    x.fillStyle = '#c9ced4';
    var rand = rng(7);
    for (var i = 0; i < 7; i++) {
      var cx0 = 40 + rand() * 540, cy0 = 24 + rand() * 80, r = 16 + rand() * 26;
      x.beginPath();
      x.arc(cx0, cy0, r, 0, Math.PI * 2);
      x.arc(cx0 + r * 0.9, cy0 + 4, r * 0.7, 0, Math.PI * 2);
      x.fill();
    }
    x.fillStyle = '#55663f';
    x.fillRect(0, 190, 640, 170);
    x.fillStyle = '#4d5f39';
    for (var j = 0; j < 260; j++) {
      x.fillRect(Math.floor(rand() * 640), 196 + Math.floor(rand() * 158), 3, 2);
    }
    x.fillStyle = '#6d4c2f';
    x.fillRect(492, 128, 14, 74);
    x.fillStyle = '#3d4c2e';
    x.beginPath();
    x.arc(499, 104, 52, 0, Math.PI * 2);
    x.arc(462, 122, 34, 0, Math.PI * 2);
    x.arc(536, 122, 34, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = '#8a8578';
    x.beginPath();
    x.moveTo(60, 360);
    x.lineTo(196, 360);
    x.lineTo(268, 236);
    x.lineTo(216, 236);
    x.closePath(); x.fill();
    return cv;
  }

  /* ---------- Test pattern generator ---------- */

  /* A centered white rectangle whose area is targetPct of the frame.
     Keeping the patch the same shape as the frame, its width and height
     are both sqrt(target) of the frame's, so the area share is exact. */
  function patchFraction(targetPct) {
    return Math.sqrt(Math.max(0, Math.min(100, targetPct)) / 100);
  }

  function makePatternCanvas(targetPct, w, h) {
    w = w || 1920; h = h || 1080;
    var cv = mkCanvas(w, h), x = cv.getContext('2d');
    x.fillStyle = '#000';
    x.fillRect(0, 0, w, h);
    var f = patchFraction(targetPct);
    var pw = w * f, ph = h * f;
    x.fillStyle = '#fff';
    x.fillRect(Math.round((w - pw) / 2), Math.round((h - ph) / 2), Math.round(pw), Math.round(ph));
    return cv;
  }

  /* ---------- Export sheet: the image itself, with its data ---------- */

  function wrapText(cx, text, maxWidth) {
    var words = String(text).split(/\s+/), lines = [], cur = '';
    words.forEach(function (w) {
      var test = cur ? cur + ' ' + w : w;
      if (cx.measureText(test).width > maxWidth && cur) { lines.push(cur); cur = w; }
      else cur = test;
    });
    if (cur) lines.push(cur);
    return lines;
  }

  /* Compose the branded PNG sheet for the analyzer: the shared header
     and footer from the site's export pattern (js/tool-export.js), a
     short "About this sheet" block so the sheet explains itself when
     shared on its own, then one panel per analyzed image with the image
     itself on the left and its numbers plus a compact luminance
     histogram on the right. Panels stack vertically, so the sheet grows
     with each added image. Returns the canvas; the caller turns it into
     a download. (drawHistogram is defined in the UI section below; as a
     function declaration it is hoisted, so this works even when called
     from the tests.) */
  function buildExportSheet(list, target) {
    var CW = 1240, M = 56, HDR = 140, FOOT = 92;
    var IMG_MAX_W = 480, IMG_MAX_H = 520, GAP = 32;
    var RX = M + IMG_MAX_W + GAP;
    var RW = CW - M - RX;
    var HIST_H = 120;

    var meas = document.createElement('canvas').getContext('2d');

    var intro = [];
    if (list.length) intro.push('Images analyzed: ' + list.length);
    else intro.push('No images analyzed yet.');
    intro.push('Test pattern target: ' + fmtStep(target) + ' ADL');
    var introH = intro.length * 36 + 18;

    /* "About this sheet": what ADL is, why it matters, and how to read
       each figure in the panels, in the same words the analyzer page
       uses. Lines are wrapped once here (at the body font) and the
       wrapped arrays drive both the height math and the drawing, so
       the two cannot drift apart. */
    meas.font = '400 22px Arial, sans-serif';
    var aboutParas = [
      'ADL stands for Average Display Luminance: the average brightness of the whole picture, written as a percentage. Each pixel\u2019s brightness is worked out with Rec. 709 luma and averaged, so a dark scene reads just a few percent and a bright daylight shot reads around 50%.',
      'It matters because most movie frames sit at low ADL, in the low single digits up to around 10%. The contrast a projector can hold down there is what decides whether a night scene looks deep and punchy or grey and washed out, which is why reviewers measure contrast across the ADL ladder instead of quoting one number.'
    ].map(function (p) { return wrapText(meas, p, CW - M * 2); });
    var readLines = [
      'ADL %: the average brightness of this image. It is the headline number for the frame.',
      'Near black: the share of the picture that is almost black (brightness under 2%).',
      'Near white: the share of the picture that is almost white (brightness over 98%).',
      'Closest ADL step: where this image falls on the standard review ladder: 0.25%, 0.5%, 1%, 2%, 5%, 10%, 20%, 50%.',
      'Histogram: how this picture\u2019s pixels spread from black on the left to white on the right. The gold line marks the average, which is the ADL.'
    ].map(function (l) { return wrapText(meas, l, CW - M * 2); });
    var aboutH = 44 + 38 + 12 + 36 + 24;
    aboutParas.forEach(function (ls) { aboutH += ls.length * 30 + 14; });
    readLines.forEach(function (ls) { aboutH += ls.length * 30; });

    var panels = list.map(function (r) {
      var sw = (r.source && r.source.width) || r.width || IMG_MAX_W;
      var sh = (r.source && r.source.height) || r.height || 270;
      var scale = Math.min(IMG_MAX_W / sw, IMG_MAX_H / sh);
      var imgW = Math.max(1, Math.round(sw * scale));
      var imgH = Math.max(1, Math.round(sh * scale));
      meas.font = '700 26px Arial, sans-serif';
      var nameLines = wrapText(meas, r.name || 'Image', RW);
      if (nameLines.length > 2) nameLines = nameLines.slice(0, 2);
      var statsH = nameLines.length * 34 + 58 + 4 * 32 + 14 + 18 + 8 + HIST_H;
      return {
        r: r, imgW: imgW, imgH: imgH, nameLines: nameLines,
        h: Math.max(imgH, statsH) + 52
      };
    });
    var panelsH = 0;
    panels.forEach(function (p) { panelsH += p.h; });
    var CH = HDR + introH + aboutH + panelsH + FOOT;

    var cv = document.createElement('canvas');
    cv.width = CW; cv.height = CH;
    var cx = cv.getContext('2d');
    cx.fillStyle = '#ffffff';
    cx.fillRect(0, 0, CW, CH);
    /* branded header (same as js/tool-export.js) */
    cx.fillStyle = '#0c2244';
    cx.fillRect(0, 0, CW, HDR);
    cx.fillStyle = '#ffffff';
    cx.font = '700 48px Arial, sans-serif';
    cx.fillText('BudgetProjectors', M, 76);
    cx.fillStyle = '#8fa3c8';
    cx.font = '400 20px Arial, sans-serif';
    cx.fillText('ADL Image Analyzer', M, 118);
    var dateStr = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    cx.textAlign = 'right';
    cx.fillStyle = '#ffffff';
    cx.font = '600 22px Arial, sans-serif';
    cx.fillText('budgetprojectors.org', CW - M, 76);
    cx.fillStyle = '#8fa3c8';
    cx.font = '400 18px Arial, sans-serif';
    cx.fillText(dateStr, CW - M, 118);
    cx.textAlign = 'left';
    /* intro lines */
    cx.fillStyle = '#0c2244';
    cx.font = '400 24px Arial, sans-serif';
    var iy = HDR + 44;
    intro.forEach(function (l) { cx.fillText(l, M, iy); iy += 36; });

    /* "About this sheet" block (heights mirror aboutH above) */
    var ay = HDR + introH + 44;
    cx.fillStyle = '#0c2244';
    cx.font = '700 27px Arial, sans-serif';
    cx.fillText('About this sheet', M, ay);
    ay += 38;
    cx.fillStyle = '#222222';
    cx.font = '400 22px Arial, sans-serif';
    aboutParas.forEach(function (ls) {
      ls.forEach(function (l) { cx.fillText(l, M, ay); ay += 30; });
      ay += 14;
    });
    ay += 12;
    cx.fillStyle = '#0c2244';
    cx.font = '700 24px Arial, sans-serif';
    cx.fillText('How to read this sheet', M, ay);
    ay += 36;
    cx.fillStyle = '#222222';
    cx.font = '400 22px Arial, sans-serif';
    readLines.forEach(function (ls) {
      ls.forEach(function (l) { cx.fillText(l, M, ay); ay += 30; });
    });

    /* one panel per image */
    var py = HDR + introH + aboutH;
    panels.forEach(function (p, idx) {
      var r = p.r;
      var top = py + 26;
      if (idx > 0) {
        cx.fillStyle = '#e7e2d6';
        cx.fillRect(M, py + 2, CW - M * 2, 1);
      }
      if (r.source) {
        cx.drawImage(r.source, M, top, p.imgW, p.imgH);
        cx.strokeStyle = '#e7e2d6';
        cx.strokeRect(M, top, p.imgW, p.imgH);
      }
      var ty = top + 26;
      cx.fillStyle = '#0c2244';
      cx.font = '700 26px Arial, sans-serif';
      p.nameLines.forEach(function (l, i) {
        if (i > 0) ty += 34;
        cx.fillText(l, RX, ty);
      });
      ty += 58;
      cx.font = '700 46px Arial, sans-serif';
      cx.fillText(fmtPct(r.adl) + ' ADL', RX, ty);
      cx.font = '400 23px Arial, sans-serif';
      [
        'Near black (under 2%): ' + fmtPct(r.nearBlack),
        'Near white (over 98%): ' + fmtPct(r.nearWhite),
        'Closest ladder step: ' + fmtStep(r.ladder) + ' ADL',
        'Image size: ' + r.width + ' x ' + r.height + ' px'
      ].forEach(function (l) { ty += 32; cx.fillText(l, RX, ty); });
      ty += 14 + 18;
      cx.fillStyle = '#5c5c5c';
      cx.font = '400 18px Arial, sans-serif';
      cx.fillText('Luminance histogram (gold line = the ADL)', RX, ty);
      ty += 8;
      var hist = document.createElement('canvas');
      hist.width = RW; hist.height = HIST_H;
      drawHistogram(hist, r.bins, r.adl);
      cx.drawImage(hist, RX, ty, RW, HIST_H);
      py += p.h;
    });

    /* footer (same as js/tool-export.js) */
    cx.fillStyle = '#0c2244';
    cx.font = '700 20px Arial, sans-serif';
    cx.fillText('BudgetProjectors.org', M, CH - 52);
    cx.fillStyle = '#5c5c5c';
    cx.font = '400 15px Arial, sans-serif';
    cx.fillText('Made with the BudgetProjectors ADL Image Analyzer', M, CH - 24);
    return cv;
  }

  window.BPADL = {
    LADDER: LADDER,
    luma: luma,
    computeStats: computeStats,
    closestLadder: closestLadder,
    analyzeSource: analyzeSource,
    makeDarkScene: makeDarkScene,
    makeMidScene: makeMidScene,
    makeBrightScene: makeBrightScene,
    patchFraction: patchFraction,
    makePatternCanvas: makePatternCanvas,
    buildExportSheet: buildExportSheet,
    fmtPct: fmtPct,
    fmtStep: fmtStep
  };

  /* ================= UI (adl-analyzer.html only) ================= */

  function el(id) { return document.getElementById(id); }
  var dropzone = el('adl-dropzone');
  if (!dropzone) return; /* not on the analyzer page */

  var fileInput = el('adl-file');
  var resultsWrap = el('adl-results-wrap');
  var resultsList = el('adl-results');
  var tableWrap = el('adl-table-wrap');
  var tableBody = el('adl-table-body');
  var emptyNote = el('adl-empty');
  var results = [];
  var nextId = 1;

  var state = { target: 5 };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function drawHistogram(canvas, bins, adl) {
    var W = canvas.width, H = canvas.height;
    var cx = canvas.getContext('2d');
    cx.fillStyle = '#ffffff';
    cx.fillRect(0, 0, W, H);
    var max = 0;
    bins.forEach(function (v) { if (v > max) max = v; });
    if (!max) return;
    var bw = W / bins.length;
    var axisY = H - 20;
    cx.fillStyle = '#0c2244';
    bins.forEach(function (v, i) {
      var bh = Math.max(1, (v / max) * (axisY - 4));
      cx.fillRect(i * bw + 0.5, axisY - bh, bw - 1, bh);
    });
    if (isFinite(adl)) {
      cx.fillStyle = '#8a6a2a';
      cx.fillRect(Math.max(0, Math.min(W - 2, (adl / 100) * W)), 0, 2, axisY);
    }
    cx.fillStyle = '#e7e2d6';
    cx.fillRect(0, axisY, W, 1);
    cx.fillStyle = '#5c5c5c';
    cx.font = '15px Arial, sans-serif';
    cx.fillText('black', 2, H - 4);
    cx.textAlign = 'right';
    cx.fillText('white', W - 2, H - 4);
    cx.textAlign = 'left';
  }

  function renderResults() {
    resultsList.innerHTML = '';
    results.forEach(function (r) {
      var card = document.createElement('div');
      card.className = 'adl-card';
      card.innerHTML =
        '<div class="adl-card__head">' +
          '<img class="adl-card__thumb" src="' + r.thumb + '" alt="">' +
          '<div class="adl-card__titles">' +
            '<p class="adl-card__name">' + esc(r.name) + '</p>' +
            '<p class="adl-card__adl">' + fmtPct(r.adl) + ' <span>ADL</span></p>' +
          '</div>' +
          '<button type="button" class="calc__chip adl-remove" data-id="' + r.id + '" aria-label="Remove ' + esc(r.name) + '">Remove</button>' +
        '</div>' +
        '<canvas class="adl-hist" width="640" height="150" role="img" aria-label="Luminance histogram for ' + esc(r.name) + '"></canvas>' +
        '<p class="adl-card__cap">How the pixels spread from black to white. The gold line marks the average, which is the ADL.</p>' +
        '<p class="adl-card__stats">Near black (under 2%): <strong>' + fmtPct(r.nearBlack) + '</strong> &middot; ' +
        'Near white (over 98%): <strong>' + fmtPct(r.nearWhite) + '</strong> &middot; ' +
        'Closest ladder step: <strong>' + fmtStep(r.ladder) + ' ADL</strong></p>';
      resultsList.appendChild(card);
      drawHistogram(card.querySelector('.adl-hist'), r.bins, r.adl);
    });

    tableBody.innerHTML = '';
    results.forEach(function (r) {
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<th scope="row">' + esc(r.name) + '</th>' +
        '<td>' + fmtPct(r.adl) + '</td>' +
        '<td>' + fmtPct(r.nearBlack) + '</td>' +
        '<td>' + fmtPct(r.nearWhite) + '</td>' +
        '<td>' + fmtStep(r.ladder) + '</td>';
      tableBody.appendChild(tr);
    });

    var has = results.length > 0;
    resultsWrap.style.display = has ? '' : 'none';
    tableWrap.style.display = results.length > 1 ? '' : 'none';
    emptyNote.style.display = has ? 'none' : '';
  }

  function addResult(name, stats) {
    stats.id = nextId++;
    stats.name = name;
    results.push(stats);
    renderResults();
  }

  function addCanvasResult(canvas, name) {
    try {
      addResult(name, analyzeSource(canvas));
    } catch (e) {
      window.alert('Sorry, that image could not be read: ' + e.message);
    }
  }

  function addFile(file) {
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type || '') && !/\.(png|jpe?g|webp)$/i.test(file.name || '')) {
      window.alert('"' + file.name + '" is not a PNG, JPG, or WebP image, so it was skipped.');
      return;
    }
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      try {
        addResult(file.name, analyzeSource(img));
      } catch (e) {
        window.alert('"' + file.name + '" could not be analyzed: ' + e.message);
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = function () {
      window.alert('"' + file.name + '" could not be read as an image.');
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }

  dropzone.addEventListener('click', function () { fileInput.click(); });
  dropzone.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
  });
  fileInput.addEventListener('change', function () {
    Array.prototype.forEach.call(fileInput.files, addFile);
    fileInput.value = '';
  });
  ['dragenter', 'dragover'].forEach(function (ev) {
    dropzone.addEventListener(ev, function (e) {
      e.preventDefault();
      dropzone.classList.add('drag');
    });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    dropzone.addEventListener(ev, function (e) {
      e.preventDefault();
      dropzone.classList.remove('drag');
    });
  });
  dropzone.addEventListener('drop', function (e) {
    var files = (e.dataTransfer && e.dataTransfer.files) || [];
    Array.prototype.forEach.call(files, addFile);
  });

  resultsList.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.adl-remove') : null;
    if (!btn) return;
    var id = parseInt(btn.getAttribute('data-id'), 10);
    results = results.filter(function (r) { return r.id !== id; });
    renderResults();
  });
  el('adl-clear').addEventListener('click', function () {
    results = [];
    renderResults();
  });

  el('adl-sample-dark').addEventListener('click', function () {
    addCanvasResult(makeDarkScene(), 'Sample: dark scene');
  });
  el('adl-sample-mid').addEventListener('click', function () {
    addCanvasResult(makeMidScene(), 'Sample: mid scene');
  });
  el('adl-sample-bright').addEventListener('click', function () {
    addCanvasResult(makeBrightScene(), 'Sample: bright scene');
  });

  /* ---------- Pattern generator ---------- */

  var chipsWrap = el('adl-ladder');
  var stage = el('adl-stage');
  var patch = el('adl-patch');
  var targetLine = el('adl-target-line');

  function renderPattern() {
    var f = patchFraction(state.target);
    var pct = (f * 100).toFixed(2);
    patch.style.width = pct + '%';
    patch.style.height = pct + '%';
    targetLine.textContent = 'Target: ' + fmtStep(state.target) + ' ADL. The white patch covers ' +
      state.target + '% of the frame (' + pct + '% of the width and height).';
    Array.prototype.forEach.call(chipsWrap.querySelectorAll('.calc__chip'), function (chip) {
      chip.classList.toggle('chosen', parseFloat(chip.getAttribute('data-adl')) === state.target);
    });
  }

  function setTarget(v) {
    if (LADDER.indexOf(v) === -1) return;
    state.target = v;
    renderPattern();
  }

  chipsWrap.addEventListener('click', function (e) {
    var chip = e.target.closest ? e.target.closest('.calc__chip') : null;
    if (!chip) return;
    setTarget(parseFloat(chip.getAttribute('data-adl')));
  });

  el('adl-fullscreen').addEventListener('click', function () {
    try {
      if (stage.requestFullscreen) {
        var p = stage.requestFullscreen();
        if (p && p.catch) p.catch(function () {});
      }
    } catch (e) { /* fullscreen not available; the preview above still works */ }
  });

  el('adl-download').addEventListener('click', function () {
    var cv = makePatternCanvas(state.target, 1920, 1080);
    var name = 'budgetprojectors-adl-pattern-' + String(state.target).replace('.', '_') + 'pct.png';
    if (cv.toBlob) {
      cv.toBlob(function (blob) {
        if (!blob) return;
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        setTimeout(function () {
          URL.revokeObjectURL(a.href);
          document.body.removeChild(a);
        }, 400);
      }, 'image/png');
    } else {
      var a = document.createElement('a');
      a.href = cv.toDataURL('image/png');
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  });

  el('adl-analyze-pattern').addEventListener('click', function () {
    addCanvasResult(makePatternCanvas(state.target, 1280, 720),
      'Test pattern (' + fmtStep(state.target) + ' target)');
  });

  renderPattern();
  renderResults();

  /* ---------- Export ---------- */

  /* The PNG export is custom to this tool (not BPExport's text sheet):
     Brandon wants the analyzed image itself on the sheet, with its data
     next to it, which buildExportSheet above composes. The file name
     input and the sanitize/download steps follow the same pattern as
     js/tool-export.js. BPExport still handles the Share link. */
  function sanitizeExportName(raw) {
    var s = String(raw == null ? '' : raw).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '');
    s = s.replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '');
    s = s.replace(/\.(png|jpe?g|pdf)$/i, '').replace(/[\s.]+$/g, '');
    if (s.length > 80) s = s.slice(0, 80).replace(/[\s.]+$/g, '');
    return s || 'budgetprojectors-adl-analysis';
  }

  function downloadExportPng() {
    var cv = buildExportSheet(results, state.target);
    var name = sanitizeExportName(el('adl-export-name').value) + '.png';
    function save(href) {
      var a = document.createElement('a');
      a.href = href;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        URL.revokeObjectURL(href);
        if (a.parentNode) document.body.removeChild(a);
      }, 400);
    }
    if (cv.toBlob) {
      cv.toBlob(function (blob) {
        if (blob) save(URL.createObjectURL(blob));
      }, 'image/png');
    } else {
      var a = document.createElement('a');
      a.href = cv.toDataURL('image/png');
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  }
  el('adl-export-png').addEventListener('click', downloadExportPng);

  if (window.BPExport) {
    BPExport.attach({
      shareBtn: el('adl-share'),
      pngBtn: null,
      nameInput: el('adl-export-name'),
      fallbackName: 'budgetprojectors-adl-analysis',
      title: 'ADL Image Analyzer',
      getState: function () { return { target: state.target }; },
      applyState: function (s) {
        if (s && isFinite(parseFloat(s.target))) setTarget(parseFloat(s.target));
      },
      getSummary: function () {
        var lines = [];
        if (results.length) {
          lines.push('Images analyzed: ' + results.length);
          lines.push('---');
          results.forEach(function (r) {
            lines.push(r.name + ': ADL ' + fmtPct(r.adl) +
              ' | near black ' + fmtPct(r.nearBlack) +
              ' | near white ' + fmtPct(r.nearWhite) +
              ' | closest ladder step ' + fmtStep(r.ladder));
          });
        } else {
          lines.push('No images analyzed yet.');
        }
        lines.push('---');
        lines.push('Test pattern target: ' + fmtStep(state.target) + ' ADL');
        return lines;
      },
      getSvg: function () { return null; }
    });
  }
})();
