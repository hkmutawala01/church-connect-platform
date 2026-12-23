import React from 'react';
import { Tabs } from 'expo-router';
import { defaultTokens } from '@church-connect/design-system';
import { MobileProvider, useMobileContext } from '../../src/mobile-context';

function TabsInner() {
  const { site } = useMobileContext();
  const primary = site?.branding.primaryColor ?? defaultTokens.colors.primary;
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: primary },
        headerTintColor: '#ffffff',
        tabBarActiveTintColor: primary,
        tabBarInactiveTintColor: defaultTokens.colors.textMuted,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="word" options={{ title: 'Word' }} />
      <Tabs.Screen name="connect" options={{ title: 'Connect' }} />
      <Tabs.Screen name="give" options={{ title: 'Give' }} />
      <Tabs.Screen name="more" options={{ title: 'More' }} />
    </Tabs>
  );
}

export default function MemberTabsLayout() {
  return (
    <MobileProvider>
      <TabsInner />
    </MobileProvider>
  );
}
