const el = id => document.getElementById(id);
el("version").textContent = "v" + chrome.runtime.getManifest().version;
let tabId, current, exercise, busy = false, generation = 0;

function render(s) {
  exercise = s.exercise;
  current = s.top ? s.selected : null;
  const v = current?.player;
  el("enabled").checked = s.enabled;
  if (document.activeElement !== el("preferredRate")) el("preferredRate").value = String(s.preferredRate ?? 2);
  el("actualRate").textContent = v?.rate ? v.rate.toFixed(2)+"×" : "—";
  el("rateStatus").textContent = !s.enabled ? "监测已关闭" : v?.speedStatus || "未检测到播放器";
  el("courseName").textContent = s.course?.name || "未识别";
  el("currentTitle").textContent = s.course?.current || "未识别";
  el("nextTitle").textContent = s.course?.next || "未识别";
  el("sequence").textContent = s.course?.status || (s.enabled ? "等待课程页" : "已关闭");
  el("panelOpen").checked = !!s.panelVisible;
  el("panelOpen").disabled = !s.top;
  el("site").textContent = s.site ? "是" : "未识别";
  el("video").textContent = !s.top ? "—" : !s.count ? "未检测到 HTML5 视频" :
    "已检测到 × " + s.count + (!current ? "" : current.top ? " · 主页面" : " · iframe");
  el("playback").textContent = v?.rate ? v.playback + " · " + v.rate + "×" : v?.playback ?? "—";
  el("volume").textContent = !v ? "—" : v.muted ? "静音" : "未静音 · " + Math.round(v.volume * 100) + "%";
  if (s.tabMuted) el("volume").textContent = (s.owned ? "标签页静音 · " : "外部静音 · ") + (v?.muted ? "视频静音" : "视频未静音");
  if (current) current.owned = s.owned;
  el("pipState").textContent = !v ? "—" : v.pip ? "已开启" : v.reason || "支持 · 未开启";
  el("pip").textContent = v?.pip ? "退出画中画" : "进入画中画";
  el("mute").textContent = s.owned ? "解除标签页静音" : v?.muted ? "取消静音" : "视频静音";
  el("mute").disabled = !v;
  el("pip").disabled = !v || !!v.reason;
  el("trace").checked = !!current?.diagnostic;
  el("trace").disabled = !current;
  el("badge").textContent = current?.diagnostic ? "记录中" : "";
  const text = current?.calls?.map(c =>
    new Date(c.at).toLocaleTimeString() + " · " + c.seconds + "s · " +
    (c.hidden ? "隐藏" : "可见") + "\n" + c.stack.join("\n")).join("\n\n") || "";
  if(el("calls").textContent !== text) el("calls").textContent = text;
  el("status").textContent = !s.enabled ? "已关闭" : !s.site ? "等待雨课堂页面" :
    !s.top ? "未连接，请刷新课程页并检查站点权限" : "监测中 · " + s.frames + " 个文档";
}

async function refresh() {
  if(busy) return;
  const id = ++generation;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const s = await chrome.runtime.sendMessage({ type: "status", tabId: tab.id });
    if(id !== generation) return;
    if(!s || s.error) throw Error();
    tabId = tab.id;
    render(s);
    el("enabled").disabled = el("preferredRate").disabled = false;
  } catch {
    if (id !== generation) return;
    current = null;
    for (const name of ["actualRate","rateStatus","video", "site", "playback", "volume", "pipState", "sequence", "courseName", "currentTitle", "nextTitle"]) el(name).textContent = "—";
    el("mute").disabled = el("pip").disabled = el("trace").disabled = true;
    el("status").textContent = "连接失败，请刷新课程页面";
  }
}
async function action(fn) {
  if (busy) return;
  busy = true;
  ++generation;
  for (const name of ["enabled","preferredRate","panelOpen","trace","pip","mute"]) el(name).disabled = true;
  try {
    el("notice").textContent = (await fn()) ?? "";
  } catch {
    el("notice").textContent = "操作失败，请检查页面或重新打开弹窗";
  } finally {
    busy = false;
    refresh();
  }
}
for (const name of ["enabled", "panelOpen"]) {
  el(name).addEventListener("change", () => action(() =>
    chrome.storage.local.set({ [name==="panelOpen" && !exercise ? "otherPanelOpen" : name]: el(name).checked })));
}
el("preferredRate").addEventListener("change", () => action(() =>
  chrome.storage.local.set({preferredRate:Number(el("preferredRate").value)})));
function command(data) {
  return action(async () => {
    const result = await chrome.tabs.sendMessage(tabId, { key: current.key, ...data });
    return result ?? "文档已更换，请重新操作";
  });
}
el("mute").addEventListener("click", () =>
  current.owned ? action(async () => {
    const ok = await chrome.runtime.sendMessage({type:"release-tab", tabId});
    return ok ? "" : "标签页静音状态已变化";
  }) : command({ type: "mute", id: current.player.id, muted: !current.player.muted }));
el("pip").addEventListener("click", () =>
  command({ type: "pip", id: current.player.id, exit: current.player.pip }));
el("trace").addEventListener("change", () =>
  command({ type: "trace", on: el("trace").checked }));
refresh();
setInterval(refresh, 2000);
