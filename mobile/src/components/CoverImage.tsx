import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors } from '../theme';

interface Props {
  uri?: string;
  title: string;
  style?: StyleProp<ViewStyle>;
}

export default function CoverImage({ uri, title, style }: Props) {
  return (
    <View style={[styles.wrap, style]}>
      <Text style={styles.fallback} numberOfLines={2}>
        {title.slice(0, 2) || '9½'}
      </Text>
      {uri ? <Image source={{ uri }} style={styles.img} resizeMode="cover" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.surface2,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallback: {
    position: 'absolute',
    color: colors.muted2,
    fontWeight: '800',
    fontSize: 18,
    textAlign: 'center',
  },
  img: {
    width: '100%',
    height: '100%',
  },
});
