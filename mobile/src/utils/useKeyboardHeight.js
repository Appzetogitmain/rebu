import { useEffect, useState } from 'react';
import { Dimensions, Keyboard } from 'react-native';

/**
 * How much of the bottom of the screen the keyboard covers (0 when closed).
 * Edge-to-edge Android doesn't resize the window for the keyboard, so pages
 * with a button at the bottom must leave this much room or it gets hidden.
 */
export default function useKeyboardHeight(enabled = true) {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    const show = Keyboard.addListener('keyboardDidShow', e =>
      setHeight(
        Math.max(0, Dimensions.get('screen').height - e.endCoordinates.screenY),
      ),
    );
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [enabled]);
  return enabled ? height : 0;
}
