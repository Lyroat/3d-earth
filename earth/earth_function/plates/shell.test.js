import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import * as THREE from 'three';
import { PLATE_GROUPS, OTHER_PLATE_ID, isGroupBoundary } from './plate-groups.js';
import { createShellModel, validateShellData, overviewDistance, platePoint } from './shell-model.js';
import { createPlateModeSwitch, flushOrbitMotion } from './mode-switch.js';
import { createSeparationMotion } from './separation-motion.js';
import { createClassicSplit, CLASSIC_DISTANCE, CLASSIC_STEP } from './classic-split.js';
import { lngLatToVec3 } from '../../main/earth.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const data = JSON.parse(read('./shell-data.json'));

test('navigation and spherical data share 14 groups, with independent Somalia and Africa', () => {
  validateShellData(data);
  assert.equal(PLATE_GROUPS.length, 14);
  assert.equal(OTHER_PLATE_ID, 15);
  const byCode = Object.fromEntries(PLATE_GROUPS.flatMap(group => group.codes.map(code => [code, group])));
  assert.equal(byCode.SO.id, 14);
  assert.deepEqual(byCode.SO.codes, ['SO']);
  assert.deepEqual(byCode.AF.codes, ['AF']);
  assert.notEqual(byCode.SO.color, byCode.AF.color);
  assert.equal(byCode.NA.id, byCode.SA.id);
  assert.equal(byCode.IN.id, byCode.AU.id);
  const codes = data.groups.flatMap(group => group.codes);
  assert.equal(codes.length, 52);
  assert.equal(new Set(codes).size, 52);
  const source = readFileSync(new URL('../../../' + data.source, import.meta.url));
  assert.equal(createHash('sha256').update(source).digest('hex'), data.source_sha256);
  const badData = structuredClone(data);
  badData.groups[13].codes = ['AF', 'SO'];
  assert.throws(() => validateShellData(badData), /mismatch/);
});

test('boundary highlights use the teaching group perimeter without hiding the AF/SO division', () => {
  const africa = PLATE_GROUPS.find(group => group.codes.includes('AF'));
  const somalia = PLATE_GROUPS.find(group => group.codes.includes('SO'));
  const americas = PLATE_GROUPS.find(group => group.codes.includes('NA'));
  assert.ok(isGroupBoundary(['AF', 'SO'], africa.codes));
  assert.ok(isGroupBoundary(['AF', 'SO'], somalia.codes));
  assert.ok(isGroupBoundary(['PA', 'NA'], americas.codes));
  assert.equal(isGroupBoundary(['NA', 'SA'], americas.codes), false);
  assert.equal(isGroupBoundary(['IN', 'AU'], ['IN', 'AU']), false);
});

test('real Three.js shells separate in place, keep microplates neutral, and isolate Somalia', () => {
  const model = createShellModel(data, new THREE.Texture(), new THREE.Texture());
  try {
    model.update({ explosion: .4, micro: false, textured: false });
    for (const plate of model.pieces) {
      if (plate.id === OTHER_PLATE_ID) {
        assert.equal(plate.object.visible, false);
        assert.equal(plate.object.position.length(), 0);
      } else {
        assert.ok(plate.object.visible);
        assert.ok(Math.abs(plate.object.position.length() - .4) < 1e-7);
      }
      assert.equal(plate.materials[0].uniforms.uTextured.value, 0);
      assert.ok(plate.wall.geometry.attributes.position.count > 0);
    }
    model.update({ selected: 14 });
    assert.deepEqual(model.pieces.filter(plate => plate.object.visible).map(plate => plate.id), [14]);
    assert.equal(model.pieces[13].object.position.length(), 0);
    assert.equal(model.root.children[0].visible, false);
    const sphere = model.bounds(14);
    assert.ok(sphere.radius > .1 && sphere.radius < 1.5);
    model.root.rotation.set(.4, .8, 0);
    model.root.position.set(1, 2, 3);
    const transformed = model.bounds(14);
    assert.ok(transformed.center.distanceTo(sphere.center) > 1);
    assert.ok(Number.isFinite(transformed.radius));
    model.update({ explosion: 0 });
    assert.ok(model.pieces.every(plate => plate.object.position.length() === 0));
    assert.ok(model.pieces.every(plate => plate.object.visible));
  } finally { model.dispose(); }
});

