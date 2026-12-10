// raovat-api/routes/admin.js

const express = require("express");
const router = express.Router();
const db = require("../config/firebaseAdminConfig");
const admin = require("firebase-admin");
const verifyAuth = require('../middleware/verifyAuth');
const algoliaIndex = require('../config/algoliaClient');
/**
 * HÀM TIỆN ÍCH TẠO LOG - GỌI LÀ CÓ LOG
 */
const createLogEntry = async ({ action, targetType, targetId, reason, moderatorId, moderatorName }) => {
    try {
        await db.collection('moderation_logs').add({
            action,
            targetType,
            targetId,
            reason: reason || 'Không có lý do cụ thể.',
            moderatorId,
            moderatorName,
            createdAt: admin.firestore.FieldValue.serverTimestamp()
        });
        console.log(`[LOG] Admin ${moderatorName} (${moderatorId}) đã ${action} đối tượng ${targetType}:${targetId}`);
    } catch (error) {
        console.error("❌ UI DA LỖI GHI LOG RỒI NÈ:", error);
    }
}

const convertDateToTimestamp = (dateField) => {
    if (!dateField) return new Date().getTime();
    if (typeof dateField.toMillis === 'function') return dateField.toMillis();
    if (dateField instanceof Date) return dateField.getTime();
    if (typeof dateField === 'string') {
        const parsedDate = new Date(dateField);
        if (!isNaN(parsedDate)) return parsedDate.getTime();
    }
    return new Date().getTime();
};


// --- HÀM TIỆN ÍCH: Gom nhóm dữ liệu theo tháng (6 tháng gần nhất) ---
// --- HÀM TIỆN ÍCH ĐA NĂNG: Đếm số lượng HOẶC Tính tổng giá trị ---
const getGrowthData = (collectionData, valueField = null) => {
    const months = [];
    const data = [];
    const now = new Date();
    
    for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const monthKey = `${d.getMonth() + 1}/${d.getFullYear()}`;
        months.push(monthKey);
        data.push(0);
    }

    collectionData.forEach(item => {
        if (!item.createdAt) return;
        
        let date;
        if (item.createdAt.toDate) {
             date = item.createdAt.toDate();
        } else if (item.createdAt._seconds) {
             date = new Date(item.createdAt._seconds * 1000);
        } else {
             date = new Date(item.createdAt);
        }

        const itemMonthKey = `${date.getMonth() + 1}/${date.getFullYear()}`;
        const index = months.indexOf(itemMonthKey);
        
        if (index !== -1) {
            if (valueField) {
                // Nếu có valueField (ví dụ 'amount'), cộng dồn giá trị
                data[index] += (item[valueField] || 0);
            } else {
                // Nếu không, chỉ đếm số lượng
                data[index]++;
            }
        }
    });

    return { labels: months, data: data };
};


/**
 * @swagger
 * tags:
 *   name: Admin
 *   description: API đặc quyền cho Quản trị viên
 */

router.use(verifyAuth);

/**
 * @swagger
 * /api/admin/stats:
 *   get:
 *     summary: Lấy các số liệu thống kê cho Dashboard
 *     tags: [Admin]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: 'Trả về object chứa các số liệu.' }
 */
