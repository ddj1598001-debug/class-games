// 반응속도 게임(중1·중3) 공용 서버 역할 — Netlify 함수 대신 Firebase 실시간 데이터베이스를 씀
// 각 게임 index.html에서 makeApi({...})로 만들어 window.__rxApi 에 넣고, 기존 api(action, body)가 이를 부름.
import { db, ref, get, set, update, remove } from "../firebase-config.js";
import { runTransaction } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js";

export function makeApi({ prefix, trials = 5, min = 100, max = 3000, errMode = "code" }) {
  const R = (room, path = "") => ref(db, `rooms/${prefix}${room}${path ? "/" + path : ""}`);
  const okRoom = r => typeof r === "string" && /^\d{4}$/.test(r);
  const cleanName = n => (typeof n === "string" ? n.trim().replace(/\s+/g, " ").slice(0, 20) : "");
  const k = name => encodeURIComponent(name).replace(/\./g, "%2E");
  const rid = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

  // errMode "code": 메시지에 오류 코드(range, noroom …), "status": 메시지에 상태 번호("404") — 각 게임 화면이 기대하는 방식
  const E = (code, status) => Object.assign(new Error(errMode === "status" ? String(status) : code), { status });

  async function sha(s) {
    const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
  }
  async function putNew(r, val) {
    const t = await runTransaction(r, cur => (cur === null ? val : undefined), { applyLocally: false });
    return t.committed;
  }
  const getMeta = async room => (okRoom(room) ? (await get(R(room, "meta"))).val() : null);
  async function auth(room, key) {
    const meta = await getMeta(room);
    if (!meta) throw E("noroom", 404);
    if ((await sha(String(key || ""))) !== meta.hash) throw E("auth", 403);
  }

  const A = {
    async check({ room }) { return { ok: !!(await getMeta(room)) }; },

    async room({ key }) {
      if (typeof key !== "string" || key.length < 16) throw E("bad", 400);
      const hash = await sha(key);
      for (let i = 0; i < 30; i++) {
        const room = String(1000 + Math.floor(Math.random() * 9000));
        if (await putNew(R(room, "meta"), { hash, at: Date.now() })) return { room };
      }
      throw E("server", 500);
    },

    async join({ room, name }) {
      name = cleanName(name);
      if (!name) throw E("bad", 400);
      if (!(await getMeta(room))) throw E("noroom", 404);
      await runTransaction(R(room, `p/${k(name)}`), cur => cur || { name, at: Date.now(), done: false });
      return { ok: true };
    },

    async submit({ room, name, times, src }) {
      name = cleanName(name);
      if (!name) throw E("bad", 400);
      if (!(await getMeta(room))) throw E("noroom", 404);
      if (!Array.isArray(times) || times.length !== trials) throw E("times", 400);
      if (!times.every(t => Number.isInteger(t) && t >= min && t <= max)) throw E("range", 400);
      const avg = Math.round((times.reduce((a, b) => a + b, 0) / trials) * 10) / 10;
      const row = { name, times, avg, at: Date.now() };
      if (src === "code") row.src = "code";
      await set(R(room, `r/${rid()}`), row);
      await runTransaction(R(room, `p/${k(name)}`), cur => ({ ...(cur || { name, at: Date.now() }), done: true }));
      return { ok: true };
    },

    async list({ room, key }) {
      await auth(room, key);
      const [rs, ps] = await Promise.all([get(R(room, "r")), get(R(room, "p"))]);
      const rows = Object.entries(rs.val() || {}).map(([id, v]) => ({ id, ...v }));
      return { rows, players: Object.values(ps.val() || {}) };
    },

    async delete({ room, key, all, ids, names }) {
      await auth(room, key);
      if (all) { await update(R(room), { r: null, p: null }); return { ok: true }; }
      const patch = {};
      (Array.isArray(ids) ? ids : []).forEach(id => { if (/^[a-z0-9]{6,20}$/.test(id)) patch[`r/${id}`] = null; });
      (Array.isArray(names) ? names : []).forEach(n => { const c = cleanName(n); if (c) patch[`p/${k(c)}`] = null; });
      if (Object.keys(patch).length) await update(R(room), patch);
      return { ok: true };
    },
  };

  // 예전 주소 방식("check?room=1234")도 그대로 받기
  return async function (action, body) {
    let a = String(action), b = body || {};
    const qi = a.indexOf("?");
    if (qi >= 0) { b = { ...Object.fromEntries(new URLSearchParams(a.slice(qi + 1))), ...b }; a = a.slice(0, qi); }
    const f = A[a];
    if (!f) throw E("unknown", 404);
    try { return await f(b); }
    catch (e) { if (e.status) throw e; console.error(e); throw E("server", 500); }
  };
}
