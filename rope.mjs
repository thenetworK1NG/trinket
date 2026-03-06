import * as THREE from 'https://unpkg.com/three@0.155.0/build/three.module.js?module';
import { OrbitControls } from 'https://unpkg.com/three@0.155.0/examples/jsm/controls/OrbitControls.js?module';
import { GLTFLoader } from 'https://unpkg.com/three@0.155.0/examples/jsm/loaders/GLTFLoader.js?module';

// Rope physics simulation using Verlet integration in Three.js
// This script creates a rope and a pendant at the end

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
// Cap pixel ratio for performance on mobile and set initial size
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);
// Prevent the browser from handling touch gestures (pinch/zoom/scroll) while interacting
renderer.domElement.style.touchAction = 'none';
// Use legacy lights to avoid r155 lighting deprecation warnings
renderer.useLegacyLights = true;

const controls = new OrbitControls(camera, renderer.domElement);

// Rope parameters
const ROPE_SEGMENTS = 20;
const ROPE_LENGTH = 5;
const GRAVITY = new THREE.Vector3(0, -0.02, 0);
// Increase constraint iterations to make the rope effectively inextensible
const CONSTRAINT_ITERATIONS = 24;

// Interaction state
let isDragging = false;
let dragOffset = new THREE.Vector3();
let mouse = new THREE.Vector2();
let raycaster = new THREE.Raycaster();
let dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

function getPointerWorldPosition(event) {
  // Convert pointer to normalized device coordinates
  mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(mouse, camera);
  // Intersect with drag plane
  const intersection = new THREE.Vector3();
  raycaster.ray.intersectPlane(dragPlane, intersection);
  return intersection;
}

function handlePointerDown(event) {
  // Only handle primary pointer
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(mouse, camera);
  const intersects = raycaster.intersectObject(pendant, true);
  if (intersects.length > 0) {
    isDragging = true;
    const targetPointIndex = points.length - 1; // always drag the pendant anchor
    dragPlane.setFromNormalAndCoplanarPoint(
      camera.getWorldDirection(new THREE.Vector3()),
      intersects[0].point
    );
    dragOffset.copy(intersects[0].point).sub(points[targetPointIndex].position);
    window._ropeDragIndex = targetPointIndex;
    controls.enabled = false;
    // preventDefault avoids accidental page scroll on touch devices
    event.preventDefault();
  }
}

function handlePointerMove(event) {
  if (isDragging) {
    let worldPos = getPointerWorldPosition(event).sub(dragOffset);
    const idx = typeof window._ropeDragIndex === 'number' ? window._ropeDragIndex : (points.length - 1);
    const topPos = points[0].position;
    const maxLen = ROPE_LENGTH;
    const vec = new THREE.Vector3().subVectors(worldPos, topPos);
    const dist = vec.length();
    if (dist > maxLen) {
      worldPos = topPos.clone().add(vec.normalize().multiplyScalar(maxLen));
    }
    points[idx].position.copy(worldPos);
    points[idx].prev.copy(worldPos);
    event.preventDefault();
  }
}

function handlePointerUp(event) {
  if (isDragging) {
    for (const p of points) {
      p.prev.copy(p.position);
    }
    isDragging = false;
    controls.enabled = true;
    window._ropeDragIndex = undefined;
    event.preventDefault();
  }
}

// Use pointer events for unified mouse/touch/pen support
window.addEventListener('pointerdown', handlePointerDown, { passive: false });
window.addEventListener('pointermove', handlePointerMove, { passive: false });
window.addEventListener('pointerup', handlePointerUp, { passive: false });
window.addEventListener('pointercancel', handlePointerUp, { passive: false });

// Rope points (Verlet)
class RopePoint {
  constructor(position, pinned = false) {
    this.position = position.clone();
    this.prev = position.clone();
    this.pinned = pinned;
  }
  verlet() {
    if (this.pinned) return;
    const temp = this.position.clone();
    this.position.add(this.position.clone().sub(this.prev)).add(GRAVITY);
    this.prev.copy(temp);
  }
}

