"use strict";
// Synthetic DOM only. Open stage4.html locally. No network or extension permissions.
const sample=document.querySelector("#sample"), result=document.querySelector("#result");
let passed=0,failed=0;
function test(name,fn) {
  try {if(!fn()) throw Error("断言失败");result.textContent+="✓ "+name+"\n";passed++;}
  catch(e){result.textContent+="× "+name+" "+e.message+"\n";failed++;}
}
function group(kind,stem,opts="",ctx=""){
  return "<fieldset><legend>1."+kind+"</legend>"+ctx+"<p>"+stem+"</p>"+opts+"</fieldset>";
}
function read(html) {
  sample.innerHTML=html;
  return parseQuestion(detectQuestion(document),"test");
}
const choices=["A","B","C","D"].map(x=>'<label><input type="checkbox">'+x+'. '+x+'值</label>').join("");
const single='<div class="problem-box"><div class="problems-aside"><div class="J_order active">1</div></div>'+
 '<div class="container-problem"><div class="subject-item"><div class="item-type">1.单选题<span>(1分)</span></div>'+
 '<div class="item-body"><div class="problem-body">星球<span hidden>导航</span>？</div>'+
 '<label><span class="radioInput">A</span><span class="radioText"><p>地球</p></span></label>'+
 '<label><span class="radioInput">B</span><span class="radioText">太阳</span></label></div></div></div></div>';
test("1 单选及隐藏节点",()=>{const q=read(single);return q.stem==="星球？"&&q.options.length===2&&q.options[1].content==="太阳"&&q.options[0].label==="A";});
test("2 多选",()=>{const q=read(group("多选题","数字",choices));return q.options.length===4&&q.options[3].label==="D"&&q.options[3].content==="D值";});
test("3 判断",()=>read(group("判断题","1 ≠ 2")).stem==="1 ≠ 2");
test("4 填空且不读取已填内容",()=>read(group("填空题",'甲<input value="secret">乙')).stem==="甲____乙");
test("5 多行简答和上下标",()=>read(group("简答题","x<sup>2</sup><br>H<sub>2</sub>O")).stem==="x^(2)\nH_(2)O");
test("6 阅读上下文",()=>{const q=read(group("阅读理解题","为何？","","<blockquote>短文</blockquote>"));return q.context==="短文"&&q.stem==="为何？";});
test("7 英文",()=>read(group("名词解释","What is TCP/IP?")).stem==="What is TCP/IP?");
test("8 图像与画布",()=>{const q=read(group("简答题",'<canvas width="20" height="10"></canvas><img alt="示意图">'));return q.images.length===2&&q.images[0].data.startsWith("data:image/png")&&q.images[1].alt==="示意图";});
test("9 多题歧义、点击和当前标记",()=>{
  sample.innerHTML=group("简答题","甲")+group("简答题","乙");
  const last=sample.lastElementChild;
  if(!detectQuestion(document).error||detectQuestion(document,last).root!==last)return false;
  sample.firstElementChild.setAttribute("aria-current","true");
  return detectQuestion(document,last).root===sample.firstElementChild;
});
test("10 替换题干",()=>{read(single);sample.querySelector(".problem-body").textContent="新题";return parseQuestion(detectQuestion(document),"2").stem==="新题";});
test("窗口越界校正",()=>{const p=fitQuestionPanel({x:800,y:600,w:520,h:900},480,360);return p.x===0&&p.y===0&&p.w===480&&p.h===360;});
test("仅在内存保留副本",()=>{questionState.replace(read(single));const q=questionState.current();q.stem="改动";const ok=questionState.current().stem==="星球？";questionState.replace(null);return ok&&!questionState.current();});
const ui=createQuestionPanel({w:290,h:240},{save(){},scan(){},close(){ui.destroy()}});
ui.display(read(group("简答题","多行文本<br>".repeat(80))));
test("16 长文本保留",()=>sample.querySelectorAll("br").length===80&&parseQuestion(detectQuestion(document),"3").stem.split("\n").length===80);
document.title="Stage 4 · "+passed+" passed · "+failed+" failed";
result.textContent+=document.title;
