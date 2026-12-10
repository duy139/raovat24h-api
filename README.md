# RaoVat24H API

Backend RESTful API cho hệ thống sàn rao vặt **RaoVat24H**, xây dựng trên nền tảng **Node.js** và **Express**, tích hợp **Firebase** (Authentication & Firestore), **Algolia Search**, **Google Gemini AI** và các mô hình **Machine Learning** hỗ trợ lọc spam, gợi ý sản phẩm và dự báo xu hướng.

---

## Công nghệ sử dụng

- **Runtime & Framework:** Node.js (v18+), Express 5
- **Database & Auth:** Firebase Admin SDK (Firestore, Firebase Auth)
- **Tìm kiếm (Full-text Search):** Algolia (`algoliasearch`)
- **Generative AI:** Google Gemini API (`@google/generative-ai`)
- **Machine Learning (tích hợp sẵn):** Naive Bayes (lọc spam), KNN / Heuristic / Trending / Revenue Forecast (`config/ml/`)
- **API Documentation:** Swagger UI (`swagger-jsdoc`, `swagger-ui-express`)
- **Containerization:** Docker & Docker Compose

---

## Các nhóm API chính

- `/api/products` — Quản lý tin đăng sản phẩm
- `/api/users` — Quản lý thông tin người dùng
- `/api/categories` — Danh mục sản phẩm
- `/api/locations` — Dữ liệu địa điểm / tỉnh thành
- `/api/search` — Tìm kiếm sản phẩm qua Algolia & từ khóa phổ biến
- `/api/ai` — Chatbot hỗ trợ & tạo nội dung tin đăng bằng Gemini AI
- `/api/chat` — Nhắn tin giữa người dùng
- `/api/comments` — Bình luận sản phẩm
- `/api/payments` — Xử lý thanh toán
- `/api/behavior` — Ghi nhận hành vi người dùng phục vụ gợi ý
- `/api/notifications` — Thông báo
- `/api/admin` & `/api/config` — Quản trị hệ thống & cấu hình
- `/api-docs` — Giao diện tài liệu API (Swagger UI)

---

## Cấu trúc thư mục

```text
raovat-api/
├── config/
│   ├── ml/                  # Các mô hình ML (lọc spam, gợi ý, dự báo...)
│   ├── algoliaClient.js     # Cấu hình Algolia
│   └── firebaseAdminConfig.js # Cấu hình Firebase Admin SDK
├── middleware/              # Middleware xác thực Firebase Token & Admin
├── routes/                  # Định nghĩa các API endpoints
├── scripts/                 # Script hỗ trợ (seedCategories, syncToAlgolia)
├── .env.example             # Mẫu biến môi trường
├── serviceAccountKey.example.json # Mẫu Firebase Service Account Key
├── Dockerfile
├── docker-compose.yml
├── server.js                # Entry point của ứng dụng
└── swaggerConfig.js         # Cấu hình Swagger UI
```

---

## Hướng dẫn cài đặt & chạy (Setup)

### 1. Clone repository
```bash
git clone https://github.com/duy139/raovat24h-api.git
cd raovat24h-api
```

### 2. Cấu hình biến môi trường và Firebase Key

> **Quan trọng:** Bạn cần đổi tên 2 file mẫu và điền thông tin/API Key của riêng mình trước khi chạy.

1. **Tạo file `.env`:**
   - Đổi tên (hoặc copy) file `.env.example` thành `.env`.
   - Mở `.env` và điền đầy đủ các giá trị:
     - `PORT`: Cổng chạy server (mặc định `5001`)
     - `GEMINI_API_KEY`: API Key từ [Google AI Studio](https://aistudio.google.com/app/apikey)
     - `ALGOLIA_APP_ID`, `ALGOLIA_ADMIN_KEY`, `ALGOLIA_INDEX_NAME`: Thông tin từ [Algolia Dashboard](https://dashboard.algolia.com/)

2. **Tạo file `serviceAccountKey.json`:**
   - Đổi tên file `serviceAccountKey.example.json` thành `serviceAccountKey.json`.
   - Truy cập **Firebase Console** → **Project Settings** → **Service accounts** → **Generate new private key**, tải file JSON về và thay thế toàn bộ nội dung vào `serviceAccountKey.json`.

### 3. Chạy ứng dụng

#### Cách 1: Chạy trực tiếp bằng Node.js
Yêu cầu máy đã cài **Node.js >= 18**.

```bash
# Cài đặt dependencies
npm install

# Chạy ở chế độ development (tự reload với nodemon)
npm run dev

# Hoặc chạy ở chế độ production
npm start
```

#### Cách 2: Chạy bằng Docker
Đảm bảo đã hoàn thành **Bước 2** (đã có file `.env` và `serviceAccountKey.json`), sau đó chạy:

```bash
docker-compose up --build
```
*(Lưu ý: Nếu bạn chỉ chạy riêng backend API mà chưa có thư mục frontend `../raovat-web`, hãy chạy `docker-compose up --build raovat-api`.)*

---

## Truy cập & Kiểm tra

Sau khi server khởi động thành công (mặc định tại cổng `5001`):

- **Trang kiểm tra server:** `http://localhost:5001/`
- **Tài liệu API (Swagger UI):** `http://localhost:5001/api-docs`

---

## Scripts hỗ trợ (Tùy chọn)

- Đồng bộ dữ liệu sản phẩm từ Firestore lên Algolia:
  ```bash
  node scripts/syncToAlgolia.js
  ```
- Khởi tạo dữ liệu danh mục mẫu:
  ```bash
  node scripts/seedCategories.js
  ```
