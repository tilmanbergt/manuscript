/**
 * One margin sign of the page view (technical-design-page-review.md §17): a circle with a number
 * (or "?", "+2"), or a small shape of an edit mark drawn as thin rotated views, the way
 * `StrokeDrawing` draws handwriting. Filled for the current change.
 */
import React, {useMemo} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {SIGN_UNITS, signStrokes, type MarginSign} from '../domain/pageView/marginSigns';
import {COLORS, FONT} from './theme';

const LINE_WIDTH = 1.8;

interface Props {
  sign: MarginSign;
  size: number;
  filled: boolean;
  /** A place the review is unsure of: the circle is dashed. */
  dashed?: boolean;
}

export default function MarkSign({sign, size, filled, dashed = false}: Props): React.JSX.Element {
  const ink = filled ? COLORS.background : COLORS.text;
  const drawing = useMemo(() => (sign.type === 'shape' ? pieces(sign.shape, size / SIGN_UNITS) : null), [sign, size]);
  if (sign.type === 'number') {
    return (
      <Text
        style={[
          styles.circle,
          {width: size, height: size, borderRadius: size / 2, lineHeight: size - 3},
          filled ? styles.filled : null,
          dashed ? styles.dashed : null,
          {color: ink},
        ]}>
        {sign.label}
      </Text>
    );
  }
  return (
    <View style={[styles.square, {width: size, height: size}, filled ? styles.filled : null]}>
      {drawing?.segments.map((segment, index) => (
        <View
          key={`s${index}`}
          style={[
            styles.segment,
            {
              backgroundColor: ink,
              left: segment.left,
              top: segment.top - LINE_WIDTH / 2,
              width: segment.length,
              transform: [{rotate: `${segment.angle}rad`}],
            },
          ]}
        />
      ))}
      {drawing?.dots.map((dot, index) => (
        <View
          key={`d${index}`}
          style={[styles.dot, {backgroundColor: ink, left: dot.x - dot.r, top: dot.y - dot.r, width: dot.r * 2, height: dot.r * 2, borderRadius: dot.r}]}
        />
      ))}
    </View>
  );
}

function pieces(shape: Parameters<typeof signStrokes>[0], scale: number) {
  const {lines, dots} = signStrokes(shape);
  const segments: Array<{left: number; top: number; length: number; angle: number}> = [];
  lines.forEach(points => {
    for (let i = 0; i + 3 < points.length; i += 2) {
      const [x1, y1, x2, y2] = [points[i] * scale, points[i + 1] * scale, points[i + 2] * scale, points[i + 3] * scale];
      const length = Math.hypot(x2 - x1, y2 - y1);
      // A little longer, so the pieces of a bent line meet.
      segments.push({left: (x1 + x2) / 2 - length / 2 - 0.5, top: (y1 + y2) / 2, length: length + 1, angle: Math.atan2(y2 - y1, x2 - x1)});
    }
  });
  return {segments, dots: dots.map(dot => ({x: dot.x * scale, y: dot.y * scale, r: dot.r * scale}))};
}

const styles = StyleSheet.create({
  dashed: {
    borderStyle: 'dashed',
  },
  circle: {
    borderWidth: 1.5,
    borderColor: COLORS.text,
    textAlign: 'center',
    fontSize: FONT.small - 3,
    fontWeight: '600',
    overflow: 'hidden',
  },
  square: {
    borderRadius: 4,
    overflow: 'hidden',
  },
  filled: {
    backgroundColor: COLORS.text,
  },
  segment: {
    position: 'absolute',
    height: LINE_WIDTH,
  },
  dot: {
    position: 'absolute',
  },
});
