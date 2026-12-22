"use client";

import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  type Auth,
} from "firebase/auth";

/**
 * Browser Firebase app — used only on /login for email/password + Google.
 * Config is public by design (apiKey is not a secret). Values come from
 * NEXT_PUBLIC_FIREBASE_* so nothing sensitive lands in the repo.
 */
function clientConfig() {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  const authDomain =
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ||
    "nhra-timing-app.firebaseapp.com";
  const projectId =
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "nhra-timing-app";
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID;

  if (!apiKey || !appId) {
    throw new Error(
      "Missing NEXT_PUBLIC_FIREBASE_API_KEY / NEXT_PUBLIC_FIREBASE_APP_ID",
    );
  }

  return { apiKey, authDomain, projectId, appId };
}

let app: FirebaseApp | undefined;
let auth: Auth | undefined;

export function getFirebaseAuth(): Auth {
  if (!auth) {
    app = getApps().length ? getApps()[0]! : initializeApp(clientConfig());
    auth = getAuth(app);
  }
  return auth;
}

export function getGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return provider;
}
