import React, {useEffect, useState} from 'react';
import {StatusBar, StyleSheet, Text, TouchableOpacity} from 'react-native';
import {NavigationContainer} from '@react-navigation/native';
import {createBottomTabNavigator} from '@react-navigation/bottom-tabs';
import {activeShop} from './src/db';
import {C} from './src/ui';
import BillingScreen from './src/screens/BillingScreen';
import InventoryScreen from './src/screens/InventoryScreen';
import CustomersScreen from './src/screens/CustomersScreen';
import InvoicesScreen from './src/screens/InvoicesScreen';
import ShopScreen from './src/screens/ShopScreen';
import ProductsScreen from './src/screens/ProductsScreen';
import PurchaseDetailScreen from './src/screens/PurchaseDetailScreen';
import ProductDetailScreen from './src/screens/ProductDetailScreen';
import HomeScreen from './src/screens/HomeScreen';
import {MenuButton} from './src/Menu';

const Tab = createBottomTabNavigator();

// Header options live outside App so React does not see a "new" header
// component on every render (react/no-unstable-nested-components).
const screenOptions = ({navigation, route}) => ({
  tabBarStyle: {display: 'none'}, // navigation is the menu (top left) and the Home page
  headerStyle: {backgroundColor: C.bg},
  headerTitleStyle: {color: C.ink},
  headerLeft: () => <MenuButton navigation={navigation} current={route.name} />,
});

const BackToInvoices = ({navigation}) => (
  <TouchableOpacity
    onPress={() => navigation.navigate('Invoices')}
    style={st.back}>
    <Text style={st.backText}>{'‹ Back'}</Text>
  </TouchableOpacity>
);

const purchaseDetailOptions = ({navigation}) => ({
  title: 'Supplier invoice',
  headerLeft: () => <BackToInvoices navigation={navigation} />,
});

const BackToProducts = ({navigation}) => (
  <TouchableOpacity
    onPress={() => navigation.navigate('Products')}
    style={st.back}>
    <Text style={st.backText}>{'‹ Back'}</Text>
  </TouchableOpacity>
);

const productDetailOptions = ({navigation}) => ({
  title: 'Product',
  headerLeft: () => <BackToProducts navigation={navigation} />,
});

export default function App() {
  const [start, setStart] = useState(null);
  // First run (no shop or no GSTIN yet) opens Shop setup.
  useEffect(() => {
    activeShop().then(sh => setStart(sh && sh.gstin ? 'Home' : 'Shop'));
  }, []);
  if (!start) {
    return null;
  }
  return (
    <NavigationContainer>
      <StatusBar barStyle="dark-content" backgroundColor="#F1F3F2" />
      <Tab.Navigator
        initialRouteName={start}
        backBehavior="initialRoute"
        screenOptions={screenOptions}>
        <Tab.Screen
          name="Home"
          component={HomeScreen}
          options={{title: 'ShopBill'}}
        />
        <Tab.Screen
          name="Bill"
          component={BillingScreen}
          options={{title: 'New bill'}}
        />
        <Tab.Screen name="Stock" component={InventoryScreen} />
        <Tab.Screen name="Products" component={ProductsScreen} />
        <Tab.Screen name="Buyers" component={CustomersScreen} />
        <Tab.Screen name="Invoices" component={InvoicesScreen} />
        <Tab.Screen name="Shop" component={ShopScreen} />
        <Tab.Screen
          name="PurchaseDetail"
          component={PurchaseDetailScreen}
          options={purchaseDetailOptions}
        />
        <Tab.Screen
          name="ProductDetail"
          component={ProductDetailScreen}
          options={productDetailOptions}
        />
      </Tab.Navigator>
    </NavigationContainer>
  );
}

const st = StyleSheet.create({
  back: {paddingHorizontal: 16, paddingVertical: 10},
  backText: {color: C.main, fontSize: 16, fontWeight: '600'},
});
