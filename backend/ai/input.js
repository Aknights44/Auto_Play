// Build an ordered multimodal input. Never fetch URL-only images or send an entire page.
function inputFor(q){
  if (!q?.stem || !Array.isArray(q.options)||!Array.isArray(q.images)||q.source!=="yuketang")
    throw Error("QUESTION");
  const content=[],used=new Set();
  function text(text){if(text)content.push({type:"input_text",text});}
  function field(title,value,role){
    text(title);
    for (const part of value.split(/(⟦图\d+⟧)/)){
      const m=/^⟦图(\d+)⟧$/.exec(part);
      if (!m){text(part);continue;}
      const ref=Number(m[1]),img=q.images[ref-1];
      if (!img||img.ref!==ref||img.role!==role||!/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(img.data))
        throw Error("MISSING_IMAGE");
      used.add(ref);
      content.push({type:"input_image",image_url:img.data,detail:"auto"});
    }
    text("\n");
  }
  text("题型 "+q.questionType+"\n");
  if(q.context)field("材料 ",q.context,"context");
  field("题干 ",q.stem,"stem");
  q.options.forEach((o,i)=>field("选项 "+o.label+" ",o.content,"option:"+i));
  if(used.size!==q.images.length)throw Error("MISSING_IMAGE");
  return [{role:"user",content}];
}
module.exports=inputFor;
