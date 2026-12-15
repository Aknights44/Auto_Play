const fs=require("node:fs");
const path=require("node:path");
const {spawnSync}=require("node:child_process");
const file=path.join(__dirname,"../private/session.dpapi");
function crypt(value,operation) {
  const script='Add-Type -AssemblyName System.Security; $ErrorActionPreference="Stop"; $bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::'+operation+'($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))';
  const p=spawnSync(path.join(process.env.SystemRoot,"System32/WindowsPowerShell/v1.0/powershell.exe"),
    ["-NoProfile","-NonInteractive","-Command",script],{input:value.toString("base64"),windowsHide:true,timeout:10000});
  if (p.status!==0 || !p.stdout.length) throw Error("DPAPI");
  return Buffer.from(p.stdout.toString(),"base64");
}
function save(data) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file+".tmp",crypt(Buffer.from(JSON.stringify(data)),"Protect"),{flush:true});
  fs.renameSync(file+".tmp",file);
}
function load(){
  if (fs.existsSync(file)){
    const data=JSON.parse(crypt(fs.readFileSync(file),"Unprotect"));
    if(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(data.host)){
      data.host="urn:uuid:"+data.host;
      save(data);
    }
    return data;
  }
  const init={host:"urn:uuid:"+crypto.randomUUID(),accounts:[]};
  save(init);return init;
}
module.exports={save,load};
