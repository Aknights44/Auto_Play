// No submitted values, HTML, remote requests or font-substitution text in the payload.
function parseQuestion(q, id) {
  const {root,semantic,heading,number,type} = q;
  const doc = root.ownerDocument;
  const images = [], warnings = new Set(), options = [];
  const warn = message=>warnings.add(message);
  function attach(role, kind, alt="", url="", data="") {
    const ref = images.length+1;
    images.push({ref,role,kind,alt,url,data});
    return "⟦图"+ref+"⟧";
  }
  function visual(text,role,style) {
    // Render with the exercise document's already loaded font, never as ordinary Unicode.
    const canvas = doc.createElement("canvas");
    canvas.width=800; canvas.height=52;
    const ctx=canvas.getContext("2d");
    const font="32px "+style.fontFamily;
    if (!ctx || !doc.fonts.check(font,text)) {
      warn("题目字体尚未就绪，请稍后重新识别。");
      return attach(role,"font");
    }
    ctx.font=font;
    canvas.width=Math.ceil(ctx.measureText(text).width)+4;
    ctx.font=font;
    ctx.fillStyle="#192f46";
    ctx.fillText(text,2,37);
    return attach(role,"font","", "",canvas.toDataURL());
  }
  function imageURL(value) {
    try {
      const u=new URL(value,doc.baseURI);
      if (u.protocol==="https:" && !u.username && !u.password) return u.origin+u.pathname;
    } catch { /* Only retain non-sensitive references. */ }
    return "";
  }
  function capture(el) {
    try {
      const w=el.naturalWidth||el.width, h=el.naturalHeight||el.height;
      if(!w||!h) return "";
      const c=doc.createElement("canvas"), scale=Math.min(1,1280/w,1280/h);
      c.width=w*scale;c.height=h*scale;
      c.getContext("2d").drawImage(el,0,0,c.width,c.height);
      return c.toDataURL();
    } catch { return ""; } // cross-origin or protected canvas
  }
  function read(start,role,skip=null) {
    if (!start) return "";
    function walk(el) {
      if (el.nodeType===3) return el.nodeValue.replace(/\s+/g," ");
      if(el.nodeType!==1 || el===skip || el.matches("script,style,template,nav,button,textarea,select,[contenteditable=true],.subject-item.J_order") ||
          (el!==start && el.matches(".subject-item,fieldset"))) return "";
      if (el.localName==="br") return "\n";
      const style=doc.defaultView.getComputedStyle(el);
      if(style.display!=="contents" && !questionVisible(el)) return "";
      if(el.localName==="input") return ["text","number"].includes(el.type)?"____":"";
      if(el.matches("img,canvas")) {
        const data=capture(el);
        if(!data) warn("部分图片无法在本地读取，请查看原题。");
        return attach(role,el.localName,el.alt||"",el.currentSrc?imageURL(el.currentSrc):"",data);
      }
      if(el.matches("math")) return el.getAttribute("alttext") || el.textContent;
      if(el.localName==="svg") {
        warn("矢量图请查看原题。");
        return attach(role,"svg",el.getAttribute("aria-label")||"");
      }
      let out="";
      const bg=style.backgroundImage.match(/url\(["']?([^"')]+)/);
      if(bg) {
        warn("背景图片仅保留关联，请查看原题。");
        out+=attach(role,"background",el.getAttribute("aria-label")||"",imageURL(bg[1]));
      }
      for (const node of el.childNodes) {
        if(node.nodeType===3 && node.nodeValue.trim() && /exam-data-decrypt-font/.test(style.fontFamily)) {
          warn("含专用字体，按原样显示，尚未转为纯文本。");
          for (const part of node.nodeValue.match(/.{1,10}/gu)||[]) out+=visual(part,role,style);
        } else out+=walk(node);
      }
      if(el.localName==="sup") return "^("+out+")";
      if (el.localName==="sub") return "_("+out+")";
      return /^(p|div|li|tr|blockquote|section)$/.test(el.localName) ? "\n"+out+"\n":out;
    }
    return walk(start).replace(/[ \t]*\n[ \t]*/g,"\n").replace(/\n{3,}/g,"\n\n").trim();
  }
  const body = semantic ? root : root.querySelector(":scope > .item-body");
  if(!body) throw Error("missing body");
  const stems=[...body.querySelectorAll(semantic?":scope > p,:scope > section":".problem-body")].filter(questionVisible);
  if(!semantic && stems.length>1) throw Error("multiple stems");
  const contextNode=semantic ? root.querySelector(":scope > blockquote") :
    root.closest('[aria-describedby]')?.getAttribute("aria-describedby")?.split(/\s+/).map(key=>doc.getElementById(key)).find(e=>e?.matches("article,blockquote"));
  const context=read(contextNode,"context");
  const stem=(stems.length?stems.map(el=>read(el,"stem")).join("\n"):semantic?read(heading,"stem"):"").trim();
  // True/false is explicit in the heading. The tick and cross are controls, not option text.
  const labels=type==="判断题" ? [] : [...body.querySelectorAll("label")].filter(el=>questionVisible(el) &&
    (el.querySelector(".radioText")||el.querySelector('input[type="radio"],input[type="checkbox"]')));
  for(const label of labels) {
    const key=label.querySelector(".radioInput");
    let code=key?.innerText.trim()||"";
    let content=read(label.querySelector(".radioText")||label,"option:"+options.length,key);
    if (!code) {
      const prefix=content.match(/^([A-Za-z]|\d+)[.、．:：)）\s]+\s*/);
      if (prefix) {code=prefix[1];content=content.slice(prefix[0].length);}
      else warn("部分选项无显式编号，沿用页面顺序。");
    }
    if(!content) warn("部分选项内容为空。");
    options.push({label:code,content});
  }
  if (type==="未分类") warn("题型未明确标注。");
  if(!stem) throw Error("missing stem");
  if(/选/.test(type)&&options.length<2) warn("选项尚不完整。");
  if (images.some(i=>i.kind!=="font")) warn("含图像，未执行 OCR。");
  return {questionId:id,questionType:type,questionNumber:number,stem,options,context,images,
    source:"yuketang",confidence:warnings.size?0.55:semantic?0.8:0.95,
    warnings:[...warnings],extractedAt:new Date().toISOString()};
}
