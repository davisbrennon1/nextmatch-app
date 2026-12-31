// ─────────────────────────────────────────────────────────────
// NextMatch settings. Fill this in once (see README.md, step 2).
// These values are safe to put in a public website: Firebase
// protects your data with the rules in firestore.rules, not by
// keeping this config secret.
// ─────────────────────────────────────────────────────────────
export const firebaseConfig = {
  apiKey: "AIzaSyAG0BEddq_7XAO5qkkfF03mryW2FpseOtw",
  authDomain: "nextmatch-9a6eb.firebaseapp.com",
  projectId: "nextmatch-9a6eb",
  storageBucket: "nextmatch-9a6eb.firebasestorage.app",
  messagingSenderId: "585969198442",
  appId: "1:585969198442:web:a791cfae565c71b8023113"
};

// Street map pictures for the Map tab (OpenStreetMap). Fine for a small app; if NextMatch gets busy,
// switch to a map service with an account (for example MapTiler or Stadia Maps) and paste its tile link here.
export const MAP_TILES = { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap contributors' };

export const FEATURES = {
  // Show "Continue with Google". Turn it on in Firebase → Authentication → Sign-in method.
  google: true,
  // Show "Continue with Apple". Needs an Apple Developer account first (README step 5).
  apple: false,
  // Let people attach photos and videos to posts. Needs Firebase Storage (README step 6).
  uploads: true,
  // Push notifications on phones and computers. Paste your Web Push key here (README step 8).
  // Leave empty to keep only the in-app notification bell.
  pushKey: "BGKV9PtyjMNjQzVpB1Cxsk3LVE-e4b-xhbJwnQNA_XwQObUUEqFek6d4vG4o6j__dexY-NJ1KnsjmKIQBr8u_6A",
  // Weekly fitness challenges, workout posts and fitness points. Off for now.
  workouts: false,
  // Falling snow and the "Winter Season" badge. Turn off after winter (the colors are in styles.css).
  winter: false
};

// Cities people can pick. Empty means every U.S. city and town (from us-cities.js).
// To offer only some, list them with the state, e.g. ["Austin, TX", "Dallas, TX"].
export const CITIES = [];

// Weather on upcoming games (Open-Meteo: free, no account needed). Set to null to turn it off.
export const WEATHER = 'https://api.open-meteo.com/v1/forecast';

// Address suggestions while adding a court or field (Photon, built on OpenStreetMap: free, no account needed).
// Set to null to turn them off.
export const ADDRESS_SEARCH = 'https://photon.komoot.io/api/';

// Set to true only while testing on your own computer with the Firebase emulators.
export const USE_EMULATORS = false;
