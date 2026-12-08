// Signing in with Google through Firebase. Firebase's code is fetched only when it is first needed: when
// a player presses Sign in, or comes back to a browser where they were signed in. Anyone who never signs
// in never downloads it.

import type { FirebaseConfig } from './firebase';

/** Who is signed in. The name is only shown to them, in their own menu. */
export interface SignedIn {
  uid: string;
  name: string;
}

/** The part of Firebase the game uses. A test hands in a stand-in. */
export interface Signer {
  /** Opens Google's sign-in window. Rejects with a SignInError if it did not finish. */
  signIn(): Promise<SignedIn>;
  signOut(): Promise<void>;
  /** A fresh sign-in token for the player signed in, or null if nobody is. */
  token(): Promise<string | null>;
  /** Calls back once with who is signed in when the page opened (or null), and again on every change. */
  watch(callback: (who: SignedIn | null) => void): void;
}

/** Why signing in did not finish, said plainly. Nothing is said when the player simply closed the window. */
export class SignInError extends Error {}

const firstName = (displayName: string | null): string => displayName?.trim().split(/\s+/)[0] || 'you';

/** What to tell the player for each way Firebase says signing in failed. */
const plainly = (code: string): SignInError => {
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
      return new SignInError('');
    case 'auth/popup-blocked':
      return new SignInError('Your browser blocked the Google sign-in window. Allow pop-ups for this page and press Sign in again.');
    case 'auth/network-request-failed':
      return new SignInError('Could not reach Google. Check the internet connection and try again.');
    case 'auth/unauthorized-domain':
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return new SignInError('Signing in is not switched on for this copy of the game yet.');
    default:
      return new SignInError('Google sign-in did not finish. Please try again.');
  }
};

/** Loads Firebase and makes a Signer from it. */
export const firebaseSigner = async (config: FirebaseConfig): Promise<Signer> => {
  // Only these two parts of Firebase are installed, not the whole package: the rest went unused, and carried
  // warnings about code the game never loads.
  const [{ initializeApp }, fa] = await Promise.all([import('@firebase/app'), import('@firebase/auth')]);
  const app = initializeApp(config);
  const auth = fa.getAuth(app);
  const who = (user: { uid: string; displayName: string | null } | null): SignedIn | null => (user ? { uid: user.uid, name: firstName(user.displayName) } : null);
  return {
    async signIn() {
      const provider = new fa.GoogleAuthProvider();
      // Always ask which Google account, so a shared computer does not sign in whoever was last.
      provider.setCustomParameters({ prompt: 'select_account' });
      try {
        const result = await fa.signInWithPopup(auth, provider);
        return who(result.user)!;
      } catch (error) {
        throw plainly(typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '');
      }
    },
    signOut: () => fa.signOut(auth),
    token: async () => (auth.currentUser ? auth.currentUser.getIdToken() : null),
    watch(callback) {
      fa.onAuthStateChanged(auth, (user) => callback(who(user)));
    },
  };
};
