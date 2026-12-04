import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore, collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot, writeBatch, getDocs
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

/* ============================================================
   1. CẤU HÌNH — thay bằng thông tin Firebase của bạn
   ============================================================ */
const firebaseConfig = {
  apiKey: "AIzaSyBzgapjppEmgnA0t4Z3PGrPS2Pj3BzNBxE",
  authDomain: "task-list-56bf4.firebaseapp.com",
  projectId: "task-list-56bf4",
  storageBucket: "task-list-56bf4.firebasestorage.app",
  messagingSenderId: "663267257878",
  appId: "1:663267257878:web:246b2dd1c61c4fa7f58f37"
};
// UID của quản trị viên (người duy nhất được thêm/sửa/xóa).
// Lấy ở Firebase Console → Authentication → Users → cột "User UID"
const OWNER_UID = "f0l6OIq07vRo2G2Ue1spXltf2pE2";

/* ============================================================
   2. KHỞI TẠO
   ============================================================ */
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);
const tasksCol = collection(db, "tasks");

const $ = id => document.getElementById(id);
const labels = { done: "完了", doing: "作業中", todo: "これから" };
const STATUS_COLOR = { done: "var(--green)", doing: "var(--blue)", todo: "var(--orange)" };

let tasks = [];
let editingId = null;
let isOwner = false;

// Chế độ xem timeline: pxPerDay = độ rộng (px) của 1 ngày trên biểu đồ
const MODES = {
  day:   { pxPerDay: 720 },  // theo ngày: mốc 3 giờ
  week:  { pxPerDay: 110 },  // theo tuần: mốc từng ngày
  month: { pxPerDay: 26 }    // theo tháng: mốc ngày 1/8/15/22
};
let viewMode = "day";
try { const m = localStorage.getItem("timelineMode"); if (MODES[m]) viewMode = m; } catch (e) {}
let scrollToNow = true; // true: sau khi vẽ sẽ cuộn tới vị trí hiện tại
const NAME_COL = 130;   // độ rộng cột tên tác vụ (khớp với CSS)

/* ============================================================
   3. TIỆN ÍCH
   ============================================================ */
const nowLocal = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dateText = s => (s ? s.replace("T", " ") : "未設定");
const historyText = iso => new Date(iso).toLocaleString("ja-JP", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

/* ============================================================
   4. XÁC THỰC
   ============================================================ */
$("loginBtn").onclick = () => signInWithPopup(auth, new GoogleAuthProvider()).catch(e => alert("ログインに失敗しました: " + e.message));
$("logoutBtn").onclick = () => signOut(auth);

onAuthStateChanged(auth, user => {
  isOwner = !!user && user.uid === OWNER_UID;
  $("loginBtn").hidden = !!user;
  $("logoutBtn").hidden = !user;
  $("clearAll").hidden = !isOwner;
  $("formPanel").hidden = !isOwner;
  $("viewOnlyBanner").hidden = isOwner;
  $("userInfo").textContent = user ? (isOwner ? "管理者：" : "閲覧のみ：") + user.email : "";
  if (!isOwner) resetForm();
  render();
});

/* ============================================================
   5. ĐỒNG BỘ DỮ LIỆU REALTIME (ai mở trang cũng thấy)
   ============================================================ */
onSnapshot(
  tasksCol,
  snap => {
    tasks = snap.docs.map(d => ({ id: d.id, history: [], ...d.data() }));
    render();
  },
  err => {
    console.error(err);
    $("taskList").innerHTML = `<div class="empty">データを読み込めません。Firebase の設定を確認してください。</div>`;
  }
);

/* ============================================================
   6. THAO TÁC (chỉ chủ sở hữu)
   ============================================================ */
function resetForm() {
  editingId = null;
  $("taskForm").reset();
  $("start").value = nowLocal();
  $("formTitle").textContent = "タスクを追加";
  $("saveBtn").textContent = "追加する";
  $("cancelEdit").hidden = true;
}

$("taskForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (!isOwner) return;
  const start = $("start").value, end = $("end").value;
  if (end && new Date(end) < new Date(start)) {
    alert("終了日時は開始日時より後に設定してください。");
    return;
  }
  const item = {
    updatedAt: new Date().toISOString(),
    name: $("taskName").value.trim(),
    assignee: $("assignee").value.trim(),
    status: $("status").value,
    start, end,
    memo: $("memo").value.trim()
  };
  try {
    if (editingId) {
      const old = tasks.find(t => t.id === editingId);
      const history = [...(old?.history || [])];
      if (old && old.status !== item.status) {
        history.push({ from: old.status, to: item.status, at: new Date().toISOString() });
      }
      await updateDoc(doc(db, "tasks", editingId), { ...item, history });
    } else {
      await addDoc(tasksCol, { ...item, history: [] });
    }
    resetForm();
  } catch (err) {
    alert("保存に失敗しました: " + err.message);
  }
});

