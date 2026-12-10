// raovat-api/routes/locations.js
// 🔥 PHIÊN BẢN KẾT HỢP: Giữ Swagger + Bỏ qua lỗi SSL

const express = require('express');
const axios = require('axios');
const https = require('https'); // Dùng để tạo HTTPS Agent "liều lĩnh"
const router = express.Router();

const API_BASE_URL = 'https://provinces.open-api.vn/api';

/**
 * @swagger
 * tags:
 *   name: Locations
 *   description: API tra cứu địa chỉ hành chính Việt Nam
 */

// --- TẠO RA PHIÊN BẢN AXIOS "LIỀU LĨNH" ---
const axiosInstance = axios.create({
    httpsAgent: new https.Agent({
        rejectUnauthorized: false // ⚠️ Bỏ qua kiểm tra chứng chỉ SSL
    })
});
// --- HẾT PHẦN LIỀU LĨNH ---


/**
 * @swagger
 * /api/locations/provinces:
 *   get:
 *     summary: Lấy danh sách tất cả Tỉnh/Thành phố
 *     tags: [Locations]
 *     responses:
 *       200:
 *         description: Trả về một mảng các tỉnh/thành phố.
 */
router.get('/provinces', async (req, res) => {
    try {
        const response = await axiosInstance.get(`${API_BASE_URL}/p/`);
        res.status(200).json(response.data);
    } catch (error) {
        console.error("❌ Lỗi khi gọi API tỉnh/thành:", error.message);
        res.status(500).json({ message: 'Không thể lấy dữ liệu tỉnh/thành phố' });
    }
});


/**
 * @swagger
 * /api/locations/districts/{provinceCode}:
 *   get:
 *     summary: Lấy danh sách Quận/Huyện của một Tỉnh/TP
 *     tags: [Locations]
 *     parameters:
 *       - in: path
 *         name: provinceCode
 *         required: true
 *         schema:
 *           type: integer
 *         description: Mã của Tỉnh/Thành phố
 *     responses:
 *       200:
 *         description: Trả về một mảng các quận/huyện.
 */
router.get('/districts/:provinceCode', async (req, res) => {
    try {
        const { provinceCode } = req.params;
        const response = await axiosInstance.get(`${API_BASE_URL}/p/${provinceCode}?depth=2`);
        res.status(200).json(response.data.districts || []);
    } catch (error) {
        console.error("❌ Lỗi khi gọi API quận/huyện:", error.message);
        res.status(500).json({ message: 'Không thể lấy dữ liệu quận/huyện' });
    }
});


/**
 * @swagger
 * /api/locations/wards/{districtCode}:
 *   get:
 *     summary: Lấy danh sách Phường/Xã của một Quận/Huyện
 *     tags: [Locations]
 *     parameters:
 *       - in: path
 *         name: districtCode
 *         required: true
 *         schema:
 *           type: integer
 *         description: Mã của Quận/Huyện
 *     responses:
 *       200:
 *         description: Trả về một mảng các phường/xã.
 */
router.get('/wards/:districtCode', async (req, res) => {
    try {
        const { districtCode } = req.params;
        const response = await axiosInstance.get(`${API_BASE_URL}/d/${districtCode}?depth=2`);
        res.status(200).json(response.data.wards || []);
    } catch (error) {
        console.error("❌ Lỗi khi gọi API phường/xã:", error.message);
        res.status(500).json({ message: 'Không thể lấy dữ liệu phường/xã' });
    }
});

module.exports = router;
