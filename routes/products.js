/**
 * @file routes/products.js
 * @description API cốt lõi quản lý sản phẩm / tin đăng trên RaoVat24H.
 * Bao gồm các tính năng chính:
 * 1. CRUD tin đăng sản phẩm (Thêm, xóa, sửa, xem chi tiết).
 * 2. Phân loại tin đăng rác (Spam) tự động thông qua bộ lọc Naïve Bayes (`spamClassifier`).
 * 3. Đồng bộ hóa tin đăng sang dịch vụ tìm kiếm Algolia (`algoliaIndex`).
 * 4. Hệ thống gợi ý tin đăng thông minh đa tầng ở API `/recommendations`.
 */

const express = require('express');
const router = express.Router();
const db = require('../config/firebaseAdminConfig');
const authMiddleware = require('../middleware/authMiddleware');
const algoliaIndex = require('../config/algoliaClient');
const admin = require('firebase-admin');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const ml = require('../config/mlRecommender');
const spamClassifier = require('../config/ml/spamClassifier');

// Điểm số trọng số cho hành vi người dùng (đồng bộ với mlRecommender.js)
const EVENT_WEIGHTS = ml.EVENT_WEIGHTS;
const getUserLogs = ml.getUserLogs;
const analyzeUserInterests = ml.analyzeUserInterests;

// Middleware giải mã Firebase ID token tùy chọn cho route recommendations
const optionalAuth = async (req, res, next) => {
    const token = req.headers.authorization?.split('Bearer ')[1];
    if (token) {
        try {
            const decodedToken = await admin.auth().verifyIdToken(token);
            req.user = decodedToken;
        } catch (error) {
            console.warn("Cảnh báo: Không thể xác thực token trong optionalAuth:", error.message);
        }
    }
    next();
};

/**
 * @swagger
 * tags:
 *   name: Products
 *   description: API quản lý tất cả tin đăng
 */

// ==========================================================
// ===                PUBLIC ROUTES (AI CŨNG GỌI ĐƯỢC)                ===
// ==========================================================

/**
 * @swagger
 * /api/products/recommendations:
 *   get:
 *     summary: Lấy danh sách sản phẩm gợi ý "Dành cho bạn" dựa trên hành vi người dùng
 *     tags: [Products]
 *     parameters:
 *       - in: query
 *         name: sessionId
 *         schema: { type: string }
 *         description: Session ID của người dùng chưa đăng nhập để lấy đề xuất cá nhân hóa
 *     responses:
 *       200:
 *         description: Trả về một mảng sản phẩm gợi ý hoặc mảng rỗng nếu chưa có hành vi.
 */
