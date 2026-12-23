import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { defaultTokens } from '@church-connect/design-system';
import { useMobileContext } from '../../src/mobile-context';

export default function ConnectScreen() {
  const { site, tenantSlug, api } = useMobileContext();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  async function submitPrayer() {
    setStatus(null);
    try {
      const res = await api.submitPublicPrayer(tenantSlug, {
        title,
        body,
        visibility: 'prayer_team',
        isAnonymous: false,
      });
      setStatus(res.message);
      setTitle('');
      setBody('');
    } catch (err) {
      setStatus((err as Error).message);
    }
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.title}>Upcoming Events</Text>
        {site?.events.length ? (
          site.events.map((ev) => (
            <View key={ev.id} style={styles.row}>
              <Text style={styles.rowTitle}>{ev.title}</Text>
              <Text style={styles.body}>{new Date(ev.startsAt).toLocaleString()}</Text>
            </View>
          ))
        ) : (
          <Text style={styles.body}>No published events yet.</Text>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>Submit Prayer Request</Text>
        <TextInput style={styles.input} placeholder="Prayer subject" value={title} onChangeText={setTitle} />
        <TextInput
          style={[styles.input, styles.multiline]}
          placeholder="How can we pray with you?"
          multiline
          value={body}
          onChangeText={setBody}
        />
        <Pressable style={styles.button} onPress={() => void submitPrayer()}>
          <Text style={styles.buttonText}>Send Request</Text>
        </Pressable>
        {status && <Text style={styles.status}>{status}</Text>}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: defaultTokens.colors.canvas },
  content: { padding: 16, gap: 14 },
  card: { backgroundColor: '#ffffff', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: defaultTokens.colors.border, gap: 10 },
  title: { color: defaultTokens.colors.primary, fontSize: 17, fontWeight: '700' },
  row: { paddingTop: 6, borderTopWidth: 1, borderTopColor: defaultTokens.colors.surfaceMuted },
  rowTitle: { color: defaultTokens.colors.text, fontWeight: '600', fontSize: 14 },
  body: { color: defaultTokens.colors.textMuted, fontSize: 13, lineHeight: 19 },
  input: { borderWidth: 1, borderColor: defaultTokens.colors.border, borderRadius: 8, padding: 10, fontSize: 14 },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  button: { backgroundColor: defaultTokens.colors.primary, padding: 12, borderRadius: 8, alignItems: 'center' },
  buttonText: { color: '#ffffff', fontWeight: '700', fontSize: 14 },
  status: { color: defaultTokens.colors.success, fontSize: 13 },
});
