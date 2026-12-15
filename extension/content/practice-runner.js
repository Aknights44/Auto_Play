"use strict";
// The adapter supplies a previously verified practice scope and commit receipts.
function practiceChoice(type,answer,labels){
  const line=String(answer).trim().split(/\r?\n/)[0].replace(/^答案\s*[:：]\s*/,"").trim();
  if (type==="判断题"){
    const verdict=line.replace(/[。.!！]$/,"").trim();
    if(/^(正确|对|√|✓|✔|✅)\uFE0F?$/.test(verdict))return ["正确"];
    if(/^(错误|错|×|✗|✘|✕|❌|✖)\uFE0F?$/.test(verdict))return ["错误"];
    return null;
  }
  if(!/^(单选题|单项选择题|多选题|多项选择题)$/.test(type))return null;
  const raw=line.toUpperCase();
  if(!/^[A-Z](?:[、,， ]?[A-Z])*$/.test(raw))return null;
  const keys=raw.match(/[A-Z]/g);
  if (!type.startsWith("多")&&keys.length!==1)return null;
  if(new Set(keys).size!==keys.length||keys.some(k=>labels.filter(l=>l===k).length!==1))return null;
  return keys;
}
async function runPractice(adapter,scope,signal){
  const seen=new Set();
  const check=()=>{
    signal.throwIfAborted();
    if (!adapter.inScope(scope))throw Error("练习范围变化");
  };
  for (const sheet of scope.sheets){
    check();
    if (!sheet||seen.has(sheet))throw Error("练习重复");
    seen.add(sheet);
    const ids=await adapter.open(sheet,signal);
    if (!ids.length||new Set(ids).size!==ids.length)throw Error("题号异常");
    for (const [index,id] of ids.entries()){
      check();
      const q=await adapter.read(sheet,id,signal);
      check();
      if(q.sheet!==sheet||q.id!==id||!q.stem)throw Error("题目不匹配");
      let keys=q.existing;
      if(keys?.length){
        if ((!q.type.startsWith("多")&&keys.length!==1)||new Set(keys).size!==keys.length||
           !keys.every(k=>q.labels.includes(k))||!adapter.current(q))throw Error("已有选择不明确或题目已变化");
      }else{
        const answer=await adapter.solve(q,signal);
        check();
        keys=practiceChoice(q.type,answer,q.labels);
        if(!keys||!adapter.current(q))throw Error("答案不明确或题目已变化");
        if(!await adapter.select(q,keys,signal))throw Error("未确认选中");
      }
      check();
      const next=ids[index+1]??null;
      const receipt=await adapter.submit(q,keys,next,signal);
      check();
      if (receipt?.sheet!==sheet||receipt.id!==id||receipt.accepted!==true||
         (next===null?receipt.finished!==true:receipt.next!==next))
        throw Error("未确认本题提交成功");
    }
  }
  return seen.size;
}
if (typeof module!=="undefined")module.exports={practiceChoice,runPractice};
