import { BluetoothCommunication } from "@yesprasoon/capacitor-bluetooth-communication";

const $ = (id) => document.getElementById(id);
const DB_KEY = "sifr.records.v1";
const SETTINGS_KEY = "sifr.settings.v1";
const MAX_PACKET_CHARS = 180000;
let records = readRecords();
let editingId = null;
let toastTimer;
let connected = false;
let peerDeviceId = null;

function readRecords() {
  try {
    const raw = JSON.parse(localStorage.getItem(DB_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter(validRecord) : [];
  } catch { return []; }
}
function validRecord(r) {
  return r && typeof r.id === "string" && typeof r.motherName === "string" &&
    typeof r.personName === "string" && typeof r.note === "string" &&
    Number.isFinite(r.updatedAt) && typeof r.deletedAt === "number";
}
function persist() {
  localStorage.setItem(DB_KEY, JSON.stringify(records));
  render();
}
function makeId() {
  return crypto.randomUUID ? crypto.randomUUID() :
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
function cleanText(value, max) {
  return String(value ?? "").trim().slice(0, max);
}
function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}
function visibleRecords() {
  const q = cleanText($("searchInput").value, 120).toLocaleLowerCase();
  return records.filter(r => !r.deletedAt &&
    [r.motherName, r.personName, r.note].some(v => v.toLocaleLowerCase().includes(q)))
    .sort((a,b) => b.updatedAt - a.updatedAt);
}
function render() {
  const list = $("recordsList");
  list.replaceChildren();
  const visible = visibleRecords();
  $("recordCount").textContent = records.filter(r => !r.deletedAt).length;
  $("emptyState").classList.toggle("visible", visible.length === 0);
  if (visible.length === 0 && $("searchInput").value.trim()) {
    $("emptyState").querySelector("h3").textContent = "لا توجد نتائج";
    $("emptyState").querySelector("p").textContent = "جرّب كلمة بحث أخرى.";
  } else {
    $("emptyState").querySelector("h3").textContent = "القائمة ما زالت فارغة";
    $("emptyState").querySelector("p").textContent = "أضف أول سجل، وسيبقى محفوظًا على جهازك.";
  }
  for (const r of visible) {
    const card = document.createElement("article");
    card.className = "record-card";
    const top = document.createElement("div"); top.className = "record-top";
    const copy = document.createElement("div");
    const title = document.createElement("h3"); title.textContent = r.motherName;
    const person = document.createElement("p"); person.className = "record-person"; person.textContent = r.personName;
    copy.append(title, person);
    const actions = document.createElement("div"); actions.className = "record-actions";
    const edit = document.createElement("button"); edit.className = "mini-btn"; edit.textContent = "تعديل";
    edit.addEventListener("click", () => openRecordDialog(r.id));
    const del = document.createElement("button"); del.className = "mini-btn delete"; del.textContent = "حذف";
    del.addEventListener("click", () => deleteRecord(r.id));
    actions.append(edit, del); top.append(copy, actions); card.append(top);
    if (r.note) { const note = document.createElement("p"); note.className = "record-note"; note.textContent = r.note; card.append(note); }
    list.append(card);
  }
}
function openRecordDialog(id=null) {
  editingId = id;
  const r = records.find(x => x.id === id && !x.deletedAt);
  $("dialogTitle").textContent = r ? "تعديل سجل" : "إضافة سجل";
  $("motherName").value = r?.motherName || "";
  $("personName").value = r?.personName || "";
  $("note").value = r?.note || "";
  $("formError").textContent = "";
  $("recordDialog").showModal();
  $("motherName").focus();
}
function saveRecord(event) {
  event.preventDefault();
  const motherName = cleanText($("motherName").value, 100);
  const personName = cleanText($("personName").value, 100);
  const note = cleanText($("note").value, 500);
  if (!motherName || !personName) { $("formError").textContent = "اسم الأم واسم الشخص مطلوبان."; return; }
  const now = Date.now();
  if (editingId) {
    const index = records.findIndex(r => r.id === editingId);
    if (index < 0) { toast("تعذر العثور على السجل."); return; }
    records[index] = {...records[index], motherName, personName, note, updatedAt:now, revision:(records[index].revision||0)+1, syncStatus:"pending"};
  } else {
    records.push({id:makeId(), motherName, personName, note, createdAt:now, updatedAt:now, deletedAt:0, revision:1, deviceId:deviceId(), syncStatus:"pending"});
  }
  persist(); $("recordDialog").close(); toast("تم حفظ السجل على هذا الجهاز.");
}
function deleteRecord(id) {
  if (!confirm("هل تريد حذف هذا السجل؟")) return;
  const r = records.find(x => x.id === id);
  if (!r) return;
  r.deletedAt = Date.now(); r.updatedAt = r.deletedAt; r.revision = (r.revision||0)+1; r.syncStatus="pending";
  persist(); toast("تم الحذف محليًا. زامن الجهازين لنقل الحذف.");
}
function deviceId() {
  let id = localStorage.getItem("sifr.deviceId");
  if (!id) { id = makeId(); localStorage.setItem("sifr.deviceId", id); }
  return id;
}
function mergeRecords(incoming) {
  if (!Array.isArray(incoming) || incoming.length > 5000) throw new Error("بيانات المزامنة غير مقبولة.");
  let changed=0;
  for (const candidate of incoming) {
    if (!validRecord(candidate)) continue;
    const current = records.find(r => r.id === candidate.id);
    if (!current) { records.push({...candidate, syncStatus:"pending"}); changed++; continue; }
    // Last-write-wins MVP: revision first, timestamp tie-breaker. Clock skew is a known limitation.
    const newer = (candidate.revision||0) > (current.revision||0) ||
      ((candidate.revision||0) === (current.revision||0) && candidate.updatedAt > current.updatedAt);
    if (newer) { Object.assign(current, candidate, {syncStatus:"pending"}); changed++; }
  }
  persist(); return changed;
}
function payload() {
  return JSON.stringify({type:"SIFR_SYNC_V1", deviceId:deviceId(), sentAt:Date.now(),
    records:records.map(r=>({...r}))});
}
function setConnected(value) {
  connected=value;
  $("statusDot").classList.toggle("connected", value);
  $("connectionStatus").textContent=value?"متصل":"غير متصل";
  $("syncHint").textContent=value?"الاتصال جاهز لتبادل السجلات":"اقترن بصاحبك لمشاركة السجلات";
}
async function bluetoothInit() {
  try { await BluetoothCommunication.initialize(); }
  catch(e) { $("bluetoothMessage").textContent = "Bluetooth غير متاح في وضع المتصفح. افتح نسخة Android."; }
}
async function hostBluetooth() {
  try {
    await BluetoothCommunication.initialize();
    await BluetoothCommunication.enableBluetooth();
    await BluetoothCommunication.startServer();
    $("bluetoothMessage").textContent = "بدأ الاستقبال. من الجهاز الآخر اختر جهازك من الأجهزة المقترنة واتصل.";
    toast("بدأ وضع استقبال Bluetooth.");
  } catch(e) { $("bluetoothMessage").textContent = "تعذر بدء الاستقبال: " + safeError(e); }
}
async function scanBluetooth() {
  try {
    await BluetoothCommunication.initialize();
    await BluetoothCommunication.enableBluetooth();
    const result = await BluetoothCommunication.scanDevices();
    const devices = Array.isArray(result?.devices) ? result.devices : [];
    const list = $("deviceList"); list.replaceChildren();
    if (!devices.length) { list.textContent = "لم تظهر أجهزة مقترنة. اقترن بالجهاز من إعدادات Android أولًا."; return; }
    for (const device of devices) {
      const row=document.createElement("div"); row.className="device-row";
      const name=document.createElement("strong"); name.textContent=device.name || "جهاز Bluetooth";
      const button=document.createElement("button"); button.className="btn btn-secondary"; button.textContent="اتصال";
      button.addEventListener("click", async()=>{
        try { await BluetoothCommunication.connect({address:device.address}); peerDeviceId=device.address; setConnected(true); toast("تم الاتصال بالجهاز."); }
        catch(e){ $("bluetoothMessage").textContent="فشل الاتصال: "+safeError(e); }
      });
      row.append(name,button); list.append(row);
    }
  } catch(e) { $("bluetoothMessage").textContent="تعذر عرض الأجهزة: "+safeError(e); }
}
function safeError(e) { return cleanText(e?.message || String(e), 180); }
async function syncNow() {
  if (!connected) { $("bluetoothDialog").showModal(); toast("اتصل بالجهاز الآخر أولًا."); return; }
  const data=payload();
  if (data.length > MAX_PACKET_CHARS) { toast("حجم البيانات كبير جدًا للمزامنة الحالية."); return; }
  try {
    await BluetoothCommunication.sendData({data});
    $("lastSync").textContent=new Date().toLocaleTimeString("ar",{hour:"2-digit",minute:"2-digit"});
    toast("تم إرسال القائمة. تأكد من استقبال الطرف الآخر.");
  } catch(e) { setConnected(false); toast("تعذر الإرسال: "+safeError(e)); }
}
async function onBluetoothData(event) {
  try {
    const raw=event?.data;
    if (typeof raw!=="string" || raw.length>MAX_PACKET_CHARS) throw new Error("حجم الرسالة غير صالح.");
    const packet=JSON.parse(raw);
    if (packet.type!=="SIFR_SYNC_V1" || !Array.isArray(packet.records)) throw new Error("تنسيق المزامنة غير معروف.");
    const count=mergeRecords(packet.records);
    $("lastSync").textContent=new Date().toLocaleTimeString("ar",{hour:"2-digit",minute:"2-digit"});
    toast(`وصلت البيانات. سجلات جديدة أو معدلة: ${count}`);
    // Send a response snapshot so both ends can merge the other side.
    await BluetoothCommunication.sendData({data:payload()});
  } catch(e) { toast("رفضت بيانات المزامنة: "+safeError(e)); }
}
function exportBackup() {
  const backup={format:"SIFR_BACKUP",version:1,createdAt:new Date().toISOString(),deviceId:deviceId(),records};
  const blob=new Blob([JSON.stringify(backup,null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob); const a=document.createElement("a");
  a.href=url; a.download=`sifr-backup-${new Date().toISOString().slice(0,10)}.json`;
  document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  toast("تم إنشاء ملف النسخة الاحتياطية.");
}
async function importBackup(file) {
  if (!file) return;
  if (file.size>2*1024*1024) { toast("الملف أكبر من الحد المسموح (2MB)."); return; }
  try {
    const parsed=JSON.parse(await file.text());
    if (parsed.format!=="SIFR_BACKUP" || parsed.version!==1 || !Array.isArray(parsed.records) || parsed.records.length>5000)
      throw new Error("ملف النسخة غير متوافق.");
    if (!parsed.records.every(validRecord)) throw new Error("يحتوي الملف على سجل غير صالح.");
    if (!confirm("استيراد النسخة ودمجها مع سجلات الجهاز؟")) return;
    mergeRecords(parsed.records); toast("تم استيراد ودمج النسخة الاحتياطية.");
  } catch(e) { toast("تعذر الاستيراد: "+safeError(e)); }
  finally { $("importFile").value=""; }
}
function applyTheme(theme) {
  const chosen=theme==="system"?(matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):theme;
  document.documentElement.dataset.theme=chosen;
  $("themeSelect").value=theme;
  localStorage.setItem(SETTINGS_KEY,JSON.stringify({theme}));
}
function init() {
  let settings={theme:"system"};
  try { settings=JSON.parse(localStorage.getItem(SETTINGS_KEY)||'{"theme":"system"}'); } catch{}
  applyTheme(settings.theme||"system");
  $("themeToggle").addEventListener("click",()=>applyTheme(document.documentElement.dataset.theme==="dark"?"light":"dark"));
  $("themeSelect").addEventListener("change",e=>applyTheme(e.target.value));
  $("addBtn").addEventListener("click",()=>openRecordDialog());
  $("emptyAddBtn").addEventListener("click",()=>openRecordDialog());
  $("recordForm").addEventListener("submit",saveRecord);
  $("searchInput").addEventListener("input",render);
  $("bluetoothBtn").addEventListener("click",()=>{ $("bluetoothMessage").textContent=""; $("bluetoothDialog").showModal(); });
  $("hostBtn").addEventListener("click",hostBluetooth);
  $("scanBtn").addEventListener("click",scanBluetooth);
  $("syncBtn").addEventListener("click",syncNow);
  $("backupBtn").addEventListener("click",exportBackup);
  $("settingsBtn").addEventListener("click",()=>$("settingsDialog").showModal());
  $("importFile").addEventListener("change",e=>importBackup(e.target.files?.[0]));
  $("clearDataBtn").addEventListener("click",()=>{
    if(confirm("تأكيد مسح كل السجلات المحفوظة محليًا؟")){records=[];persist();toast("تم مسح السجلات محليًا.");}
  });
  document.querySelectorAll(".close-btn").forEach(btn=>btn.addEventListener("click",()=>btn.closest("dialog").close()));
  render();
  BluetoothCommunication.addListener("dataReceived",onBluetoothData).catch(()=>{});
  bluetoothInit();
}
init();
