import React from 'react';
import { Text, View } from 'react-native';

// Small action icons drawn with views (no icon font needed). Colours follow CLAUDE.md section 11.
const DARK = '#0E5A3C', BTN = '#0A8F78';

// A page with text lines (invoice cards)
export const DocIcon = ({ color = DARK, size = 22 }) => (
  <View style={{ width: size * 0.8, height: size, borderWidth: 2, borderColor: color, borderRadius: 3, padding: 3, justifyContent: 'space-around' }}>
    {[1, 0.8, 1, 0.6].map((w, i) => <View key={i} style={{ height: 2, width: `${w * 100}%`, backgroundColor: color }} />)}
  </View>
);

// A page marked PDF
export const PdfIcon = ({ color = BTN }) => (
  <View style={{ width: 24, height: 28, borderWidth: 2, borderColor: color, borderRadius: 3, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 2 }}>
    <Text style={{ fontSize: 8, fontWeight: '900', color, letterSpacing: -0.3 }}>PDF</Text>
  </View>
);

// Three joined dots (share)
export const ShareIcon = ({ color = BTN }) => {
  const dot = (top, left) => ({ position: 'absolute', top, left, width: 8, height: 8, borderRadius: 4, backgroundColor: color });
  const line = (top, deg) => ({ position: 'absolute', top, left: 5, width: 14, height: 2, backgroundColor: color, transform: [{ rotate: `${deg}deg` }] });
  return (
    <View style={{ width: 24, height: 24 }}>
      <View style={line(7, -30)} />
      <View style={line(15, 30)} />
      <View style={dot(0, 15)} />
      <View style={dot(8, 1)} />
      <View style={dot(16, 15)} />
    </View>
  );
};

// An arrow down onto a line (download)
export const DownloadIcon = ({ color = BTN }) => (
  <View style={{ width: 24, height: 24, alignItems: 'center' }}>
    <View style={{ width: 2.5, height: 13, backgroundColor: color }} />
    <View style={{ width: 9, height: 9, borderRightWidth: 2.5, borderBottomWidth: 2.5, borderColor: color, transform: [{ rotate: '45deg' }], marginTop: -9 }} />
    <View style={{ position: 'absolute', bottom: 1, width: 20, height: 2.5, backgroundColor: color }} />
  </View>
);
