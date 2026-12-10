// Persistent Dashboard shown at the top of both the Calendar and Log a day
// tabs (two mount points, one render — always identical on both pages).
const Dashboard = {
  // The hub can be collapsed down to its payday line (tap the payday line).
  // Deliberately not saved: it is always open when the app starts.
  collapsed: false,

  render() {
    const data = this.computeData();
    const html = this.buildHTML(data);
    // While the hub is collapsed on the Calendar / Log a day tabs, the
    // "Hi, name" line is hidden too (see styles.css).
    document.body.classList.toggle('hub-collapsed', this.collapsed);
    document.querySelectorAll('.dashboard-mount').forEach(el => {
      el.innerHTML = html;
      const header = el.querySelector('.dash-payday-row');
      const toggle = () => { this.collapsed = !this.collapsed; this.render(); };
      header.addEventListener('click', toggle);
      header.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
      });
    });
    applyHideAmounts();
    Celebrate.check(data.goalResults);
  },

  // Year-to-date = the manually-maintained baseline (Settings > Yearly
  // totals) plus everything logged since the date that baseline was last
  // set (ytdBaselineDate) — not since the current pay period started, so it
  // keeps accumulating correctly across any number of future pay periods.
  //
  // ytdBaselineDate is the *last day already included* in the baseline
  // figure, so the "since" sum has to start the day after it — summing from
  // ytdBaselineDate itself (inclusive) double-counted any entry logged on
  // that exact date (already inside the baseline, then added again).
  //
  // "Year" is whatever Settings > Year says (calendar year, or a custom first
  // and last day). A baseline dated before the current year started belongs
  // to the previous year and is ignored; rolloverYear() below resets it the
  // first time the app opens in a new year.
  // Never derived from the Pay history tab: its per-paycheck edits are
  // display-only, so a forgotten correction there can't skew this figure.
  computeYTD() {
    const settings = Store.getSettings();
    const { baselineApplies, from } = this.ytdWindow();
    const sinceBaseline = Store.entriesInRange(from, todayISO())
      .reduce((s, e) => s + e.amount, 0);
    return (baselineApplies ? (settings.ytdBaseline || 0) : 0) + sinceBaseline;
  },

  // When the Year goal was reached: the first day the running year-to-date
  // total (baseline, then each day's logged exams) got to the goal. Returns
  // { date, approx } — approx is true when the Settings baseline alone already
  // covered the goal, so the real day is on or before the baseline's as-of
  // date — or null if the goal hasn't been reached.
  yearGoalHit(goal) {
    const settings = Store.getSettings();
    const { baselineApplies, from } = this.ytdWindow();
    let total = baselineApplies ? (settings.ytdBaseline || 0) : 0;
    if (total >= goal) return { date: settings.ytdBaselineDate, approx: true };
    const byDay = {};
    for (const e of Store.entriesInRange(from, todayISO())) byDay[e.date] = (byDay[e.date] || 0) + e.amount;
    for (const date of Object.keys(byDay).sort()) {
      total += byDay[date];
      if (total >= goal) return { date, approx: false };
    }
    return null;
  },

  // Where year-to-date counting starts: the day after the baseline's as-of
  // date, or the year's first day if the baseline predates the year. The day
  // before the year starts is the last day of the previous year — where
  // rolloverYear() parks a fresh, zeroed baseline.
  ytdWindow() {
    const settings = Store.getSettings();
    const yearStart = startOfYearISO();
    const baselineDate = settings.ytdBaselineDate || yearStart;
    const baselineApplies = baselineDate >= dayBefore(yearStart);
    return { baselineApplies, from: baselineApplies ? dayAfter(baselineDate) : yearStart };
  },

  // The Pay period goal when Settings > Goals > "Set pay period goal
  // automatically" is on: what the current pay period must earn so that the
  // Year goal is still reached on schedule. It's what's left of the Year goal
  // as of the period's start, spread over the remaining non-vacation days
  // (so a period with time off asks for less), plus the chosen buffer.
  // Returns null if it can't be computed (no Year goal set), 0 if the Year
  // goal is already reached or the whole period is time off.
  autoPayPeriodGoal() {
    const settings = Store.getSettings();
    const yearGoal = (settings.goals || []).find(g => g.type === 'year' && g.amount > 0);
    if (!yearGoal) return null;

    const yb = yearBounds();
    const period = currentPeriodBounds();
    const from = period.start > yb.start ? period.start : yb.start;
    const periodEnd = period.end < yb.end ? period.end : yb.end;

    // Year-to-date as of the period's start: today's figure minus everything
    // earned in this period so far, so the goal holds steady all period instead
    // of shrinking as you earn. All of it is subtracted, including days that fall
    // on or before the baseline's as-of date (the baseline already contains
    // those), so setting the baseline mid-period doesn't change the goal.
    const sinceStart = Store.entriesInRange(from, todayISO())
      .reduce((s, e) => s + e.amount, 0);
    const remaining = yearGoal.amount - (this.computeYTD() - sinceStart);
    if (remaining <= 0) return 0;

    const daysLeft = availableDays(from, yb.end, false);
    if (!daysLeft) return null;
    const periodDays = availableDays(from, periodEnd, false);
    const buffer = Number(settings.autoGoalBuffer) || 0;
    return Math.round(remaining * periodDays / daysLeft * (1 + buffer / 100));
  },

  // Runs on app open. Once a year has ended:
  //  1. a custom year with typed-in dates advances on its own — the next
  //     year's first day is the day after the old last day, and its last day
  //     goes back to blank (predicted from the pay schedule). A custom year
  //     with both dates blank, or the calendar year, just changes by itself;
  //  2. the year-to-date baseline is folded into "Last year's total"
  //     (baseline + everything logged after it through the old year's last
  //     day) and the new year's baseline starts over at zero.
  // Deterministic and idempotent, so two devices opening the app can't
  // disagree, and re-running it changes nothing.
  rolloverYear() {
    const settings = Store.getSettings();
    const todayStr = todayISO();
    const typedDates = settings.yearMode !== 'calendar' && (settings.yearStart || settings.yearEnd);
    let prev = null; // the year that just ended

    if (typedDates) {
      for (let i = 0; i < 10; i++) {
        const b = yearBounds();
        if (todayStr <= b.end) break;
        prev = b;
        Store.updateSettings({ yearStart: dayAfter(b.end), yearEnd: '' });
      }
      // Dates that were only edited (not run out) must not touch the baseline;
      // computeYTD ignores a baseline that predates the year anyway.
      if (!prev) return;
    }

    const lastDay = dayBefore(yearBounds().start);
    const baselineDate = settings.ytdBaselineDate;
    if (!baselineDate || baselineDate >= lastDay) return;
    if (!prev) prev = yearBounds(lastDay);

    const patch = { ytdBaseline: 0, ytdBaselineDate: lastDay };
    if (baselineDate >= prev.start) {
      const afterBaseline = Store.entriesInRange(dayAfter(baselineDate), lastDay)
        .reduce((sum, e) => sum + e.amount, 0);
      patch.previousYearTotal = Math.round(((settings.ytdBaseline || 0) + afterBaseline) * 100) / 100;
    }
    Store.updateSettings(patch);
  },

  computeData() {
    const settings = Store.getSettings();
    const todayStr = todayISO();
    const current = currentPeriodBounds();

    const periodEntries = Store.entriesInRange(current.start, current.end);
    const periodTotal = periodEntries.reduce((s, e) => s + e.amount, 0);

    // A period's payday always falls a few days into the *next* period (the
    // Friday after it ends), so right after a period ends but before that
    // payday has actually happened, the period containing "today" is
    // already the new one — yet the payday you're waiting on still pays out
    // the just-finished period, not the barely-started one. Show whichever
    // period the *next* payday actually pays for.
    const prev = currentPeriodBounds(dayBefore(current.start));
    const prevPayday = nextFridayAfter(prev.end);
    const inPaydayGap = prevPayday >= todayStr;
    const paydayPeriod = inPaydayGap ? prev : current;
    const paydayPeriodTotal = inPaydayGap
      ? Store.entriesInRange(paydayPeriod.start, paydayPeriod.end).reduce((s, e) => s + e.amount, 0)
      : periodTotal;
    const payday = nextFridayAfter(paydayPeriod.end);
    const isPeriodOver = paydayPeriod.end < todayStr;
    // Is the paycheck you're waiting on the year's last one?
    const finalPeriod = finalPeriodOfYear(paydayPeriod.start);
    const finalPaycheckYear = finalPeriod.start === paydayPeriod.start ? finalPeriod.year : null;

    const mtdTotal = Store.entriesInRange(startOfMonthISO(), todayStr)
      .reduce((s, e) => s + e.amount, 0);
    const ytdTotal = this.computeYTD();

    const goalTotals = { periodTotal, mtdTotal, ytdTotal };
    const goalResults = (settings.goals || [])
      .filter(g => g.type)
      .map(g => {
        if (g.type === 'payPeriod' && settings.autoPayPeriodGoal) {
          const amount = this.autoPayPeriodGoal();
          if (amount === 0) return null; // Year goal reached (or period off): nothing to track
          if (amount) {
            return { ...this.computeGoalResult({ ...g, amount }, goalTotals),
                     auto: true, buffer: Number(settings.autoGoalBuffer) || 0 };
          }
          // No Year goal to derive from: fall back to the typed-in amount.
        }
        return this.computeGoalResult(g, goalTotals);
      })
      .filter(Boolean);

    const takeHomePct = Number(settings.takeHomePercent) || 0;
    const paydayTakeHome = takeHomePct > 0 ? estimateTakeHome(paydayPeriodTotal) : null;

    return { finalPaycheckYear, periodTotal, paydayPeriodTotal, paydayTakeHome, takeHomePct, payday, isPeriodOver, ytdTotal, goalResults };
  },

  computeGoalResult(goal, totals) {
    const current = goal.type === 'payPeriod' ? totals.periodTotal
      : goal.type === 'month' ? totals.mtdTotal
      : totals.ytdTotal;
    const pct = goal.amount > 0 ? Math.min(100, (current / goal.amount) * 100) : 0;
    const met = goal.amount > 0 && current >= goal.amount;
    const pace = goal.amount > 0 && !met ? this.computePace(goal.type, goal.amount, current) : null;

    return {
      type: goal.type, amount: goal.amount, current, pct, met,
      status: met ? 'met' : (pace ? pace.status : null),
      paceText: met ? 'Goal reached' : (pace ? pace.text : null)
    };
  },

  // How a goal is tracking, as one of four colors (the bar turns solid green
  // once the goal is reached):
  //   green  - ahead of pace, and still on pace even if output drops 20% over
  //            the look-ahead window;
  //   yellow - ahead of pace now, but a 20% drop over the window would put
  //            you behind;
  //   orange - behind pace now, but 20% more output over the window would
  //            catch you up;
  //   red    - behind pace, and even +20% over the window wouldn't catch up.
  // "Output" is your average earnings per counted day so far; "pace" is the
  // goal spread evenly over the counted days. The year goal counts every
  // calendar day and looks ahead two pay periods; pay-period and month goals
  // count weekdays only and look ahead three workdays. Vacation days (Settings
  // > Vacation) and federal holidays never count, for either the schedule or
  // the look-ahead. Before enough data exists the bar is blue ('early').
  computePace(type, goalAmount, current) {
    const settings = Store.getSettings();
    const todayStr = todayISO();
    const isYear = type === 'year';

    let bounds;
    if (isYear) bounds = yearBounds();
    else if (type === 'payPeriod') bounds = currentPeriodBounds();
    else {
      const d = new Date();
      bounds = { start: startOfMonthISO(), end: isoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0)) };
    }
    const weekdaysOnly = !isYear;

    const total = availableDays(bounds.start, bounds.end, weekdaysOnly);
    if (!total) return null;
    const elapsed = todayStr < bounds.start ? 0
      : availableDays(bounds.start, todayStr < bounds.end ? todayStr : bounds.end, weekdaysOnly);

    // Look-ahead window, in counted days.
    let window, lookLabel;
    if (isYear) {
      const periodDays = settings.periodType === 'weekly' ? 7 : 14;
      const lookEnd = isoDate(addCalendarDays(parseISO(todayStr), 2 * periodDays));
      window = availableDays(dayAfter(todayStr), lookEnd < bounds.end ? lookEnd : bounds.end, false);
      lookLabel = 'the next 2 pay periods';
    } else {
      window = Math.min(3, Math.max(0, total - elapsed));
      lookLabel = window === 1 ? 'the next workday' : `the next ${window} workdays`;
    }

    // Typical output per counted day: what you've actually averaged so far, or
    // (before there's enough history to average) exactly what the goal needs.
    // Too early to judge: not enough days of data yet (the first month of the
    // year; the first two workdays of a pay period or month). Shown in blue
    // instead of a pace color.
    const yearStartPlusMonth = isYear ? (() => {
      const d = parseISO(bounds.start);
      return isoDate(new Date(d.getFullYear(), d.getMonth() + 1, d.getDate()));
    })() : null;
    const tooEarly = isYear ? todayStr < yearStartPlusMonth : elapsed < 3;
    if (tooEarly) return { status: 'early', text: 'Too early to tell' };

    const required = goalAmount / total;
    const perDay = elapsed > 0 ? current / elapsed : required;

    const expectedNow = goalAmount * elapsed / total;
    const expectedLater = goalAmount * (elapsed + window) / total;
    const diff = current - expectedNow;
    const ahead = diff >= 0;
    const at = (factor) => current + factor * perDay * window;

    let status;
    if (ahead) status = at(0.8) >= expectedLater ? 'green' : 'yellow';
    else status = at(1.2) >= expectedLater ? 'orange' : 'red';

    const pctOff = expectedNow > 0 ? ` (${Math.round(Math.abs(diff) / expectedNow * 100)}%)` : '';
    return {
      status,
      text: `${ahead ? 'Ahead' : 'Behind'} by ${fmtWhole(Math.abs(diff))}${pctOff}`
    };
  },

  // Where the year is headed if you keep earning at your average pace so far:
  // YTD / working days elapsed * working days in the year, with vacation and
  // federal holidays left out of both counts. Returns null before the first
  // month of the year is over (too little data to project from).
  projectYear() {
    const yb = yearBounds();
    const today = todayISO();
    const d = parseISO(yb.start);
    const minDate = isoDate(new Date(d.getFullYear(), d.getMonth() + 1, d.getDate()));
    if (today < minDate) return null;
    const total = availableDays(yb.start, yb.end, false);
    const elapsed = availableDays(yb.start, today < yb.end ? today : yb.end, false);
    if (!total || !elapsed) return null;
    const ytd = this.computeYTD();
    return { projected: ytd / elapsed * total, ytd, perDay: ytd / elapsed, total, elapsed };
  },

  buildHTML(data) {
    const paydayAmt = data.isPeriodOver
      ? `${fmtMoney(data.paydayPeriodTotal)} estimated`
      : `${fmtMoney(data.paydayPeriodTotal)} and counting`;

    const goalRows = data.goalResults.map(g => `
      <div class="goal-bar-row">
        <div class="goal-bar-label">${goalTypeLabel(g.type)}${g.auto ? ` (auto${g.buffer ? `, +${g.buffer}%` : ''})` : ''}</div>
        <div class="goal-bar-amts money">${fmtWhole(g.current)} / ${fmtWhole(g.amount)}</div>
        <div class="goal-bar-track"><div class="goal-bar-fill${g.status ? ' status-' + g.status : ''}" style="width:${g.pct}%"></div></div>
        ${g.paceText ? `<div class="goal-pace-text${g.status ? ' status-' + g.status : ''}">${g.paceText}</div>` : ''}
      </div>
    `).join('');
    const goalsHtml = data.goalResults.length ? `<div class="goals-row">${goalRows}</div>` : '';

    const details = `
        ${data.finalPaycheckYear || data.paydayTakeHome != null ? `<div class="dash-sub-row">
          ${data.finalPaycheckYear ? `<span class="dash-final">🏁 Last paycheck of ${data.finalPaycheckYear}</span>` : ''}
          ${data.paydayTakeHome != null ? `<span class="dash-takehome">Take-home ~<span class="money">${fmtWhole(data.paydayTakeHome)}</span> (${data.takeHomePct}%)</span>` : ''}
        </div>` : ''}
        <div class="stat-row">
          <div class="stat-card">
            <div class="period-label">Current pay period</div>
            <div class="stat-total money">${fmtMoney(data.periodTotal)}</div>
          </div>
          <div class="stat-card">
            <div class="period-label">Year to date</div>
            <div class="stat-total money">${fmtMoney(data.ytdTotal)}</div>
          </div>
        </div>
        ${goalsHtml}`;

    return `
      <div class="dashboard-card${this.collapsed ? ' collapsed' : ''}">
        <div class="dash-payday-row" role="button" tabindex="0" aria-expanded="${!this.collapsed}" title="${this.collapsed ? 'Show details' : 'Hide details'}">
          <div class="period-label">${this.collapsed ? 'Current pay period' : `Payday · ${fmtDateHuman(data.payday)}`}</div>
          <div class="dash-payday-amt money">${this.collapsed ? fmtMoney(data.periodTotal) : paydayAmt}</div>
          <span class="dash-chevron"></span>
        </div>
        ${this.collapsed ? '' : details}
      </div>
    `;
  }
};

function goalTypeLabel(type) {
  return { payPeriod: 'Pay period', month: 'Month', year: 'Year' }[type] || '';
}

// Estimated take-home for a gross amount, per Settings > Estimated take-home %.
function estimateTakeHome(gross) {
  const pct = Number(Store.getSettings().takeHomePercent) || 0;
  return Math.round(gross * pct) / 100;
}

function applyHideAmounts() {
  document.body.classList.toggle('hide-amounts', !!Store.getSettings().hideDollarAmounts);
}

function dayAfter(dateISO) {
  const d = parseISO(dateISO);
  d.setDate(d.getDate() + 1);
  return isoDate(d);
}

function dayBefore(dateISO) {
  const d = parseISO(dateISO);
  d.setDate(d.getDate() - 1);
  return isoDate(d);
}
