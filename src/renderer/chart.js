'use strict';
const SERIES = ['short', 'long', 'skipped'];

/** Stacked daily bars. `week` holds seven entries, today last. */
function renderChart(host, tooltip, week, t, dayName) {
  const W = 640, H = 200, TOP = 22, BASE = 172, BAR = 24, GAP = 2;
  const total = (d) => SERIES.reduce((s, k) => s + d[k], 0);
  const max = Math.max(4, ...week.map(total));
  const slot = W / week.length;
  const scale = (BASE - TOP) / max;

  const bars = week.map((d, i) => {
    const x = i * slot + (slot - BAR) / 2;
    const present = SERIES.filter((k) => d[k] > 0);
    let y = BASE;
    const marks = present.map((k, n) => {
      const full = d[k] * scale;
      const last = n === present.length - 1;
      const h = Math.max(1, full - (last ? 0 : GAP));
      const r = last ? Math.min(4, h) : 0;
      const bottom = y;
      y -= full;
      const top = bottom - h;
      return `<path class="k-${k}" d="M${x} ${bottom}V${top + r}Q${x} ${top} ${x + r} ${top}H${x + BAR - r}Q${x + BAR} ${top} ${x + BAR} ${top + r}V${bottom}Z"/>`;
    }).join('');
    const label = `${dayName(d)}: ${SERIES.map((k) => `${t(`chart.${k}`)} ${d[k]}`).join(', ')}`;
    return `<g class="day" data-i="${i}" tabindex="0" role="img" aria-label="${label}">
      <rect class="hit" x="${i * slot}" y="0" width="${slot}" height="${H}" rx="8"/>${marks}
      ${total(d) ? `<text class="total" x="${x + BAR / 2}" y="${y - 7}" text-anchor="middle">${total(d)}</text>` : ''}
      <text x="${x + BAR / 2}" y="${H - 8}" text-anchor="middle">${dayName(d)}</text></g>`;
  }).join('');
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}"><line x1="0" x2="${W}" y1="${BASE + 0.5}" y2="${BASE + 0.5}"/>${bars}</svg>`;

  const hide = () => { tooltip.hidden = true; };
  host.querySelectorAll('.day').forEach((g) => {
    const show = () => {
      const d = week[g.dataset.i];
      tooltip.innerHTML = `<div>${d.date}</div>${SERIES.map((k) =>
        `<div><i class="k-${k}"></i>${t(`chart.${k}`)}<b>${d[k]}</b></div>`).join('')}`;
      tooltip.hidden = false;
      const box = g.getBoundingClientRect();
      const left = box.left + box.width / 2 - tooltip.offsetWidth / 2;
      tooltip.style.left = `${Math.max(8, Math.min(innerWidth - tooltip.offsetWidth - 8, left))}px`;
      tooltip.style.top = `${Math.max(8, box.top - tooltip.offsetHeight - 4)}px`;
    };
    g.addEventListener('mouseenter', show);
    g.addEventListener('focus', show);
    g.addEventListener('mouseleave', hide);
    g.addEventListener('blur', hide);
  });
}
