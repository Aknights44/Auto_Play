const fs = require("node:fs");
const path = require("node:path");
const {createInterface} = require("node:readline/promises");
const file = path.join(__dirname, "private", "extension-id.txt");

function originFor(id) {
  if(!/^[a-p]{32}$/.test(id)) throw Error("扩展 ID 无效，请从 chrome://extensions 复制 Auto_Play 的 32 位 ID");
  return "chrome-extension://" + id;
}

async function bind(reset) {
  if (!reset && fs.existsSync(file)) return originFor(fs.readFileSync(file,"utf8").trim());
  const rl = createInterface({input:process.stdin, output:process.stdout});
  try {
    const id = (await rl.question("Auto_Play extension ID (chrome://extensions): ")).trim();
    const origin = originFor(id);
    fs.mkdirSync(path.dirname(file), {recursive:true});
    fs.writeFileSync(file,id);
    return origin;
  } finally { rl.close(); }
}
module.exports = {bind,originFor};
