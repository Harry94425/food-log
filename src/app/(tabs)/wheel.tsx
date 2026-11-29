import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState } from 'react';
import { Alert, Pressable, Switch, Text, useWindowDimensions, View } from 'react-native';
import { Input } from '@/components/Input';
import { KeyboardScrollView } from '@/components/KeyboardScrollView';
import { useTheme } from '@/components/theme';
import { Wheel, WheelHandle } from '@/components/Wheel';
import { fromDateKey, MEAL_LABELS, MealType, toDateKey } from '@/lib/db';
import {
  addWheelStore,
  listWheelStores,
  matchesMealType,
  removeWheelStore,
  setWheelStoreExcluded,
  WheelStore,
} from '@/lib/wheel';

/** 「避開最近吃過的」看幾天內 */
const RECENT_DAYS = 14;
/** 越久沒吃機率越高，但超過這麼多天（或還沒吃過）就一樣高，免得很久以前吃過一次的店把整個轉盤佔滿 */
const MAX_WEIGHT_DAYS = 60;
/** 轉盤可以篩選的餐別（騎車補給不用轉） */
const FILTER_TYPES: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack', 'drink', 'late_night'];
/** 一次放上轉盤的上限，太多格字會小到看不清楚 */
const MAX_SLICES = 16;

function daysAgo(date: string) {
  return Math.round((fromDateKey(toDateKey()).getTime() - fromDateKey(date).getTime()) / 86_400_000);
}

/** 轉到的權重：幾天沒吃，今天吃過的至少也有 1 */
function weightOf(s: WheelStore) {
  if (!s.last_date) return MAX_WEIGHT_DAYS;
  return Math.max(1, Math.min(daysAgo(s.last_date), MAX_WEIGHT_DAYS));
}

/** 依權重抽一格 */
function pickWeighted(weights: number[]) {
  let r = Math.random() * weights.reduce((a, b) => a + b, 0);
  const i = weights.findIndex((w) => (r -= w) < 0);
  return i === -1 ? weights.length - 1 : i;
}

function lastEatenLabel(s: WheelStore) {
  if (!s.last_date) return '還沒吃過';
  const d = daysAgo(s.last_date);
  return `${d === 0 ? '今天' : d === 1 ? '昨天' : `${d} 天前`}吃過・共 ${s.times} 次`;
}

