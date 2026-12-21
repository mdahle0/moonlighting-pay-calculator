// Stats tab: what the logged exams add up to this year (Settings > Year) —
// pace, pay periods, days worked, and breakdowns by site, exam type and day
// of the week. Everything here is read from the logged entries, so it covers
// exams logged in the app (not the Settings "year to date so far" baseline),
// except the pace figures, which use the same year-to-date as the Dashboard.
// Title of the card that tracks the Year goal (before and after it is hit).
const CARD = 'Yearly goal tracker';

const Stats = {
  render() {
    const el = document.getElementById('statsBody');
    if (!el) return;
    const settings = Store.getSettings();
    const todayStr = todayISO();
    const yb = yearBounds();
    const upTo = todayStr < yb.end ? todayStr : yb.end;
    const entries = Store.entriesInRange(yb.start, upTo);

    const sections = [
      this.paceCard(settings, yb, todayStr),
      this.payPerMonthCard(),
      this.periodsCard(yb, todayStr),
      this.daysCard(entries),
      this.breakdownCard('Earnings by site', entries, e => e.site === 'Other' ? otherGroupLabel() : e.site),
      this.breakdownCard('Earnings by exam type', entries, e => e.examType),
      this.weekdayCard(entries)
    ];
    const yr = iso => parseISO(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    const intro = `<p class="muted stats-intro">Your year: ${yr(yb.start)} – ${yr(yb.end)}. ` +
      'Everything below comes from the exams you logged in the app, except the Yearly goal tracker, which starts from your year-to-date total.</p>';
    el.innerHTML = intro + sections.join('');
    const yearSel = document.getElementById('payMonthYear');
    if (yearSel) yearSel.addEventListener('change', () => { this.monthYear = yearSel.value; this.render(); });
  },

  // Year (its first day) picked in the Pay per month card; blank = automatic.
  monthYear: '',

  row(label, value, cls) {
    return `<div class="stat-line${cls ? ' ' + cls : ''}"><span>${label}</span><span class="money">${value}</span></div>`;
  },

  card(title, body, note, rawTitle) {
    return `<div class="card"><h3${rawTitle ? ' class="card-head"' : ''}>${title}</h3>${body}${note ? `<p class="muted stat-note">${note}</p>` : ''}</div>`;
  },

  // Yearly goal tracker card: what's left of the Year goal, spread over the working days and
  // the pay periods that remain. "Working days" are every day not on vacation
  // or a federal holiday (weekdays only, the same days the daily target counts).
  // Pay periods remaining include the current one; its share is measured from
  // where year-to-date stood when it began, so the figure is the average gross
  // each remaining paycheck needs to be.
  paceCard(settings, yb, todayStr) {
    const yearGoal = (settings.goals || []).find(g => g.type === 'year' && g.amount > 0);
    if (!yearGoal) return this.card(CARD, '<p class="muted">Set a Year goal in Settings to see your pace.</p>');
    const goal = yearGoal.amount;
    const ytd = Dashboard.computeYTD();
    let body = this.row('Goal', fmtWhole(goal));
    // Pay periods in the year: finished so far, out of all of them (a period
    // that straddles the year's first or last day counts as one).
    let ppDone = 0, ppTotal = 0;
    for (let p = currentPeriodBounds(yb.start); p.start <= yb.end; p = currentPeriodBounds(dayAfter(p.end))) {
      ppTotal++;
      if (p.end < todayStr) ppDone++;
    }
    body += this.row('Pay periods completed', `${ppDone} of ${ppTotal}`);
    if (ytd >= goal) {
      // Goal hit: show when, and how far ahead of the year's pace that was.
      const hit = Dashboard.yearGoalHit(goal);
      const proj = Dashboard.projectYear();
      const projRow = proj ? this.row('Predicted annual total', fmtWhole(proj.projected)) : '';
      if (!hit) return this.card(CARD, body + this.row('Goal reached', fmtWhole(ytd - goal) + ' over', 'ahead') + projRow);
      const date = parseISO(hit.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      const ahead = availableDays(dayAfter(hit.date), yb.end, true);
      return this.card(CARD,
        body + this.row('Date hit', hit.approx ? `By ${date}` : date, 'ahead') +
        this.row('Days ahead of pace', String(ahead), 'ahead') + projRow,
        'Days ahead counts the working days (weekdays) between the day you hit the goal and the end of the year, leaving out vacation and federal holidays.' +
        (hit.approx ? ' Your Settings year-to-date figure already covered the goal, so the exact day is on or before that date.' : ''));
    }
    // Working days left, less the days off you expect but haven't logged as vacation.
    const rawLeft = availableDays(dayAfter(Dashboard.lastFinishedDay()), yb.end, true);
    const left = rawLeft - Math.min(Settings.plannedOffDays(), rawLeft);
    const periodsLeft = (() => {
      let n = 0;
      for (let p = currentPeriodBounds(todayStr); p.start <= yb.end; p = currentPeriodBounds(dayAfter(p.end))) n++;
      return n;
    })();
    const current = currentPeriodBounds(todayStr);
    const earnedThisPeriod = Store.entriesInRange(current.start > yb.start ? current.start : yb.start, todayStr)
      .reduce((s, e) => s + e.amount, 0);

    body += this.row('Working days left to hit goal', String(left));
    body += left ? this.row('Average needed per working day', fmtWhole((goal - ytd) / left))
                 : this.row('Left to reach goal', fmtWhole(goal - ytd));
    if (periodsLeft) {
      body += this.row('Average needed per remaining pay period', fmtWhole((goal - (ytd - earnedThisPeriod)) / periodsLeft));
    }
    // Where the year ends up if you keep earning at your average so far.
    const proj = Dashboard.projectYear();
    body += this.row('Predicted annual total', proj ? fmtWhole(proj.projected) : 'After the first month');
    return this.card(CARD, body);
  },

  // That year's paychecks, oldest first, skipping the empty stretch before the
  // first exam you logged (those periods were never logged here).
  monthYearRows(yb) {
    const rows = Paychecks.periodsThisYear(yb).rows.slice().reverse();
    const firstWithPay = rows.findIndex(r => r.computed > 0 || r.actual != null);
    return firstWithPay < 0 ? [] : rows.slice(firstWithPay);
  },

  // Gross pay for each month of a year (this year by default; pick another with
  // the year box), grouped by the month each paycheck is paid (its Friday
  // payday), with the number of paychecks in parentheses. Uses the same
  // per-paycheck amounts as the Pay history tab, including any you adjusted
  // there, so the year total matches that tab.
  payPerMonthCard() {
    const years = Paychecks.years(false);
    let sel = years.find(y => y.yb.start === this.monthYear);
    if (!sel) {
      // Right after a new year starts it has no pay yet: open on the latest year that does.
      sel = years.find(y => this.monthYearRows(y.yb).length) || years[0];
    }
    const rows = this.monthYearRows(sel.yb);
    const skipped = Paychecks.periodsThisYear(sel.yb).rows.length - rows.length;
    const picker = years.length > 1
      ? `<select id="payMonthYear" class="card-select" aria-label="Year">${years.map(y =>
          `<option value="${y.yb.start}"${y === sel ? ' selected' : ''}>${y.label}</option>`).join('')}</select>`
      : '';
    const title = `<span>Pay per month</span>${picker}`;
    if (!rows.length) return this.card(title, '<p class="muted">Shows after your first pay period of the year.</p>', null, true);
    const months = [];
    for (const r of rows) {
      const key = r.payday.slice(0, 7);
      let m = months[months.length - 1];
      if (!m || m.key !== key) { m = { key, payday: r.payday, total: 0, n: 0 }; months.push(m); }
      m.total += r.gross; m.n++;
    }
    const firstYear = parseISO(months[0].payday).getFullYear();
    const count = n => `${n} ${n === 1 ? 'paycheck' : 'paychecks'}`;
    const label = m => {
      const d = parseISO(m.payday);
      const name = d.toLocaleDateString(undefined, { month: 'long' });
      return d.getFullYear() === firstYear ? name : `${name} ${d.getFullYear()}`;
    };
    const total = months.reduce((s, m) => s + m.total, 0);
    const body = months.map(m => this.row(label(m), `${fmtMoney(m.total)} <span class="stat-count">(${count(m.n)})</span>`)).join('') +
      this.row('Year total', `${fmtMoney(total)} <span class="stat-count">(${count(rows.length)})</span>`, 'stat-total-line');
    const inProgress = rows.some(r => r.inProgress);
    return this.card(title, body,
      'Gross pay by the month each paycheck is paid, including any amounts you adjusted on the Pay history tab' +
      (inProgress ? '. The current pay period is still in progress.' : '.') +
      (skipped ? ' Pay periods before your first logged exams aren\u2019t shown.' : ''), true);
  },

  periodsCard(yb, todayStr) {
    const rows = [];
    // Periods before the Settings "year to date" baseline were never logged
    // here, so they'd show up as $0 — start counting after the baseline.
    const { from } = Dashboard.ytdWindow();
    for (let p = currentPeriodBounds(yb.start); p.end < todayStr && p.start <= yb.end;
         p = currentPeriodBounds(dayAfter(p.end))) {
      if (p.start < yb.start || p.end > yb.end || p.start < from) continue;
      rows.push({ ...p, total: Store.entriesInRange(p.start, p.end).reduce((s, e) => s + e.amount, 0) });
    }
    // Best completed pay period across every year you have logged.
    const byPeriod = {};
    Store.data.entries.forEach(e => {
      const b = currentPeriodBounds(e.date);
      if (b.end >= todayStr) return;
      byPeriod[b.start] = (byPeriod[b.start] || 0) + e.amount;
    });
    const bestEver = Object.keys(byPeriod).reduce((a, k) =>
      (!a || byPeriod[k] > a.total ? { start: k, end: currentPeriodBounds(k).end, total: byPeriod[k] } : a), null);
    const endWithYear = iso => parseISO(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    const span = (r, yr) => `${fmtDateHuman(r.start)} \u2013 ${yr ? endWithYear(r.end) : fmtDateHuman(r.end)}`;
    const everRow = bestEver ? this.row(`Best period, all time (${span(bestEver, true)})`, fmtMoney(bestEver.total)) : '';
    if (!rows.length) {
      return this.card('Pay periods this year',
        '<p class="muted">Shows after your first full pay period of the year.</p>' + everRow);
    }
    const avg = rows.reduce((s, r) => s + r.total, 0) / rows.length;
    const best = rows.reduce((a, b) => (b.total > a.total ? b : a));
    const worst = rows.reduce((a, b) => (b.total < a.total ? b : a));
    return this.card('Pay periods this year',
      this.row('Average per period', fmtMoney(avg)) +
      this.row(`Best period this year (${span(best)})`, fmtMoney(best.total)) +
      everRow +
      this.row(`Lowest period (${span(worst)})`, fmtMoney(worst.total)),
      `Across ${rows.length} completed ${rows.length === 1 ? 'pay period' : 'pay periods'} logged in the app.`);
  },

  daysCard(entries) {
    const sumByDay = list => {
      const byDay = {};
      for (const e of list) byDay[e.date] = (byDay[e.date] || 0) + e.amount;
      return Object.entries(byDay).filter(([, a]) => a > 0);
    };
    const days = sumByDay(entries);
    // The biggest single day across every year you have logged exams for.
    const allDays = sumByDay(Store.data.entries || []);
    const withYear = iso => parseISO(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    const largest = allDays.length ? allDays.reduce((a, b) => (b[1] > a[1] ? b : a)) : null;
    const largestRow = largest ? this.row(`Largest day, all time (${withYear(largest[0])})`, fmtMoney(largest[1])) : '';
    if (!days.length) return this.card('Days worked', '<p class="muted">Log some exams to see this year.</p>' + largestRow);
    const total = days.reduce((s, [, a]) => s + a, 0);
    const best = days.reduce((a, b) => (b[1] > a[1] ? b : a));
    return this.card('Days worked',
      this.row('Days worked this year', String(days.length)) +
      this.row('Average per day worked', fmtMoney(total / days.length)) +
      this.row(`Best day this year (${fmtDateHuman(best[0])})`, fmtMoney(best[1])) +
      largestRow);
  },

  bars(items, total) {
    return items.map(([label, amt]) => {
      const pct = total > 0 ? amt / total * 100 : 0;
      return `<div class="stat-bar-row">
        <div class="stat-line"><span>${escapeHtml(label)}</span><span class="money">${fmtWhole(amt)} · ${pct.toFixed(0)}%</span></div>
        <div class="goal-bar-track"><div class="goal-bar-fill stat-bar" style="width:${pct}%"></div></div>
      </div>`;
    }).join('');
  },

  breakdownCard(title, entries, keyFn) {
    const by = {};
    for (const e of entries) { const k = keyFn(e) || 'Other'; by[k] = (by[k] || 0) + e.amount; }
    const items = Object.entries(by).filter(([, a]) => a > 0).sort((a, b) => b[1] - a[1]);
    if (!items.length) return this.card(title, '<p class="muted">Nothing logged yet this year.</p>');
    const total = items.reduce((s, [, a]) => s + a, 0);
    const top = items.slice(0, 6);
    const rest = items.slice(6).reduce((s, [, a]) => s + a, 0);
    if (rest > 0) top.push(['Everything else', rest]);
    return this.card(title, this.bars(top, total), 'Dollars and share of everything logged this year.');
  },

  weekdayCard(entries) {
    const sums = Array(7).fill(0), days = Array.from({ length: 7 }, () => new Set());
    for (const e of entries) {
      if (e.amount <= 0) continue;
      const wd = parseISO(e.date).getDay();
      sums[wd] += e.amount; days[wd].add(e.date);
    }
    const avgs = sums.map((s, i) => (days[i].size ? s / days[i].size : 0));
    const max = Math.max(...avgs);
    if (!(max > 0)) return this.card('Average earned by day of the week', '<p class="muted">Nothing logged yet this year.</p>');
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return this.card('Average earned by day of the week', avgs.map((a, i) => `
      <div class="stat-bar-row">
        <div class="stat-line"><span>${names[i]}</span><span class="money">${days[i].size ? fmtWhole(a) : '—'}${days[i].size ? ` · ${days[i].size} ${days[i].size === 1 ? 'day' : 'days'}` : ''}</span></div>
        <div class="goal-bar-track"><div class="goal-bar-fill stat-bar" style="width:${max > 0 ? a / max * 100 : 0}%"></div></div>
      </div>`).join(''), 'Average on the days you logged something, and how many days each average is based on.');
  }
};
