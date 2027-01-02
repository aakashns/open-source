const sites = globalThis.deaddictSites;
const buttons = document.querySelectorAll("nav button");
const blocked = document.querySelector("#blocked");
const controls = document.querySelector("fieldset");
const reset = document.querySelector("#reset");
const summary = document.querySelector("footer span");
let site;

function select(host) {
  site = sites[host];
  for (const button of buttons) {
    if (sites[button.dataset.host] === site) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  document.querySelector("#block-label").textContent = `Block ${site.name}`;
  controls.replaceChildren();
  for (const [title, items] of Object.entries(site.groups)) {
    const heading = document.createElement("h2");
    heading.textContent = title;
    controls.append(heading);
    for (const [id, name] of items) {
      const label = document.createElement("label");
      label.textContent = name;
      const input = document.createElement("input");
      input.type = "checkbox";
      input.role = "switch";
      input.name = id;
      input.onchange = () => chrome.storage.local.set({ [id]: input.checked });
      label.append(input);
      controls.append(label);
    }
  }

  const label = document.createElement("label");
  label.textContent = "Timer Location";
  const menu = document.createElement("select");
  menu.name = site.cornerKey;
  menu.add(new Option("Top right", "top-right"));
  menu.add(new Option("Top left", "top-left"));
  menu.add(new Option("Bottom right", "bottom-right"));
  menu.add(new Option("Bottom left", "bottom-left"));
  menu.onchange = () => chrome.storage.local.set({ [menu.name]: menu.value });
  label.append(menu);
  controls.append(label);
  render();
}

async function render() {
  const current = site;
  const saved = await chrome.storage.local.get(current.defaults);
  if (current !== site) return;
  for (const input of controls.elements) {
    if (input.type === "checkbox") input.checked = saved[input.name];
    else input.value = saved[input.name];
  }
  blocked.checked = saved[site.blockKey];
  controls.disabled = reset.disabled = blocked.checked;
  const count = site.features.filter(([id]) => saved[id]).length;
  if (blocked.checked) summary.textContent = `${site.name} is blocked`;
  else summary.textContent = `${count} of ${site.features.length} switches on`;
}

for (const button of buttons) button.onclick = () => select(button.dataset.host);
blocked.onchange = () => chrome.storage.local.set({ [site.blockKey]: blocked.checked });
reset.onclick = () => chrome.storage.local.set(site.defaults);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (site && Object.keys(changes).some(id => id in site.defaults)) render();
});

// Notify the timer when the popup opens and closes, even if the tab stays active.
chrome.runtime.connect({ name: "popup" });

// A blocked tab carries the original URL in its fragment.
chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
  const url = tab?.url ?? "";
  const original = url.startsWith(chrome.runtime.getURL("blocked.html") + "#") ? url.split("#")[1] : url;
  const host = Object.keys(sites).find(host => original.startsWith(`https://${host}/`));
  select(host ?? "www.youtube.com");
});
