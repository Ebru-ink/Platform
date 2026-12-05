import { createContext, useContext, type ComponentType } from 'react';
import type { View } from './store.ts';

/** A page inside a real project: one of the rooms, the team, its skills, or the settings. */
export type Page = View | 'team' | 'skills' | 'settings';

/**
 * What a real project adds around the board: its pages (each with its own address, so the back button and a reload
 * keep the place), the person's menu, and Kalem's live panel. The sample board has none of it (null), so the board
 * never depends on the live layer.
 */
export interface Chrome {
  /** The page open now. */
  page: Page;
  /** Opens a page; `focus` names what to put the cursor in there (the invite field). */
  open(page: Page, focus?: string): void;
  /** What the page asked to focus when it opened, once. */
  focus?: string;
  /** Kalem as the live project needs it (asks the backend); the sample keeps the rule-based panel. */
  KalemPanel: ComponentType;
  /** The person, at the foot of the rail: their drop and their menu. */
  Me?: ComponentType;
  /** The same person's entries (name, settings, sign out) without the drop, for the "More" sheet on a phone. */
  MeMenu?: ComponentType<{ close: () => void }>;
  /** Inviting a teammate, where the board offers it (a fresh project's first steps). */
  Invite?: ComponentType<{ compact?: boolean }>;
}

export const ChromeContext = createContext<Chrome | null>(null);

export const useChrome = () => useContext(ChromeContext);
