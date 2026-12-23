import * as SecureStore from 'expo-secure-store';

const ACCESS_TOKEN_KEY = 'cc_access_token';
const REFRESH_TOKEN_KEY = 'cc_refresh_token';
const TENANT_SLUG_KEY = 'cc_tenant_slug';

export async function saveSessionTokens(accessToken: string, refreshToken: string): Promise<void> {
  await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, accessToken);
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken);
}

export async function getAccessToken(): Promise<string | null> {
  return SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
}

export async function getRefreshToken(): Promise<string | null> {
  return SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
}

export async function clearSession(): Promise<void> {
  await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY);
  await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
}

export async function saveSelectedTenantSlug(slug: string): Promise<void> {
  await SecureStore.setItemAsync(TENANT_SLUG_KEY, slug);
}

export async function getSelectedTenantSlug(): Promise<string> {
  return (await SecureStore.getItemAsync(TENANT_SLUG_KEY)) ?? 'hkm-ministries';
}
