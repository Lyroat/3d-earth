import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initTopicSwitchers } from './topic-switcher.js';

function emitter(properties = {}) {
  const listeners = new Map();
  return {
    ...properties,
    addEventListener(type, callback) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(callback);
    },
    removeEventListener(type, callback) { listeners.get(type)?.delete(callback); },
    emit(type, properties = {}) {
      const event = {
        target: this, prevented: false, stopped: false, ...properties,
        preventDefault() { this.prevented = true; },
        stopPropagation() { this.stopped = true; },
      };
      for (const callback of listeners.get(type) || []) callback(event);
      return event;
    },
  };
}
function fixture(count = 1) {
  const document = emitter({ activeElement: null });
  function element(parent, tagName = 'DIV') {
    return emitter({
      parent, tagName, attributes: {},
      setAttribute(key, value) { this.attributes[key] = value; },
      getAttribute(key) { return this.attributes[key] ?? null; },
      contains(child) {
        for (let node = child; node; node = node.parent) if (node === this) return true;
        return false;
      },
      closest() {
        for (let node = this; node; node = node.parent) if (['A', 'BUTTON'].includes(node.tagName)) return node;
        return null;
      },
      focus() { document.activeElement = this; document.emit('focusin', { target: this }); },
    });
  }
  const roots = Array.from({ length: count }, () => {
    const root = element(null), trigger = element(root, 'BUTTON'), menu = element(root, 'NAV');
    const earth = element(menu, 'BUTTON'), solar = element(menu, 'A'), icon = element(solar, 'I');
    earth.setAttribute('aria-current', 'page');
    menu.hidden = true;
    menu.querySelectorAll = () => [earth, solar];
    root.querySelector = selector => selector === '[data-topic-trigger]' ? trigger : menu;
    return { root, trigger, menu, earth, solar, icon };
  });
  document.querySelectorAll = () => roots.map(instance => instance.root);
  const outside = element(null);
  const controller = initTopicSwitchers(document);
  return { ...roots[0], roots, document, outside, controller };
}

