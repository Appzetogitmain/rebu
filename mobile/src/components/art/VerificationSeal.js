import React from 'react';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  LinearGradient,
  Path,
  RadialGradient,
  Stop,
} from 'react-native-svg';

// The artwork is drawn in a 160×160 box and scaled to whatever size the
// screen asks for, so it stays crisp on every density.
const BOX = 160;
const CX = 80;
const CY = 78;
const R = 38; // radius the scallops sit on
const BUMP = 11.5; // radius of one scallop, wide enough that they merge
const BUMPS = 12;

// One circle, written as a path so the whole seal can be a single shape.
const disc = (cx, cy, r) =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`;

// The silhouette: the centre disc plus one scallop per bump, all in one path.
// Drawn as a single shape, overlaps fill once, so a translucent layer on top
// never shows seams where the scallops meet.
const SEAL = [
  disc(CX, CY, R + 4),
  ...Array.from({ length: BUMPS }, (_, i) => {
    const a = (i / BUMPS) * Math.PI * 2 - Math.PI / 2;
    return disc(CX + Math.cos(a) * R, CY + Math.sin(a) * R, BUMP);
  }),
].join(' ');

/** A four-point sparkle: two needles crossing, drawn as one path. */
function Sparkle({ x, y, size, color, opacity = 1 }) {
  const s = size / 2;
  const w = size / 7;
  const d = [
    `M${x} ${y - s}`,
    `Q${x + w} ${y - w} ${x + s} ${y}`,
    `Q${x + w} ${y + w} ${x} ${y + s}`,
    `Q${x - w} ${y + w} ${x - s} ${y}`,
    `Q${x - w} ${y - w} ${x} ${y - s}`,
    'Z',
  ].join(' ');
  return <Path d={d} fill={color} opacity={opacity} />;
}

/**
 * The scalloped raspberry seal: a diffused glow, a soft ambient shadow, the
 * inflated body with its highlights, a raised white tick and three sparkles.
 * Every layer is vector, so there is no bitmap to ship or to go blurry.
 */
export default function VerificationSeal({ size = 104 }) {
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${BOX} ${BOX}`}>
      <Defs>
        <RadialGradient id="glow" cx="50%" cy="48%" r="50%">
          <Stop offset="0" stopColor="#FF8FD0" stopOpacity="0.45" />
          <Stop offset="0.55" stopColor="#FFC2E8" stopOpacity="0.22" />
          <Stop offset="1" stopColor="#FFD8F3" stopOpacity="0" />
        </RadialGradient>
        <RadialGradient id="drop" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#B4005A" stopOpacity="0.28" />
          <Stop offset="0.6" stopColor="#D43C86" stopOpacity="0.12" />
          <Stop offset="1" stopColor="#D43C86" stopOpacity="0" />
        </RadialGradient>
        {/* userSpaceOnUse: one light across the whole seal, not one per
            scallop, which is what makes it read as a single object. */}
        <LinearGradient
          id="body"
          gradientUnits="userSpaceOnUse"
          x1="42"
          y1="30"
          x2="122"
          y2="128"
        >
          <Stop offset="0" stopColor="#FF7AB4" />
          <Stop offset="0.38" stopColor="#F22E7E" />
          <Stop offset="0.75" stopColor="#E31362" />
          <Stop offset="1" stopColor="#BD0050" />
        </LinearGradient>
        <RadialGradient
          id="inflate"
          gradientUnits="userSpaceOnUse"
          cx="62"
          cy="50"
          r="82"
        >
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.5" />
          <Stop offset="0.45" stopColor="#FF9BC8" stopOpacity="0.14" />
          <Stop offset="1" stopColor="#A8003F" stopOpacity="0.22" />
        </RadialGradient>
        <RadialGradient id="gloss" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.6" />
          <Stop offset="0.6" stopColor="#FFFFFF" stopOpacity="0.2" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </RadialGradient>
        <LinearGradient id="tick" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" />
          <Stop offset="1" stopColor="#FFE6F2" />
        </LinearGradient>
      </Defs>

      {/* Diffused pink light behind everything. */}
      <Circle cx={CX} cy={CY} r={78} fill="url(#glow)" />
      {/* Ambient shadow the seal sits in. */}
      <Ellipse cx={CX} cy={CY + 48} rx={46} ry={14} fill="url(#drop)" />

      {/* Body, then the inflation pass: light at the top left, shade at the
          bottom right. Both use the one gradient across the whole seal. */}
      <Path d={SEAL} fill="url(#body)" />
      <Path d={SEAL} fill="url(#inflate)" />

      {/* Specular highlight near the top. */}
      <Ellipse
        cx={CX - 9}
        cy={CY - 22}
        rx={18}
        ry={9.5}
        fill="url(#gloss)"
        transform={`rotate(-18 ${CX - 9} ${CY - 22})`}
      />
      <Ellipse
        cx={CX + 19}
        cy={CY + 21}
        rx={10}
        ry={5}
        fill="#FFFFFF"
        opacity={0.16}
        transform={`rotate(-24 ${CX + 19} ${CY + 21})`}
      />

      {/* The tick, raised: a soft dark pass underneath, then the white mark. */}
      <Path
        d={`M${CX - 19} ${CY + 2} l13 13 l26 -27`}
        stroke="#9C0045"
        strokeOpacity={0.3}
        strokeWidth={10.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
        transform="translate(0 2.5)"
      />
      <Path
        d={`M${CX - 19} ${CY + 2} l13 13 l26 -27`}
        stroke="url(#tick)"
        strokeWidth={10}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />

      {/* Three sparkles, never symmetrical. */}
      <Sparkle x={134} y={40} size={20} color="#F36FB0" opacity={0.95} />
      <Sparkle x={24} y={32} size={13} color="#F98AC2" opacity={0.85} />
      <Sparkle x={30} y={116} size={10} color="#EC6BA9" opacity={0.7} />
    </Svg>
  );
}
