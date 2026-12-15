// The course player's speed menu owns its own rate. Never drive play/pause here.
function createRateController() {
  let state, target = 2;
  function reset(s) {
    s.anchor = null;
    s.samples = [];
    s.measured = null;
  }
  function current(v) {
    return v?.isConnected && typeof location !== "undefined" && typeof coursePlayer === "function" && courseRoute() && coursePlayer() === v;
  }
  function select(v, s) {
    s.attempts++;
    s.error = "";
    const menu = v.closest?.(".learning-space-video")?.querySelector("xt-speedbutton");
    try {
      if(!menu) {
        if(v.playbackRate !== target) v.playbackRate = target;
        return;
      }
      const option = [...menu.querySelectorAll("li")].find(el =>
        el.textContent.trim() === target.toFixed(2) + "X");
      if(!option || option.matches("[disabled],[aria-disabled=true]")) {
        s.error = "播放器不支持该倍速";
        return;
      }
      if (option.matches(".xt_video_player_common_active")) {
        // Only resync native media when the player already selected this rate.
        if(v.playbackRate !== target) v.playbackRate = target;
        return;
      }
      // xt-speedbutton checks movement between mouseover and mousemove on the same item.
      const mouse = (type, x) => option.dispatchEvent(new MouseEvent(type, {
        bubbles: true, clientX: x, clientY: 1, view: window
      }));
      mouse("mouseover", 1);
      try {
        mouse("mousemove", 2);
        option.click();
      } finally { mouse("mouseout", 2); }
    } catch { s.error = "播放器状态异常，无法调速"; }
  }
  function media(v, event) {
    if (!target || !current(v)) return;
    if (!state || state.v !== v || state.path !== location.pathname || event === "emptied" ||
        event === "loadedmetadata") {
      state = {v, path: location.pathname, attempts: 0, manual: false, error: ""};
      reset(state);
    }
    const s = state;
    if(event === "ratechange" && performance.now() < s.manualUntil && v.playbackRate !== target)
      s.manual = true;
    if(event !== "timeupdate" && event !== "scan") reset(s);
    if(event === "timeupdate" && (v.paused || v.seeking || v.readyState < 3)) return reset(s);
    if (event === "emptied" || v.error || v.ended || v.seeking || v.readyState < 1) return;
    if (!s.manual && !["pause","waiting","stalled","seeking"].includes(event) && (!s.attempts || (s.attempts < 2 && v.playbackRate !== target &&
        ["playing","canplay","ratechange"].includes(event)))) select(v, s);
    if (event !== "timeupdate") return;
    const now = performance.now(), time = v.currentTime;
    if (!s.anchor || s.anchor.rate !== v.playbackRate) {
      reset(s);
      s.anchor = {now,time,rate:v.playbackRate};
      return;
    }
    const seconds = (now - s.anchor.now) / 1000;
    if(seconds < 2) return;
    const ratio = (time - s.anchor.time) / seconds;
    s.anchor = {now,time,rate:v.playbackRate};
    if (seconds > 10 || ratio <= 0 || ratio > 4) return reset(s);
    s.samples.push(ratio);
    if(s.samples.length > 3) s.samples.shift();
    s.measured = s.samples.length === 3 && Math.max(...s.samples)-Math.min(...s.samples) < .18
      ? s.samples.reduce((a,b)=>a+b,0)/3 : null;
  }
  return {
    configure(value) {
      if(target === value) return;
      target = value;
      state = null;
      if (target && typeof coursePlayer === "function") media(coursePlayer(), "setting");
    },
    cleanup() { if (state && !state.v.isConnected) state = null; },
    manual() { if (state) state.manualUntil = performance.now()+1200; },
    media,
    status(v) {
      if(!target) return "自动调速已关闭";
      if (!current(v)) return "未定位唯一课程播放器";
      const s = state;
      if(v.error) return "播放器状态异常";
      if(!s || s.v !== v || s.path !== location.pathname) return "等待加载";
      const reading = s.measured == null ? "" : " · 实测 " + s.measured.toFixed(2) + "×";
      if (s.manual) return "手动调速优先" + reading;
      if(s.error) return s.error + reading;
      if(v.playbackRate !== target && s.attempts >= 2) return "设置失败，播放器未保持目标值" + reading;
      if(v.paused || v.ended) return "暂停或结束，等待播放";
      if(s.measured == null || performance.now()-s.anchor.now > 10000) return "正在检测";
      return (v.playbackRate === target && Math.abs(s.measured-target)<.12
        ? target.toFixed(1)+"× 已生效" : "设置失败，进度与目标不符") + reading;
    }
  };
}