router.get('/recommendations', optionalAuth, async (req, res) => {
    try {
        const uid = req.user?.uid;
        const sessionId = req.query.sessionId;

        // ╔══════════════════════════════════════════════════════════════╗
        // ║  🧠 HYBRID ML RECOMMENDATION ENGINE — PIPELINE 4 TẦNG      ║
        // ╚══════════════════════════════════════════════════════════════╝

        // Helper: Truy vấn Firestore và sắp xếp sản phẩm theo điểm danh mục
        const fetchProductsByCategories = async (categories, scoreMap = {}) => {
            if (!categories || categories.length === 0) return [];
            const topCats = categories.slice(0, 10); // Firestore giới hạn 'in' tối đa 10
            const snap = await db.collection('products')
                .where('status', '==', 'active')
                .where('category', 'in', topCats)
                .limit(40)
                .get();
            let results = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            if (uid) results = results.filter(p => p.authorId !== uid);

            results.sort((a, b) => {
                const dA = a.createdAt?._seconds || new Date(a.createdAt || 0).getTime() / 1000;
                const dB = b.createdAt?._seconds || new Date(b.createdAt || 0).getTime() / 1000;
                return dB - dA;
            });
            return results.slice(0, 15);
        };

        // ── TẦNG 1: KNN COLLABORATIVE FILTERING ──────────────────────
        // Tính toán khoảng cách (độ tương đồng) giữa vector hành vi của User hiện tại với các User khác trong hệ thống.
        // Lấy ra K User (Neighbor) giống nhất, từ đó trích xuất ra các danh mục mà nhóm này quan tâm nhiều nhất.
        // Yêu cầu: User phải đăng nhập và có tối thiểu 5 lịch sử tương tác.
        try {
            if (uid && uid !== 'anonymous') {
                const userLogs = await getUserLogs(uid, sessionId, 100);
                if (userLogs.length >= 5) {
                    const allLogs = await ml.readAllLogs(5);
                    const knnResult = ml.predictKNN(allLogs, userLogs, 5);

                    if (knnResult && knnResult.categories.length > 0) {
                        const scoreMap = {};
                        knnResult.categories.forEach((cat, i) => { scoreMap[cat] = 100 - i * 10; });
                        const products = await fetchProductsByCategories(knnResult.categories, scoreMap);

                        if (products.length >= 3) {
                            console.log(`[Tier 1 - KNN] userId=${uid} | Neighbors=${knnResult.neighborCount} | Cats=[${knnResult.categories.join(', ')}]`);
                            return res.status(200).json(products.map(p => ({ ...p, _mlTier: 1, _mlModel: 'KNN' })));
                        }
                    }
                }
            }
        } catch (knnErr) {
            console.warn('[Tier 1 - KNN] Thất bại, fallback xuống Tầng 2:', knnErr.message);
        }

        // ── TẦNG 2: NAÏVE BAYES CLASSIFIER (CONTENT-BASED) ───────────
        // Sử dụng định lý Bayes để tính xác suất độc lập P(Category | Events) dựa trên lịch sử hành vi cá nhân.
        // Áp dụng mô hình Bag-of-Words trên các sự kiện (view, like, search) để dự đoán danh mục yêu thích tiếp theo.
        // Yêu cầu: User (đăng nhập hoặc ẩn danh có session) có tối thiểu 2 tương tác.
        try {
            const userLogs = await getUserLogs(uid, sessionId, 50);
            if (userLogs.length >= 2) {
                const allLogs = await ml.readAllLogs(5);
                const model = ml.trainNaiveBayes(allLogs);
                const bayesResult = ml.predictNaiveBayes(model, userLogs);

                if (bayesResult && bayesResult.categories.length > 0) {
                    const scoreMap = bayesResult.probabilities || {};
                    const products = await fetchProductsByCategories(bayesResult.categories, scoreMap);

                    if (products.length >= 3) {
                        const topCat = bayesResult.categories[0];
                        const topProb = ((bayesResult.probabilities[topCat] || 0) * 100).toFixed(1);
                        console.log(`[Tier 2 - Naïve Bayes] userId=${uid || sessionId} | TopCat=${topCat} (${topProb}%) | Cats=[${bayesResult.categories.join(', ')}]`);
                        return res.status(200).json(products.map(p => ({ ...p, _mlTier: 2, _mlModel: 'NaiveBayes' })));
                    }
                }
            }
        } catch (bayesErr) {
            console.warn('[Tier 2 - Naïve Bayes] Thất bại, fallback xuống Tầng 3:', bayesErr.message);
        }

        // ── TẦNG 3: HEURISTIC SCORING (Rule-based Fallback) ──────────
        // Hệ thống cộng điểm tĩnh (hard-coded weights) cho từng loại hành vi (vd: view = 1, like = 5, call = 10).
        // Tổng hợp điểm số cho từng danh mục để xếp hạng và ưu tiên hiển thị. Đóng vai trò là màng lọc an toàn cuối cùng.
        // Yêu cầu: User có ít nhất 1 tương tác (mới click 1 lần vào web).
        try {
            if (!uid && !sessionId) throw new Error('Không có định danh user');
            const userLogs = await getUserLogs(uid, sessionId);
            if (userLogs.length >= 1) {
                const interestScores = analyzeUserInterests(userLogs);
                if (interestScores.length > 0) {
                    const topCategories = interestScores.slice(0, 3).map(item => item.category);
                    const scoreMap = {};
                    interestScores.forEach(item => { scoreMap[item.category] = item.score; });
                    const products = await fetchProductsByCategories(topCategories, scoreMap);

                    if (products.length > 0) {
                        console.log(`[Tier 3 - Heuristic] userId=${uid || sessionId} | Cats=[${topCategories.join(', ')}]`);
                        return res.status(200).json(products.map(p => ({ ...p, _mlTier: 3, _mlModel: 'Heuristic' })));
                    }
                }
            }
        } catch (heuristicErr) {
            console.warn('[Tier 3 - Heuristic] Thất bại, fallback xuống Tầng 4:', heuristicErr.message);
        }

        // ── TẦNG 4: COLD START FALLBACK ───────────────────────────────
        // Giải quyết bài toán Cold Start cho người dùng mới hoàn toàn (chưa có bất kỳ hành vi nào).
        // Trả về danh sách các tin đăng nổi bật (VIP/Boosted) mới nhất để kích thích tương tác ban đầu.
        console.log(`[Tier 4 - Cold Start] userId=${uid || sessionId || 'anonymous'} | Trả về tin nổi bật mới nhất`);
        const coldSnap = await db.collection('products')
            .where('status', '==', 'active')
            .where('postType', '==', 'boosted')
            .limit(50)
            .get();
        
        let coldProducts = coldSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        if (uid) coldProducts = coldProducts.filter(p => p.authorId !== uid);

        // Sắp xếp theo ngày mới nhất trong RAM để tránh yêu cầu composite index của Firestore
        coldProducts.sort((a, b) => {
            const dA = a.createdAt?._seconds || new Date(a.createdAt || 0).getTime() / 1000;
            const dB = b.createdAt?._seconds || new Date(b.createdAt || 0).getTime() / 1000;
            return dB - dA;
        });

        const slicedProducts = coldProducts.slice(0, 15).map(p => ({ 
            ...p, 
            _mlTier: 4, 
            _mlModel: 'ColdStart' 
        }));

        return res.status(200).json(slicedProducts);

    } catch (error) {
        console.error("[Recommendations] Lỗi nghiêm trọng:", error);
        // Fallback an toàn: Trả về 200 kèm mảng rỗng để client không bị lỗi sập trang chủ
        res.status(200).json([]);
    }
});

