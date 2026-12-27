import { memo, useEffect, useRef } from 'react';

// Simulation in CSS pixels. No React renders on a frame or a pointer move.
export default memo(function Snowfall({ snow, dark }) {
  const canvas = useRef(null);
  useEffect(() => {
    const el = canvas.current;
    const bar = document.getElementById('playerbar');
    const ctx = el.getContext('2d');
    if (!bar || !ctx) return;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const step = 5;
    let width, height, floor, ridge, flakes;
    let frame = 0, last = 0, lastX = null;
    let sparks = [];
    const rnd = Math.random;
    const cap = i => (width < 600 ? 10 : 15) + 2 * Math.sin(i * .2) + 2 * Math.cos(i * .09);
    function init() {
      width = el.clientWidth;
      height = el.clientHeight;
      floor = bar.getBoundingClientRect().top - 1;
      const dpr = Math.min(1.6, devicePixelRatio || 1);
      el.width = width * dpr;
      el.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ridge = Array.from({ length: Math.ceil(width / step) + 2 }, (_, i) => cap(i) * (.45 + rnd() * .24));
      flakes = Array.from({ length: Math.min(135, Math.ceil(width * floor / 7500)) }, () => ({
        x: rnd() * width, y: rnd() * floor, r: .8 + rnd() * 1.6, t: rnd() * 6.28,
      }));
      paint(0);
      schedule();
    }
    function burst(x, y, powder, count = 24) {
      if (motion.matches) return;
      const colors = ['#ffb548', '#ff667e', '#62d5cf', '#a89aff'];
      const color = colors[Math.floor(rnd() * colors.length)];
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        const speed = 55 + rnd() * 100;
        sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - (powder ? 115 : 30),
          gravity: powder ? 440 : 100, life: powder ? .48 : 1, color: powder ? (dark ? '#eefcff' : '#78b4d9') : i % 4 ? color : '#ffda81' });
      }
      sparks = sparks.slice(-200);
      schedule();
    }
    function brush(e) {
      if (!snow || e.clientY < floor - 27 || e.clientY > floor ||
          e.target.closest('button, input, a, [role="dialog"], .queue-panel, .now-playing-overlay')) {
        lastX = null;
        return;
      }
      const x = e.clientX;
      const start = lastX == null || Math.abs(lastX - x) > 100 ? x : lastX;
      lastX = x;
      const lo = Math.min(x, start), hi = Math.max(x, start);
      let removed = 0;
      for (let i = Math.max(0, Math.floor((lo - 26) / step)); i < ridge.length && i * step < hi + 26; i++) {
        const falloff = Math.max(0, 1 - Math.max(0, lo - i * step, i * step - hi) / 26);
        const amount = ridge[i] * falloff;
        ridge[i] -= amount;
        removed += amount;
      }
      if (removed > 3) burst(x, floor - 6, true, Math.min(14, Math.ceil(removed / 3)));
      if (motion.matches) paint(0);
    }
    function celebrate(event) {
      const rect = event.target.getBoundingClientRect();
      if (event.target.closest('.frost-friend')) {
        burst(rect.left + 13, rect.top, true, 42);
      } else {
        for (const [x,y] of [[.23,.32],[.52,.21],[.78,.37]]) burst(x * width, y * floor, false, 50);
      }
    }
    function paint(dt) {
      ctx.clearRect(0, 0, width, height);
      if (snow) {
        for (const f of flakes) {
          f.t += dt;
          f.x += (8 + 14 * Math.sin(f.t)) * dt;
          f.y += (15 + 17 * f.r) * dt;
          if (f.x < 0) f.x += width;
          if (f.x >= width) f.x -= width;
          const index = Math.floor(f.x / step);
          if (f.y >= floor - ridge[index]) {
            for (let j = Math.max(0, index - 2); j <= Math.min(index + 2, ridge.length - 1); j++)
              ridge[j] = Math.min(cap(j), ridge[j] + (3 - Math.abs(index - j)) * 1.1);
            f.y = -4;
            f.x = rnd() * width;
          }
          ctx.fillStyle = dark ? '#ebfaff9e' : f.r > 1.7 ? '#ffffffeb' : '#559acf76';
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, 2 * Math.PI);
          ctx.fill();
        }
        const gradient = ctx.createLinearGradient(0, floor - 14, 0, floor);
        gradient.addColorStop(0, '#fff');
        gradient.addColorStop(1, dark ? '#7faad2' : '#b6d9f0');
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.moveTo(0, floor);
        ctx.lineTo(0, floor - ridge[0]);
        for (let i = 1; i < ridge.length; i++) {
        if (dt) ridge[i] = Math.min(cap(i), ridge[i] + dt * .25);
          ctx.quadraticCurveTo((i - 1) * step, floor - ridge[i - 1],
            (i - .5) * step, floor - (ridge[i] + ridge[i - 1]) / 2);
        }
        ctx.lineTo(width, floor);
        ctx.fill();
      }
      for (const p of sparks) {
        p.life -= dt;
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2));
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * .055, p.y - p.vy * .055);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      sparks = sparks.filter(p => p.life > 0);
    }
    function tick(now) {
      frame = 0;
      if (now - last >= 32) {
        paint(Math.min(.055, (now - last) / 1000));
        last = now;
      }
      schedule();
    }
    function schedule() {
      if (!frame && !document.hidden && !motion.matches && (snow || sparks.length))
        frame = requestAnimationFrame(tick);
    }
    function reset() {
      cancelAnimationFrame(frame);
      frame = 0;
      sparks = [];
      paint(0);
      schedule();
    }
    init();
    const observer = new ResizeObserver(init);
    observer.observe(bar);
    observer.observe(el);
    window.addEventListener('pointerdown', brush, { passive: true });
    window.addEventListener('pointermove', brush, { passive: true });
    window.addEventListener('winter-burst', celebrate);
    document.addEventListener('visibilitychange', reset);
    motion.addEventListener('change', reset);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('pointerdown', brush);
      window.removeEventListener('pointermove', brush);
      window.removeEventListener('winter-burst', celebrate);
      document.removeEventListener('visibilitychange', reset);
      motion.removeEventListener('change', reset);
    };
  }, [snow, dark]);
  return <canvas className="frost-air" ref={canvas} aria-hidden="true" />;
});
