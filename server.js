// server.js

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const productRoutes = require('./routes/products');
const userRoutes = require('./routes/users');
const locationRoutes = require('./routes/locations');
const chatRoutes = require('./routes/chat');
const adminRoutes = require('./routes/admin');
const configRoutes = require('./routes/config').router;
const paymentRoutes = require('./routes/payments');
const categoryRoutes = require('./routes/categories');
const searchRoutes = require('./routes/search');
const commentRoutes = require('./routes/comments'); 
const aiRoutes = require('./routes/ai');
const behaviorRoutes = require('./routes/behavior');
const notificationRoutes = require('./routes/notifications');
const setupSwagger = require('./swaggerConfig');

const app = express();
app.use(cors());
app.use('/assets', express.static(path.join(__dirname, 'assets')));

app.get('/', (req, res) => {
    res.send('Chào mừng đến với Xưởng Sản Xuất RaoVat24H API!');
});

app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ limit: '20mb', extended: true }));

// --- LẮP CÁC ROUTE API ---
app.use('/api/products', productRoutes);
app.use('/api/users', userRoutes);
app.use('/api/locations', locationRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/config', configRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/comments', commentRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/behavior', behaviorRoutes);
app.use('/api/notifications', notificationRoutes);

const admin = require('firebase-admin');

const requireAdminToken = async (req, res, next) => {
    const rawCookies = req.headers.cookie || '';
    const cookies = Object.fromEntries(
      rawCookies.split('; ').map(c => {
        const parts = c.split('=');
        return [parts[0], parts.slice(1).join('=')];
      })
    );

    let token = cookies.swagger_token || req.query?.token;

    if (token) {
      try {
        const decodedToken = await admin.auth().verifyIdToken(token);
        const userDoc = await admin.firestore().collection('users').doc(decodedToken.uid).get();
        if (userDoc.exists && userDoc.data().role === 'admin') {
          if (req.query?.token) {
            res.setHeader('Set-Cookie', `swagger_token=${token}; Path=/; Max-Age=86400; HttpOnly`);
          }
          return next();
        }
      } catch (err) {
        console.warn('Docs auth token verification failed:', err.message);
      }
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Xac thuc Tai lieu ML</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<style>
  body {
    background-color: #f6f8fb;
    font-family: 'Inter', sans-serif;
    display: flex;
    justify-content: center;
    align-items: center;
    height: 100vh;
    margin: 0;
  }
  .card {
    background-color: #ffffff;
    border: 1px solid rgba(4, 32, 69, 0.1);
    border-radius: 4px;
    padding: 32px;
    width: 440px;
    max-width: 90%;
    box-shadow: rgba(4, 32, 69, 0.05) 0px 4px 16px;
  }
  h2 {
    margin-top: 0;
    margin-bottom: 8px;
    font-size: 1.15rem;
    font-weight: 600;
    color: #1d273b;
  }
  p {
    font-size: 0.82rem;
    color: #626976;
    margin-bottom: 20px;
    line-height: 1.5;
  }
  input {
    width: 100%;
    padding: 10px;
    font-size: 0.85rem;
    border: 1px solid #cccccc;
    border-radius: 3px;
    box-sizing: border-box;
    margin-bottom: 16px;
  }
  button {
    width: 100%;
    background-color: #206bc4;
    color: #ffffff;
    border: none;
    padding: 10px;
    font-size: 0.85rem;
    font-weight: 600;
    border-radius: 3px;
    cursor: pointer;
  }
  button:hover {
    background-color: #1a569d;
  }
</style>
</head>
<body>
<div class="card">
  <h2>Yeu cau xac thuc Admin</h2>
  <p>Vui long nhap Firebase ID Token cua tai khoan Admin de tiep tuc xem Tai lieu ML. Ban co the lay ma nay tu Admin Menu > Uuy quyen truy cap API tren giao dien Web.</p>
  <form id="authForm">
    <input type="password" id="tokenInput" placeholder="Dan ID Token cua ban tai day..." required>
    <button type="submit">Xac thuc</button>
  </form>
</div>
<script>
  document.getElementById('authForm').addEventListener('submit', function(e) {
    e.preventDefault();
    const token = document.getElementById('tokenInput').value.trim();
    if (token) {
      document.cookie = "swagger_token=" + token + "; path=/; max-age=86400";
      window.location.reload();
    }
  });
</script>
</body>
</html>`);
};

// --- TRANG TÀI LIỆU THUẬT TOÁN ML ---
app.get('/algorithm-docs', requireAdminToken, (req, res) => {
    res.sendFile(path.join(__dirname, 'public/algorithm-docs.html'));
});

// --- MỞ CỬA SHOWROOM SWAGGER ---
setupSwagger(app);

const spamClassifier = require('./config/ml/spamClassifier');

const PORT = process.env.PORT || 5001;
app.listen(PORT, () => {
    console.log(`Web API đang chạy hừng hực bùm bùm khí thế trên cổng ${PORT}`);
    console.log(`Giao diện API (Swagger) có tại: http://localhost:${PORT}/api-docs`);
    // Nếu deploy lên hosting (Render, Railway...), truy cập tại: <URL_CUA_BAN>/api-docs
    
    // Huấn luyện mô hình Naive Bayes phân loại spam
    spamClassifier.trainSpamClassifier();
});