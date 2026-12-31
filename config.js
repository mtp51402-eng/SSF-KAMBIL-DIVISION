/* SSF KAMBIL DIVISION — shared Firebase config.
   Dedicated Firebase project for this app (copied/renamed from an earlier
   project). Root path "ssf_kambil" keeps this app's data in its own place
   within that project's database. */
const CFG = {
  DB_URL: "https://swanthanam-253da-default-rtdb.asia-southeast1.firebasedatabase.app",
  API_KEY: "AIzaSyDxp-sTGaDq5ya6l22UkBhI4UMGW_F2MlE", // not currently used by app.js (data read/write goes via the open REST rules below), kept here for reference
  ROOT: "ssf_kambil",
  ORG_NAME: "SSF KAMBIL DIVISION",
  // Admin login is a single email + password pair, checked locally (cyrb53 hash
  // of "email|password"). Not server-enforced auth — the same trust model as
  // the other CV apps. Set this once after first deploying (see README).
  ADMIN_EMAIL: "admin@ssfkambil.local",
  ADMIN_HASH: 0 // 0 = not set yet; app will prompt to set it on first run
};
