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

export const FIREBASE_CONFIG: FirebaseConfig | null = {
  apiKey: 'AIzaSyALgmSe_nXhPxPsT1if7Dn5y22VfwYtgnY',
  authDomain: 'oathfire-a77d7.firebaseapp.com',
  projectId: 'oathfire-a77d7',
  storageBucket: 'oathfire-a77d7.firebasestorage.app',
  messagingSenderId: '434861099728',
  appId: '1:434861099728:web:786e8fcd1966d65c356cd5',
};
