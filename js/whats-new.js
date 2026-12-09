// "What's new" pop-up. Add a new entry at the TOP of RELEASES (with a new id)
// only for releases that add something people will notice — not bug fixes.
//
// A release shows itself automatically on the first 2 times the app is opened
// after it ships, unless "Don't show again" is tapped. The counts live in this
// device's localStorage (not synced), so each device sees it. A brand-new
// account with nothing logged yet skips it. The link at the top of Settings
// opens the latest release any time.
const RELEASES = [
  {
    id: '2026-12-year-update',
    title: "What's new",
    items: [
      '<b>Pay history</b> and <b>Stats</b> tabs: gross per paycheck (editable), pace, averages and breakdowns.',
      '<b>Goal bars show your pace by color</b>, with an optional automatic pay period goal based on your Year goal.',
      '<b>Pay-period year</b> is now the default: pay counts toward the year it is paid in, so the last pay period of 2026 ends 12/12 and everything after counts toward 2027. You can switch to a calendar year in Settings.',
      '<b>Vacation days</b> and <b>federal holidays</b> are left out of your pace.',
      'Take-home estimate, a year-end projection, and fireworks and confetti when you hit a goal.'
    ],
    action: { label: 'Check your year', tab: 'settings', scrollTo: 'yearCard' }
  }
];

const WhatsNew = {
  MAX_AUTO_SHOWS: 2,

  init() {
    document.getElementById('whatsNewLink')?.addEventListener('click', () => this.open(false));
    document.getElementById('whatsNewGotIt').addEventListener('click', () => this.close());
    document.getElementById('whatsNewNever').addEventListener('click', () => {
      this.save({ ...this.state(), dismissed: true });
      this.close();
    });
    document.getElementById('whatsNewAction').addEventListener('click', () => {
      const a = RELEASES[0].action;
      this.close();
      document.querySelector(`.tab-btn[data-tab="${a.tab}"]`).click();
      if (a.scrollTo) document.getElementById(a.scrollTo)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    this.maybeShow();
  },

  key() { return `whatsNew:${RELEASES[0].id}`; },
  state() {
    try { return JSON.parse(localStorage.getItem(this.key())) || { shown: 0, dismissed: false }; }
    catch (e) { return { shown: 0, dismissed: false }; }
  },
  save(s) { try { localStorage.setItem(this.key(), JSON.stringify(s)); } catch (e) { /* storage full/blocked */ } },

  maybeShow() {
    const s = this.state();
    if (s.dismissed || s.shown >= this.MAX_AUTO_SHOWS) return;
    // Nothing logged and no totals entered: a new account, not an update.
    const d = Store.data || {};
    const settings = Store.getSettings();
    if (!(d.entries || []).length && !settings.ytdBaseline && !settings.previousYearTotal) return;
    this.save({ ...s, shown: s.shown + 1 });
    this.open(true);
  },

  open(auto) {
    const r = RELEASES[0];
    document.getElementById('whatsNewTitle').textContent = r.title;
    document.getElementById('whatsNewList').innerHTML = r.items.map(i => `<li>${i}</li>`).join('');
    const action = document.getElementById('whatsNewAction');
    action.textContent = r.action ? r.action.label : '';
    action.style.display = r.action ? '' : 'none';
    // The "never again" button only matters for the automatic pop-up.
    document.getElementById('whatsNewNever').style.display = auto ? '' : 'none';
    document.getElementById('whatsNewModal').classList.add('open');
  },

  close() {
    document.getElementById('whatsNewModal').classList.remove('open');
  }
};
