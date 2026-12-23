import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { City } from "./types";

const FOV = 30;
const TALLEST = 0.46; // height of the top city's column, in globe radii
const FLIGHT = 1200; // ms
const COLUMN = new THREE.Color("#0b7a59");
const QUIET = new THREE.Color("#a9cdbf");
const CHOSEN = new THREE.Color("#083b2c");

const toVector = (lat: number, lng: number) => {
  const a = THREE.MathUtils.degToRad(lat);
  const b = THREE.MathUtils.degToRad(lng);
  return new THREE.Vector3(Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b));
};
const easeInOut = (t: number) => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2);

type Options = {
  canvasBox: HTMLElement;
  labels: HTMLElement; // children carry data-city and follow their city
  cities: Record<string, City>;
  onHover: (city: string | null) => void;
  onPick: (city: string | null) => void;
};

export function createGlobe({ canvasBox, labels, cities, onHover, onPick }: Options) {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ids = Object.keys(cities);
  const index = new Map(ids.map((id, i) => [id, i]));
  const dirs = ids.map((id) => toVector(cities[id].lat, cities[id].lng));
  const goals = new Float32Array(ids.length);
  const heights = new Float32Array(ids.length);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  canvasBox.append(renderer.domElement);
  const canvas = renderer.domElement;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 30);
  scene.add(camera);

  // The lights ride with the camera, so the globe is always lit from the upper left.
  scene.add(new THREE.HemisphereLight("#ffffff", "#cfe0d9", 1.9));
  const sun = new THREE.DirectionalLight("#ffffff", 1.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.normalBias = 0.012;
  sun.shadow.intensity = 0.5;
  Object.assign(sun.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 0.5, far: 8 });
  scene.add(sun, sun.target);

  const map = new THREE.TextureLoader().load("/earth.webp");
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const earth = new THREE.Mesh(
    new THREE.SphereGeometry(1, 128, 96),
    new THREE.MeshPhysicalMaterial({ map, roughness: 0.62, clearcoat: 0.35, clearcoatRoughness: 0.45 }),
  );
  earth.rotation.y = -Math.PI / 2; // puts longitude 0 on +z, where toVector expects it
  earth.receiveShadow = true;
  scene.add(earth);

  const columns = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(1, 1, 1, 18).translate(0, 0.5, 0),
    new THREE.MeshStandardMaterial({ roughness: 0.38 }),
    ids.length,
  );
  columns.castShadow = columns.receiveShadow = true;
  columns.frustumCulled = false;
  const turns = dirs.map((d) => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d));
  const colors = ids.map(() => COLUMN.clone());
  scene.add(columns);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.94, 1, 72),
    new THREE.MeshBasicMaterial({ color: CHOSEN, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
  );
  ring.visible = false;
  scene.add(ring);
  let ringAge = 1;

  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableDamping = !still;
  controls.dampingFactor = 0.06;
  controls.minDistance = 1.7;
  controls.autoRotate = !still;
  controls.autoRotateSpeed = 0.3;

  let w = 1;
  let h = 1;
  let home = 4;
  let flight: { from: THREE.Spherical; to: THREE.Spherical; began: number } | null = null;

  function resize() {
    w = canvasBox.clientWidth;
    h = canvasBox.clientHeight;
    if (!w || !h) return;
    // A narrow box leaves no room beside the globe for the tallest column, so the globe sits smaller there.
    const fit = (Math.min(w, h) * (w < h * 1.2 ? 0.68 : 0.78)) / h;
    const before = home;
    home = 1 / Math.sin(Math.atan(Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * fit));
    controls.maxDistance = home * 1.4;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    camera.position.multiplyScalar(home / before);
    renderer.setSize(w, h);
  }
  // Between the US and Europe, where most of the money is.
  camera.position.copy(toVector(34, -40)).multiplyScalar(home);
  resize();
  const watcher = new ResizeObserver(resize);
  watcher.observe(canvasBox);

  function fly(to: THREE.Spherical) {
    controls.autoRotate = false;
    if (still) {
      camera.position.setFromSpherical(to);
      return;
    }
    const from = new THREE.Spherical().setFromVector3(camera.position);
    const turn = Math.PI * 2;
    to.theta = from.theta + ((((to.theta - from.theta + Math.PI) % turn) + turn) % turn) - Math.PI;
    flight = { from, to, began: performance.now() };
  }
  controls.addEventListener("start", () => {
    flight = null;
    controls.autoRotate = false;
  });

  // Nearest column within reach of the pointer, measured on screen so thin columns are easy to hit.
  const base = new THREE.Vector3();
  const tip = new THREE.Vector3();
  const onScreen = (v: THREE.Vector3) => v.project(camera).set(((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h, 0);
  const faces = (i: number) => dirs[i].dot(camera.position) > 1.02;
  function cityAt(e: PointerEvent) {
    const box = canvas.getBoundingClientRect();
    const at = new THREE.Vector3(e.clientX - box.left, e.clientY - box.top, 0);
    let best = e.pointerType === "touch" ? 24 : 10;
    let found: string | null = null;
    const near = new THREE.Vector3();
    for (let i = 0; i < ids.length; i++) {
      if (!goals[i] || !faces(i)) continue;
      onScreen(base.copy(dirs[i]));
      onScreen(tip.copy(dirs[i]).multiplyScalar(1 + goals[i]));
      // Taller columns win near-ties, so a hub is not hidden by its suburbs.
      const gap = new THREE.Line3(base, tip).closestPointToPoint(at, true, near).distanceTo(at) - goals[i] * 12;
      if (gap < best) [best, found] = [gap, ids[i]];
    }
    return found;
  }
  let hovered: string | null = null;
  const hover = (id: string | null) => {
    if (id === hovered) return;
    hovered = id;
    canvas.style.cursor = id ? "pointer" : "";
    onHover(id);
  };
  let pressed = { x: 0, y: 0 };
  canvas.addEventListener("pointermove", (e) => {
    if (!e.buttons && e.pointerType !== "touch") hover(cityAt(e));
  });
  canvas.addEventListener("pointerleave", () => hover(null));
  canvas.addEventListener("pointerdown", (e) => (pressed = { x: e.clientX, y: e.clientY }));
  canvas.addEventListener("pointerup", (e) => {
    if (Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < 6) onPick(cityAt(e));
  });

  let focused = -1;
  let width = 0;
  let last = performance.now();
  const matrix = new THREE.Matrix4();
  const size = new THREE.Vector3();
  const side = new THREE.Vector3();

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    // Values chase their goals, so a change halfway through never jumps or restarts.
    const chase = (speed: number) => (still ? 1 : 1 - Math.exp(-dt * speed));

    if (flight) {
      const t = Math.min((now - flight.began) / FLIGHT, 1);
      const k = easeInOut(t);
      const { from, to } = flight;
      camera.position.setFromSphericalCoords(
        THREE.MathUtils.lerp(from.radius, to.radius, k),
        THREE.MathUtils.lerp(from.phi, to.phi, k),
        THREE.MathUtils.lerp(from.theta, to.theta, k),
      );
      if (t === 1) flight = null;
    }
    const distance = camera.position.length();
    controls.rotateSpeed = Math.min(1, (distance - 1) / (home - 1));
    controls.update(dt);
    camera.updateMatrixWorld();
    side.setFromMatrixColumn(camera.matrixWorld, 0);
    sun.position.copy(camera.position).setLength(3.2).addScaledVector(side, -2.1).addScaledVector(camera.up, 2.3);

    const grow = chase(6);
    width = 0.0075 * Math.min(1.1, (distance - 1) / (home - 1) + 0.1);
    for (let i = 0; i < ids.length; i++) {
      heights[i] += (goals[i] - heights[i]) * grow;
      const tall = heights[i];
      const r = tall < 0.0008 ? 0 : width * (0.55 + (1.5 * tall) / TALLEST);
      columns.setMatrixAt(i, matrix.compose(dirs[i], turns[i], size.set(r, tall, r)));
      colors[i].lerp(i === focused ? CHOSEN : focused < 0 ? COLUMN : QUIET, chase(10));
      columns.setColorAt(i, colors[i]);
    }
    columns.instanceMatrix.needsUpdate = true;
    columns.instanceColor!.needsUpdate = true;

    ringAge = Math.min(1, ringAge + dt / 0.9);
    ring.visible = ringAge < 1;
    ring.scale.setScalar(0.02 + 0.2 * (1 - (1 - ringAge) ** 3));
    ring.material.opacity = 1 - ringAge;

    const boxes: { x: number; y: number; w: number; h: number }[] = [];
    for (const label of labels.children as HTMLCollectionOf<HTMLElement>) {
      const i = index.get(label.dataset.city!)!;
      onScreen(tip.copy(dirs[i]).multiplyScalar(1.01 + heights[i]));
      const box = { x: 0, y: 0, w: label.offsetWidth + 10, h: label.offsetHeight + 6 };
      const x = THREE.MathUtils.clamp(tip.x, box.w / 2 + 4, w - box.w / 2 - 4);
      const y = Math.max(tip.y, box.h + 12);
      box.x = x - box.w / 2;
      box.y = y - 8 - box.h;
      label.style.transform = `translate(${x}px, ${y}px) translate(-50%, calc(-100% - 8px))`;
      const clash = boxes.some(
        (b) => box.x < b.x + b.w && b.x < box.x + box.w && box.y < b.y + b.h && b.y < box.y + box.h,
      );
      const show = faces(i) && heights[i] > 0.003 && ("strong" in label.dataset || !clash);
      if (show) boxes.push(box);
      label.style.opacity = show ? "1" : "0";
    }
    renderer.render(scene, camera);
  });

  return {
    /** Column heights follow the square root, so one huge hub does not flatten the rest. */
    setValues(values: Map<string, number>, most: number) {
      ids.forEach((id, i) => {
        const n = values.get(id) ?? 0;
        // Cube root: San Francisco's $255B is not drawn twelve times London's $20B, so other cities stay readable.
        goals[i] = n && 0.006 + TALLEST * Math.cbrt(Math.min(1, n / most));
      });
    },
    focus(city: string | null) {
      focused = city ? index.get(city)! : -1;
      if (!city) return;
      ring.position.copy(dirs[focused]).multiplyScalar(1.003);
      ring.lookAt(0, 0, 0);
      ringAge = still ? 1 : 0;
      const to = new THREE.Spherical().setFromVector3(dirs[focused]);
      // Look from slightly south, so the column leans into view instead of at the camera.
      to.phi = Math.min(to.phi + 0.42, Math.PI - 0.3);
      to.radius = 1 + (home - 1) * 0.88;
      fly(to);
    },
    home() {
      fly(new THREE.Spherical(home, 1.15, new THREE.Spherical().setFromVector3(camera.position).theta));
    },
    destroy() {
      renderer.setAnimationLoop(null);
      watcher.disconnect();
      controls.dispose();
      for (const mesh of [earth, columns, ring]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      columns.dispose();
      sun.shadow.dispose();
      map.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
