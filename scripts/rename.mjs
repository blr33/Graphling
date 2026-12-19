// Applies the name in brand.json everywhere it is shown: the desktop app's name,
// window title and bundle identifier, and the web page title.
// Usage: edit brand.json, then run `node scripts/rename.mjs`.
import { readFileSync, writeFileSync } from "node:fs";

const brand = JSON.parse(readFileSync("brand.json", "utf8"));
const confPath = "apps/desktop/src-tauri/tauri.conf.json";
const conf = JSON.parse(readFileSync(confPath, "utf8"));
conf.productName = brand.name;
conf.identifier = brand.identifier;
conf.app.windows[0].title = brand.name;
conf.bundle.fileAssociations[0].ext = [brand.fileExtension];
conf.bundle.fileAssociations[0].name = `${brand.name} Project`;
conf.bundle.shortDescription = brand.tagline;
writeFileSync(confPath, JSON.stringify(conf, null, 2) + "\n");
const html = "apps/app/index.html";
writeFileSync(html, readFileSync(html, "utf8").replace(/<title>.*<\/title>/, `<title>${brand.name}</title>`));
console.log(`Renamed to ${brand.name}. Also update the README and the download button image.`);
