// Shared bottom-bar disclosure. Real links retain normal browser navigation;
// same-page choices keep their existing handlers.
export function initTopicSwitchers(document = globalThis.document) {
  const disposers = [];
  const switchers = [...document.querySelectorAll('[data-topic-switcher]')];
  const instances = [];
  for (const root of switchers) {
    const trigger = root.querySelector('[data-topic-trigger]');
    const menu = root.querySelector('.obs-topic-menu');
    const items = [...menu.querySelectorAll('a,button')];
    const listen = (target, type, callback) => {
      target.addEventListener(type, callback);
      disposers.push(() => target.removeEventListener(type, callback));
    };
    function close(returnFocus = false) {
      menu.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
      if (returnFocus) trigger.focus();
    }
    function open(focusItem = false, last = false) {
      instances.forEach(instance => instance.close());
      menu.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      if (focusItem) (last ? items.at(-1) : items[0])?.focus();
    }
    instances.push({ close });
    close();
    listen(trigger, 'click', () => menu.hidden ? open() : close());
    listen(root, 'keydown', event => {
      if (event.key === 'Escape' && !menu.hidden) {
        event.preventDefault(); event.stopPropagation(); close(true);
        return;
      }
      if (event.target === trigger) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault(); open(true, event.key === 'ArrowUp');
        }
        return;
      }
      if (menu.hidden || !menu.contains(event.target)) return;
      const index = items.indexOf(event.target);
      let next;
      if (event.key === 'ArrowDown') next = (index + 1) % items.length;
      else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = items.length - 1;
      if (next !== undefined) { event.preventDefault(); items[next]?.focus(); }
    });
    listen(menu, 'click', event => {
      const item = event.target.closest('a,button');
      if (!item || !menu.contains(item)) return;
      // An existing same-page handler may have already moved focus elsewhere.
      close(menu.contains(document.activeElement));
    });
    listen(document, 'pointerdown', event => { if (!root.contains(event.target)) close(); });
    listen(document, 'focusin', event => { if (!root.contains(event.target)) close(); });
  }
  return {
    close() { instances.forEach(instance => instance.close()); },
    destroy() { instances.forEach(instance => instance.close()); disposers.forEach(dispose => dispose()); },
  };
}