$("cancelEdit").onclick = resetForm;
$("filter").onchange = render;

$("clearAll").onclick = async () => {
  if (!isOwner || !confirm("すべてのタスクを削除します。よろしいですか？")) return;
  try {
    const snap = await getDocs(tasksCol);
    const batch = writeBatch(db);
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    resetForm();
  } catch (err) {
    alert("削除に失敗しました: " + err.message);
  }
};

function editTask(id) {
  const t = tasks.find(x => x.id === id);
  if (!t) return;
  editingId = id;
  $("taskName").value = t.name;
  $("assignee").value = t.assignee || "";
  $("status").value = t.status;
  $("start").value = t.start;
  $("end").value = t.end || "";
  $("memo").value = t.memo || "";
  $("formTitle").textContent = "タスクを編集";
  $("saveBtn").textContent = "変更を保存";
  $("cancelEdit").hidden = false;
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function cycleStatus(id) {
  const t = tasks.find(x => x.id === id);
  if (!t) return;
  const order = ["todo", "doing", "done"];
  const next = order[(order.indexOf(t.status) + 1) % 3];
  const update = {
    status: next,
    updatedAt: new Date().toISOString(),
    history: [...(t.history || []), { from: t.status, to: next, at: new Date().toISOString() }]
  };
  if (next === "done" && !t.end) update.end = nowLocal();
  try { await updateDoc(doc(db, "tasks", id), update); }
  catch (err) { alert("更新に失敗しました: " + err.message); }
}

async function removeTask(id) {
  if (!confirm("このタスクを削除しますか？")) return;
  try { await deleteDoc(doc(db, "tasks", id)); }
  catch (err) { alert("削除に失敗しました: " + err.message); }
}

// Bắt sự kiện nút trong danh sách (module không dùng được onclick inline)
$("taskList").addEventListener("click", e => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  if (btn.dataset.action === "toggleDone") { toggleDone(); return; } // ai cũng bấm được
  if (!isOwner) return;
  const { action, id } = btn.dataset;
  if (action === "cycle") cycleStatus(id);
  else if (action === "edit") editTask(id);
  else if (action === "remove") removeTask(id);
});

/* Thứ tự hiển thị: 作業中 (đang làm) trên cùng → これから (sắp làm) → 完了 (xong).
   Trong cùng nhóm: đang làm / sắp làm xếp theo ngày bắt đầu cũ → mới,
   còn "完了" xếp mới nhất lên trước để task cũ trôi xuống dưới. */
const LIST_LIMIT = 5;      // số task (ngoài 作業中) hiển thị khi thu gọn: các task thao tác gần nhất
let listExpanded = false;  // true: hiện tất cả task

// Thời điểm task được thao tác gần nhất (thêm / sửa / đổi trạng thái).
// Task cũ chưa có updatedAt thì dùng lần đổi trạng thái cuối, hoặc ngày bắt đầu.
function touchedAt(t) {
  if (t.updatedAt) return new Date(t.updatedAt).getTime() || 0;
  const h = t.history || [];
  const last = h.length ? h[h.length - 1] : null;
  return new Date(last ? last.at : t.start).getTime() || 0;
}

