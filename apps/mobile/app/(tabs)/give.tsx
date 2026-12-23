import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { defaultTokens } from '@church-connect/design-system';
import { useMobileContext } from '../../src/mobile-context';

export default function GiveScreen() {
  const { site } = useMobileContext();
  const primary = site?.branding.primaryColor ?? defaultTokens.colors.primary;
  const mpesaStatus = site?.integrationState.mpesa ?? 'pending_configuration';

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.notice}>
        <Text style={styles.noticeTitle}>M-Pesa Daraja: {mpesaStatus}</Text>
        <Text style={styles.noticeBody}>
          Mobile money STK Push remains disabled until authorized sandbox or production credentials are configured.
          No payment credentials are stored on this device.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={[styles.title, { color: primary }]}>Designated Giving Funds</Text>
        {site?.funds.length ? (
          site.funds.map((f) => (
            <View key={f.id} style={styles.row}>
              <Text style={styles.fundName}>{f.name}</Text>
              <Text style={styles.meta}>
                {f.code} · {f.currency} {f.restricted ? '· Restricted' : ''}
              </Text>
            </View>
          ))
        ) : (
          <Text style={styles.body}>Configured church giving funds will appear here when connected.</Text>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: defaultTokens.colors.canvas },
  content: { padding: 16, gap: 14 },
  notice: { backgroundColor: '#FDF4E3', borderColor: '#F0D7A5', borderWidth: 1, borderRadius: 12, padding: 14 },
  noticeTitle: { color: '#B47412', fontWeight: '700', fontSize: 14 },
  noticeBody: { color: '#7A5212', fontSize: 13, marginTop: 4, lineHeight: 19 },
  card: { backgroundColor: '#ffffff', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: defaultTokens.colors.border, gap: 10 },
  title: { fontSize: 17, fontWeight: '700' },
  row: { paddingTop: 8, borderTopWidth: 1, borderTopColor: defaultTokens.colors.surfaceMuted },
  fundName: { color: defaultTokens.colors.text, fontWeight: '600', fontSize: 15 },
  meta: { color: defaultTokens.colors.textMuted, fontSize: 12, marginTop: 2 },
  body: { color: defaultTokens.colors.textMuted, fontSize: 13, lineHeight: 19 },
});
