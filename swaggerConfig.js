// swaggerConfig.js

const swaggerJsdoc = require('swagger-jsdoc');
const swaggerUi = require('swagger-ui-express');

const serverUrl = process.env.RENDER_EXTERNAL_URL || `http://localhost:${process.env.PORT || 5001}`;

const options = {
  definition: {
    openapi: '3.0.0', // Chuẩn OpenAPI
    info: {
      title: 'RaoVat24H API',
      version: '2.0.0',
      description: 'Giao diện API cho hệ thống Rao vặt 24H',
    },
    servers: [
      {
        url: serverUrl,
        description: 'Development server'
      },
      // Nếu deploy lên Production, có thể thêm URL server của bạn vào đây (hoặc cấu hình RENDER_EXTERNAL_URL trong .env)
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        }
      }
    },
    
    security: [{
      bearerAuth: []
    }]
  },
  // Đường dẫn đến các file chứa "bản vẽ" API (chính là các comment @swagger)
  apis: ['./routes/*.js'], 
};

const specs = swaggerJsdoc(options);

// Hàm để setup Swagger vào app Express
const setupSwagger = (app) => {
  const admin = require('firebase-admin');

  app.use('/api-docs', async (req, res, next) => {
    // Tự parse cookies từ headers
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
        
        // Kiểm tra xem user có quyền admin không
        const userDoc = await admin.firestore().collection('users').doc(decodedToken.uid).get();
        if (userDoc.exists && userDoc.data().role === 'admin') {
          if (req.query?.token) {
            // Lưu token vào Cookie nếu được gửi từ query string
            res.setHeader('Set-Cookie', `swagger_token=${token}; Path=/; Max-Age=86400; HttpOnly`);
          }
          return next();
        }
      } catch (err) {
        console.warn('Swagger auth token verification failed:', err.message);
      }
    }

    // Nếu không có token hoặc token không hợp lệ, hiển thị trang nhập Token tối giản chuẩn Tabler
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Xac thuc Swagger UI</title>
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
  <p>Vui long nhap Firebase ID Token cua tai khoan Admin de tiep tuc truy cap Swagger UI. Ban co the lay ma nay tu Admin Menu > Uuy quyen truy cap API tren giao dien Web.</p>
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
  });

  const uiOptions = {
    customJsStr: `
      window.addEventListener('beforeunload', function (e) {
        e.preventDefault();
        e.returnValue = 'Bạn có muốn rời khỏi trang? Phiên đăng nhập API sẽ bị xóa.';
        document.cookie = "swagger_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
      });
    `
  };

  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(specs, uiOptions));
};

module.exports = setupSwagger;