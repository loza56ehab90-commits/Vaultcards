import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
    apiKey: "AIzaSyAnle8BtUmshQhkxDoK9onMXUFjUy93PpU",
    authDomain: "vaultcards-a4d1b.firebaseapp.com",
    projectId: "vaultcards-a4d1b",
    storageBucket: "vaultcards-a4d1b.firebasestorage.app",
    messagingSenderId: "209286970657",
    appId: "1:209286970657:web:cdca6dbb675b3e7cb6d260",
    measurementId: "G-RJCP4E3WVH"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize services and export them for App.jsx
export const auth = getAuth(app);
export const db = getFirestore(app);