/**
 * @swagger
 * /api/products/trending:
 *   get:
 *     summary: Lấy danh sách sản phẩm đang "Thịnh hành" dựa trên hành vi toàn hệ thống
 *     description: |
 *       Phân tích hành vi của **tất cả người dùng** trong 24 giờ gần nhất,
 *       tổng hợp điểm số theo EVENT_WEIGHTS để xác định top danh mục đang được
 *       quan tâm nhiều nhất. Trả về sản phẩm active thuộc các danh mục đó.
 *     tags: [Products]
 *     parameters:
 *       - in: query
 *         name: hoursBack
 *         schema: { type: integer, default: 24 }
 *         description: Số giờ nhìn về quá khứ để tính xu hướng (mặc định 24h)
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 20 }
 *         description: Số sản phẩm trả về tối đa
 *     responses:
 *       200:
 *         description: Mảng sản phẩm đang thịnh hành kèm thông tin danh mục trending.
 */
router.get('/trending', async (req, res) => {
    try {
        const hoursBack = parseInt(req.query.hoursBack) || 24;
        const limit = Math.min(parseInt(req.query.limit) || 20, 30);

        // Đọc logs toàn hệ thống và lấy top danh mục thịnh hành
        const allLogs = await ml.readAllLogs(3); // Đọc tối đa 3 ngày
        const trendingCats = ml.getTrendingCategories(allLogs, hoursBack, 5);

        if (trendingCats.length === 0) {
            // Fallback: Không có dữ liệu trending → trả về tin mới nhất
            const snap = await db.collection('products')
                .where('status', '==', 'active')
                .orderBy('createdAt', 'desc')
                .limit(limit)
                .get();
            const products = snap.docs.map(doc => ({ id: doc.id, ...doc.data(), _trendingCategory: null, _trendingRank: 0 }));
            return res.status(200).json(products);
        }

        // Lấy sản phẩm active trong các danh mục thịnh hành
        const topCats = trendingCats.slice(0, 10).map(t => t.category);
        const snap = await db.collection('products')
            .where('status', '==', 'active')
            .where('category', 'in', topCats)
            .limit(limit + 10)
            .get();

        // Map điểm thịnh hành để sắp xếp
        const trendingScoreMap = {};
        const trendingRankMap = {};
        trendingCats.forEach((t, i) => {
            trendingScoreMap[t.category] = t.score;
            trendingRankMap[t.category] = i + 1;
        });

        const products = snap.docs
            .map(doc => ({
                id: doc.id,
                ...doc.data(),
                _trendingScore: trendingScoreMap[doc.data().category] || 0,
                _trendingCategory: doc.data().category,
                _trendingRank: trendingRankMap[doc.data().category] || 99
            }))
            .sort((a, b) => {
                if (a._trendingRank !== b._trendingRank) return a._trendingRank - b._trendingRank;
                const bA = a.postType === 'boosted' ? 1 : 0;
                const bB = b.postType === 'boosted' ? 1 : 0;
                if (bA !== bB) return bB - bA;
                const dA = a.createdAt?._seconds || new Date(a.createdAt || 0).getTime() / 1000;
                const dB = b.createdAt?._seconds || new Date(b.createdAt || 0).getTime() / 1000;
                return dB - dA;
            })
            .slice(0, limit);

        console.log(`[Trending] Top cats: [${trendingCats.map(t => `${t.category}(${t.score.toFixed(0)})`).join(', ')}] | hoursBack=${hoursBack}`);
        res.status(200).json(products);

    } catch (error) {
        console.error('[Trending] Lỗi:', error);
        res.status(500).json({ message: 'Lỗi hệ thống khi tải dữ liệu thịnh hành.' });
    }
});


