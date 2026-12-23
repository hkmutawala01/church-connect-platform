import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { defaultTokens } from '@church-connect/design-system';
import { useMobileContext } from '../../src/mobile-context';

export default function MemberHomeScreen() {
  const { site, tenantSlug, error } = useMobileContext();
  const primary = site?.branding.primaryColor ?? defaultTokens.colors.primary;
  const accent = site?.branding.accentColor ?? defaultTokens.colors.accent;
  const displayName = site?.branding.displayName ?? 'CHURCH CONNECT';
  const tagline = site?.branding.tagline ?? 'Stay connected with your church family.';

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={[styles.hero, { backgroundColor: primary }]}>
        <Text style={[styles.kicker, { color: accent }]}>{tenantSlug.toUpperCase()}</Text>
        <Text style={styles.title}>{displayName}</Text>
        <Text style={styles.subtitle}>{tagline}</Text>
      </View>
      {error && (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>{error}</Text>
        </View>
      )}
      <View style={styles.card}>
        <Text style={[styles.cardTitle, { color: primary }]}>Service Schedules</Text>
        {site?.services.length ? (
          site.services.map((s) => (
            <Text key={s.id} style={styles.cardBody}>
              {s.name} — {s.startTime}
            </Text>
          ))
        ) : (
          <Text style={styles.cardBody}>Schedules load from your active church tenant once connected to the API.</Text>
        )}
      </View>
      <View style={styles.grid}>
        {['Bible', 'Sermons', 'Events', 'Giving', 'Groups', 'Prayer'].map((label) => (
          <View key={label} style={styles.tile}>
            <Text style={[styles.tileText, { color: primary }]}>{label}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: defaultTokens.colors.canvas },
  content: { padding: 16, gap: 14 },
  hero: { borderRadius: 14, padding: 20 },
  kicker: { fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  title: { color: '#ffffff', fontSize: 26, fontWeight: '700', marginTop: 6 },
  subtitle: { color: 'rgba(255,255,255,0.84)', fontSize: 14, marginTop: 6, lineHeight: 20 },
  notice: { backgroundColor: '#FDF4E3', borderColor: '#F0D7A5', borderWidth: 1, borderRadius: 10, padding: 12 },
  noticeText: { color: '#B47412', fontSize: 13 },
  card: { backgroundColor: '#ffffff', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: defaultTokens.colors.border },
  cardTitle: { fontSize: 16, fontWeight: '700', marginBottom: 4 },
  cardBody: { color: defaultTokens.colors.textMuted, fontSize: 13, marginTop: 4, lineHeight: 19 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '31%', backgroundColor: '#ffffff', borderRadius: 10, paddingVertical: 18, alignItems: 'center', borderWidth: 1, borderColor: defaultTokens.colors.border },
  tileText: { fontWeight: '600', fontSize: 13 },
});
