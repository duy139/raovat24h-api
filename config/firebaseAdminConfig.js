// config/firebaseAdminConfig.js

const admin = require('firebase-admin');

// --- BỘ NÃO MỚI NẰM Ở ĐÂY ---
let serviceAccount;

if (process.env.GOOGLE_CREDENTIALS) {
    // CHẾ ĐỘ PRODUCTION (trên Render.com)
    // Nó sẽ đọc "lời thì thầm" từ biến môi trường
    console.log("Đang chạy ở chế độ Production, đọc service account từ biến môi trường.");
    serviceAccount = JSON.parse(process.env.GOOGLE_CREDENTIALS);
} else {
    // CHẾ ĐỘ DEVELOPMENT (local host babyy)
    // Nó sẽ đọc file như cũ
    console.log("Đang chạy ở chế độ Development, đọc service account từ file.");
    serviceAccount = require('../serviceAccountKey.json');
}
// --- HẾT BỘ NÃO MỚI ---


admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});

const db = admin.firestore();

module.exports = db;