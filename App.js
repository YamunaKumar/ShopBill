import React, { useEffect, useState } from 'react';
import { StatusBar } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { activeShop } from './src/db';
import { C } from './src/ui';
import { MenuButton } from './src/Menu';
import HomeScreen from './src/screens/HomeScreen';
import BillingScreen from './src/screens/BillingScreen';
import InventoryScreen from './src/screens/InventoryScreen';
import CustomersScreen from './src/screens/CustomersScreen';
import InvoicesScreen from './src/screens/InvoicesScreen';
import ShopScreen from './src/screens/ShopScreen';

// Bottom-tab navigator with the tab bar hidden: screens are reached from the
// hamburger menu (top left) or the Home page shortcuts. No extra native deps.
const Tab = createBottomTabNavigator();

export default function App() {
  const [start, setStart] = useState(null);
  useEffect(() => { activeShop().then(sh => setStart(sh && sh.gstin ? 'Home' : 'Shop')); }, []); // no GSTIN yet: open Shop setup
  if (!start) return null;
  return (
    <NavigationContainer>
      <StatusBar barStyle="dark-content" backgroundColor="#F1F3F2" />
      <Tab.Navigator initialRouteName={start} backBehavior="history"
        screenOptions={({ navigation, route }) => ({
          tabBarStyle: { display: 'none' },
          headerStyle: { backgroundColor: C.bg },
          headerTitleStyle: { color: C.ink },
          headerLeft: () => <MenuButton navigation={navigation} current={route.name} currentType={route.params?.type} />,
        })}>
        <Tab.Screen name="Home" component={HomeScreen} options={{ title: 'ShopBill' }} />
        <Tab.Screen name="Bill" component={BillingScreen} options={{ title: 'New bill' }} />
        <Tab.Screen name="Stock" component={InventoryScreen} />
        <Tab.Screen name="Buyers" component={CustomersScreen} />
        <Tab.Screen name="Invoices" component={InvoicesScreen} />
        <Tab.Screen name="Shop" component={ShopScreen} />
      </Tab.Navigator>
    </NavigationContainer>
  );
}
