import React, { useEffect, useState } from 'react';
import { StatusBar } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { activeShop } from './src/db';
import { C } from './src/ui';
import BillingScreen from './src/screens/BillingScreen';
import InventoryScreen from './src/screens/InventoryScreen';
import CustomersScreen from './src/screens/CustomersScreen';
import InvoicesScreen from './src/screens/InvoicesScreen';
import ShopScreen from './src/screens/ShopScreen';

const Tab = createBottomTabNavigator();

export default function App() {
  const [start, setStart] = useState(null);
  useEffect(() => { activeShop().then(sh => setStart(sh.gstin ? 'Bill' : 'Shop')); }, []); // first run opens Shop setup
  if (!start) return null;
  return (
    <NavigationContainer>
      <StatusBar barStyle="dark-content" backgroundColor="#F1F3F2" />
      <Tab.Navigator initialRouteName={start}
        screenOptions={{ tabBarActiveTintColor: C.main, headerStyle: { backgroundColor: C.bg }, headerTitleStyle: { color: C.ink } }}>
        <Tab.Screen name="Bill" component={BillingScreen} />
        <Tab.Screen name="Stock" component={InventoryScreen} />
        <Tab.Screen name="Buyers" component={CustomersScreen} />
        <Tab.Screen name="Invoices" component={InvoicesScreen} />
        <Tab.Screen name="Shop" component={ShopScreen} />
      </Tab.Navigator>
    </NavigationContainer>
  );
}
