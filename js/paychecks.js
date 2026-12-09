// Pay history tab: one row per pay period ending inside the current year
// (Settings > Year), newest first, with each period's gross pay and a running
// year total. Gross comes from the logged exams; the real paycheck can differ
// by a few dollars, so "Edit amounts" lets any row be overwritten. Overrides
// are keyed by the period's start date and shared across devices via settings
// (paycheckActuals). They only affect this tab's list and total — never the
// Calendar, Dashboard or year-to-date figures. Year to date is always the
// Settings baseline + exams logged after its as-of date (Dashboard.computeYTD),
// so it can legitimately differ from the sum of this list.
const Paychecks = {
  editing: false,

  init() {
    document.getElementById('paychecksEditBtn').addEventListener('click', () => {
      this.editing = !this.editing;
      this.render();
    });
    this.render();
  },

  // Pay periods that end within the year and have already started.
  periodsThisYear() {
    const settings = Store.getSettings();
    const actuals = settings.paycheckActuals || {};
    const todayStr = todayISO();
    const yb = yearBounds();
    const rows = [];
    for (let p = currentPeriodBounds(yb.start); p.start <= todayStr && p.start <= yb.end;
         p = currentPeriodBounds(dayAfter(p.end))) {
      if (p.end < yb.start || p.end > yb.end) continue;
      const computed = Store.entriesInRange(p.start, p.end).reduce((s, e) => s + e.amount, 0);
      const actual = actuals[p.start] != null ? Number(actuals[p.start]) : null;
      rows.push({ ...p, payday: nextFridayAfter(p.end), computed, actual,
                  gross: actual != null ? actual : computed, inProgress: p.end >= todayStr });
    }
    return { rows: rows.reverse(), yb };
  },

  render() {
    const { rows, yb } = this.periodsThisYear();
    const total = rows.reduce((s, r) => s + r.gross, 0);
    const editBtn = document.getElementById('paychecksEditBtn');
    editBtn.textContent = this.editing ? 'Done' : 'Edit amounts';
    editBtn.classList.toggle('primary-btn', this.editing);
    editBtn.classList.toggle('secondary-btn', !this.editing);

    document.getElementById('paychecksTotal').textContent = fmtMoney(total);
    document.getElementById('paychecksTotalLabel').textContent =
      `${rows.length} ${rows.length === 1 ? 'paycheck' : 'paychecks'}, gross`;
    document.getElementById('paychecksNote').textContent = this.editing
      ? 'Type the real gross from a paycheck to correct it. Typing the logged amount back clears the change.'
      : `Pay periods ending ${fmtDateHuman(yb.start, true)} – ${fmtDateHuman(yb.end, true)}, from your logged exams. Tap Edit amounts to match a real paycheck. This total can differ from Year to date, which comes from the figure in Settings plus exams logged since.`;

    const list = document.getElementById('paychecksList');
    list.innerHTML = rows.map(r => `
      <div class="paycheck-row${r.actual != null ? ' edited' : ''}" data-start="${r.start}" data-computed="${r.computed}">
        <div class="paycheck-info">
          <div class="paycheck-date">${fmtDateHuman(r.payday)}${r.inProgress ? ' <span class="muted">· so far</span>' : ''}${r.actual != null && !this.editing ? ' <span class="paycheck-tag">adjusted</span>' : ''}</div>
          <div class="muted paycheck-sub">${fmtDateHuman(r.start)} – ${fmtDateHuman(r.end)}</div>
        </div>
        ${this.editing ? `
          <div class="paycheck-edit">
            <span class="paycheck-dollar">$</span>
            <input type="number" class="paycheck-input money" step="0.01" min="0" inputmode="decimal"
                   value="${r.gross.toFixed(2)}" aria-label="Gross for the paycheck on ${fmtDateHuman(r.payday)}" />
            <button type="button" class="link-btn paycheck-reset" ${r.actual != null ? '' : 'hidden'}>Reset</button>
          </div>` : `<div class="paycheck-amt money">${fmtMoney(r.gross)}</div>`}
      </div>`).join('') || '<p class="muted">No pay periods yet this year.</p>';

    list.querySelectorAll('.paycheck-row').forEach(row => {
      const input = row.querySelector('.paycheck-input');
      if (!input) return;
      const start = row.dataset.start;
      const save = (amount) => {
        const next = { ...(Store.getSettings().paycheckActuals || {}) };
        if (amount == null) delete next[start]; else next[start] = amount;
        Store.updateSettings({ paycheckActuals: next });
        this.render();
      };
      input.addEventListener('change', () => {
        const entered = parseFloat(input.value);
        const computed = Number(row.dataset.computed);
        if (Number.isNaN(entered) || Math.abs(entered - computed) < 0.005) save(null);
        else save(Math.round(entered * 100) / 100);
      });
      row.querySelector('.paycheck-reset').addEventListener('click', () => save(null));
    });
  }
};
