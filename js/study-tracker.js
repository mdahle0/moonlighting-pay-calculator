// Study tracker (Settings > Admin): study counts and their pay for other
// radiologists and for an entire site, compared against each other.
//
// Kept completely apart from the personal data: it has its own localStorage key
// on this device, is never synced to the account, and only ever READS the
// user's own entries (which fill in the first radiologist automatically).
const TRACKER_KEY = 'moonlighting.tracker.v1';
// SHA-256 of the starting password. The lock only keeps the tab out of the way;
// it is not real security, since everything here runs in the browser.
const TRACKER_DEFAULT_HASH = '4e20bed297264cb8515346505cafe03c518a4a1a52e124fc8b0fd285ad69a398';
const TRACKER_DEFAULT_NAMES = ['Radiologist 1', 'Radiologist 2', 'Radiologist 3', 'Radiologist 4', 'Entire site'];
// 'me' is the signed-in user (read from their calendar); the rest are typed in.
const TRACKER_RADS = ['me', 'r2', 'r3', 'r4'];
const TRACKER_TYPED = [...TRACKER_RADS.slice(1), 'site'];
const TRACKER_WHO = [...TRACKER_RADS, 'site'];
const TRACKER_SITE = TRACKER_RADS.length; // the site's place in names

const Tracker = {
  data: null,
  selected: null,
  view: null,       // { y, m } of the month on screen
  who: 'me',        // tab open in the day window
  range: 'day',     // 'day' | 'week' | 'month'
  renaming: false,

  // ---- Storage -----------------------------------------------------------
  key() {
    return Store._userId ? `${TRACKER_KEY}.${Store._userId}` : TRACKER_KEY;
  },

  load() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(this.key())); } catch (e) { /* start fresh */ }
    this.data = Object.assign(
      { names: TRACKER_DEFAULT_NAMES.slice(), days: {}, passwordHash: '', unlocked: false, groupId: '' },
      saved || {});
  },

  save() {
    try {
      localStorage.setItem(this.key(), JSON.stringify(this.data));
    } catch (e) {
      window.alert('The study tracker could not save on this device. Its storage may be full or blocked.');
    }
  },

  async hash(text) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
  },

  // ---- Setup -------------------------------------------------------------
  init() {
    this.load();
    this.selected = todayISO();
    const d = parseISO(this.selected);
    this.view = { y: d.getFullYear(), m: d.getMonth() };

    const $ = id => document.getElementById(id);

    // Settings > Admin
    $('adminBtn').addEventListener('click', () => {
      if (this.data.unlocked) { this.openTab(); return; }
      $('adminForm').hidden = !$('adminForm').hidden;
      $('adminError').textContent = '';
      if (!$('adminForm').hidden) $('adminPassword').focus();
    });
    $('adminForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const entered = await this.hash($('adminPassword').value);
      if (entered !== (this.data.passwordHash || TRACKER_DEFAULT_HASH)) {
        $('adminError').textContent = 'That password is not right.';
        return;
      }
      $('adminPassword').value = '';
      $('adminForm').hidden = true;
      this.data.unlocked = true;
      this.save();
      this.applyLock();
      this.openTab();
    });
    $('adminReset').addEventListener('click', () => {
      this.data.passwordHash = '';
      this.save();
      $('adminError').textContent = 'Password reset to the original one. Your tracker data is unchanged.';
    });

    // Tracker tab
    $('trackerPrev').addEventListener('click', () => this.shiftMonth(-1));
    $('trackerNext').addEventListener('click', () => this.shiftMonth(1));
    $('trackerSite').addEventListener('change', (e) => {
      this.data.groupId = e.target.value;
      this.save();
      this.render();
    });
    document.querySelectorAll('[data-tracker-range]').forEach(b => b.addEventListener('click', () => {
      this.range = b.dataset.trackerRange;
      this.renderStats();
    }));
    $('trackerExport').addEventListener('click', () => this.exportExcel());
    $('trackerPasswordForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const next = $('trackerNewPassword').value;
      if (next.length < 4) { $('trackerPasswordStatus').textContent = 'Use at least 4 characters.'; return; }
      this.data.passwordHash = await this.hash(next);
      this.save();
      $('trackerNewPassword').value = '';
      $('trackerPasswordStatus').textContent = 'Password changed on this device.';
    });
    $('trackerLock').addEventListener('click', () => {
      this.data.unlocked = false;
      this.save();
      this.applyLock();
      document.querySelector('.tab-btn[data-tab="settings"]').click();
    });

    // Day window
    $('trackerClose').addEventListener('click', () => this.closeDay());
    $('trackerDone').addEventListener('click', () => this.closeDay());
    $('trackerModal').addEventListener('click', (e) => { if (e.target.id === 'trackerModal') this.closeDay(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && $('trackerModal').classList.contains('open')) this.closeDay();
    });

    this.applyLock();
  },

  // Shows or hides the Study tracker tab.
  applyLock() {
    const btn = document.getElementById('trackerTabBtn');
    btn.hidden = !this.data.unlocked;
    document.getElementById('tabbar').classList.toggle('has-tracker', !!this.data.unlocked);
  },

  openTab() {
    document.getElementById('trackerTabBtn').click();
    window.scrollTo(0, 0);
  },

  // Tapping the Tracker tab goes straight to logging today.
  openToday() {
    if (!this.data.unlocked || !this.group()) return;
    const today = todayISO();
    const d = parseISO(today);
    this.view = { y: d.getFullYear(), m: d.getMonth() };
    this.openDay(today);
  },

  // ---- Sites and rates ---------------------------------------------------
  // One choice per rate group, the way "Log a day" groups sites.
  groups() {
    const byId = new Map();
    for (const site of Store.getSites()) {
      if (!byId.has(site.rateGroupId)) byId.set(site.rateGroupId, []);
      byId.get(site.rateGroupId).push(site);
    }
    return [...byId].map(([id, sites]) => {
      const active = sites.filter(s => s.active !== false);
      const shown = active.length ? active : sites;
      return {
        id, sites,
        active: active.length > 0,
        label: shown.map(s => shortSiteName(s.name)).join(' / '),
      };
    }).filter(g => g.active || Object.keys(this.data.days[g.id] || {}).length);
  },

  group() {
    const groups = this.groups();
    return groups.find(g => g.id === this.data.groupId) || groups[0];
  },

  currentRate(group, type) {
    const rate = group.sites.length === 1
      ? Store.rateFor(group.sites[0].id, type)
      : Store.groupRateFor(group.id, type);
    return rate || 0;
  },

  // A tracked day keeps the rates it was entered at, so changing a rate later
  // doesn't rewrite its history.
  rateFor(group, type, iso) {
    const rec = (this.data.days[group.id] || {})[iso];
    const saved = rec && rec.rates ? rec.rates[type] : undefined;
    return saved !== undefined ? saved : this.currentRate(group, type);
  },

  // The signed-in user's own entries for this day and site group (read only).
  mine(group, iso) {
    const names = group.sites.map(s => s.name);
    if (group.sites.length > 1) names.push('Other');
    const counts = {}, amounts = {};
    for (const e of Store.entriesForDate(iso)) {
      if (!names.includes(e.site)) continue;
      counts[e.examType] = (counts[e.examType] || 0) + e.count;
      amounts[e.examType] = (amounts[e.examType] || 0) + e.amount;
    }
    return { counts, amounts };
  },

  examTypes(group, extra) {
    const types = group.sites.length === 1
      ? Store.examTypesForSite(group.sites[0].id)
      : Store.orderedExamTypes(group.id);
    return [...types, ...[...new Set(extra)].filter(t => !types.includes(t))];
  },

  // ---- Numbers -----------------------------------------------------------
  // One day: each person's { counts, amounts } by study type.
  day(group, iso) {
    const rec = (this.data.days[group.id] || {})[iso] || {};
    const who = { me: this.mine(group, iso) };
    for (const w of TRACKER_TYPED) {
      const counts = rec[w] || {};
      const amounts = {};
      for (const t of Object.keys(counts)) amounts[t] = counts[t] * this.rateFor(group, t, iso);
      who[w] = { counts, amounts };
    }
    const sum = w => Object.values(who[w].counts).reduce((s, n) => s + n, 0);
    return {
      who,
      hasSite: sum('site') > 0,
      any: TRACKER_WHO.some(w => sum(w) > 0),
    };
  },

  // Adds up a list of days. "all" is the radiologists together; "diff" is
  // the entire site minus them, counted only on days the site was filled in.
  totals(group, dates) {
    const blank = () => ({ n: 0, $: 0 });
    const row = () => Object.fromEntries([...TRACKER_WHO, 'all', 'diff'].map(c => [c, blank()]));
    const rows = {};
    const total = row();
    // The pot: each person's work on the days the entire site was filled in, so
    // that shares of the site add up.
    const pot = Object.fromEntries(TRACKER_WHO.map(c => [c, blank()]));
    let siteDays = 0, dataDays = 0;
    for (const iso of dates) {
      const day = this.day(group, iso);
      if (!day.any) continue;
      dataDays++;
      if (day.hasSite) siteDays++;
      for (const w of TRACKER_WHO) {
        for (const [type, n] of Object.entries(day.who[w].counts)) {
          if (!n) continue;
          const amount = day.who[w].amounts[type] || 0;
          const r = rows[type] || (rows[type] = row());
          if (day.hasSite) { pot[w].n += n; pot[w].$ += amount; }
          const cols = [w];
          if (w !== 'site') cols.push('all');
          for (const target of [r, total]) {
            for (const c of cols) { target[c].n += n; target[c].$ += amount; }
            if (day.hasSite) {
              const sign = w === 'site' ? 1 : -1;
              target.diff.n += sign * n;
              target.diff.$ += sign * amount;
            }
          }
        }
      }
    }
    const types = this.examTypes(group, Object.keys(rows)).filter(t => rows[t]);
    return { rows, types, total, pot, siteDays, dataDays };
  },

  // How the site's pot is split: each radiologist, everyone else, the whole site.
  split(t) {
    const line = (who, v) => ({
      who, n: v.n, $: v.$,
      share: t.pot.site.$ ? v.$ / t.pot.site.$ : null,
      per: v.n > 0 ? v.$ / v.n : null,
    });
    return [
      ...TRACKER_RADS.map((w, i) => line(this.data.names[i], t.pot[w])),
      line('Everyone else', t.total.diff),
      line(this.data.names[TRACKER_SITE], t.pot.site),
    ];
  },

  rangeDates(range, iso) {
    const d = parseISO(iso);
    let start, count;
    if (range === 'day') { start = d; count = 1; }
    else if (range === 'week') { start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay()); count = 7; }
    else { start = new Date(d.getFullYear(), d.getMonth(), 1); count = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); }
    return Array.from({ length: count }, (_, i) =>
      isoDate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)));
  },

  // Averages for each day of the week over every day entered in the tracker.
  // A radiologist with nothing entered on such a day counts as zero; the site
  // and "everyone else" are averaged over the days the site was filled in.
  weekdayAverages(group) {
    const byDay = new Map();
    for (const iso of Object.keys(this.data.days[group.id] || {})) {
      const dow = parseISO(iso).getDay();
      if (!byDay.has(dow)) byDay.set(dow, []);
      byDay.get(dow).push(iso);
    }
    const avg = (v, n) => n ? { n: v.n / n, $: v.$ / n } : null;
    return [1, 2, 3, 4, 5, 6, 0].filter(dow => byDay.has(dow)).map(dow => {
      const dates = byDay.get(dow);
      const t = this.totals(group, dates);
      return {
        day: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dow],
        days: dates.length,
        siteDays: t.siteDays,
        ...Object.fromEntries(TRACKER_RADS.map(w => [w, avg(t.total[w], dates.length)])),
        else: avg(t.total.diff, t.siteDays),
        site: avg(t.pot.site, t.siteDays),
      };
    });
  },

  // Column headings; a tab you have renamed shows its own name.
  shortName(i) {
    const name = this.data.names[i];
    if (name !== TRACKER_DEFAULT_NAMES[i]) return name;
    return i === TRACKER_SITE ? 'Site' : `Rad ${i + 1}`;
  },

  renderWeekdays() {
    const el = document.getElementById('trackerWeekdays');
    const rows = this.weekdayAverages(this.group());
    if (!rows.length) {
      el.innerHTML = '<p class="muted">Averages appear once you have entered a day.</p>';
      return;
    }
    const cols = [...TRACKER_RADS, 'else', 'site'];
    const heads = [...TRACKER_RADS.map((w, i) => this.shortName(i)), 'Else', this.shortName(TRACKER_SITE)];
    const cell = v => v
      ? `<td><b class="money">${v.$ < 0 ? '\u2212' : ''}${fmtWhole(Math.abs(v.$))}</b><span>${Math.round(v.n * 10) / 10}</span></td>`
      : '<td class="tracker-zero">\u2013</td>';
    el.innerHTML = `<div class="tracker-table-wrap"><table class="tracker-table dense">
        <thead><tr><th scope="col">Day</th>${heads.map(h => `<th scope="col">${escapeHtml(h)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(r => `<tr><th scope="row">${r.day.slice(0, 3)}<small>${r.days} ${r.days === 1 ? 'day' : 'days'}</small></th>${cols.map(c => cell(r[c])).join('')}</tr>`).join('')}</tbody>
      </table></div>
      <p class="muted">Average pay, with average studies underneath, over every day you have entered.`
      + (rows.some(r => r.siteDays < r.days) ? ' Site and Else use only the days with the site filled in.' : '') + '</p>';
  },

  // ---- Tab ---------------------------------------------------------------
  render() {
    if (!this.data || !this.data.unlocked) return;
    const group = this.group();
    const select = document.getElementById('trackerSite');
    const groups = this.groups();
    select.innerHTML = groups.map(g => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.label)}</option>`).join('');
    if (group) select.value = group.id;
    document.getElementById('trackerSiteRow').hidden = groups.length < 2;
    if (!group) return;
    this.renderMonth();
    this.renderStats();
    this.renderWeekdays();
  },

  shiftMonth(delta) {
    const d = new Date(this.view.y, this.view.m + delta, 1);
    this.view = { y: d.getFullYear(), m: d.getMonth() };
    // The week/month numbers follow the month on screen.
    const today = todayISO();
    const first = isoDate(d);
    this.selected = today.slice(0, 7) === first.slice(0, 7) ? today : first;
    this.render();
  },

  renderMonth() {
    const group = this.group();
    const { y, m } = this.view;
    document.getElementById('trackerMonthLabel').textContent =
      new Date(y, m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const grid = document.getElementById('trackerGrid');
    grid.innerHTML = '';
    for (let i = 0; i < new Date(y, m, 1).getDay(); i++) {
      const blank = document.createElement('div');
      blank.className = 'day-cell empty';
      grid.appendChild(blank);
    }
    const today = todayISO();
    for (let n = 1; n <= new Date(y, m + 1, 0).getDate(); n++) {
      const iso = isoDate(new Date(y, m, n));
      const t = this.totals(group, [iso]);
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'day-cell' + (iso === today ? ' today' : '') + (t.dataDays ? ' has-entries' : '')
        + (iso === this.selected ? ' selected' : '');
      cell.setAttribute('aria-label', `${fmtDateHuman(iso, true)}: ${t.total.all.n} studies tracked`
        + (t.siteDays ? ', entire site filled in' : ''));
      cell.innerHTML = `<span class="day-num">${n}</span>`
        + (t.siteDays ? '<span class="day-badges"><span class="day-badge tracker-site-dot"></span></span>' : '')
        + (t.total.all.$ ? `<span class="day-amt money">${fmtMoney(t.total.all.$, true)}</span>` : '');
      cell.addEventListener('click', () => this.openDay(iso));
      grid.appendChild(cell);
    }
  },

  renderStats() {
    const group = this.group();
    const dates = this.rangeDates(this.range, this.selected);
    const t = this.totals(group, dates);
    document.querySelectorAll('[data-tracker-range]').forEach(b =>
      b.classList.toggle('active', b.dataset.trackerRange === this.range));

    document.getElementById('trackerRangeLabel').textContent =
      this.range === 'day' ? fmtDateHuman(this.selected, true)
      : this.range === 'week' ? `${fmtDateHuman(dates[0])} \u2013 ${fmtDateHuman(dates[6])}`
      : parseISO(this.selected).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

    const el = document.getElementById('trackerStats');
    if (!t.dataDays) {
      el.innerHTML = '<p class="muted">Nothing tracked here yet. Tap a day on the calendar to add studies.</p>';
      return;
    }

    const names = this.data.names;
    const signed = (v, money) => (v > 0 ? '+' : v < 0 ? '\u2212' : '') + (money ? fmtWhole(Math.abs(v)) : Math.abs(v));
    const line = (label, v) => `<div class="stat-line"><span>${escapeHtml(label)}</span><span><span class="stat-count">${v.n} studies</span> <span class="money">${fmtWhole(v.$)}</span></span></div>`;

    let summary;
    if (t.siteDays) {
      const rows = this.split(t);
      summary = `<h4 class="tracker-subhead">How the pot is split</h4>
        <div class="tracker-table-wrap"><table class="tracker-table tracker-split">
          <thead><tr><th scope="col">Who</th><th scope="col">Studies</th><th scope="col">Pay</th><th scope="col">Share of $</th><th scope="col">Avg per study</th></tr></thead>
          <tbody>${rows.map((r, i) => `<tr class="${i === rows.length - 1 ? 'tracker-total' : ''}">
            <th scope="row">${escapeHtml(r.who)}</th><td>${r.n < 0 ? signed(r.n) : r.n}</td>
            <td class="money">${r.$ < 0 ? '\u2212' : ''}${fmtWhole(Math.abs(r.$))}</td>
            <td>${r.share === null ? '\u2013' : Math.round(r.share * 100) + '%'}</td>
            <td class="money">${r.per === null || r.$ < 0 ? '\u2013' : fmtWhole(r.per)}</td></tr>`).join('')}</tbody>
        </table></div>`;
      if (t.siteDays < t.dataDays) {
        summary += `<p class="muted">Covers the ${t.siteDays} of ${t.dataDays} days with ${escapeHtml(names[TRACKER_SITE])} filled in.</p>`;
      }
      const over = t.types.filter(type => t.rows[type].diff.n < 0);
      if (over.length) {
        summary += `<p class="tracker-warn">The radiologists add up to more than the site for ${escapeHtml(over.join(', '))}. Check those counts.</p>`;
      }
    } else {
      summary = TRACKER_RADS.map((w, i) => line(names[i], t.total[w])).join('')
        + `<div class="stat-line stat-total-line"><span>All radiologists</span><span><span class="stat-count">${t.total.all.n} studies</span> <span class="money">${fmtWhole(t.total.all.$)}</span></span></div>`
        + `<p class="muted">Fill in ${escapeHtml(names[TRACKER_SITE])} to see how the pot is split.</p>`;
    }
    summary += '<h4 class="tracker-subhead">By study type</h4>';

    const cell = (v, isDiff) => {
      if (!v.n && !v.$) return '<td class="tracker-zero">\u2013</td>';
      return `<td><b>${isDiff ? signed(v.n) : v.n}</b><span class="money">${isDiff ? signed(v.$, true) : fmtWhole(v.$)}</span></td>`;
    };
    const cols = [...TRACKER_RADS, 'all'].concat(t.siteDays ? ['site', 'diff'] : []);
    const heads = { all: 'All', site: this.shortName(TRACKER_SITE), diff: 'Else' };
    TRACKER_RADS.forEach((w, i) => { heads[w] = this.shortName(i); });
    const bodyRow = (label, r, cls) => `<tr class="${cls}"><th scope="row">${escapeHtml(label)}</th>`
      + cols.map(c => c === 'diff' && !t.siteDays ? '<td></td>' : cell(r[c], c === 'diff')).join('') + '</tr>';
    const table = `<div class="tracker-table-wrap"><table class="tracker-table dense">
      <thead><tr><th scope="col">Study</th>${cols.map(c => `<th scope="col">${escapeHtml(heads[c])}</th>`).join('')}</tr></thead>
      <tbody>${t.types.map(type => bodyRow(type, t.rows[type], '')).join('')}${bodyRow('Total', t.total, 'tracker-total')}</tbody>
    </table></div>`;

    el.innerHTML = summary + table;
  },

  // ---- Day window --------------------------------------------------------
  openDay(iso) {
    this.selected = iso;
    // Radiologist 1 fills itself in, so entry starts at the second.
    this.who = 'r2';
    this.renaming = false;
    document.getElementById('trackerModal').classList.add('open');
    document.querySelector('#trackerModal .modal').scrollTop = 0;
    this.renderDay();
    this.render();
  },

  closeDay() {
    document.getElementById('trackerModal').classList.remove('open');
    this.render();
  },

  renderDay() {
    const group = this.group();
    const iso = this.selected;
    const index = TRACKER_WHO.indexOf(this.who);
    const names = this.data.names;
    document.getElementById('trackerDayTitle').textContent = fmtDateHuman(iso, true);

    const tabs = document.getElementById('trackerWhoTabs');
    tabs.innerHTML = TRACKER_WHO.map((w, i) =>
      `<button type="button" role="tab" aria-selected="${w === this.who}" class="tracker-who${w === this.who ? ' active' : ''}" data-who="${w}">${escapeHtml(names[i])}</button>`).join('');
    tabs.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      this.who = b.dataset.who;
      this.renaming = false;
      this.renderDay();
    }));

    const rename = document.getElementById('trackerRename');
    rename.innerHTML = this.renaming
      ? `<input type="text" id="trackerNameInput" maxlength="24" aria-label="Tab name" value="${escapeHtml(names[index])}" />
         <button type="button" id="trackerNameSave" class="secondary-btn">Save name</button>`
      : `<button type="button" id="trackerNameEdit" class="link-btn">Rename this tab</button>`;
    if (this.renaming) {
      const input = document.getElementById('trackerNameInput');
      const commit = () => {
        this.data.names[index] = input.value.trim() || TRACKER_DEFAULT_NAMES[index];
        this.renaming = false;
        this.save();
        this.renderDay();
        this.render();
      };
      document.getElementById('trackerNameSave').addEventListener('click', commit);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') commit(); });
      input.focus();
      input.select();
    } else {
      document.getElementById('trackerNameEdit').addEventListener('click', () => {
        this.renaming = true;
        this.renderDay();
      });
    }

    const readOnly = this.who === 'me';
    const person = this.day(group, iso).who[this.who];
    const types = this.examTypes(group, Object.keys(person.counts));
    const note = document.getElementById('trackerDayNote');
    const quick = Store.entriesForDate(iso).filter(e => e.site === 'Quick total').reduce((s, e) => s + e.amount, 0);
    note.textContent = readOnly
      ? 'Filled in from your calendar. To change it, edit the day on the Calendar tab.'
        + (quick ? ` You logged ${fmtMoney(quick)} as a total with no study types, so it isn\u2019t counted here.` : '')
      : '';

    const grid = document.getElementById('trackerExamGrid');
    grid.innerHTML = types.map(type => {
      const rate = this.rateFor(group, type, iso);
      const count = person.counts[type] || '';
      const amount = count ? fmtMoney(person.amounts[type], true) : '';
      const label = Store.getExamLabel(type);
      const control = readOnly
        ? `<span class="tracker-readonly">${count || 0}</span>`
        : `<div class="stepper">
            <button type="button" class="stepper-btn stepper-minus" aria-label="Remove one ${escapeHtml(type)}">&minus;</button>
            <input type="number" class="exam-grid-count" min="0" step="1" placeholder="0" value="${count}" inputmode="numeric" aria-label="${escapeHtml(type)} count" />
            <button type="button" class="stepper-btn stepper-plus" aria-label="Add one ${escapeHtml(type)}">+</button>
          </div>`;
      return `<div class="exam-grid-row" data-exam="${escapeHtml(type)}">
          <span class="exam-grid-name"><span class="exam-grid-name-text">${escapeHtml(type)}</span>${label ? `<span class="exam-grid-aka">${escapeHtml(label)}</span>` : ''}</span>
          <span class="exam-grid-rate muted">${fmtMoney(rate, true)}</span>
          ${control}
          <span class="exam-grid-amount muted">${amount}</span>
        </div>`;
    }).join('');

    if (!readOnly) {
      grid.querySelectorAll('.exam-grid-row').forEach(row => {
        const input = row.querySelector('.exam-grid-count');
        const type = row.dataset.exam;
        input.addEventListener('input', () => {
          const n = Math.max(0, parseInt(input.value, 10) || 0);
          this.setCount(group, iso, this.who, type, n);
          row.querySelector('.exam-grid-amount').textContent = n ? fmtMoney(n * this.rateFor(group, type, iso), true) : '';
          this.renderDayTotal();
        });
        const step = delta => {
          const n = Math.max(0, (parseInt(input.value, 10) || 0) + delta);
          input.value = n || '';
          input.dispatchEvent(new Event('input'));
        };
        row.querySelector('.stepper-minus').addEventListener('click', () => step(-1));
        row.querySelector('.stepper-plus').addEventListener('click', () => step(1));
      });
    }
    this.renderDayTotal();
  },

  setCount(group, iso, who, type, n) {
    const days = this.data.days[group.id] || (this.data.days[group.id] = {});
    const rec = days[iso] || (days[iso] = { rates: {} });
    const counts = rec[who] || (rec[who] = {});
    if (n) {
      if (rec.rates[type] === undefined) rec.rates[type] = this.currentRate(group, type);
      counts[type] = n;
    } else {
      delete counts[type];
      if (!Object.keys(counts).length) delete rec[who];
      if (!TRACKER_TYPED.some(w => rec[w])) delete days[iso];
    }
    this.save();
  },

  renderDayTotal() {
    const t = this.totals(this.group(), [this.selected]);
    const v = t.total[this.who];
    const names = this.data.names;
    let html = `<div>${escapeHtml(names[TRACKER_WHO.indexOf(this.who)])}: <strong class="money">${fmtMoney(v.$)}</strong> <span class="muted">\u00b7 ${v.n} studies</span></div>`
      + `<div class="muted">All radiologists: <span class="money">${fmtMoney(t.total.all.$)}</span> \u00b7 ${t.total.all.n} studies</div>`;
    if (t.siteDays) {
      const d = t.total.diff;
      html += `<div class="muted">Everyone else: <span class="money">${d.$ < 0 ? '\u2212' : ''}${fmtMoney(Math.abs(d.$))}</span> \u00b7 ${d.n} studies</div>`;
    }
    document.getElementById('trackerDayTotal').innerHTML = html;
  },

  // ---- Excel -------------------------------------------------------------
  // Every site group, by day, week and month. Days start at the group's first
  // tracked day.
  exportRows() {
    const header = (first) => {
      const h = [first, 'Site', 'Study type'];
      const names = this.data.names;
      for (const name of [...names.slice(0, TRACKER_SITE), 'All radiologists', names[TRACKER_SITE], 'Everyone else']) {
        h.push(`${name} studies`, `${name} $`);
      }
      return h;
    };
    const daily = [], weekly = [], monthly = [], split = [], weekdays = [];
    const today = todayISO();
    for (const group of this.groups()) {
      const tracked = Object.keys(this.data.days[group.id] || {}).sort();
      if (!tracked.length) continue;
      const dates = new Set(tracked);
      // Your own studies count on every day from then on, tracked or not.
      for (const e of Store.entriesInRange(tracked[0], today)) dates.add(e.date);
      const sorted = [...dates].sort();
      const add = (out, key, list) => {
        const t = this.totals(group, list);
        const values = r => [...TRACKER_RADS, 'all', 'site', 'diff'].flatMap(c =>
          (c === 'site' || c === 'diff') && !t.siteDays ? ['', ''] : [r[c].n, r[c].$]);
        for (const type of t.types) out.push([key, group.label, type, ...values(t.rows[type])]);
        if (t.dataDays) out.push([key, group.label, 'Total', ...values(t.total)]);
      };
      for (const iso of sorted) add(daily, iso, [iso]);
      // Weeks and months are counted whole, so they match what's on screen.
      const weeks = new Set(sorted.map(iso => this.rangeDates('week', iso)[0]));
      const addSplit = (label, start, list) => {
        const t = this.totals(group, list);
        if (!t.siteDays) return;
        for (const r of this.split(t)) {
          split.push([start, label, group.label, r.who, t.siteDays, r.n, r.$,
            r.share === null ? '' : r.share, r.per === null || r.$ < 0 ? '' : r.per]);
        }
      };
      for (const start of weeks) add(weekly, start, this.rangeDates('week', start));
      const months = new Set(sorted.map(iso => iso.slice(0, 7) + '-01'));
      for (const start of months) add(monthly, start, this.rangeDates('month', start));
      for (const start of months) addSplit('Month', start, this.rangeDates('month', start));
      const names = [...this.data.names.slice(0, TRACKER_SITE), 'Everyone else', this.data.names[TRACKER_SITE]];
      for (const r of this.weekdayAverages(group)) {
        [...TRACKER_RADS, 'else', 'site'].forEach((c, i) => {
          if (r[c]) weekdays.push([r.day, group.label, names[i],
            c === 'else' || c === 'site' ? r.siteDays : r.days, r[c].n, r[c].$]);
        });
      }
      for (const start of weeks) addSplit('Week', start, this.rangeDates('week', start));
    }
    return [
      { name: 'Split', rows: [['Starting', 'Period', 'Site', 'Who', 'Days with site filled in', 'Studies', 'Pay $', 'Share of pay %', 'Avg per study $'], ...split] },
      { name: 'Weekdays', rows: [['Day', 'Site', 'Who', 'Days averaged', 'Avg studies', 'Avg pay $'], ...weekdays] },
      { name: 'Daily', rows: [header('Date'), ...daily] },
      { name: 'Weekly', rows: [header('Week starting'), ...weekly] },
      { name: 'Monthly', rows: [header('Month'), ...monthly] },
    ];
  },

  async exportExcel() {
    const status = document.getElementById('trackerExportStatus');
    status.textContent = '';
    const sheets = this.exportRows();
    if (sheets[2].rows.length < 2) { status.textContent = 'Nothing tracked yet to export.'; return; }
    const name = `study-tracker-${todayISO()}.xlsx`;
    const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const blob = new Blob([buildXlsx(sheets)], { type });
    // On a phone the share sheet (save to Files, mail, open in Excel) works
    // better than a download, especially from a home-screen app.
    if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare) {
      const file = new File([blob], name, { type });
      if (navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return; }
        catch (e) { if (e.name === 'AbortError') return; }
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    status.textContent = `Saved ${name}`;
  },
};

