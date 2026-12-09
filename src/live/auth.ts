import { api } from './api.ts';
import { PLATFORM_API } from './config.ts';
import { ApiError } from './errors.ts';
import type { Lang } from '../i18n/index.ts';

export interface User {
  $id: string;
  name: string;
  email: string;
  labels: string[];
  /** portrait: the picture they chose (1–12) or 0 for their initials; missing until they were asked. */
  prefs: { lang?: Lang; portrait?: number };
}

export type Landing = { kind: 'failed'; reason: string } | null;

export class AuthService {
  async current(): Promise<User | null> {
    try {
      return await api<User>('/auth/account');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  }

  google(): void {
    window.location.assign(PLATFORM_API + '/v1/platform/auth/google');
  }

  async sendCode(email: string): Promise<string> {
    const address = email.trim().toLowerCase();
    await api('/auth/code', 'POST', { email: address }, false);
    return address;
  }

  async verifyCode(email: string, code: string): Promise<void> {
    await api('/auth/verify', 'POST', { email, code: code.trim() }, false);
  }

  async signOut(): Promise<void> {
    await api('/auth/logout', 'POST', undefined, false);
  }

  /** Keeps the language on the account; the account keeps its other preferences (it merges what it is sent). */
  async setLanguage(lang: Lang): Promise<void> {
    try {
      await api('/auth/account', 'PATCH', { prefs: { lang } });
    } catch {
      // The language still changes on this device.
    }
  }
}

export function readLanding(url: URL): Landing {
  const q = url.searchParams;
  return q.has('sign-in-failed') ? { kind: 'failed', reason: q.get('error') ?? '' } : null;
}

export const auth = new AuthService();
