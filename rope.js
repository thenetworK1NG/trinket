// Rope physics simulation using Verlet integration in Three.js
// This script creates a rope and a pendant at the end

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const controls = new THREE.OrbitControls(camera, renderer.domElement);

// Rope parameters
const ROPE_SEGMENTS = 20;
const ROPE_LENGTH = 5;
// gravity in units/sec^2 (applied with dt^2 in Verlet)
const GRAVITY = new THREE.Vector3(0, -9.81, 0);
const DAMPING = 0.02; // velocity damping (0..1)
const CONSTRAINT_ITERATIONS = 12;

// Rope points (Verlet)
class RopePoint {
  constructor(position, pinned = false) {
    this.position = position.clone();
    this.prev = position.clone();
    this.pinned = pinned;
  }
  verlet(dt) {
    if (this.pinned) return;
    // Verlet integration with damping and time step
    const velocity = this.position.clone().sub(this.prev).multiplyScalar(1 - DAMPING);
    const accTerm = GRAVITY.clone().multiplyScalar(dt * dt);
    const next = this.position.clone().add(velocity).add(accTerm);
    this.prev.copy(this.position);
    this.position.copy(next);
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

// Pendant (simple sphere)
const pendantGeometry = new THREE.SphereGeometry(0.25, 32, 32);
const pendantMaterial = new THREE.MeshStandardMaterial({ color: 0xaaaaee, metalness: 0.7, roughness: 0.3 });
const pendant = new THREE.Mesh(pendantGeometry, pendantMaterial);
scene.add(pendant);

// Lighting
const light = new THREE.DirectionalLight(0xffffff, 1);
light.position.set(5, 10, 7.5);
scene.add(light);
scene.add(new THREE.AmbientLight(0x404040));

camera.position.set(3, 2, 8);
controls.target.set(0, -ROPE_LENGTH / 2, 0);
controls.update();
const clock = new THREE.Clock();

function satisfyConstraints() {
  for (let iter = 0; iter < CONSTRAINT_ITERATIONS; iter++) {
    for (let i = 0; i < ROPE_SEGMENTS; i++) {
      const p1 = points[i];
      const p2 = points[i + 1];
      const delta = p2.position.clone().sub(p1.position);
      const dist = delta.length();
      const diff = (dist - ROPE_LENGTH / ROPE_SEGMENTS) / dist;
      if (!p1.pinned) p1.position.add(delta.clone().multiplyScalar(0.5 * diff));
      if (!p2.pinned) p2.position.add(delta.clone().multiplyScalar(-0.5 * diff));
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

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.033); // cap dt to avoid large jumps
  for (const p of points) p.verlet(dt);
  satisfyConstraints();
  updateRopeGeometry();
  // Move pendant to last rope point
  pendant.position.copy(points[ROPE_SEGMENTS].position);
  renderer.render(scene, camera);
}

animate();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
