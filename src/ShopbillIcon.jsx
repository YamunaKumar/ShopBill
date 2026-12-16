import React from "react";
import { Text } from "react-native";
import { glyphs } from "./glyphs";

export const ICON_FONT_FAMILY = "shopbill-icons";

// <ShopbillIcon name="trash3" size={18} color="#b42318" />
export default function ShopbillIcon({ name, size = 18, color = "#10231f", style }) {
  return (
    <Text
      accessible={false}
      aria-hidden
      allowFontScaling={false}
      style={[{ fontFamily: ICON_FONT_FAMILY, fontSize: size, lineHeight: size + 2, color }, style]}
    >
      {glyphs[name] || ""}
    </Text>
  );
}
