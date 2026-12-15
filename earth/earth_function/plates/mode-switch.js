// Drain residual drag/dolly before replacing a view, using public OrbitControls APIs.
export function flushOrbitMotion(controls) {
  const damping = controls.enableDamping;
  controls.enableDamping = false;
  controls.update();
  controls.enableDamping = damping;
}

// A cancelled lazy load may be cached, but must never re-enter an inactive view.
export function createPlateModeSwitch({ load, enter, show, leave, changed }) {
  let active = false, ready = false, error = null, version = 0;
  let model, pending;
  const state = () => ({ active, ready, loading: active && !ready, error });
  const emit = () => changed(state());
  async function setActive(value) {
    const request = ++version;
    if (!value) {
      const wasActive = active;
      active = ready = false;
      error = null;
      if (wasActive) leave();
      emit();
      return false;
    }
    if (!active) enter();
    active = true;
    ready = false;
    error = null;
    emit();
    try {
      if (!pending) pending = Promise.resolve().then(load);
      model = await pending;
      if (!active || request !== version) return false;
      show(model);
      ready = true;
      emit();
      return true;
    } catch (cause) {
      pending = null;
      if (!active || request !== version) return false;
      active = ready = false;
      leave();
      error = cause;
      emit();
      return false;
    }
  }
  return { setActive, state, get model() { return model; } };
}
