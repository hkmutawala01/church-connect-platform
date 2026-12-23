import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ChurchConnectApiClient } from '@church-connect/api-client';
import type { AuthenticatedPrincipal, PublicSitePayload } from '@church-connect/types';
import {
  clearSession,
  getAccessToken,
  getRefreshToken,
  getSelectedTenantSlug,
  saveSelectedTenantSlug,
  saveSessionTokens,
} from './session-store';

const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

interface MobileContextValue {
  tenantSlug: string;
  site: PublicSitePayload | null;
  principal: AuthenticatedPrincipal | null;
  api: ChurchConnectApiClient;
  loading: boolean;
  error: string | null;
  selectTenantSlug: (slug: string) => Promise<void>;
  refreshSite: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const MobileContext = createContext<MobileContextValue | null>(null);

export function MobileProvider({ children }: { children: React.ReactNode }) {
  const [tenantSlug, setTenantSlug] = useState('hkm-ministries');
  const [site, setSite] = useState<PublicSitePayload | null>(null);
  const [principal, setPrincipal] = useState<AuthenticatedPrincipal | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const accessTokenRef = useRef<string | null>(null);
  const refreshTokenRef = useRef<string | null>(null);
  const activeTenantIdRef = useRef<string | null>(null);

  const api = useMemo(
    () =>
      new ChurchConnectApiClient({
        baseUrl: API_BASE_URL,
        getAccessToken: () => accessTokenRef.current,
        getTenantId: () => activeTenantIdRef.current,
        getRefreshToken: () => refreshTokenRef.current,
        onTokensRefreshed: async (tokens) => {
          accessTokenRef.current = tokens.accessToken;
          refreshTokenRef.current = tokens.refreshToken;
          await saveSessionTokens(tokens.accessToken, tokens.refreshToken);
        },
      }),
    [],
  );

  const loadSite = useCallback(
    async (slug: string) => {
      setError(null);
      try {
        const data = await api.getPublicSite(slug);
        setSite(data);
      } catch {
        setError('Offline or waiting for API server connection.');
      }
    },
    [api],
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const savedSlug = await getSelectedTenantSlug();
        const savedToken = await getAccessToken();
        const savedRefresh = await getRefreshToken();
        if (!active) return;
        setTenantSlug(savedSlug);
        if (savedToken) {
          accessTokenRef.current = savedToken;
          refreshTokenRef.current = savedRefresh;
          try {
            const restored = await api.me();
            if (active) {
              activeTenantIdRef.current = restored.activeTenantId;
              setPrincipal(restored);
            }
          } catch {
            await clearSession();
            accessTokenRef.current = null;
            refreshTokenRef.current = null;
          }
        }
        await loadSite(savedSlug);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [api, loadSite]);

  const selectTenantSlug = useCallback(
    async (slug: string) => {
      const normalized = slug.trim().toLowerCase();
      if (!normalized) return;
      await saveSelectedTenantSlug(normalized);
      setTenantSlug(normalized);
      await loadSite(normalized);
    },
    [loadSite],
  );

  const signIn = useCallback(
    async (email: string, password: string) => {
      setError(null);
      const res = await api.login({ email, password, tenantSlug });
      accessTokenRef.current = res.tokens.accessToken;
      refreshTokenRef.current = res.tokens.refreshToken;
      activeTenantIdRef.current = res.principal.activeTenantId;
      await saveSessionTokens(res.tokens.accessToken, res.tokens.refreshToken);
      setPrincipal(res.principal);
    },
    [api, tenantSlug],
  );

  const signOut = useCallback(async () => {
    const rt = refreshTokenRef.current;
    if (rt) {
      try {
        await api.logout(rt);
      } catch {
        // best-effort revocation
      }
    }
    await clearSession();
    accessTokenRef.current = null;
    refreshTokenRef.current = null;
    activeTenantIdRef.current = null;
    setPrincipal(null);
  }, [api]);

  const value = useMemo<MobileContextValue>(
    () => ({
      tenantSlug,
      site,
      principal,
      api,
      loading,
      error,
      selectTenantSlug,
      refreshSite: () => loadSite(tenantSlug),
      signIn,
      signOut,
    }),
    [tenantSlug, site, principal, api, loading, error, selectTenantSlug, loadSite, signIn, signOut],
  );

  return <MobileContext.Provider value={value}>{children}</MobileContext.Provider>;
}

export function useMobileContext(): MobileContextValue {
  const ctx = useContext(MobileContext);
  if (!ctx) {
    throw new Error('useMobileContext must be used inside MobileProvider.');
  }
  return ctx;
}
