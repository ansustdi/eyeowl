'use strict';
const $ = (id) => document.getElementById(id);

function chime(volume, notes) {
  const ctx = new AudioContext();
  notes.forEach((freq, i) => {
    const at = ctx.currentTime + 0.03 + i * 0.16;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime((volume / 100) * 0.4, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.5);
  });
}

(async () => {
  const info = await window.api.getBreak();
  const t = (key) => info.strings[key];
  const owl = createOwl($('owl'));
  const audible = info.primary && info.sound.enabled;
  document.documentElement.lang = info.lang;
  $('kind').textContent = info.type === 'long' ? t('break.long') : '';

  if (audible && !info.silent) chime(info.sound.volume, [523, 659]);

  if (info.primary) {
    $('skip').hidden = !info.canSkip;
    $('skip').textContent = `${t('btn.skip')} (Esc)`;
    $('postpone').hidden = !info.canPostpone;
    $('postpone').textContent = t('btn.postpone').replace('{min}', info.postponeMin);
    $('skip').onclick = () => window.api.action('skip');
    $('postpone').onclick = () => window.api.action('postpone');
  }
  // The main process refuses this in strict mode.
  addEventListener('keydown', (e) => { if (e.key === 'Escape') window.api.action('skip'); });

  let shown = -1;
  let ended = false;
  function update() {
    if (ended) return;
    const left = Math.max(0, info.endsAt - Date.now());
    const progress = 1 - left / info.durationMs;
    const index = Math.min(info.steps.length - 1, Math.max(0, Math.floor(progress * info.steps.length)));
    if (index !== shown) {
      shown = index;
      const step = info.steps[index];
      $('text').textContent = t(`${step.kind === 'tip' ? 'tip' : 'ex'}.${step.id}`);
      owl.play(step.kind === 'tip' ? 'idle' : step.id);
    }
    const sec = Math.ceil(left / 1000);
    $('left').textContent = info.durationMs >= 60_000
      ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : sec;
    $('ring').style.strokeDashoffset = String(Math.min(1, Math.max(0, progress)));
  }
  update();
  setInterval(update, 200);

  window.api.onBreakEnding((reason) => {
    ended = true;
    if (reason === 'completed') {
      $('text').textContent = t('break.done');
      owl.play('idle');
      if (audible) chime(info.sound.volume, [659, 784, 1047]);
    } else {
      document.body.classList.add('quick');
    }
    document.body.classList.add('ending');
  });
})();