// Create rope
const points = [];
for (let i = 0; i <= ROPE_SEGMENTS; i++) {
  const pos = new THREE.Vector3(0, -i * (ROPE_LENGTH / ROPE_SEGMENTS), 0);
  points.push(new RopePoint(pos, i === 0)); // Pin the first point
}

// Rope geometry
const ropeGeometry = new THREE.BufferGeometry();
const ropePositions = new Float32Array((ROPE_SEGMENTS + 1) * 3);
ropeGeometry.setAttribute('position', new THREE.BufferAttribute(ropePositions, 3));
const ropeMaterial = new THREE.LineBasicMaterial({ color: 0x8B4513 });
const ropeLine = new THREE.Line(ropeGeometry, ropeMaterial);
scene.add(ropeLine);
// hide rope visual - we use the chain links instead
ropeLine.visible = false;

// Placeholder pendant and chain containers (will be replaced when GLTFs load)
const pendant = new THREE.Object3D();
pendant.name = 'pendant';
scene.add(pendant);

const chain = new THREE.Object3D();
chain.name = 'chain';
scene.add(chain);

// ring handle (loaded from ring.glb) — will be positioned at the top rope point
const ring = new THREE.Object3D();
ring.name = 'ring';
scene.add(ring);

let ringModel = null;

// Load chain and pendant models
const loader = new GLTFLoader();
let chainBBoxSize = new THREE.Vector3();
let chainModel = null;
let proceduralLinks = [];
let linkTemplateModel = null;
let pendantModel = null;

// Load ring handle model
loader.load('pendants/rings/ring.glb', (gltf) => {
  const obj = gltf.scene || gltf.scenes[0];
  obj.traverse((child) => {
    if (child.isMesh && child.material) {
      const old = child.material;
      const params = { color: 0xffffff, metalness: 0.0, roughness: 1.0 };
      if (old.color) params.color = old.color.getHex();
      if (typeof old.metalness === 'number') params.metalness = old.metalness;
      if (typeof old.roughness === 'number') params.roughness = old.roughness;
      child.material = new THREE.MeshStandardMaterial(params);
      child.material.needsUpdate = true;
    }
  });
  ringModel = obj;
  // apply configured scale if rings.json already loaded
  if (ringConfig && typeof ringConfig.scale === 'number') ringModel.scale.setScalar(ringConfig.scale);
  ring.add(ringModel);
}, undefined, (err) => {
  console.warn('Failed to load ring.glb', err);
});

// Pendant selection support backed by pendants/pendants.json
let pendantsList = [];
let activePendantIndex = 0;
let ringConfig = { offset: new THREE.Vector3(0, 0, 0), scale: 1 };

function loadPendantModel(path, yOffset = 0, scale = 1) {
  return new Promise((resolve, reject) => {
    loader.load(path, (gltf) => {
      const obj = gltf.scene || gltf.scenes[0];
      // Convert pendant materials to materials created by our THREE instance (preserve maps/colors)
      obj.traverse((child) => {
        if (child.isMesh && child.material) {
          const applyReplace = (old) => {
            const params = {};
            if (old.color) params.color = old.color.getHex();
            if (typeof old.metalness === 'number') params.metalness = old.metalness;
            if (typeof old.roughness === 'number') params.roughness = old.roughness;
            if (old.map) params.map = old.map;
            if (old.normalMap) params.normalMap = old.normalMap;
            if (old.roughnessMap) params.roughnessMap = old.roughnessMap;
            if (old.metalnessMap) params.metalnessMap = old.metalnessMap;
            if (old.aoMap) params.aoMap = old.aoMap;
            if (old.emissive) params.emissive = old.emissive.getHex ? old.emissive.getHex() : old.emissive;
            if (old.emissiveMap) params.emissiveMap = old.emissiveMap;
            if (old.envMap) params.envMap = old.envMap;
            if (old.side) params.side = old.side;
            if (old.transparent) params.transparent = old.transparent;
            if (typeof old.opacity === 'number') params.opacity = old.opacity;
            const m = new THREE.MeshStandardMaterial(params);
            m.needsUpdate = true;
            return m;
          };
          if (Array.isArray(child.material)) {
            child.material = child.material.map((old) => applyReplace(old));
          } else {
            child.material = applyReplace(child.material);
          }
        }
      });
      obj.userData.yOffset = yOffset;
      // Apply uniform per-pendant scale so collisions and bounding boxes reflect it
      obj.scale.setScalar(scale);
      obj.userData.scale = scale;
        // Compute bounding box after scaling and shift model so its top aligns to local y=0.
        // This ensures when positioned at the chain tip the pendant's top is aligned correctly.
        const bbox = new THREE.Box3().setFromObject(obj);
        if (!bbox.isEmpty()) {
          const center = new THREE.Vector3();
          const size = new THREE.Vector3();
          bbox.getCenter(center);
          bbox.getSize(size);
          const topY = center.y + size.y * 0.5;
          obj.position.y -= topY;
          obj.userData.anchorTop = topY;
        }
      resolve(obj);
    }, undefined, (err) => {
      console.warn('Failed to load pendant', path, err);
      reject(err);
    });
  });
}

