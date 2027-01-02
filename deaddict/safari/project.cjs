const { execFileSync } = require("node:child_process");
const { cpSync, existsSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");

process.chdir(__dirname);
const source = path.resolve("../extension");
const staging = path.resolve("build/extension");
cpSync(source, staging, { recursive: true });

const manifest = require(path.join(source, "manifest.json"));
const mobile = "https://m.youtube.com/*";
manifest.host_permissions.push(mobile);
manifest.content_scripts[0].matches.push(mobile);
manifest.web_accessible_resources[0].matches.push(mobile);
manifest.background = { scripts: ["sites.js", "background.js"] };
writeFileSync(path.join(staging, "manifest.json"), JSON.stringify(manifest, null, 2));

if (process.argv.includes("--web-only")) process.exit(0);
const project = "build/Deaddict/Deaddict.xcodeproj/project.pbxproj";
// Keep local team, signing and build number choices on subsequent runs.
if (!existsSync(project)) {
  execFileSync("xcrun", [
    "safari-web-extension-packager", staging, "--project-location", path.resolve("build"),
    "--app-name", "Deaddict", "--bundle-identifier", "sh.aak.deaddict",
    "--no-open", "--no-prompt"
  ], { stdio: "inherit" });
}

const resources = "build/Deaddict/Shared (App)/Resources";
cpSync("Main.html", resources + "/Base.lproj/Main.html");

writeFileSync(project, readFileSync(project, "utf8")
  .replaceAll(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${manifest.version};`)
  .replaceAll(/IPHONEOS_DEPLOYMENT_TARGET = [^;]+;/g, "IPHONEOS_DEPLOYMENT_TARGET = 18.0;")
  .replaceAll(/MACOSX_DEPLOYMENT_TARGET = [^;]+;/g, "MACOSX_DEPLOYMENT_TARGET = 15.0;"));

execFileSync("xcrun", ["swift", "icon.swift", path.join(source, "icon.png"),
  "build/Deaddict/Shared (App)/Assets.xcassets/AppIcon.appiconset/universal-icon-1024@1x.png"]);
