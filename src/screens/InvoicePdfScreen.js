import React, { useCallback, useState } from 'react';
import { ActivityIndicator, BackHandler, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { WebView } from 'react-native-webview';
import { invoiceHtml, loadInvoice } from '../invoice';
import { s, C } from '../ui';

// The generated tax invoice, shown in the same A4 format as the PDF (same HTML). Download and Share are in the header (App.js).
export default function InvoicePdfScreen({ route, navigation }) {
  const id = route.params?.id;
  const [page, setPage] = useState(null); // { id, html }

  useFocusEffect(useCallback(() => {
    if (!id) return;
    let live = true;
    loadInvoice(id).then(({ inv, lines, shop, cust }) => {
      // laid out at A4 width (794 px at 96 dpi, as in the PDF) and zoomed to fit the phone
      const html = invoiceHtml(inv, lines, shop, cust).replace('<head>',
        '<head><meta name="viewport" content="width=800, user-scalable=yes"><style>html{background:#EEF2F0}body{padding:12px}.page{background:#fff}</style>');
      if (live) setPage({ id, html });
    });
    // the phone's back button: to the invoice details
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { navigation.navigate('InvoiceDetail', route.params); return true; });
    return () => { live = false; sub.remove(); };
  }, [id, navigation, route.params]));

  if (!page || page.id !== id) {
    return <View style={[s.screen, { justifyContent: 'center' }]}><ActivityIndicator color={C.btn} size="large" /></View>;
  }
  return (
    <WebView originWhitelist={['*']} source={{ html: page.html }} style={{ flex: 1 }}
      scalesPageToFit setBuiltInZoomControls setDisplayZoomControls={false} startInLoadingState
      renderLoading={() => <View style={[s.screen, { justifyContent: 'center' }]}><ActivityIndicator color={C.btn} size="large" /></View>} />
  );
}
