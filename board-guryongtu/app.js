// 구룡투 예비본 — 원본: https://guryongtu.web.app/ (제작 선생님 허락을 받아 수업 게임 사이트에 예비로 둠)
// 구룡투 화면 동작 — Firebase Realtime Database 버전 (서버/Cloud Functions 없음, Spark 무료 플랜)
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var G = window.GAME;
  var qs = new URLSearchParams(location.search), roomParam = qs.get('room');
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function fill(node, kids) { node.textContent = ''; kids.forEach(function (k) { node.appendChild(k); }); }
  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }
  var RES = { W: '승', L: '패', D: '무' };
  function fail(msg, status) { var e = new Error(msg); e.status = status; return Promise.reject(e); }

  // ---------- Firebase ----------
  var cfg = window.FIREBASE_CONFIG || {};
  if (!cfg.apiKey || /^YOUR/.test(cfg.apiKey)) {
    document.body.insertBefore(el('p', 'err', 'public/firebase-config.js 에 Firebase 웹 앱 설정을 먼저 넣어 주세요.'), document.querySelector('main'));
    return;
  }
  firebase.initializeApp(cfg);
  var db = firebase.database(), offset = 0;
  db.ref('.info/serverTimeOffset').on('value', function (s) { offset = s.val() || 0; });
  var now = function () { return Date.now() + offset; };
  var authP = Promise.resolve();   // 예비본: 수업 게임 사이트 Firebase(class-games)는 로그인 없이 rooms/ 아래만 씀
  var roomRef = function (code) { return db.ref('rooms/gy' + code); };
  var online = function (p) { return p && now() - (p.seen || 0) < 12000; };

  // 트랜잭션: fn 안에서 던진 오류는 밖으로 전달한다.
  function tx(ref, fn) {
    var err = null;
    return authP.then(function () {
      return ref.transaction(function (cur) { try { return fn(cur); } catch (e) { err = e; return undefined; } }, undefined, false);
    }).then(function (r) { if (err) throw err; return r; });
  }
  function gameTx(code, gid, fn) {
    return tx(db.ref('rooms/gy' + code + '/games/' + gid), function (cur) {
      if (cur === null) return null;
      var g = G.norm(cur); fn(g); return g;
    });
  }

  // ================= 선생님 화면 =================
  function teacher() {
    $('teacher').hidden = false;
    var room = store('gr-teacher'), off = null, last = null;
    function board(r) {
      var ps = Object.keys(r.players || {}).map(function (id) { var p = r.players[id]; p.pid = id; return p; });
      var name = function (pid) { return pid === 'CPU' ? '컴퓨터' : ((r.players && r.players[pid]) || {}).name || '?'; };
      var games = r.games || {};
      return {
        title: r.title, count: ps.length, online: ps.filter(online).length,
        waiting: ps.filter(function (p) { return r.wait && r.wait[p.pid] != null && !p.gid && online(p); }).map(function (p) { return p.name; }),
        playing: Object.keys(games).map(function (k) { return G.norm(games[k]); }).filter(function (g) { return g.status === 'playing'; })
          .map(function (g) { return { a: name(g.p[0]), b: name(g.p[1]), wins: g.wins, round: g.rounds.length + 1 }; }),
        rank: ps.map(function (p) { return Object.assign({ name: p.name }, G.stats(p.pid, games)); }).filter(function (x) { return x.games > 0; })
          .sort(function (x, y) { return y.w - x.w || y.rw - x.rw || x.l - y.l || x.games - y.games; })
      };
    }
    function draw(b) {
      last = b;
      $('t-count').textContent = b.count; $('t-online').textContent = b.online;
      if (b.playing.length) fill($('t-playing'), b.playing.map(function (g) { return el('span', 'chip', g.a + ' ' + g.wins[0] + ' : ' + g.wins[1] + ' ' + g.b + ' (' + g.round + '라운드)'); }));
      else $('t-playing').textContent = '아직 진행 중인 대결이 없어요';
      if (b.waiting.length) fill($('t-waiting'), b.waiting.map(function (n) { return el('span', 'chip', n); })); else $('t-waiting').textContent = '없음';
      var tb = $('t-rank');
      if (!b.rank.length) { var tr = el('tr'), td = el('td', 'note', '아직 끝난 대결이 없어요'); td.colSpan = 8; tr.appendChild(td); fill(tb, [tr]); return; }
      fill(tb, b.rank.map(function (r, i) {
        var tr = el('tr');
        [i + 1, r.name, r.games, r.w, r.d, r.l, r.rw, r.cpu + '판'].forEach(function (v, k) { tr.appendChild(el('td', k === 1 ? 'l' : '', v)); });
        return tr;
      }));
    }
    function show() {
      $('t-create').hidden = true; $('t-room').hidden = false; $('t-result').hidden = false;
      $('t-name').textContent = room.title; $('t-code').textContent = room.code;
      var u = location.origin + location.pathname + '?room=' + room.code;
      $('t-url').textContent = u;
      try { QR.draw($('qr'), u, 8); } catch (e) { $('t-url').textContent = u + ' (QR 생성 실패: ' + e.message + ')'; }
      var cur = null, loaded = false;
      authP.then(function () {
        var ref = roomRef(room.code), cb = ref.on('value', function (s) {
          loaded = true; cur = s.val();
          if (!cur) { ref.off('value', cb); store('gr-teacher', null); location.reload(); return; }
          draw(board(cur));
        });
        off = function () { ref.off('value', cb); };
        setInterval(function () { if (cur) draw(board(cur)); }, 3000); // 접속 중 표시 갱신
      });
    }
    $('t-make').onclick = function () {
      var title = ($('t-title').value || '').trim().slice(0, 20) || '구룡투 교실';
      (function attempt(n) {
        var code = String(1000 + Math.floor(Math.random() * 9000));
        tx(roomRef(code), function (cur) { return cur === null ? { title: title, created: now() } : undefined; }).then(function (r) {
          if (!r.committed) { if (n > 20) throw new Error('방을 만들지 못했어요. 다시 눌러 주세요.'); return attempt(n + 1); }
          room = { code: code, title: title }; store('gr-teacher', room); show();
        }).catch(function (e) { $('t-err').textContent = e.message; });
      })(0);
    };
    $('h-go').onclick = function () { var c = $('h-code').value.trim(); if (c) location.search = '?room=' + encodeURIComponent(c); };
    $('t-new').onclick = function () {
      if (!confirm('지금 방을 닫고 새 방을 만들까요? 현재 결과 표는 사라져요. (먼저 CSV로 내려받으세요)')) return;
      var done = function () { store('gr-teacher', null); location.reload(); };
      authP.then(function () { return roomRef(room.code).remove(); }).then(done, done);
    };
    $('t-csv').onclick = function () {
      if (!last) return;
      var rows = [['순위', '번호/이름', '판 수', '승', '무', '패', '이긴 라운드', '컴퓨터 연습']].concat(last.rank.map(function (r, i) { return [i + 1, r.name, r.games, r.w, r.d, r.l, r.rw, r.cpu]; }));
      var csv = '﻿' + rows.map(function (r) { return r.map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n');
      var a = el('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = '구룡투_' + last.title + '.csv'; document.body.appendChild(a); a.click(); a.remove();
    };
    if (room) show();
  }

  // ================= 학생 화면 =================
  function student(code) {
    $('student').hidden = false; $('sub').textContent = '방 번호 ' + code;
    var key = 'gr-student-' + code, me = store(key), sel = null, busy = false, room = null, loaded = false, ref = roomRef(code), cb = null, hb = null, forfeiting = false;
    function showJoin(msg) {
      me = null; store(key, null); clearInterval(hb); if (cb) { ref.off('value', cb); cb = null; }
      ['s-lobby', 's-game'].forEach(function (i) { $(i).hidden = true; }); $('s-join').hidden = false; $('s-err').textContent = msg || '';
    }
    function tile(n, cls) { return el('div', 'tile ' + (n % 2 ? 'w' : 'b') + (cls ? ' ' + cls : ''), n); }
    function back(c, cls) { return el('div', 'tile ' + c + (cls ? ' ' + cls : ''), c === 'w' ? '홀' : '짝'); }
    function pname(pid) { return pid === 'CPU' ? '컴퓨터' : (((room.players || {})[pid]) || {}).name || '?'; }

    // 화면에 쓸 정보 (자기 화면에서는 상대 숫자를 대결이 끝난 뒤에만 보여 준다)
    function view() {
      var p = room.players[me.pid], games = room.games || {}, g = p.gid && games[p.gid];
      var out = { name: p.name, title: room.title, stats: G.stats(me.pid, games) };
      if (!g) {
        out.status = room.wait && room.wait[me.pid] != null ? 'waiting' : 'lobby';
        out.waiters = Object.keys(room.wait || {}).filter(function (id) { var q = room.players[id]; return q && id !== me.pid && !q.gid && online(q); })
          .map(function (id) { return { pid: id, name: room.players[id].name }; });
        return out;
      }
      g = G.norm(g);
      var i = g.p.indexOf(me.pid), o = 1 - i, fin = g.status === 'done', col = G.color;
      return Object.assign(out, {
        status: fin ? 'done' : 'playing', cpu: g.cpu, oppName: pname(g.p[o]), hand: g.hands[i],
        oppLeft: { w: g.hands[o].filter(function (t) { return t % 2; }).length, b: g.hands[o].filter(function (t) { return t % 2 === 0; }).length },
        wins: [g.wins[i], g.wins[o]], round: Math.min(9, g.rounds.length + 1), iLead: g.lead === i,
        myTurn: !fin && (g.pending === null ? g.lead === i : g.lead !== i),
        oppPlayed: g.pending !== null && g.lead === o ? col(g.pending) : null,
        myPlayed: g.pending !== null && g.lead === i ? g.pending : null,
        rounds: g.rounds.map(function (r) { return { mine: r.tiles[i], oppColor: col(r.tiles[o]), opp: fin ? r.tiles[o] : null, res: r.w === -1 ? 'D' : (r.w === i ? 'W' : 'L'), iLead: r.lead === i }; }),
        outcome: fin ? (g.winner === -1 ? 'draw' : (g.winner === i ? 'win' : 'lose')) : null, forfeit: g.forfeit,
        _gid: g.id, _opp: g.p[o], _cpu: g.cpu
      });
    }
    function update() {
      if (!me || !loaded) return;
      if (!room) return showJoin('방을 찾을 수 없어요. 방 번호를 확인해 주세요.');
      if (!(room.players || {})[me.pid]) return showJoin('다시 입장해 주세요');
      var s = view();
      // 상대가 60초 넘게 사라지면 내가 이긴 것으로 처리
      if (s.status === 'playing' && !s._cpu && !forfeiting) {
        var op = room.players[s._opp];
        if (!op || now() - (op.seen || 0) > 60000) {
          forfeiting = true;
          var gid = s._gid, i = G.norm(room.games[gid]).p.indexOf(me.pid);
          gameTx(code, gid, function (g) { G.finish(g, i, true); }).then(function () { forfeiting = false; }, function () { forfeiting = false; });
        }
      }
      render(s);
    }
    function start() {
      authP.then(function () {
        cb = ref.on('value', function (snap) { loaded = true; room = snap.val(); update(); });
        var beat = function () { if (me && room && room.players && room.players[me.pid]) ref.child('players/' + me.pid + '/seen').set(now()); update(); };
        clearInterval(hb); hb = setInterval(beat, 4000);
      });
    }
    function act(fn, errId) {
      if (busy) return; busy = true;
      authP.then(fn).then(function () { busy = false; $(errId).textContent = ''; update(); })
        .catch(function (e) { busy = false; $(errId).textContent = e.message; });
    }

    // ----- 동작 -----
    function myGid() { var p = room.players[me.pid]; return p && p.gid; }
    function startGame(a, b) { // 두 학생(또는 학생과 컴퓨터)의 대결을 만든다
      var g = G.newGame(a, b), up = {};
      up['games/' + g.id] = g;
      [a, b].forEach(function (pid) { if (pid !== 'CPU') { up['players/' + pid + '/gid'] = g.id; up['wait/' + pid] = null; } });
      return ref.update(up);
    }
    function doCpu() { if (myGid()) return fail('이미 대결 중이에요'); return startGame(me.pid, 'CPU'); }
    function doFriend(target) {
      if (myGid()) return fail('이미 대결 중이에요');
      var cands = target ? [target] : Object.keys(room.wait || {}).filter(function (id) { var q = room.players[id]; return q && id !== me.pid && !q.gid && online(q); })
        .sort(function (x, y) { return room.wait[x] - room.wait[y]; });
      if (target) { var q = room.players[target]; if (!q || q.gid || !online(q) || (room.wait || {})[target] == null) return fail('그 친구는 지금 대결할 수 없어요'); }
      function tryNext() {
        var c = cands.shift();
        if (!c) return target ? fail('그 친구는 지금 대결할 수 없어요') : ref.child('wait/' + me.pid).set(now());
        // 기다리는 칸을 먼저 집어 가는 쪽이 대결을 만든다 (둘이 동시에 눌러도 한 판만 생김)
        return tx(ref.child('wait/' + c), function (cur) { return cur === null ? undefined : null; }).then(function (r) {
          if (!r.committed) return tryNext();
          return Math.random() < 0.5 ? startGame(me.pid, c) : startGame(c, me.pid);
        });
      }
      return tryNext();
    }
    function doCancel() { return ref.child('wait/' + me.pid).remove(); }
    function doPlay(t) {
      var gid = myGid(); if (!gid) return fail('진행 중인 대결이 없어요');
      return gameTx(code, gid, function (g) { var i = g.p.indexOf(me.pid); G.play(g, i, t); G.cpuAct(g); });
    }
    function doLeave() {
      var gid = myGid(), p = Promise.resolve();
      if (gid) { var i = G.norm(room.games[gid]).p.indexOf(me.pid); p = gameTx(code, gid, function (g) { if (g.status === 'playing') G.finish(g, 1 - i, true); }); }
      return p.then(function () { var up = {}; up['players/' + me.pid + '/gid'] = null; up['wait/' + me.pid] = null; return ref.update(up); });
    }

    // ----- 화면 -----
    function render(s) {
      $('s-join').hidden = true;
      var inGame = s.status === 'playing' || s.status === 'done';
      $('s-lobby').hidden = inGame; $('s-game').hidden = !inGame;
      if (!inGame) {
        sel = null;
        $('l-name').textContent = s.name;
        $('l-stat').textContent = s.title + ' · 내 기록: ' + s.stats.games + '판 ' + s.stats.w + '승 ' + s.stats.d + '무 ' + s.stats.l + '패';
        var w = s.status === 'waiting';
        $('l-wait').hidden = !w; $('l-friend').disabled = w; $('l-cpu').disabled = w;
        if (s.waiters.length) fill($('l-list'), s.waiters.map(function (p) { var b = el('button', 'sub', p.name + ' 와(과) 대결'); b.style.margin = '4px'; b.onclick = function () { act(function () { return doFriend(p.pid); }, 'l-err'); }; return b; }));
        else $('l-list').textContent = '지금 기다리는 친구가 없어요';
        return;
      }
      var done = s.status === 'done';
      $('g-me').textContent = s.wins[0]; $('g-op').textContent = s.wins[1]; $('g-opp-name').textContent = s.oppName;
      $('g-round').textContent = done ? '대결 종료' : s.round + ' / 9 라운드';
      $('g-names').textContent = s.cpu ? '컴퓨터 연습' : '친구와 대결';
      $('g-ow').textContent = s.oppLeft.w; $('g-ob').textContent = s.oppLeft.b;
      var lastR = s.rounds[s.rounds.length - 1], pre = lastR && !s.myPlayed && !s.oppPlayed ? '지난 라운드 ' + RES[lastR.res] + '! ' : '', m;
      if (done) m = '모든 타일을 공개했어요. 아래 기록에서 복기해 보세요.';
      else if (s.myTurn && s.oppPlayed) m = '상대가 ' + (s.oppPlayed === 'w' ? '흰색(홀수)' : '검은색(짝수)') + ' 타일을 냈어요. 내 타일을 고르세요!';
      else if (s.myTurn) m = pre + '내가 선공! 타일을 먼저 내세요.';
      else if (s.myPlayed) m = '타일을 냈어요. 상대가 고르는 중…';
      else m = pre + '상대가 선공이에요. 기다려 주세요…';
      $('g-msg').textContent = m; $('g-msg').className = 'msg' + (s.myTurn ? ' my' : '');
      fill($('g-opp-tile'), [s.oppPlayed ? back(s.oppPlayed) : el('div', 'tile empty', '?')]);
      fill($('g-my-tile'), [s.myPlayed ? tile(s.myPlayed) : el('div', 'tile empty', '?')]);
      $('g-play').hidden = done; $('g-end').hidden = !done; $('g-quit').hidden = done;
      if (!done) {
        if (s.hand.indexOf(sel) < 0 || !s.myTurn) sel = null;
        fill($('g-hand'), s.hand.map(function (n) {
          var b = el('button', 'tile ' + (n % 2 ? 'w' : 'b') + (sel === n ? ' sel' : ''), n);
          b.disabled = !s.myTurn; b.setAttribute('data-n', n);
          b.onclick = function () { sel = n; render(s); };
          return b;
        }));
        $('g-go').disabled = !s.myTurn || sel === null;
        $('g-go').textContent = sel === null ? '타일 내기' : sel + ' 내기';
      } else {
        var t = { win: '🎉 승리!', lose: '아쉽게 졌어요', draw: '무승부!' }[s.outcome];
        $('g-outcome').textContent = t + ' (' + s.wins[0] + ' : ' + s.wins[1] + ')' + (s.forfeit ? ' · 기권/접속 끊김' : '');
      }
      fill($('g-log'), s.rounds.map(function (r, i) {
        var tr = el('tr'), c;
        tr.appendChild(el('td', '', i + 1)); tr.appendChild(el('td', '', r.iLead ? '나' : '상대'));
        c = el('td'); c.appendChild(tile(r.mine, 'sm')); c.firstChild.style.margin = '0 auto'; tr.appendChild(c);
        c = el('td'); c.appendChild(r.opp ? tile(r.opp, 'sm') : back(r.oppColor, 'sm')); c.firstChild.style.margin = '0 auto'; tr.appendChild(c);
        tr.appendChild(el('td', r.res, RES[r.res])); return tr;
      }));
    }

    // ----- 입장 -----
    $('s-enter').onclick = function () {
      var name = ($('s-name').value || '').trim().replace(/\s+/g, ' ').slice(0, 12);
      if (!name) { $('s-err').textContent = '번호와 이름을 적어 주세요'; return; }
      authP.then(function () { return ref.once('value'); }).then(function (snap) {
        var r = snap.val(); if (!r) return fail('방을 찾을 수 없어요. 방 번호를 확인해 주세요.', 404);
        var ps = r.players || {}, same = Object.keys(ps).filter(function (id) { return ps[id].name === name; })[0], pid;
        if (same) {
          if (online(ps[same])) return fail('이미 접속 중인 이름이에요. 번호를 붙여 다르게 적어 주세요.');
          pid = same; return ref.child('players/' + pid + '/seen').set(now()).then(function () { return pid; });
        }
        pid = G.rid(5);
        return ref.child('players/' + pid).set({ name: name, seen: now() }).then(function () { return pid; });
      }).then(function (pid) { me = { pid: pid }; store(key, me); $('s-err').textContent = ''; loaded = false; start(); })
        .catch(function (e) { $('s-err').textContent = e.message; });
    };
    $('s-name').onkeydown = function (e) { if (e.key === 'Enter') $('s-enter').click(); };
    $('l-friend').onclick = function () { act(function () { return doFriend(null); }, 'l-err'); };
    $('l-cpu').onclick = function () { act(doCpu, 'l-err'); };
    $('l-cancel').onclick = function () { act(doCancel, 'l-err'); };
    $('g-go').onclick = function () { if (sel !== null) { var t = sel; sel = null; act(function () { return doPlay(t); }, 'g-err'); } };
    $('g-back').onclick = function () { act(doLeave, 'g-err'); };
    $('g-quit').onclick = function () { if (confirm('기권하면 이 대결은 진 것으로 기록돼요. 나갈까요?')) act(doLeave, 'g-err'); };
    if (me) { loaded = false; start(); } else showJoin('');
  }
  if (roomParam) student(roomParam); else teacher();
})();