// Khi thu gọn: 作業中 (đang làm) LUÔN hiển thị; các nhóm còn lại (これから, 完了)
// chỉ giữ LIST_LIMIT task thao tác gần nhất. Thứ tự hiển thị vẫn theo sortTasks.
const isRest = t => t.status !== "doing";
function hiddenCount(list) { return Math.max(0, list.filter(isRest).length - LIST_LIMIT); }
function collapseList(sorted) {
  if (listExpanded || hiddenCount(sorted) === 0) return sorted;
  const keep = new Set(
    sorted.filter(isRest).sort((x, y) => touchedAt(y) - touchedAt(x)).slice(0, LIST_LIMIT)
  );
  return sorted.filter(t => !isRest(t) || keep.has(t));
}

// Bấm nút: đổi chế độ nhưng giữ nguyên vị trí cuộn của trang
function toggleDone() {
  listExpanded = !listExpanded;
  render();
}

const STATUS_ORDER = { doing: 0, todo: 1, done: 2 };
function sortTasks(list) {
  return [...list].sort((a, b) => {
    const byStatus = (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9);
    if (byStatus) return byStatus;
    const byStart = (a.start || "").localeCompare(b.start || "");
    return a.status === "done" ? -byStart : byStart;
  });
}

/* ============================================================
   7. HIỂN THỊ
   ============================================================ */
function render() {
  const scrollY = window.scrollY; // nhớ vị trí cuộn để trang không bị nhảy khi vẽ lại

  const count = s => tasks.filter(t => t.status === s).length;
  $("doneCount").textContent = count("done");
  $("doingCount").textContent = count("doing");
  $("todoCount").textContent = count("todo");

  const f = $("filter").value;
  const filtered = sortTasks(tasks.filter(t => f === "all" || t.status === f));
  const shown = collapseList(filtered);

  // Nút mở rộng/thu gọn khi có nhiều hơn LIST_LIMIT task (không tính 作業中)
  const hidden = hiddenCount(filtered);
  const toggle = filtered.filter(isRest).length > LIST_LIMIT
    ? `<div class="more-wrap"><button class="secondary small" data-action="toggleDone">${
        listExpanded ? "折りたたむ" : `すべて表示（残り${hidden}件）`
      }</button></div>`
    : "";

  $("taskList").innerHTML = shown.length
    ? shown.map(taskHTML).join("") + toggle
    : '<div class="empty">タスクはまだ登録されていません。</div>';

  // Ghi chú dưới timeline
  const note = $("timelineNote");
  const hiddenAll = hiddenCount(tasks);
  if (tasks.filter(isRest).length > LIST_LIMIT) {
    note.hidden = false;
    note.innerHTML = `<button class="secondary small" data-action="toggleDone">${
      listExpanded ? "折りたたむ" : `すべて表示（残り${hiddenAll}件）`
    }</button>`;
  } else {
    note.hidden = true;
  }

  renderTimeline();

  // Giữ nguyên vị trí cuộn của trang
  if (window.scrollY !== scrollY) window.scrollTo(0, scrollY);
}

function taskHTML(t) {
  const hist = t.history || [];
  const buttons = isOwner
    ? `<div class="task-buttons">
         <button class="secondary small" data-action="cycle" data-id="${esc(t.id)}">状態を変更</button>
         <button class="secondary small" data-action="edit" data-id="${esc(t.id)}">編集</button>
         <button class="danger small" data-action="remove" data-id="${esc(t.id)}">削除</button>
       </div>`
    : "";
  const historyList = hist.length
    ? `<ol class="history-list">${hist.map(h =>
        `<li><span>${historyText(h.at)}</span>：<span class="history-change">${labels[h.from] || h.from} → ${labels[h.to] || h.to}</span></li>`
      ).join("")}</ol>`
    : '<div class="note">変更履歴はまだありません。</div>';

  return `<article class="task ${t.status}">
    <div>
      <div class="task-title">${esc(t.name)} <span class="pill">${labels[t.status]}</span></div>
      <div class="meta">
        <span>依頼者：${esc(t.assignee || "未入力")}</span>
        <span>開始：${esc(dateText(t.start))}</span>
        <span>終了：${esc(dateText(t.end))}</span>
        ${t.memo ? `<span>メモ：${esc(t.memo)}</span>` : ""}
      </div>
    </div>
    ${buttons}
    <details class="history">
      <summary>ステータス変更履歴（${hist.length}件）</summary>
      ${historyList}
    </details>
  </article>`;
}

