// MAIN world, document_start. No extension APIs or network access.
(() => {
  const proto = HTMLMediaElement.prototype;
  const channel = "auto-play-" + crypto.randomUUID();
  let original, timer, active = false;
  const send = (name, detail) => document.dispatchEvent(new CustomEvent(channel + name, { detail }));
  function frames(stack) {
    // Keep only script filenames, line/column and simple function names.
    return String(stack).split("\n").slice(2, 12).map(line => {
      const loc = line.match(/:(\d+):(\d+)\)?$/);
      const src = loc ? line.slice(0, loc.index).split(/[?#]/)[0] : "";
      const file = src.split("/").at(-1);
      const fn = line.match(/^\s*at ([\w.$]{1,65}) \(/)?.[1] || "anonymous";
      return fn + " " + (/^[\w.-]{1,96}\.(m?js|cjs)$/i.test(file) ? file : "inline")
        + (loc ? ":" + loc[1] + ":" + loc[2] : "");
    });
  }
  function enable() {
    if(active) return;
    original = Object.getOwnPropertyDescriptor(proto, "pause");
    if (!original?.writable || typeof original.value !== "function") return;
    const invoke = original.value;
    function tracedPause(...args) {
      try {
        if (active && proto.pause === tracedPause && this instanceof HTMLVideoElement) {
          const at = Date.now();
          const stack = frames(new Error().stack);
          send(":call", JSON.stringify({ at, stack, hidden: document.hidden,
            focus: document.hasFocus(), seconds: Math.round(this.currentTime * 10) / 10,
            index: Array.from(document.querySelectorAll("video")).indexOf(this) }));
        }
      } catch { /* Diagnostic failures must never prevent a real pause. */ }
      return Reflect.apply(invoke, this, args);
    }
    Object.defineProperty(proto, "pause", { ...original, value: tracedPause });
    active = true;
    const saved = original;
    function disable() {
      active = false;
      clearTimeout(timer);
      document.removeEventListener(channel + ":off", disable);
      window.removeEventListener("pagehide", disable);
      if(proto.pause === tracedPause) Object.defineProperty(proto, "pause", saved);
      send(":state", false);
    }
    document.addEventListener(channel + ":off", disable);
    window.addEventListener("pagehide", disable);
    timer = setTimeout(disable, 600000);
    send(":state", true);
  }
  document.addEventListener(channel + ":on", enable);
  // Only the observed course page and native tab visibility transitions.
  // The transient override is on the playing video, never the global prototype.
  let keepPlaying = false;
  document.addEventListener(channel + ":continue", event => {
    keepPlaying = event.detail === true;
  });
  function coursePage() {
    return window === window.top && location.hostname === "ycityjs.yuketang.cn" &&
      /^\/ai-workspace\/lms-graph\/\d+\/video\/\d+\/?$/.test(location.pathname);
  }
  function blocked() {
    return Array.from(document.querySelectorAll(
      'dialog[open],[aria-modal="true"],[role="dialog"],[role="alertdialog"]'
    )).some(node => node.getClientRects().length > 0);
  }
  document.addEventListener("visibilitychange", event => {
    if (!keepPlaying || !event.isTrusted || !coursePage() || blocked()) return;
    const playing = Array.from(document.querySelectorAll("video")).filter(v =>
      !v.paused && !v.ended && !v.error && v.readyState >= 2);
    if(playing.length !== 1) return;
    const video = playing[0];
    if(Object.hasOwn(video, "pause") || !Object.isExtensible(video)) return;
    const original = video.pause;
    function onSwitch(...args) {
      try {
        if(keepPlaying && this === video && window.event === event &&
            video.isConnected && !video.paused && !video.ended && !video.error &&
            coursePage() && !blocked()) {
          const caller = frames(new Error().stack)[0] || "";
          if (/^(?:[\w$]+\.)?checkAndPauseVideo 67551\.b211c691\.js:1:11893$/.test(caller)) {
            console.info("[Auto_Play]", JSON.stringify({ event: "continue-on-switch",
              at: Date.now(), hidden: document.hidden, caller }));
            return;
          }
        }
      } catch { /* Unrecognized context: preserve the player's decision. */ }
      return Reflect.apply(original, this, args);
    }
    try {
      Object.defineProperty(video, "pause", {configurable:true, writable:true, value:onSwitch});
      setTimeout(() => {
        if (video.pause === onSwitch) Reflect.deleteProperty(video, "pause");
      }, 0);
    } catch { /* Leave protected elements alone. */ }
  }, true);
  function announce() {
    document.dispatchEvent(new CustomEvent("auto-play:channel", { detail: channel }));
  }
  document.addEventListener("auto-play:ready", announce, { once: true });
  announce();
})();
