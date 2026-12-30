// Settings tab: pay period, year, goals, vacation, sites, rate groups.
const Settings = {
  init() {
    const settings = Store.getSettings();

    const profileNameInput = document.getElementById('profileNameInput');
    profileNameInput.value = settings.displayName || '';
    profileNameInput.addEventListener('change', () => {
      Store.updateSettings({ displayName: profileNameInput.value.trim() });
      this.renderProfileHeader();
    });
    this.renderProfileHeader();

    if (Auth.enabled) {
      document.getElementById('accountCard').style.display = '';
      document.getElementById('accountEmail').textContent = Auth.currentUser?.email || '';
      document.getElementById('logoutBtn').addEventListener('click', () => {
        Auth.signOut();
      });
    }

    const periodType = document.getElementById('periodType');
    periodType.value = settings.periodType;
    periodType.addEventListener('change', () => {
      Store.updateSettings({ periodType: periodType.value });
      Calendar.render();
      ManualEntry.refreshDateStrip();
    });

    const periodAnchor = document.getElementById('periodAnchor');
    periodAnchor.value = settings.periodAnchor;
    periodAnchor.addEventListener('change', () => {
      Store.updateSettings({ periodAnchor: periodAnchor.value });
      Calendar.render();
      ManualEntry.refreshDateStrip();
    });

    // Year type (pay-period year with optional first/last day vs calendar) — see yearBounds().
    const yearMode = document.getElementById('yearMode');
    const yearStartInput = document.getElementById('yearStartInput');
    const yearEndInput = document.getElementById('yearEndInput');
    yearMode.value = settings.yearMode || 'custom';
    yearStartInput.value = settings.yearStart || '';
    yearEndInput.value = settings.yearEnd || '';
    const refreshYearUI = () => {
      document.getElementById('customYearFields').style.display =
        yearMode.value === 'calendar' ? 'none' : '';
      const { start, end } = yearBounds();
      document.getElementById('yearRangeNote').textContent =
        `Current year: ${fmtDateHuman(start, true)} – ${fmtDateHuman(end, true)}.`;
    };
    const saveYear = () => {
      Store.updateSettings({
        yearMode: yearMode.value,
        yearStart: yearStartInput.value || '',
        yearEnd: yearEndInput.value || ''
      });
      refreshYearUI();
      Calendar.render();
    };
    yearMode.addEventListener('change', saveYear);
    yearStartInput.addEventListener('change', saveYear);
    yearEndInput.addEventListener('change', saveYear);
    refreshYearUI();

    const takeHomePercentInput = document.getElementById('takeHomePercentInput');
    takeHomePercentInput.value = settings.takeHomePercent || '';
    takeHomePercentInput.addEventListener('change', () => {
      const pct = Math.min(100, Math.max(0, parseFloat(takeHomePercentInput.value) || 0));
      takeHomePercentInput.value = pct || '';
      Store.updateSettings({ takeHomePercent: pct });
      Calendar.render();
    });

    // The baseline amount and the date it's accurate "as of" are edited
    // independently now — auto-stamping the date to today (whenever the
    // amount was edited) was wrong whenever someone updates this a few days
    // after the period actually ended (e.g. on payday rather than the
    // period's end date), which created a gap of unaccounted-for entries
    // between the true period-end date and whenever the field got updated.
    const ytdBaselineInput = document.getElementById('ytdBaselineInput');
    const ytdBaselineDateInput = document.getElementById('ytdBaselineDateInput');
    ytdBaselineInput.value = settings.ytdBaseline || '';
    ytdBaselineDateInput.value = settings.ytdBaselineDate || '';

    // Entering a new year-to-date figure (read off a paystub) guesses its
    // "as of" date: the last day of the most recent pay period that has
    // already been paid (payday = the Friday after the period ends, or the Thursday when that Friday is a holiday). It can
    // still be changed by hand afterwards.
    const ytdAsOfNote = document.getElementById('ytdAsOfNote');
    ytdBaselineInput.addEventListener('change', () => {
      const paid = lastPaidPeriod();
      Store.updateSettings({
        ytdBaseline: parseFloat(ytdBaselineInput.value) || 0,
        ytdBaselineDate: paid.end
      });
      ytdBaselineDateInput.value = paid.end;
      ytdAsOfNote.textContent = `As-of date set to ${fmtDateHuman(paid.end, true)}.`;
      Calendar.render();
    });
    ytdBaselineDateInput.addEventListener('change', () => {
      Store.updateSettings({ ytdBaselineDate: ytdBaselineDateInput.value || yesterdayISO() });
      ytdAsOfNote.textContent = '';
      Calendar.render();
    });

    document.getElementById('addVacationBtn').addEventListener('click', () => this.addVacation());
    this.renderVacations();
    const holidays = document.getElementById('skipHolidaysToggle');
    holidays.checked = Store.getSettings().skipHolidays !== false;
    holidays.addEventListener('change', () => {
      Store.updateSettings({ skipHolidays: holidays.checked });
      this.refreshAutoGoalUI();
      Calendar.render();
    });

    this.wireGoalInput(1, settings);
    this.wireGoalInput(2, settings);
    this.wireAutoGoal();
    const dayEndHour = document.getElementById('dayEndHour');
    dayEndHour.value = String(Dashboard.dayEndHour());
    dayEndHour.addEventListener('change', () => {
      Store.updateSettings({ dayEndHour: Number(dayEndHour.value) || 18 });
      Calendar.render();
      if (typeof Stats !== 'undefined') Stats.render();
    });
    const dailyGoal = document.getElementById('dailyGoal');
    const savedDaily = Number(Store.getSettings().dailyGoal) || 0;
    dailyGoal.value = savedDaily > 0 ? savedDaily : '';
    dailyGoal.addEventListener('change', () => this.setDailyGoal(dailyGoal.value));
    document.getElementById('previewConfettiBtn').addEventListener('click', () => Celebrate.play('payPeriod'));
    document.getElementById('previewFireworksBtn').addEventListener('click', () => Celebrate.play('year'));

    const hideAmountsToggle = document.getElementById('hideAmountsToggle');
    hideAmountsToggle.checked = !!settings.hideDollarAmounts;
    hideAmountsToggle.addEventListener('change', () => {
      Store.updateSettings({ hideDollarAmounts: hideAmountsToggle.checked });
      applyHideAmounts();
    });

    document.getElementById('addSiteBtn').addEventListener('click', () => this.addSite());
    document.getElementById('addRateGroupBtn').addEventListener('click', () => this.addRateGroup());

    this.renderSites();
    this.renderRateGroups();
    this.renderExamLabels();
  },

  renderProfileHeader() {
    const name = Store.getSettings().displayName;
    const header = document.getElementById('profileHeader');
    header.textContent = name ? `Hi, ${name}` : '';
    header.style.display = name ? '' : 'none';
  },

  // Vacation ranges (Settings > Vacation): left out of every goal's pace.
  renderVacations() {
    const list = document.getElementById('vacationList');
    const vacations = [...(Store.getSettings().vacations || [])].sort((a, b) => a.start.localeCompare(b.start));
    list.innerHTML = vacations.map(v => {
      const days = calendarDaysBetween(parseISO(v.start), parseISO(v.end)) + 1;
      const length = v.half ? '\u00bd day' : `${days} ${days === 1 ? 'day' : 'days'}`;
      const fmt = (iso) => parseISO(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      const range = v.start === v.end ? fmt(v.start) : `${fmt(v.start)} – ${fmt(v.end)}`;
      return `
        <div class="vacation-row" data-start="${v.start}" data-end="${v.end}">
          <div>
            <div class="vacation-range">${escapeHtml(range)}</div>
            <div class="vacation-days muted">${length}</div>
          </div>
          <button type="button" class="icon-btn vacation-remove" aria-label="Remove this vacation">&times;</button>
        </div>`;
    }).join('');
    list.querySelectorAll('.vacation-remove').forEach(btn => {
      btn.addEventListener('click', () => {
        const row = btn.closest('.vacation-row');
        const remaining = (Store.getSettings().vacations || [])
          .filter(v => !(v.start === row.dataset.start && v.end === row.dataset.end));
        Store.updateSettings({ vacations: remaining });
        this.renderVacations();
        Calendar.render();
      });
    });
  },

  addVacation() {
    const startInput = document.getElementById('vacationStartInput');
    const endInput = document.getElementById('vacationEndInput');
    const errorEl = document.getElementById('vacationError');
    const start = startInput.value;
    const end = endInput.value || start; // a single day if no last day
    errorEl.style.display = 'none';
    if (!start) {
      errorEl.textContent = 'Pick the first day of your vacation.';
      errorEl.style.display = '';
      return;
    }
    if (end < start) {
      errorEl.textContent = 'The last day can\'t be before the first day.';
      errorEl.style.display = '';
      return;
    }
    // A full range takes over any half days inside it.
    const vacations = (Store.getSettings().vacations || [])
      .filter(v => !(v.half && v.start >= start && v.start <= end));
    if (!vacations.some(v => v.start === start && v.end === end)) vacations.push({ start, end });
    Store.updateSettings({ vacations });
    startInput.value = '';
    endInput.value = '';
    this.renderVacations();
    Calendar.render();
  },

  // The Pay period goal and Daily goal switches (+ buffer and days off for the
  // automatic goals). On with no amount typed = automatic; a typed amount
  // replaces it until it is deleted; off = hidden.
  wireAutoGoal() {
    const toggle = document.getElementById('autoGoalToggle');
    const dailyToggle = document.getElementById('dailyGoalToggle');
    const buffer = document.getElementById('autoGoalBuffer');
    const settings = Store.getSettings();
    toggle.checked = settings.payPeriodGoalOn !== false;
    dailyToggle.checked = settings.dailyGoalOn !== false;
    buffer.value = String(settings.autoGoalBuffer || 0);

    toggle.addEventListener('change', () => this.setPayPeriodOn(toggle.checked));
    dailyToggle.addEventListener('change', () => this.setDailyOn(dailyToggle.checked));
    buffer.addEventListener('change', () => this.setAutoBuffer(buffer.value));
    const off = document.getElementById('plannedOffDays');
    off.value = this.plannedOffDays() || '';
    off.addEventListener('change', () => this.setPlannedOffDays(off.value));
    this.refreshAutoGoalUI();
  },

  // The setters below are shared by this page and the hub's quick settings
  // (Dashboard), so both always change the same saved values.
  setPayPeriodOn(on) {
    Store.updateSettings({ payPeriodGoalOn: !!on });
    this.syncGoalControls();
    Calendar.render();
    ManualEntry.renderDateStrip();
  },

  setDailyOn(on) {
    Store.updateSettings({ dailyGoalOn: !!on });
    this.syncGoalControls();
    Calendar.render();
    ManualEntry.renderDateStrip();
  },

  setAutoBuffer(value) {
    Store.updateSettings({ autoGoalBuffer: Number(value) || 0 });
    this.syncGoalControls();
    Calendar.render();
  },

  // Days off still to come this year that are not logged as vacation (0 = none, or set for another year).
  plannedOffDays() {
    const po = Store.getSettings().plannedOff;
    return po && po.year === yearBounds().start && po.days > 0 ? po.days : 0;
  },

  setPlannedOffDays(value) {
    const days = Math.min(366, Math.max(0, Math.round(parseFloat(value) || 0)));
    Store.updateSettings({ plannedOff: days ? { days, year: yearBounds().start } : null });
    this.syncGoalControls();
    Calendar.render();
    ManualEntry.renderDateStrip();
  },

  // The amount of the goal of this type ('year' or 'payPeriod'), 0 if none is set.
  goalAmount(type) {
    const g = (Store.getSettings().goals || []).find(x => x.type === type);
    return g ? Number(g.amount) || 0 : 0;
  },

  // Whether a goal of this type can be set: it already has a slot, or one is free.
  canSetGoal(type) {
    const goals = Store.getSettings().goals || [];
    return goals.some(g => g.type === type) || goals.length < 2 || goals.some(g => !g.type);
  },

  // Sets the goal of this type (from the hub's quick settings), taking the first
  // free goal slot if it has none yet; an empty amount frees the slot again.
  // Returns false when both slots are used by other goals.
  setGoalAmount(type, value) {
    const amount = Math.max(0, Math.round((parseFloat(value) || 0) * 100) / 100);
    const goals = [0, 1].map(i => ({ type: '', amount: 0, ...((Store.getSettings().goals || [])[i] || {}) }));
    let idx = goals.findIndex(g => g.type === type);
    if (idx < 0) idx = goals.findIndex(g => !g.type);
    if (idx < 0) return false;
    goals[idx] = amount > 0 ? { type, amount } : { type: '', amount: 0 };
    Store.updateSettings({ goals });
    this.syncGoalControls();
    Calendar.render();
    ManualEntry.renderDateStrip();
    return true;
  },

  setDailyGoal(value) {
    Store.updateSettings({ dailyGoal: Math.max(0, parseFloat(value) || 0) });
    this.syncGoalControls();
    Calendar.render();
    ManualEntry.renderDateStrip();
  },

  // Puts the saved goal values back into this page's controls (after a change
  // made from the hub's quick settings).
  syncGoalControls() {
    const settings = Store.getSettings();
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    const toggle = document.getElementById('autoGoalToggle');
    if (toggle) toggle.checked = settings.payPeriodGoalOn !== false;
    const dailyToggle = document.getElementById('dailyGoalToggle');
    if (dailyToggle) dailyToggle.checked = settings.dailyGoalOn !== false;
    set('autoGoalBuffer', String(settings.autoGoalBuffer || 0));
    set('plannedOffDays', this.plannedOffDays() || '');
    const daily = Number(settings.dailyGoal) || 0;
    set('dailyGoal', daily > 0 ? daily : '');
    [1, 2].forEach(n => {
      const g = (settings.goals || [])[n - 1] || { type: '', amount: 0 };
      set(`goal${n}Type`, g.type || '');
      set(`goal${n}Amount`, g.amount || '');
    });
    this.refreshAutoGoalUI();
  },

  refreshAutoGoalUI() {
    const settings = Store.getSettings();
    const mode = Dashboard.ppMode();
    const goals = settings.goals || [];
    document.getElementById('autoGoalOptions').style.display = Dashboard.autoInUse() ? '' : 'none';

    // A Pay period slot left blank means "automatic" while its switch is on.
    [1, 2].forEach(n => {
      const isPeriod = (goals[n - 1] || {}).type === 'payPeriod';
      const input = document.getElementById(`goal${n}Amount`);
      input.placeholder = isPeriod && mode !== 'off' ? 'Auto' : '';
    });
    const daily = document.getElementById('dailyGoal');
    if (daily) daily.disabled = settings.dailyGoalOn === false;

    document.getElementById('autoGoalNote').textContent = this.autoGoalNoteText();
  },

  // The line under the automatic-goal switch ('' while it's off). Also used by
  // the hub's quick settings.
  autoGoalNoteText() {
    if (!Dashboard.autoInUse()) return '';
    const settings = Store.getSettings();
    const hasYear = (settings.goals || []).some(g => g.type === 'year' && g.amount > 0);
    if (!hasYear) return 'Set a Year goal first \u2014 the automatic goals are worked out from it.';
    if (Dashboard.ppMode() !== 'auto') return '';
    const info = Dashboard.autoPayPeriodInfo();
    const amount = info ? info.amount : null;
    const capped = info && amount > 0 && info.buffer === 0 && (Number(settings.autoGoalBuffer) || 0) > 0;
    return amount === 0
      ? 'Nothing needed this pay period \u2014 your Year goal is already covered.'
      : `This pay period's goal: ${fmtMoney(amount)}.` +
        (info && info.offDays ? ` Counts ${info.offDays} expected ${info.offDays === 1 ? 'day' : 'days'} off still to come.` : '') +
        (capped ? ' (No buffer: this is exactly what finishes your Year goal.)' : '');
  },

  // Goal slots are a fixed 2-element array (Settings > Goals); slotNum is 1 or 2.
  wireGoalInput(slotNum, settings) {
    const idx = slotNum - 1;
    const goal = (settings.goals && settings.goals[idx]) || { type: '', amount: 0 };
    const typeSel = document.getElementById(`goal${slotNum}Type`);
    const amountInput = document.getElementById(`goal${slotNum}Amount`);
    typeSel.value = goal.type || '';
    amountInput.value = goal.amount || '';

    const save = () => {
      const goals = [...(Store.getSettings().goals || [{ type: '', amount: 0 }, { type: '', amount: 0 }])];
      goals[idx] = { type: typeSel.value, amount: parseFloat(amountInput.value) || 0 };
      Store.updateSettings({ goals });
      Calendar.render();
    };
    typeSel.addEventListener('change', () => { save(); this.refreshAutoGoalUI(); });
    amountInput.addEventListener('change', () => { save(); this.refreshAutoGoalUI(); });
  },

  expandedOverrides: new Set(),

  renderSites() {
    const list = document.getElementById('sitesList');
    const sites = Store.getSites();
    const groupOptions = Object.entries(Store.data.rateGroups)
      .map(([id, g]) => `<option value="${id}">${escapeHtml(g.name)}</option>`).join('');

    list.innerHTML = sites.map(site => {
      const isActive = site.active !== false;
      const hasOverrides = Store.siteHasOverrides(site.id);
      const expanded = this.expandedOverrides.has(site.id);
      return `
      <div class="site-block" data-id="${site.id}">
        <div class="settings-row site-row ${isActive ? '' : 'site-inactive'}">
          <input type="text" class="site-name" value="${escapeHtml(site.name)}" />
          <select class="site-group">${groupOptions}</select>
          <label class="toggle-switch" title="${isActive ? 'On — shown in Log a day' : 'Off — hidden from Log a day'}">
            <input type="checkbox" class="site-active-toggle" ${isActive ? 'checked' : ''} />
            <span class="toggle-slider"></span>
          </label>
          <button class="icon-btn remove-site" aria-label="Remove site">&times;</button>
        </div>
        <button type="button" class="link-btn site-override-toggle">${hasOverrides ? 'Custom rates ▾' : 'Customize rates ▾'}</button>
        ${expanded ? this.renderOverridePanel(site) : ''}
      </div>
    `;
    }).join('');

    list.querySelectorAll('.site-block').forEach(block => {
      const id = block.dataset.id;
      block.querySelector('.site-group').value = Store.getSite(id).rateGroupId;

      block.querySelector('.site-name').addEventListener('change', (e) => {
        Store.updateSite(id, { name: e.target.value.trim() || 'Unnamed site' });
        Calendar.render();
        ManualEntry.refreshSiteOptions();
      });
      block.querySelector('.site-group').addEventListener('change', (e) => {
        Store.updateSite(id, { rateGroupId: e.target.value });
        ManualEntry.refreshSiteOptions();
      });
      block.querySelector('.site-active-toggle').addEventListener('change', (e) => {
        Store.updateSite(id, { active: e.target.checked });
        block.querySelector('.site-row').classList.toggle('site-inactive', !e.target.checked);
        ManualEntry.refreshSiteOptions();
      });
      block.querySelector('.remove-site').addEventListener('click', () => {
        if (confirm(`Remove "${Store.getSite(id).name}"? Past entries keep their recorded amounts.`)) {
          Store.removeSite(id);
          this.renderSites();
          ManualEntry.refreshSiteOptions();
        }
      });
      block.querySelector('.site-override-toggle').addEventListener('click', () => {
        if (this.expandedOverrides.has(id)) this.expandedOverrides.delete(id);
        else this.expandedOverrides.add(id);
        this.renderSites();
      });

      block.querySelectorAll('.override-rate').forEach(input => {
        const examType = input.closest('.override-row').dataset.exam;
        input.addEventListener('change', () => {
          const site = Store.getSite(id);
          const val = parseFloat(input.value);
          if (isNaN(val)) return;
          const groupRate = Store.groupRateFor(site.rateGroupId, examType);
          if (val === groupRate) {
            Store.clearSiteRateOverride(id, examType);
          } else {
            Store.setSiteRateOverride(id, examType, val);
          }
          this.renderSites();
          ManualEntry.refreshSiteOptions();
        });
      });

      block.querySelectorAll('.reset-override').forEach(btn => {
        const examType = btn.closest('.override-row').dataset.exam;
        btn.addEventListener('click', () => {
          Store.clearSiteRateOverride(id, examType);
          this.renderSites();
          ManualEntry.refreshSiteOptions();
        });
      });
    });
  },

  renderOverridePanel(site) {
    const group = Store.getRateGroup(site.rateGroupId);
    const examTypes = group ? Store.orderedExamTypes(site.rateGroupId) : [];
    if (!examTypes.length) {
      return '<div class="override-panel"><p class="muted">This site\'s rate group has no exam types yet.</p></div>';
    }
    const rows = examTypes.map(examType => {
      const groupRate = Store.groupRateFor(site.rateGroupId, examType);
      const effectiveRate = Store.rateFor(site.id, examType);
      const hasOverride = site.rateOverrides && examType in site.rateOverrides;
      return `
        <div class="override-row" data-exam="${escapeHtml(examType)}">
          <span class="exam-name">${escapeHtml(examType)}</span>
          <span class="override-default muted">default ${fmtMoney(groupRate)}</span>
          <input type="number" class="override-rate" min="0" step="0.01" value="${effectiveRate}" />
          ${hasOverride ? '<button type="button" class="link-btn reset-override">Reset</button>' : '<span></span>'}
        </div>
      `;
    }).join('');
    return `<div class="override-panel">${rows}</div>`;
  },

  addSite() {
    const firstGroupId = Object.keys(Store.data.rateGroups)[0];
    Store.addSite('New Site', firstGroupId);
    this.renderSites();
    ManualEntry.refreshSiteOptions();
  },

  renderRateGroups() {
    const list = document.getElementById('rateGroupsList');
    const groups = Store.data.rateGroups;

    list.innerHTML = Object.entries(groups).map(([groupId, group]) => {
      const examOrder = Store.orderedExamTypes(groupId);
      const rateRows = examOrder.map((examType, idx) => {
        const rate = group.rates[examType];
        const canMoveUp = idx > 0 && isCTExamType(examOrder[idx - 1]) === isCTExamType(examType);
        const canMoveDown = idx < examOrder.length - 1 && isCTExamType(examOrder[idx + 1]) === isCTExamType(examType);
        return `
        <div class="rate-row" data-exam="${escapeHtml(examType)}">
          <div class="reorder-btns">
            <button type="button" class="icon-btn move-exam-up" aria-label="Move up" ${canMoveUp ? '' : 'disabled'}>&uarr;</button>
            <button type="button" class="icon-btn move-exam-down" aria-label="Move down" ${canMoveDown ? '' : 'disabled'}>&darr;</button>
          </div>
          <span class="exam-name">${escapeHtml(examType)}</span>
          <input type="number" class="rate-value" min="0" step="0.01" value="${rate}" />
          <button class="icon-btn remove-exam" aria-label="Remove exam type">&times;</button>
        </div>
      `;
      }).join('');

      const sitesUsingGroup = Store.getSites().filter(s => s.rateGroupId === groupId);
      const sitesLine = sitesUsingGroup.length
        ? `Used by: ${sitesUsingGroup.map(s => escapeHtml(s.name)).join(', ')}`
        : 'Not used by any site yet.';

      return `
        <div class="rate-group-card" data-group="${groupId}">
          <div class="rate-group-header">
            <input type="text" class="group-name" value="${escapeHtml(group.name)}" />
            <button class="icon-btn remove-group" aria-label="Remove rate group">&times;</button>
          </div>
          <p class="rate-group-sites muted">${sitesLine}</p>
          <div class="rate-list">${rateRows}</div>
          <div class="add-exam-row">
            <input type="text" class="new-exam-name" placeholder="Exam type (e.g. CT)" />
            <input type="number" class="new-exam-rate" placeholder="Rate" min="0" step="0.01" />
            <button class="secondary-btn add-exam-btn">+ Add</button>
          </div>
        </div>
      `;
    }).join('');

    list.querySelectorAll('.rate-group-card').forEach(card => {
      const groupId = card.dataset.group;

      card.querySelector('.group-name').addEventListener('change', (e) => {
        Store.updateRateGroupName(groupId, e.target.value.trim() || 'Unnamed group');
        this.renderSites();
      });

      card.querySelector('.remove-group').addEventListener('click', () => {
        if (Store.getSites().some(s => s.rateGroupId === groupId)) {
          alert('Reassign or remove the sites using this rate group first.');
          return;
        }
        if (confirm(`Remove rate group "${Store.getRateGroup(groupId).name}"?`)) {
          Store.removeRateGroup(groupId);
          this.renderRateGroups();
        }
      });

      card.querySelectorAll('.rate-row').forEach(row => {
        const examType = row.dataset.exam;
        row.querySelector('.rate-value').addEventListener('change', (e) => {
          Store.setRate(groupId, examType, parseFloat(e.target.value) || 0);
          ManualEntry.refreshSiteOptions();
        });
        row.querySelector('.remove-exam').addEventListener('click', () => {
          Store.removeExamType(groupId, examType);
          this.renderRateGroups();
          this.renderExamLabels();
          ManualEntry.refreshSiteOptions();
        });
        row.querySelector('.move-exam-up').addEventListener('click', () => {
          Store.reorderExamType(groupId, examType, 'up');
          this.renderRateGroups();
          ManualEntry.refreshSiteOptions();
        });
        row.querySelector('.move-exam-down').addEventListener('click', () => {
          Store.reorderExamType(groupId, examType, 'down');
          this.renderRateGroups();
          ManualEntry.refreshSiteOptions();
        });
      });

      card.querySelector('.add-exam-btn').addEventListener('click', () => {
        const nameInput = card.querySelector('.new-exam-name');
        const rateInput = card.querySelector('.new-exam-rate');
        const name = nameInput.value.trim();
        const rate = parseFloat(rateInput.value);
        if (!name || isNaN(rate)) return;
        Store.setRate(groupId, name, rate);
        this.renderRateGroups();
        this.renderExamLabels();
        ManualEntry.refreshSiteOptions();
      });
    });
  },

  addRateGroup() {
    const name = prompt('Name for the new rate group:', 'New Rate Group');
    if (!name) return;
    Store.addRateGroup(name.trim());
    this.renderRateGroups();
  },

  renderExamLabels() {
    const list = document.getElementById('examLabelsList');
    const types = Store.allKnownExamTypes().sort();

    list.innerHTML = types.map(examType => `
      <div class="settings-row exam-label-row" data-exam="${escapeHtml(examType)}">
        <span class="exam-name">${escapeHtml(examType)}</span>
        <input type="text" class="exam-label-input" placeholder="e.g. Low-dose CT" value="${escapeHtml(Store.getExamLabel(examType))}" />
      </div>
    `).join('');

    list.querySelectorAll('.exam-label-row').forEach(row => {
      const examType = row.dataset.exam;
      row.querySelector('.exam-label-input').addEventListener('change', (e) => {
        Store.setExamLabel(examType, e.target.value.trim());
      });
    });
  }
};
