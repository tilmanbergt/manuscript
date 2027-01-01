/**
 * The height a screen that is typed on keeps free at its lower edge, so that nothing of it is under a
 * keyboard (technical-design-typing-screen.md §11).
 *
 * With a Bluetooth keyboard the Supernote sometimes shows a low bar over the lower edge. React Native
 * reports only what is higher than 60 dp, so that much is always free; the free room follows
 * everything higher, such as the on-screen keyboard.
 */
import {useEffect, useState, type RefObject} from 'react';
import {Keyboard, type View} from 'react-native';

/** React Native's limit: a lower keyboard sends no keyboardDidShow (ReactRootView). */
export const UNREPORTED_KEYBOARD = 60;

/** `height` is the screen's own, so the free room is worked out again when the window changes. */
export function useKeyboardClearance(screen: RefObject<View | null>, height: number, active: boolean): number {
  /** Where the keyboard starts; null without one. */
  const [keyboardTop, setKeyboardTop] = useState<number | null>(null);
  const [covered, setCovered] = useState(0);

  useEffect(() => {
    if (!active) {
      return;
    }
    const opened = Keyboard.addListener('keyboardDidShow', event => setKeyboardTop(event.endCoordinates.screenY));
    const closed = Keyboard.addListener('keyboardDidHide', () => setKeyboardTop(null));
    return () => {
      opened.remove();
      closed.remove();
    };
  }, [active]);

  useEffect(() => {
    if (keyboardTop === null) {
      setCovered(0);
      return;
    }
    let wanted = true;
    screen.current?.measureInWindow((_x, y, _width, high) => {
      if (wanted) {
        setCovered(Math.max(0, y + high - keyboardTop));
      }
    });
    return () => {
      wanted = false;
    };
  }, [keyboardTop, height, screen]);

  return active ? Math.max(UNREPORTED_KEYBOARD, covered) : 0;
}
