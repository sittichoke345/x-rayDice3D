import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createScannerRig } from '../engine/scannerRig';
import { SignalProcessor } from '../engine/signalProcessor';
import { createVisualModes } from '../engine/visualModes';
import {
  PALETTES,
  type CameraPreset,
  type LiveMetrics,
  type ScanMode,
  type ScannerSettings,
} from '../types/scanner';

export interface ScannerViewportHandle {
  captureSnapshot: () => string | null;
  resetCamera: () => void;
  shakeDice: () => void;
  scanDice: () => void;
}

interface ScannerViewportProps {
  processor: SignalProcessor;
  mode: ScanMode;
  cameraPreset: CameraPreset;
  settings: ScannerSettings;
  onMetricsUpdate: (metrics: LiveMetrics) => void;
  onCameraPresetClear: () => void;
}

const CAMERA_PRESETS: Record<
  Exclude<CameraPreset, 'free'>,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  front: { pos: [0, 2.5, 7.6], target: [0, 1.15, 0] },
  top: { pos: [0, 8.6, 1.9], target: [0, 0.55, 0] },
  side: { pos: [7.8, 2.6, 0], target: [0, 1.15, 0] },
};

const DEFAULT_CAMERA = { pos: [0.0, 3.65, 7.25] as [number, number, number], target: [0, 1.15, 0] as [number, number, number] };