router.get("/stats", async (req, res) => {
  try {
    const [usersSnapshot, postsSnapshot, transactionsSnapshot, categoriesSnapshot] =
      await Promise.all([
        db.collection("users").get(),
        db.collection("products").get(),
        db.collection("transactions").get(),
        db.collection("categories").get()
      ]);

    const allUsers = usersSnapshot.docs.map(doc => doc.data());
    const allPosts = postsSnapshot.docs.map(doc => doc.data());
    const allTransactions = transactionsSnapshot.docs.map(doc => doc.data());
    const categories = categoriesSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

    // 1. Thống kê trạng thái tin đăng (Pie Chart)
    const statusCounts = allPosts.reduce((acc, post) => {
      acc[post.status] = (acc[post.status] || 0) + 1;
      return acc;
    }, {});

    // 2. Thống kê phân loại User (Pie Chart MỚI)
    const userTypeCounts = {
        vip: 0,
        regular: 0,
        banned: 0
    };
    allUsers.forEach(user => {
        if (user.isBanned) {
            userTypeCounts.banned++;
        } else if (user.isVip) {
            userTypeCounts.vip++;
        } else {
            userTypeCounts.regular++;
        }
    });

    // 3. Tính tổng doanh thu (Stat Card)
    let totalRevenue = 0;
    allTransactions.forEach((t) => {
      totalRevenue += t.amount || 0;
    });

    // 4. Thống kê tăng trưởng (Line Charts)
    const userGrowth = getGrowthData(allUsers);
    const postGrowth = getGrowthData(allPosts);
    
    // --- TĂNG TRƯỞNG DOANH THU (MỚI) ---
    // Truyền thêm field 'amount' để hàm nó biết đường cộng tiền
    const revenueGrowth = getGrowthData(allTransactions, 'amount');

    // --- DỰ BÁO DOANH THU (MÔ HÌNH ML HỒI QUY TUYẾN TÍNH) ---
    const { forecastRevenue } = require('../config/ml/revenueForecast');
    const forecastResult = forecastRevenue(revenueGrowth.data, 3);
    
    // Tạo labels tháng tiếp theo cho phần dự báo
    const forecastLabels = [];
    if (revenueGrowth.labels.length > 0) {
        const lastLabel = revenueGrowth.labels[revenueGrowth.labels.length - 1];
        const parts = lastLabel.split('/');
        let m = parseInt(parts[0]);
        let y = parseInt(parts[1]);
        
        for (let i = 1; i <= 3; i++) {
            m++;
            if (m > 12) {
                m = 1;
                y++;
            }
            forecastLabels.push(`${m}/${y}`);
        }
    }

    const revenueForecast = {
        labels: forecastLabels,
        data: forecastResult.forecastData,
        r2: forecastResult.r2
    };

    // 5. Thống kê theo danh mục (Bar Chart)
    const categoryCounts = {};
    categories.forEach(cat => { categoryCounts[cat.label] = 0; });
    allPosts.forEach(post => {
        const cat = categories.find(c => c.value === post.category);
        const catLabel = cat ? cat.label : 'Khác';
        categoryCounts[catLabel] = (categoryCounts[catLabel] || 0) + 1;
    });

    res.status(200).json({
      userCount: usersSnapshot.size,
      postCount: postsSnapshot.size,
      totalRevenue,
      statusCounts,
      userTypeCounts, // { vip: 10, regular: 100, banned: 5 }
      userGrowth,
      postGrowth,
      revenueGrowth, // { labels: [], data: [] }
      revenueForecast, // { labels: [], data: [], r2: 0.9 }
      categoryCounts 
    });
  } catch (error) {
    console.error("Lỗi GET /stats:", error);
    res.status(500).json({ message: error.message });
  }
});

/**
 * @swagger
 * /api/admin/users:
 *   get:
 *     summary: Lấy danh sách tất cả người dùng
 *     tags: [Admin]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: 'Trả về mảng người dùng.' }
 */
