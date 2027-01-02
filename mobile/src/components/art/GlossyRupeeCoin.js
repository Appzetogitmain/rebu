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

// The rupee, drawn rather than set in type: no font on the device can change
// how it lands on the coin.
const RUPEE =
  'M25 20 H39 M25 26.5 H39 M25 20 C33 20 35.5 23.5 35.5 26.8 ' +
  'C35.5 30.4 32.6 33 27.6 33 H25 L38 44';

/** A purple coin with a raised white rupee, lit from the top left. */
export default function GlossyRupeeCoin({ size = 34 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Defs>
        <LinearGradient id="c-body" x1="0.2" y1="0" x2="0.8" y2="1">
          <Stop offset="0" stopColor="#C58AEA" />
          <Stop offset="0.45" stopColor="#9449CE" />
          <Stop offset="1" stopColor="#692778" />
        </LinearGradient>
        <RadialGradient id="c-inflate" cx="33%" cy="25%" r="75%">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.5" />
          <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0.06" />
          <Stop offset="1" stopColor="#4A1758" stopOpacity="0.3" />
        </RadialGradient>
        <RadialGradient id="c-gloss" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.85" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </RadialGradient>
      </Defs>

      <Ellipse cx="32" cy="58" rx="17" ry="3.5" fill="#4A1758" opacity={0.18} />
      <Circle cx="32" cy="31" r="25" fill="url(#c-body)" />
      {/* The rim, a shade lighter than the face. */}
      <Circle
        cx="32"
        cy="31"
        r="21.5"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity={0.22}
        strokeWidth={2}
      />
      <Circle cx="32" cy="31" r="25" fill="url(#c-inflate)" />

      {/* Raised rupee: a dark pass offset down, then the white glyph. */}
      <Path
        d={RUPEE}
        stroke="#3F1250"
        strokeOpacity={0.35}
        strokeWidth={4.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
        transform="translate(0 1.8)"
      />
      <Path
        d={RUPEE}
        stroke="#FFFFFF"
        strokeWidth={4}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />

      <Ellipse
        cx="22"
        cy="18"
        rx="8"
        ry="5"
        fill="url(#c-gloss)"
        transform="rotate(-28 22 18)"
      />
    </Svg>
  );
}
