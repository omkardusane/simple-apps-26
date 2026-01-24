// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
    apiKey: "AIzaSyDvO4yWCXBPpgl8BkhOApLDvNnh4m3ujLw",
    authDomain: "simple-apps-26.firebaseapp.com",
    projectId: "simple-apps-26",
    storageBucket: "simple-apps-26.firebasestorage.app",
    messagingSenderId: "73001286636",
    appId: "1:73001286636:web:bb2f9246d3d7bcc45d9ec9",
    measurementId: "G-GCNXZVB6Y3"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);

export { app, analytics };