/**
 * @swagger
 * /api/products:
 *   get:
 *     summary: Lấy danh sách tin đăng (có thể lọc theo category, tìm kiếm)
 *     tags: [Products]
 *     parameters:
 *       - in: query
 *         name: category
 *         schema: { type: string }
 *         description: Lọc sản phẩm theo danh mục (ví dụ xe-may)
 *       - in: query
 *         name: q
 *         schema: { type: string }
 *         description: Từ khóa tìm kiếm (sẽ tìm trong tên sản phẩm)
 *     responses:
 *       200: { description: 'Trả về một mảng các sản phẩm.' }
 */
router.get('/', async (req, res) => {
    try {
        let query = db.collection('products').where('status', '==', 'active');

        // ... logic lọc category cũ ...
        if (req.query.category) {
            query = query.where('category', '==', req.query.category);
        }
        
        // Sắp xếp mặc định
        query = query.orderBy('createdAt', 'desc');

        // --- LOGIC PHÂN TRANG ---
        const limit = parseInt(req.query.limit) || 15; // Mặc định 15
        const lastId = req.query.lastId;

        if (lastId) {
            // Để dùng startAfter, ta cần lấy document snapshot của lastId
            const lastDoc = await db.collection('products').doc(lastId).get();
            if (lastDoc.exists) {
                query = query.startAfter(lastDoc);
            }
        }

        const snapshot = await query.limit(limit).get();
        let products = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

        // ... logic lọc tìm kiếm q (client-side filtering tạm thời) ...
        // Lưu ý: Nếu dùng tìm kiếm q ở đây thì phân trang Firestore sẽ bị sai lệch số lượng.
        // Nhưng với quy mô nhỏ thì tạm chấp nhận. Nếu muốn xịn thì dùng API search Algolia.
        if (req.query.q) {
            products = products.filter(p => p.name.toLowerCase().includes(req.query.q.toLowerCase()));
        }

        res.status(200).json(products);
    } catch (error) {
        console.error("Lỗi GET /products:", error);
        res.status(500).json({ message: error.message });
    }
});


