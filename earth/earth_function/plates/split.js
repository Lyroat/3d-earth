import * as THREE from 'three';
import { t } from '../../../i18n/lang.js';
import { PLATE_GROUPS, OTHER_PLATE_ID } from './plate-groups.js';
import { createPlateModeSwitch, flushOrbitMotion } from './mode-switch.js';

export async function init({ scene, camera, controls, renderer, TILT }, deps) {
  const $ = id => document.getElementById(id);
  const splitParent = new THREE.Group();
  splitParent.rotation.x = TILT;
  splitParent.visible = false;
  scene.add(splitParent);
  let selected = null, explosion = .28, textured = true, names = true, micro = true;
  let model, modelAPI;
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
      hint.dataset.i18n = state.active ? 'p.shellHint' : 'obs.earthHint';
      hint.textContent = t(hint.dataset.i18n);
    }
    $('plate-shell-settings').hidden = !state.active;
    $('plate-boundary-controls').hidden = state.active;
    labelLayer.hidden = !state.ready || !names;
    for (const button of modeButtons) {
      const active = (button.dataset.plateMode === 'shell') === state.active;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    settings.forEach(control => { control.disabled = !state.ready; });
    $('plate-overview').hidden = !state.active;
    $('plate-overview').disabled = !state.ready;
    $('plate-grid').querySelectorAll('button').forEach(button => { button.disabled = state.loading; });
    $('plate-shell-status').hidden = !state.loading && !state.error;
    $('plate-shell-status').textContent = state.error ? t('p.shellFailed') : state.loading ? t('p.shellLoading') : '';
    $('plate-shell-status').classList.toggle('error', Boolean(state.error));
    $('plate-single-hint').hidden = selected === null;
    $('plate-distance').disabled = !state.ready || selected !== null;
    $('plate-distance-value').textContent = `${Math.round(explosion * 100)}%`;
    if (state.active) deps.plates?.setSelectedPlate(selected);
  }

  async function load() {
    const [api, data] = await Promise.all([
      import('./shell-model.js'),
      fetch(new URL('./shell-data.json', import.meta.url)).then(response => {
        if (!response.ok) throw new Error('Plate geometry unavailable');
        return response.json();
      }),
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
  function updateModel() { model?.update({ selected, explosion, textured, micro }); }
  function frame(lon = 80, lat = 16) {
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
      splitParent.visible = true;
      deps.showPlateShells();
      frame();
    },
    leave() {
      splitParent.visible = false;
      labelLayer.hidden = true;
      selected = null;
      deps.plates?.clearPlateHighlight();
      deps.leavePlateShells();
    },
    changed: updateUI,
  });
  function setMode(active) { return mode.setActive(active); }
  function selectPlate(id) {
    if (!mode.state().ready) return;
    if (id !== null && !PLATE_GROUPS.some(group => group.id === id)) return;
    selected = id === selected ? null : id;
    updateModel();
    frame();
    updateUI();
  }
  function overview(lon = 80) {
    selected = null;
    updateModel();
    frame(lon);
    updateUI();
  }
  function setExplosion(value) {
    explosion = value;
    $('plate-distance').value = String(Math.round(value * 100));
    selected = null;
    updateModel();
    frame();
    updateUI();
  }
  modeButtons.forEach(button => button.addEventListener('click', () => setMode(button.dataset.plateMode === 'shell')));
  $('plate-distance').addEventListener('input', event => {
    explosion = Number(event.target.value) / 100;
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
  window.addEventListener('langchange', () => { updateLabelText(); updateUI(); });
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !mode.state().active) return;
    event.preventDefault();
    if (selected !== null) overview(); else setMode(false);
  });
  updateUI();

  function updateSplit() {
    if (!mode.state().ready || !model) return;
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
    enable: () => modeButtons.forEach(button => { button.disabled = false; }),
    toggleSplit: () => setMode(!mode.state().active),
    forceComplete: () => setMode(false),
    reset() {
      setMode(false);
      selected = null; explosion = .28; textured = names = micro = true;
      $('plate-distance').value = '28';
      ['plate-texture', 'plate-names', 'plate-micro'].forEach(id => { $(id).checked = true; });
      updateUI();
    },
    get splitActive() { return mode.state().active; },
  };
}
