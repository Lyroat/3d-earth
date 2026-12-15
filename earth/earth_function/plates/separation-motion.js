// Time-based separation, independent of the display's refresh rate.
export function createSeparationMotion({ duration = 1000, now = () => performance.now() } = {}) {
  let value = 0, from = 0, target = 0, startedAt = 0;

  function reset(next) {
    value = from = target = next;
    return value;
  }
  function update(time = now()) {
    const progress = Math.max(0, Math.min(1, (time - startedAt) / duration));
    const eased = progress * progress * (3 - 2 * progress);
    value = progress === 1 ? target : from + (target - from) * eased;
    return value;
  }
  function to(next) {
    const time = now();
    update(time); // Reverse from the current position, never from an old endpoint.
    from = value;
    target = next;
    startedAt = time;
  }
  return { reset, update, to, get value() { return value; }, get moving() { return value !== target; } };
}
