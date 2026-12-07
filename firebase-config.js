// Firebase 설정 (모든 게임이 같이 씀)
// 웹 앱용 공개 설정값이라 저장소에 올려도 괜찮습니다.
// 데이터 보호는 Firebase 데이터베이스 규칙(rooms/방코드 아래만 읽기·쓰기 허용)으로 합니다.
//
// 게임에서 쓰는 법:
//   <script type="module">
//     import { db, ref, set, onValue } from "../firebase-config.js";
//   </script>

import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getDatabase, ref, set, get, push, update, remove, onValue, onDisconnect, serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyCtRZsZKp1TReV6QCcQTsWSyeTnGj6TwJ0",
  authDomain: "class-games-7bb33.firebaseapp.com",
  databaseURL: "https://class-games-7bb33-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "class-games-7bb33",
  storageBucket: "class-games-7bb33.firebasestorage.app",
  messagingSenderId: "319438327646",
  appId: "1:319438327646:web:b0d768636fb0471fa949cf",
  measurementId: "G-MMHKDP2T93"
};

export const app = initializeApp(firebaseConfig);
export const db = getDatabase(app);
export { ref, set, get, push, update, remove, onValue, onDisconnect, serverTimestamp };
