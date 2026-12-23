import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { defaultTokens } from '@church-connect/design-system';
import { useMobileContext } from '../../src/mobile-context';

export default function WordScreen() {
  const { tenantSlug, api, site } = useMobileContext();
  const primary = site?.branding.primaryColor ?? defaultTokens.colors.primary;
  const [query, setQuery] = useState('');
  const [sermons, setSermons] = useState<Array<Record<string, unknown>>>([]);
  const [plans, setPlans] = useState<Array<Record<string, unknown>>>([]);

  const loadWord = useCallback(
    async (search?: string) => {
      try {
        const [s, p] = await Promise.all([
          api.getPublicSermons(tenantSlug, search),
          api.getPublicReadingPlans(tenantSlug),
        ]);
        setSermons(s);
        setPlans(p);
      } catch {
        setSermons([]);
        setPlans([]);
      }
    },
    [api, tenantSlug],
  );

  useEffect(() => {
    void loadWord();
  }, [loadWord]);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={[styles.title, { color: primary }]}>Sermons</Text>
        <View style={styles.searchRow}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="Search sermons or scripture..."
            value={query}
            onChangeText={setQuery}
          />
          <Pressable style={[styles.button, { backgroundColor: primary }]} onPress={() => void loadWord(query)}>
            <Text style={styles.buttonText}>Search</Text>
          </Pressable>
        </View>
        {sermons.length ? (
          sermons.map((s) => (
            <View key={String(s.id)} style={styles.item}>
              <Text style={styles.itemTitle}>{String(s.title)}</Text>
              {s.scripture_reference ? <Text style={styles.body}>{String(s.scripture_reference)}</Text> : null}
              {s.speaker_name ? <Text style={styles.meta}>{String(s.speaker_name)}</Text> : null}
            </View>
          ))
        ) : (
          <Text style={styles.body}>No published sermons match your search yet.</Text>
        )}
      </View>

      <View style={styles.card}>
        <Text style={[styles.title, { color: primary }]}>Reading Plans</Text>
        {plans.length ? (
          plans.map((p) => (
            <View key={String(p.id)} style={styles.item}>
              <Text style={styles.itemTitle}>{String(p.title)}</Text>
              <Text style={styles.meta}>{String(p.duration_days)} days · {String(p.source)}</Text>
            </View>
          ))
        ) : (
          <Text style={styles.body}>Reading plans configured by your church will appear here.</Text>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: defaultTokens.colors.canvas },
  content: { padding: 16, gap: 14 },
  card: { backgroundColor: '#ffffff', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: defaultTokens.colors.border, gap: 10 },
  title: { fontSize: 17, fontWeight: '700' },
  searchRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: { borderWidth: 1, borderColor: defaultTokens.colors.border, borderRadius: 8, padding: 9, fontSize: 14 },
  button: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8 },
  buttonText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
  item: { paddingTop: 8, borderTopWidth: 1, borderTopColor: defaultTokens.colors.surfaceMuted },
  itemTitle: { color: defaultTokens.colors.text, fontWeight: '600', fontSize: 14 },
  body: { color: defaultTokens.colors.textMuted, fontSize: 13, marginTop: 2, lineHeight: 19 },
  meta: { color: defaultTokens.colors.textMuted, fontSize: 12, marginTop: 2 },
});