test('shells preserve spherical radii and never add physical walls at the dateline map cut', () => {
  const model = createShellModel(data, new THREE.Texture(), new THREE.Texture());
  try {
    for (const plate of model.pieces) {
      const positions = plate.wall.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        const length = new THREE.Vector3().fromBufferAttribute(positions, i).length();
        assert.ok(Math.abs(length - 1) < 1e-6 || Math.abs(length - data.inner_radius) < 1e-6);
      }
      for (const [a, b] of plate.edges) {
        assert.ok(!(Math.abs(Math.abs(a[0]) - 180) < 1e-5 && Math.abs(Math.abs(b[0]) - 180) < 1e-5));
      }
    }
    assert.ok(platePoint(0, 0).distanceTo(new THREE.Vector3(1, 0, 0)) < 1e-10);
  } finally { model.dispose(); }
});

test('overview framing accommodates landscape, portrait and the full separation range', () => {
  for (const aspect of [16 / 9, 1, .45]) {
    const camera = new THREE.PerspectiveCamera(45, aspect);
    for (const distance of [0, .28, .6]) {
      const position = overviewDistance(camera, distance);
      const halfFov = Math.min(Math.PI / 8, Math.atan(Math.tan(Math.PI / 8) * aspect));
      assert.ok(position * Math.sin(halfFov) > 1 + distance);
    }
  }
});

test('separation motion has the same smooth trajectory and exact endpoints at 30, 60 and 144 Hz', () => {
  for (const fps of [30, 60, 144]) {
    let clock = 0;
    const motion = createSeparationMotion({ now: () => clock });
    motion.to(.28);
    assert.equal(motion.value, 0);
    let previous = 0;
    for (let frame = 1; frame <= fps; frame++) {
      clock = frame * 1000 / fps;
      motion.update();
      assert.ok(motion.value >= previous && motion.value <= .28);
      previous = motion.value;
      if (frame === fps / 2) assert.ok(Math.abs(motion.value - .14) < 1e-12);
    }
    assert.equal(motion.value, .28);
    assert.equal(motion.moving, false);
    motion.to(0);
    clock += 500;
    assert.ok(Math.abs(motion.update() - .14) < 1e-12);
    clock += 500;
    assert.equal(motion.update(), 0);
    assert.equal(motion.moving, false);
  }
});

test('reversing and scrubbing cancel old separation targets without jumps or delayed movement', () => {
  let clock = 0;
  const motion = createSeparationMotion({ now: () => clock });
  motion.to(.6);
  clock = 400;
  const middle = motion.update();
  motion.to(0);
  assert.equal(motion.value, middle);
  clock += 300;
  assert.ok(motion.update() < middle);
  const returning = motion.value;
  motion.to(.28);
  assert.equal(motion.value, returning);
  clock += 2000; // Backgrounded tabs settle at the endpoint without overshoot.
  assert.equal(motion.update(), .28);
  motion.to(0);
  clock += 200;
  motion.reset(.47);
  assert.equal(motion.moving, false);
  clock += 2000;
  assert.equal(motion.update(), .47);
});

