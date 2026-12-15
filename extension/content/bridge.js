(() => {
  const manager = createVideoManager();
  const key = crypto.randomUUID();
  let stop, channel, diagnostic = false, calls = [];
  let syncMode = () => {};
  document.addEventListener("auto-play:channel", e => {
    if(channel || !/^auto-play-[a-f0-9-]{36}$/.test(e.detail)) return;
    channel = e.detail;
    syncMode();
    document.addEventListener(channel + ":state", event => {
      diagnostic = event.detail === true;
    });
    document.addEventListener(channel + ":call", event => {
      if (!stop || !diagnostic || typeof event.detail !== "string" || event.detail.length > 4096) return;
      try {
        const data = JSON.parse(event.detail);
        if (!Array.isArray(data.stack)) return;
        calls = [data, ...calls].slice(0, 4);
        console.info("[Auto_Play]", JSON.stringify({ event: "pause-call",
          frame: window === window.top ? "top" : "iframe", ...data }));
      } catch { /* Ignore malformed page events. */ }
    });
  }, { once: true });
  document.dispatchEvent(new Event("auto-play:ready"));

  function trace(on) {
    if (!channel) return "诊断模块未连接，请刷新页面";
    if(on) calls = [];
    document.dispatchEvent(new Event(channel + (on ? ":on" : ":off")));
    return diagnostic === on ? "" : "页面环境不支持此诊断";
  }
  // Retired per-feature preferences must not override the master switch.
  const defaults = { enabled: true, preferredRate: 2 };
  const settings = { ...defaults, autoStart: true, autoNext: true };
  const sequence = window === window.top && typeof location !== "undefined"
    ? createAutoNext(manager, settings) : null;
  syncMode = () => {
    if (channel && initialized)
      document.dispatchEvent(new CustomEvent(channel + ":continue", {
        detail: settings.enabled
      }));
  };
  function sync() {
    syncMode();
    manager.rate?.configure(settings.enabled ?
      ([1,1.5,2].includes(settings.preferredRate) ? settings.preferredRate : 2) : 0);
    manager.defaultMute = true;
    if (!settings.enabled) manager.release();
    if (settings.enabled && !stop) stop = startMonitor(manager, sequence);
    if (!settings.enabled) sequence?.reset();
    if (!settings.enabled && stop) {
      if(diagnostic) trace(false);
      calls = [];
      stop();
      stop = undefined;
    }
  }
  let initialized = false;
  const changes = {};
  chrome.storage.onChanged.addListener((delta, area) => {
    if (area !== "local") return;
    for (const name of Object.keys(defaults)) {
      if (delta[name]) changes[name] = name === 'preferredRate' ? delta[name].newValue : delta[name].newValue !== false;
    }
    Object.assign(settings, changes);
    if(initialized) sync();
  });
  const ready = chrome.storage.local.get({ ...defaults }).then(values => {
    Object.assign(settings, {enabled: values.enabled !== false, preferredRate: values.preferredRate ?? 2}, changes);
    initialized = true;
    sync();
  }).catch(() => console.warn("[Auto_Play] 请刷新页面"));

  chrome.runtime.onConnect.addListener(port => {
    if(port.name !== "snapshot") return;
    ready.then(() => {
      if (stop) port.postMessage({ top: window === window.top, key, diagnostic, calls,
        exercise: typeof location !== 'undefined' && typeof isExercisePage === 'function' && isExercisePage(), panelVisible: !!document.getElementById?.("auto-play-question-panel"), course: sequence?.snapshot(), ...manager.snapshot() });
    }).catch(() => {}); // The document or popup may have closed.
  });
  // Popup sends a direct command to preserve transient activation where Chrome permits.
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if(sender.url !== chrome.runtime.getURL("popup/index.html") || msg.key !== key) return;
    if(!stop) { reply("监测已关闭"); return; }
    if(msg.type === "trace") { reply(trace(msg.on === true)); return; }
    if(msg.type === "mute" && typeof msg.muted === "boolean") {
      reply(manager.setMute(msg.id, msg.muted));
      return;
    }
    if (msg.type !== "pip") return;
    manager.change(msg.id, msg.exit === true).then(reply, () => reply("视频状态已变化"));
    return true;
  });
})();