function renderTimeline() {
  const root = $("timeline");
  const prevScroll = root.scrollLeft;
  if (!tasks.length) {
    root.innerHTML = '<div class="empty">タスクを追加すると、ここにタイムラインが表示されます。</div>';
    return;
  }
  const D = 86400000;
  const sod = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }; // 0:00 của ngày

  const shown = collapseList(sortTasks(tasks)); // timeline thu gọn giống danh sách
  const dates = shown
    .flatMap(t => [new Date(t.start).getTime(), new Date(t.end || nowLocal()).getTime()])
    .filter(Number.isFinite);
  const lo = Math.min(...dates), hi = Math.max(...dates);
  let min, max;
  if (viewMode === "week") {
    // Hiển thị trọn tuần: từ thứ Hai 0:00 đến hết Chủ Nhật
    const monday = ms => {
      const d = new Date(ms);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      return d;
    };
    min = monday(lo).getTime();
    const end = monday(hi);
    end.setDate(end.getDate() + 7);
    max = end.getTime();
  } else if (viewMode === "month") {
    // Hiển thị trọn tháng: từ ngày 1 đến hết tháng cuối
    const a = new Date(lo), b = new Date(hi);
    min = new Date(a.getFullYear(), a.getMonth(), 1).getTime();
    max = new Date(b.getFullYear(), b.getMonth() + 1, 1).getTime();
  } else {
    min = sod(lo - D / 4);
    max = sod(hi + D / 4) + D;
  }
  const span = max - min;
  const trackPx = Math.round((span / D) * MODES[viewMode].pxPerDay);
  const pct = t => ((t - min) / span) * 100;

  // --- Tạo các mốc thời gian theo chế độ xem ---
  const ticks = []; // { t, major, cls, html }
  const fmtDay = d => d.toLocaleDateString("ja-JP", { month: "numeric", day: "numeric" });
  if (viewMode === "day") {
    for (const d = new Date(min); d.getTime() <= max; d.setHours(d.getHours() + 3)) {
      const hhmm = d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
      ticks.push({ t: d.getTime(), major: d.getHours() === 0, html: `${fmtDay(d)}<small>${hhmm}</small>` });
    }
  } else if (viewMode === "week") {
    for (const d = new Date(min); d.getTime() < max; d.setDate(d.getDate() + 1)) {
      const wd = d.toLocaleDateString("ja-JP", { weekday: "short" });
      const cls = d.getDay() === 0 ? "sun" : d.getDay() === 6 ? "sat" : "";
      ticks.push({ t: d.getTime(), major: d.getDay() === 1, cls, html: `${fmtDay(d)}<small>(${wd})</small>` });
    }
  } else {
    const first = new Date(min);
    for (const m = new Date(first.getFullYear(), first.getMonth(), 1); m.getTime() < max; m.setMonth(m.getMonth() + 1)) {
      for (const day of [1, 8, 15, 22]) {
        const d = new Date(m.getFullYear(), m.getMonth(), day);
        if (d.getTime() < min || d.getTime() >= max) continue;
        ticks.push({
          t: d.getTime(), major: day === 1,
          html: day === 1 ? `${d.getMonth() + 1}月<small>${d.getFullYear()}</small>` : `${fmtDay(d)}<small>&nbsp;</small>`
        });
      }
    }
  }

  const labels = ticks.map(k => {
    const p = pct(k.t);
    const px = (p / 100) * trackPx; // cách mép trái của vùng biểu đồ (px)
    const edge = px < 30 ? "first" : px > trackPx - 30 ? "last" : ""; // nhãn sát mép thì căn lề, tránh tràn sang cột tên
    return `<span class="tick ${edge} ${k.major ? "major" : ""} ${k.cls || ""}" style="left:${p}%">${k.html}</span>`;
  }).join("");

  const now = Date.now();
  const nowLine = now >= min && now <= max ? `<i class="now" style="left:${pct(now)}%" title="現在"></i>` : "";
  const grid = ticks.map(k => `<i class="grid ${k.major ? "major" : ""}" style="left:${pct(k.t)}%"></i>`).join("") + nowLine;

  const rows = shown.map(t => {
    const s = new Date(t.start).getTime(), e = new Date(t.end || nowLocal()).getTime();
    const left = Math.max(0, pct(s));
    const width = Math.max(0.3, Math.min(100 - left, pct(e) - pct(s)));
    return `<div class="time-row" data-id="${esc(t.id)}">
      <div class="time-name">${esc(t.name)}</div>
      <div class="track">${grid}<div class="bar" style="--status:${STATUS_COLOR[t.status]};left:${left}%;width:${width}%"></div></div>
    </div>`;
  }).join("");

  root.innerHTML = `<div class="timeline" style="width:${NAME_COL + 12 + trackPx + 32}px">
    <div class="time-head"><div>作業内容</div><div class="axis">${labels}</div></div>${rows}</div>`;

  // --- Vị trí cuộn ---
  if (scrollToNow) {
    scrollToNow = false;
    const track = root.querySelector(".track");
    const target = Math.min(Math.max(now, min), max);
    const x = track.offsetLeft + (pct(target) / 100) * track.offsetWidth;
    root.scrollLeft = x - (NAME_COL + (root.clientWidth - NAME_COL) / 2); // đặt vào giữa vùng nhìn thấy
  } else {
    root.scrollLeft = prevScroll; // giữ nguyên vị trí khi dữ liệu cập nhật
  }
}

