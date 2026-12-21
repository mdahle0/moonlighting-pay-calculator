// Pay history tab: one row per pay period ending inside the chosen year (this
// year by default, others from the year box; Settings > Year), newest first, with each period's gross pay and a running
// year total. Gross comes from the logged exams; the real paycheck can differ
// by a few dollars, so "Edit amounts" lets any row be overwritten. Overrides
// are keyed by the period's start date and shared across devices via settings
// (paycheckActuals). They only affect this tab's list and total — never the
// Calendar, Dashboard or year-to-date figures. Year to date is always the
// Settings baseline + exams logged after its as-of date (Dashboard.computeYTD),
// so it can legitimately differ from the sum of this list.
const Paychecks = {
  editing: false,

  // 1,234.56 style (no $), used in the edit boxes.
  fmtNum(n) {
    return Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  },
  // Reads what was typed, with or without commas or a $; NaN when it's blank.
  parseNum(text) {
    return parseFloat(String(text).replace(/[^0-9.]/g, ''));
  },
  // Tapping a box selects every digit so you can type over it; the commas come
  // back once you leave the box.
  wireMoneyInput(input) {
    input.addEventListener('focus', () => {
      const n = this.parseNum(input.value);
      if (!Number.isNaN(n)) input.value = String(Math.round(n * 100) / 100);
      setTimeout(() => { try { input.setSelectionRange(0, input.value.length); } catch (e) { input.select(); } }, 0);
    });
    input.addEventListener('blur', () => {
      const n = this.parseNum(input.value);
      input.value = Number.isNaN(n) ? '' : this.fmtNum(n);
    });
  },
  // Year (its first day) picked in the year box; blank = this year.
  year: '',

  init() {
    document.getElementById('paychecksEditBtn').addEventListener('click', () => {
      this.editing = !this.editing;
      this.render();
    });
    this.render();
  },

  // The years the year boxes (here and on Stats) offer, newest first: this year,
  // then back through the year holding the first exam logged in the app.
  // includeLast keeps last year on the list even with nothing logged, so its final
  // stub total can still be entered. Each is { yb, label }.
  years(includeLast) {
    let first = '';
    for (const e of Store.data.entries) if (!first || e.date < first) first = e.date;
    const list = [];
    let yb = yearBounds();
    for (let i = 0; i < 15; i++) {
      list.push({ yb });
      if (!(first && yb.start > first) && !(includeLast && i === 0)) break;
      yb = yearBoundsBefore(yb);
    }
    // Named by the year it ends in (a pay-period year is the year its paychecks are paid in).
    const names = list.map(y => String(y.yb.end.slice(0, 4)));
    const short = iso => parseISO(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' });
    list.forEach((y, i) => {
      y.label = (names.filter(n => n === names[i]).length > 1 ? `${short(y.yb.start)} \u2013 ${short(y.yb.end)}` : names[i]) +
        (i === 0 ? ' (this year)' : '');
    });
    return list;
  },

  // Pay periods that end within the year and have already started.
  periodsThisYear(yearB) {
    const settings = Store.getSettings();
    const actuals = settings.paycheckActuals || {};
    const todayStr = todayISO();
    const yb = yearB || yearBounds();
    const rows = [];
    for (let p = currentPeriodBounds(yb.start); p.start <= todayStr && p.start <= yb.end;
         p = currentPeriodBounds(dayAfter(p.end))) {
      if (p.end < yb.start || p.end > yb.end) continue;
      const computed = Store.entriesInRange(p.start, p.end).reduce((s, e) => s + e.amount, 0);
      const actual = actuals[p.start] != null ? Number(actuals[p.start]) : null;
      rows.push({ ...p, payday: paydayForPeriodEnd(p.end), computed, actual,
                  gross: actual != null ? actual : computed, inProgress: p.end >= todayStr });
    }
    return { rows: rows.reverse(), yb };
  },

  render() {
    const years = this.years(true);
    const sel = years.find(y => y.yb.start === this.year) || years[0];
    const { rows, yb } = this.periodsThisYear(sel.yb);
    const total = rows.reduce((s, r) => s + r.gross, 0);
    // Last year (the one just before the current one) also takes the total printed
    // on your final pay stub, which feeds the Calendar's "Last year total".
    const isLast = yb.end === dayBefore(yearBounds().start);
    const stub = Number(Store.getSettings().previousYearTotal) || 0;
    const editBtn = document.getElementById('paychecksEditBtn');
    editBtn.textContent = this.editing ? 'Done' : 'Edit amounts';
    editBtn.classList.toggle('primary-btn', this.editing);
    editBtn.classList.toggle('secondary-btn', !this.editing);

    const yearSel = document.getElementById('paychecksYear');
    yearSel.style.display = years.length > 1 ? '' : 'none';
    yearSel.innerHTML = years.map(y => `<option value="${y.yb.start}"${y === sel ? ' selected' : ''}>${y.label}</option>`).join('');
    yearSel.onchange = () => { this.year = yearSel.value; this.render(); };

    document.getElementById('paychecksTotal').textContent = fmtMoney(total);
    document.getElementById('paychecksTotalLabel').textContent =
      `${rows.length} ${rows.length === 1 ? 'paycheck' : 'paychecks'}, gross`;
    const stubEl = document.getElementById('paychecksStub');
    if (isLast && stub > 0 && !this.editing) {
      const diff = Math.round((stub - total) * 100) / 100;
      stubEl.innerHTML = `Final stub total <b class="money">${fmtMoney(stub)}</b>` +
        (Math.abs(diff) >= 0.005 ? ` <span class="${diff > 0 ? 'ahead' : 'behind'}">(${diff > 0 ? '+' : '\u2212'}${fmtMoney(Math.abs(diff))} vs. the list)</span>` : '');
      stubEl.style.display = '';
    } else {
      stubEl.style.display = 'none';
    }
    document.getElementById('paychecksNote').textContent = this.editing
      ? (isLast ? 'Type each paycheck\u2019s real gross, and your final stub total at the top. Typing the logged amount back clears a change.'
                : 'Type the real gross from a paycheck to correct it. Typing the logged amount back clears the change.')
      : `Pay periods ending ${fmtDateHuman(yb.start, true)} \u2013 ${fmtDateHuman(yb.end, true)}, from your logged exams. Tap Edit amounts to match a real paycheck.` +
        (sel === years[0] ? ' This can differ from Year to date, which comes from the figure in Settings plus exams logged since.' : '');

    const list = document.getElementById('paychecksList');
    const finalRow = isLast && this.editing ? `
      <div class="paycheck-row paycheck-final">
        <div class="paycheck-info">
          <div class="paycheck-date">Year total</div>
          <div class="muted paycheck-sub">From your final stub</div>
        </div>
        <div class="paycheck-edit">
          <span class="paycheck-dollar">$</span>
          <input type="text" id="finalYearTotal" class="paycheck-input money" inputmode="decimal" autocomplete="off"
                 value="${stub > 0 ? this.fmtNum(stub) : ''}" placeholder="${this.fmtNum(total)}" aria-label="Final year total from your last pay stub" />
        </div>
      </div>` : '';
    list.innerHTML = finalRow + rows.map(r => `
      <div class="paycheck-row${r.actual != null ? ' edited' : ''}" data-start="${r.start}" data-computed="${r.computed}">
        <div class="paycheck-info">
          <div class="paycheck-date">${fmtDateHuman(r.payday)}${r.inProgress ? ' <span class="muted">· so far</span>' : ''}${r.actual != null && !this.editing ? ' <span class="paycheck-tag">adjusted</span>' : ''}</div>
          <div class="muted paycheck-sub">${fmtDateHuman(r.start)} – ${fmtDateHuman(r.end)}</div>
        </div>
        ${this.editing ? `
          <div class="paycheck-edit">
            <span class="paycheck-dollar">$</span>
            <input type="text" class="paycheck-input money" inputmode="decimal" autocomplete="off"
                   value="${this.fmtNum(r.gross)}" aria-label="Gross for the paycheck on ${fmtDateHuman(r.payday)}" />
            <button type="button" class="link-btn paycheck-reset" ${r.actual != null ? '' : 'hidden'}>Reset</button>
          </div>` : `<div class="paycheck-amt money">${fmtMoney(r.gross)}</div>`}
      </div>`).join('') || `<p class="muted">No pay periods ${sel === years[0] ? 'yet this year' : 'logged for this year'}.</p>`;

    const finalInput = document.getElementById('finalYearTotal');
    if (finalInput) {
      this.wireMoneyInput(finalInput);
      finalInput.addEventListener('change', () => {
        Store.updateSettings({ previousYearTotal: Math.round(Math.max(0, this.parseNum(finalInput.value) || 0) * 100) / 100 });
        Calendar.render();
      });
    }
    list.querySelectorAll('.paycheck-row:not(.paycheck-final)').forEach(row => {
      const input = row.querySelector('.paycheck-input');
      if (!input) return;
      const start = row.dataset.start;
      const save = (amount) => {
        const next = { ...(Store.getSettings().paycheckActuals || {}) };
        if (amount == null) delete next[start]; else next[start] = amount;
        Store.updateSettings({ paycheckActuals: next });
        this.render();
      };
      this.wireMoneyInput(input);
      input.addEventListener('change', () => {
        const entered = this.parseNum(input.value);
        const computed = Number(row.dataset.computed);
        if (Number.isNaN(entered) || Math.abs(entered - computed) < 0.005) save(null);
        else save(Math.round(entered * 100) / 100);
      });
      row.querySelector('.paycheck-reset').addEventListener('click', () => save(null));
    });
  }
};
