import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme';

export type TabKey = 'home' | 'follow' | 'welfare' | 'updates' | 'account';

const TABS: { key: TabKey; label: string; mark: string }[] = [
  { key: 'home', label: '推薦', mark: '推' },
  { key: 'follow', label: '追漫', mark: '追' },
  { key: 'welfare', label: '福利社', mark: '9½' },
  { key: 'updates', label: '更新', mark: '更' },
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
        const center = t.key === 'welfare';
        return (
          <Pressable key={t.key} onPress={() => onChange(t.key)} style={styles.tab}>
            <View style={[styles.mark, on && styles.markOn, center && styles.centerMark, center && on && styles.centerMarkOn]}>
              <Text style={[styles.markText, on && styles.markTextOn, center && styles.centerMarkText]}>{t.mark}</Text>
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
    width: 28,
    height: 22,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  markOn: {
    backgroundColor: 'rgba(255,90,54,0.16)',
  },
  centerMark: {
    width: 42,
    height: 28,
    borderRadius: 12,
    marginTop: -5,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  centerMarkOn: {
    backgroundColor: 'rgba(255,90,54,0.22)',
    borderColor: 'rgba(255,90,54,0.45)',
  },
  markText: {
    color: colors.muted2,
    fontSize: 12,
    fontWeight: '800',
  },
  markTextOn: {
    color: colors.acc2,
  },
  centerMarkText: {
    fontSize: 11,
    fontWeight: '900',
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
