/**
 * Handwriting in the Review's panel (technical-design-large-handwriting.md §3): the picture taken
 * when tagging, or the handwriting drawn from its stored strokes, at full panel width and as tall
 * as its proportions need (up to a third of the window). Shown below 80 % of its real size, a tap
 * on it or on "Show larger" opens it larger left of the panel; it also opens while "Read as" is
 * typed (`editing`) and closes when typing ends.
 */
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Image,
  type LayoutChangeEvent,
  PixelRatio,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {loadPenEditStrokePoints} from '../../../../actions/penEditReview';
import {
  offersLarger,
  PANEL_HEIGHT_SHARE,
  PANEL_MIN_HEIGHT,
  panelFit,
  pixelsToDp,
  type Size,
  strokesNaturalSize,
} from '../../../../domain/handwritingFit';
import type {PenEditView} from '../../../../domain/markerTypes';
import {
  HandwritingArt,
  type HandwritingSource,
  useHandwritingZoom,
} from '../../../../ui/HandwritingZoom';
import TextLink from '../../../../ui/TextLink';
import {COLORS, FONT} from '../../../../ui/theme';

export function Handwriting({
  view,
  editing = false,
}: {
  view: PenEditView;
  editing?: boolean;
}): React.JSX.Element {
  const source = useHandwritingSource(view);
  const natural = useNaturalSize(view.id, source);
  const [width, setWidth] = useState(0);
  const window = useWindowDimensions();
  const zoom = useHandwritingZoom();
  const fit = panelFit(natural, width, window.height * PANEL_HEIGHT_SHARE);
  const larger =
    !!zoom && !!source && !!natural && width > 0 && offersLarger(fit);
  const shown = zoom?.shown?.key === view.id;

  const open = () => {
    if (zoom && source && natural) {
      zoom.open({key: view.id, source, natural});
    }
  };
  // Typing "Read as" opens the box when the panel shows the handwriting small; ending closes it.
  const wasEditing = useRef(editing);
  useEffect(() => {
    if (editing && !wasEditing.current && larger) {
      open();
    } else if (!editing && wasEditing.current) {
      zoom?.close(view.id);
    }
    wasEditing.current = editing;
    // open() reads the same values listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, larger]);
  // Another change, or the panel closed: a box showing this handwriting goes too.
  const closeZoom = zoom?.close;
  useEffect(() => () => closeZoom?.(view.id), [closeZoom, view.id]);

  const onLayout = (event: LayoutChangeEvent) =>
    setWidth(Math.round(event.nativeEvent.layout.width));
  const art = source ? (
    <HandwritingArt
      source={source}
      size={{width: fit.width, height: fit.height}}
    />
  ) : (
    <View style={[styles.empty, {height: PANEL_MIN_HEIGHT}]}>
      <Text style={styles.hint}>
        {source === undefined ? 'Reading…' : 'No picture kept.'}
      </Text>
    </View>
  );
  return (
    <View onLayout={onLayout}>
      {larger ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              shown
                ? 'Show the handwriting smaller'
                : 'Show the handwriting larger'
            }
            onPress={() => (shown ? zoom?.close(view.id) : open())}>
            {art}
          </Pressable>
          <View style={styles.link}>
            <TextLink
              label={shown ? 'Show smaller' : 'Show larger'}
              onPress={() => (shown ? zoom?.close(view.id) : open())}
            />
          </View>
        </>
      ) : (
        art
      )}
    </View>
  );
}

/** The picture when there is one, else the stored strokes; undefined while read, null for none. */
function useHandwritingSource(
  view: PenEditView,
): HandwritingSource | null | undefined {
  const [strokes, setStrokes] = useState<number[][] | null | undefined>(
    undefined,
  );
  useEffect(() => {
    let alive = true;
    if (view.pictureUri) {
      return;
    }
    loadPenEditStrokePoints(view.id)
      .then(points => alive && setStrokes(points))
      .catch(error => {
        console.warn('[ChangeDetail] strokes not read', String(error));
        if (alive) {
          setStrokes(null);
        }
      });
    return () => {
      alive = false;
    };
  }, [view.id, view.pictureUri]);
  if (view.pictureUri) {
    return {kind: 'picture', uri: view.pictureUri};
  }
  if (strokes === undefined) {
    return undefined;
  }
  return strokes && strokes.length > 0 ? {kind: 'strokes', strokes} : null;
}

/** The handwriting's real size in dp: the picture's pixels, or the strokes' bounds. */
function useNaturalSize(
  id: string,
  source: HandwritingSource | null | undefined,
): Size | null {
  const [pictureSize, setPictureSize] = useState<Size | null>(null);
  const uri = source?.kind === 'picture' ? source.uri : null;
  useEffect(() => {
    let alive = true;
    setPictureSize(null);
    if (!uri) {
      return;
    }
    Image.getSize(
      uri,
      (width, height) => {
        // Checks on the device that the lasso picture is at page resolution (open point, §2).
        console.log(
          '[Handwriting] picture',
          JSON.stringify({id, width, height, pixelRatio: PixelRatio.get()}),
        );
        if (alive) {
          setPictureSize(pixelsToDp({width, height}, PixelRatio.get()));
        }
      },
      error =>
        console.warn('[Handwriting] picture size not read', String(error)),
    );
    return () => {
      alive = false;
    };
  }, [id, uri]);
  const strokes = source?.kind === 'strokes' ? source.strokes : null;
  const strokeSize = useMemo(
    () => (strokes ? strokesNaturalSize(strokes, PixelRatio.get()) : null),
    [strokes],
  );
  return strokes ? strokeSize : pictureSize;
}

const styles = StyleSheet.create({
  empty: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: {
    fontSize: FONT.small,
    color: COLORS.muted,
  },
  link: {
    alignItems: 'flex-end',
  },
});
