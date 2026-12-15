import React from 'react';
import { Text } from 'react-native';

// Font icons for Home and the menu (Yamuna's design "shopbill-home-menu", 2026-12-13).
// The font is Bootstrap Icons (MIT), cut down to the icons below:
//   phone app: android/app/src/main/assets/fonts/ShopBillIcons.ttf (Android takes the family name from the file name)
//   web: web/public/fonts/ShopBillIcons.ttf, loaded by @font-face in web/index.html
// To add an icon, make the font again with its name included (Bootstrap Icons names) and add its code here.
const CODES = {
  'grid-1x2': 0xf3f4, receipt: 0xf50f, box: 0xf1c8, 'arrow-left-right': 0xf12b, 'file-earmark-text': 0xf38b,
  people: 0xf4d0, shop: 0xf543, truck: 0xf5ea, 'bar-chart-line': 0xf17c, gear: 0xf3e5, 'question-circle': 0xf505,
  'box-arrow-right': 0xf1c3, list: 0xf479, x: 0xf62a, plus: 0xf4fe, 'arrow-up-right': 0xf144, 'arrow-down-left': 0xf11e,
  'arrow-right': 0xf138, 'chevron-right': 0xf285, 'chevron-down': 0xf282, stars: 0xf589, phone: 0xf4e7, tv: 0xf5ed,
  headphones: 0xf413, 'journal-text': 0xf444, bell: 0xf18a, 'cloud-arrow-up': 0xf297,
  // New bill (design "shopbill-billing", 2026-12-13)
  cash: 0xf247, check: 0xf26e, 'cash-coin': 0xf632, 'credit-card': 0xf2dc, lock: 0xf47b, 'box-seam': 0xf1c7, 'upc-scan': 0xf601,
  'shield-check': 0xf52f, person: 0xf4e1, wallet2: 0xf615, pencil: 0xf4cb, search: 0xf52a,
};

// center: the icon in a box exactly its size (each glyph sits in the middle of its 1 em square, and the font's
// line is exactly 1 em), so it is in the exact middle of a round badge or button (2026-12-15).
export default function FontIcon({ name, size = 20, color = '#122927', style, center }) {
  const box = center ? { width: size, height: size, lineHeight: size, textAlignVertical: 'center' } : { lineHeight: size * 1.15 };
  return (
    <Text accessible={false} importantForAccessibility="no" allowFontScaling={false}
      style={[{ fontFamily: 'ShopBillIcons', fontSize: size, color, includeFontPadding: false, textAlign: 'center' }, box, style]}>
      {String.fromCharCode(CODES[name] || 0x20)}
    </Text>
  );
}
