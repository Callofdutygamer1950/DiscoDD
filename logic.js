// Plain helper functions (no Firebase), so they can be tested on their own.

export const BLOCK_MS = 15 * 60 * 1000; // each ride blocks 15 minutes

const ACTIVE = new Set(["pending", "accepted"]);
export const isActive = (s) => ACTIVE.has(s.status);

/** "23:20" -> the epoch ms of that time tonight (after midnight rolls into the next day). */
export function timeToNightMs(hhmm, nightStartMs) {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(nightStartMs);
  d.setHours(h, m, 0, 0);
  if (d.getTime() < nightStartMs) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** The booked ride that overlaps a pickup at `ms`, or null. Declined rides don't count. */
export function conflictFor(ms, slots) {
  return slots.find((s) => isActive(s) && Math.abs(s.startMs - ms) < BLOCK_MS) || null;
}

/** Booked windows merged together, for the "Already taken" list. */
export function takenRanges(slots) {
  const sorted = slots.filter(isActive).map((s) => s.startMs).sort((a, b) => a - b);
  const out = [];
  for (const start of sorted) {
    const last = out[out.length - 1];
    if (last && start <= last.to) last.to = Math.max(last.to, start + BLOCK_MS);
    else out.push({ from: start, to: start + BLOCK_MS });
  }
  return out;
}

/** Returns a message explaining why the time can't be booked, or null if it's fine. */
export function checkTime(ms, settings, slots, now = Date.now()) {
  if (!settings || !settings.open) return "Not taking rides right now.";
  if (ms < now - 60 * 1000) return "That time has already passed.";
  if (ms < settings.startMs || ms + BLOCK_MS > settings.endMs) {
    return `Pick a time between ${fmtTime(settings.startMs)} and ${fmtTime(settings.endMs - BLOCK_MS)}.`;
  }
  const c = conflictFor(ms, slots);
  if (c) return `That overlaps a ride at ${fmtTime(c.startMs)}. Pick a time at least 15 minutes away.`;
  return null;
}

export function fmtTime(ms) {
  return new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export const money = (cents) => "$" + (cents / 100).toFixed(2);

/** Accepts (724) 555-1234, 724.555.1234, +1 724 555 1234 … returns 10 digits or null. */
export function cleanPhone(s) {
  let d = String(s).replace(/\D/g, "");
  if (d.length === 11 && d[0] === "1") d = d.slice(1);
  return d.length === 10 ? d : null;
}

/** Every open pickup time tonight, `stepMin` apart, skipping past and booked/blocked times. */
export function openTimes(settings, slots, now = Date.now(), stepMin = 5) {
  if (!settings || !settings.open) return [];
  const step = stepMin * 60 * 1000;
  const first = Math.max(settings.startMs, Math.ceil(now / step) * step);
  const out = [];
  for (let t = first; t + BLOCK_MS <= settings.endMs; t += step) {
    if (!conflictFor(t, slots)) out.push(t);
  }
  return out;
}
