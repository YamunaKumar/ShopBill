import { useFonts } from "expo-font";
import { ICON_FONT_FAMILY } from "./ShopbillIcon";

// Call once near the top of your app. Returns true when the icon font is ready.
export default function useShopbillIcons() {
  const [loaded] = useFonts({
    [ICON_FONT_FAMILY]: require("../assets/fonts/shopbill-icons.ttf"),
  });
  return loaded;
}
