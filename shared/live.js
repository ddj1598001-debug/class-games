// 보드게임 공용 '수업 방' 기능
//  - 주소에 ?room=1234 가 없으면: 혼자 하기 + 위쪽 '수업 방 만들기' 버튼(선생님)
//  - 선생님이 방을 만들면: 게임은 숨기고 방 번호·QR·참여 현황·결과표만 실시간으로 보여 줌
//  - 학생(QR로 ?room=1234 접속): 번호·이름 입력 후 입장, 게임 결과가 선생님 화면으로 자동 전송
// 게임 쪽에서는 결과가 나올 때마다 window.liveReport({ key, label, win }) 를 부르면 됨
//   key  : 순위용 숫자(작을수록 좋음, 기록이 없으면 null)   label : 표에 보일 기록 글자   win : 이겼으면 true
import { db, ref, get, set, update, remove, onValue, onDisconnect } from "../firebase-config.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const kOf = name => encodeURIComponent(name).replace(/\./g, "%2E");

export function setupLive(opt) {
  // opt: { id: "baseball", title: "숫자야구", bestLabel: "최고 기록", showWins: false, hint: "..." }
  const R = (room, path = "") => ref(db, `rooms/bg${opt.id}${room}${path ? "/" + path : ""}`);
  const qs = new URLSearchParams(location.search);
  const room = qs.get("room");
  const LS = "live-teacher-" + opt.id;
  const css = document.createElement("style");
  css.textContent = `
  .lv-bar{max-width:1000px;margin:0 auto 12px;padding:0 16px}
  .lv-bar .in{display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:var(--pl);border:1px solid var(--p);border-radius:14px;padding:10px 14px;font-weight:700}
  .lv-bar .in .note{font-weight:400}
  .lv-modal{position:fixed;inset:0;background:rgba(34,34,34,.55);display:grid;place-items:center;z-index:20;padding:16px}
  .lv-modal .box{max-width:420px;width:100%;text-align:center}
  .lv-modal input{font:inherit;font-size:1.2rem;padding:12px;border:2px solid var(--line);border-radius:12px;width:100%;margin:12px 0}
  .lv-t{max-width:1000px;margin:0 auto;padding:0 16px 40px}
  .lv-top{display:grid;grid-template-columns:1fr 260px;gap:14px}
  @media(max-width:760px){.lv-top{grid-template-columns:1fr}}
  .lv-code{font-size:3.4rem;font-weight:900;letter-spacing:.12em;color:var(--p);line-height:1.1}
  .lv-qr{display:grid;place-items:center;background:#fff;border-radius:14px;padding:10px;cursor:pointer}
  .lv-qr img,.lv-qr canvas{max-width:100%;height:auto}
  .lv-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
  .lv-chip{border:1px solid var(--line);border-radius:999px;padding:4px 10px;font-size:.92rem;background:#fff}
  .lv-chip.done{background:var(--pl);border-color:var(--p)}
  .lv-chip.off{opacity:.45}
  .lv-tb{width:100%;border-collapse:collapse;margin-top:8px}
  .lv-tb th,.lv-tb td{padding:8px 6px;border-bottom:1px solid var(--line);text-align:center}
  .lv-tb th{background:var(--card)}
  .lv-tb tr.r1 td{background:var(--p)} .lv-tb tr.r2 td,.lv-tb tr.r3 td{background:var(--pl)}
  .lv-big{position:fixed;inset:0;background:#fff;display:none;place-items:center;z-index:30;cursor:pointer;text-align:center}
  .lv-big.show{display:grid}
  `;
  document.head.appendChild(css);
  const main = document.querySelector("main");
  const header = document.querySelector("header");
  const bar = document.createElement("div"); bar.className = "lv-bar";
  header.after(bar);

  function loadQR() {
    return window.QRCode ? Promise.resolve() : new Promise(res => {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
      s.onload = res; s.onerror = res; document.head.appendChild(s);
    });
  }
  function drawQR(el, url, size) {
    el.innerHTML = "";
    try { new QRCode(el, { text: url, width: size, height: size, colorDark: "#222222", colorLight: "#ffffff", correctLevel: QRCode.CorrectLevel.M }); }
    catch (e) { el.innerHTML = `<div class="note" style="word-break:break-all">${esc(url)}</div>`; }
  }

  // ───────── 학생 ─────────
  if (room) {
    window.liveReport = () => {};
    const box = document.createElement("div"); box.className = "lv-modal";
    box.innerHTML = `<div class="box"><div class="note">방 번호 ${esc(room)}</div><h2 style="margin:6px 0">${esc(opt.title)} 입장</h2>
      <div class="note">번호와 이름을 적어 주세요. (예: 12 김하늘)</div>
      <input id="lvName" maxlength="20" placeholder="번호 이름" autocomplete="off">
      <button class="p" id="lvGo" style="width:100%;font-size:1.1rem">입장하기</button>
      <div id="lvErr" class="note" style="margin-top:8px"></div></div>`;
    document.body.appendChild(box);
    const saved = sessionStorage.getItem("live-name-" + opt.id + room);
    async function enter(name) {
      name = name.trim().replace(/\s+/g, " ").slice(0, 20);
      if (!name) return;
      box.querySelector("#lvErr").textContent = "확인하는 중…";
      try {
        const meta = (await get(R(room, "meta"))).val();
        if (!meta) { box.querySelector("#lvErr").textContent = "방을 찾을 수 없어요. 선생님 화면의 QR을 다시 찍어 주세요."; return; }
        const me = R(room, "p/" + kOf(name));
        const cur = (await get(me)).val();
        await update(me, { name, online: true, seen: Date.now(), ...(cur ? {} : { plays: 0, wins: 0, at: Date.now() }) });
        onDisconnect(me).update({ online: false });
        sessionStorage.setItem("live-name-" + opt.id + room, name);
        box.remove();
        bar.innerHTML = `<div class="in">🙋 ${esc(name)} <span class="note">· 방 ${esc(room)} · 게임 결과가 선생님 화면으로 자동으로 가요</span></div>`;
        window.liveReport = async r => {
          try {
            const c = (await get(me)).val() || {};
            const patch = { plays: (c.plays || 0) + 1, last: r.label, seen: Date.now(), online: true };
            if (r.win) patch.wins = (c.wins || 0) + 1;
            if (r.key != null && (c.bestKey == null || r.key < c.bestKey)) { patch.bestKey = r.key; patch.best = r.label; }
            await update(me, patch);
          } catch (e) { console.warn(e); }
        };
      } catch (e) { box.querySelector("#lvErr").textContent = "연결에 실패했어요. 잠시 뒤 다시 눌러 주세요."; }
    }
    box.querySelector("#lvGo").onclick = () => enter(box.querySelector("#lvName").value);
    box.querySelector("#lvName").addEventListener("keydown", e => { if (e.key === "Enter") enter(e.target.value); });
    if (saved) enter(saved);
    return;
  }

  // ───────── 혼자 하기 / 선생님 ─────────
  window.liveReport = () => {};
  const tv = document.createElement("div"); tv.className = "lv-t"; tv.hidden = true;
  main.after(tv);
  const big = document.createElement("div"); big.className = "lv-big"; document.body.appendChild(big);
  big.onclick = () => big.classList.remove("show");
  let off = null;

  function solo() {
    if (off) { off(); off = null; }
    tv.hidden = true; main.hidden = false;
    bar.innerHTML = `<div class="in">👩‍🏫 수업에서 쓰려면 <button class="p" id="lvMake">수업 방 만들기</button>
      <span class="note">QR로 학생들이 들어오고, 결과가 선생님 화면에 실시간으로 모여요. 지금은 혼자 해 보기 화면이에요.</span></div>`;
    bar.querySelector("#lvMake").onclick = make;
  }
  async function make() {
    for (let i = 0; i < 30; i++) {
      const code = String(1000 + Math.floor(Math.random() * 9000));
      if ((await get(R(code, "meta"))).val()) continue;
      await set(R(code, "meta"), { at: Date.now(), game: opt.id });
      localStorage.setItem(LS, code);
      return teacher(code);
    }
  }
  async function teacher(code) {
    main.hidden = true; tv.hidden = false;
    bar.innerHTML = "";
    const url = location.origin + location.pathname + "?room=" + code;
    tv.innerHTML = `
      <div class="lv-top">
        <div class="box">
          <div class="note">${esc(opt.title)} · 수업 방 번호</div>
          <div class="lv-code">${code}</div>
          <div class="note" style="margin:6px 0 10px">학생은 QR을 찍고 번호·이름을 적어 들어와요. ${esc(opt.hint || "")}</div>
          <div class="row"><b id="lvCnt">참여 0명 · 기록 0명</b><span style="flex:1"></span>
            <button id="lvNew">새 수업 방</button><button id="lvDel">전체 삭제</button><button id="lvSolo">혼자 해 보기</button></div>
          <div class="lv-chips" id="lvChips"></div>
        </div>
        <div class="box"><div class="lv-qr" id="lvQr" title="눌러서 크게 보기"></div><div class="note" style="text-align:center;margin-top:6px">QR을 누르면 크게 보여요</div></div>
      </div>
      <div class="box"><b>🏆 실시간 결과</b>
        <table class="lv-tb"><thead><tr><th>순위</th><th>번호/이름</th><th>판 수</th>${opt.showWins ? "<th>이긴 판</th>" : ""}${opt.noBest ? "" : `<th>${esc(opt.bestLabel || "최고 기록")}</th>`}<th>${esc(opt.lastLabel || "최근 기록")}</th></tr></thead><tbody id="lvRows"></tbody></table>
      </div>`;
    await loadQR();
    drawQR(tv.querySelector("#lvQr"), url, 220);
    tv.querySelector("#lvQr").onclick = () => { big.innerHTML = `<div><div class="lv-code">${code}</div><div id="lvBigQr" style="margin-top:12px"></div><div class="note">${esc(url)}</div></div>`; big.classList.add("show"); drawQR(big.querySelector("#lvBigQr"), url, Math.min(innerWidth, innerHeight) * 0.6 | 0); };
    tv.querySelector("#lvSolo").onclick = () => { localStorage.removeItem(LS); solo(); };
    tv.querySelector("#lvNew").onclick = () => { localStorage.removeItem(LS); make(); };
    tv.querySelector("#lvDel").onclick = async () => { await remove(R(code)); localStorage.removeItem(LS); solo(); };
    if (off) off();
    off = onValue(R(code, "p"), snap => {
      const ps = Object.values(snap.val() || {});
      const played = ps.filter(p => p.plays > 0);
      tv.querySelector("#lvCnt").textContent = `참여 ${ps.length}명 · 기록 ${played.length}명`;
      tv.querySelector("#lvChips").innerHTML = ps.sort((a, b) => (a.at || 0) - (b.at || 0))
        .map(p => `<span class="lv-chip ${p.plays > 0 ? "done" : ""} ${p.online === false ? "off" : ""}">${esc(p.name)}${p.plays > 0 ? " ✓" : ""}</span>`).join("") || `<span class="note">아직 들어온 학생이 없어요</span>`;
      const rows = played.sort((a, b) => (opt.showWins ? (b.wins || 0) - (a.wins || 0) : 0) || ((a.bestKey ?? 1e15) - (b.bestKey ?? 1e15)) || b.plays - a.plays);
      tv.querySelector("#lvRows").innerHTML = rows.map((p, i) => `<tr class="r${i + 1}"><td>${i + 1}</td><td>${esc(p.name)}</td><td>${p.plays}</td>${opt.showWins ? `<td>${p.wins || 0}</td>` : ""}${opt.noBest ? "" : `<td>${esc(p.best ?? "-")}</td>`}<td>${esc(p.last ?? "-")}</td></tr>`).join("")
        || `<tr><td colspan="${4 + (opt.showWins ? 1 : 0) + (opt.noBest ? 0 : 1)}" class="note">아직 기록이 없어요</td></tr>`;
    });
  }

  const savedRoom = localStorage.getItem(LS);
  if (savedRoom) get(R(savedRoom, "meta")).then(s => s.val() ? teacher(savedRoom) : (localStorage.removeItem(LS), solo())).catch(solo);
  else solo();
}
