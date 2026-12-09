// Voice capture + Claude API parsing + review-before-commit UI.
//
// Note: only Chromium-based browsers (Chrome, Edge) implement the Web Speech
// API's SpeechRecognition interface. Safari does not, so the mic button below
// is a bonus for Chrome/Edge users — the reliable path on a Mac is always
// macOS's own Dictation (fn fn, or Edit > Start Dictation) typed straight into
// the text box, which needs no browser support at all.
const Chat = {
  recognition: null,
  listening: false,
  wantsListening: false,
  restartAttempts: 0,

  init() {
    document.getElementById('parseBtn').addEventListener('click', () => this.parse());
    this.initMic();
  },

  initMic() {
    const micBtn = document.getElementById('micBtn');
    const statusEl = document.getElementById('micStatus');
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      micBtn.disabled = true;
      micBtn.title = 'This browser doesn’t support the mic button — use macOS Dictation instead (see tip below).';
      statusEl.textContent = 'Mic button unavailable here — use macOS Dictation instead (tip below).';
      return;
    }

    this.recognition = new SpeechRecognition();
    this.recognition.continuous = true;
    this.recognition.interimResults = true;
    this.recognition.lang = 'en-US';

    const textArea = document.getElementById('chatText');
    let finalTranscript = '';

    this.recognition.onstart = () => {
      this.listening = true;
      this.restartAttempts = 0;
      finalTranscript = textArea.value ? textArea.value + ' ' : '';
      micBtn.classList.add('recording');
      statusEl.textContent = 'Listening…';
    };

    this.recognition.onresult = (event) => {
      this.restartAttempts = 0;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalTranscript += transcript + ' ';
        } else {
          interim += transcript;
        }
      }
      textArea.value = (finalTranscript + interim).trim();
    };

    this.recognition.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'audio-capture' || event.error === 'network') {
        // Transient — onend will fire next and auto-restart if the user is still recording.
        return;
      }
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        this.wantsListening = false;
        statusEl.textContent = 'Microphone access denied — check System Settings > Privacy > Microphone.';
        return;
      }
      statusEl.textContent = `Mic error: ${event.error}`;
    };

    this.recognition.onend = () => {
      this.listening = false;
      micBtn.classList.remove('recording');

      if (this.wantsListening && this.restartAttempts < 5) {
        // Chrome silently ends recognition after a few seconds of silence even
        // with continuous=true — restart transparently so dictation doesn't
        // just stop mid-sentence while the user is still talking.
        this.restartAttempts++;
        setTimeout(() => {
          if (this.wantsListening) {
            try { this.recognition.start(); } catch (e) { /* already running */ }
          }
        }, 250);
        statusEl.textContent = 'Listening…';
      } else {
        this.wantsListening = false;
        statusEl.textContent = '';
      }
    };

    micBtn.addEventListener('click', () => {
      if (this.listening || this.wantsListening) {
        this.wantsListening = false;
        this.recognition.stop();
      } else {
        this.wantsListening = true;
        try { this.recognition.start(); } catch (e) { /* already started */ }
      }
    });
  },

  // Parses with the free, offline local parser (no network, no account).
  async parse() {
    const errorEl = document.getElementById('chatError');
    const reviewArea = document.getElementById('reviewArea');
    errorEl.textContent = '';
    reviewArea.innerHTML = '';

    const textArea = document.getElementById('chatText');
    const text = normalizeDictationText(textArea.value.trim());
    textArea.value = text;
    if (!text) {
      errorEl.textContent = 'Say or type what you did first.';
      return;
    }

    const local = LocalParser.parse(text);
    if (local.status === 'clarify') {
      this.renderClarification(local, text);
      return;
    }
    if (local.status === 'entries') {
      this.renderReview(local.entries);
      if (local.warnings && local.warnings.length) {
        errorEl.textContent = local.warnings.join(' ');
      }
      return;
    }

    // Nothing recognized locally.
    errorEl.textContent = (local.warnings && local.warnings.length)
      ? local.warnings.join(' ')
      : "Couldn't recognize that. Try rephrasing or use Add manually below.";
  },

  // Shows a yes/no-style prompt for something the local parser can't safely
  // guess (currently just fluoro rad-presence). Picking an option rewrites
  // the ambiguous phrase in place and re-parses, so the rest of the message
  // (other sites/exam types) still gets picked up normally.
  renderClarification(result, text) {
    const reviewArea = document.getElementById('reviewArea');
    reviewArea.innerHTML = `
      <div class="clarify-box">
        <p>${escapeHtml(result.question)}</p>
        <div class="clarify-choices">
          ${result.choices.map((c, i) => `<button type="button" class="secondary-btn clarify-choice" data-idx="${i}">${escapeHtml(c.label)}</button>`).join('')}
        </div>
      </div>
    `;
    reviewArea.querySelectorAll('.clarify-choice').forEach((btn, i) => {
      btn.addEventListener('click', () => {
        const newText = result.choices[i].apply(text);
        document.getElementById('chatText').value = newText;
        this.parse();
      });
    });
  },

  renderReview(entries) {
    const reviewArea = document.getElementById('reviewArea');
    if (!entries.length) {
      reviewArea.innerHTML = '<p class="muted">Nothing recognizable in that — try rephrasing.</p>';
      return;
    }

    const sites = Store.getActiveSites();

    const rowsHtml = entries.map((entry, i) => {
      const matchedSite = sites.find(s => s.name.toLowerCase() === (entry.site || '').toLowerCase());
      const siteOptions = sites.map(s =>
        `<option value="${s.id}" ${matchedSite && matchedSite.id === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`
      ).join('');
      const flagged = entry.unknownExamType || !matchedSite;

      return `
        <div class="review-row ${flagged ? 'flagged' : ''}" data-idx="${i}">
          <input type="date" class="rv-date" value="${entry.date || todayISO()}" />
          <select class="rv-site">${siteOptions}</select>
          <select class="rv-exam"></select>
          <input type="number" class="rv-count" min="1" step="1" value="${entry.count || 1}" />
          <span class="rv-amount"></span>
          <button type="button" class="icon-btn rv-remove" aria-label="Remove">&times;</button>
        </div>
      `;
    }).join('');

    reviewArea.innerHTML = `
      <div class="review-list">
        <div class="review-header">
          <span>Date</span><span>Site</span><span>Exam</span><span>Count</span><span>Amount</span><span></span>
        </div>
        ${rowsHtml}
      </div>
      <div class="review-actions">
        <button id="discardReview" class="secondary-btn">Discard</button>
        <button id="commitReview" class="primary-btn">Add to calendar</button>
      </div>
    `;

    const rows = [...reviewArea.querySelectorAll('.review-row')];
    rows.forEach((row, i) => {
      const entry = entries[i];
      const siteSel = row.querySelector('.rv-site');
      const examSel = row.querySelector('.rv-exam');
      const countInput = row.querySelector('.rv-count');
      const amountEl = row.querySelector('.rv-amount');

      const refreshExam = () => {
        populateExamTypeSelect(examSel, siteSel.value, entry.examType);
        refreshAmount();
      };
      const refreshAmount = () => {
        const rate = Store.rateFor(siteSel.value, examSel.value);
        const count = parseInt(countInput.value, 10) || 0;
        amountEl.textContent = rate != null ? fmtMoney(rate * count) : '—';
      };

      siteSel.addEventListener('change', refreshExam);
      examSel.addEventListener('change', refreshAmount);
      countInput.addEventListener('input', refreshAmount);
      refreshExam();

      row.querySelector('.rv-remove').addEventListener('click', () => {
        row.remove();
      });
    });

    document.getElementById('discardReview').addEventListener('click', () => {
      reviewArea.innerHTML = '';
    });

    document.getElementById('commitReview').addEventListener('click', () => {
      const remainingRows = [...reviewArea.querySelectorAll('.review-row')];
      let added = 0;
      for (const row of remainingRows) {
        const siteId = row.querySelector('.rv-site').value;
        const site = Store.getSite(siteId);
        const examType = row.querySelector('.rv-exam').value;
        const date = row.querySelector('.rv-date').value;
        const count = parseInt(row.querySelector('.rv-count').value, 10);
        const rate = Store.rateFor(siteId, examType);
        if (!site || !examType || !count || rate == null || !date) continue;
        Store.addEntry({ date, site: site.name, examType, count, rate, amount: rate * count });
        added++;
      }
      reviewArea.innerHTML = `<p class="muted">Added ${added} ${added === 1 ? 'entry' : 'entries'} to the calendar.</p>`;
      document.getElementById('chatText').value = '';
      Calendar.render();
    });
  }
};

// Speech-to-text (browser and macOS Dictation alike) commonly mishears
// "low dose" as similar-sounding words. Runs once, only when Parse is
// clicked — never live while text is still being typed or dictated, so it
// can't collide with an in-progress dictation session rewriting the box.
function normalizeDictationText(text) {
  return text.replace(/\b(lotto|loto|lodo|lettuce|lotus)\b/gi, (match) => {
    const isCapitalized = match[0] === match[0].toUpperCase() && match[0] !== match[0].toLowerCase();
    return isCapitalized ? 'Low dose' : 'low dose';
  });
}
