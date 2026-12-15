if (typeof importScripts==="function") importScripts("ai.js");
function supported(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && /(^|\.)yuketang\.cn$/.test(hostname);
  } catch {
    return false;
  }
}

async function status(tabId) {
  const settings = await chrome.storage.local.get({ enabled: true, preferredRate: 2 });
  const { enabled } = settings;
  const tab = await chrome.tabs.get(tabId);
  settings.tabMuted = !!tab.mutedInfo?.muted;
  settings.owned = ownsMute(tab);
  const site = supported(tab.url);
  if (!enabled || !site) return { ...settings, site };

  // Each matching frame replies on its own end of the shared port.
  return new Promise(resolve => {
    const port = chrome.tabs.connect(tabId, { name: "snapshot" });
    const reports = [];
    let top = false, count = 0, frames = 0;
    port.onMessage.addListener(data => {
      top ||= data.top;
      reports.push(data);
      frames++;
      count += data.count;
    });
    port.onDisconnect.addListener(() => { void chrome.runtime.lastError; });
    setTimeout(() => {
      port.disconnect();
      reports.sort((a, b) => (b.player?.score ?? -1) - (a.player?.score ?? -1));
      const selected = reports[0], main=reports.find(r=>r.top);
      resolve({ ...settings, site, top, count, frames, selected, panelVisible: !!main?.panelVisible, exercise: !!main?.exercise, course: main?.course });
    }, 350);
  });
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.url !== chrome.runtime.getURL("popup/index.html") ||
      msg.type !== "status" || !Number.isInteger(msg.tabId)) return;
  status(msg.tabId).then(reply, () => reply({ error: true }));
  return true;
});

// Only release a mute that Chrome still attributes to this extension.
function ownsMute(tab) {
  return !!tab.mutedInfo?.muted && tab.mutedInfo.extensionId === chrome.runtime.id;
}
const queues = new Map();
function audio(tabId, mute) {
  const action = (queues.get(tabId) ?? Promise.resolve()).then(async () => {
    if(mute) {
      const prefs = await chrome.storage.local.get({enabled:true});
      if (!prefs.enabled) return false;
    }
    const tab = await chrome.tabs.get(tabId);
    if(mute) {
      if (!supported(tab.url) || tab.mutedInfo?.muted) return false;
    } else if (!ownsMute(tab)) return false;
    await chrome.tabs.update(tabId, { muted: mute });
    return true;
  }).catch(() => false);
  queues.set(tabId, action);
  action.then(() => { if (queues.get(tabId) === action) queues.delete(tabId); });
  return action;
}
chrome.runtime.onMessage.addListener((msg,sender,reply) => {
  if(msg.type === "release-tab" && sender.url === chrome.runtime.getURL("popup/index.html") &&
      Number.isInteger(msg.tabId)) {
    audio(msg.tabId, false).then(reply);
    return true;
  }
  if(msg.type !== "tab-audio" || !sender.tab || !supported(sender.url) ||
      !supported(sender.tab.url) || typeof msg.mute !== "boolean") return;
  audio(sender.tab.id, msg.mute).then(reply);
  return true;
});
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if(change.status === "loading" && (ownsMute(tab) || queues.has(id))) audio(id, false);
});
chrome.storage.onChanged.addListener((delta,area) => {
  if (area !== "local" || delta.enabled?.newValue !== false) return;
  chrome.tabs.query({muted:true}).then(tabs => {
    for (const tab of tabs) if (ownsMute(tab)) audio(tab.id, false);
  }).catch(() => {});
});
