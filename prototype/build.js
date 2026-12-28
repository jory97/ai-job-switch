// 把網頁合成一個檔案，用來上線（_site/index.html）或直接傳給別人：node prototype/build.js
const { readFileSync: read, writeFileSync: write, mkdirSync } = require("node:fs");
const { createHash } = require("node:crypto");
process.chdir(__dirname);
let html = read("index.html", "utf8");
html = html.replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${read("style.css", "utf8")}</style>`);
for (const file of ["plan.js", "services.js", "app.js"]) html = html.replace(`<script src="${file}"></script>`, () => `<script>\n${read(file, "utf8")}</script>`);
// 內容安全政策：只允許這幾段程式執行，也不准把資料送到別的網站
const hashes = [...html.matchAll(/<script>([^]*?)<\/script>/g)].map(m => `'sha256-${createHash("sha256").update(m[1].replace(/\r\n/g, "\n")).digest("base64")}'`);
const csp = `default-src 'none'; script-src ${hashes.join(" ")}; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; base-uri 'none'; form-action 'none'`;
html = html.replace(/<meta charset="[^"]*">/i, m => `${m}\n<meta http-equiv="Content-Security-Policy" content="${csp}">`);
if (hashes.length !== 3 || !html.includes("Content-Security-Policy")) throw new Error("沒有加上內容安全政策");
if (/src="|href="style/.test(html)) throw new Error("還有檔案沒有合併");
write("案子開關-試用版.html", html);
mkdirSync("../_site", { recursive: true });
write("../_site/index.html", html);
