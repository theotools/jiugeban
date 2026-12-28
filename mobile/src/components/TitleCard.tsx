import { Pressable, StyleSheet, Text, View } from 'react-native';

import CoverImage from './CoverImage';
import { colors } from '../theme';
import type { Title } from '../types';

interface Props {
  item: Title;
  width: number;
  onPress: () => void;
  rank?: number;
}

export default function TitleCard({ item, width, onPress, rank }: Props) {
  return (
    <Pressable onPress={onPress} style={[styles.card, { width }]} android_ripple={{ color: 'rgba(255,255,255,0.08)' }}>
      <View>
        <CoverImage uri={item.cover} title={item.title} style={{ width, height: width * 1.34 }} />
        {rank ? (
          <View style={styles.rank}>
            <Text style={styles.rankText}>{rank}</Text>
          </View>
        ) : null}
        {item.readableCount > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{item.readableCount} 可讀</Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.title} numberOfLines={2}>
        {item.title}
      </Text>
      <Text style={styles.meta} numberOfLines={1}>
        {item.author || '作者不詳'} · {item.lines.length > 1 ? `${item.lines.length} 源整合` : item.statusLabel || '漫畫'}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: 16,
  },
  rank: {
    position: 'absolute',
    left: 6,
    top: 6,
    minWidth: 24,
    height: 24,
    paddingHorizontal: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255,90,54,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankText: {
    color: colors.white,
    fontWeight: '800',
    fontSize: 12,
  },
  badge: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(11,11,14,0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255,178,62,0.35)',
  },
  badgeText: {
    color: colors.acc2,
    fontSize: 10,
    fontWeight: '700',
  },
  title: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
    marginTop: 6,
  },
  meta: {
    color: colors.muted2,
    fontSize: 11,
    marginTop: 2,
  },
});
