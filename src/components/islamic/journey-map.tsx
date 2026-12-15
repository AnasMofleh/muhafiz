/**
 * JourneyMap — a horizontal, game-style journey through the Quran, one level
 * per juz, surah or mushaf page.
 *
 * A winding road crosses a night (dark) or dawn (light) scene of dunes,
 * mosques, lanterns and a crescent. Each level is an eight-pointed star
 * medallion with up to three stars earned (⅓, ⅔, complete), a progress ring
 * while in progress, and a "you are here" marker on the current level.
 *
 * The scene is drawn in tiles of one road period. Long journeys (the 604 pages)
 * only render the tiles and levels near the visible part of the road.
 */

import { Ionicons } from '@expo/vector-icons';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Polygon, Rect, Stop } from 'react-native-svg';

import { IslamicFonts, Jewel } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

import { Medallion, starPoints, useSvgId } from './ornaments';

export type LevelState = 'complete' | 'active' | 'idle' | 'outside';

export interface JourneyLevel {
  /** Number shown on the medallion: juz 1..30, surah 1..114 or page 1..604. */
  id: number;
  /** Main caption under the medallion, e.g. "Juz 4", "Al-Baqara", "Page 12". */
  label: string;
  /** Draw the main caption in the Arabic script font (e.g. a surah name in Arabic). */
  labelArabic?: boolean;
  /** Second caption (Arabic name). */
  sub: string;
  /** 0..100 mastered */
  percent: number;
  state: LevelState;
}

interface JourneyMapProps {
  levels: JourneyLevel[];
  currentId: number | null;
  selectedId: number | null;
  onSelect: (id: number) => void;
  youAreHere: string;
  scrollLabels: { previous: string; next: string };
  /** testID of each level is `${testIDPrefix}-${id}`. */
  testIDPrefix: string;
}

// Geometry ---------------------------------------------------------------

const DX = 100; // horizontal distance between levels
const PAD = 78; // space before the first / after the last level
const MAP_H = 312;
const MID = 158;
const AMP = 58;
const NODE = 56;
const PERIOD = 5; // levels per wave of the road
const TILE = DX * PERIOD; // the scenery repeats every road period
/** Above this many levels only the part near the viewport is rendered. */
const WINDOW_ABOVE = 120;

type Pt = { x: number; y: number };

function levelPoint(i: number): Pt {
  return { x: PAD + i * DX, y: MID - AMP * Math.sin((i * 2 * Math.PI) / PERIOD) };
}

/** Smooth Catmull-Rom spline through levels from..to, as SVG path data. */
function roadPath(from: number, to: number, count: number, dy = 0): string {
  const at = (i: number) => levelPoint(Math.min(count - 1, Math.max(0, i)));
  const f = (n: number) => n.toFixed(1);
  const first = at(from);
  let d =
    from === 0
      ? `M -10 ${f(first.y + dy + 30)} Q ${f(first.x - 40)} ${f(first.y + dy + 6)} ${f(first.x)} ${f(first.y + dy)}`
      : `M ${f(first.x)} ${f(first.y + dy)}`;
  for (let i = from; i < to; i += 1) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += ` C ${f(c1.x)} ${f(c1.y + dy)} ${f(c2.x)} ${f(c2.y + dy)} ${f(p2.x)} ${f(p2.y + dy)}`;
  }
  return d;
}

/** Clockwise arc from 12 o'clock covering `fraction` (0..1) of a circle. */
function arcPath(cx: number, cy: number, r: number, fraction: number): string {
  const f = Math.min(0.999, Math.max(0, fraction));
  const angle = -Math.PI / 2 + f * 2 * Math.PI;
  const x = cx + r * Math.cos(angle);
  const y = cy + r * Math.sin(angle);
  return `M ${cx} ${cy - r} A ${r} ${r} 0 ${f > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}`;
}

/** Deterministic pseudo-random numbers so the sky never flickers. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Dune silhouette between x0 and x1 (absolute map coordinates). */
function dunePath(x0: number, x1: number, baseY: number, amp: number, period: number, phase: number): string {
  let d = `M ${x0} ${MAP_H} L ${x0} ${baseY}`;
  for (let x = x0; x <= x1; x += 20) {
    const y = baseY + amp * Math.sin((x / period) * 2 * Math.PI + phase);
    d += ` L ${x} ${y.toFixed(1)}`;
  }
  return `${d} L ${x1} ${MAP_H} Z`;
}

