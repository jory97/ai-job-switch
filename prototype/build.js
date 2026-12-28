// 把網頁合成一個檔案，用來上線（_site/index.html）或直接傳給別人：node prototype/build.js
const { readFileSync: read, writeFileSync: write, mkdirSync } = require("node:fs");
process.chdir(__dirname);
let html = read("index.html", "utf8");
html = html.replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${read("style.css", "utf8")}</style>`);
for (const file of ["plan.js", "services.js", "app.js"]) html = html.replace(`<script src="${file}"></script>`, () => `<script>\n${read(file, "utf8")}</script>`);
if (/src="|href="style/.test(html)) throw new Error("還有檔案沒有合併");
write("案子開關-試用版.html", html);
mkdirSync("../_site", { recursive: true });
write("../_site/index.html", html);