function populatePendantMenu() {
  const sel = document.getElementById('pendantSelect');
  if (!sel) return;
  sel.innerHTML = '';
  pendantsList.forEach((p, i) => {
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = p.name || p.path;
    sel.appendChild(opt);
  });
  sel.addEventListener('change', (e) => {
    const idx = parseInt(e.target.value, 10);
    setActivePendant(idx);
  });
}

async function setActivePendant(index) {
  if (!pendantsList || index < 0 || index >= pendantsList.length) return;
  activePendantIndex = index;
  // remove existing pendant children
  while (pendant.children.length) pendant.remove(pendant.children[0]);
  const entry = pendantsList[index];
  try {
    const obj = await loadPendantModel(
      entry.path,
      entry.yOffset || 0,
      typeof entry.scale === 'number' ? entry.scale : 1
    );
    // preserve any collisionOffset declared in the pendants list so resolvePendantCollisions can use it
    if (typeof entry.collisionOffset === 'number') obj.userData.collisionOffset = entry.collisionOffset;
    pendant.add(obj);
    // Reset the simulation so switching pendants behaves like a fresh start
    resetSimulation();
  } catch (err) {
    console.warn('Failed to set active pendant', entry.path, err);
  }
}

// load pendants list and populate UI
fetch('pendants/pendants.json')
  .then((r) => r.json())
  .then((list) => {
    if (Array.isArray(list) && list.length > 0) {
      pendantsList = list;
      populatePendantMenu();
      setActivePendant(0);
    } else {
      // fallback
      pendantsList = [{ path: 'pendants/trinkets/pendant.glb', yOffset: 0, scale: 1, name: 'default' }];
      populatePendantMenu();
      setActivePendant(0);
    }
  })
  .catch(() => {
    // fallback single pendant
    pendantsList = [{ path: 'pendants/trinkets/pendant.glb', yOffset: 0, scale: 1, name: 'default' }];
    populatePendantMenu();
    setActivePendant(0);
  });

// load ring config if present
fetch('pendants/rings.json')
  .then((r) => r.json())
  .then((cfg) => {
    if (cfg) {
      if (Array.isArray(cfg.offset) && cfg.offset.length >= 3) {
        ringConfig.offset.set(cfg.offset[0], cfg.offset[1], cfg.offset[2]);
      }
      ringConfig.scale = typeof cfg.scale === 'number' ? cfg.scale : 1;
      if (ringModel) ringModel.scale.setScalar(ringConfig.scale);
    }
  })
  .catch(() => {
    // no ring config — keep defaults
  });

