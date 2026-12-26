/**
 * Handwriting shown larger beside the panel (technical-design-large-handwriting.md §3).
 *
 * - `HandwritingArt` draws a picture or strokes in a given box; the panel and the box both use it.
 * - `HandwritingZoomArea` wraps a panel: it renders the panel and, when open, the box left of it,
 *   aligned to the panel's left edge and the top, as large as the handwriting at most at real
 *   size, in the upper part of the window so the keyboard opens below. A tap on the box closes it.
 * - `useHandwritingZoom()` opens and closes the box; null outside an area (nothing is offered).
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  BOX_HEIGHT_SHARE,
  fitHandwriting,
  type Size,
} from '../domain/handwritingFit';
import StrokeDrawing from './StrokeDrawing';
import {COLORS, FONT, SPACING} from './theme';

/** What is drawn: the picture taken when tagging, or the stored strokes (page pixels). */
export type HandwritingSource =
  | {kind: 'picture'; uri: string}
  | {kind: 'strokes'; strokes: number[][]};

export function HandwritingArt({
  source,
  size,
}: {
  source: HandwritingSource;
  size: Size;
}): React.JSX.Element {
  const box = {width: size.width, height: size.height};
  return source.kind === 'picture' ? (
    <Image source={{uri: source.uri}} style={box} resizeMode="contain" />
  ) : (
    <StrokeDrawing strokes={source.strokes} style={box} />
  );
}

/** The handwriting in the box: whose it is (to close only one's own), what and its real size. */
export type ZoomedHandwriting = {
  key: string;
  source: HandwritingSource;
  natural: Size;
};

export type HandwritingZoom = {
  shown: ZoomedHandwriting | null;
  open: (item: ZoomedHandwriting) => void;
  /** Closes the box; with a key only when that handwriting is shown. */
  close: (key?: string) => void;
};

const ZoomContext = createContext<HandwritingZoom | null>(null);

export function useHandwritingZoom(): HandwritingZoom | null {
  return useContext(ZoomContext);
}

const HEADER_HEIGHT = 32;
const PAD = SPACING.sm;
/** Kept free left of the box, so the page's left edge still shows. */
const LEFT_MARGIN = SPACING.sm;

export function HandwritingZoomArea({
  panelX,
  panelWidth,
  children,
}: {
  /** Where the panel starts and how wide it is, in the parent's coordinates. */
  panelX: number;
  panelWidth: number;
  children: React.ReactNode;
}): React.JSX.Element {
  const [shown, setShown] = useState<ZoomedHandwriting | null>(null);
  const close = useCallback(
    (key?: string) =>
      setShown(current =>
        key === undefined || current?.key === key ? null : current,
      ),
    [],
  );
  const zoom = useMemo<HandwritingZoom>(
    () => ({shown, open: setShown, close}),
    [shown, close],
  );
  const window = useWindowDimensions();

  let box: React.ReactNode = null;
  if (shown) {
    const room = {
      width: panelX - LEFT_MARGIN - 2 * PAD,
      height: window.height * BOX_HEIGHT_SHARE - HEADER_HEIGHT - 2 * PAD,
    };
    const fit = fitHandwriting(shown.natural, room);
    box = (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Show the handwriting smaller"
        onPress={() => close()}
        style={[
          styles.box,
          {right: panelWidth, width: Math.max(fit.width + 2 * PAD, 180)},
        ]}>
        <View style={styles.header}>
          <Text style={styles.headerText}>{`Handwriting · ${Math.round(
            fit.scale * 100,
          )} %`}</Text>
          <Text style={styles.headerText}>Tap to close</Text>
        </View>
        <View style={styles.art}>
          <HandwritingArt source={shown.source} size={fit} />
        </View>
      </Pressable>
    );
  }
  return (
    <ZoomContext.Provider value={zoom}>
      {children}
      {box}
    </ZoomContext.Provider>
  );
}

const styles = StyleSheet.create({
  box: {
    position: 'absolute',
    top: 0,
    backgroundColor: COLORS.background,
    borderLeftWidth: 1.5,
    borderBottomWidth: 1.5,
    borderColor: COLORS.text,
  },
  header: {
    height: HEADER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingHorizontal: PAD,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.text,
  },
  headerText: {
    fontSize: FONT.small,
    color: COLORS.text,
  },
  art: {
    padding: PAD,
    alignItems: 'flex-start',
  },
});
