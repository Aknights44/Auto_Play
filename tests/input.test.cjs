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
