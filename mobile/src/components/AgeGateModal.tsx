import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme';

interface Props {
  visible: boolean;
  onConfirm: () => void;
  onUnder: () => void;
  onClose?: () => void;
}

export default function AgeGateModal({ visible, onConfirm, onUnder, onClose }: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => onClose?.()}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>18+</Text>
          </View>
          <Text style={styles.title}>成人內容確認</Text>
          <Text style={styles.text}>以下作品含 18 禁／成人內容。請確認你已年滿 18 歲。</Text>
          <Pressable onPress={onConfirm} style={styles.primaryBtn}>
            <Text style={styles.primaryText}>我已滿 18 歲</Text>
          </Pressable>
          <Pressable onPress={onUnder} style={styles.ghostBtn}>
            <Text style={styles.ghostText}>未滿 18 歲</Text>
          </Pressable>
          <Text style={styles.hint}>確認後會記住於此裝置，可在「我的」重新驗證。</Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(5,5,8,0.84)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 24,
    backgroundColor: '#17171f',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 22,
    paddingTop: 26,
    paddingBottom: 20,
    alignItems: 'center',
  },
  badge: {
    width: 58,
    height: 58,
    borderRadius: 16,
    backgroundColor: '#ff3b30',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  badgeText: { color: '#fff', fontSize: 20, fontWeight: '900' },
  title: { color: colors.text, fontSize: 20, fontWeight: '900', marginBottom: 8 },
  text: { color: colors.muted, fontSize: 13, lineHeight: 21, textAlign: 'center', marginBottom: 18 },
  primaryBtn: {
    width: '100%',
    paddingVertical: 13,
    borderRadius: 999,
    backgroundColor: colors.acc,
    alignItems: 'center',
    marginBottom: 9,
  },
  primaryText: { color: colors.white, fontSize: 14, fontWeight: '800' },
  ghostBtn: {
    width: '100%',
    paddingVertical: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
  },
  ghostText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  hint: { color: colors.muted2, fontSize: 10, marginTop: 14, textAlign: 'center' },
});
