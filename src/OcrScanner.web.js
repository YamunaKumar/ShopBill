import React from 'react';
import { Modal, Text, View } from 'react-native';
import { Btn, s, C } from './ui';

// PC version: reading the box label with the camera works in the phone app only.
export default function OcrScanner({ visible, onClose }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 12, padding: 18, width: '100%', maxWidth: 440 }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: C.ink, marginBottom: 6 }}>Label scan</Text>
          <Text style={[s.mute, { marginBottom: 12 }]}>Reading the box label with the camera works in the phone app. On the PC, type the details.</Text>
          <Btn title="Close" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}