/** Mosque silhouette (dome, side domes, two minarets) standing on `by`. */
function mosquePath(cx: number, by: number): string {
  const p = (x: number, y: number) => `${(cx + x).toFixed(1)} ${(by - y).toFixed(1)}`;
  return [
    // prayer hall
    `M ${p(-46, 0)} L ${p(-46, 34)} L ${p(46, 34)} L ${p(46, 0)} Z`,
    // main onion dome + finial
    `M ${p(-30, 34)} C ${p(-34, 62)} ${p(-8, 68)} ${p(0, 84)} C ${p(8, 68)} ${p(34, 62)} ${p(30, 34)} Z`,
    `M ${p(-1.2, 83)} L ${p(-1.2, 96)} L ${p(1.2, 96)} L ${p(1.2, 83)} Z`,
    // side domes
    `M ${p(-46, 34)} C ${p(-46, 48)} ${p(-38, 50)} ${p(-36, 54)} C ${p(-34, 50)} ${p(-26, 48)} ${p(-26, 34)} Z`,
    `M ${p(26, 34)} C ${p(26, 48)} ${p(34, 50)} ${p(36, 54)} C ${p(38, 50)} ${p(46, 48)} ${p(46, 34)} Z`,
    // minarets with balconies and pointed caps
    `M ${p(-64, 0)} L ${p(-64, 92)} L ${p(-56, 92)} L ${p(-56, 0)} Z`,
    `M ${p(-67, 70)} L ${p(-67, 74)} L ${p(-53, 74)} L ${p(-53, 70)} Z`,
    `M ${p(-66, 92)} L ${p(-60, 108)} L ${p(-54, 92)} Z`,
    `M ${p(56, 0)} L ${p(56, 92)} L ${p(64, 92)} L ${p(64, 0)} Z`,
    `M ${p(53, 70)} L ${p(53, 74)} L ${p(67, 74)} L ${p(67, 70)} Z`,
    `M ${p(54, 92)} L ${p(60, 108)} L ${p(66, 92)} Z`,
  ].join(' ');
}

/** Hanging lantern (fanous) centred on x. */
function Lantern({ x, color, glow }: { x: number; color: string; glow: string }) {
  const top = 26;
  return (
    <G>
      <Line x1={x} y1={0} x2={x} y2={top} stroke={color} strokeWidth={1} strokeOpacity={0.7} />
      <Circle cx={x} cy={top + 16} r={20} fill={glow} opacity={0.18} />
      <Path d={`M ${x - 5} ${top + 3} L ${x + 5} ${top + 3} L ${x} ${top - 2} Z`} fill={color} />
      <Path
        d={`M ${x - 6} ${top + 4} L ${x + 6} ${top + 4} L ${x + 9} ${top + 14} L ${x + 6} ${top + 26} L ${x - 6} ${top + 26} L ${x - 9} ${top + 14} Z`}
        fill={glow}
        fillOpacity={0.55}
        stroke={color}
        strokeWidth={1.3}
      />
      <Line x1={x} y1={top + 4} x2={x} y2={top + 26} stroke={color} strokeWidth={0.8} />
      <Path d={`M ${x - 4} ${top + 27} L ${x + 4} ${top + 27} L ${x} ${top + 33} Z`} fill={color} />
    </G>
  );
}

// Palettes ---------------------------------------------------------------

const NIGHT = {
  skyTop: '#081C33',
  skyMid: '#0B2F33',
  skyBottom: '#0A2A21',
  duneBack: '#0E3A2E',
  duneFront: '#124436',
  skyline: '#04150F',
  skylineOpacity: 0.8,
  roadEdge: '#B8913A',
  roadSurface: '#EADBB0',
  roadDash: '#FFFFFF',
  travelled: '#F1C152',
  label: '#F4ECD8',
  labelSub: '#E2BE62',
  lantern: '#E2BE62',
  glow: '#F1C152',
  star: '#FFF6D8',
  idleFill: '#163F35',
  idleStroke: '#E2BE62',
  outsideFill: '#0F2E26',
  outsideStroke: 'rgba(255,255,255,0.22)',
  outsideText: 'rgba(244,236,216,0.45)',
  border: '#B8913A',
};

