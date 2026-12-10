// raovat-api/routes/payments.js

const express = require("express");
const router = express.Router();
const db = require("../config/firebaseAdminConfig");
const authMiddleware = require("../middleware/authMiddleware");
const { applicationConfig } = require('./config'); 

const SESSION_DURATION_MINUTES = 2; // Thời gian hiệu lực của mã QR (2 phút)

/**
 * @swagger
 * /api/payments/history:
 *   get:
 *     summary: Lấy lịch sử giao dịch của chính người dùng đang đăng nhập
 *     tags: [Payments]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: 'Trả về một mảng các giao dịch đã hoàn thành.' }
 */
router.get("/history", authMiddleware, async (req, res) => {
  try {
    const { uid } = req.user;

    const snapshot = await db.collection("transactions")
      .where("userId", "==", uid)
      .orderBy("createdAt", "desc")
      .get();
      
    const history = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    
    res.status(200).json(history);

  } catch (error) {
    console.error("Lỗi GET /payments/history:", error);
    res.status(500).json({ message: "Không thể lấy lịch sử giao dịch." });
  }
});


/**
 * @swagger
 * tags:
 *   name: Payments
 *   description: API giả lập quy trình thanh toán
 */

// ==========================================================
// ===         TẠO, XEM, VÀ HỦY PHIÊN THANH TOÁN          ===
// ==========================================================

/**
 * @swagger
 * /api/payments/create-session:
 *   post:
 *     summary: Tạo một phiên thanh toán mới (có thời gian hết hạn)
 *     tags: [Payments]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               type: { type: string, enum: ['upgrade_vip', 'boost_post'] }
 *               amount: { type: number }
 *               relatedId: { type: string, description: "ID của tin đăng nếu là boost_post" }
 *     responses:
 *       201: { description: 'Trả về ID phiên và thời gian hết hạn.' }
 */
router.post("/create-session", authMiddleware, async (req, res) => {
  try {
    const { uid } = req.user;
    // packageId: Gói VIP mà user chọn (ví dụ 'vip_3m')
    const { type, relatedId, packageId } = req.body;

    let amount;
    let finalType = type;

    // --- LOGIC MỚI: TỰ ĐỘNG LẤY GIÁ TỪ CONFIG ---
    if (type === 'upgrade_vip') {
        if (!packageId) return res.status(400).json({ message: "Thiếu thông tin gói VIP." });
        
        const vipPackage = applicationConfig.prices.vipPackages.find(p => p.id === packageId);
        if (!vipPackage) return res.status(400).json({ message: "Gói VIP không hợp lệ." });
        
        amount = vipPackage.price;
        finalType = `upgrade_vip:${packageId}`; // Ghi rõ gói vào type cho dễ truy vết
    } else if (type === 'boost_post') {
        amount = applicationConfig.prices.boostPost;
    } else {
        return res.status(400).json({ message: "Loại thanh toán không hợp lệ." });
    }

    const createdAt = new Date();
    const expiresAt = new Date(
      createdAt.getTime() + SESSION_DURATION_MINUTES * 60 * 1000
    );

     const sessionData = {
      userId: uid,
      type: finalType, // Dùng finalType
      amount,
      relatedId: relatedId || null,
      status: "pending",
      createdAt,
      expiresAt,
    };

    const docRef = await db.collection("payment_sessions").add(sessionData);
    res.status(201).json({ sessionId: docRef.id, expiresAt });
  } catch (error) {
    console.error("Lỗi POST /create-session:", error);
    res.status(500).json({ message: error.message });
  }
});

/**
 * @swagger
 * /api/payments/session/{sessionId}:
 *   get:
 *     summary: Lấy thông tin chi tiết một phiên thanh toán
 *     tags: [Payments]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: sessionId, required: true, schema: { type: string }}]
 *     responses:
 *       200: { description: 'Trả về chi tiết phiên.' }
 *       403: { description: 'Không có quyền truy cập.' }
 */
router.get("/session/:sessionId", authMiddleware, async (req, res) => {
  try {
    const { uid } = req.user;
    const { sessionId } = req.params;
    const doc = await db.collection("payment_sessions").doc(sessionId).get();

    if (!doc.exists || doc.data().userId !== uid) {
      return res
        .status(403)
        .json({ message: "Không có quyền truy cập phiên này." });
    }
    res.status(200).json({ id: doc.id, ...doc.data() });
  } catch (error) {
    console.error("Lỗi GET /session/:sessionId:", error);
    res.status(500).json({ message: error.message });
  }
});

/**
 * @swagger
 * /api/payments/session/{sessionId}:
 *   delete:
 *     summary: Hủy một phiên thanh toán đang chờ
 *     tags: [Payments]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: sessionId, required: true, schema: { type: string }}]
 *     responses:
 *       200: { description: 'Đã hủy phiên thành công.' }
 *       403: { description: 'Không có quyền hủy.' }
 */
