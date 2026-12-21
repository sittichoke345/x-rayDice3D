import * as THREE from 'three';

export function createCalibrationPlateTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.fillStyle = '#0e131b';
  ctx.fillRect(0, 0, size, size);

  // Brushed radial aluminum sheen rings
  const grad = ctx.createRadialGradient(c, c, 24, c, c, c);
  grad.addColorStop(0, '#18202c');
  grad.addColorStop(0.55, '#111722');
  grad.addColorStop(1, '#090c10');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(c, c, c, 0, Math.PI * 2);
  ctx.fill();

  // Concentric technical dial rings
  const rings = [110, 195, 285, 365, 430, 472];
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.16)';
  ctx.lineWidth = 1.5;
  for (const r of rings) {
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Degree tick marks around outer calibration bezel
  for (let i = 0; i < 120; i++) {
    const angle = (i / 120) * Math.PI * 2;
    const isMajor = i % 10 === 0;
    const isMid = i % 5 === 0;
    const inner = isMajor ? 430 : isMid ? 444 : 454;
    const outer = 472;
    ctx.strokeStyle = isMajor ? 'rgba(245, 158, 11, 0.65)' : 'rgba(203, 213, 225, 0.24)';
    ctx.lineWidth = isMajor ? 2.2 : 1.1;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(angle) * inner, c + Math.sin(angle) * inner);
    ctx.lineTo(c + Math.cos(angle) * outer, c + Math.sin(angle) * outer);
    ctx.stroke();
  }

  // Fine crosshair axes
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(c - 430, c);
  ctx.lineTo(c + 430, c);
  ctx.moveTo(c, c - 430);
  ctx.lineTo(c, c + 430);
  ctx.stroke();

  // Subtle frequency zone degree markers
  ctx.fillStyle = 'rgba(203, 213, 225, 0.42)';
  ctx.font = '500 18px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const labels = ['0°', '90°', '180°', '270°'];
  labels.forEach((lbl, idx) => {
    const a = (idx * Math.PI) / 2 - Math.PI / 2;
    const r = 400;
    ctx.fillText(lbl, c + Math.cos(a) * r, c + Math.sin(a) * r);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createBrushedMetalRoughnessTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#555555';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    const v = Math.floor(68 + Math.random() * 44);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, size, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const grad = ctx.createRadialGradient(c, c, 12, c, c, c);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.32)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createSoftGlowDotTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const grad = ctx.createRadialGradient(c, c, 2, c, c, c);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.72)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
