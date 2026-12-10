/**
 * @file routes/chat.js
 * @description API hỗ trợ truy vấn thông tin hội thoại chat giữa người mua và người bán.
 * Hỗ trợ các chức năng: lấy danh sách các phòng chat hiện có của người dùng,
 * và lấy lịch sử toàn bộ tin nhắn trong một phòng chat cụ thể.
 * (Việc gửi tin nhắn thời gian thực được xử lý qua Firestore Socket/SDK ở Client).
 */

const express = require("express");
const router = express.Router();
const db = require("../config/firebaseAdminConfig");
const authMiddleware = require("../middleware/authMiddleware");

/**
 * @swagger
 * tags:
 *   name: Chat
 *   description: API (chỉ đọc) để tra cứu thông tin các cuộc trò chuyện
 */

/**
 * @swagger
 * /api/chat/rooms:
 *   get:
 *     summary: Lấy danh sách các phòng chat của người dùng đã đăng nhập
 *     tags: [Chat]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Trả về một mảng các phòng chat.
 */
router.get("/rooms", authMiddleware, async (req, res) => {
  try {
    const { uid } = req.user;
    const chatroomsRef = db.collection("chatrooms");
    const snapshot = await chatroomsRef
      .where("members", "array-contains", uid)
      .orderBy("updatedAt", "desc")
      .get();

    const chatrooms = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));
    res.status(200).json(chatrooms);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

/**
 * @swagger
 * /api/chat/rooms/{id}/messages:
 *   get:
 *     summary: Lấy lịch sử tin nhắn của một phòng chat cụ thể
 *     tags: [Chat]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *         description: ID của phòng chat
 *     responses:
 *       200:
 *         description: Trả về một mảng các tin nhắn.
 *       403:
 *         description: Không có quyền xem phòng chat này.
 */
router.get("/rooms/:id/messages", authMiddleware, async (req, res) => {
  try {
    const { uid } = req.user;
    const chatroomId = req.params.id;

    // Kiểm tra xem user có phải là thành viên của phòng chat không
    const chatroomDoc = await db.collection("chatrooms").doc(chatroomId).get();
    if (!chatroomDoc.exists || !chatroomDoc.data().members.includes(uid)) {
      return res
        .status(403)
        .json({ message: "Bạn không có quyền truy cập vào phòng chat này nha." });
    }

    const messagesRef = db
      .collection("chatrooms")
      .doc(chatroomId)
      .collection("messages");
    const snapshot = await messagesRef.orderBy("createdAt", "asc").get();

    const messages = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));
    res.status(200).json(messages);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