/**
 * @swagger
 * /api/products/{id}:
 *   get:
 *     summary: Lấy thông tin chi tiết của một sản phẩm
 *     tags: [Products]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: 'Trả về thông tin chi tiết sản phẩm.' }
 *       404: { description: 'Không tìm thấy sản phẩm.' }
 */
router.get('/:id', async (req, res) => {
    try {
        const productDoc = await db.collection('products').doc(req.params.id).get();
        if (!productDoc.exists) return res.status(404).json({ message: "Không tìm thấy sản phẩm" });
        
        let productData = { id: productDoc.id, ...productDoc.data() };

        // --- LOGIC MỚI: LẤY THÔNG TIN TÁC GIẢ TƯƠI MỚI ---
        if (productData.authorId) {
            try {
                const userDoc = await db.collection('users').doc(productData.authorId).get();
                if (userDoc.exists) {
                    const userData = userDoc.data();
                    // Ghi đè thông tin tác giả bằng dữ liệu mới nhất từ bảng users
                    productData.authorDisplayName = userData.displayName || productData.authorDisplayName;
                    productData.authorAvatarUrl = userData.avatarUrl || productData.authorAvatarUrl;
                    productData.authorPhoneNumber = userData.phoneNumber || productData.authorPhoneNumber;
                    // Có thể thêm các trường khác nếu cần (ví dụ: isVip, rating...)
                }
            } catch (userError) {
                console.error("Lỗi khi lấy thông tin tác giả mới nhất:", userError);
                // Nếu xảy ra lỗi khi lấy dữ liệu mới, giữ nguyên thông tin cũ của bài đăng
            }
        }
        // --------------------------------------------------

        res.status(200).json(productData);
    } catch (error) {
        console.error("Lỗi GET /products/:id:", error);
        res.status(500).json({ message: error.message });
    }
});



// ==========================================================
// ===               PRIVATE ROUTES (CẦN ĐĂNG NHẬP)               ===
// ==========================================================

/**
 * @swagger
 * /api/products:
 *   post:
 *     summary: Tạo một tin đăng mới (bao gồm cả tin thường và nháp)
 *     tags: [Products]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               isDraft: { type: boolean, description: "True nếu muốn lưu nháp" }
 *               wantsToPay: { type: boolean, description: "True nếu user thường muốn trả phí" }
 *               name: { type: string }
 *               price: { type: number }
 *     responses:
 *       201: { description: 'Tạo tin thành công.' }
 */
