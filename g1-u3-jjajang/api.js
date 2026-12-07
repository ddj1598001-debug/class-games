// 짜장면을 찾아라! — 서버 역할 (Netlify 함수 → Firebase 실시간 데이터베이스로 옮김)
// index.html의 api(action, body)가 이 파일의 함수를 부릅니다. 규칙은 예전 서버와 같습니다.
import { db, ref, get, set, update, remove } from "../firebase-config.js";
import { runTransaction } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js";

const PREFIX = "jj";                      // 다른 게임과 방 번호가 겹치지 않게 앞에 붙임
const R = (room, path = "") => ref(db, `rooms/${PREFIX}${room}${path ? "/" + path : ""}`);

const okRoom = r => typeof r === "string" && /^\d{4}$/.test(r);
const cleanName = n => (typeof n === "string" ? n.trim().replace(/\s+/g, " ").slice(0, 20) : "");
const okGid = g => typeof g === "string" && /^[a-z0-9]{6,16}$/.test(g);
const isInt = v => Number.isInteger(v);
const pad = n => String(n).padStart(3, "0");
const k = name => encodeURIComponent(name).replace(/\./g, "%2E");   // Firebase 키에 쓸 수 있게
const rid = () => crypto.randomUUID().replace(/-/g, "").slice(0, 10);

function E(msg, status = 400) { const e = new Error(msg); e.status = status; return e; }

async function sha(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}

// 비어 있을 때만 쓰기 (예전 onlyIfNew)
async function putNew(r, val) {
  const t = await runTransaction(r, cur => (cur === null ? val : undefined), { applyLocally: false });
  return t.committed;
}

async function getMeta(room) {
  if (!okRoom(room)) return null;
  return (await get(R(room, "meta"))).val();
}

async function setP(room, name, patch) {
  await runTransaction(R(room, `p/${k(name)}`), cur => ({ ...(cur || { name, at: Date.now() }), ...patch, name, seen: Date.now() }));
}

function classify(g, h) {
  if (g.x === h.x && g.y === h.y) return "J";
  if (Math.abs(g.x - h.x) + Math.abs(g.y - h.y) === 1) return "P";
  return "X";
}

async function loadGame(room, gid) {
  const g = (await get(R(room, `g/${gid}`))).val();
  if (!g) return null;
  const [hs, q, ms] = await Promise.all([get(R(room, `h/${gid}`)), get(R(room, `q/${gid}`)), get(R(room, `m/${gid}`))]);
  const h = hs.val() || {};
  const moves = Object.entries(ms.val() || {}).map(([n, m]) => ({ n: +n, ...m })).sort((a, b) => a.n - b.n);
  const win = moves.find(m => m.res === "J");
  return { g, hides: [h[0] || null, h[1] || null], quit: q.val(), moves, winner: win ? win.by : null };
}

