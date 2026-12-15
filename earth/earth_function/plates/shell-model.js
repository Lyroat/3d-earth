import * as THREE from 'three';
import { PLATE_GROUPS, OTHER_PLATE_ID } from './plate-groups.js';

export function platePoint(lon, lat) {
  lon *= Math.PI / 180;
  lat *= Math.PI / 180;
  return new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon));
}

export function validateShellData(data) {
  if (data.group_count !== PLATE_GROUPS.length || data.other_id !== OTHER_PLATE_ID ||
      data.groups.length !== PLATE_GROUPS.length + 1) throw new Error('Plate group count mismatch');
  for (const group of PLATE_GROUPS) {
    const shape = data.groups.find(item => item.id === group.id);
    if (!shape || shape.color !== group.color || shape.codes.join(',') !== group.codes.join(',') ||
        !shape.edges.length) throw new Error(`Plate catalogue mismatch: ${group.id}`);
  }
}

const vertexShader = `
varying vec2 vUv;
varying vec3 vNormalView;
void main() {
  vUv = uv;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;
const fragmentShader = `
uniform sampler2D uIds;
uniform sampler2D uSurface;
uniform float uId;
uniform float uTextured;
uniform float uInside;
uniform vec3 uColor;
varying vec2 vUv;
varying vec3 vNormalView;
void main() {
  float id = floor(texture2D(uIds, vUv).r * 255. + .5);
  if (abs(id - uId) > .1) discard;
  vec3 n = normalize(vNormalView) * (uInside > .5 ? -1. : 1.);
  float key = max(0., dot(n, normalize(vec3(-.45, .65, .62))));
  vec3 base = mix(uColor, texture2D(uSurface, vUv).rgb * .64 + uColor * .36, uTextured);
  vec3 color = uInside > .5 ? uColor * (.28 + .24 * key) : base * (.43 + .68 * key);
  gl_FragColor = vec4(color, 1.);
  #include <colorspace_fragment>
}`;
const wallFragment = `
uniform vec3 uColor;
varying vec3 vNormalView;
void main() {
  float key = abs(dot(normalize(vNormalView), normalize(vec3(-.45, .65, .62))));
  gl_FragColor = vec4(uColor * (.24 + .34 * key), 1.);
  #include <colorspace_fragment>
}`;

function sideGeometry(edges, radius) {
  const vertices = [], normals = [];
  for (const [a, b] of edges) {
    const pa = platePoint(...a), pb = platePoint(...b);
    const ia = pa.clone().multiplyScalar(radius), ib = pb.clone().multiplyScalar(radius);
    const normal = new THREE.Vector3().crossVectors(pb.clone().sub(pa), pa).normalize();
    for (const point of [pa, pb, ib, pa, ib, ia]) {
      vertices.push(...point); normals.push(...normal);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
}

export function overviewDistance(camera, explosion) {
  const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
  const limitingFov = Math.min(halfFov, Math.atan(Math.tan(halfFov) * camera.aspect));
  return (1.06 + explosion) / Math.sin(limitingFov) * 1.12;
}

export function createShellModel(data, ids, surface) {
  validateShellData(data);
  const root = new THREE.Group();
  const outer = new THREE.SphereGeometry(1, 192, 128);
  const inner = new THREE.SphereGeometry(data.inner_radius, 192, 128);
  const core = new THREE.Mesh(new THREE.SphereGeometry(.93, 48, 32),
    new THREE.MeshBasicMaterial({ color: '#102034' }));
  root.add(core);
  const pieces = data.groups.map(group => {
    const object = new THREE.Group();
    const color = new THREE.Color(group.color);
    const materials = [0, 1].map(inside => new THREE.ShaderMaterial({
      uniforms: {
        uIds: { value: ids }, uSurface: { value: surface }, uId: { value: group.id },
        uTextured: { value: 1 }, uInside: { value: inside }, uColor: { value: color },
      },
      vertexShader, fragmentShader, side: inside ? THREE.BackSide : THREE.FrontSide,
    }));
    object.add(new THREE.Mesh(outer, materials[0]), new THREE.Mesh(inner, materials[1]));
    const wall = new THREE.Mesh(sideGeometry(group.edges, data.inner_radius), new THREE.ShaderMaterial({
      uniforms: { uColor: { value: color } }, vertexShader, fragmentShader: wallFragment,
      side: THREE.DoubleSide,
    }));
    object.add(wall);
    root.add(object);
    return { ...group, center: new THREE.Vector3(...group.center), object, materials, wall };
  });
  function update({ selected = null, explosion = .28, textured = true, micro = true } = {}) {
    core.visible = selected === null;
    for (const plate of pieces) {
      const other = plate.id === data.other_id;
      plate.object.visible = selected === null ? !other || micro : selected === plate.id;
      plate.object.position.copy(plate.center).multiplyScalar(selected === null && !other ? explosion : 0);
      for (const material of plate.materials) material.uniforms.uTextured.value = textured ? 1 : 0;
    }
    root.updateMatrixWorld(true);
  }
  function bounds(id) {
    const plate = pieces.find(item => item.id === id);
    if (!plate || id === data.other_id) return null;
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromBufferAttribute(plate.wall.geometry.attributes.position);
    box.applyMatrix4(plate.wall.matrixWorld);
    return box.getBoundingSphere(new THREE.Sphere());
  }
  function dispose() {
    outer.dispose(); inner.dispose();
    core.geometry.dispose(); core.material.dispose();
    for (const plate of pieces) {
      plate.wall.geometry.dispose(); plate.wall.material.dispose();
      plate.materials.forEach(material => material.dispose());
    }
  }
  update();
  return { root, pieces, update, bounds, dispose };
}
