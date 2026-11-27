import { ID, IdTokenProvider, OAuthProvider, type Models } from 'appwrite';
import { account, teams } from './client.ts';
import { HERE } from './config.ts';
import { ApiError } from './errors.ts';
import type { Lang } from '../i18n/index.ts';

export type User = Models.User<Models.Preferences>;

/** What a landing URL asks for: a sign-in link, an invitation, or the end of a Google sign-in. */
export type Landing =
  | { kind: 'link'; userId: string; secret: string }
  | { kind: 'invite'; teamId: string; membershipId: string; userId: string; secret: string }
  | { kind: 'failed'; reason: string }
  | null;

/**
 * Signing in without passwords: Google, or a six-digit code by email. Invitations and admins' sign-in links land here
 * too. While ebru is invite-only, Appwrite refuses new accounts and AuthService turns that into a clear message.
 *
 * Google is native first: Google's account picker (google.ts) hands over an ID token and Appwrite exchanges it for a
 * session in one request, so nobody leaves the page. The redirect through Appwrite stays only as the fallback for
 * browsers where Google's picker cannot load.
 */
export class AuthService {
  async current(): Promise<User | null> {
    try {
      return await account.get();
    } catch {
      return null;
    }
  }

  /** Native sign-in: the ID token from Google's account picker becomes an Appwrite session. */
  async googleToken(idToken: string): Promise<void> {
    try {
      await account.createIdTokenSession({ provider: IdTokenProvider.Google, idToken });
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  /** The fallback: leaves for Google, and Appwrite brings the person back here. */
  googleRedirect(): void {
    account.createOAuth2Session({ provider: OAuthProvider.Google, success: `${HERE}/?signed-in`, failure: `${HERE}/?sign-in-failed` });
  }

  /** Emails a code. The answer carries the account the code belongs to, needed to check it. */
  async sendCode(email: string): Promise<string> {
    try {
      const token = await account.createEmailToken({ userId: ID.unique(), email: email.trim() });
      return token.userId;
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  async verifyCode(userId: string, code: string): Promise<void> {
    try {
      await account.createSession({ userId, secret: code.trim() });
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  /** Finishes whatever the URL the person arrived on asks for, then cleans the URL. */
  async land(landing: Landing): Promise<void> {
    if (!landing || landing.kind === 'failed') return;
    try {
      if (landing.kind === 'link') await account.createSession({ userId: landing.userId, secret: landing.secret });
      else await teams.updateMembershipStatus({ teamId: landing.teamId, membershipId: landing.membershipId, userId: landing.userId, secret: landing.secret });
    } catch (e) {
      throw ApiError.from(e);
    }
  }

  async signOut(): Promise<void> {
    try {
      await account.deleteSession({ sessionId: 'current' });
    } catch {
      // Already signed out.
    }
  }

  /** Remembers the language on the account, so every device opens in it. */
  async setLanguage(user: User, lang: Lang): Promise<void> {
    try {
      await account.updatePrefs({ prefs: { ...user.prefs, lang } });
    } catch {
      // The language still changes on this device.
    }
  }
}

/** Reads the landing URL: /welcome (an admin's sign-in link), /join (an invitation), or the end of a Google sign-in. */
export function readLanding(url: URL): Landing {
  const q = url.searchParams;
  if (q.has('sign-in-failed')) return { kind: 'failed', reason: q.get('error') ?? '' };
  const userId = q.get('userId');
  const secret = q.get('secret');
  if (!userId || !secret) return null;
  const teamId = q.get('teamId');
  const membershipId = q.get('membershipId');
  if (teamId && membershipId) return { kind: 'invite', teamId, membershipId, userId, secret };
  return { kind: 'link', userId, secret };
}

export const auth = new AuthService();
