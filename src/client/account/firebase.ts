// The game's Firebase web app, which signs players in with Google.
//
// None of this is secret: every player's browser is given it, and what it may reach is decided by
// Firebase's own settings and the database's rules (firebase/firestore.rules). It names the project and
// the web app registered in it. Null leaves signing in out of the game altogether.

export interface FirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  messagingSenderId?: string;
  storageBucket?: string;
}

export const FIREBASE_CONFIG: FirebaseConfig | null = null;
