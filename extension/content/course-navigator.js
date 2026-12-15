// Only the observed student chapter view. Paths identify transitions, never destinations.
function courseRoute() {
  const match = /^\/ai-workspace\/lms-graph\/(\d+)\/video\/(\d+)\/?$/.exec(location.pathname);
  return match && { course: match[1], video: match[2] };
}

function coursePlayer() {
  const players = document.querySelectorAll(".learning-space-video video.xt_video_player");
  return players.length === 1 ? players[0] : null;
}

function readCourse() {
  const route = courseRoute();
  const roots = document.querySelectorAll(".learning-space-student.mode-chapter");
  if (!route || roots.length !== 1) return { reason: "仅支持已识别的章节视频页" };
  const root = roots[0];
  const label = node => node?.textContent.trim().replace(/\s+/g, " ") || "";
  const name = label(root.querySelector(".learning-space-header__primary"));
  const unit = root.querySelector(".learning-space-control-unit");
  const current = label(unit?.querySelector(".unit-title"));
  const result = { route, name, current };
  const stop = reason => ({ ...result, reason });
  const menus = root.querySelectorAll(".learning-space-student-chapter-nav");
  const lists = menus[0]?.querySelectorAll(".nav-list");
  if(menus.length !== 1 || lists.length !== 1) return stop("未找到唯一课程目录");
  if (menus[0].querySelector(".nav-search-input input")?.value.trim()) return stop("请清空目录搜索");
  const list = lists[0];
  if(!list.querySelector(".nav-item-title") || list.querySelector(".nav-item-title:not(.is-expand)"))
    return stop("请展开所有章节");
  const rows = [...list.querySelectorAll(".leaf-item")].map(node => {
    const link = node.querySelector(".leaf-item-title");
    return { link, title: label(link), kind: label(node.querySelector(".leaf-item-tag")),
      active: node.classList.contains("is-active"),
      locked: !!node.querySelector(".icon-suoding") || !!node.closest('[aria-disabled="true"],[inert]') };
  });
  const index = rows.findIndex(row => row.active);
  if(!current || label(unit?.querySelector(".unit-tag")) !== "视频" ||
      rows.filter(row => row.active).length !== 1 ||
      rows[index].kind !== "视频" || rows[index].title !== current)
    return stop("等待目录与当前视频一致");
  result.index = index;
  result.signature = JSON.stringify(rows.map(row => [row.kind, row.title]));
  if(document.querySelector('dialog[open],:modal') ||
      [...document.querySelectorAll('[role="dialog"],[aria-modal="true"]')].some(el => el.checkVisibility()))
    return stop("请先处理页面弹窗");
  for (let i = index + 1; i < rows.length; ++i) {
    const row = rows[i];
    if(["讨论", "图文", "作业", "考试"].includes(row.kind)) continue;
    if (row.kind !== "视频" || !row.title) return stop("目录含未知条目，已停止");
    if (row.locked || !row.link.checkVisibility()) return stop("下一视频锁定或不可见");
    return { ...result, target: i, next: row.title, link: row.link };
  }
  return stop("已是目录最后一个视频");
}