const DAWN = {
  skyTop: '#F3DFAE',
  skyMid: '#F8EFD8',
  skyBottom: '#EDF2E2',
  duneBack: '#DCE7CF',
  duneFront: '#CCDFBF',
  skyline: '#196F15',
  skylineOpacity: 0.16,
  roadEdge: '#C9A44C',
  roadSurface: '#FFF8E6',
  roadDash: '#C9A44C',
  travelled: '#196F15',
  label: '#1C2A22',
  labelSub: '#8A6A12',
  lantern: '#A57E26',
  glow: '#F1C152',
  star: '#B8913A',
  idleFill: '#FFFBF1',
  idleStroke: '#B8913A',
  outsideFill: '#EFE8D6',
  outsideStroke: '#D2C49F',
  outsideText: '#9C927A',
  border: '#C9A44C',
};

type Scene = typeof NIGHT;

// Scenery tile -----------------------------------------------------------

interface TileProps {
  k: number;
  /** total content width */
  width: number;
  count: number;
  /** index of the furthest travelled level (-1 = none) */
  reach: number;
  scene: Scene;
  isDark: boolean;
  skyId: string;
}

/** One road period of scenery, drawn in absolute map coordinates. */
const SceneryTile = memo(function SceneryTile({ k, width, count, reach, scene, isDark, skyId }: TileProps) {
  const x0 = k * TILE;
  const w = Math.min(TILE, width - x0);
  const gradientId = `${skyId}-${k}`;

  const sky = useMemo(() => {
    const rand = seeded(7 + k * 101);
    const dots: { x: number; y: number; r: number; o: number }[] = [];
    for (let i = 0; i < TILE / 16; i += 1) {
      dots.push({ x: x0 + rand() * TILE, y: 6 + rand() * (MID - 40), r: 0.5 + rand() * 1.2, o: 0.3 + rand() * 0.6 });
    }
    const sparkles: Pt[] = [{ x: x0 + 140 + rand() * 60, y: 14 + rand() * 50 }, { x: x0 + 370 + rand() * 60, y: 14 + rand() * 50 }];
    return { dots, sparkles };
  }, [k, x0]);

  // Road levels that can reach into this tile (one extra on each side for the curve).
  const first = Math.max(0, Math.floor((x0 - PAD) / DX) - 1);
  const last = Math.min(count - 1, Math.ceil((x0 + TILE - PAD) / DX) + 1);
  const travelledTo = Math.min(last, reach);
  const lanternX = x0 + 426;
  const mosqueX = x0 + 226;

  return (
    <Svg width={w} height={MAP_H} style={[styles.tile, { left: x0, width: w }]}>
      <Defs>
        <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={scene.skyTop} />
          <Stop offset="0.55" stopColor={scene.skyMid} />
          <Stop offset="1" stopColor={scene.skyBottom} />
        </LinearGradient>
      </Defs>
      <G transform={`translate(${-x0}, 0)`}>
        <Rect x={x0} y={0} width={w} height={MAP_H} fill={`url(#${gradientId})`} />

        {/* sky: stars at night, faint gold motes at dawn */}
        {sky.dots.map((d, i) => (
          <Circle key={i} cx={d.x} cy={d.y} r={d.r} fill={scene.star} opacity={isDark ? d.o : d.o * 0.35} />
        ))}
        {sky.sparkles.map((s, i) => (
          <Polygon key={`s${i}`} points={starPoints(s.x, s.y, 5, 1.4, 4)} fill={scene.star} opacity={isDark ? 0.85 : 0.45} />
        ))}

        {k === 0 ? (
          <Path d="M 46 22 A 20 20 0 1 0 46 62 A 10 20 0 0 1 46 22 Z" fill={scene.glow} opacity={isDark ? 0.95 : 0.8} />
        ) : null}

        {lanternX < width - 20 ? <Lantern x={lanternX} color={scene.lantern} glow={scene.glow} /> : null}

        <Path d={dunePath(x0, x0 + TILE, MAP_H - 46, 10, 380, 0.4)} fill={scene.duneBack} />
        {mosqueX < width - 40 ? (
          <Path d={mosquePath(mosqueX, MAP_H - 16)} fill={scene.skyline} opacity={scene.skylineOpacity} />
        ) : null}
        <Path d={dunePath(x0, x0 + TILE, MAP_H - 18, 7, 260, 1.7)} fill={scene.duneFront} />

        {/* the road */}
        {count > 0 ? (
          <>
            <Path d={roadPath(first, last, count, 4)} stroke="#000000" strokeOpacity={0.18} strokeWidth={30} fill="none" strokeLinecap="round" />
            <Path d={roadPath(first, last, count)} stroke={scene.roadEdge} strokeWidth={26} fill="none" strokeLinecap="round" />
            <Path d={roadPath(first, last, count)} stroke={scene.roadSurface} strokeWidth={19} fill="none" strokeLinecap="round" />
            {travelledTo >= first ? (
              <Path
                d={roadPath(first, travelledTo, count)}
                stroke={scene.travelled}
                strokeWidth={7}
                strokeOpacity={0.85}
                fill="none"
                strokeLinecap="round"
              />
            ) : null}
            <Path
              d={roadPath(first, last, count)}
              stroke={scene.roadDash}
              strokeOpacity={0.6}
              strokeWidth={2.2}
              strokeDasharray="1 11"
              fill="none"
              strokeLinecap="round"
            />
          </>
        ) : null}
      </G>
    </Svg>
  );
});

