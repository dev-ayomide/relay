import { DAYS } from "@relay/shared/schemas";

/** A valid IANA time zone, or UTC. */
export function zoneOr(tz: string | null | undefined) {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/** "Mon 14 Dec, 6:00 PM" in that time zone. */
export function formatAt(d: Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: zoneOr(tz), weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute} ${String(p.dayPeriod ?? "").toUpperCase()}`.trim();
}

/** The calendar's day and "H:MM" for a moment, in that time zone. */
export function calendarSlot(d: Date, tz: string): { day: (typeof DAYS)[number]; time: string } {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: zoneOr(tz), weekday: "short", hour: "numeric", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  const day = (DAYS as readonly string[]).includes(p.weekday) ? (p.weekday as (typeof DAYS)[number]) : "Mon";
  return { day, time: `${Number(p.hour)}:${p.minute}` };
}

/** "Fri 11 Dec 2026, 22:31 (Africa/Lagos, UTC+01:00)": what the agent is told the time is. */
export function nowLine(d: Date, tz: string) {
  const zone = zoneOr(tz);
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "longOffset" });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  const offset = String(p.timeZoneName ?? "GMT").replace("GMT", "UTC") || "UTC";
  return `${p.weekday} ${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} (${zone}, ${offset === "UTC" ? "UTC+00:00" : offset})`;
}
