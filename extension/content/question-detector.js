// Only observed course routes auto-open. The popup can opt into other practice layouts.
function isExercisePage() {
  return /\/ai-workspace\/lms-graph\/\d+\/exercise\/\d+\/?$|\/iframe-exercise\/\d+\/\d+\/?$/.test(location.pathname);
}
function questionVisible(el) {
  if (!el || !el.isConnected || el.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
  return el.checkVisibility({opacityProperty:true,visibilityProperty:true,contentVisibilityAuto:true});
}
function questionHeading(el) {
  const text = [...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join("").trim();
  const m = (text || el.innerText).match(/^(?:第\s*)?(\d+)?\s*[.、．题:：]?\s*(单项选择题|多项选择题|单选题|多选题|判断题|填空题|简答题|名词解释题?|阅读理解题?|论述题|问答题|选择题|其他题)/);
  return {number:m?.[1] || "",type:m?.[2] || "未分类"};
}
function detectQuestion(doc, picked) {
  const all = (s,root=doc)=>[...root.querySelectorAll(s)].filter(questionVisible);
  const items = all(".container-problem .subject-item").filter(el=>el.querySelector(":scope > .item-type"));
  // A semantic fallback for labelled groups, independent of platform-specific class names.
  const semantic = !items.length;
  const roots = semantic ? all("fieldset").filter(el=>{
    const legend=el.querySelector(":scope > legend");
    return legend && questionHeading(legend).type!=="未分类" && !el.querySelector("fieldset");
  }) : items;
  if(!roots.length) return {error:"未找到可见题目，请打开练习或复习页后重试。"};
  const candidates = roots.map(root=>{
    const heading = root.querySelector(semantic?":scope > legend":":scope > .item-type");
    return {root, heading, semantic, ...questionHeading(heading)};
  });
  const active = all(".problems-aside .J_order.active").map(el=>el.innerText.trim());
  const marked = candidates.filter(q=>q.root.matches('.active,[aria-current="true"],[aria-current="step"]') ||
    (active.length===1 && q.number===active[0]));
  if (marked.length===1) return marked[0];
  if (!semantic && active.length===1 && candidates.every(q=>q.number && q.number!==active[0]))
    return {error:"题号正在切换，等待题干更新。"};
  if (roots.length===1) return candidates[0];
  const selected = candidates.filter(q=>q.root.contains(picked || doc.getSelection()?.anchorNode || doc.activeElement));
  return selected.length===1 ? selected[0] : {error:"检测到多道题，请点击目标题干。"};
}
