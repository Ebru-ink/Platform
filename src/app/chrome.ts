import { createContext, useContext, type ComponentType } from 'react';
import type { View } from './store.ts';

// routes available inside a live project
export type Page = View | 'team' | 'skills' | 'settings';

// live-project shell bindings injected into the board (null in demo mode)
export interface Chrome {
  page: Page;
  // navigate to page; optional focus targets an input like the invite field
  open(page: Page, focus?: string): void;
  // one-shot focus target passed on navigation
  focus?: string;
  // backend-connected kalem panel (demo falls back to local panel)
  KalemPanel: ComponentType;
  // account avatar and menu at the bottom of the rail
  Me?: ComponentType;
  // account menu items rendered inside the mobile overflow sheet
  MeMenu?: ComponentType<{ close: () => void }>;
  // inline invite widget used in onboarding
  Invite?: ComponentType<{ compact?: boolean }>;
}

export const ChromeContext = createContext<Chrome | null>(null);

export const useChrome = () => useContext(ChromeContext);
