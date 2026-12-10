/**
 * @file routes/notifications.js
 * @description API xử lý các yêu cầu liên quan đến thông báo tin đăng mới.
 * Sử dụng giải pháp Pull-based (Kéo dữ liệu chủ động) từ phía Client thông qua kỹ thuật Polling.
 * Giúp tối ưu hóa hạn ngạch (quota) đọc/ghi của Google Firestore so với phương pháp Realtime (Push-based).
 * 
 * Luồng hoạt động:
 * 1. Client định kỳ (ví dụ 60s) gọi GET /api/notifications.
 * 2. Server kiểm tra danh mục người dùng đã đăng ký (`subscribedCategories`) và mốc thời gian lần cuối xem thông báo (`lastCheckedNotificationsAt`).
 * 3. Server truy vấn các tin đăng mới tạo có mốc thời gian lớn hơn `lastCheckedNotificationsAt` để trả về cho Client.
 */

const express = require('express');
const router = express.Router();
const db = require('../config/firebaseAdminConfig');
const authMiddleware = require('../middleware/authMiddleware');
const admin = require('firebase-admin');

/**
 * @swagger
 * tags:
 *   name: Notifications
 *   description: API quản lý thông báo đẩy/kéo (Pull-based)
 */

/**
 * @swagger
 * /api/notifications:
 *   get:
 *     summary: Lấy danh sách tin đăng mới (Pull-based notification)
 *     description: Lấy các tin đăng mới nhất thuộc các danh mục người dùng đã theo dõi, tính từ lần cuối kiểm tra.
 *     tags: [Notifications]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: 'Trả về danh sách các sản phẩm mới và tổng số đếm.' }
 */
router.get('/', authMiddleware, async (req, res) => {
    try {
        const { uid } = req.user;
        const userDoc = await db.collection('users').doc(uid).get();
        if (!userDoc.exists) return res.status(404).json({ message: "Không tìm thấy user" });

        const userData = userDoc.data();
        const subscribedCategories = userData.subscribedCategories || [];
        
        // Nếu user không theo dõi gì thì báo không có tin
        if (subscribedCategories.length === 0) {
            return res.status(200).json({ unreadCount: 0, newProducts: [] });
        }

        // Lấy mốc thời gian lần cuối check thông báo.
        // Nếu chưa từng check, lấy mốc cách đây 24 tiếng.
        let lastChecked = userData.lastCheckedNotificationsAt;
        if (!lastChecked) {
            const yesterday = new Date();
            yesterday.setHours(yesterday.getHours() - 24);
            lastChecked = admin.firestore.Timestamp.fromDate(yesterday);
        }

        const lastCheckedMillis = lastChecked._seconds 
            ? lastChecked._seconds * 1000 
            : new Date(lastChecked).getTime();

        let allProducts = [];

        // Firestore hỗ trợ 'in' tối đa 10 phần tử mỗi query. Chia chunk.
        for (let i = 0; i < subscribedCategories.length; i += 10) {
            const chunk = subscribedCategories.slice(i, i + 10);
            const snap = await db.collection('products')
                .where('status', '==', 'active')
                .where('category', 'in', chunk)
                .limit(100) // Tránh quá tải
                .get();

            snap.docs.forEach(doc => {
                const p = doc.data();
                const createdAtMillis = p.createdAt?._seconds 
                    ? p.createdAt._seconds * 1000 
                    : new Date(p.createdAt || 0).getTime();
                
                // Lọc những tin tạo ra sau lần cuối kiểm tra và không phải do chính user này đăng
                if (createdAtMillis > lastCheckedMillis && p.authorId !== uid) {
                    allProducts.push({ id: doc.id, ...p, createdAtMillis });
                }
            });
        }

        // Sắp xếp các tin mới nhất lên đầu
        allProducts.sort((a, b) => b.createdAtMillis - a.createdAtMillis);

        // Giới hạn trả về top 30 tin mới nhất để nhẹ payload
        const recentNewProducts = allProducts.slice(0, 30);

        res.status(200).json({
            unreadCount: allProducts.length,
            newProducts: recentNewProducts
        });
    } catch (error) {
        console.error("Lỗi lấy thông báo:", error);
        res.status(500).json({ message: error.message });
    }
});

/**
 * @swagger
 * /api/notifications/read:
 *   post:
 *     summary: Đánh dấu đã đọc tất cả thông báo
 *     description: Cập nhật mốc thời gian lastCheckedNotificationsAt thành hiện tại.
 *     tags: [Notifications]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: 'Đã đánh dấu đã đọc.' }
 */
router.post('/read', authMiddleware, async (req, res) => {
    try {
        const { uid } = req.user;
        await db.collection('users').doc(uid).update({
            lastCheckedNotificationsAt: admin.firestore.FieldValue.serverTimestamp()
        });

        res.status(200).json({ message: 'Đã cập nhật mốc thời gian xem thông báo.' });
    } catch (error) {
        console.error("Lỗi cập nhật đã đọc:", error);
        res.status(500).json({ message: error.message });
    }
});

module.exports = router;
