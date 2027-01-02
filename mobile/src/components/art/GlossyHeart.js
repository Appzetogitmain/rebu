import React from 'react';
import Svg, {
  Defs,
  Ellipse,
  LinearGradient,
  Path,
  RadialGradient,
  Stop,
} from 'react-native-svg';

const HEART =
  'M32 57.5 C16 46.5 7 37.5 7 26.5 C7 17.4 14 11 21.8 11 ' +
  'C26.6 11 30.3 13.4 32 16.6 C33.7 13.4 37.4 11 42.2 11 ' +
  'C50 11 57 17.4 57 26.5 C57 37.5 48 46.5 32 57.5 Z';

/** A soft, inflated pink heart with a lit top-left and a shaded base. */
export default function GlossyHeart({ size = 34 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Defs>
        <LinearGradient id="h-body" x1="0.2" y1="0" x2="0.8" y2="1">
          <Stop offset="0" stopColor="#FF8FC4" />
          <Stop offset="0.45" stopColor="#F53C88" />
          <Stop offset="1" stopColor="#C5065A" />
        </LinearGradient>
        <RadialGradient id="h-inflate" cx="33%" cy="25%" r="75%">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.55" />
          <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0.08" />
          <Stop offset="1" stopColor="#9C0044" stopOpacity="0.25" />
        </RadialGradient>
        <RadialGradient id="h-gloss" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.7" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </RadialGradient>
      </Defs>

      {/* Ambient shadow under the point. */}
      <Ellipse cx="32" cy="58" rx="15" ry="3.5" fill="#C5065A" opacity={0.18} />
      <Path d={HEART} fill="url(#h-body)" />
      <Path d={HEART} fill="url(#h-inflate)" />
      {/* One soft highlight on the left lobe, where the light falls. */}
      <Ellipse
        cx="22"
        cy="23"
        rx="9"
        ry="6"
        fill="url(#h-gloss)"
        transform="rotate(-28 22 23)"
      />
    </Svg>
  );
}
