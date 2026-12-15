function createAutoNext(manager, settings) {
  let proof, job, note, notePath;
  const enabled = () => settings.enabled && settings.autoNext;
  // One start per visit. A navigation handoff always owns its destination.
  let visit, pending, observed;
  function clearPending() {
    clearTimeout(pending?.timer);
    pending = null;
  }
  function syncVisit() {
    if(visit?.path !== location.pathname) {
      clearPending();
      visit = {path:location.pathname, done:false, previous:visit?.node};
      observed = null;
    }
    if(job?.clicked && location.pathname !== job.path) visit.done = true;
    return visit;
  }
  function userAction() {
    const entry = syncVisit();
    entry.done = true;
    clearPending();
    cancel();
  }
  function watchStart(v) {
    observed = {v, at:performance.now(), from:v.currentTime};
  }
  function onOpen(v = coursePlayer(), event = "scan") {
    const entry = syncVisit();
    if(!v || !courseRoute() || v !== coursePlayer() || v === entry.previous) return;
    entry.node = v;
    if (observed?.v === v) {
      const elapsed = performance.now()-observed.at;
      if (event === "pause" && !v.ended && elapsed < 15000) {
        notePath = entry.path;
        note = "启动后暂停，请手动播放";
        console.info("[Auto_Play]", JSON.stringify({event:"early-pause", elapsedMs:Math.round(elapsed),
          seconds:v.currentTime, advanced:v.currentTime-observed.from, readyState:v.readyState, hidden:document.hidden, seeking:v.seeking}));
        observed = null;
      } else if (elapsed >= 15000 || v.ended) {
        observed = null;
      }
    }
    // Completed lessons can emit play at the saved end, then pause/ended at zero.
    // Only an untouched visit can own this transient sequence.
    if(!entry.done && settings.enabled && settings.autoStart && !job && !v.error) {
      if (event === "loadedmetadata" && atEnd(v)) entry.restoring = v;
      if (entry.restoring === v) {
        if (!v.paused && !atEnd(v) && !v.seeking && v.currentTime > 0.1) {
          entry.restoring = null;
        } else {
          if(v.paused && !v.seeking && v.readyState >= 3 && (atEnd(v) || v.currentTime <= 0.1))
            scheduleOpen(entry, v);
          return;
        }
      }
    }
    if(!v.paused || ["play","playing","pause","ended","error"].includes(event)) {
      entry.done = true;
      clearPending();
      return;
    }
    if (!settings.enabled || !settings.autoStart || entry.done || job || v.error || v.ended ||
        v.seeking || v.readyState < 3 || !v.isConnected || !navigator.onLine) return;
    scheduleOpen(entry, v);
  }
  function atEnd(v) {
    return Number.isFinite(v.duration) && v.duration > 0.2 && v.currentTime >= v.duration - 0.1;
  }
  function scheduleOpen(entry, v) {
    if(pending?.v === v) return;
    clearPending();
    const attempt = pending = {v};
    attempt.timer = setTimeout(async () => {
      if(pending !== attempt) return;
      pending = null;
      if (entry !== syncVisit() || entry.done || job || !settings.enabled || !settings.autoStart ||
          coursePlayer() !== v || !v.isConnected || !v.paused || v.seeking || v.error ||
          v.readyState < 3 || !navigator.onLine || ((v.ended || atEnd(v)) &&
            !(entry.restoring === v && v.ended && atEnd(v)))) return;
      const page = readCourse();
      if (!page.route || page.index == null) return;
      entry.done = true;
      if (page.reason === "请先处理页面弹窗") return finish(page.reason);
      manager.prepareStart(v);
      watchStart(v);
      try {
        await v.play();
      } catch (err) {
        if (entry !== visit || entry.path !== location.pathname || coursePlayer() !== v || job) return;
        observed = null;
        finish(err.name === "NotAllowedError" ? "浏览器限制自动播放，请手动启动" : "启动失败，请手动播放");
      }
    }, 650);
  }
  const consumed = new WeakSet();
  function finish(message) {
    clearTimeout(job?.delay);
    clearTimeout(job?.replay);
    clearTimeout(job?.deadline);
    job?.observer?.disconnect();
    job = null;
    note = message;
    notePath = location.pathname;
    if (message) console.info("[Auto_Play]", JSON.stringify({event: "auto-next", message}));
  }
  function cancel(message = "用户操作，已取消连播") {
    if(job) { syncVisit(); finish(message); }
  }
  function snapshot() {
    const { name, current, next, reason } = readCourse();
    const status = notePath === location.pathname && note && /手动|弹窗/.test(note) ? note :
      !enabled() ? "已关闭" : job ? (job.clicked ? "等待下一视频播放" : "正在核对目录") :
      (notePath === location.pathname && note) || reason ||
      (coursePlayer() ? "等待自然结束" : "等待唯一课程播放器");
    return { name, current, next: next || reason, status };
  }

  // No URL generation or worker timers. One document owns one expiring handoff.
  function check() {
    const j = job;
    if (!j || !j.clicked || j.started) return;
    if(!enabled() || !navigator.onLine) return finish("已关闭或网络中断");
    const page = readCourse();
    if (!page.route) return;
    syncVisit();
    if(page.route.course !== j.from.route.course) return finish("课程已切换");
    if (page.route.video === j.from.route.video || page.index == null) return;
    if(page.index === j.from.index) return; // SPA has not updated its header yet.
    if(page.signature !== j.from.signature || page.index !== j.from.target ||
        page.current !== j.from.next || page.reason === "请先处理页面弹窗")
      return finish("目标变化或需要确认，请手动播放");
    const v = coursePlayer();
    if (!v || v === j.old || v.seeking) return;
    if (v.error) return finish("目标加载失败，请手动播放");
    // Completed lessons may briefly restore the end position before rewinding.
    if ((v.ended || atEnd(v)) && !(j.restored === v && v.ended && atEnd(v))) return;
    if(v.readyState < 3) return;
    manager.prepareStart(v);
    watchStart(v);
    j.started = true;
    async function start() {
      try {
        if (v.paused) await v.play();
        if (job !== j) return;
        finish(coursePlayer() === v && !v.paused && !v.ended && courseRoute()?.video === page.route.video
          ? "已启动下一视频" : "播放状态变化，请手动播放");
      } catch (err) {
        if(job === j) finish(err.name === "NotAllowedError" ?
          "浏览器限制自动播放，请手动启动" : "播放失败，请手动启动");
      }
    }
    start();
  }
  function advance(old, from) {
    if(!navigator.onLine) return finish("网络中断，已停止");
    if(!from.link) return finish(from.reason);
    const j = job = { old, from, path:location.pathname };
    j.delay = setTimeout(() => {
      if (job !== j) return;
      const page = readCourse();
      if(!enabled() || !navigator.onLine || !old.ended || old.seeking || coursePlayer() !== old ||
          page.route?.course !== from.route.course || page.route.video !== from.route.video ||
          page.signature !== from.signature || page.index !== from.index ||
          page.target !== from.target || page.link !== from.link)
        return finish("页面或设置变化，已停止");
      j.clicked = true;
      j.deadline = setTimeout(() => finish("等待超时，请检查网络并手动播放"), 45000);
      j.observer = new MutationObserver(check);
      j.observer.observe(document, { subtree: true, childList: true, attributes: true,
        attributeFilter: ["class"], characterData: true });
      page.link.click();
      check();
    }, 350);
  }

  function media(e) {
    const v = e.target;
    if (!e.isTrusted) return;
    onOpen(v,e.type);
    if (!enabled() || (!visit.done && visit.restoring === v)) return;
    if (job && v !== job.old && v === coursePlayer()) {
      if(e.type === "loadedmetadata" && atEnd(v)) job.tail = v;
      if(e.type === "ended" && job.tail === v && !job.started) {
        const j = job;
        clearTimeout(j.replay);
        j.replay = setTimeout(() => {
          if(job !== j || j.started || coursePlayer() !== v) return;
          j.restored = v;
          check();
        }, 650);
        return;
      }
      if (e.type === "error") return finish("媒体加载失败，请手动播放");
      if(e.type === "pause" && !v.ended && job.started) return finish("目标已暂停");
      if (["loadedmetadata", "canplay", "playing", "seeked", "timeupdate"].includes(e.type)) check();
    }
    if (["seeking","seeked","emptied","error"].includes(e.type) || (e.type === "pause" && !v.ended)) {
      if(proof?.v === v) proof = null;
      if(job?.old === v && !job.clicked) cancel();
      return;
    }
    if (!["playing","timeupdate","ended"].includes(e.type) || consumed.has(v)) return;
    if(v !== coursePlayer() || v.seeking || v.error) return;
    const path = location.pathname;
    if (e.type !== "ended") {
      if(v.paused || v.ended || v.readyState < 2) return;
      if (proof?.v !== v || proof.path !== path) {
        const page = readCourse();
        if (page.index == null) return;
        proof = { v, path, at: v.currentTime, index: page.index, title: page.current };
        note = "";
      }
      if(v.currentTime - proof.at >= 0.5) proof.progress = true;
      return;
    }
    if(job || !v.ended || !Number.isFinite(v.duration) || Math.abs(v.currentTime - v.duration) > 0.3) return;
    const history = proof;
    proof = null;
    if(history?.v !== v || !history.progress || history.path !== path)
      return finish("未确认自然播放结束");
    consumed.add(v);
    const page = readCourse();
    if (history.index !== page.index || history.title !== page.current)
      return finish(page.reason || "当前视频已变化");
    advance(v, page);
  }
  return { snapshot, media, cancel, onOpen, userAction, clearPending, reset() { proof = null; finish(""); } };
}
