'use strict';
const $ = (id) => document.getElementById(id);

(async () => {
  const { snapshot, strings, settings, lang } = await window.api.getState();
  if (snapshot.status !== 'warning') return;
  document.documentElement.lang = lang;
  createOwl($('owl'));
  $('title').textContent = strings[`warn.${snapshot.type}`];
  $('now').textContent = strings['btn.now'];
  $('postpone').textContent = strings['btn.postpone'].replace('{min}', settings.behavior.postponeMin);
  $('skip').textContent = strings['btn.skip'];
  $('postpone').hidden = !snapshot.canPostpone;
  $('skip').hidden = !snapshot.canSkip;
  $('now').onclick = () => window.api.action('startPending');
  $('postpone').onclick = () => window.api.action('postpone');
  $('skip').onclick = () => window.api.action('skip');

  const update = () => {
    const sec = Math.max(0, Math.ceil((snapshot.endsAt - Date.now()) / 1000));
    $('left').textContent = strings['warn.in'].replace('{sec}', sec);
  };
  update();
  setInterval(update, 250);
})();