router.delete("/session/:sessionId", authMiddleware, async (req, res) => {
  try {
    const { uid } = req.user;
    const { sessionId } = req.params;
    const sessionRef = db.collection("payment_sessions").doc(sessionId);
    const doc = await sessionRef.get();

    if (!doc.exists || doc.data().userId !== uid) {
      return res.status(403).json({ message: "Không có quyền hủy phiên này." });
    }

    await sessionRef.update({ status: "cancelled" });
    res.status(200).json({ message: "Đã hủy phiên thanh toán." });
  } catch (error) {
    console.error("Lỗi DELETE /session/:sessionId:", error);
    res.status(500).json({ message: error.message });
  }
});

// ==========================================================
// ===             ENDPOINT CÔNG KHAI CHO QR CODE             ===
// ==========================================================

/**
 * @swagger
 * /api/payments/confirm/{sessionId}:
 *   get:
 *     summary: (Công khai) Xác nhận một phiên thanh toán qua QR Code
 *     tags: [Payments]
 *     parameters: [{ in: path, name: sessionId, required: true, schema: { type: string }}]
 *     responses:
 *       200: { description: 'Hiển thị trang HTML xác nhận thành công.' }
 *       404: { description: 'Phiên không hợp lệ.' }
 *       410: { description: 'Phiên đã hết hạn.' }
 */
