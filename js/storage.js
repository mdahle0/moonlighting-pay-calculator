// Data model + persistence (localStorage). Everything else reads/writes through Store.
const STORAGE_KEY = 'moonlighting.v1';

function defaultData() {
  return {
    rateGroups: {
      louisville: {
        name: 'Louisville',
        rates: { 'LDCT': 90, 'CT': 105, 'CTA/CT multiphase': 125, 'CT Runoff': 200, 'MR': 125, 'US': 50, 'XR': 20, 'DEXA': 30, 'Fluoro Assist': 15 }
      },
      other: {
        name: 'Memphis / Mountain Home / Lexington / Tennessee Valley',
        rates: { 'LCS': 100, 'CT': 65, 'MR': 85, 'US': 50, 'XR': 20 }
      }
    },
    sites: [
      { id: 'louisville', name: 'Louisville', rateGroupId: 'louisville' },
      { id: 'memphis', name: 'Memphis', rateGroupId: 'other' },
      { id: 'knoxville', name: 'Mountain Home (Knoxville)', rateGroupId: 'other' },
      { id: 'lexington', name: 'Lexington', rateGroupId: 'other' },
      { id: 'tennessee-valley', name: 'Tennessee Valley (Nashville)', rateGroupId: 'other' }
    ],
    entries: [],
    schemaVersion: 9,
    examLabels: {
      'LDCT': 'Low-dose CT',
      'CT Runoff': 'CT runoff (vascular)',
      'XR': 'X-ray',
      'MR': 'MRI',
      'LCS': 'Lung cancer screening / lung cancer screener',
      'US': 'Ultrasound',
      'DEXA': 'Bone density (DEXA) scan'
    },
    settings: {
      periodType: 'biweekly',
      periodAnchor: '2026-06-28',
      // Manual true-up figures (Settings > Yearly totals), for months/weeks
      // that weren't logged in the app. See Dashboard's year-to-date math.
      // ytdBaselineDate is the *last day already included* in ytdBaseline —
      // entries are summed starting the day after it, so it defaults to
      // yesterday (not today) so a fresh account's very first day of
      // logged entries still counts toward YTD from day one.
      ytdBaseline: 0,
      ytdBaselineDate: yesterdayISO(),
      previousYearTotal: 0,
      // Settings > Year: 'calendar' (Jan 1 - Dec 31) or 'custom' with its own
      // first/last day ('' = predicted from the pay schedule). See yearBounds() in calendar.js.
      yearMode: 'custom', // 'custom' = pay-period year (follows paydays); 'calendar' = Jan 1 - Dec 31
      yearStart: '',
      yearEnd: '',
      // Settings > Estimated take-home %: turns the next paycheck's gross into
      // an estimated net one (shown on the Dashboard).
      takeHomePercent: 0,
      // Real gross amounts entered over the logged ones on the Paychecks tab
      // (Edit amounts), keyed by the pay period's start date.
      paycheckActuals: {},
      // Settings > Vacation: [{ start, end }] (ISO, inclusive). Left out of every
      // goal's pace and of the year-to-date pace comparison.
      vacations: [],
      skipHolidays: true,
      // Settings > Goals: when on, the Pay period goal is computed from the Year
      // goal (what each period must earn to stay on pace), plus this % buffer.
      autoPayPeriodGoal: false, // no longer read (schema v8): see payPeriodGoalOn
      autoGoalBuffer: 0,
      // Settings > Goals: switches for the Pay period goal and the Daily goal.
      // On with no amount typed = an automatic target; a typed amount replaces
      // it until it is deleted; off = hidden entirely.
      payPeriodGoalOn: true,
      dailyGoalOn: true,
      // Settings > Goals (auto goal): days off still expected this year that
      // are NOT logged as vacation (logged vacation counts on its own). { days, year } where year is the year's first
      // day, so it stops applying once that year is over.
      plannedOff: null,
      // Settings > Goals: the hour (local time) from which today counts as a
      // finished day for pace. 24 = midnight (today never finishes early).
      dayEndHour: 18,
      // Settings > Goals: a fixed daily goal in dollars; 0 = automatic (today's share of the pay period goal).
      dailyGoal: 0,
      // Goals that have already celebrated, keyed type:period (null = not yet seeded).
      celebratedGoals: null,
      displayName: '',
      // Up to two earnings goals (Settings > Goals), shown as progress bars
      // on the Dashboard. Each: { type: '' | 'payPeriod' | 'month' | 'year', amount: number }.
      goals: [{ type: '', amount: 0 }, { type: '', amount: 0 }],
      // Collapse state for each rate group's "Edit sites individually" toggle
      // (js/manual-entry.js), keyed by group id. Missing/false = collapsed.
      expandedRateGroups: {},
      hideDollarAmounts: false
    }
  };
}

