// Goal celebrations: fireworks when the Year goal is reached, a small burst
// of confetti for a Pay period (or Month) goal. Each goal celebrates once per
// period — which ones already have is remembered in settings.celebratedGoals
// so reloading never replays it. The first time this runs, goals that are
// already met are marked as celebrated silently.
const Celebrate = {
  running: false,

  // Called with the Dashboard's goal results on every render.
  check(goalResults) {
    const settings = Store.getSettings();
    const seeding = !settings.celebratedGoals;
    const done = { ...(settings.celebratedGoals || {}) };
    let changed = seeding;
    let show = null;

    for (const g of goalResults) {
      if (!g.met) continue;
      const key = `${g.type}:${this.periodKey(g.type)}`;
      if (done[key]) continue;
      done[key] = true;
      changed = true;
      if (!seeding && (!show || g.type === 'year')) show = g.type;
    }
    if (!changed) return;

    // Forget old periods so this doesn't grow forever.
    const keys = Object.keys(done);
    if (keys.length > 60) keys.sort().slice(0, keys.length - 60).forEach(k => delete done[k]);
    Store.updateSettings({ celebratedGoals: done });
    if (show) this.play(show);
  },

  periodKey(type) {
    if (type === 'year') return yearBounds().start;
    if (type === 'payPeriod') return currentPeriodBounds().start;
    return startOfMonthISO();
  },

  play(type) {
    if (this.running) return;
    this.running = true;
    const canvas = document.createElement('canvas');
    canvas.className = 'celebrate-canvas';
    const dpr = window.devicePixelRatio || 1;
    const w = window.innerWidth, h = window.innerHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    document.body.appendChild(canvas);

    const banner = document.createElement('div');
    banner.className = 'celebrate-banner';
    banner.textContent = type === 'year' ? 'Year goal reached!' : 'Goal reached!';
    document.body.appendChild(banner);

    const finish = () => { canvas.remove(); banner.remove(); this.running = false; };
    if (type === 'year') this.fireworks(ctx, w, h, finish);
    else this.confetti(ctx, w, h, finish);
  },

  // Rockets rise from the bottom and burst into glowing, falling sparks.
  fireworks(ctx, w, h, done) {
    const colors = ['#ff453a', '#ffd60a', '#30d158', '#0a84ff', '#bf5af2', '#ff9f0a', '#ffffff'];
    const rockets = [], sparks = [];
    const DURATION = 4800;
    const start = performance.now();
    let nextLaunch = 0, launched = 0, last = start;

    const launch = () => {
      const x = w * (0.15 + Math.random() * 0.7);
      rockets.push({ x, y: h, vy: -(h * 0.0011 + Math.random() * h * 0.0004) * 16,
                     burstAt: h * (0.15 + Math.random() * 0.3), color: colors[Math.floor(Math.random() * colors.length)] });
    };
    const burst = (r) => {
      const n = 90;
      const twoTone = colors[Math.floor(Math.random() * colors.length)];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, sp = 1.5 + Math.random() * 3.2;
        sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
                      life: 1, decay: 0.012 + Math.random() * 0.01, color: i % 3 ? r.color : twoTone });
      }
    };

    const frame = (now) => {
      const t = now - start, dt = Math.min(2, (now - last) / 16.67); last = now;
      // Fade the previous frame for trails.
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';

      if (t < DURATION - 1600 && t >= nextLaunch && launched < 9) {
        launch(); launched++;
        nextLaunch = t + 250 + Math.random() * 350;
      }
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.y += r.vy * dt; r.vy += 0.02 * dt;
        ctx.fillStyle = r.color;
        ctx.beginPath(); ctx.arc(r.x, r.y, 2.2, 0, Math.PI * 2); ctx.fill();
        if (r.y <= r.burstAt || r.vy > -1) { burst(r); rockets.splice(i, 1); }
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 0.045 * dt; s.vx *= 0.99;
        s.life -= s.decay * dt;
        if (s.life <= 0) { sparks.splice(i, 1); continue; }
        ctx.globalAlpha = Math.max(0, s.life);
        ctx.fillStyle = s.color;
        ctx.beginPath(); ctx.arc(s.x, s.y, 2.4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (t < DURATION || sparks.length || rockets.length) requestAnimationFrame(frame);
      else done();
    };
    requestAnimationFrame(frame);
  },

  // A quick pop of confetti from the middle of the screen.
  confetti(ctx, w, h, done) {
    const colors = ['#ff453a', '#ffd60a', '#30d158', '#0a84ff', '#bf5af2', '#ff9f0a'];
    const pieces = [];
    for (let i = 0; i < 90; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.6, sp = 6 + Math.random() * 9;
      pieces.push({ x: w / 2, y: h * 0.55, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
                    size: 5 + Math.random() * 5, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
                    color: colors[Math.floor(Math.random() * colors.length)] });
    }
    const start = performance.now();
    let last = start;
    const frame = (now) => {
      const dt = Math.min(2, (now - last) / 16.67); last = now;
      ctx.clearRect(0, 0, w, h);
      let alive = 0;
      for (const p of pieces) {
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.vy += 0.32 * dt; p.vx *= 0.985; p.vy *= 0.992; p.rot += p.vr * dt;
        if (p.y > h + 20) continue;
        alive++;
        const fade = Math.max(0, Math.min(1, 1 - (now - start - 1500) / 600));
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
      }
      if (alive && now - start < 2100) requestAnimationFrame(frame);
      else done();
    };
    requestAnimationFrame(frame);
  }
};
