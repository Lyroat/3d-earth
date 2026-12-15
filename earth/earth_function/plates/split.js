import * as THREE from 'three';
import { t } from '../../../i18n/lang.js';
import { PLATE_GROUPS, OTHER_PLATE_ID } from './plate-groups.js';
import { createPlateModeSwitch, flushOrbitMotion } from './mode-switch.js';
import { createSeparationMotion } from './separation-motion.js';

export async function init({ scene, camera, controls, renderer, TILT, resolution, allLineMats, lngLatToVec3 }, deps) {
  const $ = id => document.getElementById(id);
  const splitParent = new THREE.Group();
  splitParent.rotation.x = TILT;
  splitParent.visible = false;
  scene.add(splitParent);
  let selected = null, explosion = .28, textured = true, names = true, micro = true;
  const motion = createSeparationMotion();
  let closing = null;
  let model, modelAPI;
  let classicModel, classicAPI, classicProgress = 0, classicDirection = 0, classicExpanded = false;
  let classicOpacity = 1, classicGridVisible = false, enabled = false;
  let classicStatus = { active: false, ready: false, loading: false, error: null };
  let geometryPending;
  const labels = new Map();
  const labelLayer = $('plate-shell-labels');
  const projected = new THREE.Vector3(), cameraLocal = new THREE.Vector3(), directionLocal = new THREE.Vector3();
  const settings = [...$('plate-shell-settings').querySelectorAll('button, input')];
  const modeButtons = [...document.querySelectorAll('[data-plate-mode]')];
  modeButtons.forEach(button => { button.disabled = true; });
  let status = { active: false, ready: false, loading: false, error: null };

  function updateUI(state = status) {
    status = state;
    document.querySelector('[data-i18n-aria="p.viewMode"]').setAttribute('aria-label', t('p.viewMode'));
    const hint = document.querySelector('.earth-footer-hint');
    if (hint) {
      hint.dataset.i18n = state.active || classicStatus.active ? 'p.shellHint' : 'obs.earthHint';
      hint.textContent = t(hint.dataset.i18n);
    }
    $('plate-shell-settings').hidden = !state.active;
    $('plate-boundary-controls').hidden = state.active;
    $('plate-classic-controls').hidden = state.active;
    const classicKey = classicStatus.active && classicExpanded ? 'p.mergePlates' : 'p.splitPlates';
    $('split-btn').disabled = !enabled;
    $('split-btn').dataset.i18n = classicKey;
    $('split-btn').textContent = t(classicKey);
    $('split-btn').classList.toggle('active', classicStatus.active && classicExpanded);
    $('split-btn').setAttribute('aria-pressed', String(classicStatus.active && classicExpanded));
    labelLayer.hidden = !state.ready || !names;
    for (const button of modeButtons) {
      const active = (button.dataset.plateMode === 'shell') === (state.active && !closing);
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    settings.forEach(control => { control.disabled = !state.ready || Boolean(closing); });
    $('plate-overview').hidden = !state.active;
    $('plate-overview').disabled = !state.ready || Boolean(closing);
    $('plate-grid').querySelectorAll('button').forEach(button => { button.disabled = state.loading || classicStatus.loading || Boolean(closing); });
    $('plate-shell-status').hidden = !state.loading && !state.error && !closing && !classicStatus.loading && !classicStatus.error;
    $('plate-shell-status').textContent = state.error ? t('p.shellFailed') :
      state.loading ? t('p.shellLoading') : closing ? t('p.shellMerging') :
      classicStatus.loading ? t('p.classicLoading') : classicStatus.error ? t('p.classicFailed') : '';
    $('plate-shell-status').classList.toggle('error', Boolean(state.error || classicStatus.error));
    $('plate-single-hint').hidden = selected === null;
    $('plate-distance').disabled = !state.ready || selected !== null || Boolean(closing);
    $('plate-distance-value').textContent = `${Math.round(explosion * 100)}%`;
    if (state.active) deps.plates?.setSelectedPlate(selected);
  }

  function loadGeometry() {
    if (!geometryPending) {
      geometryPending = fetch(new URL('./shell-data.json', import.meta.url)).then(response => {
        if (!response.ok) throw new Error('Plate geometry unavailable');
        return response.json();
      }).catch(error => { geometryPending = null; throw error; });
    }
    return geometryPending;
  }
  async function load() {
    const [api, data] = await Promise.all([
      import('./shell-model.js'),
      loadGeometry(),
    ]);
    api.validateShellData(data);
    const loader = new THREE.TextureLoader();
    const results = await Promise.allSettled([
      loader.loadAsync(new URL('./textures/plate-groups.png', import.meta.url).href),
      loader.loadAsync('earth/main/earth.jpg'),
    ]);
    if (results.some(result => result.status === 'rejected')) {
      results.forEach(result => { if (result.status === 'fulfilled') result.value.dispose(); });
      throw new Error('Plate textures unavailable');
    }
    const [ids, surface] = results.map(result => result.value);
    try {
      const maxSize = renderer.capabilities.maxTextureSize;
      if (ids.image.width > maxSize) {
        const canvas = document.createElement('canvas');
        canvas.width = maxSize; canvas.height = Math.round(ids.image.height * maxSize / ids.image.width);
        const context = canvas.getContext('2d');
        context.imageSmoothingEnabled = false; // IDs must never be blended.
        context.drawImage(ids.image, 0, 0, canvas.width, canvas.height);
        ids.image = canvas;
      }
      ids.minFilter = ids.magFilter = THREE.NearestFilter;
      ids.generateMipmaps = false;
      ids.wrapS = THREE.RepeatWrapping;
      ids.needsUpdate = true;
      surface.colorSpace = THREE.SRGBColorSpace;
      surface.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      surface.wrapS = THREE.RepeatWrapping;
      model = api.createShellModel(data, ids, surface);
      modelAPI = api;
      model.root.visible = false; // A cancelled load must not overlap classic outlines.
      splitParent.add(model.root);
      for (const group of PLATE_GROUPS) {
        const label = document.createElement('span');
        label.className = 'plate-shell-label';
        label.style.setProperty('--plate-color', group.color);
        label.hidden = true;
        labelLayer.append(label);
        labels.set(group.id, label);
      }
      updateLabelText();
      return model;
    } catch (error) {
      ids.dispose(); surface.dispose();
      throw error;
    }
  }

  function updateLabelText() {
    for (const group of PLATE_GROUPS) {
      const label = labels.get(group.id);
      if (label) label.textContent = `${String(group.id).padStart(2, '0')} ${t(group.nameKey)}${t('p.plateSuffix')}`;
    }
  }
  function updateModel() { model?.update({ selected, explosion: motion.value, textured, micro }); }
  function moveTo(value) {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) motion.reset(value);
    else motion.to(value);
    updateModel();
  }
  function cancelClose() {
    const pending = closing;
    closing = null;
    pending?.resolve(false);
  }
  function forceComplete() {
    cancelClose();
    classicMode.setActive(false);
    return mode.setActive(false);
  }
  function frame(lon = 80, lat = 16) {
    if (classicStatus.active) {
      flushOrbitMotion(controls);
      controls.target.set(0, 0, 0);
      camera.position.set(0, 0, 3);
      controls.update();
      return;
    }
    if (!model) return;
    flushOrbitMotion(controls);
    splitParent.updateMatrixWorld(true);
    updateModel();
    const bounds = selected === null ? null : model.bounds(selected);
    const plate = model.pieces.find(item => item.id === selected);
    const direction = plate ? plate.center.clone().transformDirection(splitParent.matrixWorld) :
      modelAPI.platePoint(lon, lat).transformDirection(splitParent.matrixWorld);
    const target = bounds ? bounds.center : new THREE.Vector3();
    const halfFov = Math.min(THREE.MathUtils.degToRad(camera.fov / 2),
      Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect));
    const distance = bounds ? bounds.radius / Math.sin(halfFov) * 1.35 :
      modelAPI.overviewDistance(camera, explosion);
    controls.target.copy(target);
    controls.minDistance = bounds ? Math.max(.08, bounds.radius * 1.1) : 2.0 + explosion;
    controls.maxDistance = Math.max(12, distance * 1.8);
    camera.near = .005;
    camera.updateProjectionMatrix();
    camera.position.copy(target).addScaledVector(direction, distance);
    controls.update();
  }

  const mode = createPlateModeSwitch({
    load,
    enter() {
      selected = null;
      deps.plates?.clearPlateHighlight();
      deps.plates?.clearBoundaryFilter();
      deps.enterPlateShells();
    },
    show() {
      selected = null;
      motion.reset(0);
      model.root.visible = true;
      splitParent.visible = true;
      deps.showPlateShells();
      frame();
      moveTo(explosion);
    },
    leave() {
      cancelClose();
      motion.reset(0);
      if (model) model.root.visible = false;
      splitParent.visible = false;
      labelLayer.hidden = true;
      selected = null;
      deps.plates?.clearPlateHighlight();
      deps.leavePlateShells();
    },
    changed: updateUI,
  });
  const classicMode = createPlateModeSwitch({
    async load() {
      const [api, data] = await Promise.all([import('./classic-split.js'), loadGeometry()]);
      classicAPI = api;
      classicModel = api.createClassicSplit(data, {
        resolution, allLineMats, lngLatToVec3,
        nameFor: group => `${t(group.nameKey)}${t('p.plateSuffix')}`,
      });
      splitParent.add(classicModel.root);
      return classicModel;
    },
    enter() {
      deps.plates?.clearPlateHighlight();
      deps.plates?.clearBoundaryFilter();
      classicGridVisible = deps.gridGroup.visible;
      deps.enterPlateShells();
      classicOpacity = deps.earthMat.uniforms.uOpacity.value;
    },
    show() {
      classicProgress = 0; classicDirection = 1; classicExpanded = true;
      splitParent.visible = true;
      classicModel.root.visible = true;
      deps.boundaryGroup.visible = true;
      deps.gridGroup.visible = classicGridVisible;
      deps.earthMat.uniforms.uOpacity.value = classicModel.update(0);
      // Deliberately keep the original globe and camera in place.
    },
    leave() {
      classicProgress = classicDirection = 0; classicExpanded = false;
      if (classicModel) { classicModel.root.visible = false; classicModel.update(0); }
      splitParent.visible = false;
      deps.earthMat.uniforms.uOpacity.value = classicOpacity;
      deps.leavePlateShells({ preserveView: true });
    },
    changed(state) { classicStatus = state; updateUI(); },
  });
  function toggleClassic() {
    if (classicStatus.loading) return classicMode.setActive(false);
    if (!classicStatus.ready) {
      cancelClose();
      mode.setActive(false);
      classicExpanded = true;
      return classicMode.setActive(true);
    }
    classicExpanded = !classicExpanded;
    classicDirection = classicExpanded ? 1 : -1;
    updateUI();
    return Promise.resolve(classicExpanded);
  }
  function setMode(active) {
    if (classicStatus.active) {
      if (!active && classicStatus.ready) {
        classicExpanded = false; classicDirection = -1; updateUI();
        return Promise.resolve(false);
      }
      classicMode.setActive(false);
    } else if (active && classicStatus.error) classicMode.setActive(false);
    const state = mode.state();
    if (active) {
      if (closing) {
        cancelClose();
        moveTo(explosion);
        updateUI();
      }
      // Repeated clicks must not restart the opening animation or camera framing.
      return state.ready ? Promise.resolve(true) : mode.setActive(true);
    }
    if (closing) return closing.promise;
    if (!state.ready) return forceComplete(); // Cancel a pending load immediately.
    if (selected !== null) {
      selected = null;
      motion.reset(0);
      updateModel();
    }
    moveTo(0);
    if (!motion.moving) return forceComplete();
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    closing = { promise, resolve };
    updateUI();
    return promise;
  }
  function selectPlate(id) {
    if (!mode.state().ready || closing) return;
    if (id !== null && !PLATE_GROUPS.some(group => group.id === id)) return;
    selected = id === selected ? null : id;
    motion.reset(0);
    if (selected === null) moveTo(explosion);
    updateModel();
    frame();
    updateUI();
  }
  function overview(lon = 80) {
    const wasSingle = selected !== null;
    selected = null;
    if (wasSingle) { motion.reset(0); moveTo(explosion); }
    updateModel();
    frame(lon);
    updateUI();
  }
  function setExplosion(value) {
    explosion = value;
    $('plate-distance').value = String(Math.round(value * 100));
    const wasSingle = selected !== null;
    selected = null;
    if (wasSingle) motion.reset(0);
    moveTo(explosion);
    if (wasSingle) frame();
    else {
      // Keep the user's viewing direction; do not chase the separating pieces.
      controls.minDistance = 2.0 + explosion;
      controls.update();
    }
    updateUI();
  }
  modeButtons.forEach(button => button.addEventListener('click', () => setMode(button.dataset.plateMode === 'shell')));
  $('split-btn').addEventListener('click', event => { event.stopPropagation(); toggleClassic(); });
  $('plate-distance').addEventListener('input', event => {
    explosion = Number(event.target.value) / 100;
    motion.reset(explosion); // Scrubbing takes over immediately, with no animation lag.
    updateModel();
    controls.minDistance = 2.0 + explosion;
    controls.update();
    updateUI();
  });
  $('plate-assemble').addEventListener('click', () => setExplosion(0));
  $('plate-expand').addEventListener('click', () => setExplosion(.28));
  $('plate-overview').addEventListener('click', () => overview());
  document.querySelectorAll('[data-plate-view]').forEach(button =>
    button.addEventListener('click', () => overview(Number(button.dataset.plateView))));
  for (const [id, change] of [
    ['plate-texture', value => { textured = value; }],
    ['plate-names', value => { names = value; }],
    ['plate-micro', value => { micro = value; }],
  ]) $(id).addEventListener('change', event => { change(event.target.checked); updateModel(); updateUI(); });
  window.addEventListener('langchange', () => { updateLabelText(); classicModel?.updateNames(); updateUI(); });
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !(mode.state().active || classicStatus.active)) return;
    event.preventDefault();
    if (selected !== null) overview(); else setMode(false);
  });
  updateUI();

  function updateSplit(time = performance.now()) {
    if (classicStatus.ready && classicDirection) {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) classicProgress = classicExpanded ? 1 : 0;
      else classicProgress = Math.max(0, Math.min(1, classicProgress + classicDirection * classicAPI.CLASSIC_STEP));
      deps.earthMat.uniforms.uOpacity.value = classicModel.update(classicProgress);
      const ease = classicProgress * classicProgress * (3 - 2 * classicProgress);
      deps.boundaryGroup.visible = ease < .5;
      if (classicProgress === 0 && !classicExpanded) classicMode.setActive(false);
      else if (classicProgress === 1) classicDirection = 0;
    }
    if (!mode.state().ready || !model) return;
    if (motion.moving) {
      motion.update(time);
      updateModel();
    }
    if (closing && !motion.moving) {
      forceComplete();
      return;
    }
    camera.updateMatrixWorld();
    splitParent.updateMatrixWorld(true);
    cameraLocal.copy(camera.position);
    splitParent.worldToLocal(cameraLocal);
    for (const plate of model.pieces) {
      if (plate.id === OTHER_PLATE_ID) continue;
      const label = labels.get(plate.id);
      const visible = names && plate.object.visible &&
        (selected !== null || plate.center.dot(directionLocal.copy(cameraLocal).sub(plate.object.position).normalize()) > .2);
      label.hidden = !visible;
      if (!visible) continue;
      projected.copy(plate.center);
      plate.object.localToWorld(projected);
      projected.project(camera);
      label.hidden = projected.z < -1 || projected.z > 1;
      label.style.transform = `translate(${(projected.x + 1) * innerWidth / 2}px, ${(1 - projected.y) * innerHeight / 2}px) translate(-50%, -50%)`;
    }
  }
  return {
    splitParent, updateSplit, setMode, selectPlate, frame,
    enable() { enabled = true; modeButtons.forEach(button => { button.disabled = false; }); updateUI(); },
    toggleSplit: toggleClassic,
    forceComplete,
    reset() {
      forceComplete();
      selected = null; explosion = .28; textured = names = micro = true;
      $('plate-distance').value = '28';
      ['plate-texture', 'plate-names', 'plate-micro'].forEach(id => { $(id).checked = true; });
      updateUI();
    },
    get splitActive() { return mode.state().active || classicStatus.active; },
    get shellActive() { return mode.state().active; },
  };
}
