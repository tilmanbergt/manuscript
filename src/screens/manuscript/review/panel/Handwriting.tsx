/**
 * Handwriting in the Review's panel (technical-design-large-handwriting.md §3): the picture taken
 * when tagging, or the handwriting drawn from its stored strokes, at full panel width and as tall
 * as its proportions need (up to a third of the window). Shown below 80 % of its real size, a tap
 * on it or on "Show larger" opens it larger left of the panel; it also opens while "Read as" is
 * typed (`editing`) and closes when typing ends.
 *
 * Tagged text without its picture says below the drawn strokes whether the picture is still being
 * prepared (Check again) or missing (Try again); a picture that is done takes the drawing's place
 * by itself, also in the larger box.
 */
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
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
import {
  currentPictureUri,
  pictureUnderWay,
  retryPicture,
  subscribePictures,
} from '../../../../actions/handwritingPicture';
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
import {isNoteKind} from '../../../../domain/penEditTags';
import {
  HandwritingArt,
  type HandwritingSource,
  useHandwritingZoom,
} from '../../../../ui/HandwritingZoom';
import TextLink from '../../../../ui/TextLink';
import {COLORS, FONT, SPACING} from '../../../../ui/theme';
import {logInfo, logWarn} from '../../../../utils/log';

export function Handwriting({
  view,
  editing = false,
}: {
  view: PenEditView;
  editing?: boolean;
}): React.JSX.Element {
  const picture = useLatePicture(view);
  const source = useHandwritingSource(view.id, picture.uri);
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
  // The picture arrived while the box shows the drawn strokes: the box takes it too.
  useEffect(() => {
    if (shown && (zoom?.shown?.source !== source || zoom?.shown?.natural !== natural)) {
      open();
    }
    // open() reads the same values listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, source, natural]);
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
      {picture.note ? (
        <View style={styles.note}>
          <Text style={styles.hint}>{picture.note.text}</Text>
          <TextLink label={picture.note.action} onPress={picture.note.onPress} />
        </View>
      ) : null}
    </View>
  );
}

type PictureNote = {text: string; action: string; onPress: () => void};

/**
 * The text's picture: the one the page was read with, or one finished since. Without one, `note`
 * says how it stands. Notes (comments, images) have no note: Update image draws their strokes on
 * purpose.
 */
function useLatePicture(view: PenEditView): {
  uri: string | null;
  note: PictureNote | null;
} {
  const {id} = view;
  const wanted = !view.pictureUri && !isNoteKind(view.kind);
  const [uri, setUri] = useState<string | null>(null);
  const [state, setState] = useState<'reading' | 'underWay' | 'missing'>('reading');
  // What the last tap found, so the tap shows an answer when there is no picture yet.
  const [asked, setAsked] = useState<'checked' | 'retried' | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const check = useCallback(async () => {
    let found: string | null = null;
    try {
      found = await currentPictureUri(id);
    } catch (error) {
      logWarn('Handwriting', 'picture not looked up', error);
    }
    if (alive.current) {
      setUri(found);
      setState(pictureUnderWay(id) ? 'underWay' : 'missing');
    }
  }, [id]);
  useEffect(() => {
    if (!wanted) {
      return;
    }
    check();
    return subscribePictures(check);
  }, [wanted, check]);

  if (!wanted || uri || state === 'reading') {
    return {uri: view.pictureUri ?? uri, note: null};
  }
  if (state === 'underWay') {
    return {
      uri: null,
      note: {
        text: asked === 'checked' ? 'Full picture is still being prepared.' : 'Full picture is being prepared.',
        action: 'Check again',
        onPress: () => {
          setAsked('checked');
          check();
        },
      },
    };
  }
  return {
    uri: null,
    note: {
      text: asked === 'retried' ? 'The full picture could not be made.' : 'No full picture yet.',
      action: 'Try again',
      onPress: () => {
        setAsked('retried');
        retryPicture(id);
      },
    },
  };
}

/** The picture when there is one, else the stored strokes; undefined while read, null for none. */
function useHandwritingSource(
  id: string,
  pictureUri: string | null,
): HandwritingSource | null | undefined {
  const [strokes, setStrokes] = useState<number[][] | null | undefined>(
    undefined,
  );
  useEffect(() => {
    let alive = true;
    if (pictureUri) {
      return;
    }
    loadPenEditStrokePoints(id)
      .then(points => alive && setStrokes(points))
      .catch(error => {
        logWarn('ChangeDetail', 'strokes not read', error);
        if (alive) {
          setStrokes(null);
        }
      });
    return () => {
      alive = false;
    };
  }, [id, pictureUri]);
  return useMemo(() => {
    if (pictureUri) {
      return {kind: 'picture', uri: pictureUri};
    }
    if (strokes === undefined) {
      return undefined;
    }
    return strokes && strokes.length > 0 ? {kind: 'strokes', strokes} : null;
  }, [pictureUri, strokes]);
}

/**
 * The handwriting's real size in dp: the picture's pixels, or the strokes' bounds. While a picture
 * that takes the drawing's place is measured, the drawing's size stays, so the panel doesn't jump.
 */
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
        logInfo('Handwriting', 'picture', {id, width, height, pixelRatio: PixelRatio.get()});
        if (alive) {
          setPictureSize(pixelsToDp({width, height}, PixelRatio.get()));
        }
      },
      error =>
        logWarn('Handwriting', 'picture size not read', error),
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
  const size = strokes ? strokeSize : pictureSize;
  const lastSize = useRef<Size | null>(null);
  useEffect(() => {
    if (size) {
      lastSize.current = size;
    }
  }, [size]);
  return size ?? lastSize.current;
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
  note: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: SPACING.sm,
  },
});
