// raovat-api/routes/users.js

const express = require('express');
const router = express.Router();
const db = require('../config/firebaseAdminConfig');
const authMiddleware = require('../middleware/authMiddleware');
const admin = require('firebase-admin'); 
/**
 * @swagger
 * tags:
 *   name: Users
 *   description: API quản lý người dùng
 */

// ==========================================================
// ===               PUBLIC ROUTE (AI CŨNG GỌI ĐƯỢC)                 ===
// ==========================================================

/**
 * @swagger
 * /api/users/{id}:
 *   get:
 *     summary: Lấy thông tin công khai của một người dùng
 *     tags: [Users]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string }}]
 *     responses:
 *       200: { description: 'Trả về thông tin công khai của user.' }
 *       404: { description: 'Không tìm thấy người dùng.' }
 */
router.get('/:id', async (req, res) => {
    try {
        const doc = await db.collection('users').doc(req.params.id).get();
        if (!doc.exists) return res.status(404).json({ message: "Không tìm thấy người dùng" });

        const userData = doc.data();

        // Trả về các thông tin công khai an toàn
        res.status(200).json({ 
            uid: doc.id, 
            displayName: userData.displayName,
            avatarUrl: userData.avatarUrl,
            createdAt: userData.createdAt,
            lastUsedAddress: userData.lastUsedAddress,
            bio: userData.bio,
            isVip: userData.isVip || false, // <<< QUAN TRỌNG: Trả về isVip
            // rating, followers... nếu có sau này
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// ==========================================================
// ===               PRIVATE ROUTE (CẦN ĐĂNG NHẬP)                ===
// ==========================================================

/**
 * @swagger
 * /api/users:
 *   put:
 *     summary: User tự cập nhật thông tin hồ sơ của chính mình
 *     tags: [Users]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               displayName: { type: string }
 *               phoneNumber: { type: string }
 *               bio: { type: string }
 *     responses:
 *       200: { description: 'Cập nhật hồ sơ thành công.' }
 */
router.put('/', authMiddleware, async (req, res) => {
    try {
        const { uid } = req.user; 
        // --- THÊM avatarUrl VÀO ĐÂY ---
          const { displayName, phoneNumber, bio, avatarUrl, isProfileSetup } = req.body; 
        const userRef = db.collection('users').doc(uid);

        // Tạo object updates, chỉ thêm những field có giá trị
        const updates = {};
        if (displayName !== undefined) updates.displayName = displayName;
        if (phoneNumber !== undefined) updates.phoneNumber = phoneNumber;
        if (bio !== undefined) updates.bio = bio;
        if (avatarUrl !== undefined) updates.avatarUrl = avatarUrl; 
          if (isProfileSetup !== undefined) updates.isProfileSetup = isProfileSetup;
        
        // Nếu không có gì để update thì thôi
        if (Object.keys(updates).length === 0) {
             return res.status(400).json({ message: "Không có thông tin nào để cập nhật" });
        }

        await userRef.update(updates);
        res.status(200).json({ message: "Cập nhật hồ sơ thành công" });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

/**
 * @swagger
 * /api/users/like:
 *   post:
 *     summary: Thích một tin đăng
 *     tags: [Users]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, properties: { postId: { type: string } } }
 *     responses:
 *       200: { description: 'Đã thích tin đăng.' }
 */
router.post('/like', authMiddleware, async (req, res) => {
    try {
        const { uid } = req.user;
        const { postId } = req.body;
        if (!postId) return res.status(400).json({ message: "Thiếu ID tin đăng." });

        const userRef = db.collection('users').doc(uid);
        // Dùng FieldValue.arrayUnion để thêm postId vào mảng mà không bị trùng lặp
        await userRef.update({
            likedPosts: admin.firestore.FieldValue.arrayUnion(postId)
        });

        res.status(200).json({ message: 'Đã thích tin đăng.' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

/**
 * @swagger
 * /api/users/unlike:
 *   post:
 *     summary: Bỏ thích một tin đăng
 *     tags: [Users]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, properties: { postId: { type: string } } }
 *     responses:
 *       200: { description: 'Đã bỏ thích tin đăng.' }
 */
router.post('/unlike', authMiddleware, async (req, res) => {
    try {
        const { uid } = req.user;
        const { postId } = req.body;
        if (!postId) return res.status(400).json({ message: "Thiếu ID tin đăng." });
        
        const userRef = db.collection('users').doc(uid);
        // Dùng FieldValue.arrayRemove để xóa postId khỏi mảng
        await userRef.update({
            likedPosts: admin.firestore.FieldValue.arrayRemove(postId)
        });
        
        res.status(200).json({ message: 'Đã bỏ thích tin đăng.' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});
/**
 * @swagger
 * /api/users/profile/subscriptions:
 *   get:
 *     summary: Lấy danh sách danh mục user đang theo dõi
 *     tags: [Users]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: 'Trả về danh sách danh mục theo dõi.' }
 */
router.get('/profile/subscriptions', authMiddleware, async (req, res) => {
    try {
        const { uid } = req.user;
        const doc = await db.collection('users').doc(uid).get();
        if (!doc.exists) return res.status(404).json({ message: "Không tìm thấy user" });

        const data = doc.data();
        res.status(200).json({ 
            subscribedCategories: data.subscribedCategories || [],
            lastCheckedNotificationsAt: data.lastCheckedNotificationsAt || null
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

/**
 * @swagger
 * /api/users/profile/subscriptions:
 *   put:
 *     summary: Cập nhật danh sách danh mục theo dõi
 *     tags: [Users]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: 
 *             type: object
 *             properties:
 *               subscribedCategories: { type: array, items: { type: string } }
 *     responses:
 *       200: { description: 'Cập nhật thành công.' }
 */
router.put('/profile/subscriptions', authMiddleware, async (req, res) => {
    try {
        const { uid } = req.user;
        const { subscribedCategories } = req.body;
        
        if (!Array.isArray(subscribedCategories)) {
            return res.status(400).json({ message: "subscribedCategories phải là một mảng." });
        }

        const userRef = db.collection('users').doc(uid);
        await userRef.update({
            subscribedCategories: subscribedCategories
        });

        res.status(200).json({ message: 'Cập nhật danh sách theo dõi thành công.', subscribedCategories });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

module.exports = router;