// Persistent Dashboard shown at the top of both the Calendar and Log a day
// tabs (two mount points, one render — always identical on both pages).
const Dashboard = {
  // The hub can be collapsed down to its payday line (tap the payday line).
  // Deliberately not saved: it is always open when the app starts.
  collapsed: false,
  // The quick goal settings panel under the goal bars (corner button). Also not saved.
  quickOpen: false,

  render() {
    const data = this.computeData();
    const html = this.buildHTML(data);
    // While the hub is collapsed on the Calendar / Log a day tabs, the
    // "Hi, name" line is hidden too (see styles.css).
    document.body.classList.toggle('hub-collapsed', this.collapsed);
    document.querySelectorAll('.dashboard-mount').forEach(el => {
      el.innerHTML = html;
      const header = el.querySelector('.dash-payday-row');
      const toggle = () => { this.collapsed = !this.collapsed; this.quickOpen = false; this.render(); };
      header.addEventListener('click', toggle);
      this.wireQuickSettings(el);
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
  // The buffer never asks for more than what's left of the Year goal, so in
  // the year's final pay period (which has to cover all of it) it drops out:
  // the goal is exactly what finishes the year, and the bar is met the moment
  // the Year goal is.
  // Returns null if it can't be computed (no Year goal set), 0 if the Year
  // goal is already reached or the whole period is time off.
  autoPayPeriodGoal() {
    const info = this.autoPayPeriodInfo();
    return info ? info.amount : null;
  },

  // The Pay period goal's state (Settings > Goals): 'off' hides it, 'manual' is a
  // typed amount (it replaces the automatic one until deleted), 'auto' is the
  // automatic goal worked out from the Year goal.
  ppMode() {
    const s = Store.getSettings();
    if (s.payPeriodGoalOn === false) return 'off';
    const slot = (s.goals || []).find(g => g.type === 'payPeriod');
    return slot && Number(slot.amount) > 0 ? 'manual' : 'auto';
  },

  dailyOn() {
    return Store.getSettings().dailyGoalOn !== false;
  },

  // Is an automatic target in use (so the buffer and days-off settings matter)?
  // The automatic pay period goal, or the automatic daily target when the pay
  // period goal is off.
  autoInUse() {
    const mode = this.ppMode();
    if (mode === 'auto') return true;
    return mode === 'off' && this.dailyOn() && !(Number(Store.getSettings().dailyGoal) > 0);
  },

  // { amount, buffer } where buffer is the percentage actually added on top of
  // the plain share (0 when the cap removed it), or null / amount 0 as above.
  // Every working day (Mon-Fri, not on vacation or a federal holiday) carries
  // the same share of what's left, so a period's goal is that daily rate times
  // the working days in the period: steady from period to period, and lighter
  // only when the period has working days off.
  autoPayPeriodInfo() {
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
    if (remaining <= 0) return { amount: 0, buffer: 0 };

    const daysLeft = availableDays(from, yb.end, true);
    if (!daysLeft) return null;
    const periodDays = availableDays(from, periodEnd, true);
    const buffer = Number(settings.autoGoalBuffer) || 0;
    // Expected time off that isn't logged as vacation is assumed to come after
    // this pay period, so it shrinks the days the rest of the goal is spread
    // over (which raises this period's share). Logged vacation is already out of
    // daysLeft.
    const offDays = this.plannedOffDays(from, periodEnd, yb);
    const base = remaining * periodDays / (daysLeft - offDays);
    if (base * (1 + buffer / 100) >= remaining) {
      // The buffered share would reach (or pass) everything that's left: ask for
      // exactly what's left, in whole cents rounded down so earning it always
      // meets the bar.
      return { amount: Math.floor(remaining * 100) / 100, buffer: 0, offDays };
    }
    return { amount: Math.round(base * (1 + buffer / 100)), buffer, offDays };
  },

  // Working days of expected time off (Settings > Goals) that aren't logged as
  // vacation: the days you entered, never more than the days that exist after the current
  // pay period. Logged vacation is separate (availableDays already leaves it
  // out), so the two never overlap unless the same days are in both. 0 when none
  // is set for this year.
  plannedOffDays(from, periodEnd, yb) {
    const po = Store.getSettings().plannedOff;
    if (!po || po.year !== yb.start || !(Number(po.days) > 0)) return 0;
    return Math.min(Math.round(Number(po.days)), availableDays(dayAfter(periodEnd), yb.end, true));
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
    const prevPayday = paydayForPeriodEnd(prev.end);
    const inPaydayGap = prevPayday >= todayStr;
    const paydayPeriod = inPaydayGap ? prev : current;
    const paydayPeriodTotal = inPaydayGap
      ? Store.entriesInRange(paydayPeriod.start, paydayPeriod.end).reduce((s, e) => s + e.amount, 0)
      : periodTotal;
    const payday = paydayForPeriodEnd(paydayPeriod.end);
    const isPeriodOver = paydayPeriod.end < todayStr;
    // Is the paycheck you're waiting on the year's last one?
    const finalPeriod = finalPeriodOfYear(paydayPeriod.start);
    const finalPaycheckYear = finalPeriod.start === paydayPeriod.start ? finalPeriod.year : null;

    const mtdTotal = Store.entriesInRange(startOfMonthISO(), todayStr)
      .reduce((s, e) => s + e.amount, 0);
    const ytdTotal = this.computeYTD();

    const goalTotals = { periodTotal, mtdTotal, ytdTotal };
    // The Pay period goal follows its switch: hidden when off, the automatic goal
    // (even without a goal slot) when on with no amount typed, else the typed one.
    const ppMode = this.ppMode();
    let slots = (settings.goals || []).filter(g => g.type);
    if (ppMode === 'off') slots = slots.filter(g => g.type !== 'payPeriod');
    else if (ppMode === 'auto' && !slots.some(g => g.type === 'payPeriod')) slots = [...slots, { type: 'payPeriod', amount: 0 }];
    const goalResults = slots
      .map(g => {
        if (g.type === 'payPeriod' && ppMode === 'auto') {
          const info = this.autoPayPeriodInfo();
          // No Year goal to work it out from, or it is already reached (or the
          // period is all time off): nothing to track.
          if (!info || info.amount === 0) return null;
          return { ...this.computeGoalResult({ ...g, amount: info.amount }, goalTotals),
                   auto: true, buffer: info.buffer };
        }
        return this.computeGoalResult(g, goalTotals);
      })
      .filter(Boolean);

    const takeHomePct = Number(settings.takeHomePercent) || 0;
    const paydayTakeHome = takeHomePct > 0 ? estimateTakeHome(paydayPeriodTotal) : null;

    const daily = this.dailyTarget(goalResults.find(g => g.type === 'payPeriod'));

    return { finalPaycheckYear, periodTotal, paydayPeriodTotal, paydayTakeHome, takeHomePct, payday, isPeriodOver, ytdTotal, goalResults, daily };
  },

  // Today's share of the pay period goal. Fixed for the whole day: what was
  // left of the goal when today began, spread over the workdays left including
  // today, so it doesn't move as you log exams. Once today is done (past the
  // end-of-day hour) or isn't a workday, it becomes the next workday's target
  // instead. null when there's no pay period goal, the goal is already met, or
  // no workday is left. `pp` is the pay period goal's result from goalResults.
  dailyTarget(pp) {
    if (!this.dailyOn()) return null; // the Daily goal switch is off
    // Settings > Goals > Daily goal replaces the automatic amounts when set.
    const manual = Number(Store.getSettings().dailyGoal) || 0;
    const hasGoal = !!pp && pp.amount > 0;
    const todayStr = todayISO();
    const bounds = currentPeriodBounds();
    const earned = Store.totalForDate(todayStr);
    const open = availableDays(todayStr, todayStr, true) > 0 && this.lastFinishedDay() !== todayStr;
    // The day being targeted: today while it's still open, else the next
    // workday. weight is 0.5 for a half day off.
    let day = todayStr;
    let weight = open ? availableDays(todayStr, todayStr, true) : 0;
    for (let i = 0; !weight && i < 90; i++) {
      day = dayAfter(day);
      weight = availableDays(day, day, true);
    }

    // Two amounts can apply to that day. From the pay period goal (typed or
    // automatic): what's left of it, split over this period's remaining working
    // days. From the Year goal: the steady pace that keeps the year on track.
    let periodAsk = null, yearAsk = null, periodMet = false;
    if (!manual && weight) {
      if (hasGoal && this.ppMode() !== 'off') {
        const left = pp.amount - (pp.current - (open ? earned : 0));
        const days = availableDays(open ? todayStr : dayAfter(todayStr), bounds.end, true);
        periodMet = left <= 0;
        if (left > 0 && days) periodAsk = left / days * weight;
      }
      const buffer = Number(Store.getSettings().autoGoalBuffer) || 0;
      const rate = this.steadyDailyRate({ buffer }, open ? earned : 0, open);
      if (rate != null) yearAsk = rate * weight;
    }

    // The smaller amount is the target (green check), the larger the stretch
    // (gold star). Once the pay period goal is met only the stretch is left.
    let target = null, stretch = null;
    if (manual) target = manual * (weight || 1);
    else if (periodAsk != null && yearAsk != null && Math.abs(periodAsk - yearAsk) >= 1) {
      target = Math.min(periodAsk, yearAsk);
      stretch = Math.max(periodAsk, yearAsk);
    } else if (periodMet) stretch = yearAsk;
    else target = periodAsk != null ? periodAsk : yearAsk;
    if (target == null && stretch == null) return null;

    const reached = amount => amount != null && earned >= amount - 0.005;
    return {
      mode: open ? 'today' : 'next', earned, target, stretch,
      hit: open && reached(target), stretchHit: open && reached(stretch),
      status: hasGoal && pp.status && pp.status !== 'met' ? pp.status : 'early'
    };
  },

  // The daily target when the Pay period goal is off: what was left
  // of the Year goal at the start of today (or tomorrow, once today is done),
  // spread evenly over the working days still to come, plus the buffer. Every
  // working day gets the same figure; it only moves as you get ahead or behind,
  // a little at a time, because a gap is spread over all the days that remain.
  // null when there is no Year goal, it's already reached, or no day is left.
  steadyDailyRate(pp, earnedToday, includeToday) {
    const yearGoal = (Store.getSettings().goals || []).find(g => g.type === 'year' && g.amount > 0);
    if (!yearGoal) return null;
    const yb = yearBounds();
    const todayStr = todayISO();
    const period = currentPeriodBounds();
    const left = yearGoal.amount - (this.computeYTD() - (includeToday ? earnedToday : 0));
    if (left <= 0) return null;
    const off = this.plannedOffDays(period.start > yb.start ? period.start : yb.start,
                                    period.end < yb.end ? period.end : yb.end, yb);
    const days = availableDays(includeToday ? todayStr : dayAfter(todayStr), yb.end, true) - off;
    if (days <= 0) return null;
    return left / days * (1 + (Number(pp.buffer) || 0) / 100);
  },

  // The daily target bar's fill color: shades from red (nothing earned yet)
  // through orange and yellow to a pale green as today's target gets close,
  // then the solid success green once it's hit. Blended smoothly between the
  // stops, so there are no hard jumps. pct is 0-100.
  progressColor(pct, hit) {
    if (hit || pct >= 100) return 'var(--success)';
    // [percent, hue, saturation %, lightness %]
    const stops = [[0, 3, 85, 58], [25, 27, 92, 56], [50, 48, 92, 55], [75, 88, 55, 62], [99, 112, 50, 58]];
    const p = Math.max(0, Math.min(99, pct));
    let i = 0;
    while (i < stops.length - 2 && p > stops[i + 1][0]) i++;
    const [p0, ...a] = stops[i];
    const [p1, ...b] = stops[i + 1];
    const t = (p - p0) / (p1 - p0);
    const [h, s, l] = a.map((v, k) => v + (b[k] - v) * t);
    return `hsl(${Math.round(h)} ${Math.round(s)}% ${Math.round(l)}% / 0.9)`;
  },

  // What the Log a day line under the date strip shows: the pay period goal's
  // color (null if there's no pay period goal) and the daily target.
  periodLineState() {
    const data = this.computeData();
    const pp = data.goalResults.find(g => g.type === 'payPeriod');
    return { status: pp ? pp.status : null, daily: data.daily };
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

  // Today counts as a day still to work until the end-of-day hour in Settings
  // (default 6 PM, local time); from then on it counts as finished. Midnight
  // (24) means today only finishes when the date changes.
  dayEndHour() {
    const h = Number(Store.getSettings().dayEndHour);
    return h >= 1 && h <= 24 ? h : 18;
  },

  // The last day that counts as finished: today once it is past the end-of-day
  // hour, otherwise yesterday.
  lastFinishedDay() {
    return new Date().getHours() >= this.dayEndHour() ? todayISO() : dayBefore(todayISO());
  },

  // What was logged after the last finished day (today's unfinished earnings,
  // before 6 PM) and is part of the year-to-date (isYear) or of a goal's own
  // window (everything else starts at its bounds, which are never later).
  earnedAfterFinished(isYear) {
    const todayStr = todayISO();
    let from = dayAfter(this.lastFinishedDay());
    if (isYear) { const w = this.ytdWindow().from; if (w > from) from = w; }
    if (from > todayStr) return 0;
    return Store.entriesInRange(from, todayStr).reduce((sum, e) => sum + e.amount, 0);
  },

  // How a goal is tracking: "Ahead of pace by $X (x%)" or "Behind pace by $X
  // (x%)", measured against an even share of the goal for the days finished so
  // far, in one of four colors (the bar turns solid green once the goal is reached):
  //   green  - you need under 90% of the daily pace the goal calls for (well ahead);
  //   yellow - 90% to 100% (a little ahead);
  //   orange - up to 20% above that pace (behind);
  //   red    - more than 20% above (or no days left; for the weekday-only goals,
  //            orange "Weekend only" if just weekend days remain).
  // Remaining days start with today until the end-of-day hour in Settings (you can
  // still earn today) and with tomorrow after that. The year goal counts every
  // calendar day; pay-period and month goals count weekdays only. Vacation days
  // (Settings > Vacation) and federal holidays never count. Before enough data
  // exists the bar is blue ('early').
  computePace(type, goalAmount, current) {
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

    let total = availableDays(bounds.start, bounds.end, weekdaysOnly);
    if (!total) return null;

    const done = this.lastFinishedDay();
    const elapsed = done < bounds.start ? 0
      : availableDays(bounds.start, done < bounds.end ? done : bounds.end, weekdaysOnly);
    const from = done < bounds.start ? bounds.start : dayAfter(done);
    let remaining = availableDays(from, bounds.end, weekdaysOnly);
    // The Year bar also leaves out the working days off you expect but haven't
    // logged as vacation (Settings > Goals), the same way the automatic pay
    // period goal and the predicted annual total do.
    if (isYear) {
      const off = Math.min(Settings.plannedOffDays(), availableDays(from, bounds.end, true));
      total -= off;
      remaining -= off;
    }

    // Too early to judge: not enough days of data yet (the first month of the
    // year; the first two days of a pay period; the first two finished workdays
    // of a month). Shown in blue instead of a pace color. A pay period is only
    // "early" for its first two calendar days (Sunday and Monday), and never
    // without at least one finished workday to measure against.
    const yearStartPlusMonth = isYear ? (() => {
      const d = parseISO(bounds.start);
      return isoDate(new Date(d.getFullYear(), d.getMonth() + 1, d.getDate()));
    })() : null;
    const tooEarly = isYear ? todayStr < yearStartPlusMonth
      : type === 'payPeriod' ? (todayStr < dayAfter(dayAfter(bounds.start)) || elapsed < 1)
      : elapsed < 2;

    const left = goalAmount - current;
    if (total <= 0) return null;
    if (tooEarly) return { status: 'early', text: 'Too early to tell' };

    if (!remaining) {
      // Weekday-only goals (pay period, month): when only weekend days are left,
      // say so instead of calling it a miss, since a weekend might still deliver.
      const from = done < bounds.start ? bounds.start : dayAfter(done);
      if (weekdaysOnly && availableDays(from, bounds.end, false) > 0) {
        return { status: 'orange', text: `Weekend only \u00b7 ${fmtWhole(left)} to go` };
      }
      return { status: 'red', text: `Short by ${fmtWhole(left)}` };
    }

    // Ahead / behind, against an even share of the goal. Today is still being
    // worked until the end-of-day hour, so you're only behind if you're short on
    // the finished days, and only ahead once you've also covered today's share;
    // in between you're on pace. (Counting today's earnings but not today's
    // share would overstate how far ahead you are.)
    // The color asks the matching question: what you need per remaining day
    // compared with the daily pace the goal calls for. Ahead is always green or
    // yellow, behind always orange or red, so the text and color agree.
    const planned = goalAmount / total;
    const expected = planned * elapsed;
    const todayOpen = done < todayStr && todayStr >= bounds.start && todayStr <= bounds.end
      && availableDays(todayStr, todayStr, weekdaysOnly) > 0;
    const expectedToday = expected + (todayOpen ? planned * availableDays(todayStr, todayStr, weekdaysOnly) : 0);
    const delta = current > expectedToday ? current - expectedToday
      : current < expected ? current - expected : 0;
    const ratio = (left / remaining) / planned;
    const status = ratio <= 0.9 ? 'green' : ratio <= 1 ? 'yellow' : ratio <= 1.2 ? 'orange' : 'red';

    const share = Math.abs(delta) / (delta > 0 ? expectedToday : expected) * 100;
    const pct = share < 1 ? share.toFixed(1) : Math.round(share);
    const text = Math.abs(delta) < 0.5 ? 'On pace'
      : delta > 0 ? `Ahead of pace by ${fmtWhole(delta)} (${pct}%)`
      : `Behind pace by ${fmtWhole(-delta)} (${pct}%)`;
    return { status, text };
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
    // Your average per working day so far (weekdays that are not vacation or
    // federal holidays, finished days only), carried over the working days still
    // to come, less the days off you expect but have not logged as vacation.
    const done = this.lastFinishedDay();
    const elapsed = availableDays(yb.start, done < yb.end ? done : yb.end, true);
    if (!elapsed) return null;
    const rawLeft = done < yb.end ? availableDays(dayAfter(done), yb.end, true) : 0;
    const offDays = Math.min(Settings.plannedOffDays(), rawLeft);
    const remaining = rawLeft - offDays;
    const ytd = this.computeYTD();
    // Finished days only, so a half-logged today doesn't drag the average down.
    const earned = Math.max(0, ytd - this.earnedAfterFinished(true));
    const perDay = earned / elapsed;
    return { projected: earned + perDay * remaining, ytd, perDay, total: elapsed + remaining, elapsed, remaining, offDays };
  },

  // Quick goal settings: the corner button opens a small panel under the goal
  // bars with the settings you tweak most. They go through the same setters as
  // Settings > Goals (Settings.setPayPeriodOn etc.), so the two always agree.
  wireQuickSettings(el) {
    const on = (sel, evt, fn) => { const n = el.querySelector(sel); if (n) n.addEventListener(evt, fn); };
    on('.dash-goals-btn', 'click', () => { this.quickOpen = !this.quickOpen; this.render(); });
    on('.dash-quick-all', 'click', () => { this.quickOpen = false; this.render(); this.openGoalSettings(); });
    on('.dq-pp-on', 'change', e => Settings.setPayPeriodOn(e.target.checked));
    on('.dq-daily-on', 'change', e => Settings.setDailyOn(e.target.checked));
    on('.dq-buffer', 'change', e => Settings.setAutoBuffer(e.target.value));
    on('.dq-off', 'change', e => Settings.setPlannedOffDays(e.target.value));
    on('.dq-daily', 'change', e => Settings.setDailyGoal(e.target.value));
    on('.dq-year', 'change', e => Settings.setGoalAmount('year', e.target.value));
    on('.dq-pp', 'change', e => Settings.setGoalAmount('payPeriod', e.target.value));
  },

  quickSettingsHtml() {
    const s = Store.getSettings();
    const ppOn = this.ppMode() !== 'off';
    const dailyOn = this.dailyOn();
    const daily = Number(s.dailyGoal) || 0;
    const note = Settings.autoGoalNoteText();
    const money = n => (n > 0 ? String(n) : '');
    const field = (cls, label, value, type, placeholder, sub) => {
      const ok = !type || Settings.canSetGoal(type);
      return `<label class="dash-quick-row${sub ? ' dash-quick-sub' : ''}"${ok ? '' : ' title="Both goal slots are in use. Change one in Settings."'}><span>${label}</span>
          <input type="number" class="${cls}" step="1" min="0" inputmode="decimal" placeholder="${ok ? placeholder : 'No slot'}" value="${money(value)}"${ok ? '' : ' disabled'} /></label>`;
    };
    const toggle = (cls, label, on, title) => `
        <label class="dash-quick-row"${title ? ` title="${title}"` : ''}><span>${label}</span>
          <span class="toggle-switch"><input type="checkbox" class="${cls}"${on ? ' checked' : ''} /><span class="toggle-slider"></span></span></label>`;
    const buffers = [0, 5, 10, 15, 20, 25].map(b =>
      `<option value="${b}"${(Number(s.autoGoalBuffer) || 0) === b ? ' selected' : ''}>${b ? '+' + b + '%' : 'None'}</option>`).join('');
    return `
      <div class="dash-quick">
        <div class="dash-quick-head"><span>Goal settings</span><button type="button" class="link-btn dash-quick-all">All settings \u203A</button></div>
        ${field('dq-year', 'Annual goal ($)', Settings.goalAmount('year'), 'year', 'Not set')}
        ${toggle('dq-pp-on', 'Pay period goal', ppOn, 'On: automatic unless you type an amount. Off: hidden.')}
        ${ppOn ? field('dq-pp', 'Amount ($)', Settings.goalAmount('payPeriod'), 'payPeriod', 'Auto', true) : ''}
        ${toggle('dq-daily-on', 'Daily goal', dailyOn, 'On: automatic unless you type an amount. Off: hidden.')}
        ${dailyOn ? field('dq-daily', 'Amount ($)', daily, '', 'Auto', true) : ''}
        ${this.autoInUse() ? `
        <label class="dash-quick-row"><span>Buffer on top</span><select class="dq-buffer">${buffers}</select></label>
        <label class="dash-quick-row" title="Working days off you expect to take this year that are not logged as vacation yet"><span>Days off not logged</span>
          <input type="number" class="dq-off" step="1" min="0" max="366" inputmode="numeric" placeholder="0" value="${Settings.plannedOffDays() || ''}" /></label>` : ''}
        ${note ? `<p class="muted dash-quick-note">${note}</p>` : ''}
      </div>`;
  },

  // The corner button without the panel: jump to the Goals card in Settings.
  openGoalSettings() {
    document.querySelector('.tab-btn[data-tab="settings"]').click();
    document.getElementById('goalsCard').scrollIntoView({ block: 'start' });
  },

  buildHTML(data) {
    // Short enough to share a line with "Payday · Dec 18 · Last of 2026" on a
    // phone: "…" means the period is still adding up, a white check that it's
    // over and the total is final (just waiting for payday).
    const paydayAmt = data.isPeriodOver
      ? `${fmtMoney(data.paydayPeriodTotal)}<span class="dash-done" title="Pay period over: this total is final">\u2713</span>`
      : `${fmtMoney(data.paydayPeriodTotal)}<span class="dash-counting" title="Pay period still in progress: this total is still adding up">\u2026</span>`;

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
        ${data.paydayTakeHome != null ? `<div class="dash-sub-row">
          <span class="dash-takehome">Take-home ~<span class="money">${fmtWhole(data.paydayTakeHome)}</span> (${data.takeHomePct}%)</span>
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
        ${goalsHtml}
        ${this.quickOpen ? this.quickSettingsHtml() : ''}
        <button type="button" class="dash-goals-btn${this.quickOpen ? ' open' : ''}" aria-label="Quick goal settings" aria-expanded="${this.quickOpen}" title="Quick goal settings"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg></button>`;

    return `
      <div class="dashboard-card${this.collapsed ? ' collapsed' : ''}">
        <div class="dash-payday-row" role="button" tabindex="0" aria-expanded="${!this.collapsed}" title="${this.collapsed ? 'Show details' : 'Hide details'}">
          <div class="period-label">Payday · ${fmtDateHuman(data.payday)}${data.finalPaycheckYear ? ` <span class="dash-final" title="Last paycheck of ${data.finalPaycheckYear}"><span class="final-long">· Last of ${data.finalPaycheckYear}</span><span class="final-short">· Final</span></span>` : ''}</div>
          <div class="dash-payday-amt money">${paydayAmt}</div>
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