// Note: 'Show ring' control removed from UI; ring visibility can
// be controlled programmatically or by adding a custom control.

  // Load a single link model to clone per segment (will be given metallic gold material)
  loader.load('pendants/chains/link.glb', (gltf) => {
    const obj = gltf.scene || gltf.scenes[0];
    // Replace materials with gold MeshStandardMaterial to ensure compatibility
    obj.traverse((child) => {
      if (child.isMesh) {
        child.material = new THREE.MeshStandardMaterial({ color: 0xD4AF37, metalness: 1.0, roughness: 0.25 });
        child.material.needsUpdate = true;
      }
    });
    linkTemplateModel = obj;
    // Create clones (one per rope segment)
    for (let i = 0; i < ROPE_SEGMENTS; i++) {
      const clone = linkTemplateModel.clone(true);
      scene.add(clone);
      proceduralLinks.push(clone);
    }
  });

// Lighting
const light = new THREE.DirectionalLight(0xffffff, 1);
light.position.set(5, 10, 7.5);
scene.add(light);
scene.add(new THREE.AmbientLight(0x404040));

camera.position.set(3, 2, 8);
controls.target.set(0, -ROPE_LENGTH / 2, 0);
controls.update();
// Save initial camera/controls for resets
const initialCameraPos = camera.position.clone();
const initialControlsTarget = controls.target.clone();

// Camera follow state: when enabled, camera smoothly moves to and tracks the pendant
let followPendant = false;
const followOffset = new THREE.Vector3(1.8, 0.8, 1.6);
let followRestore = { pos: camera.position.clone(), target: controls.target.clone() };
let prevFollowTarget = new THREE.Vector3();
const followBtn = document.getElementById('followPendantBtn');
if (followBtn) {
  followBtn.addEventListener('click', () => {
    followPendant = !followPendant;
    followBtn.textContent = followPendant ? 'Unfollow Pendant' : 'Follow Pendant';
    if (followPendant) {
      followRestore.pos = camera.position.clone();
      followRestore.target = controls.target.clone();
      // When enabling follow, keep OrbitControls enabled so user can orbit around the pendant
      controls.enabled = true;
      // initialize previous target for delta translation so the camera moves with the pendant
      prevFollowTarget.copy(points[ROPE_SEGMENTS].position);
    } else {
      controls.enabled = true;
      camera.position.copy(followRestore.pos);
      controls.target.copy(followRestore.target);
      controls.update();
    }
  });
}

function satisfyConstraints() {
  for (let iter = 0; iter < CONSTRAINT_ITERATIONS; iter++) {
    // Use exact distance constraint correction (no partial scaling) and
    // split the correction between the two points. Increased iterations
    // plus exact correction make the rope effectively inextensible.
    const restLen = ROPE_LENGTH / ROPE_SEGMENTS;
    for (let i = 0; i < ROPE_SEGMENTS; i++) {
      const p1 = points[i];
      const p2 = points[i + 1];
      const delta = p2.position.clone().sub(p1.position);
      const dist = delta.length();
      if (dist === 0) continue;
      const diff = (dist - restLen) / dist; // fraction to correct
      // If the user is actively dragging a specific rope point, do not
      // allow the constraint solver to move that point — this prevents the
      // dragged point from "slipping" from the mouse while held.
      const dragIndex = (typeof window._ropeDragIndex === 'number') ? window._ropeDragIndex : null;
      const moveP1 = !p1.pinned && !(isDragging && dragIndex === i);
      const moveP2 = !p2.pinned && !(isDragging && dragIndex === i + 1);
      const correction = delta.multiplyScalar(diff);
      if (moveP1 && moveP2) {
        // split correction evenly
        p1.position.add(correction.clone().multiplyScalar(0.5));
        p2.position.add(correction.clone().multiplyScalar(-0.5));
      } else if (moveP1 && !moveP2) {
        p1.position.add(correction);
      } else if (!moveP1 && moveP2) {
        p2.position.add(correction.clone().multiplyScalar(-1));
      }
    }
  }
}

