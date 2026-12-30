// "Add manually" form on the Log a day tab — every site's exam types are shown
// together so a full day across multiple sites can be entered in one pass.
// Sites that share a rate group (e.g. Memphis / Mountain Home / Lexington /
// Tennessee Valley) collapse into one combined "Other" section by default,
// since the pay is identical either way, but can be expanded to attribute
// counts to each site individually.
const ManualEntry = {
  selectedDate: null,
  // True while editing a day outside the current pay period (opened from the
  // Calendar). The date strip then shows that day's pay period instead of the
  // current one.
  viewingPast: false,

  init() {
    this.selectedDate = todayISO();
    this.saveTimer = null;

    // Calendar day editor: the same cards as this tab, shown in a window.
    document.getElementById('dayEditorClose').addEventListener('click', () => this.closeModal());
    document.getElementById('dayEditorDone').addEventListener('click', () => this.closeModal());
    document.getElementById('dayEditorModal').addEventListener('click', (e) => {
      if (e.target.id === 'dayEditorModal') this.closeModal();
    });
    [['dayVacationCheck', 'full'], ['dayHalfCheck', 'half']].forEach(([id, kind]) => {
      document.getElementById(id).addEventListener('change', (e) => {
        setVacationDay(this.selectedDate, e.target.checked ? kind : null);
        Settings.renderVacations();
        this.renderDateStrip(); // also unticks the other box
        Calendar.render();
      });
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.modalOpen()) this.closeModal();
    });

    window.addEventListener('beforeunload', () => this.flushAutoSave());

    document.getElementById('logQuickTotalBtn').addEventListener('click', (e) => {
      const input = document.getElementById('logQuickTotalAmount');
      const amount = parseFloat(input.value);
      if (!amount || amount <= 0) return;
      // A quick total replaces the itemized breakdown for the day (and vice
      // versa in persistDay()) so the two can't both count toward the total.
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
      Store.clearDay(this.selectedDate);
      Store.setDayForSite(this.selectedDate, 'Quick total', [
        { examType: 'Day total', count: 1, rate: amount, amount }
      ]);
      input.value = '';
      this.renderGrid();
      this.renderDateStrip();
      Calendar.render();
      const btn = e.target;
      const original = btn.textContent;
      btn.textContent = 'Saved ✓';
      setTimeout(() => { btn.textContent = original; }, 900);
    });

    document.getElementById('clearDayBtn').addEventListener('click', () => {
      const dateISO = this.selectedDate;
      if (!Store.entriesForDate(dateISO).length) return;
      const ok = window.confirm(`Clear all logged entries for ${fmtDateHuman(dateISO, true)}? This can't be undone.`);
      if (!ok) return;
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
      Store.clearDay(dateISO);
      this.renderGrid();
      this.renderDateStrip();
      Calendar.render();
    });

    this.renderDateStrip();
    this.renderGrid();
  },

  modalOpen() {
    return document.getElementById('dayEditorModal').classList.contains('open');
  },

  // Opens any day from the Calendar in a window that holds the very same
  // cards as the Log a day tab (date strip, per-site exam grid with +/-
  // steppers, day total, quick total). The cards are moved, not copied, so
  // every handler and autosave behaves exactly as it does on the tab.
  openModal(dateISO) {
    this.flushAutoSave();
    this.selectedDate = dateISO;
    const { start, end } = currentPeriodBounds();
    this.viewingPast = dateISO < start || dateISO > end;
    document.getElementById('dayEditorBody').appendChild(document.getElementById('logCards'));
    const modal = document.getElementById('dayEditorModal');
    modal.classList.add('open');
    modal.querySelector('.modal').scrollTop = 0;
    this.renderDateStrip();
    this.renderGrid();
  },

  closeModal() {
    if (!this.modalOpen()) return;
    this.flushAutoSave();
    document.getElementById('dayEditorModal').classList.remove('open');
    document.getElementById('tab-log').appendChild(document.getElementById('logCards'));
    this.viewingPast = false;
    this.selectedDate = todayISO();
    this.renderDateStrip();
    this.renderGrid();
    Calendar.render();
  },

  renderDateStrip() {
    const { start, end } = currentPeriodBounds(this.selectedDate);
    const isCurrent = !this.viewingPast;
    document.getElementById('manualDateLabel').textContent = isCurrent
      ? 'Date (current pay period)'
      : `Date (pay period ${fmtDateHuman(start)} – ${fmtDateHuman(end)})`;
    document.getElementById('manualPeriodLabel').textContent = isCurrent
      ? 'Current pay period:'
      : 'This pay period:';
    if (this.modalOpen()) {
      document.getElementById('dayEditorTitle').textContent = fmtDateHuman(this.selectedDate, true);
      const vacation = vacationKind(this.selectedDate);
      document.getElementById('dayVacationCheck').checked = vacation === 'full';
      document.getElementById('dayHalfCheck').checked = vacation === 'half';
    }
    const strip = document.getElementById('manualDateStrip');
    const todayStr = todayISO();
    const paydays = paydaysInRange(start, end);
    const holidaysByYear = {};

    const days = [];
    for (let d = parseISO(start); d <= parseISO(end); d.setDate(d.getDate() + 1)) {
      days.push(isoDate(d));
    }

    strip.innerHTML = days.map(d => {
      const dt = parseISO(d);
      const dow = dt.toLocaleDateString(undefined, { weekday: 'short' });
      const classes = ['date-chip'];
      if (d === this.selectedDate) classes.push('selected');
      if (d === todayStr) classes.push('today');
      const year = dt.getFullYear();
      if (!holidaysByYear[year]) holidaysByYear[year] = federalHolidaysForYear(year);
      const markerClass = dayMarkerClass(d, paydays, holidaysByYear[year]).trim();
      if (markerClass) classes.push(...markerClass.split(' '));
      const total = Store.totalForDate(d);
      return `
        <button type="button" class="${classes.join(' ')}" data-date="${d}">
          ${dayBadgesHtml(d, paydays, holidaysByYear[year])}
          <span class="date-chip-dow">${dow}</span>
          <span class="date-chip-num">${dt.getDate()}</span>
          ${total > 0 ? `<span class="date-chip-amt money">${fmtMoney(total, true)}</span>` : ''}
        </button>
      `;
    }).join('');

    strip.querySelectorAll('.date-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        this.flushAutoSave();
        this.selectedDate = btn.dataset.date;
        this.renderDateStrip();
        this.renderGrid();
      });
    });

    const periodTotal = Store.entriesInRange(start, end).reduce((s, e) => s + e.amount, 0);
    document.getElementById('manualPeriodTotal').textContent = fmtMoney(periodTotal);
    this.renderPeriodLine();
  },

  // The line under the date strip: today's target bar on the left, the current
  // pay period total on the right, colored like the Pay period goal bar (solid
  // green with a check once the goal is met). Only for the current pay period.
  renderPeriodLine() {
    const right = document.getElementById('manualPeriodRight');
    const check = document.getElementById('manualPeriodCheck');
    const mini = document.getElementById('manualDaily');
    right.className = 'period-total-right';
    check.hidden = true;
    mini.hidden = true;
    if (this.viewingPast) return;
    const state = Dashboard.periodLineState();
    // Green is saved for a met goal: a comfortable pace ('green') stays uncolored,
    // so the total only turns green (with a check) once the goal is reached.
    if (state.status && state.status !== 'green') right.classList.add('status-' + state.status);
    check.hidden = state.status !== 'met';
    const d = state.daily;
    if (!d || this.selectedDate !== todayISO()) return;
    mini.hidden = false;
    // The bar shifts from red to green as today's target fills (not tied to the
    // pay period goal's pace color).
    // With two amounts they sit under the bar (target left, stretch right) so
    // neither gets cut off on a phone; with one it stays in the line above.
    const two = d.target != null && d.stretch != null;
    const star = d.stretch != null ? `<span class="daily-star money">\u2605 ${fmtWhole(d.stretch)}</span>` : '';
    const goal = d.target != null ? `<span class="money">${fmtWhole(d.target)}</span>` : '';
    const labels = two
      ? `<div class="daily-marks"><span>Target ${goal}${d.hit ? ' \u2713' : ''}</span>${star}</div>` : '';
    if (d.mode === 'next') {
      mini.innerHTML = two
        ? `<div class="daily-mini-text">Next workday</div>${labels}`
        : `<div class="daily-mini-text">Next workday ${goal || star}</div>`;
      return;
    }
    // The bar runs to the stretch amount (or the target when there's only one).
    // A line marks the target, with the stretch section tinted gold past it.
    const top = d.stretch != null ? d.stretch : d.target;
    const first = d.target != null ? d.target : d.stretch;
    const width = top > 0 ? Math.min(100, d.earned / top * 100) : 100;
    const color = d.stretchHit ? 'var(--gold)'
      : d.hit ? 'var(--success)'
      : Dashboard.progressColor(first > 0 ? Math.min(99, d.earned / first * 100) : 99, false);
    const mark = two ? d.target / d.stretch * 100 : null;
    const line = two ? `Today <span class="money">${fmtWhole(d.earned)}</span>`
      : `Today <span class="money">${fmtWhole(d.earned)} /</span> ${goal || star}${d.hit ? ' \u2713' : ''}`;
    mini.innerHTML = `<div class="daily-mini-text${d.hit ? ' status-met' : ''}">${line}</div>
      <div class="daily-track">
        <div class="goal-bar-track">${two ? `<div class="daily-stretch-zone" style="left:${mark}%"></div>` : ''}
          <div class="goal-bar-fill" style="width:${width}%;background:${color}"></div></div>
        ${two ? `<div class="daily-mark" style="left:${mark}%"></div>` : ''}
      </div>${labels}`;
  },

  renderGrid() {
    this.flushAutoSave();
    const dateISO = this.selectedDate;
    const container = document.getElementById('manualSitesContainer');
    const sites = Store.getActiveSites();

    // A site with its own rate override no longer matches the rest of its
    // group, so it's pulled out and always shown as its own section instead
    // of being lumped into the collapsed/expandable group.
    const deviating = sites.filter(s => Store.siteHasOverrides(s.id));
    const groupable = sites.filter(s => !Store.siteHasOverrides(s.id));

    const groups = [];
    const seenGroupIds = new Set();
    for (const site of groupable) {
      if (seenGroupIds.has(site.rateGroupId)) continue;
      seenGroupIds.add(site.rateGroupId);
      groups.push({
        groupId: site.rateGroupId,
        sites: groupable.filter(s => s.rateGroupId === site.rateGroupId)
      });
    }

    const groupsHtml = groups.map(group => {
      return group.sites.length === 1
        ? this.renderSiteSection(group.sites[0], dateISO, true)
        : this.renderGroupSection(group, dateISO);
    }).join('');
    const deviatingHtml = deviating.map(site => this.renderSiteSection(site, dateISO, true)).join('');

    container.innerHTML = groupsHtml + deviatingHtml;

    container.querySelectorAll('.group-toggle-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const groupId = btn.dataset.groupId;
        const expandedRateGroups = { ...Store.getSettings().expandedRateGroups };
        expandedRateGroups[groupId] = !expandedRateGroups[groupId];
        Store.updateSettings({ expandedRateGroups });
        this.renderGrid();
      });
    });

    container.querySelectorAll('.exam-grid-row').forEach(row => {
      const rate = parseFloat(row.dataset.rate);
      const countInput = row.querySelector('.exam-grid-count');
      const amountEl = row.querySelector('.exam-grid-amount');
      countInput.addEventListener('input', () => {
        const count = parseInt(countInput.value, 10);
        amountEl.textContent = count > 0 ? fmtMoney(rate * count, true) : '';
        this.refreshTotal();
        this.scheduleAutoSave();
      });

      // +/- buttons adjust the same input and fire its 'input' event, so
      // they go through the exact same amount-refresh/autosave path above
      // instead of duplicating it.
      const step = (delta) => {
        const current = parseInt(countInput.value, 10) || 0;
        const next = Math.max(0, current + delta);
        countInput.value = next === 0 ? '' : next;
        countInput.dispatchEvent(new Event('input', { bubbles: true }));
      };
      row.querySelector('.stepper-minus').addEventListener('click', () => step(-1));
      row.querySelector('.stepper-plus').addEventListener('click', () => step(1));
    });

    this.refreshTotal();
  },

  renderGroupSection(group, dateISO) {
    const expanded = !!Store.getSettings().expandedRateGroups?.[group.groupId];
    const toggleLabel = expanded ? 'Collapse into one' : 'Edit sites individually';
    const bodyHtml = expanded
      ? group.sites.map(s => this.renderSiteSection(s, dateISO, true)).join('')
      : this.renderCombinedSection(group, dateISO);
    // Every name this group's entries could be saved under (the combined
    // "Other" bucket, or each site individually) — used on save to clear
    // whichever name isn't currently displayed, so switching between
    // collapsed/expanded views can't leave stale entries behind.
    const altNames = encodeURIComponent(JSON.stringify(['Other', ...group.sites.map(s => s.name)]));
    // group.sites is already active-sites-only (see renderGrid), so this
    // reflects exactly what's currently toggled on.
    const groupLabel = group.sites.map(s => shortSiteName(s.name)).join(' / ') || 'Other';

    return `
      <div class="group-section" data-group-id="${group.groupId}" data-alt-names="${altNames}">
        <div class="group-section-header">
          <span class="group-section-title">${escapeHtml(groupLabel)}</span>
          <button type="button" class="link-btn group-toggle-btn" data-group-id="${group.groupId}">${toggleLabel}</button>
        </div>
        ${bodyHtml}
      </div>
    `;
  },

  // Collapsed "Other": one combined grid, not attributed to any single site.
  // Saved under the literal site name "Other" — pay is identical regardless
  // of which specific site it's logged against, since they share a rate group.
  renderCombinedSection(group, dateISO) {
    const rateGroup = Store.getRateGroup(group.groupId) || { rates: {} };
    const examTypes = Store.orderedExamTypes(group.groupId);
    const existingEntries = Store.entriesForDateSite(dateISO, 'Other');
    const rows = this.buildRowsHtml(examTypes, (t) => rateGroup.rates[t], existingEntries);
    return `<div class="site-section" data-site-name="Other">${rows}</div>`;
  },

  renderSiteSection(site, dateISO, withTitle) {
    const examTypes = Store.examTypesForSite(site.id);
    const existingEntries = Store.entriesForDateSite(dateISO, site.name);
    const rows = this.buildRowsHtml(examTypes, (t) => Store.rateFor(site.id, t), existingEntries);
    return `
      <div class="site-section" data-site-name="${escapeHtml(site.name)}">
        ${withTitle ? `<div class="site-section-title">${escapeHtml(shortSiteName(site.name))}</div>` : ''}
        ${rows}
      </div>
    `;
  },

  // Shared row-building for both a single site and the combined "Other" total.
  // Keeps any exam type already logged for this day/target even if it's not
  // in the current rate table, so saving can't silently drop it.
  buildRowsHtml(examTypes, rateForExamType, existingEntries) {
    const existing = {};
    for (const e of existingEntries) existing[e.examType] = e.count;

    const extraTypes = existingEntries.map(e => e.examType).filter(t => !examTypes.includes(t));
    const rateOverrides = {};
    for (const e of existingEntries) {
      if (extraTypes.includes(e.examType)) rateOverrides[e.examType] = e.rate;
    }
    const allTypes = [...examTypes, ...new Set(extraTypes)];

    return allTypes.map(examType => {
      const rate = examType in rateOverrides ? rateOverrides[examType] : rateForExamType(examType);
      const count = existing[examType] || '';
      const label = Store.getExamLabel(examType);
      return `
        <div class="exam-grid-row" data-exam="${escapeHtml(examType)}" data-rate="${rate}">
          <span class="exam-grid-name">
            <span class="exam-grid-name-text">${escapeHtml(examType)}</span>
            ${label ? `<span class="exam-grid-aka">${escapeHtml(label)}</span>` : ''}
          </span>
          <span class="exam-grid-rate muted">${fmtMoney(rate, true)}</span>
          <div class="stepper">
            <button type="button" class="stepper-btn stepper-minus" aria-label="Remove one ${escapeHtml(examType)}">&minus;</button>
            <input type="number" class="exam-grid-count" min="0" step="1" placeholder="0" value="${count}" inputmode="numeric" />
            <button type="button" class="stepper-btn stepper-plus" aria-label="Add one ${escapeHtml(examType)}">+</button>
          </div>
          <span class="exam-grid-amount muted">${count ? fmtMoney(rate * count, true) : ''}</span>
        </div>
      `;
    }).join('');
  },

  // The itemized grid above only covers sites/groups currently rendered as
  // rows. Anything saved for this date under a name that isn't one of those
  // (a "Quick total" entry, or a leftover entry for a site that's since been
  // deactivated) wouldn't be reflected in that sum — which used to make this
  // total silently disagree with the day's total shown on the calendar/date
  // strip. Folding it in here (and calling it out in a note) keeps this
  // number always equal to what's shown everywhere else.
  refreshTotal() {
    const container = document.getElementById('manualSitesContainer');
    let itemizedTotal = 0;
    let studiesTotal = 0;
    const siteStudyCounts = [];
    container.querySelectorAll('.site-section').forEach(section => {
      let sectionCount = 0;
      section.querySelectorAll('.exam-grid-row').forEach(row => {
        const rate = parseFloat(row.dataset.rate);
        const count = parseInt(row.querySelector('.exam-grid-count').value, 10) || 0;
        itemizedTotal += rate * count;
        sectionCount += count;
      });
      if (sectionCount > 0) {
        const siteName = section.dataset.siteName;
        const label = siteName === 'Other'
          ? otherGroupLabel().split(' / ').map(shortSiteName).join(' / ')
          : shortSiteName(siteName);
        siteStudyCounts.push([label, sectionCount]);
        studiesTotal += sectionCount;
      }
    });

    const renderedSiteNames = new Set(
      [...container.querySelectorAll('.site-section')].map(s => s.dataset.siteName)
    );
    const outsideTotal = Store.entriesForDate(this.selectedDate)
      .filter(e => !renderedSiteNames.has(e.site))
      .reduce((sum, e) => sum + e.amount, 0);

    document.getElementById('manualDayTotal').textContent = fmtMoney(itemizedTotal + outsideTotal);
    document.getElementById('manualQuickTotalNote').textContent = outsideTotal > 0
      ? `Includes ${fmtMoney(outsideTotal)} logged outside this grid (e.g. a quick total below).`
      : '';

    // Study counts (not dollars) per site, plus a combined figure next to
    // the day total -- a quick total below doesn't specify a study count,
    // so (unlike the dollar total) this only ever reflects the itemized grid.
    document.getElementById('manualStudiesBreakdown').innerHTML = siteStudyCounts
      .map(([label, count]) => `<div class="breakdown-row"><span>${escapeHtml(label)}</span><span>${count} ${count === 1 ? 'study' : 'studies'}</span></div>`)
      .join('');
    document.getElementById('manualStudiesTotal').textContent = studiesTotal > 0
      ? ` · ${studiesTotal} ${studiesTotal === 1 ? 'study' : 'studies'} dictated`
      : '';
  },

  // Debounced auto-save: waits for a pause in typing so counts aren't
  // written mid-keystroke, then persists and refreshes the day-strip totals.
  scheduleAutoSave() {
    this.showSaveStatus('saving');
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.persistDay(), 700);
  },

  // Persists immediately, bypassing the debounce — used whenever the
  // selected date/site set is about to change so nothing typed is lost.
  flushAutoSave() {
    if (!this.saveTimer) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.persistDay();
  },

  persistDay() {
    const dateISO = this.selectedDate;
    const container = document.getElementById('manualSitesContainer');
    const readSection = (section) => {
      const lineItems = [];
      section.querySelectorAll('.exam-grid-row').forEach(row => {
        const count = parseInt(row.querySelector('.exam-grid-count').value, 10);
        if (count > 0) {
          const rate = parseFloat(row.dataset.rate);
          lineItems.push({ examType: row.dataset.exam, count, rate, amount: rate * count });
        }
      });
      return lineItems;
    };

    // Grouped sites: clear every alternate name the group could have been
    // saved under (see renderGroupSection) before writing the currently
    // displayed mode's entries, so toggling collapsed/expanded can't double-count.
    container.querySelectorAll('.group-section').forEach(groupEl => {
      const altNames = JSON.parse(decodeURIComponent(groupEl.dataset.altNames));
      const sections = [...groupEl.querySelectorAll('.site-section')].map(section => ({
        siteName: section.dataset.siteName,
        lineItems: readSection(section)
      }));
      Store.replaceDayEntries(dateISO, altNames, sections);
    });

    // Single-site groups and rate-override sites — no alternate name to worry about.
    container.querySelectorAll(':scope > .site-section').forEach(section => {
      Store.setDayForSite(dateISO, section.dataset.siteName, readSection(section));
    });

    // Editing the itemized grid supersedes any quick total logged for this
    // day (see logQuickTotalBtn's handler for the reverse direction) so the
    // two can't both count toward the day's total.
    Store.setDayForSite(dateISO, 'Quick total', []);

    Calendar.render();
    this.renderDateStrip();
    this.showSaveStatus('saved');
  },

  showSaveStatus(state) {
    const el = document.getElementById('manualSaveStatus');
    if (!el) return;
    clearTimeout(this.statusTimer);
    if (state === 'saving') {
      el.textContent = 'Saving…';
    } else {
      el.textContent = 'Saved ✓';
      this.statusTimer = setTimeout(() => { el.textContent = ''; }, 1500);
    }
  },

  refreshSiteOptions() {
    this.renderGrid();
  },

  refreshDateStrip() {
    const { start, end } = currentPeriodBounds();
    if (!this.viewingPast && (this.selectedDate < start || this.selectedDate > end)) {
      this.selectedDate = todayISO();
    }
    this.renderDateStrip();
    this.renderGrid();
  }
};

// Drops a trailing parenthetical (e.g. "Mountain Home (Knoxville)" ->
// "Mountain Home") for the section titles in the Add manually grid, which
// are tight on horizontal space — the full name (with its city aka) is
// still used everywhere the site is saved, matched, or listed in Settings.
function shortSiteName(name) {
  return name.replace(/\s*\([^)]*\)\s*$/, '');
}
