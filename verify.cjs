"use strict";
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const root = __dirname;
const hash = value => crypto.createHash("sha256").update(value).digest("hex");
const text = file => fs.readFileSync(path.join(root,file),"utf8").replace(/\r\n/g,"\n");
function files(dir="") {
  return fs.readdirSync(path.join(root,dir),{withFileTypes:true}).flatMap(item=>{
    const name = dir + item.name;
    if ([".git","backend/private","signature.json"].includes(name)) return [];
    if (item.isSymbolicLink()) throw Error("Unexpected link: "+name);
    return item.isDirectory()?files(name+"/"):[name];
  }).sort();
}
function inventory(){
  return Object.fromEntries(files().map(name=>[name,hash(text(name))]));
}
if(require.main===module){
  const {publicKey,signature,manifest}=JSON.parse(text("signature.json"));
  const key=Buffer.from(publicKey,"base64");
  const fingerprint=hash(key);
  console.log("Public key SHA-256",fingerprint);
  if(process.argv[2] && process.argv[2]!==fingerprint) throw Error("Wrong signing key");
  if(!crypto.verify(null,Buffer.from(JSON.stringify(manifest)),{key,format:"der",type:"spki"},Buffer.from(signature,"base64")))
    throw Error("Invalid signature");
  const actual=inventory();
  for(const name of new Set([...Object.keys(actual),...Object.keys(manifest.files)]))
    if(actual[name]!==manifest.files[name]) throw Error("Changed, missing or extra file: "+name);
  console.log("Verified",manifest.project,manifest.version,Object.keys(actual).length,"files");
}
module.exports={inventory,hash,files};

