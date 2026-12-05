/**
 * Islamic ornament primitives shared by every screen:
 *  - starPoints / Medallion — the eight-pointed Rub el Hizb star (۞)
 *  - IslamicPattern        — a tiled star-and-cross geometric lattice
 *  - OrnamentDivider       — gold rule with a central star
 *  - archPath              — a pointed mihrab arch outline
 */

import { useId, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, Line, Pattern, Polygon, Rect } from 'react-native-svg';

/** Inner/outer radius ratio of a Rub el Hizb (union of two squares). */
const RUB_RATIO = Math.cos(Math.PI / 4) / Math.cos(Math.PI / 8); // ≈ 0.765

/** Polygon points of an n-pointed star centred at (cx, cy), first point up. */
export function starPoints(
  cx: number,
  cy: number,
  outer: number,
  inner = outer * RUB_RATIO,
  points = 8
): string {
  const out: string[] = [];
  const step = Math.PI / points;
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + i * step;
    out.push(`${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return out.join(' ');
}

/** SVG-safe unique id (React ids contain characters url(#…) rejects). */
export function useSvgId(prefix: string): string {
  return `${prefix}-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

// ---------------------------------------------------------------------------
// Medallion — eight-pointed star frame with centred content
// ---------------------------------------------------------------------------

interface MedallionProps {
  size: number;
  fill: string;
  stroke?: string;
  /** colour of the thin inner ring (defaults to stroke) */
  ring?: string;
  strokeWidth?: number;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function Medallion({
  size,
  fill,
  stroke = 'transparent',
  ring,
  strokeWidth = 1.5,
  children,
  style,
}: MedallionProps) {
  const c = size / 2;
  const outer = c - strokeWidth;
  return (
    <View style={[{ width: size, height: size }, styles.center, style]}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Polygon
          points={starPoints(c, c, outer)}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
        <Circle
          cx={c}
          cy={c}
          r={outer * 0.62}
          fill="none"
          stroke={ring ?? stroke}
          strokeOpacity={0.55}
          strokeWidth={0.9}
        />
      </Svg>
      {children}
    </View>
  );
}

// ---------------------------------------------------------------------------
// IslamicPattern — absolutely-filled tiled star-and-cross lattice
// ---------------------------------------------------------------------------

interface PatternProps {
  color: string;
  opacity?: number;
  /** tile size in px */
  size?: number;
}

export function IslamicPattern({ color, opacity = 0.08, size = 64 }: PatternProps) {
  const id = useSvgId('girih');
  const s = size;
  const h = s / 2;
  const r = s * 0.2;
  const d = s * 0.09; // half-diagonal of the small diamonds
  const diag = r * Math.SQRT1_2;
  return (
    <View style={[StyleSheet.absoluteFill, styles.noPointer]}>
      <Svg width="100%" height="100%">
        <Defs>
          <Pattern id={id} patternUnits="userSpaceOnUse" width={s} height={s}>
            {/* eight-pointed stars at the centre and the four corners */}
            {[
              [h, h],
              [0, 0],
              [s, 0],
              [0, s],
              [s, s],
            ].map(([x, y]) => (
              <Polygon
                key={`${x}-${y}`}
                points={starPoints(x, y, r)}
                fill="none"
                stroke={color}
                strokeWidth={1}
              />
            ))}
            {/* diamonds on the edge midpoints */}
            {[
              [h, 0],
              [0, h],
              [s, h],
              [h, s],
            ].map(([x, y]) => (
              <Polygon
                key={`d-${x}-${y}`}
                points={`${x},${y - d} ${x + d},${y} ${x},${y + d} ${x - d},${y}`}
                fill="none"
                stroke={color}
                strokeWidth={1}
              />
            ))}
            {/* lattice: star points to diamonds and diagonally to corner stars */}
            <Line x1={h + r} y1={h} x2={s - d} y2={h} stroke={color} strokeWidth={1} />
            <Line x1={h - r} y1={h} x2={d} y2={h} stroke={color} strokeWidth={1} />
            <Line x1={h} y1={h - r} x2={h} y2={d} stroke={color} strokeWidth={1} />
            <Line x1={h} y1={h + r} x2={h} y2={s - d} stroke={color} strokeWidth={1} />
            <Line x1={h + diag} y1={h + diag} x2={s - diag} y2={s - diag} stroke={color} strokeWidth={1} />
            <Line x1={h - diag} y1={h - diag} x2={diag} y2={diag} stroke={color} strokeWidth={1} />
            <Line x1={h + diag} y1={h - diag} x2={s - diag} y2={diag} stroke={color} strokeWidth={1} />
            <Line x1={h - diag} y1={h + diag} x2={diag} y2={s - diag} stroke={color} strokeWidth={1} />
          </Pattern>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill={`url(#${id})`} opacity={opacity} />
      </Svg>
    </View>
  );
}

// ---------------------------------------------------------------------------
// OrnamentDivider — ─── ۞ ───
// ---------------------------------------------------------------------------

interface DividerProps {
  color: string;
  width?: number;
  style?: StyleProp<ViewStyle>;
}

export function OrnamentDivider({ color, width = 180, style }: DividerProps) {
  const h = 14;
  const c = width / 2;
  return (
    <View style={[styles.dividerWrap, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={width} height={h}>
        <Line x1={0} y1={h / 2} x2={c - 14} y2={h / 2} stroke={color} strokeWidth={1} strokeOpacity={0.7} />
        <Line x1={c + 14} y1={h / 2} x2={width} y2={h / 2} stroke={color} strokeWidth={1} strokeOpacity={0.7} />
        <Circle cx={c - 18} cy={h / 2} r={1.6} fill={color} />
        <Circle cx={c + 18} cy={h / 2} r={1.6} fill={color} />
        <Polygon points={starPoints(c, h / 2, 6.5)} fill={color} />
      </Svg>
    </View>
  );
}

// ---------------------------------------------------------------------------
// archPath — pointed (mihrab) arch with rounded bottom corners
// ---------------------------------------------------------------------------

export function archPath(w: number, h: number, inset = 0, cornerRadius = 16): string {
  const L = inset;
  const R = w - inset;
  const T = inset;
  const B = h - inset;
  const cx = w / 2;
  const rise = Math.min((R - L) * 0.42, (B - T) * 0.36);
  const r = Math.max(0, cornerRadius - inset / 2);
  const f = (n: number) => n.toFixed(2);
  return [
    `M ${f(L)} ${f(B - r)}`,
    `L ${f(L)} ${f(T + rise)}`,
    `C ${f(L)} ${f(T + rise * 0.42)} ${f(cx - (cx - L) * 0.45)} ${f(T + rise * 0.12)} ${f(cx)} ${f(T)}`,
    `C ${f(cx + (R - cx) * 0.45)} ${f(T + rise * 0.12)} ${f(R)} ${f(T + rise * 0.42)} ${f(R)} ${f(T + rise)}`,
    `L ${f(R)} ${f(B - r)}`,
    `Q ${f(R)} ${f(B)} ${f(R - r)} ${f(B)}`,
    `L ${f(L + r)} ${f(B)}`,
    `Q ${f(L)} ${f(B)} ${f(L)} ${f(B - r)}`,
    'Z',
  ].join(' ');
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  noPointer: { pointerEvents: 'none' },
  dividerWrap: { alignItems: 'center', justifyContent: 'center' },
});
