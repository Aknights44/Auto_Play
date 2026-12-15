const test=require("node:test");
const assert=require("node:assert/strict");
const {originFor}=require("../backend/binding");
test("bind only exact Chrome extension IDs",()=>{
 const id="abcdefghijklmnop".repeat(2);
 assert.equal(originFor(id),"chrome-extension://"+id);
 for(const bad of ["","*",id+"/","https://"+id,"z".repeat(32),id+"a"])assert.throws(()=>originFor(bad));
});
