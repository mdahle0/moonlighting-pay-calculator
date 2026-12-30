// "Ask Claude": an optional chat about your own numbers.
//
// It only exists once an Anthropic API key has been saved (Settings > Ask
// Claude). The key lives in this device's localStorage, scoped to the signed-in
// account, and is never put in the synced account data. When you ask a
// question, a compact summary of your logged exams, pay periods and goals is
// sent straight from this device to Anthropic with your key; there is no other
// server in between. The chat is read-only: it can't change anything in the app.
// A small bubble appears in the bottom-left corner of the Stats tab to open it.
const Ask = {
  MODEL: 'claude-sonnet-5-5',
  MAX_KEPT: 40,        // messages remembered between visits
  MAX_SENT: 24,        // most recent messages sent with each question
  messages: null,
  busy: false,
  _wired: false,

  // ---- Key and conversation storage (this device only, per account) ----
  _scope() { return Store._userId || 'local'; },
  _keyName() { return `moonlighting.askKey.${this._scope()}`; },
  _chatName() { return `moonlighting.askChat.${this._scope()}`; },
  getKey() { try { return localStorage.getItem(this._keyName()) || ''; } catch (e) { return ''; } },
  setKey(k) { localStorage.setItem(this._keyName(), k); },
  clearKey() {
    localStorage.removeItem(this._keyName());
    this.clearChat();
  },
  loadChat() {
    try {
      const m = JSON.parse(localStorage.getItem(this._chatName()) || '[]');
      this.messages = Array.isArray(m) ? m.filter(x => x && (x.role === 'user' || x.role === 'assistant') && typeof x.text === 'string') : [];
    } catch (e) { this.messages = []; }
  },
  saveChat() {
    this.messages = this.messages.slice(-this.MAX_KEPT);
    try { localStorage.setItem(this._chatName(), JSON.stringify(this.messages)); } catch (e) { /* storage full: keep going in memory */ }
  },
  clearChat() {
    this.messages = [];
    localStorage.removeItem(this._chatName());
    this.renderLog();
  },

  // ---- Wiring ----
  init() {
    this.messages = null; // reload for whichever account just signed in
    if (!this._wired) {
      this._wired = true;
      const $ = id => document.getElementById(id);
      $('askBubble').addEventListener('click', () => this.open());
      $('askClose').addEventListener('click', () => this.close());
      $('askModal').addEventListener('click', e => { if (e.target === $('askModal')) this.close(); });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('askModal').classList.contains('open')) this.close(); });
      $('askClear').addEventListener('click', () => { if (!this.busy) this.clearChat(); });
      $('askForm').addEventListener('submit', e => { e.preventDefault(); this.send($('askInput').value); });
      $('askInput').addEventListener('keydown', e => {
        // Enter sends on a computer; on a phone it stays a new line.
        if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) {
          e.preventDefault();
          this.send($('askInput').value);
        }
      });
      $('askKeySave').addEventListener('click', () => {
        const v = $('askKeyInput').value.trim();
        if (!v) return;
        this.setKey(v);
        $('askKeyInput').value = '';
        this.refresh();
      });
      $('askKeyRemove').addEventListener('click', () => { this.clearKey(); this.refresh(); });
    }
    this.refresh();
  },

  // Called on start-up, after a tab change, and when the key changes: shows the
  // bubble only on Stats with a key saved, and keeps the Settings line current.
  refresh() {
    const has = !!this.getKey();
    const onStats = document.body.dataset.tab === 'stats';
    document.getElementById('askBubble').hidden = !(has && onStats);
    if (!(has && onStats)) this.close();
    const status = document.getElementById('askKeyStatus');
    const key = this.getKey();
    status.textContent = has
      ? `Key saved on this device (ends in ${key.slice(-4)}). The chat bubble shows on the Stats tab.`
      : 'No key saved.';
    document.getElementById('askKeyRemove').hidden = !has;
  },

  open() {
    if (this.messages === null) this.loadChat();
    document.getElementById('askModal').classList.add('open');
    this.renderLog();
    setTimeout(() => document.getElementById('askInput').focus(), 50);
  },
  close() {
    document.getElementById('askModal')?.classList.remove('open');
  },

  // ---- Rendering ----
  _html(text) {
    const esc = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return esc
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/^[ \t]*[-*] /gm, '• ')
      .replace(/\n/g, '<br>');
  },
  renderLog(pending) {
    const log = document.getElementById('askLog');
    if (!log) return;
    if (this.messages === null) this.loadChat();
    const starters = ['How does this month compare with last month?', 'Which site pays me the most per exam?', 'What was my best week this year?'];
    let html = this.messages.length || pending ? '' :
      `<p class="muted ask-empty">Ask anything about your logged numbers. For example:</p>` +
      starters.map(s => `<button type="button" class="ask-starter">${this._html(s)}</button>`).join('');
    html += this.messages.map(m => `<div class="ask-msg ask-${m.role}">${this._html(m.text)}</div>`).join('');
    if (pending) html += `<div class="ask-msg ask-assistant ask-pending">${pending}</div>`;
    log.innerHTML = html;
    log.querySelectorAll('.ask-starter').forEach(b => b.addEventListener('click', () => this.send(b.textContent)));
    log.scrollTop = log.scrollHeight;
    document.getElementById('askClear').hidden = !this.messages.length;
  },

  // ---- Asking ----
  async send(text) {
    text = String(text || '').trim();
    const key = this.getKey();
    if (!text || !key || this.busy) return;
    if (this.messages === null) this.loadChat();
    this.busy = true;
    const input = document.getElementById('askInput');
    input.value = '';
    document.getElementById('askSend').disabled = true;
    this.messages.push({ role: 'user', text });
    this.saveChat();
    this.renderLog('Thinking…');
    try {
      const reply = await this.ask(key);
      this.messages.push({ role: 'assistant', text: reply });
      this.saveChat();
      this.renderLog();
    } catch (err) {
      // Take the unanswered question back out of the history and put it in the
      // box again, so a retry doesn't leave two questions in a row.
      this.messages.pop();
      this.saveChat();
      input.value = text;
      this.renderLog();
      const log = document.getElementById('askLog');
      log.insertAdjacentHTML('beforeend', `<div class="ask-msg ask-error">${this._html(err.message || 'Something went wrong.')}</div>`);
      log.scrollTop = log.scrollHeight;
    } finally {
      this.busy = false;
      document.getElementById('askSend').disabled = false;
    }
  },

  async ask(key) {
    // The API wants the conversation to start with the user and alternate.
    let msgs = this.messages.slice(-this.MAX_SENT);
    while (msgs.length && msgs[0].role !== 'user') msgs = msgs.slice(1);
    const body = {
      model: this.MODEL,
      // Thinking tokens count against this, so leave room for them and the answer.
      max_tokens: 8000,
      // Plain questions about your numbers don't need the deepest reasoning; medium keeps the answers careful and the cost down.
      output_config: { effort: 'medium' },
      system: [{ type: 'text', text: this.systemPrompt(), cache_control: { type: 'ephemeral' } }],
      messages: msgs.map(m => ({ role: m.role, content: m.text }))
    };
    let resp;
    try {
      resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify(body)
      });
    } catch (e) {
      throw new Error('Couldn’t reach Claude. Check your connection and try again.');
    }
    if (!resp.ok) {
      let detail = '';
      try { detail = (await resp.json()).error?.message || ''; } catch (e) { /* not JSON */ }
      if (resp.status === 401 || resp.status === 403) throw new Error('Claude rejected the API key. Check it under Settings → Ask Claude.');
      if (resp.status === 429) throw new Error('Too many requests right now. Wait a moment and try again.');
      throw new Error(detail ? `Claude returned an error: ${detail}` : `Claude returned an error (${resp.status}).`);
    }
    const data = await resp.json();
    const out = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
    if (!out) {
      if (data.stop_reason === 'max_tokens') throw new Error('Claude used up its room thinking and never got to the answer. Try asking in a simpler or narrower way.');
      if (data.stop_reason === 'refusal') throw new Error('Claude declined to answer that one. Try rephrasing the question.');
      throw new Error(`Claude sent back an empty answer${data.stop_reason ? ` (${data.stop_reason})` : ''}. Try asking again.`);
    }
    return data.stop_reason === 'max_tokens' ? out + '\n\n(The answer was cut off. Ask me to continue.)' : out;
  },

  // ---- What Claude is told ----
  systemPrompt() {
    return [
      'You are a helpful assistant inside a personal pay-tracking app for a physician who moonlights and is paid per exam. You answer questions about THEIR numbers, which are below.',
      'How the app works: exams are logged by day and site. Pay periods run Sunday to Saturday, every two weeks, and are paid on the Friday after the period ends (the Thursday before when that Friday is a federal holiday, e.g. Dec 31, 2026 instead of Jan 1, 2027). All amounts are gross dollars. The app’s "year" is a pay-period year: it is named for the year its paychecks are paid in. Vacation days and federal holidays are left out of goal pace, and a half day off counts as half a working day.',
      'Rules: use only the data below and say so plainly when something isn’t in it. Do the arithmetic carefully and show the key numbers. Keep answers short and easy to read on a phone: a few sentences or a short list, with no tables and no headings. You can’t change anything in the app. Don’t give investment or tax advice beyond arithmetic on these figures.',
      '',
      'DATA (JSON):',
      JSON.stringify(this.context())
    ].join('\n');
  },

  context() {
    const r2 = n => Math.round(n * 100) / 100;
    const today = todayISO();
    const s = Store.getSettings();
    const days = {};
    const siteByMonth = {};
    const examByMonth = {};
    for (const e of Store.data.entries) {
      const d = days[e.date] || (days[e.date] = [0, 0]);
      d[0] += e.amount;
      d[1] += Number(e.count) || 1;
      const m = e.date.slice(0, 7);
      const site = e.site === 'Other' ? otherGroupLabel() : e.site;
      (siteByMonth[m] = siteByMonth[m] || {})[site] = ((siteByMonth[m] || {})[site] || 0) + e.amount;
      (examByMonth[m] = examByMonth[m] || {})[e.examType] = ((examByMonth[m] || {})[e.examType] || 0) + e.amount;
    }
    const round = o => { for (const k in o) for (const j in o[k]) o[k][j] = r2(o[k][j]); return o; };

    const periods = [];
    const firstDate = Object.keys(days).sort()[0] || '';
    try {
      Paychecks.years(false).forEach(y => {
        Paychecks.periodsThisYear(y.yb).rows.slice().reverse().forEach(p => {
          if (p.end < firstDate && p.actual == null) return; // before you started logging
          periods.push([p.start, p.end, p.payday, r2(p.gross), p.actual != null ? 'adjusted' : '', p.inProgress ? 'in progress' : ''].filter((x, i) => i < 4 || x));
        });
      });
    } catch (e) { /* leave periods out */ }

    const yb = yearBounds();
    const out = {
      today,
      currentYear: { start: yb.start, end: yb.end },
      currentPayPeriod: currentPeriodBounds(today),
      yearToDate: null,
      goals: (s.goals || []).filter(g => g.type && g.amount > 0).map(g => ({ type: g.type, amount: g.amount })),
      lastYearTotal: Number(s.previousYearTotal) || null,
      takeHomePercent: Number(s.takeHomePercent) || null,
      vacations: (s.vacations || []).map(v => v.half ? [v.start, v.end, 'half day'] : [v.start, v.end]),
      dailyTotalsAsDateTotalExams: Object.keys(days).sort().map(d => [d, r2(days[d][0]), days[d][1]]),
      monthlyBySite: round(siteByMonth),
      monthlyByExamType: round(examByMonth),
      payPeriodsAsStartEndPaydayGross: periods
    };
    try { out.yearToDate = r2(Dashboard.computeYTD()); } catch (e) { delete out.yearToDate; }
    try {
      const proj = Dashboard.projectYear();
      if (proj) out.predictedAnnualTotal = r2(proj.projected);
    } catch (e) { /* skip */ }
    return out;
  }
};