const A = {
  async check({ room }) {
    const meta = await getMeta(room);
    return { exists: !!meta, size: meta?.size ?? null };
  },

  // ── 선생님: 방 만들기
  async room(body) {
    const key = typeof body.key === "string" ? body.key : "";
    if (key.length < 16) throw E("선생님 키가 올바르지 않아요");
    const size = [3, 4, 5].includes(body.size) ? body.size : 4;
    const hash = await sha(key);
    for (let i = 0; i < 30; i++) {
      const room = String(1000 + Math.floor(Math.random() * 9000));
      if (await putNew(R(room, "meta"), { hash, size, at: Date.now() })) return { room, size };
    }
    throw E("방 번호를 만들지 못했어요. 다시 눌러 주세요", 500);
  },

  // ── 학생: 입장 / 상태 표시
  async join(body) {
    const name = cleanName(body.name);
    if (!name) throw E("번호 또는 이름을 입력하세요");
    const meta = await getMeta(body.room);
    if (!meta) throw E("없는 방이에요. 선생님 화면의 QR을 다시 찍어 주세요", 404);
    const state = ["lobby", "cpu"].includes(body.state) ? body.state : "lobby";
    await setP(body.room, name, { state });
    return { ok: true, size: meta.size };
  },

  // ── 학생: 짝 찾기 (2초마다 다시 부름)
  async match(body) {
    const room = body.room, name = cleanName(body.name);
    const meta = await getMeta(room);
    if (!meta || !name) throw E("방 또는 이름이 없어요", 404);
    const me = k(name), now = Date.now();

    const c = (await get(R(room, `c/${me}`))).val();
    if (c) {
      const s = await loadGame(room, c.gid);
      if (s) {
        if (!s.quit && s.winner === null) return { game: c.gid, idx: s.g.players.indexOf(name) };
      } else if (now - c.at < 15000) {
        return { game: c.gid, idx: c.idx };
      }
      await remove(R(room, `c/${me}`));
    }

    const myW = (await get(R(room, `w/${me}`))).val();
    await set(R(room, `w/${me}`), { name, at: myW?.at ?? now, seen: now });
    if (!myW) await setP(room, name, { state: "wait" });

    const all = Object.entries((await get(R(room, "w"))).val() || {}).filter(([key]) => key !== me);
    for (const [key, w] of all) if (w && now - w.seen > 60000) await remove(R(room, `w/${key}`));
    const others = all.map(([, w]) => w).filter(w => w && now - w.seen < 8000).sort((a, b) => a.at - b.at);

    for (const o of others) {
      const gid = rid();
      if (!(await putNew(R(room, `c/${me}`), { gid, idx: 1, at: now }))) return { waiting: true };
      if (!(await putNew(R(room, `c/${k(o.name)}`), { gid, idx: 0, at: now }))) {
        await remove(R(room, `c/${me}`));
        continue;
      }
      const first = Math.random() < 0.5 ? 0 : 1;
      await set(R(room, `g/${gid}`), { players: [o.name, name], first, at: now });
      await Promise.all([
        remove(R(room, `w/${me}`)), remove(R(room, `w/${k(o.name)}`)),
        setP(room, o.name, { state: "play" }), setP(room, name, { state: "play" }),
      ]);
      return { game: gid, idx: 1 };
    }
    return { waiting: true };
  },

  async cancel(body) {
    const room = body.room, name = cleanName(body.name);
    if (!okRoom(room) || !name) throw E("방 또는 이름이 없어요");
    const me = k(name);
    const c = (await get(R(room, `c/${me}`))).val();
    if (c) {
      const s = await loadGame(room, c.gid);
      if (s && !s.quit && s.winner === null) return { game: c.gid, idx: s.g.players.indexOf(name) };
    }
    await remove(R(room, `w/${me}`));
    await setP(room, name, { state: "lobby" });
    return { ok: true };
  },

  // ── 대결 상태
  async state({ room, gid, idx }) {
    const meta = await getMeta(room);
    if (!meta || !okGid(gid) || ![0, 1].includes(idx)) throw E("잘못된 요청");
    const s = await loadGame(room, gid);
    if (!s) return { pending: true };
    const over = s.winner !== null || !!s.quit;
    return {
      players: s.g.players, first: s.g.first, me: idx, size: meta.size,
      myHide: s.hides[idx], myReady: !!s.hides[idx], oppReady: !!s.hides[1 - idx],
      moves: s.moves.map(({ by, x, y, res }) => ({ by, x, y, res })),
      winner: s.winner, quit: s.quit, oppHide: over ? s.hides[1 - idx] : null,
    };
  },

  async hide({ room, gid, idx, x, y }) {
    const meta = await getMeta(room);
    if (!meta || !okGid(gid) || ![0, 1].includes(idx)) throw E("잘못된 요청");
    const m = meta.size - 1;
    if (!isInt(x) || !isInt(y) || Math.abs(x) > m || Math.abs(y) > m) throw E(`짜장면은 x, y 모두 −${m}부터 ${m}까지에만 숨길 수 있어요`);
    if (!(await putNew(R(room, `h/${gid}/${idx}`), { x, y }))) throw E("이미 숨겼어요", 409);
    return { ok: true };
  },

  async move({ room, gid, idx, x, y }) {
    const meta = await getMeta(room);
    if (!meta || !okGid(gid) || ![0, 1].includes(idx)) throw E("잘못된 요청");
    const N = meta.size;
    if (!isInt(x) || !isInt(y) || Math.abs(x) > N || Math.abs(y) > N) throw E("좌표평면 밖의 점이에요");
    const s = await loadGame(room, gid);
    if (!s) throw E("게임이 없어요", 404);
    if (s.quit || s.winner !== null) throw E("게임이 끝났어요", 409);
    if (!s.hides[0] || !s.hides[1]) throw E("아직 둘 다 숨기지 않았어요", 409);
    const n = s.moves.length;
    if ((s.g.first + n) % 2 !== idx) throw E("상대 차례예요", 409);
    if (s.moves.some(m => m.by === idx && m.x === x && m.y === y)) throw E("이미 주문한 좌표예요", 409);
    const res = classify({ x, y }, s.hides[1 - idx]);
    if (!(await putNew(R(room, `m/${gid}/${pad(n)}`), { by: idx, x, y, res }))) throw E("잠시 후 다시 눌러 주세요", 409);
    if (res === "J") {
      const all = [...s.moves, { n, by: idx, x, y, res }];
      const guesses = [0, 1].map(i => all.filter(m => m.by === i).length);
      const champ = [0, 1].map(i => all.filter(m => m.by === i && m.res === "P").length);
      await putNew(R(room, `r/${gid}`), { mode: "pvp", players: s.g.players, winner: idx, guesses, champ, at: Date.now() });
      await Promise.all(s.g.players.map(p => setP(room, p, { state: "lobby" })));
    }
    return { ok: true, res };
  },

  async quit({ room, gid, idx }) {
    const meta = await getMeta(room);
    if (!meta || !okGid(gid) || ![0, 1].includes(idx)) throw E("잘못된 요청");
    const s = await loadGame(room, gid);
    if (!s) return { ok: true };
    if (s.winner === null) {
      await putNew(R(room, `q/${gid}`), { by: idx });
      await Promise.all(s.g.players.map(p => setP(room, p, { state: "lobby" })));
    }
    return { ok: true };
  },

  // ── 컴퓨터와 연습한 결과
  async submit(body) {
    const room = body.room, name = cleanName(body.name);
    const meta = await getMeta(room);
    if (!meta || !name) throw E("방 또는 이름이 없어요", 404);
    const total = (2 * meta.size + 1) ** 2;
    const { win, guesses, champ } = body;
    if (typeof win !== "boolean" || !isInt(guesses) || guesses < 1 || guesses > total || !isInt(champ) || champ < 0 || champ > 4)
      throw E("결과 값이 올바르지 않아요");
    await set(R(room, `r/cpu${rid()}`), {
      mode: "cpu", players: [name, "컴퓨터"], winner: win ? 0 : 1,
      guesses: [guesses, null], champ: [champ, null], at: Date.now(),
    });
    await setP(room, name, { state: "lobby" });
    return { ok: true };
  },

  // ── 선생님: 결과 보기 / 삭제
  async list(body) {
    const meta = await getMeta(body.room);
    if (!meta) throw E("없는 방이에요", 404);
    if ((await sha(String(body.key || ""))) !== meta.hash) throw E("이 방을 만든 선생님만 볼 수 있어요", 403);
    const [rs, ps] = await Promise.all([get(R(body.room, "r")), get(R(body.room, "p"))]);
    const rows = Object.entries(rs.val() || {}).map(([id, v]) => ({ id, ...v })).filter(r => r.players);
    const players = Object.values(ps.val() || {});
    // Firebase는 null이 든 배열 칸을 비워서 돌려주므로 길이 2로 맞춤
    rows.forEach(r => ["guesses", "champ"].forEach(f => { if (r[f]) r[f] = [r[f][0] ?? null, r[f][1] ?? null]; }));
    return { size: meta.size, rows, players };
  },

  async delete(body) {
    const room = body.room;
    const meta = await getMeta(room);
    if (!meta) throw E("없는 방이에요", 404);
    if ((await sha(String(body.key || ""))) !== meta.hash) throw E("이 방을 만든 선생님만 지울 수 있어요", 403);
    const patch = {};
    for (const p of ["r", "p", "w", "c", "g", "h", "m", "q"]) patch[p] = null;
    await update(R(room), patch);
    return { ok: true };
  },
};

window.__jjApi = async function (action, body) {
  const f = A[action];
  if (!f) throw E("알 수 없는 요청", 404);
  try { return await f(body || {}); }
  catch (e) {
    if (e.status) throw e;
    console.error(e);
    throw E("서버에 연결하지 못했어요. 다시 시도해 주세요", 500);
  }
};
window.dispatchEvent(new Event("jj-api-ready"));
