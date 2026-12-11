import { useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { CopyButton } from "../../components/CopyButton";
import { calculateBillableHours, calculateTotalHours, clockTimeInput, formatBillableDecimalHours, formatBillingAmount, formatDuration, parseClockTime } from "../../lib/billing";

type Period = "AM" | "PM";
type TimeFormat = "12h" | "24h";
type Session = { start: string; startPeriod: Period; end: string; endPeriod: Period };

function formatClockField(minutes: number, timeFormat: TimeFormat) {
  const hour = Math.floor(minutes / 60);
  const minute = String(minutes % 60).padStart(2, "0");
  return {
    value: `${timeFormat === "12h" ? hour % 12 || 12 : String(hour).padStart(2, "0")}:${minute}`,
    period: (hour >= 12 ? "PM" : "AM") as Period,
  };
}

function reformatClockField(value: string, period: Period, from: TimeFormat, to: TimeFormat) {
  try { return formatClockField(parseClockTime(clockTimeInput(value, period, from)), to); }
  catch { return { value, period }; /* Keep invalid or incomplete entries so they can still be edited. */ }
}

function ClockTimeField({ id, name, label, value, period, timeFormat, onChange, onPeriodChange }: {
  id: string;
  name: string;
  label: string;
  value: string;
  period: Period;
  timeFormat: TimeFormat;
  onChange: (value: string) => void;
  onPeriodChange: (period: Period) => void;
}) {
  function changeTime(raw: string) {
    const withPeriod = /^(.*?)\s*(AM|PM)\s*$/i.exec(raw);
    if (timeFormat === "12h" && withPeriod) {
      onChange(withPeriod[1].trim());
      onPeriodChange(withPeriod[2].toUpperCase() as Period);
    } else {
      onChange(raw);
    }
  }

  function normalizeTime() {
    const next = reformatClockField(value, period, timeFormat, timeFormat);
    onChange(next.value);
    onPeriodChange(next.period);
  }

  return (
    <div className="field">
      <label htmlFor={id}><span>{label}</span></label>
      <div className="billing-time-entry">
        <input id={id} name={name} value={value} onChange={(event) => changeTime(event.target.value)} onBlur={normalizeTime} placeholder={timeFormat === "12h" ? "1:30" : "13:30"} maxLength={32} aria-describedby="billing-time-help" spellCheck={false} autoComplete="off" />
        {timeFormat === "12h" && (
          <div className="segmented billing-switch" role="group" aria-label={`${label} AM or PM`}>
            {(["AM", "PM"] as const).map((option) => (
              <button key={option} type="button" className={period === option ? "on" : ""} aria-pressed={period === option} onClick={() => onPeriodChange(option)}>{option}</button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function TimeRow({ number, onRemove, children }: { number: string; onRemove: () => void; children: ReactNode }) {
  return (
    <div className="billing-row">
      <div className="billing-row-fields">{children}</div>
      {number && <button type="button" className="icon-btn" aria-label={`Remove time${number}`} title={`Remove time${number}`} onClick={onRemove}>×</button>}
    </div>
  );
}

export function BillableHoursTool() {
  const [entryMode, setEntryMode] = useState<"times" | "hours">("times");
  const [timeFormat, setTimeFormat] = useState<TimeFormat>("12h");
  const [sessions, setSessions] = useState<Session[]>([{ start: "1:30", startPeriod: "PM", end: "3:10", endPeriod: "PM" }]);
  const [hours, setHours] = useState([""]);
  const [hourlyRate, setHourlyRate] = useState("");
  const [unpaidBreak, setUnpaidBreak] = useState("0");
  const addButton = useRef<HTMLButtonElement>(null);
  const rowCount = entryMode === "times" ? sessions.length : hours.length;
  const rowNumber = (index: number) => rowCount > 1 ? ` ${index + 1}` : "";

  function updateSession(index: number, change: Partial<Session>) {
    setSessions((current) => current.map((session, i) => i === index ? { ...session, ...change } : session));
  }

  function addTime() {
    flushSync(() => {
      if (entryMode === "hours") setHours((current) => [...current, ""]);
      else setSessions((current) => {
        const period = current[current.length - 1].endPeriod;
        return [...current, { start: "", startPeriod: period, end: "", endPeriod: period }];
      });
    });
    document.getElementById(`${entryMode === "times" ? "start" : "hours"}-${rowCount}`)?.focus();
  }

  function removeTime(index: number) {
    if (entryMode === "hours") setHours((current) => current.filter((_, i) => i !== index));
    else setSessions((current) => current.filter((_, i) => i !== index));
    // The clicked button is gone, so keep keyboard focus in the form.
    addButton.current?.focus();
  }

  function changeTimeFormat(nextFormat: TimeFormat) {
    if (nextFormat === timeFormat) return;
    setSessions((current) => current.map((session) => {
      const start = reformatClockField(session.start, session.startPeriod, timeFormat, nextFormat);
      const end = reformatClockField(session.end, session.endPeriod, timeFormat, nextFormat);
      return { start: start.value, startPeriod: start.period, end: end.value, endPeriod: end.period };
    }));
    setTimeFormat(nextFormat);
  }

  const times = useMemo(() => sessions.map((session) => ({
    start: clockTimeInput(session.start, session.startPeriod, timeFormat),
    end: clockTimeInput(session.end, session.endPeriod, timeFormat),
  })), [sessions, timeFormat]);
  const unfinishedRow = times.findIndex(({ start, end }) => !start !== !end);
  const result = useMemo(() => {
    // Wait for half-finished rows, but let blank added rows leave the running total in place.
    if (!hourlyRate.trim() || (entryMode === "times"
      ? times.every(({ start }) => !start) || unfinishedRow >= 0
      : hours.every((value) => !value.trim()))) return null;
    try {
      const value = entryMode === "times"
        ? calculateBillableHours(times, hourlyRate, unpaidBreak)
        : calculateTotalHours(hours, hourlyRate, unpaidBreak);
      return { ok: true as const, value };
    } catch (error) {
      let message = error instanceof Error ? error.message : "Could not calculate billable hours.";
      const invalidClock = /^(?:Start|End) time(?: \d+)?:/.exec(message);
      if (entryMode === "times" && invalidClock) {
        message = `${invalidClock[0]} ${timeFormat === "12h" ? "enter a time such as 1:30 or 1 and choose AM or PM, or use the 24-hour format control for times such as 13:30." : "enter a 24-hour time such as 13:30."} Minutes must be between 0 and 59.`;
      }
      return { ok: false as const, message };
    }
  }, [entryMode, timeFormat, times, unfinishedRow, hours, hourlyRate, unpaidBreak]);
  const bill = result?.ok ? result.value : null;
  const decimalHours = bill ? formatBillableDecimalHours(bill) : null;
  const entryLines = bill?.entries.flatMap((entry, index) => {
    if (!entry) return [];
    if (entryMode === "hours") return [rowCount > 1 ? `Total hours ${index + 1}: ${hours[index].trim()}` : `Total hours entered: ${hours[index].trim()}`];
    const range = `${times[index].start} - ${times[index].end}${entry.nextDay ? " (next day)" : ""}`;
    return [rowCount > 1 ? `Time ${index + 1}: ${range}, ${formatDuration(entry.minutes)}` : range];
  }) ?? [];
  const summary = bill ? [
    ...entryLines,
    `${entryMode === "times" ? "Elapsed time" : "Total time entered"}: ${formatDuration(bill.elapsedMinutes)}`,
    `Unpaid break: ${bill.breakMinutes} minutes`,
    `Billable time: ${formatDuration(bill.billableMinutes)}${decimalHours?.reproducesPay ? ` (${decimalHours.exact ? "" : "approximately "}${decimalHours.text} hours)` : ""}`,
    `Hourly rate: ${formatBillingAmount(bill.hourlyRateCents)}`,
    `Total pay: ${formatBillingAmount(bill.totalCents)}`,
  ].join("\n") : "";

  const addTimeButton = <button ref={addButton} type="button" className="btn ghost" onClick={addTime}>+ Add another time</button>;

  return (
    <>
      <header className="tool-head">
        <span className="badge local">On device</span>
        <h1>Billable hours</h1>
        <p className="lede">Enter one or more start and end times or total hours, plus your hourly rate, to calculate total pay.</p>
      </header>
      <div className="workspace billing-workspace">
        <section className="panel stack" aria-label="Work session">
          <div className="field">
            <span>Enter time by</span>
            <div className="segmented billing-switch" role="group" aria-label="Time entry method">
              <button type="button" className={entryMode === "times" ? "on" : ""} aria-pressed={entryMode === "times"} onClick={() => setEntryMode("times")}>Start / end times</button>
              <button type="button" className={entryMode === "hours" ? "on" : ""} aria-pressed={entryMode === "hours"} onClick={() => setEntryMode("hours")}>Total hours</button>
            </div>
          </div>
          {entryMode === "times" ? (
            <>
              <div className="field">
                <span>Time format</span>
                <div className="segmented billing-switch" role="group" aria-label="Time format">
                  <button type="button" className={timeFormat === "12h" ? "on" : ""} aria-pressed={timeFormat === "12h"} onClick={() => changeTimeFormat("12h")}>12-hour</button>
                  <button type="button" className={timeFormat === "24h" ? "on" : ""} aria-pressed={timeFormat === "24h"} onClick={() => changeTimeFormat("24h")}>24-hour</button>
                </div>
              </div>
              {sessions.map((session, index) => (
                <TimeRow key={index} number={rowNumber(index)} onRemove={() => removeTime(index)}>
                  <ClockTimeField id={`start-${index}`} name="start" label={`Start time${rowNumber(index)}`} value={session.start} period={session.startPeriod} timeFormat={timeFormat} onChange={(start) => updateSession(index, { start })} onPeriodChange={(startPeriod) => updateSession(index, { startPeriod })} />
                  <ClockTimeField id={`end-${index}`} name="end" label={`End time${rowNumber(index)}`} value={session.end} period={session.endPeriod} timeFormat={timeFormat} onChange={(end) => updateSession(index, { end })} onPeriodChange={(endPeriod) => updateSession(index, { endPeriod })} />
                </TimeRow>
              ))}
              {addTimeButton}
              <p className="lede" id="billing-time-help" style={{ marginBottom: 0 }}>{timeFormat === "12h" ? "Enter 1:30 or just 1 and choose AM or PM. You can also enter 13:30; it converts to 1:30 PM when you leave the field." : "Enter a 24-hour time such as 13:30."} A single minute digit is accepted: 1:5 means 1:05. An earlier end time means the next day; matching times mean zero hours.</p>
            </>
          ) : (
            <>
              {hours.map((value, index) => (
                <TimeRow key={index} number={rowNumber(index)} onRemove={() => removeTime(index)}>
                  <label className="field">
                    <span>Total hours{rowNumber(index)}</span>
                    <input id={`hours-${index}`} name="totalHours" value={value} onChange={(event) => setHours((current) => current.map((item, i) => i === index ? event.target.value : item))} placeholder="7.5" inputMode="decimal" maxLength={16} aria-describedby="billing-hours-help" />
                  </label>
                </TimeRow>
              ))}
              {addTimeButton}
              <p className="lede" id="billing-hours-help" style={{ marginBottom: 0 }}>Use decimal hours, such as 7.5 for 7 hours 30 minutes, with up to four decimal places. Any unpaid break below is subtracted from the total.</p>
            </>
          )}
          <label className="field">
            <span>Hourly rate ($)</span>
            <input name="hourlyRate" value={hourlyRate} onChange={(event) => setHourlyRate(event.target.value)} placeholder="50.00" inputMode="decimal" maxLength={16} />
          </label>
          <label className="field">
            <span>Unpaid break (minutes, optional)</span>
            <input name="unpaidBreak" value={unpaidBreak} onChange={(event) => setUnpaidBreak(event.target.value)} placeholder="0" inputMode="numeric" maxLength={8} />
          </label>
        </section>
        <section className="panel stack" aria-label="Billing result">
          <div aria-live="polite" aria-atomic="true">
            {bill ? (
              <div className="stack">
                <div className="billing-total">
                  <span>Total pay</span>
                  <strong className="wrap">{formatBillingAmount(bill.totalCents)}</strong>
                </div>
                <div className="stat-grid">
                  <div className="stat"><span>Billable time</span><b>{formatDuration(bill.billableMinutes)}</b></div>
                  <div className="stat"><span>{decimalHours?.exact ? "Decimal hours" : "Approx. decimal hours"}</span><b>{decimalHours?.exact ? "" : "≈ "}{decimalHours?.text}</b></div>
                  <div className="stat"><span>{entryMode === "times" ? "Elapsed time" : "Total time entered"}</span><b>{formatDuration(bill.elapsedMinutes)}</b></div>
                  <div className="stat"><span>Unpaid break</span><b>{bill.breakMinutes} min</b></div>
                </div>
                {rowCount === 1 && bill.entries[0]?.nextDay && <p className="lede" style={{ marginBottom: 0 }}>This session ends the next day.</p>}
                {!decimalHours?.exact && <p className="lede" style={{ marginBottom: 0 }}>Decimal hours are approximate. Total pay uses the exact billable time.</p>}
                <p className="lede" style={{ marginBottom: 0 }}>{Number(bill.billableMinutes.toFixed(4))} billable minutes at {formatBillingAmount(bill.hourlyRateCents)}/hour. {entryMode === "times" ? "Pay uses exact minutes." : "Pay uses the decimal hours entered after subtracting any unpaid break."} The total is rounded to the nearest cent.</p>
              </div>
            ) : result && !result.ok ? (
              <p className="lede" role="alert">{result.message}</p>
            ) : (
              <p className="lede">{entryMode === "hours" ? "Enter total hours and an hourly rate" : rowCount > 1 && unfinishedRow >= 0 && hourlyRate.trim() ? `Finish or remove time ${unfinishedRow + 1}` : "Enter a start time, end time, and hourly rate"} to see your total.</p>
            )}
          </div>
          {rowCount > 1 && entryLines.length > 0 && <ul className="record-list" aria-label="Times included">{entryLines.map((line) => <li key={line}>{line}</li>)}</ul>}
          <div className="row"><CopyButton text={summary} /></div>
        </section>
      </div>
    </>
  );
}
