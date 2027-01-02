/* 3D view for the Room Planner: a dependency-free canvas renderer that
   reads the planner's live geometry (window.BPPlanner) and draws the
   room in perspective: walls, screen, the projector with its throw
   frustum, seating rows (with riser), and speaker positions. Drag to
   orbit, scroll to zoom. Redraws whenever anything in the tool changes,
   so the guided flow, the manual controls and the demo all drive it. */
(function () {
  'use strict';

  var canvas = document.getElementById('rp-3d');
  if (!canvas || !window.BPPlanner) return;
  var ctx = null;
  try { ctx = canvas.getContext('2d'); } catch (e) { ctx = null; }
  if (!ctx) return;
  var BP = window.BPPlanner;

  var NAVY = '#0c2244', EDGE = 'rgba(12,34,68,0.4)';
  var az = -0.62, el = 0.46, zoom = 1;

  function faces(g) {
    var F = [];
    var W = g.roomW, L = g.roomL, C = g.ceil;
    function quad(p1, p2, p3, p4, fill, stroke, lw) {
      F.push({ pts: [p1, p2, p3, p4], fill: fill, stroke: stroke, lw: lw || 1 });
    }
    function box(cx, base, cz, w, h, d, top, side) {
      var x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = base + h;
      quad([x0, base, z0], [x1, base, z0], [x1, base, z1], [x0, base, z1], side, EDGE);
      quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], top, EDGE);
      quad([x0, base, z0], [x1, base, z0], [x1, y1, z0], [x0, y1, z0], side, EDGE);
      quad([x0, base, z1], [x1, base, z1], [x1, y1, z1], [x0, y1, z1], side, EDGE);
      quad([x0, base, z0], [x0, base, z1], [x0, y1, z1], [x0, y1, z0], side, EDGE);
      quad([x1, base, z0], [x1, base, z1], [x1, y1, z1], [x1, y1, z0], side, EDGE);
    }

    /* Room shell: floor solid, walls translucent, no ceiling (dollhouse). */
    quad([0, 0, 0], [W, 0, 0], [W, 0, L], [0, 0, L], '#e7e1d3', EDGE);
    quad([0, 0, 0], [W, 0, 0], [W, C, 0], [0, C, 0], 'rgba(12,34,68,0.05)', EDGE);
    quad([0, 0, L], [W, 0, L], [W, C, L], [0, C, L], 'rgba(12,34,68,0.05)', EDGE);
    quad([0, 0, 0], [0, 0, L], [0, C, L], [0, C, 0], 'rgba(12,34,68,0.04)', EDGE);
    quad([W, 0, 0], [W, 0, L], [W, C, L], [W, C, 0], 'rgba(12,34,68,0.04)', EDGE);

    /* Screen on the front wall. */
    var sx = W / 2, sw = g.wFt, sh = g.hIn / 12, sb = g.screenBottom;
    quad([sx - sw / 2, sb, 0.02], [sx + sw / 2, sb, 0.02], [sx + sw / 2, sb + sh, 0.02], [sx - sw / 2, sb + sh, 0.02], '#ffffff', NAVY, 2);

    var layers = BP.S.layers || {};
    if (layers.projector !== false) {
      /* Projector + throw frustum. */
      var ceilMount = BP.S.mountStyle !== 'table';
      var py = ceilMount ? C - 0.75 : 2.9;
      if (ceilMount) box(sx, C - 0.28, g.mount, 0.18, 0.28, 0.18, '#8a94a3', '#6b7686');
      box(sx, py - 0.25, g.mount, 1.25, 0.5, 1.5, '#1b3a66', NAVY);
      var apex = [sx, py, Math.max(0.4, g.mount - 0.8)];
      var c1 = [sx - sw / 2, sb, 0.05], c2 = [sx + sw / 2, sb, 0.05],
          c3 = [sx + sw / 2, sb + sh, 0.05], c4 = [sx - sw / 2, sb + sh, 0.05];
      F.push({ pts: [apex, c1, c2], fill: 'rgba(37,99,235,0.10)', stroke: 'rgba(37,99,235,0.45)' });
      F.push({ pts: [apex, c2, c3], fill: 'rgba(37,99,235,0.10)', stroke: 'rgba(37,99,235,0.45)' });
      F.push({ pts: [apex, c3, c4], fill: 'rgba(37,99,235,0.10)', stroke: 'rgba(37,99,235,0.45)' });
      F.push({ pts: [apex, c4, c1], fill: 'rgba(37,99,235,0.10)', stroke: 'rgba(37,99,235,0.45)' });
    }

    if (layers.seating !== false) {
      var seatW = Math.min(W * 0.62, 7.5);
      function couch(zc, riserIn) {
        var rb = (riserIn || 0) / 12;
        if (rb > 0) box(sx, 0, zc, seatW + 0.8, rb, 5.6, '#c9bb9e', '#b3a586');
        box(sx, rb, zc, seatW, 3.1, 3.0, '#e6dfcd', '#cfc4a6');
        box(sx, rb + 1.55, zc + 1.15, seatW, 1.9, 0.7, '#ddd3b8', '#c6b995');
      }
      couch(g.seat, 0);
      if (BP.S.rows === 2 && g.dist2) couch(g.dist2, g.riser);
    }

    if (layers.speakers !== false && BP.S.layout !== 'none') {
      BP.speakerSet(g).forEach(function (sp) {
        var h = 3.2, base = 0, w = 0.9, d = 0.9;
        if (sp.kind === 'sub') { h = 1.6; w = 1.5; d = 1.5; }
        else if (sp.label === 'C') { h = 1.1; w = 1.8; d = 0.8; base = Math.max(0, sb - 1.3); }
        else if (sp.kind === 'surr') { h = 3.9; w = 0.7; d = 0.7; }
        else if (sp.kind === 'height') { h = 0.7; base = C - 0.7; w = 0.8; d = 0.8; }
        box(sp.x, base, sp.z, w, h, d, '#2a425f', '#1c2f47');
      });
    }
    return F;
  }

  function draw() {
    var W = canvas.clientWidth;
    if (!W) return; /* hidden (guided step not showing): next interaction redraws */
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var cw = Math.round(W * dpr), ch = Math.round(W * 0.72 * dpr);
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    var g = BP.geom();
    var maxDim = Math.max(g.roomW, g.roomL, g.ceil);
    var base = (Math.min(cw, ch) / (maxDim * 1.02)) * zoom;
    var camD = maxDim * 2.4;
    var caz = Math.cos(az), saz = Math.sin(az), cel = Math.cos(el), sel = Math.sin(el);
    function proj(p) {
      var cx = p[0] - g.roomW / 2, cy = p[1] - g.ceil / 2, cz = p[2] - g.roomL / 2;
      var x1 = cx * caz - cz * saz;
      var z1 = cx * saz + cz * caz;
      var y2 = cy * cel - z1 * sel;
      var z2 = cy * sel + z1 * cel;
      var s = base * camD / (camD + z2);
      return { x: cw / 2 + x1 * s, y: ch / 2 - y2 * s, d: z2 };
    }
    ctx.clearRect(0, 0, cw, ch);
    var list = faces(g).map(function (f) {
      var pp = f.pts.map(proj);
      var d = 0; pp.forEach(function (p) { d += p.d; });
      return { pp: pp, d: d / pp.length, fill: f.fill, stroke: f.stroke, lw: f.lw };
    });
    list.sort(function (a, b) { return b.d - a.d; });
    list.forEach(function (f) {
      ctx.beginPath();
      f.pp.forEach(function (p, i) { if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
      ctx.closePath();
      ctx.fillStyle = f.fill; ctx.fill();
      if (f.stroke) { ctx.strokeStyle = f.stroke; ctx.lineWidth = (f.lw || 1) * dpr; ctx.stroke(); }
    });
    /* Labels */
    ctx.fillStyle = NAVY;
    ctx.font = '600 ' + Math.round(12 * dpr) + 'px sans-serif';
    ctx.textAlign = 'center';
    var sl = proj([g.roomW / 2, g.screenBottom + g.hIn / 12 + 0.45, 0]);
    ctx.fillText('SCREEN', sl.x, sl.y);
    if (BP.S.entry) {
      var pl = proj([g.roomW / 2, (BP.S.mountStyle !== 'table' ? g.ceil - 0.75 : 2.9) + 0.75, g.mount]);
      ctx.fillText(BP.displayName(BP.S.entry), pl.x, pl.y);
    }
  }

  var queued = false;
  function requestDraw() {
    if (queued) return;
    queued = true;
    window.requestAnimationFrame(function () { queued = false; draw(); });
  }
  var tool = document.getElementById('rp-tool');
  if (tool) {
    tool.addEventListener('input', requestDraw);
    tool.addEventListener('click', requestDraw);
  }
  window.addEventListener('resize', requestDraw);

  /* Orbit + zoom */
  var dragging = false, lx = 0, ly = 0;
  canvas.addEventListener('pointerdown', function (e) {
    dragging = true; lx = e.clientX; ly = e.clientY;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
    canvas.style.cursor = 'grabbing';
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    az += (e.clientX - lx) * 0.008;
    el = Math.max(0.08, Math.min(1.35, el + (e.clientY - ly) * 0.006));
    lx = e.clientX; ly = e.clientY;
    requestDraw();
  });
  function endDrag() { dragging = false; canvas.style.cursor = 'grab'; }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    zoom = Math.max(0.55, Math.min(2.4, zoom * (1 - e.deltaY * 0.001)));
    requestDraw();
  }, { passive: false });
  var reset = document.getElementById('rp-3d-reset');
  if (reset) reset.addEventListener('click', function () { az = -0.62; el = 0.46; zoom = 1; requestDraw(); });

  requestDraw();
})();
