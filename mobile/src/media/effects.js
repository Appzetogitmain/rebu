// Live camera effects for hosts: beauty, colour filters and face stickers.
// Everything is applied by Agora to the video BEFORE it is sent, so every
// viewer (on any app version) sees exactly what the host sees.
//  - Beauty / face shape / low light: Agora's built-in video enhancement.
//  - Colour filters: Agora filter effect with our own LUT files (.cube).
//  - Stickers: Agora face detection gives the face box; the sticker PNG is
//    burned into the outgoing video as a watermark that follows the face.
// The engine is shared with calls, so everything is switched off again when
// the live screen closes.
import { useCallback, useEffect, useRef, useState } from 'react';
import { NativeModules } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  FaceShapeBeautyStyle,
  LighteningContrastLevel,
  LowLightEnhanceLevel,
  LowLightEnhanceMode,
  WatermarkFitMode,
} from 'react-native-agora';

const STORE = 'rebu.liveEffects.v1';

// Level 0–5 per slider; `max` is the Agora value at level 5.
export const BEAUTY = [
  { key: 'smooth', label: 'Smooth', max: 1.0 },
  { key: 'bright', label: 'Brighten', max: 0.8 },
  { key: 'rosy', label: 'Rosy', max: 0.6 },
  { key: 'sharp', label: 'Sharpen', max: 0.6 },
  { key: 'slim', label: 'Slim face', max: 100 },
];
export const LEVELS = 5;

export const FILTERS = [
  { key: null, label: 'Original', swatch: ['#9AA0AA', '#C9CDD4'] },
  { key: 'warm', label: 'Warm', swatch: ['#F4A259', '#FFD8A8'] },
  { key: 'cool', label: 'Cool', swatch: ['#5DA9E9', '#BDE0FE'] },
  { key: 'vivid', label: 'Vivid', swatch: ['#FF3D7F', '#FFD23F'] },
  { key: 'rosy', label: 'Rosy', swatch: ['#FF8FB1', '#FFE3EC'] },
  { key: 'fresh', label: 'Fresh', swatch: ['#3DDC97', '#C7F9E5'] },
  { key: 'vintage', label: 'Vintage', swatch: ['#B08968', '#EDE0D4'] },
  { key: 'moody', label: 'Moody', swatch: ['#3D405B', '#8D99AE'] },
  { key: 'bw', label: 'B&W', swatch: ['#111111', '#DDDDDD'] },
];

// Placement inside the detected face box (fractions of the box):
// cx/cy = sticker centre, w = sticker width; height follows the PNG's ratio.
export const STICKERS = [
  { key: 'sunglasses', label: 'Shades', ratio: 200 / 600, cx: 0.5, cy: 0.36, w: 1.05, thumb: require('../assets/effects/sticker_sunglasses.png') },
  { key: 'heartglasses', label: 'Hearts', ratio: 230 / 600, cx: 0.5, cy: 0.36, w: 1.1, thumb: require('../assets/effects/sticker_heartglasses.png') },
  { key: 'mask', label: 'Mask', ratio: 250 / 600, cx: 0.5, cy: 0.34, w: 1.25, thumb: require('../assets/effects/sticker_mask.png') },
  { key: 'crown', label: 'Crown', ratio: 340 / 600, cx: 0.5, cy: -0.12, w: 0.85, thumb: require('../assets/effects/sticker_crown.png') },
  { key: 'catears', label: 'Cat ears', ratio: 280 / 600, cx: 0.5, cy: -0.08, w: 1.15, thumb: require('../assets/effects/sticker_catears.png') },
  { key: 'bunnyears', label: 'Bunny', ratio: 420 / 600, cx: 0.5, cy: -0.3, w: 1.0, thumb: require('../assets/effects/sticker_bunnyears.png') },
  { key: 'flowercrown', label: 'Flowers', ratio: 230 / 600, cx: 0.5, cy: -0.02, w: 1.2, thumb: require('../assets/effects/sticker_flowercrown.png') },
  { key: 'mustache', label: 'Moustache', ratio: 190 / 600, cx: 0.5, cy: 0.7, w: 0.55, thumb: require('../assets/effects/sticker_mustache.png') },
  { key: 'blush', label: 'Blush', ratio: 170 / 600, cx: 0.5, cy: 0.58, w: 1.0, thumb: require('../assets/effects/sticker_blush.png') },
];

