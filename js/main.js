if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  });
}

// Staying current without clearing the cache. The service worker fetches the
// app's files from the network first, so closing and reopening the app always
// loads the newest release. A home-screen app can also sit open in the
// background for days, so each time it comes back to the foreground we check
// whether sw.js changed (every release changes it) and, if so, reload — unless
// something is being typed. At most one automatic reload a minute.
(function keepFresh() {
  const stamp = async () => {
    try {
      const r = await fetch('sw.js', { method: 'HEAD', cache: 'no-store' });
      return r.headers.get('etag') || r.headers.get('last-modified');
    } catch (e) { return null; }
  };
  let loadedStamp = null;
  stamp().then(s => { loadedStamp = s; });

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !loadedStamp) return;
    navigator.serviceWorker?.getRegistration().then(reg => reg && reg.update()).catch(() => {});
    const now = await stamp();
    if (!now || now === loadedStamp) return;
    const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    const last = Number(sessionStorage.getItem('lastAutoReload') || 0);
    if (Date.now() - last < 60000) return;
    sessionStorage.setItem('lastAutoReload', String(Date.now()));
    location.reload();
  });
})();

// Light/dark toggle — a device-level UI preference, stored locally rather
// than synced per-account. Applied synchronously in <head> to avoid a flash;
// this just keeps the icon and any later toggle in sync with that. Dark is
// the default regardless of OS preference unless the user has toggled to light.
function currentTheme() {
  return document.documentElement.getAttribute('data-theme') || 'dark';
}

function applyThemeIcon() {
  document.getElementById('themeToggle').textContent = currentTheme() === 'dark' ? '☀️' : '🌙';
}

document.getElementById('themeToggle').addEventListener('click', () => {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('moonlighting.theme', next);
  applyThemeIcon();
});

applyThemeIcon();

function startApp() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.body.dataset.tab = btn.dataset.tab;
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
      Ask.refresh();
      if (btn.dataset.tab === 'tracker') Tracker.openToday();
    });
  });

  Dashboard.rolloverYear();
  Calendar.init();
  Paychecks.init();
  ManualEntry.init();
  Chat.init();
  Ask.init();
  Settings.init();
  Tracker.init();
  WhatsNew.init();
}

document.addEventListener('DOMContentLoaded', async () => {
  Auth.init();

  if (!Auth.enabled) {
    document.getElementById('authModal').classList.remove('open');
    Store.load();
    startApp();
    return;
  }

  Auth.onLoggedIn = async () => {
    await Store.loadRemote(Auth.currentUser.id);
    Auth.hideGate();
    startApp();
  };

  const session = await Auth.getSession();
  if (session) {
    Auth.currentUser = session.user;
    await Auth.onLoggedIn();
  } else {
    Auth.showGate();
  }
});
