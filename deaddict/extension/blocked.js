const sites = globalThis.deaddictSites;
const original = location.hash.slice(1);
// Only restore an exact supported origin, even for a forged fragment.
const host = Object.keys(sites).find(host => original.startsWith(`https://${host}/`));
const { name, blockKey, defaults } = sites[host ?? "www.youtube.com"];
document.title = document.querySelector("main").textContent = `${name} is blocked`;

async function restore() {
  const saved = await chrome.storage.local.get(defaults);
  if (!saved[blockKey]) location.replace(host ? original : "https://www.youtube.com/");
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (blockKey in changes) restore();
});
restore();
