// 수학 연구소 탈출 — 서버 역할 (Netlify 함수 → Firebase 실시간 데이터베이스로 옮김)
// index.html의 api(action, body)가 부릅니다. 규칙은 예전 서버와 같습니다.
import { db, ref, get, set, update } from "../firebase-config.js";
import { runTransaction } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js";

const R = (room, path = "") => ref(db, `rooms/esc${room}${path ? "/" + path : ""}`);
const okRoom = r => typeof r === "string" && /^\d{4}$/.test(r);
const okName = n => typeof n === "string" && n.trim().length > 0 && n.trim().length <= 20;
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const k = name => encodeURIComponent(name).replace(/\./g, "%2E");
const rid = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);
// 화면 코드는 오류를 상태 번호(예: "404")로 받음
const E = status => Object.assign(new Error(String(status)), { status });

async function sha(t) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
const hasRoom = async room => okRoom(room) && (await get(R(room, "meta"))).exists();
async function auth(room, key) {
  if (!okRoom(room) || typeof key !== "string" || key.length < 8) return false;
  const m = (await get(R(room, "meta"))).val();
  return !!m && m.hash === (await sha(key));
}

const A = {
  async check({ room }) { return { ok: await hasRoom(room) }; },

  async room({ key }) {
    if (typeof key !== "string" || key.length < 8) throw E(400);
    const hash = await sha(key);
    for (let i = 0; i < 30; i++) {
      const room = String(1000 + Math.floor(Math.random() * 9000));
      const t = await runTransaction(R(room, "meta"), cur => (cur === null ? { hash, at: Date.now() } : undefined), { applyLocally: false });
      if (t.committed) return { room };
    }
    throw E(503);
  },

  async join({ room, name }) {
    if (!okRoom(room) || !okName(name)) throw E(400);
    if (!(await hasRoom(room))) throw E(404);
    name = name.trim();
    let old = null;
    await runTransaction(R(room, `p/${k(name)}`), cur => {
      old = cur;
      return cur || { name, at: Date.now(), stage: 0, solved: 0, wrong: 0, hints: 0, sec: 0, done: false };
    });
    return { ok: true, prev: old || null };
  },

  async progress(b) {
    if (!okRoom(b.room) || !okName(b.name)) throw E(400);
    if (!int(b.stage, 0, 6) || !int(b.solved, 0, 18) || !int(b.wrong, 0, 9999) || !int(b.hints, 0, 18) || !int(b.sec, 0, 36000)) throw E(400);
    if (!(await hasRoom(b.room))) throw E(404);
    const name = b.name.trim();
    const done = b.stage === 6 && b.solved === 18;
    const rec = { name, at: Date.now(), stage: b.stage, solved: b.solved, wrong: b.wrong, hints: b.hints, sec: b.sec, done };
    await set(R(b.room, `p/${k(name)}`), rec);
    if (done) await set(R(b.room, `r/${rid()}`), rec);
    return { ok: true };
  },

  async list({ room, key }) {
    if (!(await auth(room, key))) throw E(403);
    return { players: Object.values((await get(R(room, "p"))).val() || {}) };
  },

  async delete({ room, key }) {
    if (!(await auth(room, key))) throw E(403);
    await update(R(room), { p: null, r: null });
    return { ok: true };
  },
};

window.__escApi = async function (action, body) {
  let a = String(action), b = body || {};
  const qi = a.indexOf("?");
  if (qi >= 0) { b = { ...Object.fromEntries(new URLSearchParams(a.slice(qi + 1))), ...b }; a = a.slice(0, qi); }
  const f = A[a];
  if (!f) throw E(404);
  try { return await f(b); }
  catch (e) { if (e.status) throw e; console.error(e); throw E(500); }
};
window.dispatchEvent(new Event("esc-api-ready"));
