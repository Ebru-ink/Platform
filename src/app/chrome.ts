import { createContext, useContext, type ComponentType } from 'react';

/**
 * What a real project adds around the board: a way back to the projects, the team, the settings, and Kalem's live
 * panel. The sample board has none of it (null), so the board never depends on the live layer.
 */
export interface Chrome {
  back(): void;
  openTeam(): void;
  openSettings(): void;
  /** Kalem as the live project needs it (asks the backend); the sample keeps the rule-based panel. */
  KalemPanel: ComponentType;
}

export const ChromeContext = createContext<Chrome | null>(null);

export const useChrome = () => useContext(ChromeContext);