// Prevent rope points (chain) from clipping through pendants by
// projecting points outside pendant bounding volumes each frame.
function resolvePendantCollisions() {
  const paddingBase = 0.03; // small base gap to prevent visual clipping
  const colliders = (pendant && pendant.children && pendant.children.length > 0) ? pendant.children : [];

  const box = new THREE.Box3();
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();

  if (colliders.length === 0) return;

  // For each pendant collider, push rope points outside its bounding sphere
  for (const col of colliders) {
    box.setFromObject(col);
    if (box.isEmpty()) continue;
    box.getCenter(center);
    box.getSize(size);
    // use max dimension as approximate diameter
    const radius = Math.max(size.x, size.y, size.z) * 0.5;

    // allow per-pendant additional collision offset via `userData.collisionOffset`
    const padding = paddingBase + (col.userData && typeof col.userData.collisionOffset === 'number' ? col.userData.collisionOffset : 0);
    for (let i = 0; i < points.length - 1; i++) {
      // never move pinned points (top) or the pendant anchor (last) here
      const p = points[i];
      if (p.pinned) continue;
      const dir = new THREE.Vector3().subVectors(p.position, center);
      const dist = dir.length();
      if (dist === 0) {
        // degenerate: nudge upward
        dir.set(0, 1, 0);
      } else {
        dir.divideScalar(dist); // normalize
      }
      const minDist = radius + padding;
      if (dist < minDist) {
        // push point to the surface and zero previous position to avoid tunneling
        const newPos = new THREE.Vector3().copy(center).add(dir.multiplyScalar(minDist));
        p.position.copy(newPos);
        p.prev.copy(newPos);
      }
    }
  }
}

function updateRopeGeometry() {
  for (let i = 0; i <= ROPE_SEGMENTS; i++) {
    ropePositions[i * 3] = points[i].position.x;
    ropePositions[i * 3 + 1] = points[i].position.y;
    ropePositions[i * 3 + 2] = points[i].position.z;
  }
  ropeGeometry.attributes.position.needsUpdate = true;
}

// Reset the rope/chain/pendant simulation to a fresh starting state.
function resetSimulation() {
  // stop interactions and follow mode
  isDragging = false;
  window._ropeDragIndex = undefined;
  followPendant = false;
  if (followBtn) followBtn.textContent = 'Follow Pendant';
  controls.enabled = true;

  // Reset rope points to default straight vertical configuration
  for (let i = 0; i <= ROPE_SEGMENTS; i++) {
    const pos = new THREE.Vector3(0, -i * (ROPE_LENGTH / ROPE_SEGMENTS), 0);
    points[i].position.copy(pos);
    points[i].prev.copy(pos);
  }

  // Update rope geometry buffer
  updateRopeGeometry();

  // Reset procedural links positions/orientation if present
  if (proceduralLinks && proceduralLinks.length > 0) {
    for (let i = 0; i < proceduralLinks.length; i++) {
      const a = points[i].position;
      const b = points[i + 1].position;
      const link = proceduralLinks[i];
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      link.position.copy(mid);
      const dir = new THREE.Vector3().subVectors(b, a).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      link.quaternion.copy(q);
      link.rotation.x += Math.PI / 2;
      if (i % 2 === 0) link.rotateOnAxis(new THREE.Vector3(0, 1, 0), Math.PI / 2);
      link.scale.set(1, 1, 1);
    }
  }

  // Reset chainModel transform if present
  if (chainModel) {
    chainModel.position.copy(points[0].position);
    const dirNorm = new THREE.Vector3().subVectors(points[ROPE_SEGMENTS].position, points[0].position).normalize();
    chainModel.quaternion.copy(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dirNorm));
  }

  // Reposition pendant to bottom point and apply per-object offsets
  const bottomPoint = points[ROPE_SEGMENTS].position;
  if (pendant && pendant.children && pendant.children.length > 0) {
    for (const pObj of pendant.children) {
      const yOff = pObj.userData.yOffset || 0;
      const anchorTop = pObj.userData.anchorTop || 0;
      // Position the pendant so its computed top (anchorTop) sits at the chain tip.
      pObj.position.copy(bottomPoint).add(new THREE.Vector3(0, yOff - anchorTop, 0));
    }
  } else {
    pendant.position.copy(bottomPoint);
  }

  // Restore camera/controls
  camera.position.copy(initialCameraPos);
  controls.target.copy(initialControlsTarget);
  controls.update();
}

