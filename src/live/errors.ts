/**
 * A problem the app can explain. code is stable (the backend's or Appwrite's type); message is for people and comes
 * from the backend, or from the i18n keys below when Appwrite answered.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** The i18n key of a friendly message for errors Appwrite itself raised, if there is one. */
  get key(): string | null {
    return KEYS[this.code] ?? null;
  }

  /** Reads any error into an ApiError: Appwrite's, the network's, or ours. */
  static from(e: unknown): ApiError {
    if (e instanceof ApiError) return e;
    if (e instanceof TypeError) return new ApiError(0, 'offline', 'You seem to be offline.');
    return new ApiError(500, 'unknown', e instanceof Error ? e.message : String(e));
  }
}

const KEYS: Record<string, string> = {
  user_count_exceeded: 'error.inviteOnly',
  invite_only: 'error.inviteOnly',
  user_invalid_token: 'error.codeExpired',
  invalid_code: 'error.codeExpired',
  user_blocked: 'error.blocked',
  general_rate_limit_exceeded: 'error.slowDown',
  slow_down: 'error.slowDown',
  offline: 'error.offline',
  user_unauthorized: 'error.signIn',
  general_unauthorized_scope: 'error.signIn',
  sign_in: 'error.signIn',
  session_expired: 'error.sessionExpired',
  forbidden: 'error.forbidden',
  in_progress: 'error.inProgress',
  kalem_cut: 'kalem.fail.kalem_cut',
  answer_cut: 'error.cut',
  team_invalid_secret: 'error.inviteUsed',
  team_invite_mismatch: 'error.inviteMismatch',
  membership_already_confirmed: 'error.inviteUsed',
  user_auth_method_unsupported: 'error.methodOff',
  project_provider_disabled: 'error.googleOff',
  user_oauth2_token_invalid: 'error.googleToken',
  sign_in_failed: 'error.signInFailed',
  google_account_mismatch: 'error.googleAccountMismatch',
  general_bad_request: 'error.generic',
};
