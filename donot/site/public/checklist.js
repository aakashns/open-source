// Encode local calendar dates as whole days, independent of DST and offset changes.
const dayMs = 86400000;

export function localDay(date = new Date()) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / dayMs;
}

export function dateFor(day) {
  return new Date(day * dayMs);
}

export function actionFrom(text) {
  return text.trim().replace(/^do not(?:\s+|$)/i, "");
}

export function active(item, day) {
  return item.start <= day && (item.end == null || day < item.end);
}

export function* itemStats(item, since, today) {
  const first = Math.max(item.start, since);
  if (!active(item, first)) return;

  // Include check-ins before the oldest visible History row.
  let recorded = 0, avoided = 0, streak = 0;
  for (const day in item.outcomes) {
    if (day < item.start || day >= first) continue;
    recorded++;
    if (item.outcomes[day] === "avoided") avoided++;
  }
  for (let day = first - 1; day >= item.start && item.outcomes[day] === "avoided"; day--) {
    streak++;
  }
  for (let day = first; day <= today && active(item, day); day++) {
    const outcome = item.outcomes[day];
    if (outcome) recorded++;
    if (outcome === "avoided") {
      avoided++;
      streak++;
    } else if (day !== today || outcome) streak = 0;
    const success = recorded ? Math.round(100 * avoided / recorded) : null;
    yield { day, success, streak };
  }
}

export function toggle(item, day, outcome) {
  if (!active(item, day)) return;
  if (item.outcomes[day] === outcome) delete item.outcomes[day];
  else item.outcomes[day] = outcome;
}

export function remove(items, item, today) {
  if (!active(item, today)) return;
  if (item.start === today) {
    items.splice(items.indexOf(item), 1);
    return;
  }
  item.end = today;
  for (const day in item.outcomes) {
    if (Number(day) >= today) delete item.outcomes[day];
  }
}
