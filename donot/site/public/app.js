import { inspect, openVault, storageKey, writeVault } from "./vault.js?v=0.6.0";
import { offerReminder } from "./reminders.js?v=0.6.0";
import { actionFrom, active, dateFor, itemStats, localDay, remove, toggle } from "./checklist.js?v=0.6.0";

const $ = selector => document.querySelector(selector);
const pageSize = 14;
const format = options => new Intl.DateTimeFormat("en-US", {
  weekday: "long", day: "numeric", timeZone: "UTC", ...options,
});
const todayFormat = format({ month: "long" });
const pastFormat = format({ month: "short", year: "numeric" });
let today = localDay();
let daysShown = pageSize;
let session;
let generation = 0;
let setup;
const intro = $("#intro");
const gate = $("#gate");
let started = false;

// iOS can pan the visual viewport as well as shrink it for the keyboard.
const viewport = window.visualViewport;
function fitPasscode() {
  if (gate.hidden) return;
  const height = viewport?.height ?? innerHeight;
  document.body.style.setProperty("--gate-height", height + "px");
  document.body.style.setProperty("--gate-top", (viewport?.offsetTop ?? 0) + "px");
  gate.classList.toggle("compact", height < 520);
}
(viewport ?? window).addEventListener("resize", fitPasscode);
viewport?.addEventListener("scroll", fitPasscode);

function focusPasscode() {
  if (document.hidden || gate.hidden || $("#enter").disabled) return;
  fitPasscode();
  $("#code").focus({ preventScroll: true });
}

$("#start").onclick = () => {
  started = true;
  intro.hidden = true;
  gate.hidden = false;
  focusPasscode();
};

function lock() {
  generation++;
  session = null;
  editing = null;
  daysShown = pageSize;
  $("main").hidden = $("#lock").hidden = $("#reminder").hidden = true;
  for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
  $("#editor form").reset();
  $("#item-title").textContent = "";
  $("#rows").replaceChildren();
  $("#days").replaceChildren();
  updateCount($(".progress strong"), today, []);
  gate.reset();
  intro.hidden = true;
  gate.hidden = false;
  $("#gate .error").textContent = "";
  try {
    const state = inspect();
    setup = state.setup;
    if (setup && !state.migrating && !started) {
      intro.hidden = false;
      gate.hidden = true;
    }
    $("#gate-title").textContent = setup ? "Create a passcode" : "Unlock Do Not";
    $("#gate-note").textContent = setup
      ? (state.migrating ? "Use at least 6 digits to encrypt your existing list and history on this device."
        : "Use at least 6 digits.")
      : "Enter your passcode to open your list.";
    $("#repeat").hidden = !setup;
    $("#enter").textContent = setup ? "Set passcode" : "Unlock";
    $("#enter").disabled = false;
    focusPasscode();
  } catch {
    $("#gate-title").textContent = "List unavailable";
    $("#gate-note").textContent = "Check your browser’s storage permissions and reload.";
    $("#enter").disabled = true;
  }
}

gate.onsubmit = async event => {
  event.preventDefault();
  const code = $("#code").value;
  const error = $("#gate .error");
  if (!/^[0-9]{6,64}$/.test(code)) {
    error.textContent = "Use at least 6 digits.";
    return;
  }
  if (setup && code !== $("#repeat").value) {
    error.textContent = "The passcodes don’t match. Try again.";
    return;
  }
  const attempt = generation;
  $("#enter").disabled = true;
  error.textContent = "";
  try {
    await pending;
    if (generation !== attempt) return;
    const opening = openVault(code, setup);
    // A first unlock can write the encrypted list even if the app is backgrounded.
    if (setup) pending = opening.then(() => {}, () => {});
    const opened = await opening;
    if (generation !== attempt) {
      // Setup may have completed while the page was in the background.
      if (setup && !session) lock();
      return;
    }
    session = opened;
  } catch {
    if (generation !== attempt) return;
    error.textContent = setup ? "Couldn’t encrypt your list. Check site storage and try again."
      : "Couldn’t unlock your list. Check your passcode and try again.";
    gate.reset();
    $("#enter").disabled = false;
    focusPasscode();
    return;
  }
  gate.reset();
  gate.hidden = true;
  $("main").hidden = $("#lock").hidden = $("#reminder").hidden = false;
  $("main .error").textContent = "";
  render();
  offerReminder();
};

$("#lock").onclick = () => {
  lock();
  checkForUpdate();
};

