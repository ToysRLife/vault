/* Vault's Firebase project — paste your web app config here.
 *
 * Firebase console → your Vault project → Project settings (gear) → General →
 * "Your apps" → Web app → SDK setup and configuration → Config.
 *
 * These values are NOT secrets: they only say which Firebase project to talk to,
 * and are safe in a public repo. Your data is protected by the rules in
 * firestore.rules (each person can read and write only their own data).
 * Leave apiKey empty and Vault offers only "Try with sample data".
 * Project: Vault (vault-e769a) · Firestore in asia-south1 (Mumbai) · Google sign-in enabled.
 */
window.VAULT_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDcT65CJhTyluIfpvCj7zC_1NaZyY-pHdY",
  authDomain: "vault-e769a.firebaseapp.com",
  projectId: "vault-e769a",
  storageBucket: "vault-e769a.firebasestorage.app",
  messagingSenderId: "1065082244977",
  appId: "1:1065082244977:web:e09b06fe3b5b70797d70d0"
};

// Vault's owner: the only account that can open admin/ (must match firestore.rules)
window.VAULT_ADMIN_EMAIL = "chetanchauhan14@gmail.com";
