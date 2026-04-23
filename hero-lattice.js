import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

const heroSection = document.querySelector("#hero");
const latticeMount = document.querySelector("[data-hero-lattice]");

if (!heroSection || !latticeMount) {
  throw new Error("Hero lattice mount not found.");
}

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const desktopQuery = window.matchMedia("(min-width: 960px)");

let renderer;

try {
  renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
  });
} catch (error) {
  console.warn("WebGL hero disabled.", error);
}

if (!renderer) {
  heroSection.classList.add("hero-lattice-unavailable");
} else {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
  const clock = new THREE.Clock();
  const raycaster = new THREE.Raycaster();
  const interactionPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const focusWorld = new THREE.Vector3();
  const focusLocal = new THREE.Vector3();
  const focusTarget = new THREE.Vector3(0, 0, 0);
  const pointer = {
    clientX: 0,
    clientY: 0,
    ndcX: 0,
    ndcY: 0,
    targetX: 0,
    targetY: 0,
    inside: false,
  };
  let frameId = 0;
  let isVisible = true;
  const ringMeshes = [];
  const ribbonMeshes = [];
  const disposableGeometries = [];
  const disposableMaterials = [];

  const registerGeometry = (geometry) => {
    disposableGeometries.push(geometry);
    return geometry;
  };

  const registerMaterial = (material) => {
    disposableMaterials.push(material);
    return material;
  };

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.className = "hero-lattice-canvas";
  latticeMount.append(renderer.domElement);

  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.7, 0.85, 0.15);
  composer.addPass(renderPass);
  composer.addPass(bloomPass);

  const latticeRoot = new THREE.Group();
  latticeRoot.position.set(4.4, -0.15, -1.35);
  scene.add(latticeRoot);

  const latticeShell = new THREE.Group();
  latticeRoot.add(latticeShell);

  const hazeGeometry = registerGeometry(new THREE.PlaneGeometry(28, 18, 1, 1));
  const hazeMaterial = registerMaterial(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      void main() {
        vec2 uv = vUv;
        float radial = 1.0 - smoothstep(0.08, 0.78, distance(uv, vec2(0.58, 0.5)));
        float band = smoothstep(0.18, 0.85, sin((uv.x * 6.0) + (uv.y * 4.0) + (uTime * 0.55)));
        float bloom = smoothstep(0.32, 0.92, sin((uv.x * 9.0) - (uTime * 0.42)));
        vec3 color = mix(vec3(0.08, 0.28, 0.62), vec3(0.46, 0.24, 0.88), uv.y + band * 0.16);
        color += vec3(0.05, 0.12, 0.22) * bloom;
        gl_FragColor = vec4(color, radial * 0.19);
      }
    `,
  }));
  const hazeMesh = new THREE.Mesh(hazeGeometry, hazeMaterial);
  hazeMesh.position.set(2.4, 0, -7.5);
  latticeRoot.add(hazeMesh);

  const counts = {
    layers: desktopQuery.matches ? 6 : 4,
    columns: desktopQuery.matches ? 11 : 7,
    rows: desktopQuery.matches ? 6 : 4,
  };
  const positions = [];
  const gridMap = [];

  for (let layer = 0; layer < counts.layers; layer += 1) {
    gridMap[layer] = [];

    for (let row = 0; row < counts.rows; row += 1) {
      gridMap[layer][row] = [];

      for (let column = 0; column < counts.columns; column += 1) {
        const xNorm = counts.columns === 1 ? 0 : column / (counts.columns - 1) - 0.5;
        const yNorm = counts.rows === 1 ? 0 : row / (counts.rows - 1) - 0.5;
        const zNorm = counts.layers === 1 ? 0 : layer / (counts.layers - 1) - 0.5;
        const curvature =
          Math.sin((column * 0.78) + (layer * 0.66)) * 0.45 +
          Math.cos((row * 1.08) - (layer * 0.48)) * 0.24;
        const helix = Math.sin((zNorm * Math.PI * 2.2) + (xNorm * 2.8)) * 0.85;
        const ridge = Math.cos((xNorm * Math.PI * 2.0) - (yNorm * 3.2)) * 0.5;

        const position = new THREE.Vector3(
          xNorm * 11.6 + curvature,
          yNorm * 7.8 + ridge * 0.8,
          zNorm * 8.8 + helix,
        );
        const compression = 0.78 + (Math.cos(yNorm * Math.PI) * 0.24);
        position.x *= compression;
        position.z *= 0.84 + (Math.cos(xNorm * Math.PI) * 0.13);
        position.y += Math.sin((xNorm + zNorm) * Math.PI * 2.0) * 0.35;

        gridMap[layer][row][column] = positions.length;
        positions.push(position);
      }
    }
  }

  const nodeCount = positions.length;
  const nodePositions = new Float32Array(nodeCount * 3);
  const nodeSizes = new Float32Array(nodeCount);
  const nodeImportance = new Float32Array(nodeCount);
  const nodePhase = new Float32Array(nodeCount);

  positions.forEach((position, index) => {
    nodePositions[(index * 3) + 0] = position.x;
    nodePositions[(index * 3) + 1] = position.y;
    nodePositions[(index * 3) + 2] = position.z;
    nodeSizes[index] = 0.82 + (Math.random() * 1.7);
    nodeImportance[index] = THREE.MathUtils.clamp(1.05 - position.length() / 12.5, 0.18, 1.0);
    nodePhase[index] = Math.random() * Math.PI * 2;
  });

  const nodeGeometry = registerGeometry(new THREE.BufferGeometry());
  nodeGeometry.setAttribute("position", new THREE.BufferAttribute(nodePositions, 3));
  nodeGeometry.setAttribute("aSize", new THREE.BufferAttribute(nodeSizes, 1));
  nodeGeometry.setAttribute("aImportance", new THREE.BufferAttribute(nodeImportance, 1));
  nodeGeometry.setAttribute("aPhase", new THREE.BufferAttribute(nodePhase, 1));

  const nodeMaterial = registerMaterial(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uFocus: { value: new THREE.Vector3(0, 0, 0) },
      uPixelRatio: { value: Math.min(window.devicePixelRatio, 1.75) },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uPixelRatio;
      uniform vec3 uFocus;
      attribute float aSize;
      attribute float aImportance;
      attribute float aPhase;
      varying float vGlow;
      varying float vImportance;
      varying vec3 vColor;

      void main() {
        vec3 transformed = position;
        float focusStrength = 1.0 - smoothstep(1.5, 7.5, distance(transformed, uFocus));
        float pulse = 0.82 + (sin(uTime * 1.4 + aPhase) * 0.18) + (focusStrength * 0.82);
        vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = (aSize * pulse * (1.0 + aImportance * 0.54) * 14.5 * uPixelRatio) / -mvPosition.z;
        vGlow = pulse;
        vImportance = aImportance;
        vColor = mix(vec3(0.34, 0.70, 1.0), vec3(0.74, 0.36, 0.96), aImportance + (focusStrength * 0.32));
      }
    `,
    fragmentShader: `
      varying float vGlow;
      varying float vImportance;
      varying vec3 vColor;

      void main() {
        vec2 centered = gl_PointCoord - vec2(0.5);
        float dist = length(centered);
        float alpha = smoothstep(0.5, 0.08, dist);
        float core = smoothstep(0.22, 0.0, dist);
        float halo = smoothstep(0.46, 0.16, dist);
        vec3 color = vColor + (core * vec3(0.55, 0.64, 0.78)) + (halo * vec3(0.08, 0.16, 0.28));
        gl_FragColor = vec4(color, alpha * (0.54 + vImportance * 0.54) * vGlow);
      }
    `,
  }));
  const nodes = new THREE.Points(nodeGeometry, nodeMaterial);
  latticeShell.add(nodes);

  const microNodeCount = desktopQuery.matches ? 280 : 120;
  const microNodePositions = new Float32Array(microNodeCount * 3);
  const microNodeSizes = new Float32Array(microNodeCount);
  const microNodePhases = new Float32Array(microNodeCount);

  for (let microIndex = 0; microIndex < microNodeCount; microIndex += 1) {
    const anchor = positions[Math.floor(Math.random() * positions.length)];
    microNodePositions[(microIndex * 3) + 0] = anchor.x + THREE.MathUtils.randFloatSpread(1.8);
    microNodePositions[(microIndex * 3) + 1] = anchor.y + THREE.MathUtils.randFloatSpread(1.3);
    microNodePositions[(microIndex * 3) + 2] = anchor.z + THREE.MathUtils.randFloatSpread(1.5);
    microNodeSizes[microIndex] = 0.24 + Math.random() * 0.55;
    microNodePhases[microIndex] = Math.random() * Math.PI * 2;
  }

  const microNodeGeometry = registerGeometry(new THREE.BufferGeometry());
  microNodeGeometry.setAttribute("position", new THREE.BufferAttribute(microNodePositions, 3));
  microNodeGeometry.setAttribute("aSize", new THREE.BufferAttribute(microNodeSizes, 1));
  microNodeGeometry.setAttribute("aPhase", new THREE.BufferAttribute(microNodePhases, 1));

  const microNodeMaterial = registerMaterial(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio, 1.75) },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uPixelRatio;
      attribute float aSize;
      attribute float aPhase;
      varying float vAlpha;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float flicker = 0.64 + (sin((uTime * 1.7) + aPhase) * 0.24);
        gl_PointSize = (aSize * (3.4 + flicker) * uPixelRatio) / -mvPosition.z;
        vAlpha = flicker;
      }
    `,
    fragmentShader: `
      varying float vAlpha;

      void main() {
        vec2 centered = gl_PointCoord - vec2(0.5);
        float dist = length(centered);
        float alpha = smoothstep(0.5, 0.03, dist);
        vec3 color = mix(vec3(0.33, 0.74, 1.0), vec3(0.84, 0.52, 1.0), centered.x + 0.5);
        gl_FragColor = vec4(color, alpha * 0.38 * vAlpha);
      }
    `,
  }));
  const microNodes = new THREE.Points(microNodeGeometry, microNodeMaterial);
  latticeShell.add(microNodes);

  const connectionPairs = [];

  const addConnection = (from, to, bias = 1) => {
    if (from === undefined || to === undefined) {
      return;
    }

    if (Math.random() > bias) {
      return;
    }

    connectionPairs.push([from, to]);
  };

  for (let layer = 0; layer < counts.layers; layer += 1) {
    for (let row = 0; row < counts.rows; row += 1) {
      for (let column = 0; column < counts.columns; column += 1) {
        const index = gridMap[layer][row][column];

        if (column < counts.columns - 1) {
          addConnection(index, gridMap[layer][row][column + 1], 1);
        }
        if (row < counts.rows - 1) {
          addConnection(index, gridMap[layer][row + 1][column], 1);
        }
        if (layer < counts.layers - 1) {
          addConnection(index, gridMap[layer + 1][row][column], 0.88);
        }
        if (column < counts.columns - 1 && row < counts.rows - 1) {
          addConnection(index, gridMap[layer][row + 1][column + 1], 0.42);
        }
        if (layer < counts.layers - 1 && column < counts.columns - 1) {
          addConnection(index, gridMap[layer + 1][row][column + 1], 0.28);
        }
        if (layer < counts.layers - 1 && row < counts.rows - 1 && column % 2 === 0) {
          addConnection(index, gridMap[layer + 1][row + 1][column], 0.24);
        }
        if (column < counts.columns - 2) {
          addConnection(index, gridMap[layer][row][column + 2], 0.3);
        }
        if (row < counts.rows - 2) {
          addConnection(index, gridMap[layer][row + 2][column], 0.24);
        }
        if (layer < counts.layers - 2) {
          addConnection(index, gridMap[layer + 2][row][column], 0.18);
        }
        if (
          layer < counts.layers - 1 &&
          row < counts.rows - 1 &&
          column < counts.columns - 1
        ) {
          addConnection(index, gridMap[layer + 1][row + 1][column + 1], 0.22);
        }
      }
    }
  }

  const linePositions = new Float32Array(connectionPairs.length * 6);
  const lineColors = new Float32Array(connectionPairs.length * 6);

  connectionPairs.forEach(([from, to], index) => {
    const start = positions[from];
    const end = positions[to];
    const baseOffset = index * 6;
    const alphaMix = THREE.MathUtils.clamp(
      0.25 + (nodeImportance[from] * 0.24) + (nodeImportance[to] * 0.2),
      0.22,
      0.88,
    );
    const startColor = new THREE.Color().setRGB(
      THREE.MathUtils.lerp(0.22, 0.48, nodeImportance[from]),
      THREE.MathUtils.lerp(0.36, 0.71, alphaMix),
      THREE.MathUtils.lerp(0.62, 1.0, nodeImportance[to]),
    );
    const endColor = new THREE.Color().setRGB(
      THREE.MathUtils.lerp(0.48, 0.66, nodeImportance[to]),
      THREE.MathUtils.lerp(0.28, 0.52, alphaMix),
      THREE.MathUtils.lerp(0.78, 0.98, nodeImportance[from]),
    );

    linePositions[baseOffset + 0] = start.x;
    linePositions[baseOffset + 1] = start.y;
    linePositions[baseOffset + 2] = start.z;
    linePositions[baseOffset + 3] = end.x;
    linePositions[baseOffset + 4] = end.y;
    linePositions[baseOffset + 5] = end.z;

    lineColors[baseOffset + 0] = startColor.r;
    lineColors[baseOffset + 1] = startColor.g;
    lineColors[baseOffset + 2] = startColor.b;
    lineColors[baseOffset + 3] = endColor.r;
    lineColors[baseOffset + 4] = endColor.g;
    lineColors[baseOffset + 5] = endColor.b;
  });

  const lineGeometry = registerGeometry(new THREE.BufferGeometry());
  lineGeometry.setAttribute("position", new THREE.BufferAttribute(linePositions, 3));
  lineGeometry.setAttribute("color", new THREE.BufferAttribute(lineColors, 3));

  const lineMaterial = registerMaterial(new THREE.LineBasicMaterial({
    transparent: true,
    opacity: 0.34,
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const lines = new THREE.LineSegments(lineGeometry, lineMaterial);
  latticeShell.add(lines);

  const lineGlowMaterial = registerMaterial(new THREE.LineBasicMaterial({
    transparent: true,
    opacity: 0.12,
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const lineGlow = new THREE.LineSegments(lineGeometry, lineGlowMaterial);
  lineGlow.scale.setScalar(1.008);
  latticeShell.add(lineGlow);

  const pulseCount = desktopQuery.matches ? 56 : 24;
  const pulseGeometry = registerGeometry(new THREE.BufferGeometry());
  const pulsePositions = new Float32Array(pulseCount * 3);
  const pulseSizes = new Float32Array(pulseCount);
  const pulsePhases = new Float32Array(pulseCount);
  const pulseEdges = new Array(pulseCount);
  const pulseSpeeds = new Float32Array(pulseCount);

  for (let pulseIndex = 0; pulseIndex < pulseCount; pulseIndex += 1) {
    pulseEdges[pulseIndex] = connectionPairs[Math.floor(Math.random() * connectionPairs.length)];
    pulseSizes[pulseIndex] = 1.3 + (Math.random() * 2.2);
    pulsePhases[pulseIndex] = Math.random();
    pulseSpeeds[pulseIndex] = 0.12 + (Math.random() * 0.16);
  }

  pulseGeometry.setAttribute("position", new THREE.BufferAttribute(pulsePositions, 3));
  pulseGeometry.setAttribute("aSize", new THREE.BufferAttribute(pulseSizes, 1));
  pulseGeometry.setAttribute("aPhase", new THREE.BufferAttribute(pulsePhases, 1));

  const pulseMaterial = registerMaterial(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio, 1.75) },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uPixelRatio;
      attribute float aSize;
      attribute float aPhase;
      varying float vAlpha;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float pulse = 0.88 + abs(sin((uTime * 2.6) + (aPhase * 6.28318))) * 0.42;
        gl_PointSize = (aSize * pulse * 24.0 * uPixelRatio) / -mvPosition.z;
        vAlpha = pulse;
      }
    `,
    fragmentShader: `
      varying float vAlpha;

      void main() {
        vec2 centered = gl_PointCoord - vec2(0.5);
        float dist = length(centered);
        float halo = smoothstep(0.5, 0.04, dist);
        float core = smoothstep(0.12, 0.0, dist);
        vec3 color = mix(vec3(0.28, 0.82, 1.0), vec3(0.92, 0.60, 1.0), core);
        gl_FragColor = vec4(color + (core * 0.36), halo * 0.98 * vAlpha);
      }
    `,
  }));
  const pulses = new THREE.Points(pulseGeometry, pulseMaterial);
  latticeShell.add(pulses);

  const scanGeometry = registerGeometry(new THREE.PlaneGeometry(11.5, 11.5));
  const scanMaterial = registerMaterial(new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;

      void main() {
        float scan = smoothstep(0.0, 0.18, sin((vUv.y * 16.0) - (uTime * 1.8)));
        float edge = smoothstep(0.48, 0.08, abs(vUv.x - 0.5));
        float alpha = scan * edge * 0.12;
        vec3 color = mix(vec3(0.10, 0.60, 0.98), vec3(0.54, 0.30, 0.94), vUv.y);
        gl_FragColor = vec4(color, alpha);
      }
    `,
  }));
  const scanPlane = new THREE.Mesh(scanGeometry, scanMaterial);
  scanPlane.rotation.y = -0.24;
  scanPlane.position.set(3.8, 0.1, -0.2);
  latticeRoot.add(scanPlane);

  const makeRing = ({ radius, tube, arc, color, opacity, rotation, position }) => {
    const ringGeometry = registerGeometry(
      new THREE.TorusGeometry(radius, tube, 18, 180, arc),
    );
    const ringMaterial = registerMaterial(
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const ring = new THREE.Mesh(ringGeometry, ringMaterial);
    ring.rotation.set(rotation.x, rotation.y, rotation.z);
    ring.position.copy(position);
    ringMeshes.push(ring);
    latticeRoot.add(ring);
  };

  const makeRibbon = ({ points, radius, color, opacity, rotationSpeed }) => {
    const curve = new THREE.CatmullRomCurve3(points);
    const ribbonGeometry = registerGeometry(
      new THREE.TubeGeometry(curve, 96, radius, 10, false),
    );
    const ribbonMaterial = registerMaterial(
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const ribbon = new THREE.Mesh(ribbonGeometry, ribbonMaterial);
    ribbon.userData.rotationSpeed = rotationSpeed;
    ribbonMeshes.push(ribbon);
    latticeRoot.add(ribbon);
  };

  makeRing({
    radius: 7.2,
    tube: 0.12,
    arc: Math.PI * 1.56,
    color: 0x60a6ff,
    opacity: 0.2,
    rotation: new THREE.Euler(0.9, -0.44, 0.18),
    position: new THREE.Vector3(4.6, 0.3, 0.4),
  });
  makeRing({
    radius: 5.8,
    tube: 0.08,
    arc: Math.PI * 1.38,
    color: 0xa265ff,
    opacity: 0.18,
    rotation: new THREE.Euler(0.36, 0.68, -0.62),
    position: new THREE.Vector3(4.3, -0.3, 0.8),
  });
  makeRing({
    radius: 8.4,
    tube: 0.06,
    arc: Math.PI * 1.18,
    color: 0x54d4ff,
    opacity: 0.12,
    rotation: new THREE.Euler(-0.22, 0.18, 0.94),
    position: new THREE.Vector3(5.4, -1.0, -0.2),
  });

  makeRibbon({
    points: [
      new THREE.Vector3(-7.6, -2.4, -2.4),
      new THREE.Vector3(-2.8, -1.1, -0.8),
      new THREE.Vector3(1.4, 0.8, 1.6),
      new THREE.Vector3(5.7, 1.1, 1.8),
      new THREE.Vector3(8.2, 0.2, 1.1),
    ],
    radius: 0.08,
    color: 0x74a7ff,
    opacity: 0.13,
    rotationSpeed: 0.03,
  });
  makeRibbon({
    points: [
      new THREE.Vector3(-6.2, 2.6, -1.4),
      new THREE.Vector3(-2.4, 1.2, 0.9),
      new THREE.Vector3(0.8, -0.1, 2.4),
      new THREE.Vector3(4.8, -1.4, 1.6),
      new THREE.Vector3(7.2, -1.8, -0.4),
    ],
    radius: 0.05,
    color: 0xaa6dff,
    opacity: 0.11,
    rotationSpeed: -0.025,
  });
  makeRibbon({
    points: [
      new THREE.Vector3(-7.0, 0.8, 2.6),
      new THREE.Vector3(-3.5, 0.1, 0.6),
      new THREE.Vector3(0.4, -1.0, -1.6),
      new THREE.Vector3(4.4, -0.7, -2.0),
      new THREE.Vector3(8.0, 1.8, -1.1),
    ],
    radius: 0.045,
    color: 0x4cd8ff,
    opacity: 0.09,
    rotationSpeed: 0.02,
  });

  const frontLight = new THREE.PointLight(0x78b6ff, 1.6, 28, 2.2);
  frontLight.position.set(8.2, 4.2, 9);
  scene.add(frontLight);

  const sideLight = new THREE.PointLight(0xa15cf4, 1.15, 28, 2.4);
  sideLight.position.set(-2.8, -2.2, 3.5);
  scene.add(sideLight);

  const ambient = new THREE.AmbientLight(0x7aa4ff, 0.22);
  scene.add(ambient);

  camera.position.set(1.7, 0.22, 18);

  const resize = () => {
    const { width, height } = heroSection.getBoundingClientRect();
    const safeWidth = Math.max(width, 320);
    const safeHeight = Math.max(height, 400);
    const pixelRatio = Math.min(window.devicePixelRatio || 1, desktopQuery.matches ? 1.75 : 1.3);
    const bloomEnabled = desktopQuery.matches && !reduceMotion.matches;

    camera.aspect = safeWidth / safeHeight;
    camera.updateProjectionMatrix();

    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(safeWidth, safeHeight, false);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(safeWidth, safeHeight);
    nodeMaterial.uniforms.uPixelRatio.value = pixelRatio;
    microNodeMaterial.uniforms.uPixelRatio.value = pixelRatio;
    pulseMaterial.uniforms.uPixelRatio.value = pixelRatio;

    bloomPass.enabled = bloomEnabled;
    bloomPass.strength = bloomEnabled ? 1.1 : 0.0;
    bloomPass.radius = bloomEnabled ? 1.0 : 0.0;
  };

  const updatePointer = (event) => {
    const bounds = heroSection.getBoundingClientRect();

    pointer.clientX = event.clientX;
    pointer.clientY = event.clientY;
    pointer.ndcX = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
    pointer.ndcY = -(((event.clientY - bounds.top) / bounds.height) * 2 - 1);
    pointer.targetX = THREE.MathUtils.clamp(pointer.ndcX, -1, 1);
    pointer.targetY = THREE.MathUtils.clamp(pointer.ndcY, -1, 1);
    pointer.inside = true;
  };

  heroSection.addEventListener("pointermove", updatePointer);
  heroSection.addEventListener("pointerenter", updatePointer);
  heroSection.addEventListener("pointerleave", () => {
    pointer.inside = false;
  });

  const visibilityObserver = new IntersectionObserver(
    ([entry]) => {
      isVisible = entry.isIntersecting;
    },
    { threshold: 0.1 },
  );
  visibilityObserver.observe(heroSection);

  const resizeObserver = new ResizeObserver(() => {
    resize();
  });
  resizeObserver.observe(heroSection);
  resize();

  const vector = new THREE.Vector3();

  const animate = () => {
    frameId = window.requestAnimationFrame(animate);

    if (!isVisible) {
      return;
    }

    const elapsed = clock.getElapsedTime();
    const idleX = reduceMotion.matches ? 0 : Math.sin(elapsed * 0.18) * 0.08;
    const idleY = reduceMotion.matches ? 0 : Math.cos(elapsed * 0.24) * 0.16;
    const targetRotateY = idleY + (pointer.inside ? pointer.targetX * 0.18 : 0);
    const targetRotateX = idleX + (pointer.inside ? pointer.targetY * 0.1 : 0);

    latticeRoot.rotation.y += (targetRotateY - latticeRoot.rotation.y) * 0.045;
    latticeRoot.rotation.x += (targetRotateX - latticeRoot.rotation.x) * 0.04;
    latticeRoot.position.x += ((pointer.inside ? 4.4 + (pointer.targetX * 0.55) : 4.4) - latticeRoot.position.x) * 0.025;
    latticeRoot.position.y += ((pointer.inside ? (pointer.targetY * 0.2) - 0.15 : -0.15) - latticeRoot.position.y) * 0.025;

    camera.position.x += ((pointer.inside ? 1.7 + (pointer.targetX * 0.4) : 1.7) - camera.position.x) * 0.03;
    camera.position.y += ((pointer.inside ? 0.22 + (pointer.targetY * 0.26) : 0.22) - camera.position.y) * 0.03;
    camera.lookAt(4.6, 0.05, 0);

    if (pointer.inside) {
      raycaster.setFromCamera(new THREE.Vector2(pointer.ndcX, pointer.ndcY), camera);

      if (raycaster.ray.intersectPlane(interactionPlane, focusWorld)) {
        focusLocal.copy(focusWorld);
        latticeShell.worldToLocal(focusLocal);
        focusTarget.lerp(focusLocal, 0.14);
      }
    } else {
      focusTarget.lerp(vector.set(0, 0, 0), 0.04);
    }

    nodeMaterial.uniforms.uTime.value = elapsed;
    nodeMaterial.uniforms.uFocus.value.copy(focusTarget);
    microNodeMaterial.uniforms.uTime.value = elapsed;
    pulseMaterial.uniforms.uTime.value = elapsed;
    hazeMaterial.uniforms.uTime.value = elapsed;
    scanMaterial.uniforms.uTime.value = elapsed;

    ringMeshes.forEach((ring, index) => {
      ring.rotation.z += (0.0008 + index * 0.00045);
      ring.rotation.y += (index % 2 === 0 ? 0.00055 : -0.00042);
    });

    ribbonMeshes.forEach((ribbon, index) => {
      ribbon.rotation.y += ribbon.userData.rotationSpeed * 0.006;
      ribbon.rotation.x += (index % 2 === 0 ? 0.0005 : -0.00035);
    });

    for (let pulseIndex = 0; pulseIndex < pulseCount; pulseIndex += 1) {
      const [from, to] = pulseEdges[pulseIndex];
      const start = positions[from];
      const end = positions[to];
      const phase = (elapsed * pulseSpeeds[pulseIndex] + pulsePhases[pulseIndex]) % 1;
      const eased = THREE.MathUtils.smootherstep(phase, 0, 1);

      pulsePositions[(pulseIndex * 3) + 0] = THREE.MathUtils.lerp(start.x, end.x, eased);
      pulsePositions[(pulseIndex * 3) + 1] = THREE.MathUtils.lerp(start.y, end.y, eased);
      pulsePositions[(pulseIndex * 3) + 2] = THREE.MathUtils.lerp(start.z, end.z, eased);

      if (phase > 0.992) {
        pulseEdges[pulseIndex] = connectionPairs[Math.floor(Math.random() * connectionPairs.length)];
        pulsePhases[pulseIndex] = Math.random() * 0.24;
      }
    }

    pulseGeometry.attributes.position.needsUpdate = true;

    if (bloomPass.enabled) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  };

  animate();

  window.addEventListener("resize", resize);
  window.addEventListener("beforeunload", () => {
    cancelAnimationFrame(frameId);
    resizeObserver.disconnect();
    visibilityObserver.disconnect();
    renderer.dispose();
    composer.dispose?.();
    disposableGeometries.forEach((geometry) => geometry.dispose());
    disposableMaterials.forEach((material) => material.dispose());
  });
}