test('classic split restores the original outline styling, 1.2-radius offsets and globe fade, keeping Somalia separate', () => {
  const allLineMats = [];
  const model = createClassicSplit(data, {
    resolution: new THREE.Vector2(1440, 900), allLineMats, lngLatToVec3,
    nameFor: group => group.nameKey,
    makeLabel: () => new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.Texture() })),
  });
  try {
    assert.equal(CLASSIC_DISTANCE, 1.2);
    assert.equal(CLASSIC_STEP, .018);
    assert.equal(model.pieces.length, 14);
    assert.equal(allLineMats.length, 28);
    assert.equal(model.update(0), 1);
    assert.ok(model.pieces.every(piece => piece.object.position.length() === 0));
    assert.ok(Math.abs(model.update(.5) - .7) < 1e-10);
    for (const piece of model.pieces) {
      assert.ok(Math.abs(piece.object.position.length() - .6) < 1e-10);
      const [main, glow] = piece.object.children;
      assert.ok(main.isLineSegments2 && glow.isLineSegments2);
      assert.equal(main.material.linewidth, 2.5);
      assert.equal(main.material.opacity, .85);
      assert.equal(glow.material.linewidth, 6);
      assert.equal(glow.material.opacity, .2);
      assert.equal(glow.material.depthWrite, false);
      assert.equal(piece.label.scale.x, .4);
      assert.equal(piece.label.scale.y, .1);
      const source = data.groups.find(group => group.id === piece.id);
      assert.equal(main.geometry.attributes.instanceStart.count, source.edges.length);
    }
    assert.equal(model.pieces[13].group.codes[0], 'SO');
    assert.notEqual(model.pieces[13].group.color, model.pieces[1].group.color);
    assert.equal(model.update(1), .4);
    assert.ok(model.pieces.every(piece => Math.abs(piece.object.position.length() - 1.2) < 1e-10));
    const label = model.pieces[13].label;
    model.updateNames();
    assert.notEqual(model.pieces[13].label, label);
    assert.ok(model.pieces[13].label.position.equals(label.position));
  } finally { model.dispose(); }
  assert.equal(allLineMats.length, 0);
  assert.throws(() => createClassicSplit(data, {
    resolution: new THREE.Vector2(1440, 900), allLineMats, lngLatToVec3,
    nameFor: group => group.nameKey, makeLabel() { throw new Error('Canvas unavailable'); },
  }), /Canvas unavailable/);
  assert.equal(allLineMats.length, 0);
});

test('cancelled lazy loads cannot activate shells after returning to another Earth feature', async () => {
  let resolve, loadCount = 0, entered = 0, shown = 0, left = 0;
  const pending = new Promise(done => { resolve = done; });
  const states = [];
  const mode = createPlateModeSwitch({
    load() { loadCount++; return pending; },
    enter() { entered++; }, show() { shown++; }, leave() { left++; }, changed(state) { states.push(state); },
  });
  const first = mode.setActive(true);
  await Promise.resolve();
  assert.ok(mode.state().loading);
  await mode.setActive(false);
  resolve({ root: 'cached' });
  assert.equal(await first, false);
  assert.equal(shown, 0);
  assert.equal(left, 1);
  assert.equal(mode.state().active, false);
  assert.ok(await mode.setActive(true));
  assert.equal(loadCount, 1);
  assert.equal(entered, 2);
  assert.equal(shown, 1);
  assert.ok(states.some(state => state.ready));
});

test('rapid boundary / shell / boundary / shell clicks honour only the latest request', async () => {
  let resolve, shown = 0;
  const pending = new Promise(done => { resolve = done; });
  const mode = createPlateModeSwitch({ load: () => pending, enter() {}, leave() {}, changed() {}, show() { shown++; } });
  const a = mode.setActive(true);
  await mode.setActive(false);
  const b = mode.setActive(true);
  resolve({});
  assert.equal(await a, false);
  assert.equal(await b, true);
  assert.equal(shown, 1);
});

test('load failures return to boundary view, retain a useful error, and support retry', async () => {
  let attempts = 0, left = 0;
  const mode = createPlateModeSwitch({
    load() { if (++attempts === 1) throw new Error('offline'); return {}; },
    enter() {}, leave() { left++; }, show() {}, changed() {},
  });
  assert.equal(await mode.setActive(true), false);
  assert.equal(mode.state().active, false);
  assert.match(mode.state().error.message, /offline/);
  assert.equal(left, 1);
  assert.equal(await mode.setActive(true), true);
  assert.equal(mode.state().error, null);
});

