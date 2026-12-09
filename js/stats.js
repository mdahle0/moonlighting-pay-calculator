// Stats tab: what the logged exams add up to this year (Settings > Year) —
// pace, pay periods, days worked, and breakdowns by site, exam type and day
// of the week. Everything here is read from the logged entries, so it covers
// exams logged in the app (not the Settings "year to date so far" baseline),
// except the pace figures, which use the same year-to-date as the Dashboard.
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
      this.paidThisMonthCard(todayStr),
      this.periodsCard(yb, todayStr),
      this.daysCard(entries),
      this.breakdownCard('By site', entries, e => e.site === 'Other' ? otherGroupLabel() : e.site),
      this.breakdownCard('By exam type', entries, e => e.examType),
      this.weekdayCard(entries)
    ];
    el.innerHTML = sections.join('');
  },

  row(label, value, cls) {
    return `<div class="stat-line${cls ? ' ' + cls : ''}"><span>${label}</span><span class="money">${value}</span></div>`;
  },

  card(title, body, note) {
    return `<div class="card"><h3>${title}</h3>${body}${note ? `<p class="muted stat-note">${note}</p>` : ''}</div>`;
  },

  // Needed per day to still hit the Year goal vs. your average, plus take-home.
  paceCard(settings, yb, todayStr) {
    const p = Dashboard.projectYear();
    const yearGoal = (settings.goals || []).find(g => g.type === 'year' && g.amount > 0);
    let body = '';
    if (yearGoal) {
      const ytd = Dashboard.computeYTD();
      const left = availableDays(dayAfter(todayStr), yb.end, false);
      if (ytd >= yearGoal.amount) body += this.row('Year goal', 'Reached', 'ahead');
      else if (!left) body += this.row('Left to reach goal', fmtWhole(yearGoal.amount - ytd));
      else {
        body += this.row('Needed per day from here', fmtWhole((yearGoal.amount - ytd) / left));
        if (p) body += this.row('Your average per day', fmtWhole(p.perDay));
        body += this.row('Days left', String(left));
      }
    } else {
      body += '<p class="muted">Set a Year goal in Settings to see what you need per day.</p>';
    }
    const pct = Number(settings.takeHomePercent) || 0;
    if (p && pct > 0) {
      body += this.row(`Projected take-home (${pct}%)`, fmtWhole(p.projected * pct / 100));
    }
    return this.card('Pace', body, 'Days exclude vacation and federal holidays.');
  },

  // Paychecks that land in the current month (vs. Month to date, which counts
  // exams by the day they were worked).
  paidThisMonthCard(todayStr) {
    const d = parseISO(todayStr);
    const monthStart = isoDate(new Date(d.getFullYear(), d.getMonth(), 1));
    const monthEnd = isoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    const lengthDays = Store.getSettings().periodType === 'weekly' ? 7 : 14;
    let paid = 0, coming = 0, n = 0;
    for (const payday of [...paydaysInRange(monthStart, monthEnd)].sort()) {
      const end = isoDate(addCalendarDays(parseISO(payday), -6));
      const start = isoDate(addCalendarDays(parseISO(end), -(lengthDays - 1)));
      const amt = Store.entriesInRange(start, end).reduce((s, e) => s + e.amount, 0);
      n++;
      if (payday <= todayStr) paid += amt; else coming += amt;
    }
    const monthName = d.toLocaleDateString(undefined, { month: 'long' });
    return this.card(`Paid in ${monthName}`,
      this.row(`Paychecks (${n})`, fmtMoney(paid + coming)) +
      this.row('Already paid', fmtMoney(paid)) +
      (coming > 0 ? this.row('Still to come', fmtMoney(coming)) : ''),
      'Gross, by payday. "Month to date" on the Calendar counts exams by the day you read them instead.');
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
    if (!rows.length) return this.card('Pay periods', '<p class="muted">Shows after your first full pay period of the year.</p>');
    const avg = rows.reduce((s, r) => s + r.total, 0) / rows.length;
    const best = rows.reduce((a, b) => (b.total > a.total ? b : a));
    const worst = rows.reduce((a, b) => (b.total < a.total ? b : a));
    const span = r => `${fmtDateHuman(r.start)} – ${fmtDateHuman(r.end)}`;
    return this.card('Pay periods',
      this.row('Average per period', fmtMoney(avg)) +
      this.row(`Best (${span(best)})`, fmtMoney(best.total)) +
      this.row(`Lowest (${span(worst)})`, fmtMoney(worst.total)),
      `Across ${rows.length} completed ${rows.length === 1 ? 'period' : 'periods'} this year.`);
  },

  daysCard(entries) {
    const byDay = {};
    for (const e of entries) byDay[e.date] = (byDay[e.date] || 0) + e.amount;
    const days = Object.entries(byDay).filter(([, a]) => a > 0);
    if (!days.length) return this.card('Days worked', '<p class="muted">Log some exams to see this.</p>');
    const total = days.reduce((s, [, a]) => s + a, 0);
    const best = days.reduce((a, b) => (b[1] > a[1] ? b : a));
    return this.card('Days worked',
      this.row('Days with exams logged', String(days.length)) +
      this.row('Average per day worked', fmtMoney(total / days.length)) +
      this.row(`Best day (${fmtDateHuman(best[0])})`, fmtMoney(best[1])));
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
    return this.card(title, this.bars(top, total));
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
    if (!(max > 0)) return this.card('Average by day of the week', '<p class="muted">Nothing logged yet this year.</p>');
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return this.card('Average by day of the week', avgs.map((a, i) => `
      <div class="stat-bar-row">
        <div class="stat-line"><span>${names[i]}</span><span class="money">${days[i].size ? fmtWhole(a) : '—'}${days[i].size ? ` · ${days[i].size} ${days[i].size === 1 ? 'day' : 'days'}` : ''}</span></div>
        <div class="goal-bar-track"><div class="goal-bar-fill stat-bar" style="width:${max > 0 ? a / max * 100 : 0}%"></div></div>
      </div>`).join(''), 'Average on days you logged something.');
  }
};
