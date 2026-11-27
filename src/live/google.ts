import { GOOGLE_CLIENT_ID } from './config.ts';
import { ApiError } from './errors.ts';

/**
 * Google's own account picker on the web (Google Identity Services). It hands back a signed ID token, which Appwrite's
 * native sign-in turns into a session: the person never leaves ebru, and no client secret exists anywhere. The script
 * loads only on the sign-in screen, once, and is initialised once; each button hands its tokens to the screen that
 * drew it last.
 */
const SCRIPT = 'https://accounts.google.com/gsi/client';

interface CredentialResponse {
  credential?: string;
}

interface GoogleId {
  initialize(options: {
    client_id: string;
    callback: (response: CredentialResponse) => void;
    ux_mode?: 'popup' | 'redirect';
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    context?: 'signin' | 'signup' | 'use';
    itp_support?: boolean;
    use_fedcm_for_button?: boolean;
    use_fedcm_for_prompt?: boolean;
  }): void;
  renderButton(
    parent: HTMLElement,
    options: {
      type?: 'standard' | 'icon';
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
      shape?: 'rectangular' | 'pill' | 'circle' | 'square';
      logo_alignment?: 'left' | 'center';
      width?: number;
      locale?: string;
    },
  ): void;
  cancel(): void;
}

declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleId } };
  }
}

let loading: Promise<GoogleId> | null = null;
let ready = false;
/** Counts the buttons asked for; only the latest draws and only it may remove what it drew. */
let drawn = 0;
/** Where the next ID token goes: the screen that drew the button last. */
let receive: ((idToken: string) => void) | null = null;

/** Loads Google's script once; rejects within `patience` ms when it is blocked or the network is down. */
function load(patience = 8000): Promise<GoogleId> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  if (loading) return loading;
  loading = new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.defer = true;
    const timer = window.setTimeout(() => fail(), patience);
    const fail = () => {
      window.clearTimeout(timer);
      loading = null;
      script.remove();
      reject(new ApiError(0, 'google_unavailable', 'Google sign-in could not load.'));
    };
    script.onload = () => {
      window.clearTimeout(timer);
      const id = window.google?.accounts?.id;
      if (id) resolve(id);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  });
  return loading;
}

export interface GoogleButton {
  /** Removes the button and stops listening. */
  dispose(): void;
}

/**
 * Draws Google's "Continue with Google" button into `parent`. Each time someone picks an account, `onToken` gets the
 * ID token. Rejects (google_unavailable) when the script cannot load, so the caller can offer the redirect instead.
 */
export async function googleButton(parent: HTMLElement, lang: 'en' | 'ar', onToken: (idToken: string) => void): Promise<GoogleButton> {
  const mine = ++drawn;
  const id = await load();
  // A newer button was asked for while the script loaded (a language switch, a remount): that one draws.
  if (mine !== drawn) return { dispose() {} };
  if (!ready) {
    id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: (response) => {
        if (response.credential) receive?.(response.credential);
      },
      ux_mode: 'popup',
      auto_select: false,
      cancel_on_tap_outside: true,
      context: 'signin',
      itp_support: true,
      use_fedcm_for_button: true,
      use_fedcm_for_prompt: true,
    });
    ready = true;
  }
  receive = onToken;
  parent.replaceChildren();
  id.renderButton(parent, {
    type: 'standard',
    theme: 'filled_black',
    size: 'large',
    text: 'continue_with',
    shape: 'rectangular',
    logo_alignment: 'left',
    // As wide as the form under it, inside the 48 px pill welcome.css draws around it; Google draws at most 400 px.
    width: Math.min(400, Math.max(200, Math.floor(parent.clientWidth || 320) - 8)),
    locale: lang,
  });
  return {
    dispose() {
      if (mine !== drawn) return;
      receive = null;
      parent.replaceChildren();
    },
  };
}