router.get("/users", async (req, res) => {
  try {
    const snapshot = await db
      .collection("users")
      .orderBy("createdAt", "desc")
      .get();
    const users = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    res.status(200).json(users);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

/**
 * @swagger
 * /api/admin/users/{id}/ban:
 *   put:
 *     summary: (Admin) Cấm hoặc gỡ cấm một người dùng
 *     tags: [Admin]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string }}]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               isBanned: { type: boolean, description: "True để cấm, False để gỡ cấm" }
 *     responses:
 *       200: { description: 'Cập nhật thành công.' }
 */
router.put("/users/:id/ban", async (req, res) => {
  try {
    const { id } = req.params;
    const { isBanned, reason } = req.body; 

    if (typeof isBanned !== "boolean") {
      return res.status(400).json({ message: "isBanned phải là true hoặc false." });
    }
    if (isBanned && !reason) {
      return res.status(400).json({ message: "Yêu cầu cung cấp lý do cấm người dùng cụ thể."});
    }

    // --- LOGIC ĐÃ SỬA LẠI ---
    
    // Bước 1: Chuẩn bị các biến cần thiết
    const userRef = db.collection("users").doc(id);
    const updatePayload = { isBanned }; // Khởi tạo payload với thông tin cơ bản

    // Bước 2: Bổ sung payload tùy theo hành động ban hay unban
    if (isBanned) {
        // Tạo biên bản trước
        const logEntry = {
            action: 'ban_user',
            targetType: 'user',
            targetId: id,
            reason: reason,
            moderatorId: req.user.uid,
            moderatorName: req.user.displayName,
            createdAt: admin.firestore.FieldValue.serverTimestamp()
        };
        const newLogRef = await db.collection('moderation_logs').add(logEntry);
        
        // Thêm banLogId vào payload
        updatePayload.banLogId = newLogRef.id;
        console.log(`[LOG] Đã cấm user ${id} với biên bản ${newLogRef.id}`);

    } else { // Khi gỡ cấm
        // Thêm lệnh xóa field vào payload
        updatePayload.banLogId = admin.firestore.FieldValue.delete();
    }

    // Bước 3: Thực hiện update MỘT LẦN DUY NHẤT với payload hoàn chỉnh
    await userRef.update(updatePayload);

    res.status(200).json({ message: `Đã ${isBanned ? "cấm" : "gỡ cấm"} người dùng.` });
  } catch (error) {
    console.error("LỖI CHÍ MẠNG KHI BAN USER:", error); 
    res.status(500).json({ message: error.message });
  }
});


/**
 * @swagger
 * /api/admin/posts:
 *   get:
 *     summary: Lấy tất cả tin đăng để quản lý
 *     tags: [Admin]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: 'Trả về mảng tất cả tin đăng.' }
 */
router.get("/posts", async (req, res) => {
  try {
    const snapshot = await db
      .collection("products")
      .orderBy("createdAt", "desc")
      .get();
    const posts = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    res.status(200).json(posts);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

/**
 * @swagger
 * /api/admin/posts/{id}/status:
 *   put:
 *     summary: Admin cập nhật trạng thái của một tin đăng
 *     tags: [Admin]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string }}]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, properties: { status: { type: string }, hiddenReason: { type: string } }}
 *     responses:
 *       200: { description: 'Cập nhật thành công.' }
 */
router.put("/posts/:id/status", async (req, res) => {
  try {
    const { id } = req.params;
    const { status, hiddenReason } = req.body; // Bỏ postType đi, mình sẽ tự đọc từ DB

    if (!status) {
      return res.status(400).json({ message: "Thiếu trạng thái mới." });
    }

    const postDocRef = db.collection("products").doc(id);
    const postDoc = await postDocRef.get();
    if (!postDoc.exists) {
        return res.status(404).json({ message: "Không thể tìm thấy tin đăng." });
    }
    
    const postData = postDoc.data();
    const updateData = {}; // Khởi tạo object rỗng

    // --- BỘ NÃO DUYỆT TIN MỚI SIÊU CẤP ---
    if (status === "approve") { // Khi admin bấm nút "Duyệt"
        const userDoc = await db.collection('users').doc(postData.authorId).get();
        const isVip = userDoc.data()?.isVip || false;

        if (postData.postType === 'boosted') {
            if (isVip) {
                // Tin trả phí của VIP -> ACTIVE LUÔN, KHÔNG THU TIỀN
                updateData.status = 'active';
                // Cập nhật thời gian để đẩy tin lên đầu
                updateData.updatedAt = new Date(); 
            } else {
                // Tin trả phí của user thường -> CHỜ THANH TOÁN
                updateData.status = 'pending_payment';
            }
        } else { // postType là 'free'
            // Tin thường -> ACTIVE LUÔN
            updateData.status = 'active';
        }
    } else {
        // Xử lý các trường hợp khác: ẩn, từ chối, bỏ ẩn...
        updateData.status = status;
        if (status === "active" && hiddenReason === null) {
          updateData.hiddenReason = admin.firestore.FieldValue.delete();
        } else if (hiddenReason) {
          updateData.hiddenReason = hiddenReason;
        }
    }

    // --- CẬP NHẬT DATABASE ---
    await postDocRef.update(updateData);
    
    // --- ĐỒNG BỘ ALGOLIA VÀ GHI LOG ---
    const finalStatus = updateData.status;

    if (finalStatus === 'active') {
        const updatedDoc = await postDocRef.get();
        const docData = updatedDoc.data();
        const algoliaObject = {
            objectID: updatedDoc.id,
            ...docData,
           createdAt: convertDateToTimestamp(docData.createdAt),
            updatedAt: convertDateToTimestamp(docData.updatedAt),
        };
        await algoliaIndex.saveObject(algoliaObject);
        console.log(`[Algolia] Đã cập nhật (active) sản phẩm: ${updatedDoc.id}`);
    } else if (finalStatus === 'hidden_by_admin' || finalStatus === 'rejected') {
        await algoliaIndex.deleteObject(id);
        console.log(`[Algolia] Đã xóa (hidden/rejected) sản phẩm: ${id}`);
        
        // Ghi log cho hành động ẩn/từ chối
        await createLogEntry({
            action: 'reject_new_post', // <<< CHUẨN BÀI MÀY MUỐN
            targetType: 'product',
            targetId: id,
            reason: hiddenReason, // Mình vẫn dùng field hiddenReason để lưu lý do
            moderatorId: req.user.uid,
            moderatorName: req.user.displayName
        });
    }

    // --- GỬI RESPONSE ---
    res.status(200).json({
        message: "Cập nhật trạng thái thành công",
        newStatus: finalStatus,
      });

  } catch (error) {
    console.error("Lỗi PUT /admin/posts/:id/status:", error);
    res.status(500).json({ message: error.message });
  }
});


/**
 * @swagger
 * /api/admin/posts/{id}/approve-edit:
 *   put:
 *     summary: (Admin) Duyệt một bản chỉnh sửa đang chờ
 *     tags: [Admin]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string }}]
 *     responses:
 *       200: { description: 'Đã duyệt bản chỉnh sửa.' }
 *       404: { description: 'Không tìm thấy bản sửa để duyệt.' }
 */
router.put("/posts/:id/approve-edit", async (req, res) => {
  try {
    const productRef = db.collection("products").doc(req.params.id);
    const doc = await productRef.get();
    if (!doc.exists || !doc.data().pendingData) {
      return res
        .status(404)
        .json({ message: "Không tìm thấy bản sửa để duyệt." });
    }

    const postData = doc.data();
    const pendingData = postData.pendingData;

    // "MERGE PULL REQUEST"
    const updatePayload = {
      ...pendingData,
      updatedAt: new Date(),
      pendingData: admin.firestore.FieldValue.delete(),
      editStatus: admin.firestore.FieldValue.delete(),
      // --- LOGIC QUYẾT ĐỊNH STATUS MỚI ---
      // Sau khi sửa, tin sẽ quay về trạng thái active, không cần duyệt lại nữa
      status: "active",
    };

    await productRef.update(updatePayload);

    const updatedDoc = await productRef.get();
    if (updatedDoc.exists) {
        const docData = updatedDoc.data();
        const algoliaObject = {
            objectID: updatedDoc.id,
            ...docData,
              createdAt: convertDateToTimestamp(docData.createdAt),
            updatedAt: convertDateToTimestamp(docData.updatedAt),
        };
        delete algoliaObject.pendingData; // Quan trọng: Xóa field tạm
        
        await algoliaIndex.saveObject(algoliaObject);
        console.log(`[Algolia] Đã cập nhật (approve edit) sản phẩm: ${updatedDoc.id}`);
    }
    
    // Trả về status mới để frontend cập nhật UI
    res
      .status(200)
      .json({ message: "Đã duyệt bản chỉnh sửa.", newStatus: "active" });
  } catch (error) {
    console.error("Lỗi khi duyệt bản sửa:", error);
    res.status(500).json({ message: error.message });
  }
});

/**
 * @swagger
 * /api/admin/posts/{id}/reject-edit:
 *   put:
 *     summary: (Admin) Từ chối một bản chỉnh sửa
 *     tags: [Admin]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string }}]
 *     responses:
 *       200: { description: 'Đã từ chối bản chỉnh sửa.' }
 */
router.put("/posts/:id/reject-edit", async (req, res) => {
  try {
    const productRef = db.collection("products").doc(req.params.id);
    const { reason } = req.body;
    if (!reason) { /* ... */ }

    await productRef.update({
      pendingData: admin.firestore.FieldValue.delete(),
      editStatus: admin.firestore.FieldValue.delete(),
      status: "active",
    });
    
    // NÓ GỌI HÀM ĐÃ ĐỊNH NGHĨA Ở TRÊN
    await createLogEntry({
        action: 'reject_edit',
        targetType: 'product',
        targetId: req.params.id,
        reason: reason,
        moderatorId: req.user.uid,
        moderatorName: req.user.displayName
    });

    res.status(200).json({
        message: "Đã từ chối bản chỉnh sửa. Tin đã được hiển thị lại.",
        newStatus: "active",
      });
  } catch (error) {
    console.error("Lỗi khi từ chối bản sửa:", error);
    res.status(500).json({ message: error.message });
  }
});

/**
 * @swagger
 * /api/admin/moderation-logs:
 *   get:
 *     summary: (Admin) Lấy lịch sử tất cả các hành động kiểm duyệt
 *     tags: [Admin]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: 'Trả về một mảng các biên bản kiểm duyệt.' }
 */
router.get("/moderation-logs", async (req, res) => {
  try {
    const snapshot = await db
      .collection("moderation_logs")
      .orderBy("createdAt", "desc") // Sắp xếp mới nhất lên đầu
      .get();
    
    const logs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    res.status(200).json(logs);

  } catch (error) {
    console.error("Lỗi khi lấy moderation logs:", error);
    res.status(500).json({ message: error.message });
  }
});

/**
 * @swagger
 * /api/admin/search-stats:
 *   get:
 *     summary: (Admin) Lấy thống kê lịch sử tìm kiếm người dùng
 *     tags: [Admin]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: 'Trả về dữ liệu thống kê trực quan tìm kiếm.' }
 */
router.get("/search-stats", async (req, res) => {
  try {
    const [historySnapshot, usersSnapshot] = await Promise.all([
      db.collection("search_history").get(),
      db.collection("users").get()
    ]);

    const userMap = {};
    usersSnapshot.docs.forEach(doc => {
      const d = doc.data();
      userMap[doc.id] = d.displayName || d.email || "Người dùng";
    });

    const allSearches = historySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

    // 1. Top 10 Keywords
    const keywordCounts = {};
    allSearches.forEach(s => {
      if (s.query) {
        const q = s.query.toLowerCase().trim();
        keywordCounts[q] = (keywordCounts[q] || 0) + 1;
      }
    });
    const topKeywords = Object.entries(keywordCounts)
      .map(([keyword, count]) => ({ keyword, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    // 2. Search by Category
    const categoryCounts = {};
    allSearches.forEach(s => {
      if (s.category) {
        categoryCounts[s.category] = (categoryCounts[s.category] || 0) + 1;
      }
    });

    // 3. Search growth over last 7 days (Daily)
    const dailyVolume = {};
    const days = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const dateStr = `${d.getDate()}/${d.getMonth() + 1}`;
      days.push(dateStr);
      dailyVolume[dateStr] = 0;
    }

    allSearches.forEach(s => {
      if (!s.createdAt) return;
      let date;
      if (s.createdAt.toDate) {
        date = s.createdAt.toDate();
      } else if (s.createdAt._seconds) {
        date = new Date(s.createdAt._seconds * 1000);
      } else {
        date = new Date(s.createdAt);
      }
      
      const dateStr = `${date.getDate()}/${date.getMonth() + 1}`;
      if (dailyVolume[dateStr] !== undefined) {
        dailyVolume[dateStr]++;
      }
    });

    const dailyGrowth = {
      labels: days,
      data: days.map(day => dailyVolume[day])
    };

    // 4. Recent searches (last 50)
    const sortedSearches = allSearches.sort((a, b) => {
      const timeA = a.createdAt ? convertDateToTimestamp(a.createdAt) : 0;
      const timeB = b.createdAt ? convertDateToTimestamp(b.createdAt) : 0;
      return timeB - timeA;
    });

    const recentSearches = sortedSearches.slice(0, 50).map(s => ({
      id: s.id,
      query: s.query,
      category: s.category || 'Tất cả',
      userName: s.userId ? (userMap[s.userId] || 'Người dùng ẩn danh') : 'Khách vãng lai',
      createdAt: s.createdAt ? convertDateToTimestamp(s.createdAt) : null
    }));

    res.status(200).json({
      totalCount: allSearches.length,
      uniqueCount: Object.keys(keywordCounts).length,
      topKeywords,
      categoryCounts,
      recentSearches,
      dailyGrowth
    });
  } catch (error) {
    console.error("Lỗi GET /admin/search-stats:", error);
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;