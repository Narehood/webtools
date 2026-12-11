const MINUTE_SCALE = 10000n;

export function parseClockTime(raw: string): number {
  const value = raw.trim();
  const twelveHour = /^(\d{1,2})(?::(\d{1,2}))?\s*(am|pm)$/i.exec(value);
  if (twelveHour) {
    const hour = Number(twelveHour[1]);
    const minute = Number(twelveHour[2] ?? 0);
    if (hour >= 1 && hour <= 12 && minute < 60) {
      return (hour % 12 + (twelveHour[3].toLowerCase() === "pm" ? 12 : 0)) * 60 + minute;
    }
  } else {
    const twentyFourHour = /^(\d{1,2}):(\d{1,2})$/.exec(value);
    if (twentyFourHour) {
      const hour = Number(twentyFourHour[1]);
      const minute = Number(twentyFourHour[2]);
      if (hour < 24 && minute < 60) return hour * 60 + minute;
    }
  }
  throw new Error("Use a time such as 1:30PM or 13:30.");
}

export function clockTimeInput(raw: string, period: "AM" | "PM", timeFormat: "12h" | "24h"): string {
  const value = raw.trim();
  const bareClock = /^(\d{1,2}):\d{1,2}$/.exec(value);
  // Hours 0 and 13–23 are unambiguous 24-hour entries; 1–12 still use the toggle.
  if (!value || timeFormat === "24h" || (bareClock && (Number(bareClock[1]) === 0 || Number(bareClock[1]) > 12))) return value;
  return `${value}${period}`;
}

function parseHourlyRate(raw: string): bigint {
  const value = raw.trim();
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) {
    throw new Error("Enter a nonnegative hourly rate with at most two decimal places.");
  }
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole || "0") * 100n + BigInt(fraction.padEnd(2, "0"));
}

function parseUnpaidBreak(raw: string, elapsedMinutes: number): number {
  const value = raw.trim() || "0";
  if (!/^\d+$/.test(value)) throw new Error("Enter unpaid break time as a nonnegative whole number of minutes.");
  const minutes = Number(value);
  if (!Number.isSafeInteger(minutes) || minutes > elapsedMinutes) throw new Error("Unpaid break time cannot exceed the total time entered.");
  return minutes;
}

type TimeEntry = { minuteUnits: bigint; nextDay: boolean };

// A null entry is a blank row: it keeps its place so results line up with the inputs.
function calculatePay(entries: (TimeEntry | null)[], hourlyRate: string, unpaidBreak: string) {
  const elapsedMinuteUnits = entries.reduce((sum, entry) => sum + (entry?.minuteUnits ?? 0n), 0n);
  if (!Number.isSafeInteger(Number(elapsedMinuteUnits))) throw new Error("Total hours is too large.");
  const elapsedMinutes = Number(elapsedMinuteUnits) / Number(MINUTE_SCALE);
  const breakMinutes = parseUnpaidBreak(unpaidBreak, elapsedMinutes);
  const billableMinuteUnits = elapsedMinuteUnits - BigInt(breakMinutes) * MINUTE_SCALE;
  const billableMinutes = Number(billableMinuteUnits) / Number(MINUTE_SCALE);
  const hourlyRateCents = parseHourlyRate(hourlyRate);
  const divisor = 60n * MINUTE_SCALE;
  // Keep money in integer cents and round once, after adding up the exact time.
  const totalCents = (billableMinuteUnits * hourlyRateCents + divisor / 2n) / divisor;
  return {
    entries: entries.map((entry) => entry && { minutes: Number(entry.minuteUnits) / Number(MINUTE_SCALE), nextDay: entry.nextDay }),
    elapsedMinutes, breakMinutes, billableMinutes, billableMinuteUnits, hourlyRateCents, totalCents,
  };
}

export function calculateBillableHours(sessions: { start: string; end: string }[], hourlyRate: string, unpaidBreak = "0") {
  const entries = sessions.map(({ start, end }, index) => {
    const number = sessions.length > 1 ? ` ${index + 1}` : "";
    if (number && !start.trim() && !end.trim()) return null;
    let startMinutes: number;
    let endMinutes: number;
    try { startMinutes = parseClockTime(start); }
    catch { throw new Error(`Start time${number}: use a time such as 1:30PM or 13:30.`); }
    try { endMinutes = parseClockTime(end); }
    catch { throw new Error(`End time${number}: use a time such as 3:10PM or 15:10.`); }
    const nextDay = endMinutes < startMinutes;
    return { minuteUnits: BigInt(endMinutes - startMinutes + (nextDay ? 1440 : 0)) * MINUTE_SCALE, nextDay };
  });
  return calculatePay(entries, hourlyRate, unpaidBreak);
}

export function calculateTotalHours(hours: string[], hourlyRate: string, unpaidBreak = "0") {
  const entries = hours.map((raw, index) => {
    const number = hours.length > 1 ? ` ${index + 1}` : "";
    const value = raw.trim();
    if (number && !value) return null;
    if (!/^(?:\d+(?:\.\d{0,4})?|\.\d{1,4})$/.test(value)) {
      throw new Error(`Total hours${number}: enter a nonnegative number with at most four decimal places, such as 7.5.`);
    }
    const [whole, fraction = ""] = value.split(".");
    // Preserve decimal hours exactly, including fractions of a minute, until final cent rounding.
    return { minuteUnits: (BigInt(whole || "0") * MINUTE_SCALE + BigInt(fraction.padEnd(4, "0"))) * 60n, nextDay: false };
  });
  return calculatePay(entries, hourlyRate, unpaidBreak);
}

export function formatBillableDecimalHours(bill: { billableMinuteUnits: bigint; hourlyRateCents: bigint; totalCents: bigint }) {
  const floor = bill.billableMinuteUnits / 60n;
  const remainder = bill.billableMinuteUnits % 60n;
  const nearest = floor + (remainder >= 30n ? 1n : 0n);
  const alternative = floor + (remainder >= 30n ? 0n : 1n);
  // Prefer the nearest four-place decimal, then its neighbor, if it reproduces the exact pay.
  const matching = [nearest, alternative].find((hours) => (hours * bill.hourlyRateCents + MINUTE_SCALE / 2n) / MINUTE_SCALE === bill.totalCents);
  const hours = matching ?? nearest;
  const text = `${hours / MINUTE_SCALE}.${(hours % MINUTE_SCALE).toString().padStart(4, "0")}`.replace(/\.?0+$/, "");
  return { text, exact: hours * 60n === bill.billableMinuteUnits, reproducesPay: matching !== undefined };
}

export function formatDuration(minutes: number): string {
  return `${Math.floor(minutes / 60)}h ${Number((minutes % 60).toFixed(4))}m`;
}

export function formatBillingAmount(cents: bigint): string {
  return `$${(cents / 100n).toLocaleString("en-US")}.${(cents % 100n).toString().padStart(2, "0")}`;
}
