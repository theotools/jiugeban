import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme';

export type TabKey = 'home' | 'rank' | 'search' | 'shelf' | 'account';

const TABS: { key: TabKey; label: string; mark: string }[] = [
  { key: 'home', label: '首頁', mark: '首' },
  { key: 'rank', label: '排行', mark: '榜' },
  { key: 'search', label: '搜尋', mark: '搜' },
  { key: 'shelf', label: '書架', mark: '架' },
  { key: 'account', label: '我的', mark: '我' },
];

interface Props {
  active: TabKey;
  onChange: (tab: TabKey) => void;
}

export default function BottomTab({ active, onChange }: Props) {
  return (
    <View style={styles.bar}>
      {TABS.map((t) => {
        const on = t.key === active;
        return (
          <Pressable key={t.key} onPress={() => onChange(t.key)} style={styles.tab}>
            <View style={[styles.mark, on && styles.markOn]}>
              <Text style={[styles.markText, on && styles.markTextOn]}>{t.mark}</Text>
            </View>
            <Text style={[styles.label, on && styles.labelOn]}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: 'rgba(11,11,14,0.98)',
    paddingTop: 6,
    paddingBottom: 8,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  mark: {
    width: 26,
    height: 22,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  markOn: {
    backgroundColor: 'rgba(255,90,54,0.16)',
  },
  markText: {
    color: colors.muted2,
    fontSize: 12,
    fontWeight: '800',
  },
  markTextOn: {
    color: colors.acc2,
  },
  label: {
    color: colors.muted2,
    fontSize: 10,
  },
  labelOn: {
    color: colors.text,
    fontWeight: '700',
  },
});