function animate() {
  requestAnimationFrame(animate);
  if (isDragging) {
    // Only update all points except the last (pendant)
    for (let i = 0; i < points.length - 1; i++) {
      points[i].verlet();
    }
    // The last point is set by mousemove
  } else {
    for (const p of points) p.verlet();
  }
  satisfyConstraints();
  // Only resolve pendant collisions while the user is actively dragging the pendant.
  // When not dragging, allow the pendant to swing freely without the chain being
  // projected out of the pendant volume (this prevents the chain from artificially
  // slowing or pushing the pendant right after release).
  if (isDragging) {
    resolvePendantCollisions();
  }
  updateRopeGeometry();
  // Compute top and bottom positions of the rope
  const topPos = points[0].position;
  const bottomPos = points[ROPE_SEGMENTS].position;
  const dir = new THREE.Vector3().subVectors(bottomPos, topPos);
  const ropeLengthCurrent = dir.length();
  const dirNorm = dir.clone().normalize();

  // The ring is static in the scene now; do not update its position/orientation here.

  // If a non-procedural chain model exists, position and scale it too
  if (chainModel) {
    // Do NOT scale the chain model along its length — scaling here causes
    // visible stretching when the rope length changes. Keep model scale
    // uniform and instead position/orient it to match the rope.
    chainModel.scale.set(1, 1, 1);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dirNorm);
    chainModel.position.copy(topPos);
    chainModel.quaternion.copy(q);
  }
  // Position procedural links along rope so the chain bends
  if (proceduralLinks.length > 0) {
    for (let i = 0; i < proceduralLinks.length; i++) {
      const a = points[i].position;
      const b = points[i + 1].position;
      const link = proceduralLinks[i];
      // place at midpoint between points
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      link.position.copy(mid);
      // align link so its ring plane faces along the segment
      const dir = new THREE.Vector3().subVectors(b, a).normalize();
      // default torus is in the XZ plane around Y; set quaternion so torus ring axis matches dir
      const up = new THREE.Vector3(0, 1, 0);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      link.quaternion.copy(q);
      // make the link upright: rotate model 90deg around its local X so its long axis stands upright
      link.rotateX(Math.PI / 2);
      // alternate rotation by 90 degrees every other link to look like interlinked chain
      if (i % 2 === 0) link.rotateOnAxis(new THREE.Vector3(0, 1, 0), Math.PI / 2);
      // Do not scale links to match segment length — that produces a
      // stretched appearance when the rope extends. Keep a constant
      // visual size for each link so the chain only repositions.
      link.scale.set(1, 1, 1);
    }
  }
  // Move all loaded pendants to the last rope point (chain bottom) applying per-pendant Y offsets
  const bottomPoint = points[ROPE_SEGMENTS].position;
  if (pendant && pendant.children && pendant.children.length > 0) {
    for (const pObj of pendant.children) {
      const yOff = pObj.userData.yOffset || 0;
      const anchorTop = pObj.userData.anchorTop || 0;
      pObj.position.copy(bottomPoint).add(new THREE.Vector3(0, yOff - anchorTop, 0));
    }
  } else {
    pendant.position.copy(bottomPoint);
  }
  // If follow mode is active, translate the camera by the pendant movement so the camera
  // follows (translates) with the pendant while OrbitControls remains enabled to allow
  // rotating around the pendant.
  if (followPendant) {
    const desiredTarget = bottomPoint.clone();
    const delta = new THREE.Vector3().subVectors(desiredTarget, prevFollowTarget);
    // translate camera by the same delta so it keeps the same relative offset
    camera.position.add(delta);
    // smoothly move the controls target toward the pendant (keeps rotation smooth)
    controls.target.lerp(desiredTarget, 0.6);
    controls.update();
    prevFollowTarget.copy(desiredTarget);
  }
  renderer.render(scene, camera);
}

animate();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Some mobile browsers change viewport on orientation; ensure renderer and camera update
window.addEventListener('orientationchange', () => {
  // Slight delay allows the browser to finish layout/rotation
  setTimeout(() => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
  }, 250);
});