router.post('/', authMiddleware, async (req, res) => {
    try {
        const { uid } = req.user;
        // isBoosted: User có tick vào ô "đăng tin trả phí" hay không.
        const { isDraft, isBoosted, ...formData } = req.body;

        // 1. LẤY userDoc TRƯỚC
        const userDoc = await db.collection('users').doc(uid).get();
         if (!userDoc.exists) {
            return res.status(404).json({ message: "Không tìm thấy thông tin người đăng." });
        }
        
        // 2. SAU ĐÓ MỚI ĐỌC DỮ LIỆU TỪ NÓ
        const authorProfile = userDoc.data();
        const isVip = authorProfile.isVip || false; // Lấy isVip từ đây cho gọn

        // --- BỘ NÃO LOGIC MỚI ---

       // 1. Quyết định postType:
        // Nếu là VIP HOẶC người dùng muốn trả phí thì đều là 'boosted'
        const finalPostType = (isVip || isBoosted) ? 'boosted' : 'free';
        console.log(`[CreatePost] User: ${uid}, VIP: ${isVip}, isBoosted: ${isBoosted}, FinalType: ${finalPostType}`);


        // 2. Quyết định status bằng mô hình Naive Bayes (Kiểm duyệt AI tự động)
        let initialStatus = 'pending_review';
        let rejectReason = null;
        let aiCheckResult = null;

        if (isDraft) {
            initialStatus = 'draft';
        } else {
            const textToCheck = `${formData.name || ''} ${formData.description || ''}`;
            const spamCheck = spamClassifier.classify(textToCheck);
            aiCheckResult = {
                label: spamCheck.label,
                confidence: spamCheck.confidence,
                isBlacklisted: spamCheck.isBlacklisted || false,
                matchedWord: spamCheck.matchedWord || null,
                checkedAt: new Date()
            };

            if (spamCheck.label === 'spam') {
                if (spamCheck.confidence >= 0.85) {
                    initialStatus = 'rejected';
                    rejectReason = spamCheck.isBlacklisted 
                        ? `Hệ thống tự động từ chối do phát hiện từ cấm: "${spamCheck.matchedWord}".`
                        : 'Hệ thống phát hiện nội dung có khả năng cao là tin rác (spam) hoặc vi phạm chính sách.';
                } else {
                    initialStatus = 'pending_review'; // Cần duyệt tay nếu phân loại là spam nhưng tự tin thấp
                }
            } else {
                // Nhãn là ham (tin đăng thường)
                if (spamCheck.confidence >= 0.80) {
                    if (finalPostType === 'boosted' && !isVip) {
                        initialStatus = 'pending_payment'; // Đã qua duyệt AI, nhưng tin trả phí thường cần thanh toán mới được hiển thị
                    } else {
                        initialStatus = 'active'; // Duyệt tự động thành công luôn!
                    }
                } else {
                    initialStatus = 'pending_review'; // Duyệt tay nếu độ tự tin thấp
                }
            }
        }
        
        const finalData = {
            ...formData,
            // Ép kiểu các trường số cho chắc cú
            price: formData.price ? Number(formData.price) : 0,
            provinceCode: formData.provinceCode ? parseInt(formData.provinceCode, 10) : null,
            districtCode: formData.districtCode ? parseInt(formData.districtCode, 10) : null,
            
            authorId: uid,
            authorDisplayName: authorProfile.displayName,
            postType: finalPostType,
            status: initialStatus,
            aiCheckResult,
            createdAt: new Date(),
            updatedAt: new Date(),
        };

        if (rejectReason) {
            finalData.rejectReason = rejectReason;
        }

        const docRef = await db.collection('products').add(finalData);

        // Nếu tin được duyệt tự động thành công (active), đồng bộ lên Algolia ngay lập tức
        if (initialStatus === 'active') {
            try {
                const algoliaObject = {
                    objectID: docRef.id,
                    ...finalData,
                    createdAt: finalData.createdAt.getTime(),
                    updatedAt: finalData.updatedAt.getTime(),
                };
                await algoliaIndex.saveObject(algoliaObject);
                console.log(`[AI Auto-Approve] Tin đăng được duyệt tự động & đồng bộ lên Algolia: ${docRef.id}`);
            } catch (algoliaError) {
                console.error('[AI Auto-Approve] Lỗi khi đồng bộ Algolia:', algoliaError.message);
            }
        }

        res.status(201).json({ id: docRef.id, ...finalData });
    } catch (error) {
        console.error("Lỗi POST /products:", error);
        res.status(500).json({ message: error.message });
    }
});
/**
 * @swagger
 * /api/products/{id}:
 *   put:
 *     summary: Cập nhật một tin đăng
 *     tags: [Products]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string }}]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, description: "Các trường cần cập nhật" }
 *     responses:
 *       200: { description: 'Cập nhật thành công.' }
 */