test('the actual app handoff restores camera, overlay visibility, rotation and pause state', () => {
  const source = read('../../../app.js');
  const fragment = source.slice(source.indexOf('let plateSceneSnapshot ='), source.indexOf('/* Navigation */'));
  assert.ok(fragment.includes('function leavePlateShells'));
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) {
      const classes = new Set();
      elements.set(id, { style: { display: '' }, classList: {
        contains: key => classes.has(key), remove: key => classes.delete(key),
        toggle(key, value) { if (value) classes.add(key); else classes.delete(key); },
      } });
    }
    return elements.get(id);
  };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(.5, .4, 3.7);
  const controls = {
    target: new THREE.Vector3(.1, .2, .3), minDistance: 2, maxDistance: 10, enablePan: true,
    enabled: false, enableDamping: true, update() {},
  };
  const groups = Array.from({ length: 4 }, () => new THREE.Group());
  groups.forEach((group, index) => { group.visible = index % 2 === 0; });
  const earth = new THREE.Group();
  earth.rotation.y = .7;
  element('ep-show-plates').classList.toggle('active', true);
  const context = vm.createContext({
    camera, controls, earth,
    boundaryGroup: groups[0], volcanoGroup: groups[1], earthquakeGroup: groups[2], gridGroup: groups[3],
    interior: { interiorMode: false }, magneticMode: false, magneticGroup: new THREE.Group(),
    split: { splitParent: new THREE.Group() }, pauseBtn: { disabled: false },
    document: { getElementById: element, body: { style: {} } }, clearTimeout() {}, hideKC() {},
    toggleMagnetic() {}, t: key => key, flushOrbitMotion,
    autoRotate: true, manualPause: false, savedView: { saved: true }, navAnim: {}, idleTimer: 0,
  });
  let resumeIdle;
  context.setTimeout = (callback, delay) => { assert.equal(delay, 3000); resumeIdle = callback; return 1; };
  vm.runInContext(fragment, context);
  const savedCamera = camera.position.clone(), savedTarget = controls.target.clone();
  for (let count = 0; count < 4; count++) {
    const [wasAuto, wasPaused] = [[true, false], [false, true], [false, false], [true, false]][count];
    context.autoRotate = wasAuto;
    context.manualPause = wasPaused;
    context.enterPlateShells();
    assert.ok(groups.every(group => !group.visible));
    assert.equal(context.pauseBtn.disabled, true);
    assert.equal(context.autoRotate, false);
    assert.equal(controls.enabled, true);
    earth.visible = false; earth.rotation.y = 1.8;
    camera.position.set(5, 6, 7); controls.target.set(1, 2, 3);
    controls.minDistance = .08; controls.maxDistance = 18; camera.near = .005;
    context.leavePlateShells();
    assert.ok(camera.position.equals(savedCamera));
    assert.ok(controls.target.equals(savedTarget));
    assert.equal(camera.near, .1);
    assert.equal(earth.visible, true);
    assert.equal(earth.rotation.y, .7);
    assert.equal(controls.enablePan, true);
    assert.equal(controls.minDistance, 2);
    assert.equal(controls.maxDistance, 10);
    assert.equal(controls.enableDamping, true);
    assert.equal(context.autoRotate, wasAuto);
    assert.equal(context.manualPause, wasPaused);
    assert.equal(context.pauseBtn.disabled, false);
    assert.deepEqual(groups.map(group => group.visible), [true, false, true, false]);
    assert.equal(element('ep-show-plates').classList.contains('active'), true);
    if (!wasAuto && !wasPaused) { resumeIdle(); assert.equal(context.autoRotate, true); }
  }
  context.enterPlateShells();
  camera.position.set(.8, .6, 4.2); controls.target.set(.2, .1, -.1); earth.rotation.y = .3;
  context.leavePlateShells({ preserveView: true });
  assert.ok(camera.position.equals(new THREE.Vector3(.8, .6, 4.2)));
  assert.ok(controls.target.equals(new THREE.Vector3(.2, .1, -.1)));
  assert.equal(earth.rotation.y, .3);
  assert.equal(controls.enablePan, true);
});