const _accentColor = new THREE.Color();
const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const ScannerViewport = forwardRef<ScannerViewportHandle, ScannerViewportProps>(
  function ScannerViewport(
    { processor, mode, cameraPreset, settings, onMetricsUpdate, onCameraPresetClear },
    ref,
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [contextLost, setContextLost] = useState(false);

    // Refs to keep latest React props inside the single-mount WebGL loop
    const modeRef = useRef(mode);
    const settingsRef = useRef(settings);
    const metricsCbRef = useRef(onMetricsUpdate);
    const clearPresetCbRef = useRef(onCameraPresetClear);
    const cameraGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);

    const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
    const sceneRef = useRef<THREE.Scene | null>(null);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);
    const visualModesRef = useRef<ReturnType<typeof createVisualModes> | null>(null);

    useEffect(() => {
      modeRef.current = mode;
    }, [mode]);

    useEffect(() => {
      settingsRef.current = settings;
    }, [settings]);

    useEffect(() => {
      metricsCbRef.current = onMetricsUpdate;
    }, [onMetricsUpdate]);

    useEffect(() => {
      clearPresetCbRef.current = onCameraPresetClear;
    }, [onCameraPresetClear]);

    useEffect(() => {
      if (cameraPreset === 'free') return;
      const spec = CAMERA_PRESETS[cameraPreset];
      if (!spec) return;
      cameraGoalRef.current = {
        pos: new THREE.Vector3(...spec.pos),
        target: new THREE.Vector3(...spec.target),
      };
    }, [cameraPreset]);

    useImperativeHandle(ref, () => ({
      captureSnapshot() {
        const renderer = rendererRef.current;
        const scene = sceneRef.current;
        const camera = cameraRef.current;
        if (!renderer || !scene || !camera) return null;
        renderer.render(scene, camera);
        try {
          return renderer.domElement.toDataURL('image/png');
        } catch {
          return null;
        }
      },
      resetCamera() {
        cameraGoalRef.current = {
          pos: new THREE.Vector3(...DEFAULT_CAMERA.pos),
          target: new THREE.Vector3(...DEFAULT_CAMERA.target),
        };
      },
      shakeDice() {
        visualModesRef.current?.triggerDiceShake();
      },
      scanDice() {
        visualModesRef.current?.triggerDiceScan();
      },
    }));

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const isSoftwareGl = detectSoftwareWebGL();
      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#071022');
      scene.fog = new THREE.FogExp2('#071022', 0.036);
      sceneRef.current = scene;

      const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
      camera.position.set(...DEFAULT_CAMERA.pos);
      cameraRef.current = camera;

      const renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
      renderer.setSize(width, height);
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      rendererRef.current = renderer;

      container.appendChild(renderer.domElement);

      // Studio environment reflections (RoomEnvironment)
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      pmremGenerator.dispose();

      // Balanced 3-point lighting rig (warm key + cool hemisphere + rim light)
      const hemiLight = new THREE.HemisphereLight('#94b8e6', '#11151d', 0.72);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight('#fff2dc', 2.1);
      keyLight.position.set(7, 11, 6);
      keyLight.castShadow = !isSoftwareGl;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 2;
      keyLight.shadow.camera.far = 28;
      keyLight.shadow.camera.left = -7.5;
      keyLight.shadow.camera.right = 7.5;
      keyLight.shadow.camera.top = 7.5;
      keyLight.shadow.camera.bottom = -7.5;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight('#60a5fa', 0.85);
      rimLight.position.set(-8, 6, -7);
      scene.add(rimLight);

      // Subtle OrbitControls
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.set(...DEFAULT_CAMERA.target);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.06;
      controls.minDistance = 4.2;
      controls.maxDistance = 22;
      controls.maxPolarAngle = Math.PI * 0.49;
      controls.update();
      controlsRef.current = controls;

      const handleControlStart = () => {
        if (cameraGoalRef.current) {
          cameraGoalRef.current = null;
          clearPresetCbRef.current();
        }
      };
      controls.addEventListener('start', handleControlStart);

      // Build composite 3D scanner rig & visualization modes
      const maxAniso = renderer.capabilities.getMaxAnisotropy();
      const rig = createScannerRig(maxAniso);
      scene.add(rig.group);

      const visualModes = createVisualModes(maxAniso, isSoftwareGl);
      visualModesRef.current = visualModes;
      scene.add(visualModes.group);

      // Pre-warm shaders on hardware GPUs
      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }

      // Context loss handlers
      const onContextLost = (e: Event) => {
        e.preventDefault();
        setContextLost(true);
      };
      const onContextRestored = () => {
        setContextLost(false);
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);
      renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

      // Resize observer
      const resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = entry.contentRect.width;
          const h = entry.contentRect.height;
          if (w > 0 && h > 0) {
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setSize(w, h);
          }
        }
      });
      resizeObserver.observe(container);

      // Animation loop with software WebGL fence pacing
      let disposed = false;
      let frameId = 0;
      let lastTime = performance.now();
      let elapsed = 0;
      let lastMetricsPush = 0;

      function afterDraw(cb: () => void) {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (!gl || typeof gl.fenceSync !== 'function') {
          frameId = window.setTimeout(cb, 80);
          return;
        }
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (status === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      }

      function tick() {
        if (disposed) return;

        const now = performance.now();
        const delta = Math.min(0.08, (now - lastTime) / 1000);
        lastTime = now;

        const curSettings = settingsRef.current;
        const curMode = modeRef.current;
        const palette = PALETTES[curSettings.palette];

        if (!curSettings.paused) {
          elapsed += delta * curSettings.scanSpeed;
        }

        // Smooth camera preset damping
        if (cameraGoalRef.current) {
          const goal = cameraGoalRef.current;
          const lambda = 6.5;
          _targetPos.copy(camera.position);
          _targetPos.x = THREE.MathUtils.damp(_targetPos.x, goal.pos.x, lambda, delta);
          _targetPos.y = THREE.MathUtils.damp(_targetPos.y, goal.pos.y, lambda, delta);
          _targetPos.z = THREE.MathUtils.damp(_targetPos.z, goal.pos.z, lambda, delta);
          camera.position.copy(_targetPos);

          _targetLook.copy(controls.target);
          _targetLook.x = THREE.MathUtils.damp(_targetLook.x, goal.target.x, lambda, delta);
          _targetLook.y = THREE.MathUtils.damp(_targetLook.y, goal.target.y, lambda, delta);
          _targetLook.z = THREE.MathUtils.damp(_targetLook.z, goal.target.z, lambda, delta);
          controls.target.copy(_targetLook);

          if (
            camera.position.distanceTo(goal.pos) < 0.04 &&
            controls.target.distanceTo(goal.target) < 0.04
          ) {
            camera.position.copy(goal.pos);
            controls.target.copy(goal.target);
            cameraGoalRef.current = null;
          }
        }

        controls.update();

        // Update real-time audio & video signal processor
        const frameData = processor.update(delta, curSettings);

        // Update 3D scanner rig & active visualization
        _accentColor.set(palette.primaryHex);
        rig.update(elapsed, curSettings.showScanBeam, _accentColor, curMode !== 'dice');
        visualModes.update(curMode, frameData, curSettings, palette, delta, elapsed);

        renderer.render(scene, camera);

        // Push live telemetry to React at ~12Hz to avoid unnecessary re-renders
        if (now - lastMetricsPush > 85) {
          lastMetricsPush = now;
          const ds = visualModes.getDiceStatus();
          metricsCbRef.current({
            ...frameData.metrics,
            dice: {
              values: [ds.values[0], ds.values[1], ds.values[2]],
              count: ds.count,
              total: ds.total,
              phase: ds.phase,
              progress: ds.progress,
              scanned: ds.scanned,
              lockedCount: ds.lockedCount,
              scanId: ds.scanId,
            },
          });
        }

        if (isSoftwareGl) afterDraw(tick);
        else frameId = requestAnimationFrame(tick);
      }

      if (isSoftwareGl) {
        tick();
      } else {
        frameId = requestAnimationFrame(tick);
      }

      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        window.clearTimeout(frameId);
        resizeObserver.disconnect();
        controls.removeEventListener('start', handleControlStart);
        controls.dispose();
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
        rig.dispose();
        visualModes.dispose();
        envTex.dispose();
        renderer.dispose();
        if (container.contains(renderer.domElement)) {
          container.removeChild(renderer.domElement);
        }
        rendererRef.current = null;
        sceneRef.current = null;
        cameraRef.current = null;
        controlsRef.current = null;
        visualModesRef.current = null;
      };
    }, [processor]);

    return (
      <div className="relative w-full h-full overflow-hidden bg-[#071022]">
        <div ref={mountRef} className="w-full h-full" />
        {contextLost && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#071022]/95 p-6 text-center">
            <div className="max-w-sm space-y-2">
              <p className="text-base font-semibold text-slate-100">
                การแสดงผล 3 มิติหยุดชั่วคราว
              </p>
              <p className="text-sm text-slate-400">
                บริบท WebGL ถูกตัดการเชื่อมต่อ ระบบกำลังพยายามกู้คืนโดยอัตโนมัติ
              </p>
            </div>
          </div>
        )}
      </div>
    );
  },
);
