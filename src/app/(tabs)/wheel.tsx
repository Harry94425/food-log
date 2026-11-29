import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState } from 'react';
import { Alert, Pressable, Switch, Text, useWindowDimensions, View } from 'react-native';
import { Input } from '@/components/Input';
import { KeyboardScrollView } from '@/components/KeyboardScrollView';
import { useTheme } from '@/components/theme';
import { Wheel, WheelHandle } from '@/components/Wheel';
import { fromDateKey, toDateKey } from '@/lib/db';
import { addWheelStore, listWheelStores, removeWheelStore, setWheelStoreExcluded, WheelStore } from '@/lib/wheel';

/** 「避開最近吃過的」看幾天內 */
const RECENT_DAYS = 3;
/** 一次放上轉盤的上限，太多格字會小到看不清楚 */
const MAX_SLICES = 16;

function daysAgo(date: string) {
  return Math.round((fromDateKey(toDateKey()).getTime() - fromDateKey(date).getTime()) / 86_400_000);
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
  const candidates = stores.filter((s) => !s.excluded && !(avoidRecent && isRecent(s))).slice(0, MAX_SLICES);
  const labels = candidates.map((s) => s.name);

  const spin = () => {
    if (candidates.length < 2 || spinning) return;
    const index = Math.floor(Math.random() * candidates.length);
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
    await addWheelStore(db, name);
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
  const hiddenByRecent = avoidRecent ? stores.filter((s) => !s.excluded && isRecent(s)).length : 0;
  const overLimit = stores.filter((s) => !s.excluded && !(avoidRecent && isRecent(s))).length > MAX_SLICES;

  return (
    <KeyboardScrollView style={ui.screen} contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
      <View style={[ui.card, { alignItems: 'center', gap: 12 }]}>
        <Wheel ref={wheelRef} labels={labels} size={size} />
        <Pressable
          style={[ui.button, { alignSelf: 'stretch', opacity: candidates.length < 2 || spinning ? 0.5 : 1 }]}
          onPress={spin}
          disabled={candidates.length < 2 || spinning}
        >
          <Text style={ui.buttonText}>{spinning ? '轉轉轉…' : result ? '再轉一次' : '轉！'}</Text>
        </Pressable>
        {candidates.length < 2 && (
          <Text style={[ui.muted, { textAlign: 'center' }]}>
            {stores.length === 0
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
            onPress={() => router.push({ pathname: '/add', params: { store: result.name } })}
          >
            <Text style={ui.buttonText}>就吃這家，記一筆</Text>
          </Pressable>
        </View>
      )}

      <View style={ui.card}>
        <View style={[ui.row, { justifyContent: 'space-between' }]}>
          <View style={{ flex: 1 }}>
            <Text style={ui.text}>避開最近 {RECENT_DAYS} 天吃過的</Text>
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
        <Text style={ui.muted}>點一下勾掉不想轉到的店家。吃過的店家會自動出現。</Text>
        <View style={ui.row}>
          <Input
            style={{ flex: 1 }}
            value={newName}
            onChangeText={setNewName}
            placeholder="加一家店，例如：巷口麵店"
            returnKeyType="done"
            onSubmitEditing={add}
          />
          <Pressable style={[ui.smallButton, { alignSelf: 'center' }]} onPress={add} disabled={!newName.trim()}>
            <Text style={ui.smallButtonText}>加入</Text>
          </Pressable>
        </View>
        {stores.map((s) => {
          const on = !s.excluded;
          const skipped = on && avoidRecent && isRecent(s);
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
