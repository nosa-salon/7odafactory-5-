// نقطة واحدة لاستيراد مكتبات Firebase (تسهّل التحديث لاحقًا)
export { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
export {
  getDatabase, ref, get, set, update, remove, push, onValue,
  runTransaction, query, orderByKey, limitToLast
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';
export {
  getAuth, setPersistence, browserSessionPersistence,
  signInWithEmailAndPassword, signOut, onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
