/**
 * @file routes/behavior.js
 * @description API ghi nhận các sự kiện hành vi của người dùng (như view, like, search, chat, call_click).
 * Dữ liệu hành vi này được lưu trữ trong Firestore làm tập dữ liệu huấn luyện (Training Set)
 * cho các thuật toán gợi ý sản phẩm (KNN và Naive Bayes).
 */

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');
const db = require('../config/firebaseAdminConfig');

/**
 * Bộ nhớ đệm (Cache Map) lưu các sự kiện gần đây trên backend.
 * Khóa (Key) là chuỗi kết hợp `userId_productId_eventType` để chống trùng lặp sự kiện (Debounce/Deduplication)
 * trong khoảng thời gian ngắn (ví dụ: client gửi nhiều request click liên tục).
 */
const recentBackendEvents = new Map();

// Định kỳ dọn dẹp bộ nhớ đệm chống rò rỉ bộ nhớ
setInterval(() => {
    const now = Date.now();
    for (const [key, timestamp] of recentBackendEvents.entries()) {
        if (now - timestamp > 10000) { // Giữ trong 10 giây
            recentBackendEvents.delete(key);
        }
    }
}, 30000);

/**
 * @swagger
 * tags:
 *   name: Behavior
 *   description: API ghi nhận hành vi người dùng (Tracking)
 */

// Middleware tùy chọn giải mã Firebase ID token để xác thực người dùng
const optionalAuth = async (req, res, next) => {
    const token = req.headers.authorization?.split('Bearer ')[1];
    if (token) {
        try {
            const decodedToken = await admin.auth().verifyIdToken(token);
            req.user = decodedToken;
        } catch (error) {
            // Nếu token sai hoặc hết hạn, ta vẫn tiếp tục ghi nhận dưới dạng vô danh thay vì chặn lại
            console.warn("Cảnh báo: ID Token không hợp lệ trong yêu cầu tracking:", error.message);
        }
    }
    next();
};

/**
 * @swagger
 * /api/behavior/log:
 *   post:
 *     summary: Ghi nhận sự kiện hành vi của người dùng
 *     tags: [Behavior]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - eventType
 *             properties:
 *               eventType:
 *                 type: string
 *                 example: "view_product"
 *               eventData:
 *                 type: object
 *                 example: { "productId": "123", "name": "iPhone 15 Pro Max" }
 *               sessionId:
 *                 type: string
 *                 example: "sess_xyz123"
 *               deviceInfo:
 *                 type: object
 *                 example: { "browser": "Chrome", "os": "Windows 11" }
 *     responses:
 *       200:
 *         description: Ghi nhận thành công.
 *       400:
 *         description: Thiếu thông tin bắt buộc.
 *       500:
 *         description: Lỗi hệ thống khi ghi log.
 */
router.post('/log', optionalAuth, async (req, res) => {
    try {
        const { eventType, eventData, sessionId, deviceInfo } = req.body;

        if (!eventType) {
            return res.status(400).json({ message: "Thiếu thông tin eventType bắt buộc." });
        }

        const userId = req.user?.uid || req.body.userId || 'anonymous';
        const sessionIdStr = sessionId || 'unknown';

        // --- CHỐNG TRÙNG LẶP SỰ KIỆN TRÊN BACKEND (DEDUPLICATION) ---
        // Nếu cùng một user/session gửi cùng một loại sự kiện với cùng eventData trong vòng 5 giây
        const eventKey = `${userId}:${sessionIdStr}:${eventType}:${JSON.stringify(eventData)}`;
        const now = Date.now();
        if (recentBackendEvents.has(eventKey)) {
            const lastTime = recentBackendEvents.get(eventKey);
            if (now - lastTime < 5000) {
                // Sự kiện lặp, bỏ qua không ghi nhưng vẫn trả về 200 để client yên tâm
                return res.status(200).json({ success: true, duplicated: true });
            }
        }
        recentBackendEvents.set(eventKey, now);

        const timestamp = new Date().toISOString();

        const logEntry = {
            timestamp,
            userId,
            sessionId: sessionIdStr,
            eventType,
            eventData: eventData || {},
            deviceInfo: deviceInfo || {}
        };

        // 1. Ghi log lên Firestore
        try {
            await db.collection('behavior_logs').add({
                ...logEntry,
                createdAt: admin.firestore.FieldValue.serverTimestamp()
            });
        } catch (dbErr) {
            console.error("Lỗi khi ghi log lên Firestore (vẫn tiếp tục ghi local):", dbErr.message);
        }

        // 2. Ghi log xuống local file (.jsonl)
        const today = new Date().toISOString().split('T')[0];
        const logsDir = path.join(__dirname, '../logs');

        // Tạo thư mục logs nếu chưa tồn tại
        if (!fs.existsSync(logsDir)) {
            fs.mkdirSync(logsDir, { recursive: true });
        }

        const logFilePath = path.join(logsDir, `behavior-${today}.jsonl`);

        // Ghi dòng JSON Lines (kết thúc bằng dấu xuống dòng \n)
        fs.appendFileSync(logFilePath, JSON.stringify(logEntry) + '\n', 'utf8');

        res.status(200).json({ success: true });
    } catch (error) {
        console.error("Lỗi khi ghi log hành vi người dùng:", error);
        res.status(500).json({ message: "Lỗi hệ thống khi xử lý log." });
    }
});

/**
 * @swagger
 * /api/behavior/simulation-data:
 *   get:
 *     summary: Lấy dữ liệu logs thực tế phục vụ cho trang mô phỏng thuật toán
 *     tags: [Behavior]
 *     responses:
 *       200:
 *         description: Trả về danh sách logs cùng các userId/sessionId độc nhất.
 */
router.get('/simulation-data', async (req, res) => {
    try {
        const ml = require('../config/mlRecommender');
        const allLogs = await ml.readAllLogs(5);

        const userIds = new Set();
        const sessionIds = new Set();

        allLogs.forEach(log => {
            if (log.userId && log.userId !== 'anonymous') {
                userIds.add(log.userId);
            }
            if (log.sessionId && log.sessionId !== 'unknown') {
                sessionIds.add(log.sessionId);
            }
        });

        res.status(200).json({
            allLogs,
            userIds: Array.from(userIds),
            sessionIds: Array.from(sessionIds)
        });
    } catch (error) {
        console.error("Lỗi khi tải dữ liệu mô phỏng:", error);
        res.status(500).json({ message: "Lỗi hệ thống khi tải dữ liệu mô phỏng." });
    }
});

module.exports = router;
