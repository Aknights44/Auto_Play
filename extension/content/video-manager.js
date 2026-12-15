// Identity is the DOM node. Reusing it preserves the user's latest volume choice.
function createVideoManager() {
  const known = new WeakMap();
  let next = 0;
  const automatic = new WeakMap();
  let input = 0, lastInput = -Infinity;
  let requested = false;
  function tabAudio(mute) {
    if (!mute && !requested) return;
    requested = mute;
    try {
      chrome.runtime.sendMessage({ type: "tab-audio", mute }).catch(() => {});
    } catch { /* Context may have been unloaded. */ }
  }
  const startInput = new WeakMap();
  const rate = typeof createRateController === "function" ? createRateController() : null;
  const manager = {
    rate,
    defaultMute: true,
    input() {
      input++;
      lastInput = performance.now();
    },
    release() {
      input++;
      tabAudio(false);
    },
    volumeChanged(v) {
      if (performance.now() - lastInput < 1000 && requested) manager.release();
      const mark = automatic.get(v);
      if (!mark || v.muted) return;
      automatic.delete(v);
      if (!requested && manager.defaultMute && mark.input === input &&
          performance.now() - mark.at <= 8000 && v.isConnected && v.volume > 0) {
        tabAudio(true);
      }
    },
    init(v) {
      if (!(v instanceof HTMLVideoElement) || known.has(v) || v.isConnected === false) return;
      known.set(v, ++next);
      startInput.set(v,input);
      if (!manager.defaultMute) return;
      try {
        if (v.muted) return;
        v.muted = true;
        if(v.muted) automatic.set(v, { input, at: performance.now() });
      } catch { console.warn("[Auto_Play] 初始化静音失败"); }
    },
    prepareStart(v) {
      manager.init(v);
      manager.rate?.media(v,"scan");
      // The site's initialization can undo media mute. A muted tab alone is insufficient.
      if(v.paused && manager.defaultMute && !v.muted && startInput.get(v) === input) {
        try {
          // Use the course player's own mute control so its next timeupdate keeps mute.
          const icon = v.closest?.(".learning-space-video")?.querySelector("xt-volumebutton > xt-icon.xt_video_player_common_icon");
          if(icon && v.volume > 0) icon.click();
          if(!v.muted) v.muted = true;
        } catch { /* Chrome decides if play is allowed. */ }
      }
    },
    snapshot() {
      let count = 0, player;
      for (const v of document.querySelectorAll("video")) {
        if(!(v instanceof HTMLVideoElement) || v.isConnected === false) continue;
        manager.init(v);
        count++;
        const pip = document.pictureInPictureElement === v;
        const rect = v.getBoundingClientRect();
        const area = Math.min(99999999, rect.width * rect.height);
        const score = (pip ? 1e9 : 0) + (!v.error && !v.paused && !v.ended ? 4e8 : 0)
          + (area && !v.error ? 2e8 : 0) + (v.readyState ? 1e8 : 0) + area;
        if (player && player.score >= score) continue;
        const playback = v.error ? "媒体错误 " + v.error.code : v.ended ? "已结束" :
          !v.readyState ? "等待加载" : v.paused ? "已暂停" :
          v.seeking ? "定位中" : v.readyState < 3 ? "缓冲中" : "正在播放";
        player = { id: known.get(v), score, playback, speedStatus: rate?.status(v), rate: v.playbackRate, muted: v.muted, volume: v.volume,
          paused: v.paused, pip, reason: pipReason(v) };
      }
      return { count, player };
    },
    setMute(id, muted) {
      const v = [...document.querySelectorAll("video")].find(item => known.get(item) === id);
      if (!v?.isConnected) return "视频已更换，请重试";
      try {
        manager.release();
        automatic.delete(v);
        v.muted = muted;
        return "";
      } catch { return "当前视频无法修改静音状态"; }
    },
    change(id, exit) {
      const video = [...document.querySelectorAll("video")].find(v => known.get(v) === id);
      return changePip(video, exit);
    }
  };
  return manager;
}
