// 구룡투 게임 규칙 (서버 없이 브라우저에서 실행 / Node 테스트 겸용)
(function (root) {
  function judge(a, b) { // 1: a 승, -1: b 승, 0: 무
    if (a === b) return 0;
    if (a === 1 && b === 9) return 1;
    if (a === 9 && b === 1) return -1;
    return a > b ? 1 : -1;
  }
  var color = function (t) { return t % 2 ? 'w' : 'b'; };
  function rid(n) { var s = ''; for (var i = 0; i < n * 2; i++) s += Math.floor(Math.random() * 16).toString(16); return s; }

  // Realtime Database는 빈 배열/null을 저장하지 않으므로 읽을 때 되살린다.
  function norm(g) {
    var h = g.hands || [];
    g.hands = [(h[0] || []).slice(), (h[1] || []).slice()];
    g.rounds = (g.rounds || []).map(function (r) { return { lead: r.lead, tiles: [r.tiles[0], r.tiles[1]], w: r.w }; });
    if (g.pending === undefined) g.pending = null;
    g.wins = [(g.wins && g.wins[0]) || 0, (g.wins && g.wins[1]) || 0];
    if (g.winner === undefined) g.winner = null;
    g.forfeit = !!g.forfeit; g.cpu = !!g.cpu;
    return g;
  }
  function newGame(pidA, pidB) {
    var g = { id: rid(6), p: [pidA, pidB], cpu: pidB === 'CPU', hands: [[1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 5, 6, 7, 8, 9]],
      rounds: [], lead: Math.random() < 0.5 ? 0 : 1, pending: null, wins: [0, 0], status: 'playing', winner: null, forfeit: false };
    cpuAct(g);
    return g;
  }
  function finish(g, winner, forfeit) {
    if (g.status === 'done') return;
    g.status = 'done'; g.winner = winner; g.forfeit = !!forfeit;
  }
  function play(g, i, t) {
    if (g.status !== 'playing') throw new Error('이미 끝난 대결이에요');
    var hand = g.hands[i], k = hand.indexOf(t);
    if (k < 0) throw new Error('낼 수 없는 타일이에요');
    if (g.pending === null) {
      if (i !== g.lead) throw new Error('상대가 먼저 낼 차례예요');
      hand.splice(k, 1); g.pending = t; return;
    }
    if (i === g.lead) throw new Error('상대가 낼 차례예요');
    hand.splice(k, 1);
    var tiles = []; tiles[g.lead] = g.pending; tiles[i] = t;
    var r = judge(tiles[0], tiles[1]), w = r === 0 ? -1 : (r > 0 ? 0 : 1);
    g.rounds.push({ lead: g.lead, tiles: tiles, w: w }); g.pending = null;
    if (w >= 0) { g.wins[w]++; g.lead = w; }
    var rem = 9 - g.rounds.length, d = g.wins[0] - g.wins[1];
    if (rem === 0 || Math.abs(d) > rem) finish(g, d === 0 ? -1 : (d > 0 ? 0 : 1), false);
  }
  // 컴퓨터는 상대 타일의 색만 보고 판단한다.
  function cpuLead(hand) { return hand[Math.floor(Math.random() * hand.length)]; }
  function cpuFollow(hand, oppTile) {
    var cand = oppTile % 2 ? [1, 3, 5, 7, 9] : [2, 4, 6, 8], best = hand[0], bs = -Infinity;
    hand.forEach(function (t) {
      var ev = cand.reduce(function (s, c) { return s + judge(t, c); }, 0) / cand.length;
      var sc = ev - 0.04 * t + Math.random() * 0.3;
      if (sc > bs) { bs = sc; best = t; }
    });
    return best;
  }
  function cpuAct(g) {
    if (!g.cpu) return;
    while (g.status === 'playing') {
      if (g.pending === null && g.lead === 1) play(g, 1, cpuLead(g.hands[1]));
      else if (g.pending !== null && g.lead === 0) play(g, 1, cpuFollow(g.hands[1], g.pending));
      else break;
    }
  }
  // 끝난 대결들로부터 전적을 계산 (따로 저장하지 않으므로 중복 집계가 없다)
  function stats(pid, games) {
    var s = { games: 0, w: 0, d: 0, l: 0, rw: 0, cpu: 0 };
    Object.keys(games || {}).forEach(function (id) {
      var g = games[id]; if (!g || g.status !== 'done') return;
      var i = (g.p || []).indexOf(pid); if (i < 0) return;
      g = norm(g);
      s.games++; if (g.cpu) s.cpu++; s.rw += g.wins[i];
      if (g.winner === -1) s.d++; else if (g.winner === i) s.w++; else s.l++;
    });
    return s;
  }
  var api = { judge: judge, color: color, rid: rid, norm: norm, newGame: newGame, finish: finish, play: play, cpuAct: cpuAct, cpuFollow: cpuFollow, stats: stats };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GAME = api;
})(this);