function updateModeButtons() {
  document.querySelectorAll("#viewMode button").forEach(b => b.classList.toggle("active", b.dataset.mode === viewMode));
}
$("viewMode").addEventListener("click", e => {
  const b = e.target.closest("button[data-mode]");
  if (!b || !MODES[b.dataset.mode]) return;
  viewMode = b.dataset.mode;
  try { localStorage.setItem("timelineMode", viewMode); } catch (err) {}
  scrollToNow = true;
  updateModeButtons();
  renderTimeline();
});
$("goNow").onclick = () => { scrollToNow = true; renderTimeline(); };

/* ===== Tooltip khi rê chuột vào dòng tác vụ trên timeline ===== */
const tip = document.createElement("div");
tip.className = "tip";
document.body.appendChild(tip);
let tipId = null;

function hideTip() { tip.style.display = "none"; tipId = null; }

function moveTip(e) {
  const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
  let x = e.clientX + pad, y = e.clientY + pad;
  if (x + w > window.innerWidth - 8) x = e.clientX - w - pad;
  if (y + h > window.innerHeight - 8) y = e.clientY - h - pad;
  tip.style.left = Math.max(8, x) + "px";
  tip.style.top = Math.max(8, y) + "px";
}

$("timeline").addEventListener("mousemove", e => {
  const row = e.target.closest(".time-row[data-id]");
  const t = row && tasks.find(x => x.id === row.dataset.id);
  if (!t) { hideTip(); return; }
  if (tipId !== t.id) {
    tip.innerHTML = `<div class="tip-title">${esc(t.name)}</div><div class="tip-meta">依頼者：${esc(t.assignee || "未入力")}</div>`;
    tip.style.display = "block";
    tipId = t.id;
  }
  moveTip(e);
});
$("timeline").addEventListener("mouseleave", hideTip);
$("timelineNote").addEventListener("click", e => { if (e.target.closest("button[data-action=toggleDone]")) toggleDone(); });
$("timeline").addEventListener("scroll", hideTip);

/* Khởi động */
$("start").value = nowLocal();
updateModeButtons();
render();