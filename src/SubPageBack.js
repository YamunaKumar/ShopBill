// "‹ Back" at the top left of every sub page (Yamuna, 2026-12-15). BackButton: the one look, used by App.js for the
// pages with their own route. useSubPageBack: a page drawn inside a screen (e.g. a supplier invoice opened from the
// list, the Stock add form) swaps the ☰ in the header for "‹ Back" while it is open; the phone's back button does the same.
import React, { useLayoutEffect, useEffect, useRef } from 'react';
import { BackHandler, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { MenuButton } from './Menu';
import { C } from './ui';

export const BackButton = ({ onPress }) => (
  <TouchableOpacity onPress={onPress} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8}
    style={{ paddingHorizontal: 14, paddingVertical: 8, flexDirection: 'row', alignItems: 'center' }}>
    {/* a drawn ‹ (two sides of a turned square): sits exactly in the middle of the "Back" line */}
    <View style={{ width: 12, height: 18, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 10, height: 10, borderLeftWidth: 2.5, borderBottomWidth: 2.5, borderColor: C.btn, transform: [{ translateX: 2 }, { rotate: '45deg' }] }} />
    </View>
    <Text style={{ color: C.btn, fontSize: 16, fontWeight: '700', marginLeft: 5 }}>Back</Text>
  </TouchableOpacity>
);

export function useSubPageBack(active, onBack) {
  const navigation = useNavigation();
  const route = useRoute();
  const back = useRef(onBack);
  back.current = onBack;
  useLayoutEffect(() => {
    navigation.setOptions({
      headerLeft: active
        ? () => <BackButton onPress={() => back.current()} />
        : () => <MenuButton navigation={navigation} current={route.name} />,
    });
  }, [active, navigation, route.name]);
  useEffect(() => {
    if (!active) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back.current(); return true; });
    return () => sub.remove();
  }, [active]);
}
