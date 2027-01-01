import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme';

interface Props {
  plusActive?: boolean;
  onPress?: () => void;
}

/**
 * 廣告位骨架：Plus 會員免廣告；免費版顯示 placeholder。
 * 真 AdMob SDK 接入後只需換呢個 component 內部，頻率上限／章節內不插廣告原則不變。
 */
export default function AdBanner({ plusActive = false, onPress }: Props) {
  if (plusActive) return null;
  return (
    <Pressable onPress={onPress} style={styles.wrap}>
      <View style={styles.tag}><Text style={styles.tagText}>贊助</Text></View>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>九格半 Plus · 無廣告閱讀</Text>
        <Text style={styles.sub}>章節內不插廣告，免費版首頁最多 1 個廣告位（AdMob 待接入）</Text>
      </View>
      <Text style={styles.arrow}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    marginTop: 6,
    marginBottom: 14,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  tag: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, backgroundColor: 'rgba(255,178,62,0.16)' },
  tagText: { color: colors.acc2, fontSize: 9, fontWeight: '800' },
  title: { color: colors.text, fontSize: 12, fontWeight: '800' },
  sub: { color: colors.muted2, fontSize: 10, marginTop: 2 },
  arrow: { color: colors.muted2, fontSize: 18 },
});
