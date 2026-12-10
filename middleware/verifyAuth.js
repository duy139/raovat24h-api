const admin = require("firebase-admin");
const db = require("../config/firebaseAdminConfig");

const verifyAuth = async (req, res, next) => {
  const token = req.headers.authorization?.split("Bearer ")[1];

  if (!token) {
    return res.status(401).json({ message: "Không tìm thấy token xác thực. Truy cập bị từ chối." });
  }

  try {
    const decodedToken = await admin.auth().verifyIdToken(token);
    const userDoc = await db.collection("users").doc(decodedToken.uid).get();

    if (!userDoc.exists) {
        return res.status(404).json({ message: "Không tìm thấy thông tin người dùng trong hệ thống." });
    }
    
    const userData = userDoc.data();
    
    // GẮN THÔNG TIN ADMIN VÀO REQUEST
    req.user = {
      uid: decodedToken.uid,
      email: decodedToken.email,
      role: userData.role || 'user', // Lấy role từ DB
      displayName: userData.displayName || 'Người dùng ẩn danh' // Lấy tên hiển thị
    };

    // ĐẶC BIỆT: CHECK COI NÓ CÓ PHẢI ADMIN KHÔNG
    if (req.user.role !== 'admin') {
        return res.status(403).json({ message: "Bạn không có quyền quản trị viên để thực hiện thao tác này." });
    }

    next();
  } catch (error) {
    console.error("Lỗi xác thực token:", error);
    return res.status(403).json({ message: "Token hết hạn." });
  }
};

module.exports = verifyAuth;