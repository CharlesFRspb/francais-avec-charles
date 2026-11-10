/**
 * firebase.js — configuration et instances Firebase partagées par les pages.
 *
 * Une seule copie de la configuration au lieu d'une par page. Les leçons
 * et les widgets (lesson-feedback.js, lesson-next.js) retrouvent la même
 * instance via getApps() : la version du SDK doit rester la même partout.
 */
import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';

export const firebaseConfig = {
  apiKey: "AIzaSyBLugXy7RH8AVWKeh7mypDeo-BojOO9eBU",
  authDomain: "francais-avec-charles.firebaseapp.com",
  projectId: "francais-avec-charles",
  storageBucket: "francais-avec-charles.firebasestorage.app",
  messagingSenderId: "782000189020",
  appId: "1:782000189020:web:910e722b7e4f2524778099"
};

export const app  = getApps()[0] || initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db   = getFirestore(app);

/** Adresse des Cloud Functions (région europe-west1). */
export const FUNCTIONS_BASE = 'https://europe-west1-francais-avec-charles.cloudfunctions.net';
