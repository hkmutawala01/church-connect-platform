import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { defaultTokens } from '@church-connect/design-system';
import { useMobileContext } from '../../src/mobile-context';

export default function MoreScreen() {
  const { tenantSlug, principal, selectTenantSlug, signIn, signOut, api } = useMobileContext();
  const [slugInput, setSlugInput] = useState(tenantSlug);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [delEmail, setDelEmail] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.title}>Church Selection</Text>
        <Text style={styles.body}>Active church slug: {tenantSlug}</Text>
        <TextInput style={styles.input} value={slugInput} onChangeText={setSlugInput} autoCapitalize="none" />
        <Pressable
          style={styles.button}
          onPress={() => {
            void selectTenantSlug(slugInput).then(() => setMessage(`Switched church environment to ${slugInput}.`));
          }}
        >
          <Text style={styles.buttonText}>Switch Church</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>{principal ? 'Signed In Account' : 'Member Sign In'}</Text>
        {principal ? (
          <>
            <Text style={styles.body}>{principal.email}</Text>
            <Pressable style={styles.outlineButton} onPress={() => void signOut()}>
              <Text style={styles.outlineText}>Sign Out</Text>
            </Pressable>
          </>
        ) : (
          <>
            <TextInput style={styles.input} placeholder="Email" value={email} onChangeText={setEmail} autoCapitalize="none" />
            <TextInput style={styles.input} placeholder="Password" value={password} onChangeText={setPassword} secureTextEntry />
            <Pressable
              style={styles.button}
              onPress={() => {
                void signIn(email, password)
                  .then(() => setMessage('Signed in securely.'))
                  .catch((err) => setMessage((err as Error).message));
              }}
            >
              <Text style={styles.buttonText}>Sign In</Text>
            </Pressable>
          </>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>In-App Account Deletion Request</Text>
        <Text style={styles.body}>Submit a verified request to remove your account and eligible personal data.</Text>
        <TextInput style={styles.input} placeholder="Registered email" value={delEmail} onChangeText={setDelEmail} autoCapitalize="none" />
        <Pressable
          style={styles.dangerButton}
          onPress={() => {
            void api
              .submitAccountDeletionRequest(tenantSlug, { email: delEmail, confirmDeletion: true })
              .then((res) => setMessage(`Deletion request logged: ${res.id}`))
              .catch((err) => setMessage((err as Error).message));
          }}
        >
          <Text style={styles.buttonText}>Request Deletion</Text>
        </Pressable>
      </View>

      {message && <Text style={styles.notice}>{message}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: defaultTokens.colors.canvas },
  content: { padding: 16, gap: 14 },
  card: { backgroundColor: '#ffffff', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: defaultTokens.colors.border, gap: 10 },
  title: { color: defaultTokens.colors.primary, fontSize: 16, fontWeight: '700' },
  body: { color: defaultTokens.colors.textMuted, fontSize: 13, lineHeight: 19 },
  input: { borderWidth: 1, borderColor: defaultTokens.colors.border, borderRadius: 8, padding: 10, fontSize: 14 },
  button: { backgroundColor: defaultTokens.colors.primary, padding: 12, borderRadius: 8, alignItems: 'center' },
  dangerButton: { backgroundColor: defaultTokens.colors.danger, padding: 12, borderRadius: 8, alignItems: 'center' },
  outlineButton: { borderWidth: 1, borderColor: defaultTokens.colors.border, padding: 10, borderRadius: 8, alignItems: 'center' },
  buttonText: { color: '#ffffff', fontWeight: '700', fontSize: 14 },
  outlineText: { color: defaultTokens.colors.primary, fontWeight: '700', fontSize: 14 },
  notice: { color: defaultTokens.colors.primary, fontSize: 13, fontWeight: '600', textAlign: 'center' },
});
