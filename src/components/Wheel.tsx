import { Ref, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Text, View } from 'react-native';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';
import { useTheme } from './theme';

/** 扇形顏色，深色、淺色模式上白字都看得清楚 */
const SLICE_COLORS = ['#2563EB', '#DC2626', '#059669', '#D97706', '#7C3AED', '#DB2777', '#0891B2', '#65A30D'];

export type WheelHandle = {
  /** 轉到第 index 格，停下來時呼叫 onDone */
  spin: (index: number, onDone: () => void) => void;
};

/** weight 越大扇形越大，跟被轉到的機率成正比 */
export type WheelSlice = { label: string; weight: number };

type Props = { slices: WheelSlice[]; size: number; ref?: Ref<WheelHandle> };

/** 扇形小於這個角度就不寫字，擠不下 */
const MIN_LABEL_DEG = 12;

const rad = (deg: number) => ((deg - 90) * Math.PI) / 180;

/** 從正上方順時針量角度 */
function point(r: number, deg: number, c: number) {
  return { x: c + r * Math.cos(rad(deg)), y: c + r * Math.sin(rad(deg)) };
}

function slicePath(c: number, r: number, from: number, to: number) {
  const a = point(r, from, c);
  const b = point(r, to, c);
  const large = to - from > 180 ? 1 : 0;
  return `M ${c} ${c} L ${a.x} ${a.y} A ${r} ${r} 0 ${large} 1 ${b.x} ${b.y} Z`;
}

/** 每格的起訖角度，依權重分配 */
function sliceArcs(slices: WheelSlice[]) {
  const total = slices.reduce((sum, s) => sum + s.weight, 0) || 1;
  const arcs: { from: number; to: number }[] = [];
  let acc = 0;
  for (const s of slices) {
    const from = acc;
    acc += (s.weight / total) * 360;
    arcs.push({ from, to: acc });
  }
  return arcs;
}

/** 字太長會超出扇形，截短 */
function shorten(s: string, max: number) {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function Wheel({ slices, size, ref }: Props) {
  const { colors } = useTheme();
  const [rotation] = useState(() => new Animated.Value(0));
  /** 目前轉到的角度（累加，不取餘數，下一次才會繼續往同方向轉） */
  const angle = useRef(0);

  const n = slices.length;
  const arcs = useMemo(() => sliceArcs(slices), [slices]);

  useImperativeHandle(
    ref,
    () => ({
      spin(index, onDone) {
        // 第 index 格要停在正上方的指針；停在格子中間附近隨機一點，看起來比較自然
        const { from, to } = arcs[index];
        const landing = from + (to - from) * (0.5 + (Math.random() - 0.5) * 0.7);
        const target = (360 - landing) % 360;
        const base = angle.current - (angle.current % 360);
        const next = base + 360 * 6 + ((target + 360) % 360);
        angle.current = next;
        Animated.timing(rotation, {
          toValue: next,
          duration: 4200,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start(({ finished }) => finished && onDone());
      },
    }),
    [rotation, arcs],
  );

  const c = size / 2;
  const r = c - 4;
  // 格子越多字越小、越短
  const fontSize = n <= 6 ? 15 : n <= 10 ? 13 : 11;
  const maxChars = n <= 6 ? 7 : n <= 10 ? 6 : 5;

  const [rotate] = useState(() =>
    rotation.interpolate({ inputRange: [0, 360], outputRange: ['0deg', '360deg'], extrapolate: 'extend' }),
  );
  const spinStyle = { transform: [{ rotate }] };

  return (
    <View style={{ width: size, height: size + 14, alignItems: 'center' }}>
      {/* 指針固定在正上方 */}
      <View
        style={{
          position: 'absolute',
          top: 0,
          zIndex: 1,
          width: 0,
          height: 0,
          borderLeftWidth: 12,
          borderRightWidth: 12,
          borderTopWidth: 22,
          borderLeftColor: 'transparent',
          borderRightColor: 'transparent',
          borderTopColor: colors.text,
        }}
      />
      <Animated.View style={[{ width: size, height: size, marginTop: 14 }, spinStyle]}>
        <Svg width={size} height={size}>
          {n === 0 ? (
            <Circle cx={c} cy={c} r={r} fill={colors.border} />
          ) : n === 1 ? (
            <Circle cx={c} cy={c} r={r} fill={SLICE_COLORS[0]} />
          ) : (
            arcs.map(({ from, to }, i) => (
              <Path
                key={i}
                d={slicePath(c, r, from, to)}
                // 最後一格跟第一格顏色錯開
                fill={SLICE_COLORS[(i === n - 1 && i % SLICE_COLORS.length === 0 ? 1 : i) % SLICE_COLORS.length]}
                stroke={colors.card}
                strokeWidth={2}
              />
            ))
          )}
          {slices.map(({ label }, i) => {
            const { from, to } = arcs[i];
            if (n > 1 && to - from < MIN_LABEL_DEG) return null;
            const mid = (from + to) / 2;
            const p = point(r * 0.6, mid, c);
            // 字沿著半徑方向排，左半邊翻過來才不會倒著
            const rot = mid - 90 + (mid > 180 ? 180 : 0);
            return (
              <G key={i} rotation={n === 1 ? 0 : rot} origin={`${p.x}, ${p.y}`}>
                <SvgText
                  x={p.x}
                  y={p.y + fontSize / 3}
                  fill="#FFFFFF"
                  fontSize={fontSize}
                  fontWeight="700"
                  textAnchor="middle"
                >
                  {shorten(label, maxChars)}
                </SvgText>
              </G>
            );
          })}
          <Circle cx={c} cy={c} r={14} fill={colors.card} stroke={colors.border} strokeWidth={2} />
        </Svg>
      </Animated.View>
      {n === 0 && (
        <Text style={{ position: 'absolute', top: c, color: colors.muted, fontSize: 14 }}>沒有可以轉的店家</Text>
      )}
    </View>
  );
}
