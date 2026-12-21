import * as THREE from 'three';

const CATEGORY_COLORS = [
  0x22d3ee, // Toxic
  0xf43f5e, // Severe Toxic
  0xf59e0b, // Obscene
  0xa855f7, // Threat
  0x10b981, // Insult
  0xec4899, // Identity Hate
];

const CATEGORY_LABELS = [
  'Toxic',
  'Severe Toxic',
  'Obscene',
  'Threat',
  'Insult',
  'Identity Hate',
];

function getToxicityPalette(percent) {
  if (percent === null || Number.isNaN(percent)) {
    return { primary: 0x22d3ee, secondary: 0x8b5cf6, accent: 0x38bdf8 };
  }
  if (percent >= 35) {
    return { primary: 0xf43f5e, secondary: 0xf97316, accent: 0xfb7185 };
  }
  if (percent >= 12) {
    return { primary: 0xf59e0b, secondary: 0x8b5cf6, accent: 0xfbbf24 };
  }
  return { primary: 0x10b981, secondary: 0x22d3ee, accent: 0x34d399 };
}

function createSoftParticleTexture(colorHex) {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const color = new THREE.Color(colorHex);
  const r = Math.round(color.r * 255);
  const g = Math.round(color.g * 255);
  const b = Math.round(color.b * 255);

  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, `rgba(255,255,255,1)`);
  grad.addColorStop(0.28, `rgba(${r},${g},${b},0.85)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  return texture;
}

/**
 * Full-viewport ambient Neural Field background rendered with Three.js.
 * Reacts subtly to mouse movement and page toxicity level.
 */
export function initBackgroundScene() {
  const canvas = document.getElementById('three-bg-canvas');
  if (!canvas) return;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    return; // Gracefully skip if WebGL is unavailable
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x050814, 0.042);

  const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(0, 0.5, 13);

  const toxAttr = document.body.dataset.toxicityLevel;
  const toxPercent = toxAttr !== undefined && toxAttr !== '' ? parseFloat(toxAttr) : null;
  const palette = getToxicityPalette(toxPercent);

  const root = new THREE.Group();
  scene.add(root);

  // Subtle ambient neural particle cloud
  const particleCount = 650;
  const positions = new Float32Array(particleCount * 3);
  const colors = new Float32Array(particleCount * 3);
  const c1 = new THREE.Color(palette.primary);
  const c2 = new THREE.Color(palette.secondary);
  const temp = new THREE.Color();

  for (let i = 0; i < particleCount; i++) {
    const i3 = i * 3;
    const radius = 5 + Math.random() * 19;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    positions[i3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i3 + 1] = radius * Math.sin(phi) * Math.sin(theta) * 0.7;
    positions[i3 + 2] = radius * Math.cos(phi) - 2;

    temp.copy(c1).lerp(c2, Math.random());
    colors[i3] = temp.r;
    colors[i3 + 1] = temp.g;
    colors[i3 + 2] = temp.b;
  }

  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const pMat = new THREE.PointsMaterial({
    size: 0.24,
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    map: createSoftParticleTexture(0xffffff),
  });
  const particles = new THREE.Points(pGeo, pMat);
  root.add(particles);

  // Background distant geometric wireframe aura
  const auraGeo = new THREE.IcosahedronGeometry(7.2, 1);
  const auraMat = new THREE.MeshBasicMaterial({
    color: palette.primary,
    wireframe: true,
    transparent: true,
    opacity: 0.055,
  });
  const auraMesh = new THREE.Mesh(auraGeo, auraMat);
  auraMesh.position.set(document.body.dataset.page === 'login' ? 0 : 3.2, 0.2, -5);
  root.add(auraMesh);

  // Orbital rings
  const ringGeo1 = new THREE.TorusGeometry(8.8, 0.018, 12, 128);
  const ringMat1 = new THREE.MeshBasicMaterial({
    color: palette.secondary,
    transparent: true,
    opacity: 0.14,
  });
  const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
  ring1.position.copy(auraMesh.position);
  ring1.rotation.x = Math.PI * 0.36;
  root.add(ring1);

  const ringGeo2 = new THREE.TorusGeometry(10.6, 0.014, 12, 128);
  const ringMat2 = new THREE.MeshBasicMaterial({
    color: palette.accent,
    transparent: true,
    opacity: 0.09,
  });
  const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
  ring2.position.copy(auraMesh.position);
  ring2.rotation.x = -Math.PI * 0.28;
  ring2.rotation.y = Math.PI * 0.18;
  root.add(ring2);

  // Login page gets a crisper central floating AI shield core
  let loginCore = null;
  if (document.body.dataset.page === 'login') {
    auraMesh.material.opacity = 0.12;
    auraMesh.position.set(0, 0, -2.5);
    ring1.position.copy(auraMesh.position);
    ring2.position.copy(auraMesh.position);

    const coreGeo = new THREE.OctahedronGeometry(2.1, 0);
    const coreMat = new THREE.MeshBasicMaterial({
      color: palette.primary,
      wireframe: true,
      transparent: true,
      opacity: 0.28,
    });
    loginCore = new THREE.Mesh(coreGeo, coreMat);
    loginCore.position.set(0, 0, -2.5);
    root.add(loginCore);
  }

  let mouseX = 0;
  let mouseY = 0;
  window.addEventListener('pointermove', (e) => {
    mouseX = (e.clientX / window.innerWidth - 0.5) * 2;
    mouseY = (e.clientY / window.innerHeight - 0.5) * 2;
  }, { passive: true });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  const clock = new THREE.Clock();
  const animate = () => {
    const t = clock.getElapsedTime();
    particles.rotation.y = t * 0.028;
    particles.rotation.x = Math.sin(t * 0.1) * 0.04;

    auraMesh.rotation.y = t * 0.07;
    auraMesh.rotation.x = t * 0.04;

    ring1.rotation.z = t * 0.09;
    ring2.rotation.z = -t * 0.06;

    if (loginCore) {
      loginCore.rotation.y = -t * 0.28;
      loginCore.rotation.x = t * 0.15;
      const pulse = 1 + Math.sin(t * 1.4) * 0.04;
      loginCore.scale.set(pulse, pulse, pulse);
    }

    camera.position.x += (mouseX * 1.05 - camera.position.x) * 0.03;
    camera.position.y += (-mouseY * 0.65 + 0.5 - camera.position.y) * 0.03;
    camera.lookAt(0, 0, -1);

    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  };
  animate();
}

/**
 * Interactive 3D Neural Moderation Globe for the Home Hero section.
 * Features a glowing geodesic core, 6 orbiting toxicity category nodes,
 * connecting neural filaments, and smooth pointer drag interaction.
 */
export function initHeroOrbScene(container) {
  if (!container) return;

  const width = container.clientWidth || 520;
  const height = container.clientHeight || 420;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
  camera.position.set(0, 0.3, 8.2);

  // Lighting
  const ambient = new THREE.AmbientLight(0x94a3b8, 0.7);
  scene.add(ambient);

  const keyLight = new THREE.PointLight(0x22d3ee, 40, 28);
  keyLight.position.set(5, 4, 6);
  scene.add(keyLight);

  const rimLight = new THREE.PointLight(0xa855f7, 34, 28);
  rimLight.position.set(-5, -3, 4);
  scene.add(rimLight);

  const group = new THREE.Group();
  scene.add(group);

  // Outer geodesic wireframe sphere
  const outerGeo = new THREE.IcosahedronGeometry(2.05, 2);
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    wireframe: true,
    transparent: true,
    opacity: 0.24,
  });
  const outerSphere = new THREE.Mesh(outerGeo, outerMat);
  group.add(outerSphere);

  // Inner crystalline shield core
  const innerGeo = new THREE.IcosahedronGeometry(1.15, 1);
  const innerMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    emissive: 0x4f46e5,
    emissiveIntensity: 0.85,
    roughness: 0.18,
    metalness: 0.78,
    flatShading: true,
    transparent: true,
    opacity: 0.92,
  });
  const innerCore = new THREE.Mesh(innerGeo, innerMat);
  group.add(innerCore);

  // Glowing halo sprite behind core
  const haloMat = new THREE.SpriteMaterial({
    map: createSoftParticleTexture(0x22d3ee),
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.scale.set(5.6, 5.6, 1);
  group.add(halo);

  // Orbital gyroscopic rings
  const ringSpecs = [
    { r: 2.75, color: 0x22d3ee, rx: 1.15, ry: 0.25, opacity: 0.45 },
    { r: 3.15, color: 0x8b5cf6, rx: -0.9, ry: 0.65, opacity: 0.35 },
    { r: 3.5, color: 0xf43f5e, rx: 0.35, ry: -1.1, opacity: 0.2 },
  ];
  const rings = ringSpecs.map((spec) => {
    const mesh = new THREE.Mesh(
      new THREE.TorusGeometry(spec.r, 0.018, 12, 120),
      new THREE.MeshBasicMaterial({ color: spec.color, transparent: true, opacity: spec.opacity })
    );
    mesh.rotation.set(spec.rx, spec.ry, 0);
    group.add(mesh);
    return mesh;
  });

  // 6 orbiting category nodes + connecting filaments
  const nodes = [];
  const linePositions = new Float32Array(CATEGORY_COLORS.length * 2 * 3);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
  const lineMat = new THREE.LineBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0.32,
  });
  const lines = new THREE.LineSegments(lineGeo, lineMat);
  group.add(lines);

  const nodeGeo = new THREE.SphereGeometry(0.18, 20, 20);
  CATEGORY_COLORS.forEach((col, i) => {
    const mat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: 1.25,
      roughness: 0.2,
      metalness: 0.3,
    });
    const node = new THREE.Mesh(nodeGeo, mat);

    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: createSoftParticleTexture(col),
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    glow.scale.set(0.85, 0.85, 1);
    node.add(glow);

    group.add(node);
    nodes.push({
      mesh: node,
      angle: (i / CATEGORY_COLORS.length) * Math.PI * 2,
      radius: 2.85 + (i % 2) * 0.45,
      speed: 0.42 + (i % 3) * 0.08,
      inclination: (i - 2.5) * 0.34,
      label: CATEGORY_LABELS[i],
    });
  });

  // Tiny orbiting signal sparks
  const sparkCount = 120;
  const sparkPos = new Float32Array(sparkCount * 3);
  for (let i = 0; i < sparkCount; i++) {
    const r = 2.1 + Math.random() * 2.2;
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(2 * Math.random() - 1);
    sparkPos[i * 3] = r * Math.sin(ph) * Math.cos(th);
    sparkPos[i * 3 + 1] = r * Math.sin(ph) * Math.sin(th);
    sparkPos[i * 3 + 2] = r * Math.cos(ph);
  }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparks = new THREE.Points(
    sparkGeo,
    new THREE.PointsMaterial({
      color: 0xa5f3fc,
      size: 0.08,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  group.add(sparks);

  // Interactive pointer drag rotation
  let isDragging = false;
  let lastX = 0;
  let lastY = 0;
  let targetRotX = 0.1;
  let targetRotY = 0;

  container.style.cursor = 'grab';
  container.addEventListener('pointerdown', (e) => {
    isDragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    container.style.cursor = 'grabbing';
  });
  window.addEventListener('pointerup', () => {
    isDragging = false;
    container.style.cursor = 'grab';
  });
  window.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    targetRotY += (e.clientX - lastX) * 0.008;
    targetRotX += (e.clientY - lastY) * 0.006;
    targetRotX = Math.max(-0.9, Math.min(0.9, targetRotX));
    lastX = e.clientX;
    lastY = e.clientY;
  });

  const resizeObserver = new ResizeObserver(() => {
    requestAnimationFrame(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
  });
  resizeObserver.observe(container);

  const clock = new THREE.Clock();
  const animate = () => {
    const t = clock.getElapsedTime();

    outerSphere.rotation.y = t * 0.16;
    outerSphere.rotation.x = t * 0.08;
    innerCore.rotation.y = -t * 0.32;
    innerCore.rotation.z = t * 0.18;
    const breathe = 1 + Math.sin(t * 2.1) * 0.035;
    innerCore.scale.set(breathe, breathe, breathe);

    rings[0].rotation.z = t * 0.25;
    rings[1].rotation.z = -t * 0.19;
    rings[2].rotation.z = t * 0.13;

    sparks.rotation.y = -t * 0.12;

    const posAttr = lines.geometry.getAttribute('position');
    nodes.forEach((n, idx) => {
      const a = n.angle + t * n.speed;
      const x = Math.cos(a) * n.radius;
      const z = Math.sin(a) * n.radius;
      const y = Math.sin(a * 1.5 + idx) * n.radius * 0.38 * Math.cos(n.inclination);
      n.mesh.position.set(x, y, z);

      posAttr.setXYZ(idx * 2, 0, 0, 0);
      posAttr.setXYZ(idx * 2 + 1, x, y, z);
    });
    posAttr.needsUpdate = true;

    if (!isDragging) {
      targetRotY += 0.0022;
    }
    group.rotation.y += (targetRotY - group.rotation.y) * 0.08;
    group.rotation.x += (targetRotX - group.rotation.x) * 0.08;

    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  };
  animate();
}

/**
 * Interactive 3D Toxicity Prism Visualizer for Prediction results.
 * Renders 6 glowing 3D towers rising smoothly to each category's percentage.
 */
export function initToxicityBars3D(container, percentagesMap) {
  if (!container || !percentagesMap) return;

  const width = container.clientWidth || 480;
  const height = container.clientHeight || 300;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
  camera.position.set(0, 3.8, 9.2);
  camera.lookAt(0, 1.1, 0);

  scene.add(new THREE.AmbientLight(0xcbd5e1, 0.75));
  const light1 = new THREE.PointLight(0x22d3ee, 35, 30);
  light1.position.set(5, 6, 6);
  scene.add(light1);
  const light2 = new THREE.PointLight(0xf43f5e, 24, 30);
  light2.position.set(-5, 4, 4);
  scene.add(light2);

  const group = new THREE.Group();
  scene.add(group);

  // Luminous circular radar grid platform
  const grid = new THREE.GridHelper(9.6, 16, 0x22d3ee, 0x1e293b);
  grid.position.y = 0;
  grid.material.opacity = 0.35;
  grid.material.transparent = true;
  group.add(grid);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(3.65, 3.74, 72),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide, transparent: true, opacity: 0.45 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  group.add(ring);

  const cats = CATEGORY_LABELS;
  const maxVal = Math.max(10, ...cats.map((c) => Number(percentagesMap[c] ?? 0)));
  const bars = [];

  cats.forEach((cat, idx) => {
    const val = Math.max(0, Number(percentagesMap[cat] ?? 0));
    const angle = (idx / cats.length) * Math.PI * 2 - Math.PI / 2;
    const radius = 2.45;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    const targetHeight = Math.max(0.28, (val / Math.max(maxVal, 25)) * 3.8);
    const col = CATEGORY_COLORS[idx];

    const geo = new THREE.CylinderGeometry(0.42, 0.52, 1, 6);
    geo.translate(0, 0.5, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: val > 0 ? 0.55 : 0.15,
      metalness: 0.55,
      roughness: 0.22,
      transparent: true,
      opacity: 0.88,
    });
    const bar = new THREE.Mesh(geo, mat);
    bar.position.set(x, 0.02, z);
    bar.scale.set(1, 0.05, 1);

    // Floating cap ring above each tower
    const cap = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.03, 10, 32),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75 })
    );
    cap.rotation.x = Math.PI / 2;
    cap.position.set(x, 0.15, z);

    group.add(bar);
    group.add(cap);
    bars.push({ bar, cap, targetHeight });
  });

  // Central beacon pillar
  const beacon = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.32, 0),
    new THREE.MeshBasicMaterial({ color: 0x67e8f9, wireframe: true, transparent: true, opacity: 0.65 })
  );
  beacon.position.set(0, 1.4, 0);
  group.add(beacon);

  const resizeObserver = new ResizeObserver(() => {
    requestAnimationFrame(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
  });
  resizeObserver.observe(container);

  let hoverX = 0;
  container.addEventListener('pointermove', (e) => {
    const rect = container.getBoundingClientRect();
    hoverX = ((e.clientX - rect.left) / rect.width - 0.5) * 0.9;
  });

  const clock = new THREE.Clock();
  const animate = () => {
    const t = clock.getElapsedTime();
    group.rotation.y += (hoverX + t * 0.22 - group.rotation.y) * 0.05;
    beacon.rotation.y = -t * 1.1;
    beacon.position.y = 1.35 + Math.sin(t * 2) * 0.18;

    bars.forEach((b, i) => {
      const wave = Math.sin(t * 2.2 + i * 0.9) * 0.04;
      const desired = Math.max(0.2, b.targetHeight + wave);
      b.bar.scale.y += (desired - b.bar.scale.y) * 0.06;
      b.cap.position.y = b.bar.scale.y + 0.14;
    });

    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  };
  animate();
}
