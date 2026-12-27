'use strict';
// Animated owl. A motion maps seconds to pupil offset (-1..1) and lid (0 open, 1 shut).
const TAU = Math.PI * 2;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const blinkAt = (t, every) => clamp01(1 - Math.abs((t % every) - 0.15) / 0.12);

const MOTIONS = {
  idle: (t) => ({ x: Math.sin(t / 3) * 0.3, y: 0, lid: blinkAt(t, 4) }),
  horizontal: (t) => ({ x: Math.sin((t * TAU) / 3), y: 0 }),
  vertical: (t) => ({ x: 0, y: Math.sin((t * TAU) / 3) }),
  diagonal: (t) => {
    const s = Math.sin((t * TAU) / 3) * 0.75;
    return { x: s, y: Math.floor(t / 6) % 2 ? -s : s };
  },
  circle: (t) => ({ x: Math.cos((t * TAU) / 4), y: Math.sin((t * TAU) / 4) }),
  eight: (t) => ({ x: Math.sin((t * TAU) / 5), y: Math.sin((t * TAU) / 2.5) * 0.7 }),
  blink: (t) => ({ x: 0, y: 0, lid: (1 - Math.cos((t * TAU) / 0.7)) / 2 }),
  squeeze: (t) => ({ x: 0, y: 0, lid: clamp01(Math.sin((t * TAU) / 5) * 4 + 0.5) }),
  far: (t) => ({ x: 0.7, y: -0.5, lid: blinkAt(t, 4), size: 0.75 }),
  close: () => ({ x: 0, y: 0, lid: 1 }),
};

function createOwl(host) {
  const eye = (cx, id) => `
    <clipPath id="${id}"><circle cx="${cx}" cy="98" r="35"/></clipPath>
    <circle cx="${cx}" cy="98" r="38" fill="#17776f"/>
    <circle cx="${cx}" cy="98" r="35" fill="#fff"/>
    <g class="pupil"><circle cx="${cx}" cy="98" r="17" fill="#1b212b"/><circle cx="${cx + 6}" cy="91" r="5" fill="#fff"/></g>
    <rect class="lid" clip-path="url(#${id})" x="${cx - 36}" y="62" width="72" height="0" fill="#2aa79b"/>
    <path class="shut" d="M${cx - 26} 100 q26 18 52 0" fill="none" stroke="#0d4f49" stroke-width="5" stroke-linecap="round" opacity="0"/>`;
  host.innerHTML = `<svg viewBox="0 0 200 200" aria-hidden="true">
    <path d="M22 18 Q60 22 78 48 H122 Q140 22 178 18 Q184 60 182 112 A82 80 0 0 1 18 112 Q16 60 22 18Z" fill="#1f8a80"/>
    <ellipse cx="100" cy="160" rx="42" ry="26" fill="#8fd6cb"/>
    ${eye(62, 'eyeL')}${eye(138, 'eyeR')}
    <path d="M89 122 H111 L100 144Z" fill="#f4a93d" stroke="#f4a93d" stroke-width="4" stroke-linejoin="round"/>
  </svg>`;
  const pupils = host.querySelectorAll('.pupil');
  const lids = host.querySelectorAll('.lid');
  const shuts = host.querySelectorAll('.shut');
  let motion = MOTIONS.idle;
  let since = performance.now();

  (function frame(now) {
    const { x, y, lid = 0, size = 1 } = motion(Math.max(0, now - since) / 1000);
    [62, 138].forEach((cx, i) => {
      const dx = x * 16 + cx * (1 - size);
      const dy = y * 16 + 98 * (1 - size);
      pupils[i].setAttribute('transform', `translate(${dx} ${dy}) scale(${size})`);
      lids[i].setAttribute('height', String(lid * 74));
      shuts[i].setAttribute('opacity', lid > 0.9 ? '1' : '0');
    });
    requestAnimationFrame(frame);
  })(since);

  return {
    play(name) {
      motion = MOTIONS[name] ?? MOTIONS.idle;
      since = performance.now();
    },
  };
}
