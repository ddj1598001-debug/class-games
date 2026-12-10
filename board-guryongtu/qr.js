// 의존성 없는 QR 코드 생성기 (바이트 모드, 오류정정 M, 버전 1~10)
(function (root) {
  var EC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
  var BLOCKS = [0, [[1, 16]], [[1, 28]], [[1, 44]], [[2, 32]], [[2, 43]], [[4, 27]], [[4, 31]],
    [[2, 38], [2, 39]], [[3, 36], [2, 37]], [[4, 43], [1, 44]]];
  var ALIGN = [0, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  function mul(x, y) { var z = 0; for (var i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; } return z; }
  function divisor(deg) {
    var r = []; for (var i = 0; i < deg - 1; i++) r.push(0); r.push(1); var rootv = 1;
    for (i = 0; i < deg; i++) {
      for (var j = 0; j < r.length; j++) { r[j] = mul(r[j], rootv); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
      rootv = mul(rootv, 2);
    }
    return r;
  }
  function remainder(data, div) {
    var r = div.map(function () { return 0; });
    data.forEach(function (b) { var f = b ^ r.shift(); r.push(0); div.forEach(function (c, i) { r[i] ^= mul(c, f); }); });
    return r;
  }
  function utf8(s) { var e = unescape(encodeURIComponent(s)), a = []; for (var i = 0; i < e.length; i++) a.push(e.charCodeAt(i)); return a; }
  function generate(text) {
    var bytes = utf8(text), ver = 0, cap = 0;
    for (var v = 1; v <= 10; v++) {
      cap = BLOCKS[v].reduce(function (s, b) { return s + b[0] * b[1]; }, 0);
      if (bytes.length + (v < 10 ? 2 : 3) <= cap) { ver = v; break; }
    }
    if (!ver) throw new Error('QR에 담기에는 주소가 너무 깁니다');
    var bits = [];
    function put(val, n) { for (var i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    put(4, 4); put(bytes.length, ver < 10 ? 8 : 16); bytes.forEach(function (b) { put(b, 8); });
    put(0, Math.min(4, cap * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    var data = [];
    for (var i = 0; i < bits.length; i += 8) { var x = 0; for (var j = 0; j < 8; j++) x = (x << 1) | bits[i + j]; data.push(x); }
    for (var pad = 0xEC; data.length < cap; pad ^= 0xEC ^ 0x11) data.push(pad);
    var div = divisor(EC[ver]), dblocks = [], eblocks = [], pos = 0;
    BLOCKS[ver].forEach(function (g) { for (var k = 0; k < g[0]; k++) { var d = data.slice(pos, pos + g[1]); pos += g[1]; dblocks.push(d); eblocks.push(remainder(d, div)); } });
    var all = [], maxd = dblocks[dblocks.length - 1].length;
    for (i = 0; i < maxd; i++) dblocks.forEach(function (d) { if (i < d.length) all.push(d[i]); });
    for (i = 0; i < EC[ver]; i++) eblocks.forEach(function (e) { all.push(e[i]); });
    var size = 17 + 4 * ver, m = [], fn = [];
    for (i = 0; i < size; i++) { m.push(new Array(size).fill(false)); fn.push(new Array(size).fill(false)); }
    function set(x, y, dark) { if (x < 0 || y < 0 || x >= size || y >= size) return; m[y][x] = !!dark; fn[y][x] = true; }
    for (i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    [[3, 3], [size - 4, 3], [3, size - 4]].forEach(function (c) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) { var d = Math.max(Math.abs(dx), Math.abs(dy)); set(c[0] + dx, c[1] + dy, d !== 2 && d !== 4); }
    });
    var al = ALIGN[ver];
    for (i = 0; i < al.length; i++) for (j = 0; j < al.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) continue;
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) set(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
    function format(mask) {
      var d = mask, rem = d; // 오류정정 M = 00
      for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      var b = ((d << 10) | rem) ^ 0x5412, bit = function (i) { return (b >>> i) & 1; };
      for (i = 0; i <= 5; i++) set(8, i, bit(i));
      set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
      for (i = 9; i < 15; i++) set(14 - i, 8, bit(i));
      for (i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
      for (i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
      set(8, size - 8, 1);
    }
    format(0);
    if (ver >= 7) {
      var rem = ver; for (i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
      var vb = (ver << 12) | rem;
      for (i = 0; i < 18; i++) { var a = size - 11 + i % 3, b2 = Math.floor(i / 3), bt = (vb >>> i) & 1; set(a, b2, bt); set(b2, a, bt); }
    }
    var k = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) for (j = 0; j < 2; j++) {
        var cx = right - j, up = ((right + 1) & 2) === 0, cy = up ? size - 1 - vert : vert;
        if (!fn[cy][cx] && k < all.length * 8) { m[cy][cx] = ((all[k >>> 3] >>> (7 - (k & 7))) & 1) === 1; k++; }
      }
    }
    var MASKS = [function (x, y) { return (x + y) % 2 === 0; }, function (x, y) { return y % 2 === 0; }, function (x, y) { return x % 3 === 0; },
      function (x, y) { return (x + y) % 3 === 0; }, function (x, y) { return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; },
      function (x, y) { return x * y % 2 + x * y % 3 === 0; }, function (x, y) { return (x * y % 2 + x * y % 3) % 2 === 0; },
      function (x, y) { return ((x + y) % 2 + x * y % 3) % 2 === 0; }];
    function apply(mask) { for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) if (!fn[y][x] && MASKS[mask](x, y)) m[y][x] = !m[y][x]; }
    function penalty() {
      var p = 0, dark = 0, x, y, run, c;
      for (y = 0; y < size; y++) {
        for (x = 0, run = 0, c = null; x < size; x++) { if (m[y][x] === c) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else { c = m[y][x]; run = 1; } if (m[y][x]) dark++; }
        for (x = 0, run = 0, c = null; x < size; x++) { if (m[x][y] === c) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else { c = m[x][y]; run = 1; } }
      }
      for (y = 0; y < size - 1; y++) for (x = 0; x < size - 1; x++) { c = m[y][x]; if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3; }
      return p + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
    }
    var best = 0, bestP = Infinity;
    for (var mk = 0; mk < 8; mk++) { apply(mk); format(mk); var pp = penalty(); if (pp < bestP) { bestP = pp; best = mk; } apply(mk); }
    apply(best); format(best);
    return m;
  }
  function draw(canvas, text, px) {
    var m = generate(text), n = m.length, q = 4, s = px || 6;
    canvas.width = canvas.height = (n + q * 2) * s;
    var g = canvas.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); g.fillStyle = '#000';
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (m[y][x]) g.fillRect((x + q) * s, (y + q) * s, s, s);
  }
  var api = { generate: generate, draw: draw };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.QR = api;
})(this);