export const DEFAULT_EFFECTS = {
  beauty: { smooth: 0, bright: 0, rosy: 0, sharp: 0, slim: 0 },
  filter: null,
  sticker: null,
  lowLight: false,
};
// "Natural" starting point offered by the Beauty tab.
export const NATURAL = { smooth: 3, bright: 2, rosy: 1, sharp: 1, slim: 1 };

let dirPromise = null;
const effectsDir = () => {
  if (!dirPromise) {
    dirPromise = NativeModules.Effects
      ? NativeModules.Effects.prepare().catch(() => null)
      : Promise.resolve(null);
  }
  return dirPromise;
};

const level = (key, v) => {
  const b = BEAUTY.find(x => x.key === key);
  return (b.max * (v || 0)) / LEVELS;
};

const MIRROR_X = false; // set from device testing: face boxes come in camera (not mirrored) coordinates

/**
 * useLiveEffects(rtc): rtc from useAgoraChannel. Returns
 * { effects, setBeauty(key, level), setFilter(key), setSticker(key),
 *   setLowLight(on), naturalBeauty(), reset(), active } .
 */
export function useLiveEffects(rtc) {
  const [effects, setEffects] = useState(DEFAULT_EFFECTS);
  const [loaded, setLoaded] = useState(false);
  const dir = useRef(null);
  const state = useRef(DEFAULT_EFFECTS);
  state.current = effects;
  const face = useRef({
    enc: null, // encoded video size { w, h }
    shown: false,
    last: 0,
    lostAt: 0,
    rect: null,
  });

  // Load saved choices and prepare the effect files once.
  useEffect(() => {
    let off = false;
    (async () => {
      dir.current = await effectsDir();
      try {
        const raw = await AsyncStorage.getItem(STORE);
        if (raw && !off) {
          const saved = JSON.parse(raw);
          setEffects({
            ...DEFAULT_EFFECTS,
            ...saved,
            beauty: { ...DEFAULT_EFFECTS.beauty, ...saved.beauty },
          });
        }
      } catch {}
      if (!off) setLoaded(true);
    })();
    return () => {
      off = true;
    };
  }, []);

  // Remember choices for the next live.
  useEffect(() => {
    if (loaded) AsyncStorage.setItem(STORE, JSON.stringify(effects)).catch(() => {});
  }, [effects, loaded]);

  const engine = rtc.engine?.();
  const ready = loaded && rtc.joined && !!engine;

  const removeSticker = useCallback(e => {
    const f = face.current;
    if (!f.shown) return;
    e.clearVideoWatermarks();
    f.shown = false;
  }, []);

  // Beauty, face shape, filter, low light.
  useEffect(() => {
    if (!ready) return;
    const b = effects.beauty;
    const anyBeauty = b.smooth || b.bright || b.rosy || b.sharp;
    engine.setBeautyEffectOptions(!!anyBeauty, {
      lighteningContrastLevel: LighteningContrastLevel.LighteningContrastNormal,
      lighteningLevel: level('bright', b.bright),
      smoothnessLevel: level('smooth', b.smooth),
      rednessLevel: level('rosy', b.rosy),
      sharpnessLevel: level('sharp', b.sharp),
    });
    engine.setFaceShapeBeautyOptions(!!b.slim, {
      shapeStyle: FaceShapeBeautyStyle.FaceShapeBeautyStyleFemale,
      styleIntensity: Math.round(level('slim', b.slim)),
    });
    if (effects.filter && dir.current) {
      engine.setFilterEffectOptions(true, {
        path: `${dir.current}/filter_${effects.filter}.cube`,
        strength: 0.85,
      });
    } else {
      engine.setFilterEffectOptions(false, {});
    }
    engine.setLowlightEnhanceOptions(effects.lowLight, {
      mode: LowLightEnhanceMode.LowLightEnhanceAuto,
      level: LowLightEnhanceLevel.LowLightEnhanceLevelFast,
    });
  }, [ready, engine, effects.beauty, effects.filter, effects.lowLight]);

  // Sticker: follow the face with a watermark.
  useEffect(() => {
    if (!ready) return;
    const sticker = STICKERS.find(s => s.key === effects.sticker);
    const f = face.current;
    if (!sticker || !dir.current) {
      engine.enableFaceDetection(false);
      removeSticker(engine);
      return;
    }
    const path = `${dir.current}/sticker_${sticker.key}.png`;

    const place = (iw, ih, r) => {
      const enc = f.enc || { w: 540, h: 960 };
      // The encoder crops the captured image to its own ratio (centre crop).
      const s = Math.max(enc.w / iw, enc.h / ih);
      const ox = (iw * s - enc.w) / 2;
      const oy = (ih * s - enc.h) / 2;
      const fx = MIRROR_X ? iw - r.x - r.width : r.x;
      const w = r.width * s * sticker.w;
      const h = w * sticker.ratio;
      const cx = (fx + r.width * sticker.cx) * s - ox;
      const cy = (r.y + r.height * sticker.cy) * s - oy;
      // Keep the top-left corner inside the frame (Agora crops whatever spills over).
      return {
        x: Math.max(0, Math.min(enc.w - 20, Math.round(cx - w / 2))),
        y: Math.max(0, Math.min(enc.h - 20, Math.round(cy - h / 2))),
        width: Math.round(w),
        height: Math.round(h),
      };
    };

    const show = rect => {
      // One watermark at a time: adding a new one replaces the old one (no gap, no flicker).
      engine.addVideoWatermark(path, {
        visibleInPreview: true,
        positionInPortraitMode: rect,
        positionInLandscapeMode: rect,
        mode: WatermarkFitMode.FitModeCoverPosition,
      });
      f.shown = true;
      f.rect = rect;
    };

    const moved = (a, b) =>
      !a ||
      Math.abs(a.x - b.x) > 4 ||
      Math.abs(a.y - b.y) > 4 ||
      Math.abs(a.width - b.width) > 6;

    const handler = {
      onLocalVideoStats: (_c, _src, st) => {
        if (st?.encodedFrameWidth && st?.encodedFrameHeight) {
          f.enc = { w: st.encodedFrameWidth, h: st.encodedFrameHeight };
        }
      },
      onFacePositionChanged: (iw, ih, rects, _d, n) => {
        const now = Date.now();
        if (!n || !rects?.length) {
          if (!f.lostAt) f.lostAt = now;
          if (now - f.lostAt > 600) {
            removeSticker(engine);
            f.rect = null;
          }
          return;
        }
        f.lostAt = 0;
        if (now - f.last < 90) return;
        const biggest = [...rects].sort((a, b) => b.width * b.height - a.width * a.height)[0];
        const rect = place(iw, ih, biggest);
        if (__DEV__ && (f.dbg = (f.dbg || 0) + 1) % 15 === 1) {
          console.log('[fx] face', iw, ih, JSON.stringify(biggest), 'enc', JSON.stringify(f.enc), 'wm', JSON.stringify(rect));
        }
        if (!f.shown || moved(f.rect, rect)) {
          f.last = now;
          show(rect);
        }
      },
    };
    engine.registerEventHandler(handler);
    engine.enableFaceDetection(true);
    // A new sticker replaces the old one at the same spot straight away.
    if (f.shown && f.rect) show(f.rect);
    return () => {
      engine.unregisterEventHandler(handler);
    };
  }, [ready, engine, effects.sticker, removeSticker]);

  // Leaving the live: switch everything off (the engine is reused for calls).
  useEffect(() => {
    if (!ready) return;
    const f = face.current;
    return () => {
      try {
        engine.enableFaceDetection(false);
        engine.clearVideoWatermarks();
        f.shown = false;
        engine.setBeautyEffectOptions(false, {});
        engine.setFaceShapeBeautyOptions(false, {});
        engine.setFilterEffectOptions(false, {});
        engine.setLowlightEnhanceOptions(false, {});
      } catch {}
    };
  }, [ready, engine]);

  const b = effects.beauty;
  return {
    effects,
    ready,
    active:
      !!(b.smooth || b.bright || b.rosy || b.sharp || b.slim) ||
      !!effects.filter ||
      !!effects.sticker ||
      effects.lowLight,
    setBeauty: (key, v) =>
      setEffects(e => ({ ...e, beauty: { ...e.beauty, [key]: v } })),
    naturalBeauty: () => setEffects(e => ({ ...e, beauty: { ...NATURAL } })),
    setFilter: key => setEffects(e => ({ ...e, filter: key })),
    setSticker: key => setEffects(e => ({ ...e, sticker: key })),
    setLowLight: on => setEffects(e => ({ ...e, lowLight: on })),
    reset: () => setEffects(DEFAULT_EFFECTS),
  };
}
