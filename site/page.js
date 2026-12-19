// Fills in the download table and highlights the installer for this computer.
const base = "https://github.com/blr33/Graphling/releases/latest/download/";
const files = [
  { id: "mac-arm", label: "Mac with Apple Silicon (M1 or later)", file: "Graphling-macOS-AppleSilicon.dmg" },
  { id: "mac-x86", label: "Mac with an Intel processor", file: "Graphling-macOS-Intel.dmg" },
  { id: "mac", label: "Any Mac (universal, larger download)", file: "Graphling-macOS.dmg" },
  { id: "windows", label: "Windows 10 or 11", file: "Graphling-Windows-Setup.exe" },
  { id: "linux", label: "Linux (AppImage)", file: "Graphling-Linux.AppImage" },
  { id: "linux-deb", label: "Linux (Debian, Ubuntu .deb)", file: "Graphling-Linux.deb" },
];
const table = document.getElementById("files");
for (const f of files) {
  const tr = document.createElement("tr");
  tr.id = "row-" + f.id;
  const label = document.createElement("td");
  label.textContent = f.label;
  const cell = document.createElement("td");
  const link = document.createElement("a");
  link.href = base + f.file;
  link.textContent = f.file;
  cell.appendChild(link);
  tr.append(label, cell);
  table.appendChild(tr);
}
window.detectComputer().then(({ os, arch }) => {
  let pick = null;
  let said = "";
  if (os === "mac") {
    pick = arch === "arm" ? "mac-arm" : arch === "x86" ? "mac-x86" : "mac";
    said = arch === "arm" ? "Mac with Apple Silicon" : arch === "x86" ? "Mac with an Intel processor" : "Mac (this browser does not say which processor, so this is the universal version that runs on both)";
  } else if (os === "windows") {
    pick = "windows";
    said = "Windows";
  } else if (os === "linux") {
    pick = "linux";
    said = "Linux";
  } else if (os === "mobile") {
    said = "a phone or tablet. Graphling is a desktop app: open this page on a Mac, Windows or Linux computer.";
  }
  const primary = document.getElementById("primary");
  if (pick) {
    const f = files.find((x) => x.id === pick);
    primary.href = base + f.file;
    primary.firstChild.textContent = "Download for " + (os === "mac" ? "Mac" : os === "windows" ? "Windows" : "Linux");
    document.getElementById("primary-sub").textContent = f.file;
    document.getElementById("row-" + pick).className = "match";
  }
  document.getElementById("detected").textContent = said ? "Detected: " + said + "." : "Pick your computer from the list below.";
  primary.dataset.pick = pick || "";
});
