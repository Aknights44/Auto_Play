function startMonitor(manager, sequence) {
  const abort = new AbortController();
  const opts = { signal: abort.signal, capture: true, passive: true };
  const frame = window === window.top ? "top" : "iframe";
  const ids = new WeakMap();
  const samples = new WeakMap();
  let seq = 0, previous = "", timer;
  const videos = () => [...document.querySelectorAll("video")];
  function state(v) {
    if(!ids.has(v)) ids.set(v, ++seq);
    return { id: ids.get(v), seconds: Math.round(v.currentTime * 10) / 10,
      rate: v.playbackRate, defaultRate: v.defaultPlaybackRate, paused: v.paused, ended: v.ended, muted: v.muted,
      pip: document.pictureInPictureElement === v, readyState: v.readyState,
      seeking: v.seeking, error: v.error?.code ?? null };
  }
  function log(event, details) {
    console.info("[Auto_Play]", JSON.stringify({ at: Date.now(), frame, event,
      visibilityState: document.visibilityState, hidden: document.hidden,
      focus: document.hasFocus(), ...details }));
  }
  function scan() {
    const elements = videos();
    manager?.rate?.cleanup();
    elements.forEach(v => { manager?.init(v); if (v.readyState) manager?.rate?.media(v, "scan"); });
    sequence?.onOpen?.();
    if (!elements.length) manager?.release();
    const list = elements.map(state);
    const iframes = document.querySelectorAll("iframe").length;
    const signature = JSON.stringify([list.map(x => x.id), iframes]);
    if (signature !== previous) log("inventory", { videos: list, iframes });
    previous = signature;
  }
  const observer = new MutationObserver(records => {
    // Initialize inserted videos before the debounced inventory, even in a hidden tab.
    for(const record of records ?? []) for (const node of record.addedNodes) {
      if(node.nodeType !== 1) continue;
      if (node instanceof HTMLVideoElement) manager?.init(node);
      else node.querySelectorAll("video").forEach(v => manager?.init(v));
    }
    if(timer == null) timer = setTimeout(() => { timer = null; scan(); }, 200);
  });
  observer.observe(document, { subtree: true, childList: true });
  scan();
  for (const name of ["pointerdown", "keydown", "wheel", "touchstart"])
    document.addEventListener(name, e => { if (e.isTrusted && e.target?.id !== 'auto-play-question-panel') manager?.input(); }, opts);
  document.addEventListener("click", e => {
    if(e.isTrusted && e.target?.closest?.(".learning-space-video xt-speedbutton li")) manager?.rate?.manual();
  }, opts);
  if (sequence) {
    for (const name of ["pointerdown", "keydown", "click"])
      document.addEventListener(name, e => { if (e.isTrusted && e.target?.id !== 'auto-play-question-panel' && !e.target?.closest?.('.leaf-item')) sequence.userAction();
        else if (e.isTrusted && e.target?.closest?.('.leaf-item')) sequence.cancel(); }, opts);
    window.addEventListener("offline", () => sequence.cancel("离线，已停止"), opts);
    window.addEventListener("pagehide", () => { sequence.clearPending(); sequence.reset(); }, opts);
  }
  function page(e) {
    if(e.type === "pagehide") manager?.release();
    if (e.target === window || e.target === document)
      log(e.type, { videos: videos().map(state) });
  }
  document.addEventListener("visibilitychange", page, opts);
  for(const name of ["focus", "blur", "popstate", "hashchange", "pageshow", "pagehide"])
    window.addEventListener(name, page, opts);
  window.navigation?.addEventListener("currententrychange", () =>
    log("currententrychange", { videos: videos().map(state) }), opts);
  function media(e) {
    const v = e.target;
    if(!(v instanceof HTMLVideoElement)) return;
    manager?.init(v);
    if (e.type === "volumechange") manager?.volumeChanged(v);
    if(e.isTrusted && !["volumechange","enterpictureinpicture","leavepictureinpicture"].includes(e.type)) manager?.rate?.media(v, e.type);
    sequence?.media(e);
    if (e.type === "timeupdate") {
      const now = performance.now();
      if (now - (samples.get(v) ?? -Infinity) < 5000) return;
      samples.set(v, now);
    }
    log(e.type, { video: state(v) });
  }
  for (const name of ["play", "playing", "ratechange", "pause", "ended", "timeupdate", "waiting",
    "canplay", "stalled", "error", "seeking", "seeked", "loadedmetadata", "emptied",
    "volumechange", "enterpictureinpicture", "leavepictureinpicture"])
    document.addEventListener(name, media, opts);
  return () => { sequence?.clearPending?.(); abort.abort(); observer.disconnect(); clearTimeout(timer); };
}
