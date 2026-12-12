import React from 'react';
import { View } from 'react-native';
import PurchaseScreen from './PurchaseScreen';
import { s } from '../ui';

// Menu "Invoices" -> "Supplier invoices" (Yamuna, 2026-12-13): its own page. At the top "New supplier invoice" and
// "Import" (PDF); below, the saved supplier invoices (owner). Staff see only "New supplier invoice".
export default function SupplierInvoicesScreen() {
  return (
    <View style={s.screen}>
      <PurchaseScreen />
    </View>
  );
}
