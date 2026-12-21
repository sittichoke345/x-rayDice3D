import * as THREE from 'three';
import {
  createBrushedMetalRoughnessTexture,
  createCalibrationPlateTexture,
  createContactShadowTexture,
} from './proceduralTextures';

export interface ScannerRigHandle {
  group: THREE.Group;
  scanBeamGroup: THREE.Group;
  accentMeshes: THREE.MeshStandardMaterial[];
  update: (elapsed: number, showBeam: boolean, accentColor: THREE.Color, showGantry?: boolean) => void;
  dispose: () => void;
}

export function createScannerRig(maxAnisotropy: number): ScannerRigHandle {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const accentMeshes: THREE.MeshStandardMaterial[] = [];

  const dialTex = createCalibrationPlateTexture(maxAnisotropy);
  const metalRoughTex = createBrushedMetalRoughnessTexture();
  const shadowTex = createContactShadowTexture();
  disposables.push(dialTex, metalRoughTex, shadowTex);

  // Subtle floor contact shadow grounding
  const shadowGeo = new THREE.PlaneGeometry(16, 16);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = -0.34;
  group.add(shadowPlane);
  disposables.push(shadowGeo, shadowMat);

  // 1. Primary Silhouette: Stepped beveled circular plinth via LatheGeometry
  const lathePoints = [
    new THREE.Vector2(0, -0.32),
    new THREE.Vector2(5.1, -0.32),
    new THREE.Vector2(5.25, -0.24),
    new THREE.Vector2(5.25, -0.14),
    new THREE.Vector2(4.95, -0.06),
    new THREE.Vector2(4.78, -0.06),
    new THREE.Vector2(4.68, 0.0),
    new THREE.Vector2(0, 0.0),
  ];
  const baseGeo = new THREE.LatheGeometry(lathePoints, 72);
  const baseMat = new THREE.MeshStandardMaterial({
    color: '#131922',
    metalness: 0.62,
    roughness: 0.42,
    roughnessMap: metalRoughTex,
  });
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  baseMesh.receiveShadow = true;
  baseMesh.castShadow = true;
  group.add(baseMesh);
  disposables.push(baseGeo, baseMat);

  // 2. Engraved calibration dial surface (offset slightly + polygonOffset to avoid Z-fighting)
  const plateGeo = new THREE.CircleGeometry(4.64, 72);
  const plateMat = new THREE.MeshStandardMaterial({
    map: dialTex,
    metalness: 0.35,
    roughness: 0.58,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const plateMesh = new THREE.Mesh(plateGeo, plateMat);
  plateMesh.rotation.x = -Math.PI / 2;
  plateMesh.position.y = 0.012;
  plateMesh.receiveShadow = true;
  group.add(plateMesh);
  disposables.push(plateGeo, plateMat);

  // 3. Machined brushed titanium outer bezel ring
  const bezelGeo = new THREE.TorusGeometry(4.82, 0.055, 16, 96);
  const bezelMat = new THREE.MeshStandardMaterial({
    color: '#64748b',
    metalness: 0.88,
    roughness: 0.22,
  });
  const bezelMesh = new THREE.Mesh(bezelGeo, bezelMat);
  bezelMesh.rotation.x = Math.PI / 2;
  bezelMesh.position.y = -0.02;
  bezelMesh.castShadow = true;
  group.add(bezelMesh);
  disposables.push(bezelGeo, bezelMat);

  // 4. Thin luminous inner calibration ring
  const glowRingGeo = new THREE.TorusGeometry(4.42, 0.018, 12, 96);
  const glowRingMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    emissive: '#f59e0b',
    emissiveIntensity: 0.85,
    metalness: 0.2,
    roughness: 0.3,
  });
  const glowRing = new THREE.Mesh(glowRingGeo, glowRingMat);
  glowRing.rotation.x = Math.PI / 2;
  glowRing.position.y = 0.022;
  group.add(glowRing);
  accentMeshes.push(glowRingMat);
  disposables.push(glowRingGeo, glowRingMat);

  // 5. Four Corner Optical Sensor Pylons (composite foot + shaft + collar + lens)
  const pylonAngles = [
    Math.PI * 0.25,
    Math.PI * 0.75,
    Math.PI * 1.25,
    Math.PI * 1.75,
  ];
  const footGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.14, 16);
  const shaftGeo = new THREE.CylinderGeometry(0.055, 0.075, 0.85, 12);
  const collarGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.08, 16);
  const lensGeo = new THREE.SphereGeometry(0.048, 16, 12);
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    metalness: 0.78,
    roughness: 0.34,
  });
  const brightMetalMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    metalness: 0.92,
    roughness: 0.18,
  });
  const lensMat = new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#38bdf8',
    emissiveIntensity: 0.9,
    roughness: 0.1,
    metalness: 0.2,
  });
  accentMeshes.push(lensMat);
  disposables.push(footGeo, shaftGeo, collarGeo, lensGeo, darkMetalMat, brightMetalMat, lensMat);

  const pylonRadius = 4.66;
  pylonAngles.forEach((angle) => {
    const pylon = new THREE.Group();
    pylon.position.set(Math.cos(angle) * pylonRadius, 0, Math.sin(angle) * pylonRadius);
    pylon.rotation.y = -angle;

    const foot = new THREE.Mesh(footGeo, darkMetalMat);
    foot.position.y = 0.07;
    foot.castShadow = true;
    pylon.add(foot);

    const shaft = new THREE.Mesh(shaftGeo, darkMetalMat);
    shaft.position.y = 0.5;
    shaft.castShadow = true;
    pylon.add(shaft);

    const collar = new THREE.Mesh(collarGeo, brightMetalMat);
    collar.position.y = 0.92;
    pylon.add(collar);

    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.position.set(-0.07, 0.92, 0);
    pylon.add(lens);

    group.add(pylon);
  });

  // 6. Articulated Twin Lower Rail Guides (left & right along Z for scanning sweep)
  const railGeo = new THREE.BoxGeometry(0.11, 0.09, 5.2);
  const leftRail = new THREE.Mesh(railGeo, brightMetalMat);
  leftRail.position.set(-3.45, 0.06, 0);
  const rightRail = new THREE.Mesh(railGeo, brightMetalMat);
  rightRail.position.set(3.45, 0.06, 0);
  group.add(leftRail, rightRail);
  disposables.push(railGeo);

  // 7. Moving Optical Scan Beam Gantry (sweeps gently along Z axis)
  const scanBeamGroup = new THREE.Group();

  const barGeo = new THREE.BoxGeometry(6.8, 0.032, 0.032);
  const barMat = new THREE.MeshStandardMaterial({
    color: '#f59e0b',
    emissive: '#f59e0b',
    emissiveIntensity: 1.4,
    metalness: 0.1,
    roughness: 0.25,
    transparent: true,
    opacity: 0.85,
  });
  const scanBar = new THREE.Mesh(barGeo, barMat);
  scanBar.position.set(0, 2.25, 0);
  scanBeamGroup.add(scanBar);
  accentMeshes.push(barMat);

  // Translucent laser curtain dropping down from scan bar
  const curtainGeo = new THREE.PlaneGeometry(6.8, 2.2);
  const curtainMat = new THREE.MeshBasicMaterial({
    color: '#f59e0b',
    transparent: true,
    opacity: 0.065,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const curtain = new THREE.Mesh(curtainGeo, curtainMat);
  curtain.position.set(0, 1.15, 0);
  scanBeamGroup.add(curtain);

  // Side sliding carriages sitting flush on the rail guides
  const carriageGeo = new THREE.BoxGeometry(0.22, 0.22, 0.34);
  const postGeo = new THREE.CylinderGeometry(0.028, 0.028, 2.2, 10);

  [-3.45, 3.45].forEach((x) => {
    const car = new THREE.Mesh(carriageGeo, darkMetalMat);
    car.position.set(x, 0.14, 0);
    scanBeamGroup.add(car);

    const post = new THREE.Mesh(postGeo, brightMetalMat);
    post.position.set(x, 1.18, 0);
    scanBeamGroup.add(post);
  });

  group.add(scanBeamGroup);
  disposables.push(barGeo, barMat, curtainGeo, curtainMat, carriageGeo, postGeo);

  // Ambient studio floor extension grid (subtle horizon grounding)
  const floorGridGeo = new THREE.RingGeometry(5.26, 28, 64, 1);
  const floorGridMat = new THREE.MeshStandardMaterial({
    color: '#071022',
    roughness: 0.92,
    metalness: 0.1,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const floorMesh = new THREE.Mesh(floorGridGeo, floorGridMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.y = -0.32;
  floorMesh.receiveShadow = true;
  group.add(floorMesh);
  disposables.push(floorGridGeo, floorGridMat);

  return {
    group,
    scanBeamGroup,
    accentMeshes,
    update(elapsed: number, showBeam: boolean, accentColor: THREE.Color, showGantry = true) {
      leftRail.visible = showGantry;
      rightRail.visible = showGantry;
      scanBeamGroup.visible = showGantry && showBeam;
      if (showGantry && showBeam) {
        scanBeamGroup.position.z = Math.sin(elapsed * 0.7) * 2.15;
      }
      glowRingMat.color.copy(accentColor);
      glowRingMat.emissive.copy(accentColor);
      barMat.color.copy(accentColor);
      barMat.emissive.copy(accentColor);
      curtainMat.color.copy(accentColor);
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
