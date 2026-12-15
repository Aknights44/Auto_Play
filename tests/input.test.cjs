const test=require("node:test"),assert=require("node:assert/strict"),input=require("../backend/ai/input");
const png="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
const q={source:"yuketang",questionType:"单选题",stem:"A⟦图1⟧B",options:[{label:"A",content:"⟦图2⟧"}],images:[{ref:1,role:"stem",data:png},{ref:2,role:"option:0",data:png}]};
test("font fragments stay in order",()=>{
 const c=input(q)[0].content;
 assert.deepEqual(c.filter(x=>x.type==="input_image").map(x=>x.image_url),[png,png]);
 assert.equal(c[2].text,"A");assert.equal(c[4].text,"B");
});
test("missing image, URL only or wrong association fail closed",()=>{
 for(const images of [[],[{ref:1,role:"stem",url:"https://example.invalid"}],q.images.slice().reverse()])
   assert.throws(()=>input({...q,images}),/MISSING_IMAGE/);
});

test("判断题图标不作为空选项，保留专用字体和选择题检查",()=>{
 const vm=require("node:vm"),fs=require("node:fs");
 const read=name=>fs.readFileSync(__dirname+"/../extension/content/"+name+".js","utf8");
 let ready=true,current,sent=[];
 const doc={fonts:{check:()=>ready},defaultView:{getComputedStyle:()=>({fontFamily:"exam-data-decrypt-font",backgroundImage:"none"})},
 createElement:()=>({getContext:()=>({measureText:()=>({width:80}),fillText(){}}),toDataURL:()=>png})};
 const node={nodeType:1,localName:"div",matches:()=>false,childNodes:[]};
 const stem={...node,childNodes:[{nodeType:3,nodeValue:"示例判断题干"}]};
 const icon={...node,querySelector:s=>s===".radioText"?node:null};
 const root={ownerDocument:doc,closest:()=>null,querySelector:()=>root,querySelectorAll:s=>s===".problem-body"?[stem]:[icon,icon]};
 const ctx=vm.createContext({questionVisible:()=>true,questionState:{current:()=>current},
 chrome:{runtime:{connect:()=>({onMessage:{addListener(){}},onDisconnect:{addListener(){}},postMessage:m=>sent.push(m)})}}});
 vm.runInContext(read("question-parser")+ "\n"+read("answers"),ctx);
 function click(type,provider){
   current=ctx.parseQuestion({root,number:"16",type},"sample");
   ctx.createAnswers().click({showAnswer(){}},provider);
 }
 for(const p of ["deepseek","gpt"]){
   click("判断题",p);
   assert.equal(sent.at(-1).provider,p);
   assert.equal(current.options.length,0);
   assert.equal(input(current)[0].content.find(x=>x.type==="input_image").image_url,png);
 }
 click("单选题","deepseek");assert.ok(current.warnings.includes("部分选项内容为空。"));
 ready=false;click("判断题","deepseek");assert.equal(sent.length,2);
});