// Serialize edits so rapid taps can't overwrite each other during encryption.
let pending = Promise.resolve();
function save(change, scope = $("main")) {
  // Keep the queue attached to its original list even if the UI locks mid-save.
  const current = session;
  pending = pending.then(async () => {
    if (!current) return false;
    const error = scope.querySelector(".error");
    const next = structuredClone(current.items);
    const message = change(next);
    if (message) {
      error.textContent = message;
      return false;
    }
    try {
      await writeVault(current.vault, next);
    } catch {
      const target = current === session ? error : $("#gate .error");
      target.textContent = "Couldn’t save. Check storage permissions and try again.";
      return false;
    }
    current.items = next;
    if (current !== session) return false;
    error.textContent = "";
    return true;
  });
  return pending;
}

function updateCount(node, day, list) {
  const count = list.filter(item => item.outcomes[day]).length;
  node.textContent = count + "/" + list.length;
  node.setAttribute("aria-label", count + " of " + list.length + " recorded");
  if (day !== today) return;

  const avoided = list.filter(item => item.outcomes[day] === "avoided").length;
  const didIt = count - avoided;
  const unmarked = list.length - count;
  const percent = n => list.length ? 100 * n / list.length : 0;
  const detail = n => n + " · " + Math.round(percent(n)) + "%";
  $("#avoided-arc").setAttribute("stroke-dasharray", percent(avoided) + " 100");
  $("#did-arc").setAttribute("stroke-dasharray", percent(didIt) + " 100");
  $("#did-arc").setAttribute("stroke-dashoffset", -percent(avoided));
  $("#avoided-count").textContent = detail(avoided);
  $("#did-count").textContent = detail(didIt);
  $("#unmarked-count").textContent = detail(unmarked);
  $(".progress").disabled = !list.length;
  $(".progress").setAttribute("aria-label",
    "Today’s breakdown, " + avoided + " avoided, " + didIt + " did it, " + unmarked + " unmarked");
}

$(".progress").onclick = () => $("#breakdown").showModal();

function setOutcome(row, outcome) {
  row.dataset.outcome = outcome || "";
  for (const button of row.querySelectorAll(".vote")) {
    button.setAttribute("aria-pressed", button.dataset.outcome === outcome);
  }
}

function updateStats(item, labels) {
  for (const { day, success, streak } of itemStats(item, today - daysShown, today)) {
    const label = labels.get(day);
    const rateText = success === null ? "" : success + "% success";
    const streakText = streak ? streak + "-day streak" : "";
    if (label.rate.textContent !== rateText) label.rate.textContent = rateText;
    if (label.streak.textContent !== streakText) label.streak.textContent = streakText;
  }
}

async function record(id, day, outcome, row, count, labels) {
  let item;
  const saved = await save(next => {
    item = next.find(entry => entry.id === id);
    if (item) toggle(item, day, outcome);
  });
  if (!saved) return;
  if (!item || !active(item, day) || !row.isConnected) return render();
  setOutcome(row, item.outcomes[day]);
  updateStats(item, labels);
  updateCount(count, day, session.items.filter(entry => active(entry, day)));
}

function renderRows(container, day, count, statLabels) {
  const list = session.items.filter(item => active(item, day));
  container.replaceChildren();
  updateCount(count, day, list);
  if (day !== today && !list.length) {
    count.hidden = true;
    container.textContent = "No items";
  }
  for (const item of list) {
    const row = $("#row").content.firstElementChild.cloneNode(true);
    const action = row.querySelector(".action");
    action.querySelector("span").textContent = "Do not " + item.action;
    action.onclick = () => edit(item.id, day);
    const labels = statLabels.get(item.id);
    labels.set(day, { rate: action.querySelector(".rate"), streak: action.querySelector(".streak") });
    setOutcome(row, item.outcomes[day]);
    for (const vote of row.querySelectorAll(".vote")) {
      const outcome = vote.dataset.outcome;
      const label = outcome === "avoided" ? "I avoided it" : "I did it";
      vote.setAttribute("aria-label", label + ", " + item.action);
      vote.title = label;
      vote.onclick = () => record(item.id, day, outcome, row, count, labels);
    }
    container.append(row);
  }
  return list.length;
}

