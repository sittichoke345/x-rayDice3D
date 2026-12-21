interface DieFaceIconProps {
  value: number;
  size?: number;
  locked?: boolean;
  dimmed?: boolean;
  accentColor?: string;
}

const PIP_COORDS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
  ],
};

export function DieFaceIcon({
  value,
  size = 40,
  locked = true,
  dimmed = false,
  accentColor,
}: DieFaceIconProps) {
  const face = Math.max(1, Math.min(6, Math.round(value) || 1));
  const pips = PIP_COORDS[face];
  const isRed = face === 1 || face === 4;
  const pipRadius = face === 1 ? 15 : 9.5;
  const pipFill = isRed ? '#b91c1c' : '#111827';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-label={`ลูกเต๋า ${face} แต้ม`}
      className={`shrink-0 transition-opacity duration-150 ${dimmed ? 'opacity-45' : 'opacity-100'}`}
    >
      {/* Ivory resin rounded die body matching the 3D dice */}
      <rect
        x="4"
        y="4"
        width="92"
        height="92"
        rx="20"
        ry="20"
        fill="#f5f1e6"
        stroke={locked && accentColor ? accentColor : 'rgba(15, 23, 42, 0.35)'}
        strokeWidth={locked && accentColor ? 4.5 : 3}
      />
      {/* Subtle top inner specular highlight */}
      <rect
        x="8"
        y="8"
        width="84"
        height="84"
        rx="16"
        ry="16"
        fill="none"
        stroke="rgba(255, 255, 255, 0.72)"
        strokeWidth="2"
      />
      {pips.map(([cx, cy], idx) => (
        <circle key={idx} cx={cx} cy={cy} r={pipRadius} fill={pipFill} />
      ))}
    </svg>
  );
}