/** 不知道吃什麼：從吃過的店家和自己加的店家裡轉一家 */
export default function WheelScreen() {
  const { colors, ui } = useTheme();
  const db = useSQLiteContext();
  const { width } = useWindowDimensions();
  const wheelRef = useRef<WheelHandle>(null);

  const [stores, setStores] = useState<WheelStore[]>([]);
  const [avoidRecent, setAvoidRecent] = useState(true);
  /** null 是全部 */
  const [mealFilter, setMealFilter] = useState<MealType | null>(null);
  const [newName, setNewName] = useState('');
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<WheelStore | null>(null);

  const reload = useCallback(() => listWheelStores(db).then(setStores), [db]);
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  const recentCutoff = (() => {
    const d = new Date();
    d.setDate(d.getDate() - (RECENT_DAYS - 1));
    return toDateKey(d);
  })();
  const isRecent = (s: WheelStore) => s.last_date != null && s.last_date >= recentCutoff;
  // 篩選餐別：這個餐別吃過的店家，加上自己加、沒標餐別的
  const shown = stores.filter((s) => matchesMealType(s, mealFilter));
  const candidates = shown.filter((s) => !s.excluded && !(avoidRecent && isRecent(s))).slice(0, MAX_SLICES);
  const slices = candidates.map((s) => ({ label: s.name, weight: weightOf(s) }));
  const totalWeight = slices.reduce((sum, s) => sum + s.weight, 0);
  const chance = (s: WheelStore) => {
    const i = candidates.indexOf(s);
    return i === -1 ? null : Math.round((slices[i].weight / totalWeight) * 100);
  };

  const spin = () => {
    if (candidates.length < 2 || spinning) return;
    const index = pickWeighted(slices.map((s) => s.weight));
    const picked = candidates[index];
    setResult(null);
    setSpinning(true);
    wheelRef.current?.spin(index, () => {
      setSpinning(false);
      setResult(picked);
    });
  };

  // 轉盤上的店家變了（排除、新增），之前的結果就不準了
  const changed = () => {
    setResult(null);
    reload();
  };

  const add = async () => {
    const name = newName.trim();
    if (!name) return;
    await addWheelStore(db, name, mealFilter);
    setNewName('');
    changed();
  };

  const toggle = async (s: WheelStore) => {
    if (spinning) return;
    await setWheelStoreExcluded(db, s.name, !s.excluded);
    changed();
  };

  const remove = (s: WheelStore) =>
    Alert.alert('刪除店家', `要從轉盤刪掉「${s.name}」嗎？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: async () => {
          await removeWheelStore(db, s.name);
          changed();
        },
      },
    ]);

  const size = Math.min(width - 64, 320);
  const hiddenByRecent = avoidRecent ? shown.filter((s) => !s.excluded && isRecent(s)).length : 0;
  const overLimit = shown.filter((s) => !s.excluded && !(avoidRecent && isRecent(s))).length > MAX_SLICES;

  return (
    <KeyboardScrollView style={ui.screen} contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
      <View style={[ui.row, { flexWrap: 'wrap' }]}>
        {[null, ...FILTER_TYPES].map((t) => {
          const active = mealFilter === t;
          return (
            <Pressable
              key={t ?? 'all'}
              disabled={spinning}
              onPress={() => {
                setMealFilter(t);
                setResult(null);
              }}
              style={[
                active ? ui.button : ui.buttonOutline,
                // 一排四個
                { flexBasis: '22%', flexGrow: 1, paddingHorizontal: 0, paddingVertical: 8 },
              ]}
            >
              <Text style={active ? ui.buttonText : ui.buttonOutlineText}>{t ? MEAL_LABELS[t] : '全部'}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={[ui.card, { alignItems: 'center', gap: 12 }]}>
        <Wheel ref={wheelRef} slices={slices} size={size} />
        <Pressable
          style={[ui.button, { alignSelf: 'stretch', opacity: candidates.length < 2 || spinning ? 0.5 : 1 }]}
          onPress={spin}
          disabled={candidates.length < 2 || spinning}
        >
          <Text style={ui.buttonText}>{spinning ? '轉轉轉…' : result ? '再轉一次' : '轉！'}</Text>
        </Pressable>
        {candidates.length < 2 && (
          <Text style={[ui.muted, { textAlign: 'center' }]}>
            {shown.length === 0 && mealFilter
              ? `還沒有${MEAL_LABELS[mealFilter]}吃過的店家，記錄${MEAL_LABELS[mealFilter]}時填上店家，或在下面加一家。`
              : stores.length === 0
              ? '記錄餐點時填上店家，或在下面自己加店家，至少要兩家才能轉。'
              : '能轉的店家不到兩家，在下面多勾幾家或加新的店家。'}
          </Text>
        )}
        {overLimit && <Text style={ui.muted}>店家太多，轉盤只放最常吃的 {MAX_SLICES} 家。</Text>}
      </View>

      {result && (
        <View style={[ui.card, { alignItems: 'center' }]}>
          <Text style={ui.muted}>今天就吃</Text>
          <Text style={{ fontSize: 26, fontWeight: '800', color: colors.text, textAlign: 'center' }}>{result.name}</Text>
          <Text style={ui.muted}>{lastEatenLabel(result)}</Text>
          <Pressable
            style={[ui.button, { alignSelf: 'stretch', marginTop: 4 }]}
            onPress={() => router.push({ pathname: '/add', params: mealFilter ? { store: result.name, mealType: mealFilter } : { store: result.name } })}
          >
            <Text style={ui.buttonText}>就吃這家，記一筆</Text>
          </Pressable>
        </View>
      )}

      <View style={ui.card}>
        <View style={[ui.row, { justifyContent: 'space-between' }]}>
          <View style={{ flex: 1 }}>
            <Text style={ui.text}>避開兩週內吃過的</Text>
            {hiddenByRecent > 0 && <Text style={ui.muted}>這次先略過 {hiddenByRecent} 家</Text>}
          </View>
          <Switch
            value={avoidRecent}
            onValueChange={(v) => {
              setAvoidRecent(v);
              setResult(null);
            }}
            disabled={spinning}
          />
        </View>
      </View>

      <View style={ui.card}>
        <Text style={ui.title}>店家</Text>
        <Text style={ui.muted}>點一下勾掉不想轉到的店家。吃過的店家會自動出現，越久沒吃的格子越大、越容易轉到。</Text>
        <View style={ui.row}>
          <Input
            style={{ flex: 1 }}
            value={newName}
            onChangeText={setNewName}
            placeholder={mealFilter ? `加一家${MEAL_LABELS[mealFilter]}店家` : '加一家店，例如：巷口麵店'}
            returnKeyType="done"
            onSubmitEditing={add}
          />
          <Pressable style={[ui.smallButton, { alignSelf: 'center' }]} onPress={add} disabled={!newName.trim()}>
            <Text style={ui.smallButtonText}>加入</Text>
          </Pressable>
        </View>
        {shown.map((s) => {
          const on = !s.excluded;
          const skipped = on && avoidRecent && isRecent(s);
          const pct = chance(s);
          return (
            <Pressable
              key={s.name}
              onPress={() => toggle(s)}
              style={[ui.listItem, ui.row, { opacity: on ? 1 : 0.5 }]}
            >
              <Text style={{ fontSize: 18, color: on ? colors.primary : colors.muted }}>{on ? '☑' : '☐'}</Text>
              <View style={{ flex: 1 }}>
                <Text style={ui.text}>{s.name}</Text>
                <Text style={ui.muted}>
                  {lastEatenLabel(s)}
                  {skipped ? '・這次略過' : ''}
                  {pct != null ? `・機率 ${pct}%` : ''}
                </Text>
              </View>
              {s.custom === 1 && s.times === 0 && (
                <Pressable style={ui.smallDangerButton} onPress={() => remove(s)} hitSlop={6}>
                  <Text style={ui.smallDangerButtonText}>刪除</Text>
                </Pressable>
              )}
            </Pressable>
          );
        })}
      </View>
    </KeyboardScrollView>
  );
}
