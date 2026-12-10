// raovat-api/middleware/authMiddleware.js
const admin = require('firebase-admin');

const authMiddleware = async (req, res, next) => {
    // 1. Lấy token từ header
    const token = req.headers.authorization?.split('Bearer ')[1];

    // 2. Kiểm tra xem có token không
    if (!token) {
        return res.status(401).json({ message: 'Không có token xác thực, vui lòng đăng nhập.' });
    }

    try {
        // 3. Dùng "chìa khóa vạn năng" của Admin SDK để giải mã token
        const decodedToken = await admin.auth().verifyIdToken(token);
        
        // 4. Gắn thông tin user đã được giải mã vào request để các API sau có thể dùng
        req.user = decodedToken; 
        
        // 5. Mở cổng cho đi tiếp
        next(); 
    } catch (error) {
        // 6. Nếu token hết hạn hoặc không hợp lệ, từ chối truy cập và trả về lỗi
        console.error('Lỗi xác thực token:', error);
        return res.status(403).json({ message: 'Token không hợp lệ hoặc đã hết hạn.' });
    }
};

module.exports = authMiddleware;