router.put('/:id', authMiddleware, async (req, res) => {
    try {
        const { uid } = req.user;
        const productRef = db.collection('products').doc(req.params.id);
        const doc = await productRef.get();

        if (!doc.exists) return res.status(404).json({ message: "Tin không tồn tại" });
        const oldData = doc.data();
        if (oldData.authorId !== uid) return res.status(403).json({ message: "Bạn không phải chủ sở hữu của bài đăng này." });

        // --- KIỂM DUYỆT AI BẢN CHỈNH SỬA ---
        const newName = req.body.name !== undefined ? req.body.name : oldData.name;
        const newDescription = req.body.description !== undefined ? req.body.description : oldData.description;
        const textToCheck = `${newName || ''} ${newDescription || ''}`;

        const spamCheck = spamClassifier.classify(textToCheck);
        const aiCheckResult = {
            label: spamCheck.label,
            confidence: spamCheck.confidence,
            isBlacklisted: spamCheck.isBlacklisted || false,
            matchedWord: spamCheck.matchedWord || null,
            checkedAt: new Date()
        };

        const helperConvertDate = (dateField) => {
            if (!dateField) return new Date().getTime();
            if (typeof dateField.toMillis === 'function') return dateField.toMillis();
            if (dateField instanceof Date) return dateField.getTime();
            if (dateField._seconds) return dateField._seconds * 1000;
            const parsed = new Date(dateField);
            return isNaN(parsed) ? new Date().getTime() : parsed.getTime();
        };

        let updatePayload = {};
        let responseMessage = "";

        if (spamCheck.label === 'spam') {
            if (spamCheck.confidence >= 0.85) {
                // TỰ ĐỘNG TỪ CHỐI TIN ĐĂNG GỐC DO SỬA ĐỔI VI PHẠM
                updatePayload = {
                    status: 'rejected',
                    rejectReason: spamCheck.isBlacklisted
                        ? `Hệ thống tự động từ chối do phát hiện từ cấm trong bản sửa đổi: "${spamCheck.matchedWord}".`
                        : 'Hệ thống phát hiện bản chỉnh sửa của bài đăng có khả năng cao là tin rác (spam) hoặc vi phạm chính sách.',
                    aiCheckResult,
                    updatedAt: new Date(),
                    pendingData: null // Hủy bản chỉnh sửa
                };
                
                // Xóa khỏi Algolia vì tin đã bị từ chối
                try {
                    await algoliaIndex.deleteObject(req.params.id);
                    console.log(`[AI Auto-Reject Edit] Đã xóa khỏi Algolia do chỉnh sửa spam: ${req.params.id}`);
                } catch (algoliaErr) {
                    console.error('[AI Auto-Reject Edit] Lỗi xóa Algolia:', algoliaErr.message);
                }

                responseMessage = "Bản chỉnh sửa bị từ chối tự động do vi phạm quy chế đăng tin.";
            } else {
                // Đưa vào duyệt tay
                updatePayload = {
                    pendingData: req.body,
                    status: 'pending_edit_review',
                    aiCheckResult,
                    updatedAt: new Date(),
                };
                responseMessage = "Yêu cầu chỉnh sửa của bạn đang được xem xét duyệt.";
            }
        } else {
            // Nhãn là ham (tin tốt)
            if (spamCheck.confidence >= 0.80) {
                // TỰ ĐỘNG DUYỆT BẢN CHỈNH SỬA LUÔN!
                updatePayload = {
                    ...req.body,
                    status: oldData.status === 'pending_payment' ? 'pending_payment' : 'active',
                    aiCheckResult,
                    updatedAt: new Date(),
                    pendingData: null // Đã áp dụng trực tiếp
                };

                // Đồng bộ Algolia ngay lập tức nếu active
                if (updatePayload.status === 'active') {
                    try {
                        const updatedDocData = { ...oldData, ...updatePayload };
                        const algoliaObject = {
                            objectID: req.params.id,
                            ...updatedDocData,
                            createdAt: helperConvertDate(updatedDocData.createdAt),
                            updatedAt: helperConvertDate(updatePayload.updatedAt),
                        };
                        await algoliaIndex.saveObject(algoliaObject);
                        console.log(`[AI Auto-Approve Edit] Tự động duyệt sửa & đồng bộ Algolia: ${req.params.id}`);
                    } catch (algoliaErr) {
                        console.error('[AI Auto-Approve Edit] Lỗi đồng bộ Algolia:', algoliaErr.message);
                    }
                }

                responseMessage = "Cập nhật tin đăng thành công (Đã duyệt tự động bởi hệ thống).";
            } else {
                // Đưa vào duyệt tay
                updatePayload = {
                    pendingData: req.body,
                    status: 'pending_edit_review',
                    aiCheckResult,
                    updatedAt: new Date(),
                };
                responseMessage = "Yêu cầu chỉnh sửa của bạn đang được xem xét duyệt.";
            }
        }

        await productRef.update(updatePayload);
        res.status(200).json({ message: responseMessage, status: updatePayload.status });

    } catch (error) {
        console.error("Lỗi PUT /products/:id:", error);
        res.status(500).json({ message: error.message });
    }
});

