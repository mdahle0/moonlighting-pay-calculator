// Calendar grid rendering + pay-period summary. Tapping a day opens the day
// editor window (ManualEntry.openModal).
const Calendar = {
  viewYear: new Date().getFullYear(),
  viewMonth: new Date().getMonth(), // 0-indexed

  init() {
    document.getElementById('prevMonth').addEventListener('click', () => this.shiftMonth(-1));
    document.getElementById('nextMonth').addEventListener('click', () => this.shiftMonth(1));
    this.render();
  },

  shiftMonth(delta) {
    this.viewMonth += delta;
    if (this.viewMonth < 0) { this.viewMonth = 11; this.viewYear--; }
    if (this.viewMonth > 11) { this.viewMonth = 0; this.viewYear++; }
    this.render();
  },

  render() {
    Dashboard.render();
    this.renderMonth();
    this.renderVacationList();
    this.renderSecondaryStats();
    this.renderOutlook();
    Paychecks.render();
    Stats.render();
  },

  // Every vacation period that touches this year (Settings > Year), oldest first.
  // Tap one to jump the calendar to the month it starts in. Ones that are over
  // stay on the list, greyed out.
  renderVacationList() {
    const yb = yearBounds();
    const todayStr = todayISO();
    const periods = (Store.getSettings().vacations || [])
      .filter(v => v.end >= yb.start && v.start <= yb.end)
      .slice().sort((a, b) => a.start.localeCompare(b.start));
    const days = v => v.half ? 0.5 : Math.round((parseISO(v.end) - parseISO(v.start)) / 86400000) + 1;
    const dayText = n => n === 0.5 ? '\u00bd day' : `${n} ${n === 1 ? 'day' : 'days'}`;
    // Days inside the year only (a period can poke over either end).
    const inYear = periods.reduce((s, v) => s + days({ half: v.half,
      start: v.start < yb.start ? yb.start : v.start, end: v.end > yb.end ? yb.end : v.end }), 0);
    document.getElementById('vacationTotal').textContent = inYear ? dayText(inYear) : '';

    // A pay-period year runs across two calendar years, so show the year when the list does.
    const spansYears = periods.length && periods[0].start.slice(0, 4) !== periods[periods.length - 1].end.slice(0, 4);
    const fmt = iso => fmtDateHuman(iso) + (spansYears ? ', ' + iso.slice(0, 4) : '');
    const items = periods.map(v => {
      const n = days(v);
      const label = v.start === v.end ? fmt(v.start) : `${fmt(v.start)} \u2013 ${fmt(v.end)}`;
      return `<button type="button" class="vac-item${v.end < todayStr ? ' done' : ''}" data-start="${v.start}" ` +
        `aria-label="${label}, ${v.half ? 'half day' : dayText(n)}${v.end < todayStr ? ', over' : ''}. Show in calendar">` +
        `<span>${label}</span><span class="vac-days">${dayText(n)}</span></button>`;
    }).join('');
    const planned = Settings.plannedOffDays();
    const el = document.getElementById('calendarVacations');
    el.innerHTML = (items || '<p class="muted vac-empty">None logged. Tap a day on the calendar and tick \u201cVacation\u201d or \u201cHalf day\u201d.</p>') +
      (planned ? `<p class="muted vac-planned">Plus ${planned} ${planned === 1 ? 'day' : 'days'} off expected, not logged (Settings \u2192 Goals).</p>` : '');
    el.querySelectorAll('.vac-item').forEach(b => b.addEventListener('click', () => {
      this.viewYear = Number(b.dataset.start.slice(0, 4));
      this.viewMonth = Number(b.dataset.start.slice(5, 7)) - 1;
      this.render();
      document.querySelector('.calendar-header').scrollIntoView({ block: 'start', behavior: 'smooth' });
    }));
  },

  // Month-to-date is purely what's logged in the app this calendar month.
  // Kept alongside last year's total (manual, Settings > Yearly totals) as a
  // secondary card below the Dashboard — Calendar-tab-only.
  renderSecondaryStats() {
    const settings = Store.getSettings();
    const todayStr = todayISO();

    const mtdTotal = Store.entriesInRange(startOfMonthISO(), todayStr)
      .reduce((s, e) => s + e.amount, 0);
    const lastYearTotal = settings.previousYearTotal || 0;

    document.getElementById('mtdTotal').textContent = fmtMoney(mtdTotal);
    document.getElementById('lastYearTotal').textContent = fmtMoney(lastYearTotal);

    const compareEl = document.getElementById('yearCompare');
    if (lastYearTotal > 0) {
      const ytdTotal = Dashboard.computeYTD();
      const paceTarget = lastYearTotal * yearElapsedFraction();
      const diff = ytdTotal - paceTarget;
      const pct = paceTarget > 0 ? (Math.abs(diff) / paceTarget) * 100 : 0;
      const aheadBehind = diff >= 0 ? 'ahead of' : 'behind';
      compareEl.innerHTML =
        `Year to date is <span class="money">${fmtMoney(Math.abs(diff))}</span> (${pct.toFixed(1)}%) ${aheadBehind} last year's pace through this point (<span class="money">${fmtMoney(paceTarget)}</span>).`;
      compareEl.className = 'compare-line ' + (diff >= 0 ? 'ahead' : 'behind');
    } else {
      compareEl.textContent = 'Enter last year\'s total in Settings to see a pace comparison.';
      compareEl.className = 'compare-line';
    }
  },

  // "Year outlook": the year-end total you're headed for at your current pace.
  renderOutlook() {
    const el = document.getElementById('outlookBody');
    const p = Dashboard.projectYear();
    if (!p) {
      el.innerHTML = '<p class="muted">Your projection appears after the first month of the year.</p>';
      return;
    }
    const settings = Store.getSettings();
    const yearGoal = (settings.goals || []).find(g => g.type === 'year' && g.amount > 0);
    const compare = (label, target) => {
      const diff = p.projected - target;
      const pct = Math.abs(diff) / target * 100;
      return `<div class="outlook-line ${diff >= 0 ? 'ahead' : 'behind'}"><span>${label}</span><span class="money">${fmtWhole(Math.abs(diff))} ${diff >= 0 ? 'above' : 'below'} (${pct.toFixed(1)}%)</span></div>`;
    };
    el.innerHTML = `
      <div class="outlook-total money">${fmtWhole(p.projected)}</div>
      <div class="muted">on pace for the year, at your average of ${fmtWhole(p.perDay)} per working day (weekends, vacation, holidays and days off still to come not counted)</div>
      ${yearGoal ? compare(`vs. ${fmtWhole(yearGoal.amount)} goal`, yearGoal.amount) : ''}
      ${settings.previousYearTotal > 0 ? compare(`vs. last year (${fmtWhole(settings.previousYearTotal)})`, settings.previousYearTotal) : ''}`;
  },

  renderMonth() {
    const y = this.viewYear, m = this.viewMonth;
    document.getElementById('monthLabel').textContent =
      new Date(y, m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

    const grid = document.getElementById('calendarGrid');
    grid.innerHTML = '';

    const firstDay = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const todayStr = todayISO();
    const monthStartISO = `${y}-${String(m + 1).padStart(2, '0')}-01`;
    const monthEndISO = `${y}-${String(m + 1).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
    const paydays = paydaysInRange(monthStartISO, monthEndISO);
    // The year's last paycheck (and its pay period) for the year(s) this month touches.
    const finals = [finalPeriodOfYear(monthStartISO), finalPeriodOfYear(monthEndISO)];
    const finalPayday = (iso) => finals.some(f => f.payday === iso);
    const holidays = federalHolidaysForYear(y);

    for (let i = 0; i < firstDay; i++) {
      const blank = document.createElement('div');
      blank.className = 'day-cell empty';
      grid.appendChild(blank);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dateISO = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const total = Store.totalForDate(dateISO);
      const isAltPeriod = periodParity(dateISO);
      // Alternating pay periods get their own shade even when a day has
      // entries — otherwise every worked day renders the same "has-entries"
      // blue and the period tint (only visible on empty days) disappears
      // for anyone logging every day.
      const shadeClass = total > 0
        ? (isAltPeriod ? ' has-entries-alt' : ' has-entries')
        : (isAltPeriod ? ' period-alt' : '');
      const cell = document.createElement('div');
      cell.className = 'day-cell' + (dateISO === todayStr ? ' today' : '') + shadeClass
        + dayMarkerClass(dateISO, paydays, holidays)
        + (finalPayday(dateISO) ? ' final-payday' : '');
      cell.innerHTML = `
        <span class="day-num">${day}</span>
        ${dayBadgesHtml(dateISO, paydays, holidays, finalPayday(dateISO))}
        ${total > 0 ? `<span class="day-amt money">${fmtMoney(total, true)}</span>` : ''}
      `;
      cell.addEventListener('click', () => ManualEntry.openModal(dateISO));
      grid.appendChild(cell);
    }

    const note = document.getElementById('finalPeriodNote');
    const hit = finals.find(f => f.payday >= monthStartISO && f.payday <= monthEndISO)
      || finals.find(f => f.end >= monthStartISO && f.start <= monthEndISO);
    note.style.display = hit ? '' : 'none';
    if (hit) {
      note.innerHTML = `🏁 <b>Last pay period of ${hit.year}</b>: ${fmtDateHuman(hit.start)} – ${fmtDateHuman(hit.end)}, paid ${fmtDateHuman(hit.payday)}. Anything after ${fmtDateHuman(hit.end)} counts toward ${hit.year + 1}.`;
    }
  },
};

function currentPeriodBounds(refDateISO) {
  const settings = Store.getSettings();
  const lengthDays = settings.periodType === 'weekly' ? 7 : 14;
  const anchor = parseISO(settings.periodAnchor || todayISO());
  const ref = refDateISO ? parseISO(refDateISO) : parseISO(todayISO());

  const cyclesElapsed = Math.floor(calendarDaysBetween(anchor, ref) / lengthDays);
  const start = addCalendarDays(anchor, cyclesElapsed * lengthDays);
  const end = addCalendarDays(start, lengthDays - 1);
  return { start: isoDate(start), end: isoDate(end) };
}

// Whole calendar days from a to b, ignoring time of day and DST. Pay-period
// math must never use raw millisecond offsets (n * 86400000): the day the
// clocks change is 23 or 25 hours long, which silently shifted a period's end
// date back a day (e.g. the Nov 1-14 period ended on Nov 13).
function calendarDaysBetween(a, b) {
  const msPerDay = 86400000;
  return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())
    - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / msPerDay);
}

function addCalendarDays(d, n) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

// Which of the two alternating pay-period cycles a date falls in (0 or 1),
// walking the same anchor/length cycle math as currentPeriodBounds() so the
// parity lines up exactly with real period boundaries — used to tint the
// Calendar grid so consecutive pay periods are visually distinguishable.
function periodParity(dateISO) {
  const settings = Store.getSettings();
  const lengthDays = settings.periodType === 'weekly' ? 7 : 14;
  const anchor = parseISO(settings.periodAnchor || todayISO());
  const ref = parseISO(dateISO);
  const cyclesElapsed = Math.floor(calendarDaysBetween(anchor, ref) / lengthDays);
  return ((cyclesElapsed % 2) + 2) % 2;
}

function startOfMonthISO() {
  const d = new Date();
  return isoDate(new Date(d.getFullYear(), d.getMonth(), 1));
}

// ---- The "year" for Year-to-date, year goals and the Pay history tab ----
// Settings > Year: either the calendar year (Jan 1 - Dec 31) or a pay-period year
// that follows the pay schedule. Pay is credited to the year it is *paid* in,
// and payday is the Friday after a pay period ends (the Thursday before when
// that Friday is a federal holiday) — so the period ending Sat 12/26/2026 is
// paid Thu 12/31/2026 and is 2026's last period, while the next one (ending
// 1/9/2027, paid 1/15) is 2027's first. A pay-period year's first/last day
// can be typed in; whatever is left blank is predicted from the pay periods.
// Dashboard.rolloverYear() advances a pay-period year automatically once it ends.

// The pay-schedule year containing refISO: every pay period whose payday falls
// in the same calendar year as the period containing refISO's payday. Returns
// { year, start, end } — start is the first day of the first such period and
// end is the last day of the last one.
function payYearBounds(refISO) {
  const paydayYear = (p) => parseISO(paydayForPeriodEnd(p.end)).getFullYear();
  const cur = currentPeriodBounds(refISO || todayISO());
  const year = paydayYear(cur);

  let start = cur.start;
  for (;;) {
    const prev = currentPeriodBounds(dayBefore(start));
    if (paydayYear(prev) !== year) break;
    start = prev.start;
  }
  let end = cur.end;
  for (;;) {
    const next = currentPeriodBounds(dayAfter(end));
    if (paydayYear(next) !== year) break;
    end = next.end;
  }
  return { year, start, end };
}

// Resolves a custom year's (possibly blank) first/last day against the pay
// schedule. Both blank -> the pay-schedule year containing refISO. Only the
// first day -> the year ends with the last pay period paid in that first
// day's pay-schedule year (start 12/13/2026 -> ends 12/25/2027). Only the last
// day -> it starts with the first period paid in that last day's year.
function resolveYear(start, end, refISO) {
  let first = start, last = end;
  if (!first && !last) {
    const y = payYearBounds(refISO);
    return { start: y.start, end: y.end };
  }
  if (!first) first = payYearBounds(last).start;
  if (!last) last = payYearBounds(first).end;
  if (last < first) last = payYearBounds(first).end;
  return { start: first, end: last };
}

// Bounds of the year containing today (or refISO), per Settings > Year.
function yearBounds(refISO) {
  const settings = Store.getSettings();
  const ref = refISO || todayISO();
  if (settings.yearMode !== 'calendar') {
    return resolveYear(settings.yearStart, settings.yearEnd, ref);
  }
  const y = ref.slice(0, 4);
  return { start: `${y}-01-01`, end: `${y}-12-31` };
}

// The year that ends the day before year `b` ({ start, end }) begins, by the same
// rules as yearBounds (so Stats can look back at earlier years).
function yearBoundsBefore(b) {
  const lastDay = dayBefore(b.start);
  if (Store.getSettings().yearMode === 'calendar') return yearBounds(lastDay);
  return resolveYear('', lastDay, lastDay);
}

// The most recent pay period that has already been paid (its Friday payday is
// today or earlier) — its last day is the natural "as of" date for a
// year-to-date figure read off a paystub. Returns { start, end, payday }.
function lastPaidPeriod() {
  const todayStr = todayISO();
  let p = currentPeriodBounds(todayStr);
  while (paydayForPeriodEnd(p.end) > todayStr) p = currentPeriodBounds(dayBefore(p.start));
  return { ...p, payday: paydayForPeriodEnd(p.end) };
}

function startOfYearISO() {
  return yearBounds().start;
}

// True for a federal holiday (observed date, see federalHolidaysForYear). No
// scans are read on these, so they don't count as working days. Turn off in
// Settings > Vacation.
function isHoliday(iso) {
  if (Store.getSettings().skipHolidays === false) return false;
  return isFederalHoliday(iso);
}

// The calendar fact behind isHoliday, with no setting involved (payday moves
// for these whether or not you skip them as working days).
function isFederalHoliday(iso) {
  const y = Number(iso.slice(0, 4));
  // Next year's New Year's Day can be observed on this year's Dec 31.
  return !!federalHolidaysForYear(y)[iso] || !!federalHolidaysForYear(y + 1)[iso];
}

// 'full', 'half' or null. A vacation entry is { start, end }; a half day is a
// one-day entry with half: true.
function vacationKind(iso) {
  const hits = (Store.getSettings().vacations || []).filter(v => iso >= v.start && iso <= v.end);
  if (!hits.length) return null;
  return hits.some(v => !v.half) ? 'full' : 'half';
}

// Sets one day to 'full', 'half' or null (the Vacation list in Settings). The
// day is first cut out of any range that holds it (splitting a range if it was
// in the middle). Full days then join the ranges they touch, so Dec 22 + Dec 23
// + Dec 24 become a single Dec 22 – Dec 24 entry. Half days stay on their own.
function setVacationDay(iso, kind) {
  const prev = isoDate(addCalendarDays(parseISO(iso), -1));
  const next = isoDate(addCalendarDays(parseISO(iso), 1));
  let vacations = [];
  for (const v of Store.getSettings().vacations || []) {
    if (iso < v.start || iso > v.end) { vacations.push({ ...v }); continue; }
    if (v.start < iso) vacations.push({ start: v.start, end: prev });
    if (v.end > iso) vacations.push({ start: next, end: v.end });
  }
  if (kind === 'full') {
    let start = iso, end = iso;
    vacations = vacations.filter(v => {
      if (v.half) return true;
      if (v.end === prev) { start = v.start; return false; }
      if (v.start === next) { end = v.end; return false; }
      return true;
    });
    vacations.push({ start, end });
  } else if (kind === 'half') {
    vacations.push({ start: iso, end: iso, half: true });
  }
  vacations.sort((a, b) => a.start.localeCompare(b.start));
  Store.updateSettings({ vacations });
}

// Days in [startISO, endISO] that count toward pace: vacation days (Settings >
// Vacation) and federal holidays are always left out, a half day off counts as
// half a day, and weekends are left out too when weekdaysOnly is set.
function availableDays(startISO, endISO, weekdaysOnly) {
  if (endISO < startISO) return 0;
  const vacations = Store.getSettings().vacations || [];
  let n = 0;
  for (let d = parseISO(startISO); isoDate(d) <= endISO; d = addCalendarDays(d, 1)) {
    if (weekdaysOnly && (d.getDay() === 0 || d.getDay() === 6)) continue;
    const iso = isoDate(d);
    if (isHoliday(iso)) continue;
    const off = vacations.filter(v => iso >= v.start && iso <= v.end);
    if (off.some(v => !v.half)) continue;
    n += off.length ? 0.5 : 1;
  }
  return n;
}

// The year's final pay period: the last one whose payday still falls in the
// year (the one ending on the year's last day for a pay-period year, or the last
// period that ends by Dec 31 for a calendar year). Its Friday payday is the
// year's last paycheck. Returns { start, end, payday, year }.
function finalPeriodOfYear(refISO) {
  const yb = yearBounds(refISO);
  let p = currentPeriodBounds(yb.end);
  if (p.end > yb.end) p = currentPeriodBounds(dayBefore(p.start));
  const payday = paydayForPeriodEnd(p.end);
  return { ...p, payday, year: parseISO(payday).getFullYear() };
}

// Fraction of the year elapsed through today (inclusive), not counting vacation.
function yearElapsedFraction() {
  const { start, end } = yearBounds();
  const total = availableDays(start, end, false);
  if (!total) return 0;
  const todayStr = todayISO();
  const elapsed = todayStr < start ? 0 : availableDays(start, todayStr < end ? todayStr : end, false);
  return Math.min(1, Math.max(0, elapsed / total));
}

function parseISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// ---- Payday & VA federal holiday markers (Calendar grid + Log a day date-strip) ----

// The nth occurrence of a weekday in a month (n=1..5, dow=0 Sun..6 Sat).
function nthWeekdayOfMonth(year, month, dow, n) {
  const first = new Date(year, month, 1);
  const day = 1 + ((dow - first.getDay() + 7) % 7) + (n - 1) * 7;
  return new Date(year, month, day);
}

// The last occurrence of a weekday in a month (e.g. Memorial Day).
function lastWeekdayOfMonth(year, month, dow) {
  const last = new Date(year, month + 1, 0);
  const day = last.getDate() - ((last.getDay() - dow + 7) % 7);
  return new Date(year, month, day);
}

// Federal weekend-shift rule: Saturday observed the Friday before, Sunday
// observed the Monday after. Only applies to the fixed-date holidays below —
// the floating ones (nth-weekday, last-weekday) always land on a weekday.
function observedDate(d) {
  const dow = d.getDay();
  if (dow === 6) return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
  if (dow === 0) return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return d;
}

// A distinct emoji per holiday instead of one generic marker — 🎌 read as a
// national flag (and specifically got mistaken for Japan's), so each holiday
// now gets its own unambiguous icon instead.
const HOLIDAY_EMOJI = {
  "New Year's Day": '🎉',
  'Martin Luther King Jr. Day': '🕊️',
  "Washington's Birthday": '🏛️',
  'Memorial Day': '🇺🇸',
  'Juneteenth': '✊',
  'Independence Day': '🎆',
  'Labor Day': '🛠️',
  'Columbus Day': '🧭',
  'Veterans Day': '🎖️',
  'Thanksgiving': '🦃',
  'Christmas Day': '🎄'
};

function federalHolidaysForYear(year) {
  return {
    [isoDate(observedDate(new Date(year, 0, 1)))]: "New Year's Day",
    [isoDate(nthWeekdayOfMonth(year, 0, 1, 3))]: 'Martin Luther King Jr. Day',
    [isoDate(nthWeekdayOfMonth(year, 1, 1, 3))]: "Washington's Birthday",
    [isoDate(lastWeekdayOfMonth(year, 4, 1))]: 'Memorial Day',
    [isoDate(observedDate(new Date(year, 5, 19)))]: 'Juneteenth',
    [isoDate(observedDate(new Date(year, 6, 4)))]: 'Independence Day',
    [isoDate(nthWeekdayOfMonth(year, 8, 1, 1))]: 'Labor Day',
    [isoDate(nthWeekdayOfMonth(year, 9, 1, 2))]: 'Columbus Day',
    [isoDate(observedDate(new Date(year, 10, 11)))]: 'Veterans Day',
    [isoDate(nthWeekdayOfMonth(year, 10, 4, 4))]: 'Thanksgiving',
    [isoDate(observedDate(new Date(year, 11, 25)))]: 'Christmas Day'
  };
}

// First Friday strictly after the given date (if the date itself is a
// Friday, payday is the *following* Friday, 7 days later, not the same day).
function nextFridayAfter(dateISO) {
  const d = parseISO(dateISO);
  const dow = d.getDay();
  let daysToAdd = (5 - dow + 7) % 7;
  if (daysToAdd === 0) daysToAdd = 7;
  return isoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + daysToAdd));
}

// The payday for the pay period ending endISO: the Friday after it ends, or the
// day before when that Friday is a federal holiday (observed date), e.g. the
// period ending Sat 12/26/2026 is paid Thu 12/31/2026, not Fri 1/1/2027.
function paydayForPeriodEnd(endISO) {
  let d = nextFridayAfter(endISO);
  for (let i = 0; i < 7; i++) {
    const dow = parseISO(d).getDay();
    if (dow !== 0 && dow !== 6 && !isFederalHoliday(d)) break;
    d = dayBefore(d);
  }
  return d;
}

// Every pay period's payday (see paydayForPeriodEnd) that falls within
// [startISO, endISO] — works for any month, not just the current period,
// by walking the same anchor/length cycle math as currentPeriodBounds().
function paydaysInRange(startISO, endISO) {
  const settings = Store.getSettings();
  const lengthDays = settings.periodType === 'weekly' ? 7 : 14;
  const anchor = startOfDay(parseISO(settings.periodAnchor || todayISO()));
  const rangeStart = parseISO(startISO);
  const rangeEnd = parseISO(endISO);

  const paydays = new Set();
  let k = Math.floor(calendarDaysBetween(anchor, rangeStart) / lengthDays) - 2;
  while (true) {
    const periodStart = addCalendarDays(anchor, k * lengthDays);
    const periodEnd = addCalendarDays(periodStart, lengthDays - 1);
    const payday = parseISO(paydayForPeriodEnd(isoDate(periodEnd)));
    if (calendarDaysBetween(rangeEnd, payday) > 7) break;
    if (payday >= rangeStart && payday <= rangeEnd) {
      paydays.add(isoDate(payday));
    }
    k++;
  }
  return paydays;
}

// CSS class(es) for the day's background tint: green for payday, red for a
// holiday, or both (diagonally split via CSS) if it's both — e.g. a holiday
// that lands on the payday Friday.
function dayMarkerClass(dateISO, paydays, holidays) {
  const isPayday = paydays.has(dateISO);
  const isHoliday = !!holidays[dateISO];
  if (isPayday && isHoliday) return ' payday holiday';
  if (isPayday) return ' payday';
  if (isHoliday) return ' holiday';
  return '';
}

function dayBadgesHtml(dateISO, paydays, holidays, isFinalPayday) {
  const holidayName = holidays[dateISO];
  const isPayday = paydays.has(dateISO);
  const vacation = vacationKind(dateISO);
  if (!isPayday && !holidayName && !vacation) return '';
  const holidayEmoji = holidayName ? (HOLIDAY_EMOJI[holidayName] || '🎉') : '';
  return `
    <div class="day-badges">
      ${isPayday ? `<span class="day-badge" title="${isFinalPayday ? 'Last paycheck of the year' : 'Payday'}">${isFinalPayday ? '🏁' : '💵'}</span>` : ''}
      ${holidayName ? `<span class="day-badge" title="${escapeHtml(holidayName)}">${holidayEmoji}</span>` : ''}
      ${vacation === 'full' ? `<span class="day-badge" title="Vacation">🧳</span>` : ''}
      ${vacation === 'half' ? `<span class="day-badge half-badge" title="Half day off">½</span>` : ''}
    </div>
  `;
}

function fmtMoney(n, compact) {
  const val = Math.round(n * 100) / 100;
  if (compact) {
    return '$' + (val % 1 === 0 ? val : val.toFixed(2));
  }
  return val.toLocaleString(undefined, { style: 'currency', currency: 'USD' });
}

// Whole dollars (for tight spots like the goal bar labels).
function fmtWhole(n) {
  return Math.round(n).toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
}

function fmtDateHuman(dateISO, long) {
  const d = parseISO(dateISO);
  return d.toLocaleDateString(undefined, long
    ? { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }
    : { month: 'short', day: 'numeric' });
}

function escapeHtml(s) {
  const div = document.createElement('div');
  div.textContent = s;
  return div.innerHTML;
}

function populateSiteSelect(sel, selectedId) {
  sel.innerHTML = Store.getActiveSites().map(s =>
    `<option value="${s.id}">${escapeHtml(s.name)}</option>`
  ).join('');
  if (selectedId) sel.value = selectedId;
}

function populateExamTypeSelect(sel, siteId, selectedType) {
  const types = Store.examTypesForSite(siteId);
  sel.innerHTML = types.map(t => {
    const label = Store.getExamLabel(t);
    const text = label ? `${t} — ${label}` : t;
    return `<option value="${escapeHtml(t)}">${escapeHtml(text)}</option>`;
  }).join('');
  if (selectedType && types.includes(selectedType)) sel.value = selectedType;
}

// The combined-entry bucket for a multi-site rate group is always saved
// under the literal site name "Other" (see manual-entry.js), but should be
// *displayed* as the active sites it actually covers — e.g. "Memphis /
// Mountain Home (Knoxville) / Lexington" once Tennessee Valley is toggled
// off, rather than a static "Other" that doesn't reflect what's active.
function otherGroupLabel() {
  const byGroup = {};
  for (const site of Store.getSites()) {
    (byGroup[site.rateGroupId] ||= []).push(site);
  }
  for (const sites of Object.values(byGroup)) {
    if (sites.length > 1) {
      const activeNames = sites.filter(s => s.active !== false).map(s => s.name);
      return activeNames.length ? activeNames.join(' / ') : 'Other';
    }
  }
  return 'Other';
}
