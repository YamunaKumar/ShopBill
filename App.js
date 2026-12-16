import React, {useEffect, useState} from 'react';
import {Alert, Modal, StatusBar, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions} from 'react-native';
import {NavigationContainer} from '@react-navigation/native';
import {createBottomTabNavigator} from '@react-navigation/bottom-tabs';
import {activeShop, allShops} from './src/db';
import {C} from './src/ui';
import BillingScreen from './src/screens/BillingScreen';
import InventoryScreen from './src/screens/InventoryScreen';
import CustomersScreen from './src/screens/CustomersScreen';
import InvoicesScreen from './src/screens/InvoicesScreen';
import SupplierInvoicesScreen from './src/screens/SupplierInvoicesScreen';
import ShopScreen from './src/screens/ShopScreen';
import ProductsScreen from './src/screens/ProductsScreen';
import PurchaseDetailScreen from './src/screens/PurchaseDetailScreen';
import ProductDetailScreen from './src/screens/ProductDetailScreen';
import HomeScreen from './src/screens/HomeScreen';
import InvoiceDetailScreen from './src/screens/InvoiceDetailScreen';
import InvoicePdfScreen from './src/screens/InvoicePdfScreen';
import TransfersScreen from './src/screens/TransfersScreen';
import NewTransferScreen from './src/screens/NewTransferScreen';
import TransferDetailScreen from './src/screens/TransferDetailScreen';
import {DownloadIcon, PdfIcon, ShareIcon} from './src/Icons';
import {downloadInvoicePdf, printInvoice, shareInvoicePdf} from './src/invoice';
import {Brand, MenuButton} from './src/Menu';
import {hasSession, isStaff, onSignedOut, restoreMember, signOut, startAutoSync, syncNow} from './src/sync';
import CloudScreen from './src/screens/CloudScreen';
import LoginScreen from './src/screens/LoginScreen';
import GstSetupScreen from './src/screens/GstSetupScreen';
import ReportsScreen from './src/screens/ReportsScreen';
import {BackButton} from './src/SubPageBack';
import ActivityLogScreen from './src/screens/ActivityLogScreen';
import {AppDialogHost, installAppDialog} from './src/AppDialog';

// every Alert.alert = the app's own centred dialog (Stock look, 2026-12-16)
installAppDialog();

const Tab = createBottomTabNavigator();

// Header options live outside App so React does not see a "new" header
// component on every render (react/no-unstable-nested-components).
const screenOptions = ({navigation, route}) => ({
  tabBarStyle: {display: 'none'}, // navigation is the menu (top left) and the Home page
  headerStyle: {backgroundColor: '#E2F1EB'}, // the header colour of the UI scheme (CLAUDE.md section 11)
  headerTitleStyle: {color: C.ink},
  headerLeft: () => <MenuButton navigation={navigation} current={route.name} />,
});

// every sub page: the same "‹ Back" at the top left (src/SubPageBack.js, 2026-12-15)
const BackToInvoices = ({navigation}) => <BackButton onPress={() => navigation.navigate('SupplierInvoices')} />;

const purchaseDetailOptions = ({navigation, route}) => ({
  ...billOptions({navigation, route}),
  headerTitle: () => <WorkTitle name="Supplier Invoice" label="Purchase Workspace" />,
  headerLeft: () => <BackToInvoices navigation={navigation} />,
});

const BackToProducts = ({navigation}) => <BackButton onPress={() => navigation.navigate('Products')} />;

// Customer invoice details and its PDF view: a back arrow, the invoice number, and the actions at the right
const BackArrow = ({onPress}) => <BackButton onPress={onPress} />;
const fail = e => Alert.alert('Invoice PDF', String((e && e.message) || e));
const share = id => shareInvoicePdf(id).catch(fail);

