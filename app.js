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
  appId: "1:663267257878:web:246b2dd1c61c4fa7f58f37",
};

const OWNER_EMAIL = "chloe.lavender1701@gmail.com";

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
  isOwner = !!user && user.email === OWNER_EMAIL;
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
  if (!btn || !isOwner) return;
  const { action, id } = btn.dataset;
  if (action === "cycle") cycleStatus(id);
  else if (action === "edit") editTask(id);
  else if (action === "remove") removeTask(id);
});

/* ============================================================
   7. HIỂN THỊ
   ============================================================ */
function render() {
  const count = s => tasks.filter(t => t.status === s).length;
  $("doneCount").textContent = count("done");
  $("doingCount").textContent = count("doing");
  $("todoCount").textContent = count("todo");

  const f = $("filter").value;
  const filtered = tasks
    .filter(t => f === "all" || t.status === f)
    .sort((a, b) => (a.start || "").localeCompare(b.start || ""));

  $("taskList").innerHTML = filtered.length
    ? filtered.map(taskHTML).join("")
    : '<div class="empty">タスクはまだ登録されていません。</div>';

  renderTimeline();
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
  if (!tasks.length) {
    root.innerHTML = '<div class="empty">タスクを追加すると、ここにタイムラインが表示されます。</div>';
    return;
  }
  const dates = tasks
    .flatMap(t => [new Date(t.start).getTime(), new Date(t.end || nowLocal()).getTime()])
    .filter(Number.isFinite);
  let min = Math.min(...dates), max = Math.max(...dates);
  if (max - min < 3600000) { min -= 86400000; max += 86400000; }
  else { const pad = (max - min) * 0.08; min -= pad; max += pad; }
  const span = max - min;

  const axis = Array.from({ length: 5 }, (_, i) => new Date(min + (span * i) / 4))
    .map(d => `<span>${d.toLocaleDateString("ja-JP", { month: "numeric", day: "numeric" })}</span>`).join("");

  const rows = [...tasks].sort((a, b) => (a.start || "").localeCompare(b.start || "")).map(t => {
    const s = new Date(t.start).getTime(), e = new Date(t.end || nowLocal()).getTime();
    const left = Math.max(0, ((s - min) / span) * 100);
    const width = Math.max(1.2, Math.min(100 - left, ((e - s) / span) * 100));
    return `<div class="time-row">
      <div class="time-name" title="${esc(t.name)}">${esc(t.name)}</div>
      <div class="track"><div class="bar" style="--status:${STATUS_COLOR[t.status]};left:${left}%;width:${width}%"></div></div>
    </div>`;
  }).join("");

  root.innerHTML = `<div class="timeline"><div class="time-head"><div>作業内容</div><div class="axis">${axis}</div></div>${rows}</div>`;
}

/* Khởi động */
$("start").value = nowLocal();
render();