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
    id: '2026-12-daily-pace',
    title: "What's new",
    items: [
      '<b>Two daily amounts:</b> the daily bar now shows what your pay period goal needs today and what keeps your annual pace. Reach the smaller one for a green check, and the larger one to turn the bar gold.',
      '<b>Half days:</b> open a day on the Calendar tab and tick \u201cHalf day\u201d. It counts as half a working day in your goals.',
      '<b>Ahead or behind:</b> today now counts fairly. You show as ahead only once today\u2019s share is covered too, and you are never marked behind for a day you are still working.'
    ],
    action: { label: 'Open Calendar', tab: 'calendar' }
  },
  {
    id: '2026-12-payday-holiday',
    title: "What's new",
    items: [
      '<b>Holiday paydays:</b> when a payday Friday is a federal holiday, the app now moves it to the Thursday before, the way your paychecks do. That makes 2026\u2019s last paycheck Thu Dec 31 (for the period ending Dec 26), and the app shifts every later payday the same way, such as Jun 17 and Dec 30 in 2027. The Calendar, the hub, Pay history and the year all follow it.'
    ],
    action: { label: 'Open Calendar', tab: 'calendar' }
  },
  {
    id: '2026-12-ask-claude',
    title: "What's new",
    items: [
      '<b>Ask Claude (optional):</b> save an Anthropic API key under Settings \u2192 Ask Claude and a small chat bubble appears in the bottom-left corner of the Stats tab. Ask questions about your numbers and it keeps the conversation going. The key stays on this device, and your logged pay is sent to Anthropic only when you ask.',
      'The Yearly goal tracker shows how many pay periods are completed out of the total, and its footnote is gone.'
    ],
    action: { label: 'Open Settings', tab: 'settings' }
  },
  {
    id: '2026-12-period-stats',
    title: "What's new",
    items: [
      '<b>Pay periods card on Stats:</b> it now shows your best pay period of all time next to the best one this year, along with your average and lowest period for the year.',
      '<b>Pay history editing:</b> tapping an amount box selects every digit, so you can type right over it. The commas come back when you finish.',
      'The Pay period goal bar says \u201CToo early to tell\u201D only for the first two days of a pay period, then shows how far ahead or behind you are.'
    ],
    action: { label: 'Open Stats', tab: 'stats' }
  },
  {
    id: '2026-12-goal-switches',
    title: "What's new",
    items: [
      '<b>Goal switches:</b> in the hub\u2019s goal settings (the sliders button) and under Settings \u2192 Goals, the pay period goal and the daily goal each have an on/off switch. With a goal on, leave its amount blank for an automatic target, or type your own amount to replace it until you delete it. A goal switched off is hidden. The hub panel also has a box for your annual goal.',
      '<b>Stats:</b> Days worked now shows your largest day of all time, and the Yearly goal tracker shows a predicted annual total.',
      '<b>Predicted annual total</b> keeps your average per working day so far, and leaves out weekends, vacation, holidays and the working days off you have set to come. The Calendar\u2019s Year outlook uses the same figure.',
      'The \u201C\u2026\u201D after the next paycheck total at the top of the hub is now white, like the check that follows it.'
    ],
    action: { label: 'Open Stats', tab: 'stats' }
  },
  {
    id: '2026-12-stats-years',
    title: "What's new",
    items: [
      '<b>Pay per month now has a year box</b> on the Stats tab, so you can look back at earlier years, month by month. It shows the years you have logged exams for, and picks the most recent one with pay when the new year has just started.',
      '<b>Steadier automatic goals:</b> every working day (Monday to Friday, not on vacation or a holiday) now carries the same daily target. The pay period goal is that daily rate times the period\u2019s working days, so it stays about the same from period to period. It only moves, a little at a time, when you get ahead or behind.',
      '<b>Pay history has a year box</b>, so you can open last year, correct each paycheck, and type your final pay stub total at the top. It feeds the Last year total on the Calendar. That box is gone from Settings.',
      'Settings is tidier: Goals sits near the top, and Pay &amp; year and Vacation are tap-to-open like Sites &amp; rates.',
      '<b>Planned days off:</b> with the automatic pay period goal on, Settings \u2192 Goals has a "Days off still to come" box. Enter the days you expect to take that are not logged as vacation yet, and the goal spreads the rest of the year over fewer days. Vacation you log counts on its own, so do not enter it here too.',
      '<b>Quick goal settings:</b> tap the sliders button in the hub corner to turn the automatic pay period goal on or off, change its buffer, enter unlogged days off, or set a daily goal, right where you are. "All settings" takes you to the full Goals card.',
      'The payday total at the top of the hub is shorter: "\u2026" while the pay period is still adding up, and a white check once it is final.'
    ],
    action: { label: 'Open Stats', tab: 'stats' }
  },
  {
    id: '2026-12-daily-target',
    title: "What's new",
    items: [
      '<b>Daily target:</b> a new bar shows today\u2019s share of your pay period goal. It stays fixed all day while you log exams, shifts from red through orange and yellow to green as you fill it, and turns solid green with a check once you hit it. You\u2019ll find it next to your pay period total under the dates on the Log a day tab.',
      '<b>The pay period total</b> under the dates changes color if you fall behind pace, and turns solid green with a check when the goal is hit.',
      '<b>Goal bars say how you\u2019re doing</b>, like "Ahead of pace by $692 (3%)" or "Behind pace by $502 (2%)." The collapsed hub shows your next paycheck again, and the last paycheck of the year is labeled in text next to the payday date.',
      '<b>Set your own daily goal</b> under Settings \u2192 Goals (leave it blank to keep the automatic one). The new button in the hub\u2019s bottom-right corner jumps straight to your goals, and the + and \u2212 buttons on the exam rows are bigger.'
    ],
    action: { label: 'Open Log a day', tab: 'log' }
  },
  {
    id: '2026-12-pace-by-day',
    title: "What's new",
    items: [
      '<b>Goal bars now say what you need per day</b>, like "Need $805/day \u00b7 73% of usual," instead of "Behind by $X." Green is up to 90% of your usual day, yellow is about your usual day, orange is up to 20% more, and red is more than that. When only the weekend is left on a pay period or month goal, it says "Weekend only" instead of "Short by."',
      '<b>Today counts as a day you can still work until 6 PM</b>, so a half-logged day no longer makes you look behind. Pick a different time under Settings \u2192 Goals.',
      '<b>Settings is shorter</b>, with most of the explanations removed.'
    ],
    action: { label: 'Open the Calendar', tab: 'calendar' }
  },
  {
    id: '2026-12-day-editor',
    title: "What's new",
    items: [
      '<b>Tap any day on the Calendar</b> to edit it in a window with the same exam grid as Log a day, for past and future pay periods too.',
      '<b>Vacation days:</b> open any day on the Calendar tab and check "Vacation day" at the top of that day\u2019s window, or add vacation under the Settings tab. Vacation days are left out of your pace, and the day shows a \ud83e\uddf3 on the Calendar.',
      '<b>Stats tab:</b> a new <b>Pay per month</b> list and a <b>Yearly goal tracker</b> with days left, what you need per day and per pay period, your projected year-end total, and the date you hit your goal.',
      '<b>Collapsible top hub:</b> tap the payday line to shrink it. It is always open when the app starts.',
      'The light/dark button now floats in the bottom-right corner, and new versions load the next time you open the app (no cache clearing).'
    ],
    action: { label: 'Open the Calendar', tab: 'calendar' }
  },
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
      if (a.scrollTo) {
        const target = document.getElementById(a.scrollTo);
        if (target && target.closest('details')) target.closest('details').open = true;
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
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