function todayISO() {
  const d = new Date();
  return isoDate(d);
}

function yesterdayISO() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return isoDate(d);
}

function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

// A few exam types are CT-based but don't have "CT" in their abbreviation
// (e.g. LCS — lung cancer screening — is performed via low-dose CT).
const CT_LIKE_EXAM_TYPES = new Set(['LCS']);

function isCTExamType(examType) {
  return /ct/i.test(examType) || CT_LIKE_EXAM_TYPES.has(examType);
}

// Stable sort: CT-related exam types (CT, LDCT, CT Runoff, etc.) always
// come before everything else, preserving relative order within each group.
function sortExamTypesGrouped(types) {
  return [...types].sort((a, b) => (isCTExamType(a) ? 0 : 1) - (isCTExamType(b) ? 0 : 1));
}

const Store = {
  data: null,
  _userId: null,
  _remoteEnabled: false,
  _syncTimer: null,

  // Local-only bootstrap: used when no Supabase session exists yet (or
  // Supabase isn't configured at all), so the app still works standalone.
  load() {
    const raw = localStorage.getItem(this._localStorageKey());
    if (raw) {
      try {
        this.data = JSON.parse(raw);
      } catch (e) {
        this.data = defaultData();
      }
    } else {
      this.data = defaultData();
    }
    this.applyMigrations();
    this._writeLocal();
    return this.data;
  },

  // Auth-backed bootstrap: hydrates this.data from the user's Supabase row
  // (creating one with defaultData() if this is their first login), then
  // enables background sync for future save() calls.
  async loadRemote(userId) {
    this._userId = userId;
    const { data: row, error } = await window.supabaseClient
      .from('user_data')
      .select('data')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) {
      console.warn('Failed to load remote data, starting from a fresh copy:', error.message);
    }
    if (row && row.data) {
      this.data = row.data;
      this.applyMigrations();
    } else {
      this.data = defaultData();
      const { error: insertError } = await window.supabaseClient
        .from('user_data')
        .insert({ user_id: userId, data: this.data });
      if (insertError) console.warn('Failed to create remote row:', insertError.message);
    }
    this._remoteEnabled = true;
    this._writeLocal();
    return this.data;
  },

  // Forward-compatibility: fills in any top-level keys added since a user's
  // data was last saved, then runs one-time schema migrations.
  applyMigrations() {
    const priorSchemaVersion = this.data.schemaVersion || 0;
    const d = defaultData();
    // The Claude API key setting was removed; drop any key saved earlier so it
    // isn't left sitting in the account's data with no way to clear it.
    if (this.data.settings && 'apiKey' in this.data.settings) delete this.data.settings.apiKey;
    for (const k of Object.keys(d)) {
      if (!(k in this.data)) this.data[k] = d[k];
    }
    // Fill in any settings keys added since a user's data was last saved.
    for (const k of Object.keys(d.settings)) {
      if (!(k in this.data.settings)) this.data.settings[k] = d.settings[k];
    }
    // One-time migration: the old placeholder "Other Sites" bucket becomes the
    // three actual sites (Memphis, Knoxville, Lexington), all on the same rate group.
    const placeholderIdx = this.data.sites.findIndex(s => s.id === 'other' && s.name === 'Other Sites');
    if (placeholderIdx !== -1) {
      this.data.sites.splice(placeholderIdx, 1,
        { id: 'memphis', name: 'Memphis', rateGroupId: 'other' },
        { id: 'knoxville', name: 'Knoxville (Mountain Home)', rateGroupId: 'other' },
        { id: 'lexington', name: 'Lexington', rateGroupId: 'other' }
      );
      if (this.data.rateGroups.other && this.data.rateGroups.other.name === 'Other Sites') {
        this.data.rateGroups.other.name = 'Memphis / Knoxville / Lexington';
      }
    }
    // One-time migration (schema v2): add Tennessee Valley to that same group.
    if (priorSchemaVersion < 2) {
      if (!this.data.sites.some(s => s.name === 'Tennessee Valley' || s.name === 'Tennessee Valley (Nashville)')) {
        this.data.sites.push({ id: 'tennessee-valley', name: 'Tennessee Valley (Nashville)', rateGroupId: 'other' });
      }
      this.data.schemaVersion = 2;
    }
    // One-time migration (schema v3): rename sites to their clearer forms.
    // Only touches names that still match the old defaults exactly, so a
    // deliberate rename by the user is left alone.
    if (priorSchemaVersion < 3) {
      const knoxville = this.data.sites.find(s => s.id === 'knoxville' && s.name === 'Knoxville (Mountain Home)');
      if (knoxville) knoxville.name = 'Mountain Home (Knoxville)';
      const tennesseeValley = this.data.sites.find(s => s.id === 'tennessee-valley' && s.name === 'Tennessee Valley');
      if (tennesseeValley) tennesseeValley.name = 'Tennessee Valley (Nashville)';
      this.data.schemaVersion = 3;
    }
    // One-time migration (schema v4): "CT (multi)" renamed to the clearer
    // "CT multiphase or CTA", with its separate aka label folded into the
    // name itself. Renames the exam type everywhere it's used as a key
    // (rate groups, per-site rate overrides, past entries) so existing data
    // keeps matching up instead of showing as an orphaned legacy code.
    if (priorSchemaVersion < 4) {
      const oldName = 'CT (multi)';
      const newName = 'CT multiphase or CTA';
      for (const group of Object.values(this.data.rateGroups)) {
        if (group.rates && oldName in group.rates) {
          group.rates[newName] = group.rates[oldName];
          delete group.rates[oldName];
        }
        if (group.examOrder) {
          group.examOrder = group.examOrder.map(t => t === oldName ? newName : t);
        }
      }
      for (const site of this.data.sites) {
        if (site.rateOverrides && oldName in site.rateOverrides) {
          site.rateOverrides[newName] = site.rateOverrides[oldName];
          delete site.rateOverrides[oldName];
        }
      }
      delete this.data.examLabels[oldName];
      for (const e of this.data.entries) {
        if (e.examType === oldName) e.examType = newName;
      }
      this.data.schemaVersion = 4;
    }
    // One-time migration (schema v5): add the new "Fluoro Assist" exam type
    // ($15/exam) to the Louisville rate group for accounts that already
    // existed before it was added to the defaults.
    if (priorSchemaVersion < 5) {
      const louisville = this.data.rateGroups.louisville;
      if (louisville && !('Fluoro Assist' in louisville.rates)) {
        louisville.rates['Fluoro Assist'] = 15;
      }
      this.data.schemaVersion = 5;
    }
    // One-time migration (schema v6): the year now defaults to the pay-period
    // year (pay counts toward the year it's paid in) instead of the calendar
    // year. Accounts that only had the old default are switched over; anyone
    // who had already typed custom dates keeps them. It can be changed back in
    // Settings > Year.
    if (priorSchemaVersion < 6) {
      const st = this.data.settings;
      if (st.yearMode !== 'custom' && !st.yearStart && !st.yearEnd) st.yearMode = 'custom';
      this.data.schemaVersion = 6;
    }
    // One-time migration (schema v7): "CT multiphase or CTA" shortened to
    // "CTA/CT multiphase" so it fits on one line in the exam grid. Renames the
    // exam type everywhere it's used as a key (like the v4 rename above),
    // keeping each rate list's order.
    if (priorSchemaVersion < 7) {
      const oldName = 'CT multiphase or CTA';
      const newName = 'CTA/CT multiphase';
      const renameKey = (obj) => {
        if (!obj || !(oldName in obj)) return obj;
        return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k === oldName ? newName : k, v]));
      };
      for (const group of Object.values(this.data.rateGroups)) {
        group.rates = renameKey(group.rates);
        if (group.examOrder) group.examOrder = group.examOrder.map(t => t === oldName ? newName : t);
      }
      for (const site of this.data.sites) {
        if (site.rateOverrides) site.rateOverrides = renameKey(site.rateOverrides);
      }
      this.data.examLabels = renameKey(this.data.examLabels);
      for (const e of this.data.entries) {
        if (e.examType === oldName) e.examType = newName;
      }
      this.data.schemaVersion = 7;
    }
    // One-time migration (schema v8): the "automatic pay period goal" switch
    // becomes a Pay period goal switch (auto when its amount is blank) plus a
    // Daily goal switch. Keep each account showing what it showed before: a
    // goal that was on stays on, one that wasn't stays off.
    if (priorSchemaVersion < 8) {
      const st = this.data.settings;
      const slot = (st.goals || []).find(g => g && g.type === 'payPeriod');
      const typed = !!slot && Number(slot.amount) > 0;
      if (st.autoPayPeriodGoal) {
        if (slot) slot.amount = 0; // the typed amount was ignored while auto was on
        st.payPeriodGoalOn = true;
      } else {
        st.payPeriodGoalOn = typed;
      }
      st.dailyGoalOn = st.payPeriodGoalOn || Number(st.dailyGoal) > 0;
      this.data.schemaVersion = 8;
    }
    // One-time repair (schema v9): the pay-period year used to end 12/12/2026,
    // so the app rolled the year over on 12/13/2026 — folding 2026 into "last
    // year" and starting a fresh baseline. But the period ending 12/26 is paid
    // Thu 12/31 (1/1 is a holiday) and belongs to 2026, so that year runs to
    // 12/26. Put the 2026 total back as the baseline (the real rollover happens
    // on 12/27 and refills "last year" correctly). Only touches data in exactly
    // the state that rollover left it in.
    if (priorSchemaVersion < 9) {
      const st = this.data.settings;
      if (st.ytdBaselineDate === '2026-12-12' && !Number(st.ytdBaseline) && Number(st.previousYearTotal) > 0) {
        st.ytdBaseline = st.previousYearTotal;
        st.previousYearTotal = 0;
        if (st.yearStart === '2026-12-13' && !st.yearEnd) st.yearStart = '';
      }
      this.data.schemaVersion = 9;
    }
  },

  save() {
    this._writeLocal();
    this._scheduleRemoteSync();
  },

  _localStorageKey() {
    return this._userId ? `${STORAGE_KEY}.${this._userId}` : STORAGE_KEY;
  },

  _writeLocal() {
    localStorage.setItem(this._localStorageKey(), JSON.stringify(this.data));
  },

  _scheduleRemoteSync() {
    if (!this._remoteEnabled) return;
    if (this._syncTimer) clearTimeout(this._syncTimer);
    this._syncTimer = setTimeout(() => this._pushToRemote(), 1000);
  },

  async _pushToRemote() {
    if (!this._remoteEnabled || !window.supabaseClient || !this._userId) return;
    try {
      const { error } = await window.supabaseClient
        .from('user_data')
        .upsert({ user_id: this._userId, data: this.data });
      if (error) console.warn('Supabase sync failed:', error.message);
    } catch (e) {
      console.warn('Supabase sync failed:', e);
    }
  },

  // Called on logout: drop in-memory/session state so the next login starts clean.
  reset() {
    if (this._syncTimer) clearTimeout(this._syncTimer);
    this._syncTimer = null;
    this._userId = null;
    this._remoteEnabled = false;
    this.data = null;
  },

  // ---- Sites & rate groups ----
  getSites() {
    return this.data.sites;
  },
  // Sites toggled off in Settings are kept (for past entries and easy
  // re-enabling) but excluded from anywhere you'd log new work.
  getActiveSites() {
    return this.data.sites.filter(s => s.active !== false);
  },
  getSite(id) {
    return this.data.sites.find(s => s.id === id);
  },
  getRateGroup(id) {
    return this.data.rateGroups[id];
  },
  // The display order for a group's exam types. Uses the group's saved
  // examOrder if it still matches the current set of rate keys exactly;
  // otherwise (never set, or an exam type was added/removed) falls back to
  // the automatic CT-grouped order. Object key order can't be trusted for
  // this — jsonb storage (Supabase) doesn't preserve JS object key order on
  // round-trip, so any persisted ordering has to live in an explicit array.
  orderedExamTypes(groupId) {
    const group = this.data.rateGroups[groupId];
    if (!group) return [];
    const currentTypes = Object.keys(group.rates);
    const order = group.examOrder;
    if (order && order.length === currentTypes.length && order.every(t => currentTypes.includes(t))) {
      return order;
    }
    return sortExamTypesGrouped(currentTypes);
  },
  examTypesForSite(siteId) {
    const site = this.getSite(siteId);
    if (!site) return [];
    const group = this.getRateGroup(site.rateGroupId);
    const groupOrder = group ? this.orderedExamTypes(site.rateGroupId) : [];
    const overrideTypes = site.rateOverrides ? Object.keys(site.rateOverrides) : [];
    const extraTypes = overrideTypes.filter(t => !groupOrder.includes(t));
    return [...groupOrder, ...sortExamTypesGrouped(extraTypes)];
  },
  // A site's own rate, if it has an override for this exam type, otherwise
  // falls back to its rate group's shared rate.
  rateFor(siteId, examType) {
    const site = this.getSite(siteId);
    if (!site) return null;
    if (site.rateOverrides && examType in site.rateOverrides) return site.rateOverrides[examType];
    const group = this.getRateGroup(site.rateGroupId);
    if (!group) return null;
    return group.rates[examType] ?? null;
  },
  groupRateFor(rateGroupId, examType) {
    const group = this.getRateGroup(rateGroupId);
    return group ? (group.rates[examType] ?? null) : null;
  },
  siteHasOverrides(siteId) {
    const site = this.getSite(siteId);
    return !!(site && site.rateOverrides && Object.keys(site.rateOverrides).length > 0);
  },
  setSiteRateOverride(siteId, examType, rate) {
    const site = this.getSite(siteId);
    if (!site) return;
    if (!site.rateOverrides) site.rateOverrides = {};
    site.rateOverrides[examType] = rate;
    this.save();
  },
  clearSiteRateOverride(siteId, examType) {
    const site = this.getSite(siteId);
    if (!site || !site.rateOverrides) return;
    delete site.rateOverrides[examType];
    this.save();
  },
  addSite(name, rateGroupId) {
    const id = uid();
    this.data.sites.push({ id, name, rateGroupId });
    this.save();
    return id;
  },
  updateSite(id, patch) {
    const site = this.getSite(id);
    if (!site) return;
    Object.assign(site, patch);
    this.save();
  },
  removeSite(id) {
    this.data.sites = this.data.sites.filter(s => s.id !== id);
    this.save();
  },
  addRateGroup(name) {
    const id = uid();
    this.data.rateGroups[id] = { name, rates: {} };
    this.save();
    return id;
  },
  updateRateGroupName(id, name) {
    if (!this.data.rateGroups[id]) return;
    this.data.rateGroups[id].name = name;
    this.save();
  },
  setRate(groupId, examType, rate) {
    const group = this.data.rateGroups[groupId];
    if (!group) return;
    group.rates[examType] = rate;
    this.save();
  },
  removeExamType(groupId, examType) {
    const group = this.data.rateGroups[groupId];
    if (!group) return;
    delete group.rates[examType];
    this.save();
  },
  // Moves an exam type up/down within its CT/non-CT group — CT-related types
  // always sort before others, so reordering is scoped within that partition.
  // Persisted as an explicit examOrder array, not object key order, since
  // jsonb storage (Supabase) doesn't preserve JS object key order.
  reorderExamType(groupId, examType, direction) {
    const group = this.data.rateGroups[groupId];
    if (!group) return;
    const order = [...this.orderedExamTypes(groupId)];
    const idx = order.indexOf(examType);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx === -1 || swapIdx < 0 || swapIdx >= order.length) return;
    if (isCTExamType(order[idx]) !== isCTExamType(order[swapIdx])) return;
    [order[idx], order[swapIdx]] = [order[swapIdx], order[idx]];
    group.examOrder = order;
    this.save();
  },
  removeRateGroup(id) {
    delete this.data.rateGroups[id];
    this.data.sites = this.data.sites.filter(s => s.rateGroupId !== id);
    this.save();
  },

  // ---- Exam type glossary (full names / synonyms, used in the UI and to help the chatbot) ----
  allKnownExamTypes() {
    const types = new Set(Object.keys(this.data.examLabels));
    for (const group of Object.values(this.data.rateGroups)) {
      for (const t of Object.keys(group.rates)) types.add(t);
    }
    return [...types];
  },
  getExamLabel(examType) {
    return this.data.examLabels[examType] || '';
  },
  setExamLabel(examType, label) {
    if (label) {
      this.data.examLabels[examType] = label;
    } else {
      delete this.data.examLabels[examType];
    }
    this.save();
  },

  // ---- Entries ----
  addEntry(entry) {
    entry.id = uid();
    this.data.entries.push(entry);
    this.save();
    return entry.id;
  },
  updateEntry(id, patch) {
    const e = this.data.entries.find(e => e.id === id);
    if (!e) return;
    Object.assign(e, patch);
    this.save();
  },
  removeEntry(id) {
    this.data.entries = this.data.entries.filter(e => e.id !== id);
    this.save();
  },
  entriesForDate(dateISO) {
    return this.data.entries.filter(e => e.date === dateISO);
  },
  entriesForDateSite(dateISO, siteName) {
    return this.data.entries.filter(e => e.date === dateISO && e.site === siteName);
  },
  setDayForSite(dateISO, siteName, lineItems) {
    this.replaceDayEntries(dateISO, [siteName], [{ siteName, lineItems }]);
  },
  // Replaces a day's entries across every possible name a group of sites
  // could have been saved under (e.g. a rate group's combined "Other" bucket
  // vs. each site's own name when expanded), so toggling between the
  // collapsed/expanded view can't leave stale entries behind under the name
  // that isn't currently displayed — which was silently double-counting the
  // day's total.
  replaceDayEntries(dateISO, clearNames, sections) {
    this.data.entries = this.data.entries.filter(e => !(e.date === dateISO && clearNames.includes(e.site)));
    for (const { siteName, lineItems } of sections) {
      for (const item of lineItems) {
        this.data.entries.push({ id: uid(), date: dateISO, site: siteName, ...item });
      }
    }
    this.save();
  },
  entriesInRange(startISO, endISO) {
    return this.data.entries.filter(e => e.date >= startISO && e.date <= endISO);
  },
  totalForDate(dateISO) {
    return this.entriesForDate(dateISO).reduce((sum, e) => sum + e.amount, 0);
  },
  // Removes every entry for a date across every site (itemized, "Other",
  // Quick total, everything) so a day can be reset in one action instead of
  // clearing each site/quick-total bucket separately.
  clearDay(dateISO) {
    this.data.entries = this.data.entries.filter(e => e.date !== dateISO);
    this.save();
  },

  // ---- Settings ----
  getSettings() {
    return this.data.settings;
  },
  updateSettings(patch) {
    Object.assign(this.data.settings, patch);
    this.save();
  }
};
