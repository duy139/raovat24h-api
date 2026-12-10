/**
 * @file routes/comments.js
 * @description API xử lý các bình luận (comments) trên từng bài đăng sản phẩm.
 * Hỗ trợ các chức năng: lấy danh sách bình luận, viết bình luận mới, sửa đổi bình luận,
 * và xóa bình luận bằng cơ chế xóa mềm (soft delete - thay thế nội dung thành thông báo đã bị xóa).
 */

const express = require('express');
const router = express.Router();
const db = require('../config/firebaseAdminConfig');
const authMiddleware = require('../middleware/authMiddleware');

/**
 * @swagger
 * tags:
 *   name: Comments
 *   description: API quản lý bình luận
 */

/**
 * @swagger
 * /api/comments/{postId}:
 *   get:
 *     summary: Lấy danh sách bình luận của một tin đăng
 *     tags: [Comments]
 *     parameters: [{ in: path, name: postId, required: true, schema: { type: string } }]
 *     responses:
 *       200: { description: 'Danh sách bình luận.' }
 */
router.get('/:postId', async (req, res) => {
    try {
        const { postId } = req.params;
        const snapshot = await db.collection('comments')
            .where('postId', '==', postId)
            .orderBy('createdAt', 'desc')
            .get();
        
        const comments = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        res.status(200).json(comments);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

/**
 * @swagger
 * /api/comments:
 *   post:
 *     summary: Đăng bình luận mới
 *     tags: [Comments]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               postId: { type: string }
 *               content: { type: string }
 *     responses:
 *       201: { description: 'Bình luận thành công.' }
 */
router.post('/', authMiddleware, async (req, res) => {
    try {
        const { uid } = req.user;
        const { postId, content } = req.body;

        if (!content || !content.trim()) {
            return res.status(400).json({ message: "Nội dung bình luận không được để trống." });
        }

        // Lấy thông tin user để lưu vào comment (snapshot dữ liệu người dùng tại thời điểm comment)
        const userDoc = await db.collection('users').doc(uid).get();
        const userData = userDoc.data();

        const newComment = {
            postId,
            userId: uid,
            userDisplayName: userData.displayName || 'Người dùng',
            userAvatarUrl: userData.avatarUrl || '',
            content: content.trim(),
            createdAt: new Date()
        };

        const docRef = await db.collection('comments').add(newComment);
        res.status(201).json({ id: docRef.id, ...newComment });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

/**
 * @swagger
 * /api/comments/{commentId}:
 *   put:
 *     summary: Chỉnh sửa bình luận
 *     tags: [Comments]
 *     security: [{ bearerAuth: [] }]
 */
router.put('/:commentId', authMiddleware, async (req, res) => {
    try {
        const { uid } = req.user;
        const { commentId } = req.params;
        const { content } = req.body;

        if (!content || !content.trim()) return res.status(400).json({ message: "Nội dung trống" });

        const commentRef = db.collection('comments').doc(commentId);
        const doc = await commentRef.get();

        if (!doc.exists) return res.status(404).json({ message: "Comment không tồn tại" });
        if (doc.data().userId !== uid) return res.status(403).json({ message: "Bạn không phải chủ nhân bình luận này nha!" });

        const updateData = {
            content: content.trim(),
            isEdited: true, // Đánh dấu đã sửa
            updatedAt: new Date()
        };

        await commentRef.update(updateData);
        res.status(200).json({ id: commentId, ...doc.data(), ...updateData });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

/**
 * @swagger
 * /api/comments/{commentId}:
 *   delete:
 *     summary: Xóa bình luận (Soft delete)
 *     tags: [Comments]
 *     security: [{ bearerAuth: [] }]
 */
router.delete('/:commentId', authMiddleware, async (req, res) => {
    try {
        const { uid } = req.user;
        const { commentId } = req.params;

        const commentRef = db.collection('comments').doc(commentId);
        const doc = await commentRef.get();

        if (!doc.exists) return res.status(404).json({ message: "Comment không tồn tại" });
        
        // Cho phép chính chủ HOẶC Admin xóa
        // Ở đây tạm thời chỉ check chính chủ
        if (doc.data().userId !== uid) return res.status(403).json({ message: "Bạn không có quyền xóa bình luận này nhé!" });

        // Soft delete: Cập nhật nội dung và đánh dấu đã xóa
        const updateData = {
            content: "Bình luận đã bị xóa.",
            isDeleted: true
        };

        await commentRef.update(updateData);
        res.status(200).json({ id: commentId, ...doc.data(), ...updateData });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

module.exports = router;