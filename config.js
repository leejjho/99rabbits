// 1) Firebase 웹 앱 설정값 (이미 넣어 두었습니다).
//    이 값은 비밀번호가 아닙니다. 데이터는 보안 규칙이 지킵니다.
//    서비스 계정 키(private_key가 들어 있는 파일)는 절대 여기에 넣지 마세요.
window.TRIP_CONFIG = {
  firebase: {
    apiKey: "AIzaSyALmQVFqGkf4sEi7r_X6Ok2nG9lVDyQ_KY",
    authDomain: "yyyy-6467b.firebaseapp.com",
    projectId: "yyyy-6467b",
    storageBucket: "yyyy-6467b.firebasestorage.app",
    messagingSenderId: "292848565768",
    appId: "1:292848565768:web:ad3aaa4b2724d6ba5ddbbd"
  },
  // 2) 선택 사항: Google Maps Embed API 키. 비워 두어도 지도가 나옵니다.
  mapsEmbedKey: "",
  // 3) 처음 셋이 쓰는 여행에 새로 들어오는 것을 막아 둡니다. 다시 열려면 false (보안 규칙도 함께 바꿔야 해요)
  closed: true
};
