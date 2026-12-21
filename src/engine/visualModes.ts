import * as THREE from 'three';
import type {
  DiceScanStatus,
  PaletteConfig,
  ScanMode,
  ScannerSettings,
  SignalFrameData,
} from '../types/scanner';
import { createDiceCupScene } from './diceCupScene';
import { createSoftGlowDotTexture } from './proceduralTextures';

// Pre-allocated scratch helpers (zero GC inside per-frame loop)
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _lowColor = new THREE.Color();
const _midColor = new THREE.Color();
const _highColor = new THREE.Color();

export interface VisualModesHandle {
  group: THREE.Group;
  getDiceStatus: () => DiceScanStatus;
  triggerDiceShake: () => void;
  triggerDiceScan: () => void;
  update: (
    mode: ScanMode,
    frame: SignalFrameData,
    settings: ScannerSettings,
    palette: PaletteConfig,
    delta: number,
    elapsed: number,
  ) => void;
  dispose: () => void;
}

export function createVisualModes(maxAnisotropy: number, isSoftwareGl: boolean): VisualModesHandle {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  const glowDotTex = createSoftGlowDotTexture();
  disposables.push(glowDotTex);

  // 0. DICE CUP SCANNER MODE (3 rounded dice under sculpted cup)
  const diceCup = createDiceCupScene(isSoftwareGl);
  group.add(diceCup.group);
  disposables.push(diceCup);

  // Shared live video CanvasTexture (initialized lazily from first frame canvas)
  let videoTex: THREE.CanvasTexture | null = null;

  const ensureVideoTexture = (canvas: HTMLCanvasElement): THREE.CanvasTexture => {
    if (!videoTex) {
      videoTex = new THREE.CanvasTexture(canvas);
      videoTex.colorSpace = THREE.SRGBColorSpace;
      videoTex.anisotropy = maxAnisotropy;
      videoTex.minFilter = THREE.LinearFilter;
      videoTex.magFilter = THREE.LinearFilter;
      disposables.push(videoTex);
    }
    return videoTex;
  };

  // =========================================================================
  // 1. HYBRID MODE: 3D Video Relief Mesh + 96 Radial Audio Frequency Towers
  // =========================================================================
  const hybridGroup = new THREE.Group();
  const RELIEF_W = 63; // 64 vertices
  const RELIEF_H = 35; // 36 vertices
  const reliefGeo = new THREE.PlaneGeometry(5.8, 3.26, RELIEF_W, RELIEF_H);
  reliefGeo.rotateX(-Math.PI / 2);

  const reliefMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.34,
    metalness: 0.18,
    side: THREE.DoubleSide,
  });
  const reliefMesh = new THREE.Mesh(reliefGeo, reliefMat);
  reliefMesh.position.y = 0.72;
  hybridGroup.add(reliefMesh);

  // Wireframe mesh overlay sharing the displaced relief geometry
  const reliefWireMat = new THREE.MeshBasicMaterial({
    color: '#f59e0b',
    wireframe: true,
    transparent: true,
    opacity: 0.24,
  });
  const reliefWire = new THREE.Mesh(reliefGeo, reliefWireMat);
  reliefWire.position.y = 0.728;
  hybridGroup.add(reliefWire);

  // Thin structural cradle framing the floating relief mesh
  const frameGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(5.96, 0.08, 3.42));
  const frameMat = new THREE.LineBasicMaterial({ color: '#475569', transparent: true, opacity: 0.65 });
  const reliefFrame = new THREE.LineSegments(frameGeo, frameMat);
  reliefFrame.position.y = 0.68;
  hybridGroup.add(reliefFrame);

  // Surrounding radial audio frequency tower array (InstancedMesh)
  const BAR_COUNT = 96;
  const barGeo = new THREE.BoxGeometry(0.11, 1, 0.16);
  barGeo.translate(0, 0.5, 0); // pivot at bottom
  const barMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    metalness: 0.45,
    roughness: 0.28,
    emissive: '#1e293b',
    emissiveIntensity: 0.22,
  });
  const barsInst = new THREE.InstancedMesh(barGeo, barMat, BAR_COUNT);
  barsInst.frustumCulled = false;

  // Floating peak-hold caps
  const capGeo = new THREE.BoxGeometry(0.13, 0.045, 0.18);
  const capMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const capsInst = new THREE.InstancedMesh(capGeo, capMat, BAR_COUNT);
  capsInst.frustumCulled = false;
  const barPeaks = new Float32Array(BAR_COUNT);

  hybridGroup.add(barsInst, capsInst);
  group.add(hybridGroup);
  disposables.push(reliefGeo, reliefMat, reliefWireMat, frameGeo, frameMat, barGeo, barMat, capGeo, capMat);

  // =========================================================================
  // 2. WATERFALL MODE: Scrolling 3D Spectrogram Terrain + Live Oscilloscope
  // =========================================================================
  const waterfallGroup = new THREE.Group();
  const WF_FREQ = 64;
  const WF_TIME = 48;
  const wfHistory = new Float32Array(WF_FREQ * WF_TIME);
  const wfGeo = new THREE.PlaneGeometry(6.6, 4.6, WF_FREQ - 1, WF_TIME - 1);
  wfGeo.rotateX(-Math.PI / 2);

  // Per-vertex color buffer
  const wfColors = new Float32Array(WF_FREQ * WF_TIME * 3);
  wfGeo.setAttribute('color', new THREE.BufferAttribute(wfColors, 3));

  const wfMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.28,
    roughness: 0.42,
    side: THREE.DoubleSide,
  });
  const wfMesh = new THREE.Mesh(wfGeo, wfMat);
  wfMesh.position.set(0, 0.16, -0.1);
  waterfallGroup.add(wfMesh);

  const wfWireMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    wireframe: true,
    transparent: true,
    opacity: 0.14,
  });
  const wfWire = new THREE.Mesh(wfGeo, wfWireMat);
  wfWire.position.set(0, 0.175, -0.1);
  waterfallGroup.add(wfWire);

  // Front live stereo oscilloscope ribbon
  const OSC_COUNT = 128;
  const oscPositions = new Float32Array(OSC_COUNT * 3);
  const oscGeo = new THREE.BufferGeometry();
  oscGeo.setAttribute('position', new THREE.BufferAttribute(oscPositions, 3));
  const oscMat = new THREE.LineBasicMaterial({ color: '#fef3c7' });
  const oscLine = new THREE.Line(oscGeo, oscMat);
  oscLine.position.set(0, 1.3, 2.38);
  waterfallGroup.add(oscLine);

  group.add(waterfallGroup);
  disposables.push(wfGeo, wfMat, wfWireMat, oscGeo, oscMat);

  // =========================================================================
  // 3. VIDEO DEPTH MODE: 3D Optical Extruded Voxel Pins + Edge Point Cloud
  // =========================================================================
  const depthGroup = new THREE.Group();
  const DP_W = 48;
  const DP_H = 27;
  const DP_COUNT = DP_W * DP_H;

  const pinGeo = new THREE.BoxGeometry(0.102, 1, 0.102);
  pinGeo.translate(0, 0.5, 0);
  const pinMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    metalness: 0.35,
    roughness: 0.32,
  });
  const pinInst = new THREE.InstancedMesh(pinGeo, pinMat, DP_COUNT);
  pinInst.frustumCulled = false;
  depthGroup.add(pinInst);

  // Floating edge highlight point cloud above voxel relief
  const ptPositions = new Float32Array(DP_COUNT * 3);
  const ptColors = new Float32Array(DP_COUNT * 3);
  const ptGeo = new THREE.BufferGeometry();
  ptGeo.setAttribute('position', new THREE.BufferAttribute(ptPositions, 3));
  ptGeo.setAttribute('color', new THREE.BufferAttribute(ptColors, 3));
  const ptMat = new THREE.PointsMaterial({
    size: 0.13,
    map: glowDotTex,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
  });
  const ptCloud = new THREE.Points(ptGeo, ptMat);
  ptCloud.position.y = 0.08;
  depthGroup.add(ptCloud);

  group.add(depthGroup);
  disposables.push(pinGeo, pinMat, ptGeo, ptMat);

  // =========================================================================
  // 4. RESONANCE MODE: Harmonic Deforming Core + 3 Calibrated Gimbal Rings
  // =========================================================================
  const resonanceGroup = new THREE.Group();
  const coreGeo = new THREE.IcosahedronGeometry(1.18, 4);
  const coreBasePos = new Float32Array(coreGeo.attributes.position.array);
  const coreMat = new THREE.MeshPhysicalMaterial({
    color: '#1e293b',
    metalness: 0.78,
    roughness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.12,
    emissive: '#f59e0b',
    emissiveIntensity: 0.25,
  });
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.position.y = 1.85;
  resonanceGroup.add(coreMesh);

  const coreWireMat = new THREE.MeshBasicMaterial({
    color: '#f59e0b',
    wireframe: true,
    transparent: true,
    opacity: 0.22,
  });
  const coreWire = new THREE.Mesh(coreGeo, coreWireMat);
  coreWire.position.y = 1.85;
  resonanceGroup.add(coreWire);

  // Precision titanium gimbal rings orbiting the core
  const ringMat1 = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.9, roughness: 0.2 });
  const ringMat2 = new THREE.MeshStandardMaterial({ color: '#f59e0b', emissive: '#f59e0b', emissiveIntensity: 0.6, metalness: 0.5, roughness: 0.25 });
  const ringGeo1 = new THREE.TorusGeometry(1.88, 0.025, 16, 96);
  const ringGeo2 = new THREE.TorusGeometry(2.26, 0.018, 16, 96);
  const ringGeo3 = new THREE.TorusGeometry(2.64, 0.014, 16, 96);
  const gimbal1 = new THREE.Mesh(ringGeo1, ringMat1);
  const gimbal2 = new THREE.Mesh(ringGeo2, ringMat2);
  const gimbal3 = new THREE.Mesh(ringGeo3, ringMat1);
  gimbal1.position.y = 1.85;
  gimbal2.position.y = 1.85;
  gimbal3.position.y = 1.85;
  resonanceGroup.add(gimbal1, gimbal2, gimbal3);

  // Floating stereo circular waveform ribbon around core
  const ringWavePts = new Float32Array(OSC_COUNT * 3);
  const ringWaveGeo = new THREE.BufferGeometry();
  ringWaveGeo.setAttribute('position', new THREE.BufferAttribute(ringWavePts, 3));
  const ringWaveMat = new THREE.LineBasicMaterial({ color: '#e0f2fe' });
  const ringWaveLine = new THREE.LineLoop(ringWaveGeo, ringWaveMat);
  ringWaveLine.position.y = 1.85;
  resonanceGroup.add(ringWaveLine);

  group.add(resonanceGroup);
  disposables.push(
    coreGeo,
    coreMat,
    coreWireMat,
    ringMat1,
    ringMat2,
    ringGeo1,
    ringGeo2,
    ringGeo3,
    ringWaveGeo,
    ringWaveMat,
  );

  // Initial scroll tick counter for waterfall
  let wfFrameSkip = 0;

  return {
    group,
    getDiceStatus() {
      return diceCup.getStatus();
    },
    triggerDiceShake() {
      diceCup.triggerShake();
    },
    triggerDiceScan() {
      diceCup.triggerScan();
    },
    update(
      mode: ScanMode,
      frame: SignalFrameData,
      settings: ScannerSettings,
      palette: PaletteConfig,
      delta: number,
      elapsed: number,
    ) {
      diceCup.group.visible = mode === 'dice';
      hybridGroup.visible = mode === 'hybrid';
      waterfallGroup.visible = mode === 'waterfall';
      depthGroup.visible = mode === 'depth';
      resonanceGroup.visible = mode === 'resonance';

      _lowColor.set(palette.lowHex);
      _midColor.set(palette.midHex);
      _highColor.set(palette.highHex);

      const tex = ensureVideoTexture(frame.videoCanvas);
      if (frame.videoTextureNeedsUpdate) {
        tex.needsUpdate = true;
      }

      if (mode === 'dice') {
        diceCup.update(delta, elapsed, frame, tex, settings, palette);
        return;
      }

      const depthGain = settings.depthGain;
      const gW = frame.gridWidth;
      const gH = frame.gridHeight;

      const sampleDepth = (idx: number): number => {
        if (settings.depthChannel === 'luminance') return frame.luminance[idx];
        if (settings.depthChannel === 'edges') return frame.edges[idx];
        return Math.min(1, frame.luminance[idx] * 0.65 + frame.edges[idx] * 0.65);
      };

      // ---- 1. HYBRID MODE ----
      if (mode === 'hybrid') {
        if (reliefMat.map !== tex) {
          reliefMat.map = tex;
          reliefMat.needsUpdate = true;
        }
        reliefWire.visible = settings.showWireframe;
        reliefWireMat.color.set(palette.primaryHex);

        const pos = reliefGeo.attributes.position as THREE.BufferAttribute;
        for (let y = 0; y < gH; y++) {
          for (let x = 0; x < gW; x++) {
            const idx = y * gW + x;
            const d = sampleDepth(idx);
            const h = d * 1.15 * depthGain;
            pos.setY(idx, h);
          }
        }
        pos.needsUpdate = true;
        reliefGeo.computeVertexNormals();

        // Update 96 radial frequency towers
        const radius = 3.92;
        for (let i = 0; i < BAR_COUNT; i++) {
          const bin = Math.floor((i / BAR_COUNT) * (frame.fft.length - 1));
          const val = frame.fft[bin];
          const height = Math.max(0.06, val * 2.15 * settings.sensitivity);
          const angle = (i / BAR_COUNT) * Math.PI * 2;
          const px = Math.cos(angle) * radius;
          const pz = Math.sin(angle) * radius;

          _dummy.position.set(px, 0.02, pz);
          _dummy.rotation.set(0, -angle, 0);
          _dummy.scale.set(1, height, 1);
          _dummy.updateMatrix();
          barsInst.setMatrixAt(i, _dummy.matrix);

          // Peak hold cap gravity decay
          if (height > barPeaks[i]) barPeaks[i] = height;
          else barPeaks[i] = Math.max(0.08, barPeaks[i] - 0.022);

          _dummy.position.set(px, 0.06 + barPeaks[i], pz);
          _dummy.scale.set(1, 1, 1);
          _dummy.updateMatrix();
          capsInst.setMatrixAt(i, _dummy.matrix);

          if (val < 0.5) {
            _color.copy(_lowColor).lerp(_midColor, val * 2);
          } else {
            _color.copy(_midColor).lerp(_highColor, (val - 0.5) * 2);
          }
          barsInst.setColorAt(i, _color);
          capsInst.setColorAt(i, _highColor);
        }
        barsInst.instanceMatrix.needsUpdate = true;
        if (barsInst.instanceColor) barsInst.instanceColor.needsUpdate = true;
        capsInst.instanceMatrix.needsUpdate = true;
        if (capsInst.instanceColor) capsInst.instanceColor.needsUpdate = true;
      }

      // ---- 2. WATERFALL MODE ----
      if (mode === 'waterfall') {
        wfWire.visible = settings.showWireframe;
        wfWireMat.color.set(palette.primaryHex);
        oscMat.color.set(palette.highHex);

        // Shift spectrogram rows backward along Z axis
        if (!settings.paused) {
          wfFrameSkip++;
          if (wfFrameSkip >= 1) {
            wfFrameSkip = 0;
            for (let row = WF_TIME - 1; row > 0; row--) {
              const dst = row * WF_FREQ;
              const src = (row - 1) * WF_FREQ;
              for (let col = 0; col < WF_FREQ; col++) {
                wfHistory[dst + col] = wfHistory[src + col];
              }
            }
            for (let col = 0; col < WF_FREQ; col++) {
              const bin = Math.floor((col / (WF_FREQ - 1)) * (frame.fft.length - 1));
              wfHistory[col] = frame.fft[bin];
            }
          }
        }

        const wfPos = wfGeo.attributes.position as THREE.BufferAttribute;
        const wfCol = wfGeo.attributes.color as THREE.BufferAttribute;
        for (let row = 0; row < WF_TIME; row++) {
          const fade = 1 - (row / WF_TIME) * 0.45;
          for (let col = 0; col < WF_FREQ; col++) {
            const idx = row * WF_FREQ + col;
            const v = wfHistory[idx];
            const h = v * 2.1 * depthGain * fade;
            wfPos.setY(idx, h);

            if (v < 0.45) {
              _color.copy(_lowColor).lerp(_midColor, v / 0.45);
            } else {
              _color.copy(_midColor).lerp(_highColor, Math.min(1, (v - 0.45) / 0.55));
            }
            _color.multiplyScalar(0.55 + fade * 0.65);
            wfCol.setXYZ(idx, _color.r, _color.g, _color.b);
          }
        }
        wfPos.needsUpdate = true;
        wfCol.needsUpdate = true;
        wfGeo.computeVertexNormals();

        // Update front oscilloscope ribbon
        const oscAttr = oscGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < OSC_COUNT; i++) {
          const x = (i / (OSC_COUNT - 1) - 0.5) * 6.4;
          const y = frame.waveform[i] * 0.85 * settings.sensitivity;
          oscAttr.setXYZ(i, x, y, 0);
        }
        oscAttr.needsUpdate = true;
      }

      // ---- 3. VIDEO DEPTH MODE ----
      if (mode === 'depth') {
        const ptPos = ptGeo.attributes.position as THREE.BufferAttribute;
        const ptCol = ptGeo.attributes.color as THREE.BufferAttribute;

        const spanX = 5.9;
        const spanZ = 3.35;
        let instIdx = 0;

        for (let y = 0; y < DP_H; y++) {
          const sy = Math.floor((y / (DP_H - 1)) * (gH - 1));
          const pz = (y / (DP_H - 1) - 0.5) * spanZ;
          for (let x = 0; x < DP_W; x++) {
            const sx = Math.floor((x / (DP_W - 1)) * (gW - 1));
            const px = (x / (DP_W - 1) - 0.5) * spanX;
            const sIdx = sy * gW + sx;
            const d = sampleDepth(sIdx);
            const h = Math.max(0.05, d * 1.95 * depthGain);

            _dummy.position.set(px, 0.04, pz);
            _dummy.rotation.set(0, 0, 0);
            _dummy.scale.set(1, h, 1);
            _dummy.updateMatrix();
            pinInst.setMatrixAt(instIdx, _dummy.matrix);

            const r = frame.rgb[sIdx * 3] / 255;
            const g = frame.rgb[sIdx * 3 + 1] / 255;
            const b = frame.rgb[sIdx * 3 + 2] / 255;
            _color.setRGB(r, g, b);
            pinInst.setColorAt(instIdx, _color);

            // Edge highlights float just above peaks
            const e = frame.edges[sIdx];
            ptPos.setXYZ(instIdx, px, 0.14 + h + e * 0.45, pz);
            _color.copy(_midColor).lerp(_highColor, e);
            ptCol.setXYZ(instIdx, _color.r * (0.25 + e), _color.g * (0.25 + e), _color.b * (0.25 + e));

            instIdx++;
          }
        }
        pinInst.instanceMatrix.needsUpdate = true;
        if (pinInst.instanceColor) pinInst.instanceColor.needsUpdate = true;
        ptPos.needsUpdate = true;
        ptCol.needsUpdate = true;
      }

      // ---- 4. RESONANCE MODE ----
      if (mode === 'resonance') {
        const bass = frame.metrics.bass;
        const mid = frame.metrics.mid;
        const treble = frame.metrics.treble;
        const lum = frame.metrics.luminancePct / 100;

        coreMat.emissive.set(palette.primaryHex);
        coreMat.emissiveIntensity = 0.18 + bass * 0.65;
        coreWire.visible = settings.showWireframe;
        coreWireMat.color.set(palette.primaryHex);
        ringMat2.color.set(palette.primaryHex);
        ringMat2.emissive.set(palette.primaryHex);
        ringWaveMat.color.set(palette.highHex);

        const cPos = coreGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < cPos.count; i++) {
          const bx = coreBasePos[i * 3];
          const by = coreBasePos[i * 3 + 1];
          const bz = coreBasePos[i * 3 + 2];
          const len = Math.sqrt(bx * bx + by * by + bz * bz) || 1;
          const nx = bx / len;
          const ny = by / len;
          const nz = bz / len;

          const bin = Math.floor(((Math.abs(ny) * 0.6 + Math.abs(nx) * 0.4)) * 90);
          const fAmp = frame.fft[Math.min(frame.fft.length - 1, bin)];
          const wave =
            Math.sin(nx * 5.2 + elapsed * 2.1) *
            Math.cos(ny * 4.4 - elapsed * 1.5) *
            Math.sin(nz * 4.8 + elapsed * 1.8);
          const disp = 1 + (bass * 0.24 + mid * 0.18 + lum * 0.08) * depthGain + wave * (0.06 + fAmp * 0.28 * settings.sensitivity);

          cPos.setXYZ(i, bx * disp, by * disp, bz * disp);
        }
        cPos.needsUpdate = true;
        coreGeo.computeVertexNormals();

        coreMesh.rotation.y = elapsed * 0.24;
        coreWire.rotation.y = elapsed * 0.24;

        gimbal1.rotation.set(elapsed * 0.35 + bass * 0.4, elapsed * 0.22, 0.2);
        gimbal2.rotation.set(-0.4, elapsed * 0.45 + mid * 0.5, elapsed * 0.3);
        gimbal3.rotation.set(Math.PI * 0.5 + Math.sin(elapsed * 0.4) * 0.3, 0, -elapsed * 0.18 - treble * 0.3);

        // Stereo circular waveform loop
        const rwAttr = ringWaveGeo.attributes.position as THREE.BufferAttribute;
        const baseR = 3.05;
        for (let i = 0; i < OSC_COUNT; i++) {
          const a = (i / OSC_COUNT) * Math.PI * 2 + elapsed * 0.15;
          const w = frame.waveform[i] * 0.65 * settings.sensitivity;
          const r = baseR + w;
          rwAttr.setXYZ(i, Math.cos(a) * r, w * 0.45, Math.sin(a) * r);
        }
        rwAttr.needsUpdate = true;
      }
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