function render() {
  const { items } = session;
  today = localDay();
  $("time").textContent = todayFormat.format(dateFor(today));
  $("time").dateTime = dateFor(today).toISOString().slice(0, 10);
  const statLabels = new Map(items.map(item => [item.id, new Map()]));
  const hasItems = renderRows($("#rows"), today, $(".progress strong"), statLabels) > 0;
  $("#welcome").hidden = hasItems;
  $("#legend").hidden = !hasItems;
  $("#today-list").classList.toggle("empty", !hasItems);

  const start = items.reduce((first, item) => Math.min(first, item.start), today);
  $("#no-history").hidden = start < today;
  $("#days").replaceChildren();
  for (let day = today - 1; day >= Math.max(start, today - daysShown); day--) {
    const heading = document.createElement("h3");
    const count = document.createElement("span");
    heading.append(pastFormat.format(dateFor(day)), count);
    const list = document.createElement("div");
    list.className = "list";
    renderRows(list, day, count, statLabels);
    $("#days").append(heading, list);
  }
  for (const item of items) updateStats(item, statLabels.get(item.id));
  $("#more").hidden = today - daysShown <= start;
}

$("#more").onclick = () => {
  daysShown += pageSize;
  render();
};

const editor = $("#editor");
const removal = $("#confirm");
const action = $("#action");
let editing;

function edit(id, day) {
  const item = session.items.find(entry => entry.id === id);
  editing = id;
  $("#editor-title").textContent = item ? "Reflection" : "New item";
  $("#new-item").hidden = !!item;
  $("#item-title").hidden = !item;
  $("#item-title").textContent = item ? "Do not " + item.action : "";
  action.value = "";
  $("#feeling").value = item?.feeling || "";
  $("#reason").value = item?.reason || "";
  $("#save").textContent = item ? "Save" : "Add item";
  $("#save").disabled = !item;
  $("#remove").hidden = !item || day !== today;
  $("#editor .error").textContent = "";
  editor.showModal();
  if (!item) action.focus();
}

$("#add").onclick = () => edit();
action.oninput = () => { $("#save").disabled = !actionFrom(action.value); };
$("#editor form").onsubmit = async event => {
  event.preventDefault();
  const text = actionFrom(action.value);
  const id = editing;
  if (!id && !text) return;
  const reflection = { feeling: $("#feeling").value, reason: $("#reason").value };
  $("#save").disabled = true;
  if (await save(next => {
    if (id) {
      const item = next.find(item => item.id === id);
      if (!item) return "This item was removed in another tab.";
      Object.assign(item, reflection);
    } else {
      next.push({ id: crypto.randomUUID(), action: text, start: localDay(), outcomes: {}, ...reflection });
    }
  }, editor)) {
    editor.close();
    render();
  }
  $("#save").disabled = false;
};

$("#remove").onclick = () => {
  $("#confirm .error").textContent = "";
  removal.showModal();
};
$("#delete").onclick = async () => {
  const id = editing;
  if (await save(next => {
    const item = next.find(entry => entry.id === id);
    if (item) remove(next, item, localDay());
  }, removal)) {
    removal.close();
    editor.close();
    render();
  }
};

for (const button of document.querySelectorAll(".close")) {
  button.onclick = () => button.closest("dialog").close();
}

const version = $('meta[name="donot-version"]').content;
$("#version").textContent = "Do Not " + version;
const update = $("#update");
let checkNumber = 0;

async function checkForUpdate(manual = false) {
  if (document.hidden) return;
  const check = ++checkNumber;
  try {
    const response = await fetch("/version.txt", { cache: "no-store" });
    if (!response.ok) return;
    const latest = (await response.text()).trim();
    if (check !== checkNumber || !/^\d+\.\d+\.\d+$/.test(latest)) return;
    update.hidden = latest === version;
    if (update.hidden) return;

    let saving;
    do {
      saving = pending;
      await saving;
    } while (saving !== pending);
    if (check !== checkNumber || document.hidden || !navigator.onLine ||
        $("dialog[open]") || $("#enter").disabled) return;
    if (!manual && (session || $("#code").value || $("#repeat").value || $("#gate .error").textContent)) return;
    location.reload();
  } catch {
    // Keep the current page usable if the network is down.
  }
}

update.onclick = () => checkForUpdate(true);
window.addEventListener("online", () => checkForUpdate());
setInterval(checkForUpdate, 15 * 60 * 1000);

let rollover;
function checkDate() {
  clearTimeout(rollover);
  if (session && today !== localDay()) render();
  const midnight = new Date();
  midnight.setHours(24, 0, 0, 0);
  rollover = setTimeout(checkDate, Math.max(1, midnight - Date.now()));
}

window.addEventListener("storage", event => {
  if (event.key === storageKey || event.key === null) lock();
});
window.addEventListener("pagehide", lock);
window.addEventListener("pageshow", event => {
  if (event.persisted) lock();
  checkDate();
  checkForUpdate();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) lock();
  else {
    focusPasscode();
    checkDate();
    checkForUpdate();
  }
});
window.addEventListener("focus", checkDate);
lock();
checkDate();