test('public UI provides same-page modes, shared navigation, auxiliary settings and honest scientific notes', () => {
  const html = read('../../../index.html');
  for (const id of ['plate-shell-settings', 'plate-shell-labels', 'plate-boundary-controls',
    'plate-distance', 'plate-texture', 'plate-names', 'plate-micro', 'plate-overview',
    'plate-classic-controls', 'split-btn']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /data-plate-mode="boundary"[^>]*aria-pressed="true"/);
  assert.match(html, /data-plate-mode="shell"[^>]*aria-pressed="false"/);
  assert.match(html, /壳层厚度与分离距离为夸张示意/);
  assert.match(html, /教学合并组不表示单一刚性板块/);
  assert.match(html, /原版动效：彩色轮廓向外分离，地球渐隐/);
  assert.doesNotMatch(html, /exports\/plates_3d|<iframe|id="split-section"/);
  const split = read('./split.js');
  assert.match(split, /import\('\.\/shell-model\.js'\)/);
  assert.doesNotMatch(split, /exports\/|learning\//);
  assert.match(sourceSafe(), /interior\.interiorMode \|\| split\.splitActive/);
});
function sourceSafe() { return read('../../../app.js'); }

test('actual split UI keeps classic outlines separate from shells, supports interruption, and restores state', async t => {
  let clock = 0, reducedMotion = false;
  t.mock.method(performance, 'now', () => clock);
  class Element extends EventTarget {
    constructor() {
      super();
      this.dataset = {}; this.children = []; this.hidden = false; this.disabled = false;
      this.checked = true; this.value = '28'; this.attributes = {};
      this.style = { setProperty() {} };
      const classes = new Set();
      this.classList = {
        toggle(key, active) { if (active) classes.add(key); else classes.delete(key); },
        contains: key => classes.has(key), remove: key => classes.delete(key),
      };
    }
    append(...items) { this.children.push(...items); }
    setAttribute(key, value) { this.attributes[key] = value; }
    querySelectorAll() { return this.children; }
  }
  const elements = new Map();
  const $ = id => { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); };
  const modeButtons = ['boundary', 'shell'].map(value => {
    const el = new Element(); el.dataset.plateMode = value; return el;
  });
  const viewButtons = [80, -100].map(value => {
    const el = new Element(); el.dataset.plateView = value; return el;
  });
  const settings = ['plate-distance', 'plate-assemble', 'plate-expand', 'plate-texture', 'plate-names', 'plate-micro'];
  $('plate-shell-settings').children = settings.map($).concat(viewButtons);
  $('plate-grid').children = PLATE_GROUPS.map(group => {
    const el = new Element(); el.dataset.plateId = group.id; return el;
  });
  const saved = Object.fromEntries(['document', 'window', 'localStorage', 'fetch', 'innerWidth', 'innerHeight'].map(key => [key, globalThis[key]]));
  const originalLoader = THREE.TextureLoader.prototype.loadAsync;
  let requests = 0, textures = 0, selectedId = null, entered = 0, left = 0, earthVisible = true;
  try {
    globalThis.localStorage = { getItem: () => 'zh', setItem() {} };
    globalThis.innerWidth = 1440; globalThis.innerHeight = 900;
    globalThis.window = new EventTarget();
    window.matchMedia = () => ({ matches: reducedMotion });
    globalThis.document = {
      getElementById: $,
      createElement(tag) {
        if (tag !== 'canvas') return new Element();
        return {
          getContext: () => ({
            measureText: text => ({ width: text.length * 18 }),
            beginPath() {}, moveTo() {}, arcTo() {}, fill() {}, stroke() {}, fillText() {},
          }),
        };
      },
      querySelector: selector => selector === '.earth-footer-hint' ? $('footer-hint') : $('mode-group'),
      querySelectorAll(selector) {
        if (selector === '[data-plate-mode]') return modeButtons;
        if (selector === '[data-plate-view]') return viewButtons;
        return [];
      },
    };
    globalThis.fetch = async () => { requests++; return { ok: true, json: async () => data }; };
    THREE.TextureLoader.prototype.loadAsync = async () => {
      textures++;
      const texture = new THREE.Texture();
      texture.image = { width: 8192, height: 4096 };
      return texture;
    };
    const camera = new THREE.PerspectiveCamera(45, 1440 / 900, .1, 1000);
    camera.position.set(0, 0, 3);
    const controls = {
      target: new THREE.Vector3(), minDistance: 2, maxDistance: 10, enableDamping: true,
      update() { camera.lookAt(this.target); camera.updateMatrixWorld(); },
    };
    const { init } = await import('./split.js');
    const boundaryGroup = new THREE.Group(), gridGroup = new THREE.Group(), allLineMats = [];
    const earthMat = { uniforms: { uOpacity: { value: 1 } } };
    const split = await init({
      scene: new THREE.Scene(), camera, controls, TILT: .408,
      resolution: new THREE.Vector2(1440, 900), allLineMats, lngLatToVec3,
      renderer: { capabilities: { maxTextureSize: 8192, getMaxAnisotropy: () => 16 } },
    }, {
      boundaryGroup, gridGroup, earthMat,
      plates: { clearPlateHighlight() {}, clearBoundaryFilter() {}, setSelectedPlate(id) { selectedId = id; } },
      enterPlateShells() { entered++; }, showPlateShells() { earthVisible = false; },
      leavePlateShells() { left++; earthVisible = true; },
    });
    assert.equal(requests, 0);
    assert.ok(modeButtons.every(button => button.disabled));
    split.enable();
    assert.ok(modeButtons.every(button => !button.disabled));
    assert.ok(await split.setMode(true));
    assert.equal(requests, 1);
    assert.equal(textures, 2);
    assert.equal(earthVisible, false);
    assert.equal($('plate-boundary-controls').hidden, true);
    assert.equal($('plate-shell-settings').hidden, false);
    assert.equal(modeButtons[1].attributes['aria-pressed'], 'true');
    const root = split.splitParent.children[0];
    const pieces = root.children.slice(1);
    const tick = ms => { clock += ms; split.updateSplit(clock); };
    const radius = () => pieces[13].position.length();
    assert.ok(pieces.every(piece => piece.position.length() === 0));
    const openingCamera = camera.position.clone();
    tick(500);
    assert.ok(Math.abs(radius() - .14) < 1e-7);
    assert.equal(pieces[14].position.length(), 0); // Other microplates never move.
    assert.ok(await split.setMode(true)); // Repeated click does not replay from zero.
    assert.ok(Math.abs(radius() - .14) < 1e-7);
    tick(500);
    assert.ok(Math.abs(radius() - .28) < 1e-7);
    assert.ok(camera.position.equals(openingCamera));
    split.selectPlate(14);
    assert.equal(selectedId, 14);
    assert.deepEqual(pieces.map((piece, index) => piece.visible ? index + 1 : 0).filter(Boolean), [14]);
    assert.equal($('plate-distance').disabled, true);
    split.updateSplit();
    assert.match($('plate-shell-labels').children[13].textContent, /索马里/);
    assert.equal($('plate-shell-labels').children[13].hidden, false);
    split.selectPlate(14);
    assert.equal(selectedId, null);
    assert.ok(pieces.every(piece => piece.visible));
    assert.equal($('plate-distance').disabled, false);
    tick(1000);
    $('plate-micro').checked = false;
    $('plate-micro').dispatchEvent(new Event('change'));
    assert.equal(pieces[14].visible, false);
    assert.equal(pieces[13].visible, true);
    $('plate-texture').checked = false;
    $('plate-texture').dispatchEvent(new Event('change'));
    assert.ok(pieces.every(piece => piece.children[0].material.uniforms.uTextured.value === 0));
    $('plate-names').checked = false;
    $('plate-names').dispatchEvent(new Event('change'));
    assert.equal($('plate-shell-labels').hidden, true);
    const { setLang } = await import('../../../i18n/lang.js');
    setLang('en');
    assert.match($('plate-shell-labels').children[13].textContent, /Somalia Plate/);
    $('plate-assemble').dispatchEvent(new Event('click'));
    assert.equal($('plate-distance').value, '0');
    assert.ok(Math.abs(radius() - .28) < 1e-7); // No instantaneous collapse.
    tick(400);
    const mergingRadius = radius();
    assert.ok(mergingRadius > 0 && mergingRadius < .28);
    // Auxiliary controls must not snap the in-flight geometry to its target.
    $('plate-texture').checked = true;
    $('plate-texture').dispatchEvent(new Event('change'));
    assert.equal(radius(), mergingRadius);
    $('plate-expand').dispatchEvent(new Event('click'));
    assert.equal(radius(), mergingRadius);
    tick(500);
    assert.ok(radius() > mergingRadius && radius() < .28);
    tick(500);
    assert.ok(Math.abs(radius() - .28) < 1e-7);
    $('plate-assemble').dispatchEvent(new Event('click'));
    tick(1000);
    assert.ok(pieces.every(piece => piece.position.length() === 0));
    $('plate-expand').dispatchEvent(new Event('click'));
    tick(500);
    assert.ok(radius() > 0 && radius() < .28);
    tick(500);
    assert.ok(Math.abs(pieces[13].position.length() - .28) < 1e-7);
    $('plate-assemble').dispatchEvent(new Event('click'));
    tick(200);
    $('plate-distance').value = '47';
    $('plate-distance').dispatchEvent(new Event('input'));
    assert.ok(Math.abs(radius() - .47) < 1e-7);
    tick(1500);
    assert.ok(Math.abs(radius() - .47) < 1e-7);
    const closing = split.setMode(false);
    assert.equal(split.splitActive, true); // Keep rendering until pieces reassemble.
    assert.equal(earthVisible, false);
    assert.equal($('plate-shell-status').hidden, false);
    assert.equal($('plate-distance').disabled, true);
    assert.equal(split.setMode(false), closing);
    tick(500);
    const interruptedRadius = radius();
    assert.ok(interruptedRadius > 0 && interruptedRadius < .47);
    const closingCamera = camera.position.clone();
    assert.ok(await split.setMode(true)); // Reverse a pending mode exit in place.
    await closing;
    assert.equal(radius(), interruptedRadius);
    assert.equal($('plate-shell-status').hidden, true);
    tick(1000);
    assert.ok(Math.abs(radius() - .47) < 1e-7);
    assert.ok(camera.position.equals(closingCamera));
    const finalClose = split.setMode(false);
    tick(1000);
    await finalClose;
    assert.ok(pieces.every(piece => piece.position.length() === 0));
    assert.equal(earthVisible, true);
    assert.equal(split.splitParent.visible, false);
    assert.equal($('plate-shell-settings').hidden, true);
    assert.equal($('plate-boundary-controls').hidden, false);
    assert.equal(modeButtons[0].attributes['aria-pressed'], 'true');
    assert.ok(await split.setMode(true));
    assert.equal(requests, 1);
    assert.equal(textures, 2);
    split.selectPlate(7);
    assert.ok(controls.minDistance < 2);
    assert.ok(camera.near < .1);
    const escape = () => {
      const event = new Event('keydown', { cancelable: true });
      Object.defineProperty(event, 'key', { value: 'Escape' });
      window.dispatchEvent(event);
      assert.equal(event.defaultPrevented, true);
    };
    escape();
    assert.equal(selectedId, null);
    assert.equal(split.splitActive, true);
    escape();
    assert.equal(split.splitActive, false);
    assert.ok(await split.setMode(true));
    tick(350);
    const cancelledExit = split.setMode(false);
    split.forceComplete(); // Switching to another feature must not wait for animation.
    await cancelledExit;
    assert.equal(split.splitActive, false);
    assert.equal(split.splitParent.visible, false);
    tick(2000);
    assert.equal(earthVisible, true);
    assert.ok(await split.setMode(true));
    split.reset();
    assert.equal(split.splitActive, false);
    assert.equal($('plate-distance').value, '28');
    assert.ok(['plate-texture', 'plate-names', 'plate-micro'].every(id => $(id).checked));
    reducedMotion = true;
    assert.ok(await split.setMode(true));
    assert.ok(Math.abs(radius() - .28) < 1e-7);
    $('plate-assemble').dispatchEvent(new Event('click'));
    assert.ok(pieces.every(piece => piece.position.length() === 0));
    $('plate-expand').dispatchEvent(new Event('click'));
    assert.ok(Math.abs(radius() - .28) < 1e-7);
    await split.setMode(false);
    assert.equal(split.splitActive, false);
    assert.equal(earthVisible, true);
    assert.equal(requests, 1);
    assert.equal(textures, 2);
    assert.equal(entered, 5);
    assert.equal(left, 5);
    reducedMotion = false;
    const classicCamera = camera.position.clone(), classicTarget = controls.target.clone();
    assert.ok(await split.toggleSplit());
    assert.equal(split.splitActive, true);
    assert.equal(split.shellActive, false);
    assert.equal(earthVisible, true);
    assert.equal(root.visible, false);
    assert.equal($('plate-classic-controls').hidden, false);
    assert.equal($('split-btn').dataset.i18n, 'p.mergePlates');
    assert.equal($('plate-shell-settings').hidden, true);
    const classicRoot = split.splitParent.children[1];
    assert.equal(classicRoot.visible, true);
    assert.equal(classicRoot.children.length, 14);
    assert.equal(earthMat.uniforms.uOpacity.value, 1);
    const classicRadius = () => classicRoot.children[13].position.length();
    for (let i = 0; i < 28; i++) tick(1000 / 60);
    assert.ok(classicRadius() > .6 && classicRadius() < 1.2);
    assert.ok(earthMat.uniforms.uOpacity.value < .7 && earthMat.uniforms.uOpacity.value > .4);
    assert.equal(boundaryGroup.visible, false);
    const openingRadius = classicRadius();
    await split.toggleSplit(); // Reverse at the current progress, as in the original.
    assert.equal(classicRadius(), openingRadius);
    for (let i = 0; i < 14; i++) tick(1000 / 60);
    assert.ok(classicRadius() < openingRadius);
    await split.toggleSplit();
    for (let i = 0; i < 56; i++) tick(1000 / 60);
    assert.ok(Math.abs(classicRadius() - 1.2) < 1e-7);
    assert.equal(earthMat.uniforms.uOpacity.value, .4);
    assert.ok(camera.position.equals(classicCamera));
    assert.ok(controls.target.equals(classicTarget));
    setLang('zh');
    assert.match($('split-btn').textContent, /合并板块/);
    assert.equal(classicRoot.children[13].children[2].scale.x, .4);
    await split.toggleSplit();
    for (let i = 0; i < 56; i++) tick(1000 / 60);
    assert.equal(split.splitActive, false);
    assert.equal(classicRoot.visible, false);
    assert.equal(earthMat.uniforms.uOpacity.value, 1);
    assert.equal($('split-btn').dataset.i18n, 'p.splitPlates');
    assert.equal($('split-btn').attributes['aria-pressed'], 'false');
    assert.ok(camera.position.equals(classicCamera));
    assert.equal(requests, 1); // Both visualizations share the corrected geometry.
    assert.equal(textures, 2); // Classic outlines do not load shell texture assets.
    await split.toggleSplit();
    for (let i = 0; i < 10; i++) tick(1000 / 60);
    assert.ok(await split.setMode(true));
    assert.equal(earthMat.uniforms.uOpacity.value, 1);
    assert.equal(classicRoot.visible, false);
    assert.equal(root.visible, true);
    assert.equal(earthVisible, false);
    assert.equal($('plate-classic-controls').hidden, true);
    split.selectPlate(14);
    assert.equal(selectedId, 14);
    assert.deepEqual(pieces.map((piece, index) => piece.visible ? index + 1 : 0).filter(Boolean), [14]);
    await split.toggleSplit();
    assert.equal(root.visible, false);
    assert.equal(classicRoot.visible, true);
    assert.equal(earthVisible, true);
    tick(16);
    split.forceComplete();
    assert.equal(earthMat.uniforms.uOpacity.value, 1);
    assert.equal(split.splitActive, false);
    assert.equal(split.splitParent.visible, false);
    tick(2000);
    assert.equal(classicRoot.visible, false);
    const cancelledClassic = split.toggleSplit();
    await split.toggleSplit(); // Cancel even a cached asynchronous activation.
    assert.equal(await cancelledClassic, false);
    assert.equal(split.splitActive, false);
    assert.equal(earthMat.uniforms.uOpacity.value, 1);
    reducedMotion = true;
    await split.toggleSplit();
    tick(16);
    assert.ok(Math.abs(classicRadius() - 1.2) < 1e-7);
    await split.toggleSplit();
    tick(16);
    assert.equal(split.splitActive, false);
    assert.equal(earthMat.uniforms.uOpacity.value, 1);
    $('split-btn').dispatchEvent(new Event('click'));
    assert.equal(split.splitActive, true);
    await split.toggleSplit();
    assert.equal(split.splitActive, false);
    assert.equal(entered, left);
    classicRoot.traverse(object => {
      object.geometry?.dispose();
      object.material?.map?.dispose();
      object.material?.dispose();
    });
    root.traverse(object => {
      object.geometry?.dispose();
      object.material?.dispose();
    });
  } finally {
    THREE.TextureLoader.prototype.loadAsync = originalLoader;
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  }
});
