import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { PLATE_GROUPS } from './plate-groups.js';

// The pre-upgrade visual recipe: glowing outlines move out by 1.2 Earth radii,
// while the original globe fades to 0.4. Keep the corrected 14-group geometry.
export const CLASSIC_DISTANCE = 1.2;
export const CLASSIC_STEP = .018;
const BOUNDARY_R = 1.003;

function makeTextSprite(text, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 42px PingFang SC,sans-serif';
  const width = ctx.measureText(text).width;
  const x = (512 - width) / 2 - 20, w = width + 40;
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.beginPath(); ctx.moveTo(x + 10, 10);
  ctx.arcTo(x + w, 10, x + w, 108, 10); ctx.arcTo(x + w, 108, x, 108, 10);
  ctx.arcTo(x, 108, x, 10, 10); ctx.arcTo(x, 10, x + w, 10, 10);
  ctx.fill(); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 60);
  const texture = new THREE.CanvasTexture(canvas);
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
}

export function createClassicSplit(data, {
  resolution, allLineMats, lngLatToVec3, nameFor, makeLabel = makeTextSprite,
}) {
  const shapes = PLATE_GROUPS.map(group => {
    const shape = data.groups.find(item => item.id === group.id);
    if (!shape || shape.codes.join(',') !== group.codes.join(',')) throw new Error('Classic plate group mismatch');
    return shape;
  });
  const root = new THREE.Group();
  root.visible = false;
  const pieces = [];
  try {
    for (const [index, group] of PLATE_GROUPS.entries()) {
      const shape = shapes[index];
      const object = new THREE.Group();
      root.add(object); // Also reachable for cleanup if creating a label fails.
      const positions = [];
      for (const edge of shape.edges) {
        for (const [lon, lat] of edge) positions.push(...lngLatToVec3(lon, lat, BOUNDARY_R));
      }
      for (const [linewidth, opacity, depthWrite] of [[2.5, .85, true], [6, .2, false]]) {
        const geometry = new LineSegmentsGeometry();
        geometry.setPositions(positions);
        const material = new LineMaterial({ color: group.color, linewidth, opacity, transparent: true, depthWrite, resolution });
        const line = new LineSegments2(geometry, material);
        line.computeLineDistances();
        object.add(line);
        allLineMats.push(material);
      }
      const label = makeLabel(nameFor(group), group.color);
      label.position.copy(lngLatToVec3(group.lng, group.lat, BOUNDARY_R + .05));
      label.scale.set(.4, .1, 1);
      object.add(label);
      const targetOffset = lngLatToVec3(group.lng, group.lat, 1).normalize().multiplyScalar(CLASSIC_DISTANCE);
      pieces.push({ id: group.id, object, label, targetOffset, group });
    }
  } catch (error) { dispose(); throw error; }
  function update(progress) {
    const ease = progress * progress * (3 - 2 * progress);
    for (const piece of pieces) piece.object.position.copy(piece.targetOffset).multiplyScalar(ease);
    return 1 - ease * .6;
  }
  function updateNames() {
    for (const piece of pieces) {
      const next = makeLabel(nameFor(piece.group), piece.group.color);
      next.position.copy(piece.label.position); next.scale.copy(piece.label.scale);
      piece.object.remove(piece.label);
      piece.label.material.map.dispose(); piece.label.material.dispose();
      piece.object.add(next); piece.label = next;
    }
  }
  function dispose() {
    root.traverse(object => {
      if (!object.isSprite) object.geometry?.dispose(); // Sprite geometry is shared by Three.js.
      if (!object.material) return;
      const index = allLineMats.indexOf(object.material);
      if (index !== -1) allLineMats.splice(index, 1);
      object.material.map?.dispose();
      object.material.dispose();
    });
  }
  return { root, pieces, update, updateNames, dispose };
}