// Component --------------------------------------------------------------

export function JourneyMap({
  levels,
  currentId,
  selectedId,
  onSelect,
  youAreHere,
  scrollLabels,
  testIDPrefix,
}: JourneyMapProps) {
  const isDark = useColorScheme() === 'dark';
  const scene = isDark ? NIGHT : DAWN;
  const skyId = useSvgId('sky');
  const scrollRef = useRef<ScrollViewInstance>(null);
  const scrollX = useRef(0);
  const didInitialScroll = useRef(false);
  const [viewW, setViewW] = useState(0);
  // Left edge of the visible area, rounded down to a tile (drives windowing).
  const [windowTile, setWindowTile] = useState(0);

  const count = levels.length;
  const contentW = Math.max(PAD * 2 + DX * Math.max(0, count - 1), viewW);
  const tileCount = Math.ceil(contentW / TILE);
  const windowed = count > WINDOW_ABOVE;

  // The road is "travelled" up to the furthest level with any progress.
  const currentIndex = currentId === null ? -1 : levels.findIndex((l) => l.id === currentId);
  const reach = useMemo(() => {
    let last = -1;
    levels.forEach((l, i) => {
      if (l.state === 'complete' || l.state === 'active') last = i;
    });
    return Math.max(last, currentIndex);
  }, [levels, currentIndex]);

  const scrollTo = (x: number, animated: boolean) => {
    const max = Math.max(0, contentW - viewW);
    scrollRef.current?.scrollTo({ x: Math.min(max, Math.max(0, x)), animated });
  };

  const onViewportLayout = (e: LayoutChangeEvent) => {
    const width = e.nativeEvent.layout.width;
    setViewW(width);
    if (didInitialScroll.current || count === 0) return;
    didInitialScroll.current = true;
    const focus = currentIndex >= 0 ? currentIndex : Math.max(0, reach);
    const target = Math.max(0, levelPoint(focus).x - width / 2);
    setWindowTile(Math.floor(target / TILE));
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ x: target, animated: false }));
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollX.current = e.nativeEvent.contentOffset.x;
    if (!windowed) return;
    const tile = Math.floor(scrollX.current / TILE);
    if (tile !== windowTile) setWindowTile(tile);
  };

  // Render a screen's width of slack on each side of the visible part.
  const span = Math.max(viewW, TILE);
  const minX = windowed ? windowTile * TILE - span : -Infinity;
  const maxX = windowed ? windowTile * TILE + TILE + span * 2 : Infinity;

  const tiles: number[] = [];
  for (let k = 0; k < tileCount; k += 1) {
    if ((k + 1) * TILE >= minX && k * TILE <= maxX) tiles.push(k);
  }

  const page = () => Math.max(DX * 2, viewW * 0.7);

  return (
    <View {...WEB_LTR_PROPS} style={[styles.frame, { borderColor: scene.border, backgroundColor: scene.skyMid }]}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        onLayout={onViewportLayout}
        onScroll={onScroll}
        scrollEventThrottle={32}
        style={styles.ltr}
        contentContainerStyle={styles.ltr}>
        <View style={{ width: contentW, height: MAP_H }}>
          {tiles.map((k) => (
            <SceneryTile
              key={k}
              k={k}
              width={contentW}
              count={count}
              reach={reach}
              scene={scene}
              isDark={isDark}
              skyId={skyId}
            />
          ))}

          {levels.map((level, i) => {
            const point = levelPoint(i);
            if (point.x < minX || point.x > maxX) return null;
            return (
              <Level
                key={level.id}
                level={level}
                point={point}
                scene={scene}
                selected={selectedId === level.id}
                current={currentId === level.id}
                youAreHere={youAreHere}
                testID={`${testIDPrefix}-${level.id}`}
                onSelect={onSelect}
              />
            );
          })}
        </View>
      </ScrollView>

      <EdgeButton side="left" label={scrollLabels.previous} onPress={() => scrollTo(scrollX.current - page(), true)} />
      <EdgeButton side="right" label={scrollLabels.next} onPress={() => scrollTo(scrollX.current + page(), true)} />
    </View>
  );
}