// ⋮ on the invoice details: Print (A4 printer)
const MoreMenu = ({id}) => {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <TouchableOpacity onPress={() => setOpen(true)} accessibilityLabel="More options" style={st.act}>
        {[0, 1, 2].map(i => <View key={i} style={st.dot} />)}
      </TouchableOpacity>
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity activeOpacity={1} onPress={() => setOpen(false)} style={st.menuBack}>
          <View style={st.menu}>
            <TouchableOpacity
              onPress={() => { setOpen(false); printInvoice(id).catch(fail); }}
              style={st.menuItem}>
              <Text style={st.menuText}>Print invoice</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const InvoiceActions = ({navigation, route}) => (
  <View style={st.actions}>
    <TouchableOpacity onPress={() => navigation.navigate('InvoicePdf', route.params)} accessibilityLabel="Open PDF" style={st.act}>
      <PdfIcon />
    </TouchableOpacity>
    <TouchableOpacity onPress={() => share(route.params?.id)} accessibilityLabel="Share invoice" style={st.act}>
      <ShareIcon />
    </TouchableOpacity>
    <MoreMenu id={route.params?.id} />
  </View>
);
const invoiceDetailOptions = ({navigation, route}) => ({
  ...billOptions({navigation, route}),
  headerTitle: () => <WorkTitle name="Invoice" label="Sales Workspace" />,
  headerLeft: () => <BackArrow onPress={() => navigation.navigate('Invoices')} />,
  headerRight: () => <InvoiceActions navigation={navigation} route={route} />,
});

const PdfActions = ({route}) => (
  <View style={st.actions}>
    <TouchableOpacity
      onPress={() => downloadInvoicePdf(route.params?.id).then(ok => ok && Alert.alert('Download', 'Invoice PDF saved.')).catch(fail)}
      accessibilityLabel="Download PDF" style={st.act}>
      <DownloadIcon />
    </TouchableOpacity>
    <TouchableOpacity onPress={() => share(route.params?.id)} accessibilityLabel="Share PDF" style={st.act}>
      <ShareIcon />
    </TouchableOpacity>
  </View>
);
const invoicePdfOptions = ({navigation, route}) => ({
  ...billOptions({navigation, route}),
  headerTitle: () => <WorkTitle name="Invoice PDF" label="Sales Workspace" />,
  headerLeft: () => <BackArrow onPress={() => navigation.navigate('InvoiceDetail', route.params)} />,
  headerRight: () => <PdfActions route={route} />,
});

// Home draws its own top bar and, on a computer, the menu as a sidebar (Yamuna's design, 2026-12-13; HomeScreen.js)
const homeOptions = {headerShown: false};
// New bill (Yamuna's billing design, 2026-12-13): white top bar, ☰, "ShopBill." | "Billing workspace"
// the white top bar title: "ShopBill." | "<page> Workspace" (Billing, and Stock since 2026-12-16)
const WorkTitle = ({label, name}) => {
  const {width} = useWindowDimensions();
  return (
    <View style={st.billTitle}>
      <Brand size={width < 600 ? 23 : 25} text={name} />
      {width >= 600 && <View style={st.billDivider} />}
      {width >= 600 && <Text style={st.billWork}>{label}</Text>}
    </View>
  );
};
const BillTitle = () => <WorkTitle label="Billing Workspace" />;
const StockTitle = () => <WorkTitle name="Stock" label="Inventory Workspace" />;
const billOptions = ({navigation, route}) => ({
  headerStyle: {backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#D8E4E1'},
  headerShadowVisible: false,
  headerTitleAlign: 'left',
  headerTitle: BillTitle,
  headerLeft: () => <MenuButton navigation={navigation} current={route.name} color="#0A262C" />,
});
const logOptions = ({navigation}) => ({
  title: 'Activity Log',
  headerLeft: () => <BackArrow onPress={() => navigation.navigate('Home')} />,
});

// Customers, Customer / Supplier invoices, Reports (2026-12-16): the same white top bar, "<Page>." | "<Area> Workspace"
const workOptions = (name, label) => ({navigation, route}) => ({...billOptions({navigation, route}), headerTitle: () => <WorkTitle name={name} label={label} />});
const buyersOptions = workOptions('Customers', 'Sales Workspace');
const invoicesOptions = workOptions('Customer Invoices', 'Sales Workspace');
const supplierOptions = workOptions('Supplier Invoices', 'Purchase Workspace');
const reportsOptions = workOptions('Reports', 'Insights Workspace');
const shopOptions = workOptions('Shop', 'Business Workspace');
const settingsOptions = workOptions('Settings', 'Account Workspace');
// Stock (design 2026-12-16): the same white top bar as Billing, "Inventory Workspace"; the page has its own Add item button
// while the add / edit form is open InventoryScreen sets route.params.formTitle ("Add New Stock" / "Edit Item")
const stockOptions = ({navigation, route}) => ({...billOptions({navigation, route}),
  headerTitle: route.params?.formTitle ? () => <WorkTitle name={route.params.formTitle} label="Inventory Workspace" /> : StockTitle});

// Stock transfer (design 2026-12-16): the white top bar "ShopBill." | "Stock Transfer"; the new-transfer form and
// one transfer's details have "‹ Back" to the history
const TransferTitle = () => <WorkTitle name="Stock Transfer" label="Inventory Workspace" />;
const transferOptions = ({navigation, route}) => ({...billOptions({navigation, route}), headerTitle: TransferTitle});
const newTransferOptions = ({navigation, route}) => ({
  ...billOptions({navigation, route}),
  headerTitle: TransferTitle,
  headerLeft: () => <BackArrow onPress={() => navigation.navigate('Transfers')} />,
});
const transferDetailOptions = newTransferOptions;

const productDetailOptions = ({navigation}) => ({
  title: 'Product',
  headerLeft: () => <BackToProducts navigation={navigation} />,
});

// After login: a shop with a GSTIN on this device (own or from the cloud) -> the app, else the GSTIN set-up.
// Staff never set up a shop: theirs comes from the owner's account; if it has not arrived -> 'staffwait'.
const stageAfterLogin = async () => {
  await restoreMember();
  if ((await allShops()).some(x => x.gstin)) return 'app';
  return isStaff() ? 'staffwait' : 'gst';
};

// Staff signed in, but the owner's shop data is not on this device yet (no internet, or not added as staff)
function StaffWait({onDone}) {
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    try { await syncNow(); onDone(await stageAfterLogin()); } finally { setBusy(false); }
  };
  return (
    <View style={st.waitPage}>
      <View style={st.waitCard}>
        <Text style={st.waitTitle}>Your Shop Has Not Arrived Yet</Text>
        <Text style={st.waitText}>
          You are signed in as staff, but your shop's details have not come down from the cloud. Check the internet and tap Try again.
          If it still does not come, ask the owner to check that your e-mail or mobile was added under Cloud sync, Owners and staff.
        </Text>
        <TouchableOpacity onPress={retry} disabled={busy} style={st.waitBtn}>
          <Text style={st.waitBtnT}>{busy ? 'Checking...' : 'Try again'}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => signOut()} style={{marginTop: 14, alignSelf: 'center'}}>
          <Text style={{color: C.warn, fontWeight: '700'}}>Log out</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

// the dialog host sits above every stage (login, GST set-up, the app)
export default function App() {
  return (
    <>
      <AppMain />
      <AppDialogHost />
    </>
  );
}

function AppMain() {
  // login (mobile OTP) -> gst (first time: shop GSTIN) -> app (opens on Home)
  const [stage, setStage] = useState(null);
  useEffect(() => {
    (async () => {
      await activeShop().catch(() => {});
      const signed = await hasSession().catch(() => false); // a saved login works offline too
      setStage(signed ? await stageAfterLogin() : 'login');
      startAutoSync(); // syncs only while signed in
    })();
    return onSignedOut(() => setStage('login'));
  }, []);
  if (!stage) {
    return null;
  }
  if (stage === 'login') {
    return <LoginScreen onDone={() => stageAfterLogin().then(setStage)} />;
  }
  if (stage === 'staffwait') {
    return <StaffWait onDone={setStage} />;
  }
  if (stage === 'gst') {
    return <GstSetupScreen onDone={() => setStage('app')} onSignedOut={() => setStage('login')} />;
  }
  return (
    <NavigationContainer>
      <StatusBar barStyle="dark-content" backgroundColor="#F1F3F2" />
      <Tab.Navigator
        initialRouteName="Home"
        backBehavior="initialRoute"
        screenOptions={screenOptions}>
        <Tab.Screen
          name="Home"
          component={HomeScreen}
          options={homeOptions}
        />
        <Tab.Screen
          name="Bill"
          component={BillingScreen}
          options={billOptions}
        />
        <Tab.Screen
          name="Stock"
          component={InventoryScreen}
          options={stockOptions}
        />
        <Tab.Screen
          name="Transfers"
          component={TransfersScreen}
          options={transferOptions}
        />
        <Tab.Screen
          name="NewTransfer"
          component={NewTransferScreen}
          options={newTransferOptions}
        />
        <Tab.Screen
          name="TransferDetail"
          component={TransferDetailScreen}
          options={transferDetailOptions}
        />
        <Tab.Screen name="Products" component={ProductsScreen} />
        <Tab.Screen name="Buyers" component={CustomersScreen} options={buyersOptions} />
        <Tab.Screen name="Invoices" component={InvoicesScreen} options={invoicesOptions} />
        <Tab.Screen name="SupplierInvoices" component={SupplierInvoicesScreen} options={supplierOptions} />
        <Tab.Screen name="Shop" component={ShopScreen} options={shopOptions} />
        <Tab.Screen name="Reports" component={ReportsScreen} options={reportsOptions} />
        <Tab.Screen name="ActivityLog" component={ActivityLogScreen} options={logOptions} />
        <Tab.Screen
          name="Cloud"
          component={CloudScreen}
          options={settingsOptions}
        />
        <Tab.Screen
          name="PurchaseDetail"
          component={PurchaseDetailScreen}
          options={purchaseDetailOptions}
        />
        <Tab.Screen
          name="InvoiceDetail"
          component={InvoiceDetailScreen}
          options={invoiceDetailOptions}
        />
        <Tab.Screen
          name="InvoicePdf"
          component={InvoicePdfScreen}
          options={invoicePdfOptions}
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
  billTitle: {flexDirection: 'row', alignItems: 'center'},
  billDivider: {width: 1, height: 25, backgroundColor: '#D8E4E1', marginHorizontal: 18},
  billWork: {color: '#5B6D6E', fontSize: 13},
  waitPage: {flex: 1, backgroundColor: C.bg, justifyContent: 'center', alignItems: 'center', padding: 16},
  waitCard: {width: '100%', maxWidth: 420, backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 18},
  waitTitle: {fontSize: 18, fontWeight: '800', color: '#14213D', marginBottom: 8},
  waitText: {color: C.mute, fontSize: 14, lineHeight: 20},
  waitBtn: {backgroundColor: C.btn, borderRadius: 8, paddingVertical: 12, alignItems: 'center', marginTop: 16},
  waitBtnT: {color: '#fff', fontWeight: '700', fontSize: 16},
  back: {paddingHorizontal: 16, paddingVertical: 10},
  backText: {color: C.main, fontSize: 16, fontWeight: '600'},
  add: {paddingHorizontal: 18, paddingVertical: 4},
  addText: {color: C.btn, fontSize: 32, lineHeight: 36},
  arrow: {color: C.ink, fontSize: 24, lineHeight: 30},
  backWord: {fontSize: 16, fontWeight: '600'},
  actions: {flexDirection: 'row', alignItems: 'center', paddingRight: 6},
  act: {paddingHorizontal: 10, paddingVertical: 6, alignItems: 'center'},
  dot: {width: 5, height: 5, borderRadius: 3, backgroundColor: C.ink, marginVertical: 2},
  menuBack: {flex: 1, backgroundColor: 'rgba(0,0,0,0.15)', alignItems: 'flex-end'},
  menu: {marginTop: 56, marginRight: 10, backgroundColor: '#fff', borderRadius: 8, elevation: 6, minWidth: 180},
  menuItem: {paddingVertical: 14, paddingHorizontal: 18},
  menuText: {fontSize: 16, color: C.ink},
});
