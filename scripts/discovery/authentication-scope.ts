import type { PageAuthenticationStatus } from '../auth/discovery-types';
import type { DiscoveredPage } from './types';

/** Inventory-facing authentication state for discovered items. */
export type InventoryAuthenticationScope = PageAuthenticationStatus;

export function scopeFromAuthDiscovery(page: DiscoveredPage): InventoryAuthenticationScope {
  const detected = page.authDiscovery?.authentication;
  if (detected === 'PUBLIC' || detected === 'AUTHENTICATED' || detected === 'UNKNOWN') {
    return detected;
  }
  if (page.access === 'authenticated') return 'AUTHENTICATED';
  if (page.access === 'gated' || page.access === 'error') return 'UNKNOWN';
  return 'PUBLIC';
}

export function tagPageInventoryAuthentication(
  page: DiscoveredPage,
  pass: 'public' | 'authenticated'
): DiscoveredPage {
  if (pass === 'authenticated') {
    return { ...page, inventoryAuthentication: 'AUTHENTICATED' };
  }
  return { ...page, inventoryAuthentication: scopeFromAuthDiscovery(page) };
}