// Level node -------------------------------------------------------------

interface LevelProps {
  level: JourneyLevel;
  point: Pt;
  scene: Scene;
  selected: boolean;
  current: boolean;
  youAreHere: string;
  testID: string;
  onSelect: (id: number) => void;
}

function starsFor(level: JourneyLevel): number {
  if (level.state === 'complete') return 3;
  if (level.state !== 'active') return 0;
  return level.percent >= 66 ? 2 : level.percent >= 33 ? 1 : 0;
}

const Level = memo(function Level({ level, point, scene, selected, current, youAreHere, testID, onSelect }: LevelProps) {
  const { state, percent, id, label, sub } = level;
  const earned = starsFor(level);
  const showStars = state === 'complete' || state === 'active';

  const fill =
    state === 'complete' ? '#D2A93F' : state === 'active' ? Jewel.emerald : state === 'idle' ? scene.idleFill : scene.outsideFill;
  const stroke =
    state === 'complete' ? '#FFF3C4' : state === 'active' ? '#F1C152' : state === 'idle' ? scene.idleStroke : scene.outsideStroke;
  const numberColor =
    state === 'complete' ? '#3A2A05' : state === 'active' ? '#FFFFFF' : state === 'idle' ? scene.label : scene.outsideText;

  const ringSize = NODE + 18;
  const ringR = ringSize / 2 - 3;

  const stateText =
    state === 'complete' ? 'complete' : state === 'active' ? `${percent} percent mastered` : state === 'idle' ? 'not started' : 'outside your plan';

  return (
    <>
      {current ? <Pulse x={point.x} y={point.y} color={scene.glow} /> : null}

      <Pressable
        onPress={() => onSelect(id)}
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${sub}, ${stateText}`}
        accessibilityState={{ selected }}
        hitSlop={8}
        style={({ pressed }) => [
          styles.level,
          { left: point.x - ringSize / 2, top: point.y - ringSize / 2, width: ringSize, height: ringSize },
          (pressed || selected) && styles.levelLifted,
        ]}>
        {state === 'active' || selected ? (
          <Svg width={ringSize} height={ringSize} style={StyleSheet.absoluteFill}>
            {selected ? (
              <Circle cx={ringSize / 2} cy={ringSize / 2} r={ringR + 1} fill="none" stroke={scene.label} strokeOpacity={0.8} strokeWidth={2} strokeDasharray="3 4" />
            ) : null}
            {state === 'active' ? (
              <>
                <Circle cx={ringSize / 2} cy={ringSize / 2} r={ringR} fill="none" stroke="#000000" strokeOpacity={0.18} strokeWidth={4} />
                <Path
                  d={arcPath(ringSize / 2, ringSize / 2, ringR, Math.max(3, percent) / 100)}
                  fill="none"
                  stroke="#F1C152"
                  strokeWidth={4}
                  strokeLinecap="round"
                />
              </>
            ) : null}
          </Svg>
        ) : null}
        <Medallion size={NODE} fill={fill} stroke={stroke} ring={state === 'outside' ? scene.outsideStroke : stroke} strokeWidth={2}>
          {state === 'complete' ? (
            <Ionicons name="checkmark" size={22} color={numberColor} />
          ) : (
            <Text style={[styles.levelNumber, id >= 100 && styles.levelNumberLong, { color: numberColor }]}>{id}</Text>
          )}
        </Medallion>
      </Pressable>

      {showStars ? (
        <View
          style={[styles.stars, { left: point.x - 30, top: point.y - ringSize / 2 - 16 }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants">
          {[0, 1, 2].map((k) => (
            <Ionicons
              key={k}
              name={k < earned ? 'star' : 'star-outline'}
              size={k === 1 ? 15 : 12}
              color={k < earned ? '#F1C152' : scene.outsideText}
              style={k === 1 ? styles.starMiddle : undefined}
            />
          ))}
        </View>
      ) : null}

      {current ? (
        <View
          style={[styles.pinWrap, { left: point.x - 50, top: point.y - ringSize / 2 - (showStars ? 46 : 30) }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants">
          <View style={[styles.pin, { backgroundColor: scene.glow }]}>
            <Ionicons name="moon" size={10} color="#3A2A05" />
            <Text style={styles.pinText}>{youAreHere}</Text>
          </View>
          <View style={[styles.pinCaret, { borderTopColor: scene.glow }]} />
        </View>
      ) : null}

      <View
        style={[styles.labelWrap, { left: point.x - DX / 2, top: point.y + ringSize / 2 - 2 }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        <Text
          style={[
            level.labelArabic ? styles.levelLabelArabic : styles.levelLabel,
            { color: state === 'outside' ? scene.outsideText : scene.label },
          ]}
          numberOfLines={1}>
          {label}
        </Text>
        {sub ? (
          <Text style={[styles.levelName, { color: state === 'outside' ? scene.outsideText : scene.labelSub }]} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
    </>
  );
});

function Pulse({ x, y, color }: { x: number; y: number; color: string }) {
  const [anim] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(anim, { toValue: 1, duration: 1200, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration: 1200, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [anim]);
  const size = NODE + 34;
  return (
    <Animated.View
      style={[
        styles.pulse,
        {
          left: x - size / 2,
          top: y - size / 2,
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
          opacity: anim.interpolate({ inputRange: [0, 1], outputRange: [0.12, 0.42] }),
          transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.12] }) }],
        },
      ]}
    />
  );
}

function EdgeButton({ side, label, onPress }: { side: 'left' | 'right'; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [styles.edge, side === 'left' ? styles.edgeLeft : styles.edgeRight, pressed && styles.edgePressed]}>
      <Ionicons name={side === 'left' ? 'chevron-back' : 'chevron-forward'} size={18} color="#FFFFFF" />
    </Pressable>
  );
}

// The map always reads left to right. Native needs an explicit direction in
// RTL; react-native-web has no `direction` style (it only warns), so on the web
// the frame gets a `dir="ltr"` attribute instead. Without it an Arabic (RTL)
// page scrolls from the right edge, and scrollTo / contentOffset no longer
// match the map's left-to-right coordinates.
const LTR = Platform.OS === 'web' ? {} : { direction: 'ltr' as const };
const WEB_LTR_PROPS: object = Platform.OS === 'web' ? { dir: 'ltr' } : {};

const styles = StyleSheet.create({
  frame: {
    height: MAP_H,
    borderRadius: 22,
    borderWidth: 1.5,
    overflow: 'hidden',
    ...LTR,
  },
  ltr: LTR,
  tile: { position: 'absolute', top: 0 },
  level: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  levelLifted: { transform: [{ scale: 1.08 }] },
  levelNumber: { fontSize: 17, fontWeight: 800 },
  levelNumberLong: { fontSize: 15 },
  stars: {
    position: 'absolute',
    width: 60,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-end',
    gap: 2,
    pointerEvents: 'none',
  },
  starMiddle: { marginBottom: 3 },
  pinWrap: { position: 'absolute', width: 100, alignItems: 'center', pointerEvents: 'none' },
  pin: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  pinText: { fontSize: 10, fontWeight: 800, color: '#3A2A05' },
  pinCaret: {
    width: 0,
    height: 0,
    borderLeftWidth: 5,
    borderRightWidth: 5,
    borderTopWidth: 6,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
  },
  labelWrap: { position: 'absolute', width: DX, alignItems: 'center', pointerEvents: 'none' },
  levelLabel: { fontSize: 11, fontWeight: 800, letterSpacing: 0.4 },
  levelLabelArabic: { fontFamily: IslamicFonts.arabic, fontSize: 15, lineHeight: 22 },
  levelName: { fontFamily: IslamicFonts.arabic, fontSize: 13, lineHeight: 20 },
  pulse: { position: 'absolute', pointerEvents: 'none' },
  edge: {
    position: 'absolute',
    top: MAP_H / 2 - 17,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(8,32,26,0.55)',
    borderWidth: 1,
    borderColor: 'rgba(241,193,82,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  edgeLeft: { left: 8 },
  edgeRight: { right: 8 },
  edgePressed: { opacity: 0.7 },
});
