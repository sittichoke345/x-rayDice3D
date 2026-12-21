import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type {
  DiceScanStatus,
  PaletteConfig,
  ScannerSettings,
  SignalFrameData,
} from '../types/scanner';

// Pre-allocated scratch helpers (zero GC inside render loop)
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _lowColor = new THREE.Color();
const _midColor = new THREE.Color();
const _highColor = new THREE.Color();

const DIE_SIZE = 0.72;
const DIE_HALF = DIE_SIZE / 2;
const DISH_TOP_Y = 0.12;

// Exact Euler rotations that put each face (1..6) pointing straight UP (+Y)
// Local face layout: +Y=1, -Y=6, +Z=2, -Z=5, +X=3, -X=4
const FACE_TOP_ROTATIONS: Record<number, [number, number, number]> = {
  1: [0, 0, 0],
  6: [Math.PI, 0, 0],
  2: [-Math.PI / 2, 0, 0],
  5: [Math.PI / 2, 0, 0],
  3: [0, 0, Math.PI / 2],
  4: [0, 0, -Math.PI / 2],
};

// Standard triangular resting spots well inside the cup base (inner radius ~2.05)
const REST_POSITIONS: [number, number][] = [
  [-0.64, 0.36],
  [0.64, 0.36],
  [0.0, -0.68],
];

const PIP_OFFSET = 0.165;
const PIP_PATTERNS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [
    [-PIP_OFFSET, -PIP_OFFSET],
    [PIP_OFFSET, PIP_OFFSET],
  ],
  3: [
    [-PIP_OFFSET, -PIP_OFFSET],
    [0, 0],
    [PIP_OFFSET, PIP_OFFSET],
  ],
  4: [
    [-PIP_OFFSET, -PIP_OFFSET],
    [PIP_OFFSET, -PIP_OFFSET],
    [-PIP_OFFSET, PIP_OFFSET],
    [PIP_OFFSET, PIP_OFFSET],
  ],
  5: [
    [-PIP_OFFSET, -PIP_OFFSET],
    [PIP_OFFSET, -PIP_OFFSET],
    [0, 0],
    [-PIP_OFFSET, PIP_OFFSET],
    [PIP_OFFSET, PIP_OFFSET],
  ],
  6: [
    [-PIP_OFFSET, -PIP_OFFSET],
    [PIP_OFFSET, -PIP_OFFSET],
    [-PIP_OFFSET, 0],
    [PIP_OFFSET, 0],
    [-PIP_OFFSET, PIP_OFFSET],
    [PIP_OFFSET, PIP_OFFSET],
  ],
};

function createDieMesh(
  bodyGeo: THREE.BufferGeometry,
  bodyMat: THREE.MeshPhysicalMaterial,
  pipGeo: THREE.BufferGeometry,
  pipLargeGeo: THREE.BufferGeometry,
  redPipMat: THREE.MeshStandardMaterial,
  darkPipMat: THREE.MeshStandardMaterial,
  ringMat: THREE.MeshBasicMaterial,
  ringGeo: THREE.BufferGeometry,
): { group: THREE.Group; lockRing: THREE.Mesh } {
  const group = new THREE.Group();
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const surface = DIE_HALF + 0.004;

  const addFacePips = (
    faceNum: number,
    normal: [number, number, number],
    rotEuler: [number, number, number],
  ) => {
    const faceGroup = new THREE.Group();
    faceGroup.position.set(normal[0] * surface, normal[1] * surface, normal[2] * surface);
    faceGroup.rotation.set(rotEuler[0], rotEuler[1], rotEuler[2]);

    const coords = PIP_PATTERNS[faceNum];
    const isRed = faceNum === 1 || faceNum === 4;
    const mat = isRed ? redPipMat : darkPipMat;
    const geo = faceNum === 1 ? pipLargeGeo : pipGeo;

    for (const [px, py] of coords) {
      const pip = new THREE.Mesh(geo, mat);
      pip.position.set(px, py, 0);
      faceGroup.add(pip);
    }
    group.add(faceGroup);
  };

  // +Y = 1 (facing straight up)
  addFacePips(1, [0, 1, 0], [-Math.PI / 2, 0, 0]);
  // -Y = 6
  addFacePips(6, [0, -1, 0], [Math.PI / 2, 0, 0]);
  // +Z = 2
  addFacePips(2, [0, 0, 1], [0, 0, 0]);
  // -Z = 5
  addFacePips(5, [0, 0, -1], [0, Math.PI, 0]);
  // +X = 3
  addFacePips(3, [1, 0, 0], [0, Math.PI / 2, 0]);
  // -X = 4
  addFacePips(4, [-1, 0, 0], [0, -Math.PI / 2, 0]);

  // Subtle floating scan lock ring beneath each die
  const lockRing = new THREE.Mesh(ringGeo, ringMat);
  lockRing.rotation.x = -Math.PI / 2;
  lockRing.position.y = -DIE_HALF + 0.025;
  lockRing.visible = false;
  group.add(lockRing);

  return { group, lockRing };
}

function createDishFeltTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  const grad = ctx.createRadialGradient(c, c, 20, c, c, c);
  grad.addColorStop(0, '#1e2634');
  grad.addColorStop(0.7, '#141a24');
  grad.addColorStop(1, '#0d1219');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle fine textile/felt speckle
  for (let i = 0; i < 3600; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const a = 0.025 + Math.random() * 0.035;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.6})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Concentric precision scan rings painted onto the dish
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.24)';
  ctx.lineWidth = 2;
  [90, 165, 224].forEach((r) => {
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Subtle radial ticks
  for (let i = 0; i < 36; i++) {
    const ang = (i / 36) * Math.PI * 2;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(226, 232, 240, 0.28)' : 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = i % 3 === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(ang) * 204, c + Math.sin(ang) * 204);
    ctx.lineTo(c + Math.cos(ang) * 224, c + Math.sin(ang) * 224);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface DiceCupSceneHandle {
  group: THREE.Group;
  getStatus: () => DiceScanStatus;
  triggerShake: () => void;
  triggerScan: () => void;
  update: (
    delta: number,
    elapsed: number,
    frame: SignalFrameData,
    videoTex: THREE.CanvasTexture,
    settings: ScannerSettings,
    palette: PaletteConfig,
  ) => void;
  dispose: () => void;
}

export function createDiceCupScene(isSoftwareGl: boolean): DiceCupSceneHandle {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  // Shared materials
  const dishFeltTex = createDishFeltTexture();
  disposables.push(dishFeltTex);

  // =========================================================================
  // 1. CALIBRATED DICE DISH / TRAY (sits flush on main plinth at y = 0.01)
  // =========================================================================
  const dishProfile = [
    new THREE.Vector2(0, 0.01),
    new THREE.Vector2(2.42, 0.01),
    new THREE.Vector2(2.58, 0.09),
    new THREE.Vector2(2.62, 0.28),
    new THREE.Vector2(2.48, 0.30),
    new THREE.Vector2(2.35, 0.14),
    new THREE.Vector2(0, 0.12),
  ];
  const dishGeo = new THREE.LatheGeometry(dishProfile, 72);
  const dishMat = new THREE.MeshStandardMaterial({
    color: '#1b2330',
    metalness: 0.72,
    roughness: 0.32,
  });
  const dishMesh = new THREE.Mesh(dishGeo, dishMat);
  dishMesh.receiveShadow = true;
  dishMesh.castShadow = true;
  group.add(dishMesh);

  // Velvet/calibrated inner floor mat
  const matGeo = new THREE.CircleGeometry(2.34, 64);
  const matSurface = new THREE.MeshStandardMaterial({
    map: dishFeltTex,
    roughness: 0.9,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const matMesh = new THREE.Mesh(matGeo, matSurface);
  matMesh.rotation.x = -Math.PI / 2;
  matMesh.position.y = DISH_TOP_Y + 0.008;
  matMesh.receiveShadow = true;
  group.add(matMesh);

  // Brushed brass/accent trim ring framing the dish
  const dishRimGeo = new THREE.TorusGeometry(2.55, 0.032, 16, 84);
  const dishRimMat = new THREE.MeshStandardMaterial({
    color: '#94a3b8',
    metalness: 0.9,
    roughness: 0.2,
  });
  const dishRim = new THREE.Mesh(dishRimGeo, dishRimMat);
  dishRim.rotation.x = Math.PI / 2;
  dishRim.position.y = 0.28;
  group.add(dishRim);

  disposables.push(dishGeo, dishMat, matGeo, matSurface, dishRimGeo, dishRimMat);

  // =========================================================================
  // 2. THREE PRECISION ROUNDED DICE (composite geometry + real 3D enamel pips)
  // =========================================================================
  const dieBodyGeo = new RoundedBoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE, 4, 0.085);
  const dieBodyMat = new THREE.MeshPhysicalMaterial({
    color: '#f5f1e6',
    roughness: 0.22,
    metalness: 0.04,
    clearcoat: 0.85,
    clearcoatRoughness: 0.14,
  });
  const pipGeo = new THREE.CircleGeometry(0.064, 24);
  const pipLargeGeo = new THREE.CircleGeometry(0.112, 28);
  const redPipMat = new THREE.MeshStandardMaterial({
    color: '#b91c1c',
    roughness: 0.28,
    metalness: 0.12,
  });
  const darkPipMat = new THREE.MeshStandardMaterial({
    color: '#111827',
    roughness: 0.3,
    metalness: 0.15,
  });
  const lockRingGeo = new THREE.RingGeometry(0.45, 0.52, 32);
  const lockRingMat = new THREE.MeshBasicMaterial({
    color: '#f59e0b',
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });

  disposables.push(
    dieBodyGeo,
    dieBodyMat,
    pipGeo,
    pipLargeGeo,
    redPipMat,
    darkPipMat,
    lockRingGeo,
    lockRingMat,
  );

  const diceNodes = [0, 1, 2].map(() =>
    createDieMesh(
      dieBodyGeo,
      dieBodyMat,
      pipGeo,
      pipLargeGeo,
      redPipMat,
      darkPipMat,
      lockRingMat,
      lockRingGeo,
    ),
  );
  diceNodes.forEach((d) => group.add(d.group));

  // Initial valid resting dice state (4, 5, 2 -> total 11)
  const dieValues: [number, number, number] = [4, 5, 2];
  const restYaw: [number, number, number] = [0.22, -0.35, 0.14];
  const targetValues: [number, number, number] = [4, 5, 2];

  // Position dice initially
  diceNodes.forEach((d, idx) => {
    d.group.position.set(REST_POSITIONS[idx][0], DISH_TOP_Y + DIE_HALF, REST_POSITIONS[idx][1]);
    const rot = FACE_TOP_ROTATIONS[dieValues[idx]];
    d.group.rotation.set(rot[0], rot[1] + restYaw[idx], rot[2]);
  });

  // =========================================================================
  // 3. SCULPTED COVERING CUP (Composite LatheGeometry + collar + top knob)
  // =========================================================================
  const cupGroup = new THREE.Group();
  const cupPoints = [
    new THREE.Vector2(2.14, 0.0),
    new THREE.Vector2(2.16, 0.12),
    new THREE.Vector2(2.04, 0.25),
    new THREE.Vector2(1.88, 1.15),
    new THREE.Vector2(1.76, 1.82),
    new THREE.Vector2(1.52, 2.28),
    new THREE.Vector2(1.12, 2.58),
    new THREE.Vector2(0.55, 2.74),
    new THREE.Vector2(0.0, 2.78),
  ];
  const cupGeo = new THREE.LatheGeometry(cupPoints, 72);

  // Material 1: Luminous Optical X-Ray Cup (keeps the 3 ivory dice razor-sharp inside!)
  const cupGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#60a5fa',
    emissive: '#1d4ed8',
    emissiveIntensity: 0.32,
    roughness: 0.14,
    metalness: 0.12,
    transparent: true,
    opacity: isSoftwareGl ? 0.26 : 0.28,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // Material 2: Opaque Lacquer Obsidian Ceramic (classic covered cup!)
  const cupOpaqueMat = new THREE.MeshPhysicalMaterial({
    color: '#1b222e',
    roughness: 0.28,
    metalness: 0.42,
    clearcoat: 0.9,
    clearcoatRoughness: 0.18,
    side: THREE.DoubleSide,
  });

  // Material 3: CAD / LiDAR Wireframe Scan Shell
  const cupWireMat = new THREE.MeshBasicMaterial({
    color: '#f59e0b',
    wireframe: true,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });

  const cupShell = new THREE.Mesh(cupGeo, cupGlassMat);
  cupShell.renderOrder = 3;
  cupShell.castShadow = true;
  cupGroup.add(cupShell);

  // Secondary delicate wireframe overlay visible on glass & wireframe modes
  const cupEdgeOverlay = new THREE.Mesh(cupGeo, cupWireMat);
  cupEdgeOverlay.scale.setScalar(1.003);
  cupEdgeOverlay.renderOrder = 4;
  cupGroup.add(cupEdgeOverlay);

  // Machined metallic bottom lip ring wrapping the cup rim
  const cupLipGeo = new THREE.TorusGeometry(2.14, 0.048, 16, 84);
  const cupMetalMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    metalness: 0.92,
    roughness: 0.18,
  });
  const cupLip = new THREE.Mesh(cupLipGeo, cupMetalMat);
  cupLip.rotation.x = Math.PI / 2;
  cupLip.position.y = 0.045;
  cupGroup.add(cupLip);

  // Upper decorative equatorial band
  const cupBandGeo = new THREE.TorusGeometry(1.78, 0.02, 12, 84);
  const cupAccentMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    emissive: '#f59e0b',
    emissiveIntensity: 0.55,
    metalness: 0.5,
    roughness: 0.25,
  });
  const cupBand = new THREE.Mesh(cupBandGeo, cupAccentMat);
  cupBand.rotation.x = Math.PI / 2;
  cupBand.position.y = 1.72;
  cupGroup.add(cupBand);

  // Sculpted top knob handle (composite collar + neck + cap)
  const knobCollarGeo = new THREE.CylinderGeometry(0.42, 0.56, 0.14, 32);
  const knobNeckGeo = new THREE.CylinderGeometry(0.22, 0.28, 0.24, 24);
  const knobCapGeo = new THREE.SphereGeometry(0.32, 32, 18);
  knobCapGeo.scale(1.18, 0.62, 1.18);

  const knobCollar = new THREE.Mesh(knobCollarGeo, cupMetalMat);
  knobCollar.position.y = 2.78;
  const knobNeck = new THREE.Mesh(knobNeckGeo, dishMat);
  knobNeck.position.y = 2.94;
  const knobCap = new THREE.Mesh(knobCapGeo, cupMetalMat);
  knobCap.position.y = 3.12;
  cupGroup.add(knobCollar, knobNeck, knobCap);

  cupGroup.position.y = DISH_TOP_Y;
  group.add(cupGroup);

  disposables.push(
    cupGeo,
    cupGlassMat,
    cupOpaqueMat,
    cupWireMat,
    cupLipGeo,
    cupMetalMat,
    cupBandGeo,
    cupAccentMat,
    knobCollarGeo,
    knobNeckGeo,
    knobCapGeo,
  );

  // =========================================================================
  // 4. VOLUMETRIC 3D SCAN RING & LASER PLANE (sweeps vertically over cup)
  // =========================================================================
  const scanRingGroup = new THREE.Group();
  const scanRingGeo = new THREE.TorusGeometry(2.38, 0.028, 12, 96);
  const scanRingMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    emissive: '#f59e0b',
    emissiveIntensity: 1.65,
    roughness: 0.2,
    metalness: 0.1,
  });
  const scanRing = new THREE.Mesh(scanRingGeo, scanRingMat);
  scanRing.rotation.x = Math.PI / 2;
  scanRingGroup.add(scanRing);

  // Translucent laser slice disc illuminating inside the cup
  const scanDiscGeo = new THREE.CircleGeometry(2.35, 64);
  const scanDiscMat = new THREE.MeshBasicMaterial({
    color: '#f59e0b',
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const scanDisc = new THREE.Mesh(scanDiscGeo, scanDiscMat);
  scanDisc.rotation.x = -Math.PI / 2;
  scanRingGroup.add(scanDisc);

  // Subtle laser crosshair lines inside the scan plane
  const crossPts = new Float32Array([
    -2.32, 0.01, 0, 2.32, 0.01, 0,
    0, 0.01, -2.32, 0, 0.01, 2.32,
  ]);
  const crossGeo = new THREE.BufferGeometry();
  crossGeo.setAttribute('position', new THREE.BufferAttribute(crossPts, 3));
  const crossMat = new THREE.LineBasicMaterial({
    color: '#fef3c7',
    transparent: true,
    opacity: 0.55,
  });
  scanRingGroup.add(new THREE.LineSegments(crossGeo, crossMat));

  group.add(scanRingGroup);
  disposables.push(scanRingGeo, scanRingMat, scanDiscGeo, scanDiscMat, crossGeo, crossMat);

  // =========================================================================
  // 5. SURROUNDING AUDIO-REACTIVE FREQUENCY CROWN (72 instanced towers)
  // =========================================================================
  const BAR_COUNT = 72;
  const barGeo = new THREE.BoxGeometry(0.11, 1, 0.14);
  barGeo.translate(0, 0.5, 0);
  const barMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    metalness: 0.48,
    roughness: 0.28,
    emissive: '#0f172a',
    emissiveIntensity: 0.2,
  });
  const barsInst = new THREE.InstancedMesh(barGeo, barMat, BAR_COUNT);
  barsInst.frustumCulled = false;
  group.add(barsInst);
  disposables.push(barGeo, barMat);

  // =========================================================================
  // 6. SUBTLE 3D OPTICAL VIDEO MONITOR PANEL (angled behind the cup pedestal)
  // =========================================================================
  const monitorGroup = new THREE.Group();
  monitorGroup.position.set(0, 1.95, -4.15);

  const screenGeo = new THREE.PlaneGeometry(3.4, 1.9);
  const screenMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.88,
  });
  const screenMesh = new THREE.Mesh(screenGeo, screenMat);
  monitorGroup.add(screenMesh);

  const screenFrameGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(3.52, 2.02, 0.06));
  const screenFrameMat = new THREE.LineBasicMaterial({ color: '#94a3b8', transparent: true, opacity: 0.65 });
  const screenFrame = new THREE.LineSegments(screenFrameGeo, screenFrameMat);
  monitorGroup.add(screenFrame);

  // Slim twin support masts seated flush on plinth
  const mastGeo = new THREE.CylinderGeometry(0.032, 0.038, 1.15, 10);
  [-1.2, 1.2].forEach((mx) => {
    const mast = new THREE.Mesh(mastGeo, cupMetalMat);
    mast.position.set(mx, -1.48, 0);
    monitorGroup.add(mast);
  });

  // Monitor slate kept subtle & hidden in dual-view dice layout (LiveFeedPanel sits beside it)
  monitorGroup.visible = false;
  group.add(monitorGroup);
  disposables.push(screenGeo, screenMat, screenFrameGeo, screenFrameMat, mastGeo);

  // =========================================================================
  // STATE MACHINE: Idle / Shaking / Scanning / Done
  // =========================================================================
  let phase: DiceScanStatus['phase'] = 'idle';
  let phaseTime = 0;
  let scanProgress = 0;
  let scanned = false;
  let lockedCount = 0;
  let scanId = 0;
  let activeCount: 2 | 3 = 3;
  let cupCurrentY = DISH_TOP_Y;

  const REST_POSITIONS_2: [number, number][] = [
    [-0.68, 0.08],
    [0.68, -0.08],
  ];

  const computeTotal = () => {
    let sum = 0;
    for (let i = 0; i < activeCount; i++) {
      sum += dieValues[i];
    }
    return sum;
  };

  const statusObj: DiceScanStatus = {
    values: [...dieValues] as [number, number, number],
    count: activeCount,
    total: computeTotal(),
    phase,
    progress: 0,
    scanned,
    lockedCount: 0,
    scanId: 0,
  };

  function rollNewTargets() {
    for (let i = 0; i < 3; i++) {
      targetValues[i] = Math.floor(Math.random() * 6) + 1;
      restYaw[i] = (Math.random() - 0.5) * 1.1;
    }
  }

  // Start initial load with a fresh random 3-dice target so first scan produces live random output
  rollNewTargets();

  return {
    group,
    getStatus() {
      statusObj.values[0] = dieValues[0];
      statusObj.values[1] = dieValues[1];
      statusObj.values[2] = dieValues[2];
      statusObj.count = activeCount;
      statusObj.total = computeTotal();
      statusObj.phase = phase;
      statusObj.progress = scanProgress;
      statusObj.scanned = scanned;
      statusObj.lockedCount = Math.min(lockedCount, activeCount);
      statusObj.scanId = scanId;
      return statusObj;
    },
    triggerShake() {
      rollNewTargets();
      phase = 'shaking';
      phaseTime = 0;
      scanProgress = 0;
      scanned = false;
      lockedCount = 0;
    },
    triggerScan() {
      // Every object scan generates 3 fresh random numbers (1–6) and locks them one by one
      rollNewTargets();
      phase = 'scanning';
      phaseTime = 0;
      scanProgress = 0;
      scanned = false;
      lockedCount = 0;
    },
    update(
      delta: number,
      elapsed: number,
      frame: SignalFrameData,
      videoTex: THREE.CanvasTexture,
      settings: ScannerSettings,
      palette: PaletteConfig,
    ) {
      const dt = Math.min(delta, 0.08);
      activeCount = settings.diceCount === 2 ? 2 : 3;
      const activePositions = activeCount === 2 ? REST_POSITIONS_2 : REST_POSITIONS;
      diceNodes.forEach((d, idx) => {
        d.group.visible = idx < activeCount;
        if (idx >= activeCount) {
          d.lockRing.visible = false;
        }
      });
      _lowColor.set(palette.lowHex);
      _midColor.set(palette.midHex);
      _highColor.set(palette.highHex);

      // Update live video monitor texture
      if (screenMat.map !== videoTex) {
        screenMat.map = videoTex;
        screenMat.needsUpdate = true;
      }

      // Cup material styling
      if (settings.cupStyle === 'xray') {
        cupShell.visible = true;
        cupShell.material = cupGlassMat;
        cupShell.castShadow = false;
        cupEdgeOverlay.visible = settings.showWireframe;
        cupWireMat.opacity = 0.14;
      } else if (settings.cupStyle === 'opaque') {
        cupShell.visible = true;
        cupShell.material = cupOpaqueMat;
        cupShell.castShadow = true;
        cupEdgeOverlay.visible = false;
      } else {
        cupShell.visible = false;
        cupEdgeOverlay.visible = true;
        cupWireMat.opacity = 0.58;
      }

      // Accent colors
      cupGlassMat.color.set(palette.primaryHex);
      cupGlassMat.emissive.set(palette.midHex);
      cupWireMat.color.set(palette.primaryHex);
      cupAccentMat.color.set(palette.primaryHex);
      cupAccentMat.emissive.set(palette.primaryHex);
      scanRingMat.color.set(palette.primaryHex);
      scanRingMat.emissive.set(palette.primaryHex);
      scanDiscMat.color.set(palette.primaryHex);
      crossMat.color.set(palette.highHex);
      lockRingMat.color.set(palette.primaryHex);

      // Advance shake / scan state machine
      if (!settings.paused) {
        phaseTime += dt;
      }

      let shakeX = 0;
      let shakeZ = 0;
      let shakeBounceY = 0;

      if (phase === 'shaking') {
        const shakeDuration = 1.25;
        const p = Math.min(1, phaseTime / shakeDuration);
        const envelope = Math.sin(p * Math.PI);
        shakeX = Math.sin(phaseTime * 34) * 0.28 * envelope;
        shakeZ = Math.cos(phaseTime * 29) * 0.22 * envelope;
        shakeBounceY = Math.abs(Math.sin(phaseTime * 19)) * 0.28 * envelope;

        // Tumble active dice inside cup while shaking
        diceNodes.forEach((d, idx) => {
          if (idx >= activeCount) return;
          const restPos = activePositions[idx];
          const hop = Math.abs(Math.sin(phaseTime * 14 + idx * 1.9)) * 0.92 * envelope;
          const ox = Math.sin(phaseTime * 11 + idx * 2.3) * 0.35 * envelope;
          const oz = Math.cos(phaseTime * 9 + idx * 1.7) * 0.35 * envelope;
          d.group.position.set(
            restPos[0] + ox + shakeX * 0.4,
            DISH_TOP_Y + DIE_HALF + hop,
            restPos[1] + oz + shakeZ * 0.4,
          );
          d.group.rotation.set(
            phaseTime * (11 + idx * 2),
            phaseTime * (8 + idx * 3),
            phaseTime * (9 + idx),
          );
          d.lockRing.visible = false;
        });

        if (phaseTime >= shakeDuration) {
          phase = 'scanning';
          phaseTime = 0;
          scanProgress = 0;
          lockedCount = 0;
        }
      } else {
        // Settle active dice smoothly into exact target face-up orientation
        diceNodes.forEach((d, idx) => {
          if (idx >= activeCount) return;
          const restPos = activePositions[idx];
          const rot = FACE_TOP_ROTATIONS[dieValues[idx]];
          const targetX = restPos[0];
          const targetY = DISH_TOP_Y + DIE_HALF;
          const targetZ = restPos[1];

          d.group.position.x = THREE.MathUtils.damp(d.group.position.x, targetX, 12, dt);
          d.group.position.y = THREE.MathUtils.damp(d.group.position.y, targetY, 12, dt);
          d.group.position.z = THREE.MathUtils.damp(d.group.position.z, targetZ, 12, dt);

          // While a die is still being scanned and unlocked, give a subtle kinetic scan pulse/spin
          if (phase === 'scanning' && idx >= lockedCount) {
            d.group.rotation.x = phaseTime * (7 + idx * 1.4);
            d.group.rotation.y = phaseTime * (5 + idx * 1.8);
            d.group.rotation.z = phaseTime * (4 + idx);
          } else {
            d.group.rotation.x = THREE.MathUtils.damp(d.group.rotation.x, rot[0], 14, dt);
            d.group.rotation.y = THREE.MathUtils.damp(d.group.rotation.y, rot[1] + restYaw[idx], 14, dt);
            d.group.rotation.z = THREE.MathUtils.damp(d.group.rotation.z, rot[2], 14, dt);
          }
        });
      }

      // Cup lift damping (never lifts during active shake!)
      const cupTargetY =
        phase === 'shaking'
          ? DISH_TOP_Y + shakeBounceY
          : settings.cupLifted
            ? DISH_TOP_Y + 3.05
            : DISH_TOP_Y;
      cupCurrentY = THREE.MathUtils.damp(cupCurrentY, cupTargetY, 7.2, dt);
      cupGroup.position.set(shakeX, cupCurrentY, shakeZ);

      // Sweeping laser scan ring logic — locks random die 1 -> 2 -> 3 sequentially
      const scanDuration = 2.0 / Math.max(0.4, settings.scanSpeed);
      if (phase === 'scanning') {
        scanProgress = Math.min(1, phaseTime / scanDuration);
        const ySweep =
          scanProgress < 0.5
            ? THREE.MathUtils.lerp(2.95, 0.22, scanProgress * 2)
            : THREE.MathUtils.lerp(0.22, 2.95, (scanProgress - 0.5) * 2);
        scanRingGroup.visible = true;
        scanRingGroup.position.y = ySweep;

        const thresholds = activeCount === 2 ? [0.45, 0.85] : [0.38, 0.64, 0.90];
        let nextLocked = 0;
        for (let i = 0; i < activeCount; i++) {
          if (scanProgress >= thresholds[i]) {
            if (lockedCount <= i) {
              dieValues[i] = targetValues[i];
            }
            nextLocked = i + 1;
          }
        }
        lockedCount = nextLocked;

        // Show target-lock rings around each active die once locked
        diceNodes.forEach((d, idx) => {
          d.lockRing.visible = idx < activeCount && idx < lockedCount;
        });

        if (phaseTime >= scanDuration) {
          for (let i = 0; i < activeCount; i++) {
            dieValues[i] = targetValues[i];
          }
          lockedCount = activeCount;
          phase = 'done';
          scanProgress = 1;
          scanned = true;
          scanId += 1;
        }
      } else {
        // Gentle ambient scan ring sweep synced to scanSpeed when enabled
        scanRingGroup.visible = settings.showScanBeam;
        if (settings.showScanBeam) {
          const gentle = 0.5 + 0.5 * Math.sin(elapsed * 1.15);
          scanRingGroup.position.y = 0.25 + gentle * 2.55;
          diceNodes.forEach((d, idx) => {
            d.lockRing.visible = idx < activeCount && scanned && scanRingGroup.position.y < 1.05;
          });
        } else {
          diceNodes.forEach((d) => {
            d.lockRing.visible = false;
          });
        }
      }

      // Dynamic scan ring scale tracks tapered cup contour
      const normH = Math.max(0, Math.min(1, (scanRingGroup.position.y - 0.1) / 2.8));
      const ringScale = 0.98 - normH * 0.22 + frame.metrics.bass * 0.04;
      scanRingGroup.scale.set(ringScale, 1, ringScale);

      // Update 72 surrounding audio-reactive frequency crown towers
      const radius = 3.72;
      for (let i = 0; i < BAR_COUNT; i++) {
        const bin = Math.floor((i / BAR_COUNT) * (frame.fft.length - 1));
        const val = frame.fft[bin];
        const height = Math.max(0.05, val * 1.85 * settings.sensitivity);
        const angle = (i / BAR_COUNT) * Math.PI * 2;
        const px = Math.cos(angle) * radius;
        const pz = Math.sin(angle) * radius;

        _dummy.position.set(px, 0.02, pz);
        _dummy.rotation.set(0, -angle, 0);
        _dummy.scale.set(1, height, 1);
        _dummy.updateMatrix();
        barsInst.setMatrixAt(i, _dummy.matrix);

        if (val < 0.5) {
          _color.copy(_lowColor).lerp(_midColor, val * 2);
        } else {
          _color.copy(_midColor).lerp(_highColor, (val - 0.5) * 2);
        }
        barsInst.setColorAt(i, _color);
      }
      barsInst.instanceMatrix.needsUpdate = true;
      if (barsInst.instanceColor) barsInst.instanceColor.needsUpdate = true;

      // Subtle video-driven luminance glow modulation on scan disc
      scanDiscMat.opacity = 0.08 + (frame.metrics.luminancePct / 100) * 0.16;
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