test('bottom topic trigger opens upwards disclosure state and toggles closed again', () => {
  const { trigger, menu } = fixture();
  assert.equal(menu.hidden, true);
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  trigger.emit('click');
  assert.equal(menu.hidden, false);
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  trigger.emit('click');
  assert.equal(menu.hidden, true);
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
});
test('outside pointer or focus dismisses without stealing focus or blocking the canvas', () => {
  const { document, trigger, menu, outside, earth } = fixture();
  trigger.emit('click');
  const inside = document.emit('pointerdown', { target: earth });
  assert.equal(menu.hidden, false);
  assert.equal(inside.prevented, false);
  const outsideEvent = document.emit('pointerdown', { target: outside });
  assert.equal(menu.hidden, true);
  assert.equal(outsideEvent.prevented, false);
  trigger.emit('click');
  outside.focus();
  assert.equal(menu.hidden, true);
  assert.equal(document.activeElement, outside);
});
test('keyboard opens from both ends, navigates choices and stops Escape from reaching other handlers', () => {
  const { document, root, trigger, menu, earth, solar } = fixture();
  let event = root.emit('keydown', { target: trigger, key: 'ArrowDown' });
  assert.equal(event.prevented, true);
  assert.equal(document.activeElement, earth);
  root.emit('keydown', { target: earth, key: 'ArrowDown' });
  assert.equal(document.activeElement, solar);
  root.emit('keydown', { target: solar, key: 'ArrowDown' });
  assert.equal(document.activeElement, earth);
  root.emit('keydown', { target: earth, key: 'End' });
  assert.equal(document.activeElement, solar);
  root.emit('keydown', { target: solar, key: 'Home' });
  assert.equal(document.activeElement, earth);
  event = root.emit('keydown', { target: earth, key: 'Escape' });
  assert.equal(menu.hidden, true);
  assert.equal(event.stopped, true, 'Other Escape handlers must not also receive this event');
  assert.equal(document.activeElement, trigger);
  root.emit('keydown', { target: trigger, key: 'ArrowUp' });
  assert.equal(document.activeElement, solar);
});
test('choosing a real link closes the menu but preserves native navigation and current-page marking', () => {
  const { document, trigger, menu, earth, solar, icon } = fixture();
  trigger.emit('click'); solar.focus();
  const event = menu.emit('click', { target: icon });
  assert.equal(event.prevented, false, 'Do not replace a real relative link with JS location guessing');
  assert.equal(menu.hidden, true);
  assert.equal(document.activeElement, trigger, 'Do not leave keyboard focus in hidden navigation');
  assert.equal(earth.getAttribute('aria-current'), 'page');
});
test('same-page choice handlers still run and their intentional focus changes are retained', () => {
  const { document, trigger, menu, earth, outside } = fixture();
  let activations = 0;
  earth.addEventListener('click', () => { activations++; outside.focus(); });
  trigger.emit('click'); earth.focus();
  earth.emit('click');
  const event = menu.emit('click', { target: earth });
  assert.equal(activations, 1);
  assert.equal(event.prevented, false);
  assert.equal(menu.hidden, true);
  assert.equal(document.activeElement, outside, 'A same-page handler may intentionally focus another control');
});
test('only one disclosure stays open and disposing removes its listeners', () => {
  const { roots, controller } = fixture(2);
  roots[0].trigger.emit('click');
  roots[1].trigger.emit('click');
  assert.equal(roots[0].menu.hidden, true);
  assert.equal(roots[1].menu.hidden, false);
  controller.close();
  assert.equal(roots[1].menu.hidden, true);
  controller.destroy();
  roots[0].trigger.emit('click');
  assert.equal(roots[0].menu.hidden, true);
});
test('both pages put exactly two topic choices in the footer, not the header, with correct relative routes', () => {
  const earth = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const solar = readFileSync(new URL('../Solar_System/system/index.html', import.meta.url), 'utf8');
  for (const html of [earth, solar]) {
    const header = html.match(/<header[\s\S]*?<\/header>/)[0];
    assert.doesNotMatch(header, /data-i18n="obs\.(earthExplore|solar)"/);
    const footer = html.match(/<footer[\s\S]*?<\/footer>/)[0];
    const menu = footer.match(/<nav id="obs-topic-menu"[\s\S]*?<\/nav>/)[0];
    assert.equal([...menu.matchAll(/<(?:a|button)\b/g)].length, 2);
    assert.match(menu, /data-i18n="obs.earthExplore"/);
    assert.match(menu, /data-i18n="obs.solar"/);
    assert.match(footer, /data-topic-trigger aria-expanded="false" aria-controls="obs-topic-menu"/);
    assert.match(html, /ui\/topic-switcher.css/);
    assert.doesNotMatch(footer, /<button[^>]+data-i18n="obs\.(earthExplore|solar)"/,
      'Translations must update the text span without deleting the icon and chevron');
  }
  assert.match(earth, /<a href="Solar_System\/system\/"/);
  assert.match(solar, /<a href="\.\.\/\.\.\/index.html"/);
  const solarMenu = solar.match(/<nav id="obs-topic-menu"[\s\S]*?<\/nav>/)[0];
  assert.match(solarMenu, /<button type="button" aria-current="page">/);
  assert.doesNotMatch(solarMenu, /data-mode=|aria-pressed=|obs.sem/,
    'The parent topic is current in both scenes and must not reset its child observation mode');
  const header = solar.match(/<header[\s\S]*?<\/header>/)[0];
  assert.doesNotMatch(header, /data-mode=|obs.sem/, 'Child observation modes belong in the sidebar');
  const commonFooter = solar.match(/<footer[^>]*>/)[0];
  assert.doesNotMatch(commonFooter, /data-context|hidden/, 'The chooser remains visible in both solar and SEM views');
  assert.equal([...solar.matchAll(/<footer\b/g)].length, 1);
});
test('responsive dropdown uses readable targets and observes the persistent timeline', () => {
  const css = readFileSync(new URL('./topic-switcher.css', import.meta.url), 'utf8');
  const systemCSS = readFileSync(new URL('../Solar_System/system/system.css', import.meta.url), 'utf8');
  const systemJS = readFileSync(new URL('../Solar_System/system/system.js', import.meta.url), 'utf8');
  for (const path of ['../app.js', '../Solar_System/system/system.js']) {
    assert.match(readFileSync(new URL(path, import.meta.url), 'utf8'), /initTopicSwitchers\(\)/);
  }
  assert.match(css, /bottom:\s*calc\(100% \+ 0\.625rem\)/);
  assert.match(css, /min-height:\s*2\.75rem/);
  assert.match(css, /:has\(.obs-topic-trigger\[aria-expanded="true"\]\)/);
  assert.doesNotMatch(css, /font-size\s*:\s*[\d.]+px\b/);
  assert.match(systemCSS, /@media\(max-width:760px\)\{\s*\.timeline\{height:10rem;display:grid/);
  assert.match(systemJS, /querySelector\('#observatory-footer'\)/);
  assert.match(systemJS, /if \(e.defaultPrevented \|\| document.activeElement\?\.closest\('\[data-topic-switcher\]'\)\) return/,
    'Keyboard navigation on either a button or link must not also pause the simulation');
});
