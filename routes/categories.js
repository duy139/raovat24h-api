// raovat-api/routes/categories.js

const express = require('express');
const router = express.Router();
const db = require('../config/firebaseAdminConfig');
const authMiddleware = require('../middleware/authMiddleware');
// Mình sẽ tạo middleware này sau, chuyên để check role Admin
// const adminMiddleware = require('../middleware/adminMiddleware');

/**
 * @swagger
 * tags:
 *   name: Categories
 *   description: API quản lý danh mục sản phẩm
 */

// ==========================================================
// ===                PUBLIC ROUTE (AI CŨNG GỌI ĐƯỢC)                ===
// ==========================================================

/**
 * @swagger
 * /api/categories:
 *   get:
 *     summary: Lấy toàn bộ cấu trúc danh mục
 *     tags: [Categories]
 *     responses:
 *       200:
 *         description: Trả về một mảng chứa tất cả các danh mục và cấu trúc của chúng.
 */
router.get('/', async (req, res) => {
    try {
        const snapshot = await db.collection('categories').orderBy('label').get();
        const categories = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        res.status(200).json(categories);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});


// ==========================================================
// ===      ADMIN-ONLY ROUTES (CHỈ ADMIN MỚI ĐƯỢC CHẠM VÀO)      ===
// ==========================================================
// LƯU Ý: Tạm thời mình sẽ dùng authMiddleware, sau này sẽ thay bằng adminMiddleware xịn hơn

/**
 * @swagger
 * /api/categories:
 *   post:
 *     summary: (Admin) Tạo một danh mục lớn mới
 *     tags: [Categories]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, description: "Dữ liệu của danh mục mới" }
 *     responses:
 *       201: { description: 'Tạo danh mục thành công.' }
 */
router.post('/', authMiddleware, async (req, res) => {
    try {
        const newCategoryData = req.body;
        // Dùng `value` làm ID cho dễ quản lý
        const docRef = db.collection('categories').doc(newCategoryData.value);
        await docRef.set(newCategoryData);
        res.status(201).json({ id: docRef.id, ...newCategoryData });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

/**
 * @swagger
 * /api/categories/{id}:
 *   put:
 *     summary: (Admin) Cập nhật một danh mục
 *     tags: [Categories]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string }}]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, description: "Dữ liệu cần cập nhật" }
 *     responses:
 *       200: { description: 'Cập nhật thành công.' }
 */
router.put('/:id', authMiddleware, async (req, res) => {
    try {
        const categoryId = req.params.id;
        const updatedData = req.body;
        await db.collection('categories').doc(categoryId).update(updatedData);
        res.status(200).json({ message: "Cập nhật danh mục thành công" });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

/**
 * @swagger
 * /api/categories/{id}:
 *   delete:
 *     summary: (Admin) Xóa một danh mục
 *     tags: [Categories]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string }}]
 *     responses:
 *       200: { description: 'Xóa thành công.' }
 */
router.delete('/:id', authMiddleware, async (req, res) => {
    try {
        const categoryId = req.params.id;
        // Cẩn thận: Xóa danh mục có thể cần xử lý các sản phẩm liên quan
        // Cho đồ án, mình cứ xóa thẳng tay
        await db.collection('categories').doc(categoryId).delete();
        res.status(200).json({ message: "Đã xóa danh mục" });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});


module.exports = router;