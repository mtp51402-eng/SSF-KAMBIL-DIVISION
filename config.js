/* SSF KAMBIL DIVISION — shared Firebase config.
   Same project used by the other CV apps (cv-game-fa1cb); a new, separate
   root path ("ssf_kambil") keeps this app's data apart from the others. */
const CFG = {
  DB_URL: "https://cv-game-fa1cb-default-rtdb.asia-southeast1.firebasedatabase.app",
  ROOT: "ssf_kambil",
  ORG_NAME: "SSF KAMBIL DIVISION",
  // Admin login is a single email + password pair, checked locally (cyrb53 hash
  // of "email|password"). Not server-enforced auth — the same trust model as
  // the other CV apps. Set this once after first deploying (see README).
  ADMIN_EMAIL: "admin@ssfkambil.local",
  ADMIN_HASH: 0 // 0 = not set yet; app will prompt to set it on first run
};