/**
 * @swagger
 * /api/products/{id}:
 *   delete:
 *     summary: Xóa tin đăng của chính mình
 *     tags: [Products]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string }}]
 *     responses:
 *       200: { description: 'Xóa thành công.' }
 */
router.delete('/:id', authMiddleware, async (req, res) => {
    try {
        const { uid } = req.user;
        const productRef = db.collection('products').doc(req.params.id);
        const doc = await productRef.get();

        if (!doc.exists) return res.status(404).json({ message: "Tin không tồn tại" });
        if (doc.data().authorId !== uid) return res.status(403).json({ message: "Bạn không phải chủ sở hữu của bài đăng này." });

        // Bước 1: Xóa khỏi Firestore
        await productRef.delete();

        // --- BƯỚC 2: XÓA KHỎI ALGOLIA ---
        await algoliaIndex.deleteObject(productId);
        console.log(`[Algolia] Đã xóa sản phẩm: ${productId}`);

        res.status(200).json({ message: "Đã xóa vĩnh viễn" });
    } catch (error) {
        console.error("Lỗi DELETE /products/:id:", error);
        res.status(500).json({ message: error.message });
    }
});



/**
 * @swagger
 * /api/products/by-ids:
 *   post:
 *     summary: Lấy thông tin chi tiết của nhiều tin đăng bằng một mảng ID
 *     tags: [Products]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               postIds:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200: { description: 'Trả về một mảng các sản phẩm.' }
 */
router.post('/by-ids', async (req, res) => {
    try {
        const { postIds } = req.body;

        if (!postIds || !Array.isArray(postIds) || postIds.length === 0) {
            return res.status(200).json([]); // Trả về mảng rỗng nếu không có ID
        }
        
        // Firestore giới hạn toán tử 'in' tối đa 30 phần tử, nhưng cho đồ án thì cứ chơi thôi
        // Nếu sau này cần nhiều hơn, phải chia ra gọi nhiều lần
        const snapshot = await db.collection('products').where(admin.firestore.FieldPath.documentId(), 'in', postIds).get();
        
        const products = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

        res.status(200).json(products);
    } catch (error)
    {
        console.error("Lỗi POST /products/by-ids:", error);
        res.status(500).json({ message: error.message });
    }
});


/**
 * @swagger
 * /api/products/user/me:
 *   get:
 *     summary: Lấy tất cả tin đăng của chính người dùng hiện tại
 *     tags: [Products]
 *     security: [{ bearerAuth: [] }]
 */
router.get('/user/me', authMiddleware, async (req, res) => {
    try {
        const { uid } = req.user; // Lấy từ token

        const snapshot = await db.collection('products')
            .where('authorId', '==', uid)
            .orderBy('createdAt', 'desc')
            .get();

        const myPosts = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        res.status(200).json(myPosts);
    } catch (error) {
        console.error("Lỗi GET /user/me:", error);
        res.status(500).json({ message: error.message });
    }
});

router.put('/:id/clear-edit-status', authMiddleware, async (req, res) => {
    try {
        const { uid } = req.user;
        const productRef = db.collection('products').doc(req.params.id);
        const doc = await productRef.get();

        if (!doc.exists) return res.status(404).json({ message: "Tin không tồn tại" });
        if (doc.data().authorId !== uid) return res.status(403).json({ message: "Không có quyền" });

        await productRef.update({
            editStatus: admin.firestore.FieldValue.delete(),
            editRejectReason: admin.firestore.FieldValue.delete()
        });

        res.status(200).json({ message: "Đã xóa trạng thái từ chối sửa đổi" });
    } catch (error) {
        console.error("Lỗi PUT /:id/clear-edit-status:", error);
        res.status(500).json({ message: error.message });
    }
});

module.exports = router;