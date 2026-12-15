/* ===========================================================================
   Deflock — the street map behind the home page's headline
   ---------------------------------------------------------------------------
   Every street in the frame, with a camera dot every few pixels along it.
   Cameras near the pointer light up and fade over a second and a half.
   Unseen cars drive short stretches of random streets, and the cameras they
   pass light up one after another, so the map is never quite still.

   The streets come from the file named by data-street-map on the element
   that holds the two canvases. tools/hero-streets.php builds that file and
   describes its format. The first canvas carries the streets and the cameras
   at rest and is drawn once per size. The second carries the glow of the
   cameras that are lit and is redrawn only while something is changing.

   Nothing on the map ever moves. With reduced motion asked for, the cars stay
   parked and the map only answers the pointer.
   =========================================================================== */

(function () {
  'use strict';

  /* The frame the streets were packed for, in its own pixels. */
  var FRAME_W = 1440;
  var FRAME_H = 900;

  var SPACING   = 16;   /* px between cameras along a street */
  var REACH     = 80;   /* px around the pointer in which cameras light */
  var LINGER    = 1.4;  /* seconds a lit camera takes to go dark */
  var GLOW      = 9;    /* px radius of a lit camera's halo */
  var CARS      = 5;    /* unseen cars driving at once */
  var CAR_REACH = 22;   /* px around a car in which cameras light */
  var CELL      = 64;   /* px; the grid used to find the cameras near a point */

  var ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  /* Street classes, as tools/hero-streets.php writes them. */
  var MAIN = 0, COLLECTOR = 1, HUBS = 9;

  function decode(text) {
    var idx = new Int8Array(128).fill(-1);
    for (var i = 0; i < ABC.length; i++) { idx[ABC.charCodeAt(i)] = i; }
    var ways = [];
    var hubs = [];
    text.trim().split(',').forEach(function (part) {
      if (!part) { return; }
      var c = idx[part.charCodeAt(0)];
      var pos = 1, x = 0, y = 0, pts = [];
      function next() {
        var v = 0, shift = 0, b;
        do {
          b = idx[part.charCodeAt(pos++)];
          v |= (b & 31) << shift;
          shift += 5;
        } while (b > 0 && (b & 32));
        return (v & 1) ? ~(v >> 1) : (v >> 1);
      }
      while (pos < part.length) {
        x += next();
        y += next();
        pts.push(x / 4, y / 4);
      }
      if (c === HUBS) { hubs = pts; } else { ways.push({ c: c, pts: pts }); }
    });
    return { ways: ways, hubs: hubs };
  }

  /* A fixed number in [0, 1) for each seed, so the same streets and cameras
     appear on every visit. */
  function hash(n) {
    n = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
    n ^= n >>> 13;
    n = Math.imul(n, 0xc2b2ae35);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  }

  function smooth(a, b, x) {
    var t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  /* The glow of one lit camera: a bright core and a soft cyan halo. */
  function makeSprite(dpr) {
    var px = Math.ceil(GLOW * 2 * dpr);
    var c = document.createElement('canvas');
    c.width = c.height = px;
    var g = c.getContext('2d');
    var grad = g.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
    grad.addColorStop(0, 'rgba(224,252,255,1)');
    grad.addColorStop(0.1, 'rgba(103,232,249,0.95)');
    grad.addColorStop(0.22, 'rgba(34,211,238,0.5)');
    grad.addColorStop(0.5, 'rgba(34,211,238,0.14)');
    grad.addColorStop(1, 'rgba(34,211,238,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, px, px);
    return { canvas: c, half: px / 2 };
  }

  function start(box) {
    var url = box.getAttribute('data-street-map');
    var layers = box.querySelectorAll('canvas');
    if (!url || layers.length < 2 || !window.fetch) { return; }
    var cs = layers[0], cg = layers[1];
    var xs = cs.getContext('2d'), xg = cg.getContext('2d');
    if (!xs || !xg) { return; }

    var scene = box.closest('.scene') || box.parentNode;
    var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    var map = null;
    var shown = [];     /* the streets on screen, in screen points */
    var pool = null;    /* the streets a car may take */
    var cam = null;     /* the cameras on screen */
    var sprite = null;
    var w = 0, h = 0, dpr = 1;
    var ptr = { x: 0, y: 0, on: false };
    var cars = [];
    var raf = 0, last = 0, offscreen = false;

    /* Fits the frame to the hero the way object-fit: cover does, pinned to the
       right edge where the streets are thickest. Then it decides which streets
       and cameras to show: all of them on the right, fewer toward the text. */
    function layout() {
      var cw = cs.clientWidth, ch = cs.clientHeight;
      if (!cw || !ch) { return; }
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      var bw = Math.round(cw * dpr), bh = Math.round(ch * dpr);
      if (cs.width !== bw || cs.height !== bh) { cs.width = bw; cs.height = bh; }
      if (cg.width !== bw || cg.height !== bh) { cg.width = bw; cg.height = bh; }
      w = cw;
      h = ch;

      var s = Math.max(w / FRAME_W, h / FRAME_H);
      var ox = w - FRAME_W * s, oy = (h - FRAME_H * s) / 2;
      var narrow = w < 900;
      function roadDens(xn) {
        return narrow ? 0.45 + 0.55 * smooth(0, 1, xn) : 0.55 + 0.45 * smooth(0.28, 0.75, xn);
      }
      function camDens(xn) {
        return narrow ? 0.4 + 0.6 * smooth(0, 1, xn) : 0.45 + 0.55 * smooth(0.25, 0.72, xn);
      }

      shown = [];
      map.ways.forEach(function (way, wi) {
        var p = way.pts, n = p.length / 2;
        var q = new Float32Array(p.length);
        var cx = 0, len = 0;
        for (var k = 0; k < n; k++) {
          q[2 * k] = ox + p[2 * k] * s;
          q[2 * k + 1] = oy + p[2 * k + 1] * s;
          cx += q[2 * k];
          if (k) { len += Math.hypot(q[2 * k] - q[2 * k - 2], q[2 * k + 1] - q[2 * k - 1]); }
        }
        var d = roadDens(cx / n / w);
        var keep = way.c === MAIN ? 1 : way.c === COLLECTOR ? Math.min(1, d * 1.6) : d;
        if (hash(wi * 31 + 7) < keep) { shown.push({ c: way.c, q: q, len: len, id: wi }); }
      });
      pool = null;

      /* The cameras: one at each junction on a main road, then one every
         SPACING pixels along each street, none closer than 5 px to another. */
      var gw = Math.ceil(w / CELL) + 1, gh = Math.ceil(h / CELL) + 1;
      var buckets = new Array(gw * gh);
      var xs0 = [], ys0 = [], hub = [];
      function add(x, y, isHub) {
        if (x < -4 || y < -4 || x > w + 4 || y > h + 4) { return; }
        var gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
        for (var j = Math.max(0, gy - 1); j <= Math.min(gh - 1, gy + 1); j++) {
          for (var i = Math.max(0, gx - 1); i <= Math.min(gw - 1, gx + 1); i++) {
            var b = buckets[j * gw + i];
            if (!b) { continue; }
            for (var k = 0; k < b.length; k++) {
              var o = b[k];
              if (Math.abs(xs0[o] - x) < 5 && Math.abs(ys0[o] - y) < 5 && Math.hypot(xs0[o] - x, ys0[o] - y) < 5) { return; }
            }
          }
        }
        var id = xs0.length;
        xs0.push(x);
        ys0.push(y);
        hub.push(isHub ? 1 : 0);
        var key = Math.max(0, Math.min(gh - 1, gy)) * gw + Math.max(0, Math.min(gw - 1, gx));
        (buckets[key] || (buckets[key] = [])).push(id);
      }
      var H = map.hubs;
      for (var k = 0; k < H.length; k += 2) {
        var hx = ox + H[k] * s, hy = oy + H[k + 1] * s;
        if (hash(k * 13 + 101) < camDens(hx / w)) { add(hx, hy, true); }
      }
      shown.forEach(function (st) {
        var q = st.q, n = q.length / 2;
        var next = SPACING * (0.25 + 0.6 * hash(st.id * 17 + 3)), run = 0, m = 0;
        if (st.len < SPACING * 0.6) { next = st.len / 2; }
        for (var k = 1; k < n; k++) {
          var x0 = q[2 * k - 2], y0 = q[2 * k - 1], x1 = q[2 * k], y1 = q[2 * k + 1];
          var L = Math.hypot(x1 - x0, y1 - y0);
          while (next <= run + L) {
            var t = L ? (next - run) / L : 0;
            var x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
            if (hash(st.id * 7919 + m * 104729 + 11) < camDens(x / w)) { add(x, y, false); }
            m++;
            next += SPACING * (0.8 + 0.4 * hash(st.id * 389 + m * 7 + 5));
          }
          run += L;
        }
      });

      /* The same cameras packed for a fast look-up by grid cell. */
      var N = xs0.length;
      var startAt = new Int32Array(gw * gh + 1);
      for (var c = 0; c < gw * gh; c++) { startAt[c + 1] = startAt[c] + (buckets[c] ? buckets[c].length : 0); }
      var list = new Int32Array(N);
      for (var c2 = 0; c2 < gw * gh; c2++) { if (buckets[c2]) { list.set(buckets[c2], startAt[c2]); } }
      cam = {
        n: N, x: Float32Array.from(xs0), y: Float32Array.from(ys0), hub: Uint8Array.from(hub),
        gw: gw, gh: gh, start: startAt, list: list,
        a: new Float32Array(N), t: new Float32Array(N), live: new Uint8Array(N), act: []
      };
      cars = [];
      sprite = makeSprite(dpr);
      drawStreets(s, narrow ? 0.6 : 1);
      drawGlow();
      kick();
    }

    /* On a phone the text covers the whole map, so it is drawn fainter. */
    function drawStreets(s, fade) {
      var g = xs;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      g.globalAlpha = fade;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      var k = Math.max(0.8, Math.min(1.5, s));
      var style = [
        ['rgba(255,255,255,0.2)', 1.25 * k],
        ['rgba(255,255,255,0.15)', 1 * k],
        ['rgba(255,255,255,0.12)', 0.85 * k],
        ['rgba(255,255,255,0.08)', 0.7 * k]
      ];
      [3, 2, 1, 0].forEach(function (c) {
        g.beginPath();
        shown.forEach(function (st) {
          if (st.c !== c) { return; }
          var q = st.q;
          g.moveTo(q[0], q[1]);
          for (var i = 2; i < q.length; i += 2) { g.lineTo(q[i], q[i + 1]); }
        });
        g.strokeStyle = style[c][0];
        g.lineWidth = style[c][1];
        g.stroke();
      });
      /* Every camera at rest: a small pale dot on its street. */
      [[0, 1, 'rgba(200,244,250,0.6)'], [1, 1.4, 'rgba(200,244,250,0.8)']].forEach(function (spec) {
        var isHub = spec[0], r = spec[1];
        g.beginPath();
        for (var i = 0; i < cam.n; i++) {
          if (cam.hub[i] !== isHub) { continue; }
          g.moveTo(cam.x[i] + r, cam.y[i]);
          g.arc(cam.x[i], cam.y[i], r, 0, Math.PI * 2);
        }
        g.fillStyle = spec[2];
        g.fill();
      });
      g.globalAlpha = 1;
    }

    function drawGlow() {
      var g = xg;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, cg.width, cg.height);
      if (!cam || !cam.act.length) { return; }
      g.globalCompositeOperation = 'lighter';
      for (var k = 0; k < cam.act.length; k++) {
        var id = cam.act[k], a = cam.a[id];
        if (a <= 0.002) { continue; }
        g.globalAlpha = Math.min(1, a);
        g.drawImage(sprite.canvas, cam.x[id] * dpr - sprite.half, cam.y[id] * dpr - sprite.half);
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }

    /* Marks the cameras within R of a point, the nearest brightest. */
    function trigger(px, py, R, peak) {
      var R2 = R * R;
      var g0 = Math.max(0, Math.floor((px - R) / CELL)), g1 = Math.min(cam.gw - 1, Math.floor((px + R) / CELL));
      var h0 = Math.max(0, Math.floor((py - R) / CELL)), h1 = Math.min(cam.gh - 1, Math.floor((py + R) / CELL));
      for (var j = h0; j <= h1; j++) {
        for (var i = g0; i <= g1; i++) {
          var c = j * cam.gw + i;
          for (var k = cam.start[c]; k < cam.start[c + 1]; k++) {
            var id = cam.list[k];
            var dx = cam.x[id] - px, dy = cam.y[id] - py, d2 = dx * dx + dy * dy;
            if (d2 >= R2) { continue; }
            var u = 1 - Math.sqrt(d2) / R;
            var v = peak * u * u * (3 - 2 * u);
            if (v > cam.t[id]) { cam.t[id] = v; }
            if (!cam.live[id]) { cam.live[id] = 1; cam.act.push(id); }
          }
        }
      }
    }

    /* A car nobody sees, driving a short way down a random street. More of
       them start on the right, where the streets are. */
    function spawnCar() {
      if (!pool) { pool = shown.filter(function (st) { return st.c <= 2 && st.len > 70; }); }
      if (!pool.length) { return null; }
      var st = null;
      for (var tries = 0; tries < 8 && !st; tries++) {
        var cand = pool[Math.floor(Math.random() * pool.length)];
        if (Math.random() < 0.2 + 0.8 * (cand.q[0] / w)) { st = cand; }
      }
      st = st || pool[Math.floor(Math.random() * pool.length)];
      var from = Math.random() * Math.max(0, st.len - 60);
      var trip = Math.min(st.len - from, 90 + Math.random() * 190);
      return {
        st: st, fwd: Math.random() < 0.5, d: from, end: from + trip, seg: 1, segStart: 0,
        v: 80 + Math.random() * 70, wait: Math.random() * 1.6
      };
    }

    function carPos(car) {
      var q = car.st.q, n = q.length / 2;
      while (car.seg < n) {
        var a = car.fwd ? car.seg - 1 : n - car.seg;
        var b = car.fwd ? car.seg : n - car.seg - 1;
        var L = Math.hypot(q[2 * b] - q[2 * a], q[2 * b + 1] - q[2 * a + 1]);
        if (car.d <= car.segStart + L) {
          var t = L ? (car.d - car.segStart) / L : 0;
          return [q[2 * a] + (q[2 * b] - q[2 * a]) * t, q[2 * a + 1] + (q[2 * b + 1] - q[2 * a + 1]) * t];
        }
        car.segStart += L;
        car.seg++;
      }
      return null;
    }

    function kick() {
      if (raf || !cam) { return; }
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }

    function tick(now) {
      raf = 0;
      var dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;

      if (ptr.on) {
        /* The pointer is kept in window terms, so a page scrolled under a
           still pointer lights the cameras that are under it now. */
        var r = cs.getBoundingClientRect();
        if (r.width && r.height) {
          trigger((ptr.x - r.left) * (w / r.width), (ptr.y - r.top) * (h / r.height), REACH, 1);
        }
      }

      var want = still || offscreen ? 0 : CARS;
      while (cars.length < want) {
        var fresh = spawnCar();
        if (!fresh) { break; }
        cars.push(fresh);
      }
      if (cars.length > want) { cars.length = want; }
      for (var i = 0; i < cars.length; i++) {
        var car = cars[i];
        if (car.wait > 0) { car.wait -= dt; continue; }
        car.d += car.v * dt;
        var p = car.d <= car.end ? carPos(car) : null;
        if (p) { trigger(p[0], p[1], CAR_REACH, 0.85); } else { cars[i] = spawnCar(); }
      }
      cars = cars.filter(Boolean);

      /* Each camera lights quickly, then dims over LINGER seconds. */
      var rise = 1 - Math.exp(-dt * 18), fall = dt / LINGER;
      var changed = false, keep = 0, act = cam.act;
      for (var k = 0; k < act.length; k++) {
        var id = act[k], t = cam.t[id], a = cam.a[id];
        if (t > a) { a = t - a < 0.003 ? t : a + (t - a) * rise; } else { a = Math.max(t, a - fall); }
        if (a !== cam.a[id]) { changed = true; }
        cam.a[id] = a;
        cam.t[id] = 0;
        if (a <= 0.002 && t === 0) {
          cam.a[id] = 0;
          cam.live[id] = 0;
        } else {
          act[keep++] = id;
        }
      }
      act.length = keep;
      drawGlow();
      if (changed || cars.length) { raf = requestAnimationFrame(tick); }
    }

    function listen() {
      function move(e) {
        ptr.x = e.clientX;
        ptr.y = e.clientY;
        ptr.on = true;
        kick();
      }
      function leave() {
        ptr.on = false;
        kick();
      }
      scene.addEventListener('pointermove', move, { passive: true });
      scene.addEventListener('pointerdown', move, { passive: true });
      scene.addEventListener('pointerleave', leave);
      scene.addEventListener('pointercancel', leave);
      scene.addEventListener('pointerup', function (e) {
        if (e.pointerType !== 'mouse') { leave(); }
      });
      window.addEventListener('scroll', function () {
        if (ptr.on) { kick(); }
      }, { passive: true });

      if (window.ResizeObserver) {
        new ResizeObserver(function () {
          if (cs.clientWidth !== w || cs.clientHeight !== h) { layout(); }
        }).observe(cs);
      } else {
        window.addEventListener('resize', layout, { passive: true });
      }

      /* The cars park while the hero is off screen, so a reader further down
         the page costs nothing. */
      if (window.IntersectionObserver) {
        new IntersectionObserver(function (entries) {
          offscreen = !entries[entries.length - 1].isIntersecting;
          if (!offscreen) { kick(); }
        }).observe(box);
      }
    }

    fetch(url, { credentials: 'same-origin' })
      .then(function (res) {
        if (!res.ok) { throw new Error('street map ' + res.status); }
        return res.text();
      })
      .then(function (text) {
        map = decode(text);
        if (!map.ways.length) { return; }
        layout();
        listen();
        box.setAttribute('data-ready', '');
      })
      .catch(function () {});
  }

  function boot() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-street-map]'), start);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
