// В публичный каталог попадают только файлы витрины, без скриптов обслуживания, журналов и тестов.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const out = path.join(root, "dist");
const files = [
  "index.html", "style.css", "app.js", "i18n.js", "favicon.ico", "favicon.svg",
  "robots.txt", "sitemap.xml", "qrcode.png",
  "google937c8c4cad5c4155.html", "yandex_8dd19446682f2901.html",
  "Videos/Broll2_mobile_web.mp4", "Videos/Broll2.webm", "Videos/Broll2_mobile.mp4"
];
for (const entry of fs.readdirSync(path.join(root, "images"), { recursive: true })) {
  if (/\.(webp|png|jpe?g|svg|gif|avif)$/i.test(entry)) files.push(path.join("images", entry));
}
for (const file of files) {
  const target = path.join(out, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(root, file), target);
}
console.log("Файлов для публикации:", files.length);