// ---- A small .xlsx writer (no library): XML parts in an uncompressed zip ---
// Each sheet is { name, rows }. Row 0 is the header; an ISO date in column 0 is
// written as a date; columns headed "... $" are money and "... %" percentages.
function buildXlsx(sheets) {
  const esc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colName = i => i < 26 ? String.fromCharCode(65 + i) : colName(Math.floor(i / 26) - 1) + colName(i % 26);
  const serial = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000 + 25569;
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  const sheetXml = ({ rows }) => {
    const header = rows[0];
    const cell = (v, r, c) => {
      const ref = colName(c) + (r + 1);
      if (v === '' || v === undefined) return '';
      if (r > 0 && c === 0 && /^\d{4}-\d\d-\d\d$/.test(v)) return `<c r="${ref}" s="3"><v>${serial(v)}</v></c>`;
      const style = String(header[c]).endsWith(' $') ? ' s="2"' : String(header[c]).endsWith(' %') ? ' s="4"' : '';
      if (typeof v === 'number') return `<c r="${ref}"${style}><v>${v}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${r === 0 ? ' s="1"' : ''}><is><t>${esc(v)}</t></is></c>`;
    };
    const cols = header.map((h, i) =>
      `<col min="${i + 1}" max="${i + 1}" width="${i === 1 ? 28 : i < 3 ? 18 : Math.max(12, h.length + 2)}" customWidth="1"/>`).join('');
    return `${head}<worksheet xmlns="${ns}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      + `<cols>${cols}</cols><sheetData>`
      + rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r, c)).join('')}</row>`).join('')
      + '</sheetData></worksheet>';
  };

  const files = [
    ['[Content_Types].xml', `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${head}<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${head}<styleSheet xmlns="${ns}"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0;\\-&quot;$&quot;#,##0"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="14" applyNumberFormat="1"/><xf numFmtId="9" applyNumberFormat="1"/></cellXfs></styleSheet>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ];
  return zipStore(files);
}

function zipStore(files) {
  const enc = new TextEncoder();
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = bytes => {
    let c = 0xffffffff;
    for (const b of bytes) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  // [size, value] pairs, little-endian.
  const pack = fields => {
    const out = [];
    for (const [size, value] of fields) for (let i = 0; i < size; i++) out.push((value >>> (8 * i)) & 0xff);
    return new Uint8Array(out);
  };
  const parts = [], central = [];
  let offset = 0;
  for (const [name, text] of files) {
    const n = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const common = [[2, 20], [2, 0x0800], [2, 0], [2, 0], [2, 0x21], [4, crc], [4, data.length], [4, data.length], [2, n.length], [2, 0]];
    const local = pack([[4, 0x04034b50], ...common]);
    parts.push(local, n, data);
    central.push(pack([[4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), n);
    offset += local.length + n.length + data.length;
  }
  const dirSize = central.reduce((s, p) => s + p.length, 0);
  const end = pack([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, dirSize], [4, offset], [2, 0]]);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}