router.get("/confirm/:sessionId", async (req, res) => {
  try {
    const { sessionId } = req.params;
    const sessionRef = db.collection("payment_sessions").doc(sessionId);
    const doc = await sessionRef.get();

    if (!doc.exists || doc.data().status !== "pending") {
      return res.status(404).send("<h1>Phiên thanh toán không hợp lệ hoặc đã được xử lý!</h1>");
    }

    const sessionData = doc.data();

    // --- KIỂM TRA BOM HẸN GIỜ ---
    if (new Date() > sessionData.expiresAt.toDate()) {
      await sessionRef.update({ status: "expired" });
      return res.status(410).send("<h1>Phiên thanh toán đã hết hạn! Vui lòng tạo giao dịch mới.</h1>");
    }

    const transactionTime = new Date().toLocaleString('vi-VN');
    
    // --- LẤY THÔNG TIN SẢN PHẨM (NẾU CÓ) ---
    let productInfo = null;
    if (sessionData.type === 'boost_post' && sessionData.relatedId) {
        const productDoc = await db.collection('products').doc(sessionData.relatedId).get();
        if (productDoc.exists) {
            productInfo = productDoc.data();
        }
    }

     await db.runTransaction(async (transaction) => {
      // 1. Cập nhật phiên thanh toán -> 'completed'
      transaction.update(sessionRef, { status: "completed" });
      
      const sessionType = sessionData.type;

      // 2. Thực thi hành động tương ứng
      if (sessionType.startsWith("upgrade_vip")) {
        const packageId = sessionType.split(':')[1];
        const vipPackage = applicationConfig.prices.vipPackages.find(p => p.id === packageId);
        
        if (vipPackage) {
            const userRef = db.collection("users").doc(sessionData.userId);
            const now = new Date();
            const vipExpiresAt = new Date(now.setMonth(now.getMonth() + vipPackage.durationMonths));

            transaction.update(userRef, { 
                isVip: true,
                vipPackageId: packageId, 
                vipExpiresAt: vipExpiresAt 
            });
        }
      } else if (sessionData.type === "boost_post") {
        const postRef = db.collection("products").doc(sessionData.relatedId);
        transaction.update(postRef, { 
            status: "active", 
            updatedAt: new Date() 
        });
      }
       // 3. Ghi nhận vào sổ kế toán
      const transactionRef = db.collection("transactions").doc();
      transaction.set(transactionRef, {
        userId: sessionData.userId,
        type: sessionData.type,
        amount: sessionData.amount,
        relatedId: sessionData.relatedId || null,
        createdAt: new Date(),
        paymentSessionId: sessionId,
      });
    });

    // --- CHUẨN BỊ HTML CHO SẢN PHẨM ---
    let productHtml = '';
    if (productInfo) {
        const imageUrl = (productInfo.imageUrls && productInfo.imageUrls.length > 0) 
            ? productInfo.imageUrls[0] 
            : 'https://via.placeholder.com/100';
            
        productHtml = `
            <div class="product-card">
                <img src="${imageUrl}" alt="Ảnh sản phẩm" />
                <div class="product-info">
                    <div class="product-title">${productInfo.name}</div>
                    <div class="product-id">ID: ${sessionData.relatedId}</div>
                </div>
            </div>
        `;
    }

    // --- TRẢ VỀ GIAO DIỆN HTML ---
     res.send(`
        <!DOCTYPE html>
        <html lang="vi">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>Thanh toán thành công</title>
            <style>
                body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background-color: #f8f9fa; display: flex; justify-content: center; align-items: center; min-height: 100vh; margin: 0; padding: 20px; box-sizing: border-box; }
                .card { background: white; border-radius: 16px; box-shadow: 0 10px 40px rgba(0,0,0,0.1); width: 100%; max-width: 480px; overflow: hidden; text-align: center; }
                .header { background-color: #ffba00; padding: 30px 20px; text-align: center; color: #fff; }
                .icon-circle { width: 60px; height: 60px; background: rgba(255,255,255,0.2); border-radius: 50%; display: flex; align-items: center; justify-content: center; margin: 0 auto 15px; font-size: 30px; font-weight: bold; }
                .header h1 { margin: 0; font-size: 1.5rem; }
                .content { padding: 30px 25px; text-align: left; }
                .details { margin-bottom: 25px; border-bottom: 1px dashed #eee; padding-bottom: 20px; }
                .row { display: flex; justify-content: space-between; margin-bottom: 12px; font-size: 0.95rem; }
                .label { color: #666; }
                .value { font-weight: 600; color: #333; text-align: right; }
                .amount-value { color: #ffba00; font-size: 1.1rem; font-weight: bold; }
                .message { color: #666; font-size: 0.95rem; line-height: 1.5; margin-bottom: 30px; text-align: center; }
                .footer { text-align: center; color: #999; font-size: 0.85rem; margin-top: 20px; padding: 0 25px 25px; }
                .footer p { margin-top: 0; margin-bottom: 5px; }
                .footer img { height: 20px; margin-top: 10px; opacity: 0.7; }
                
                /* STYLE CHO PRODUCT CARD */
                .product-card {
                    display: flex;
                    align-items: center;
                    background-color: #fff8e1; /* Nền vàng nhạt */
                    padding: 15px;
                    border-radius: 10px;
                    margin-bottom: 25px;
                    border: 1px solid #ffe082;
                }
                .product-card img {
                    width: 60px;
                    height: 60px;
                    object-fit: cover;
                    border-radius: 6px;
                    margin-right: 15px;
                    border: 1px solid #ddd;
                }
                .product-info {
                    flex: 1;
                    overflow: hidden;
                }
                .product-title {
                    font-weight: bold;
                    color: #333;
                    margin-bottom: 4px;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
                .product-id {
                    font-size: 0.8rem;
                    color: #666;
                    font-family: monospace;
                }
            </style>
        </head>
        <body>
            <div class="card">
                <div class="header">
                    <div class="icon-circle">✓</div>
                    <h1>Thanh toán thành công!</h1>
                </div>

                <div class="content">
                    <div class="message">
                        Cảm ơn bạn đã sử dụng dịch vụ của chúng tôi. Dưới đây là thông tin giao dịch của bạn.
                    </div>

                    <!-- CHÈN THÔNG TIN SẢN PHẨM VÀO ĐÂY -->
                    ${productHtml}

                    <div class="details">
                        <div class="row">
                            <span class="label">Dịch vụ</span>
                            <span class="value">${ sessionData.type.startsWith('upgrade_vip') ? 'Nâng cấp tài khoản VIP' : 'Đẩy tin đăng' }</span>
                        </div>
                        <div class="row">
                            <span class="label">Số tiền</span>
                            <span class="value amount-value">${ sessionData.amount.toLocaleString() } VNĐ</span>
                        </div>
                        <div class="row" style="margin-top: 20px;">
                            <span class="label">Mã giao dịch</span>
                            <span class="value">${sessionId.slice(0, 8)}...</span>
                        </div>
                        <div class="row">
                            <span class="label">Thời gian</span>
                            <span class="value">${transactionTime}</span>
                        </div>
                        <div class="row">
                            <span class="label">Phương thức</span>
                            <span class="value">QR Pay</span>
                        </div>
                    </div>

                    <div class="footer">
                        <p>Vui lòng quay lại tab cũ trên máy tính của bạn để tiếp tục.</p>
                        <p>&copy; ${new Date().getFullYear()} RaoVat24H</p>
                        <img src="https://res.cloudinary.com/diewxgrc6/image/upload/v1761580683/raovat24h_header_logo_okqefn.png" alt="Logo" />
                    </div>
                </div>
            </div>
        </body>
        </html>
    `);
  } catch (error) {
    console.error("Lỗi GET /confirm/:sessionId:", error);
    res.status(500).send("<h1>Đã xảy ra lỗi không mong muốn. Vui lòng thử lại.</h1>");
  }
});

module.exports = router;
