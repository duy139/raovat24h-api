const express = require("express");
const router = express.Router();
const algoliaIndex = require("../config/algoliaClient");
const admin = require("firebase-admin");
const db = require("../config/firebaseAdminConfig");

/**
 * @swagger
 * tags:
 *   name: Search
 *   description: API tìm kiếm sản phẩm nâng cao sử dụng Algolia
 */

/**
 * @swagger
 * /api/search:
 *   get:
 *     summary: Tìm kiếm và lọc sản phẩm
 *     tags: [Search]
 *     parameters:
 *       - in: query
 *         name: q
 *         schema: { type: string }
 *         description: Từ khóa tìm kiếm. Bỏ trống để duyệt tất cả sản phẩm theo bộ lọc.
 *       - in: query
 *         name: category
 *         schema: { type: string }
 *         description: Lọc theo mã danh mục (VD xe-may).
 *       - in: query
 *         name: minPrice
 *         schema: { type: number }
 *         description: Giá thấp nhất.
 *       - in: query
 *         name: maxPrice
 *         schema: { type: number }
 *         description: Giá cao nhất.
 *       - in: query
 *         name: provinceCode
 *         schema: { type: number }
 *         description: Lọc theo mã Tỉnh/Thành phố.
 *       - in: query
 *         name: districtCode
 *         schema: { type: number }
 *         description: Lọc theo mã Quận/Huyện.
 *       - in: query
 *         name: page
 *         schema: { type: number, default: 0 }
 *         description: Số trang (bắt đầu từ 0).
 *     responses:
 *       200:
 *         description: Trả về một object chứa kết quả tìm kiếm từ Algolia.
 */
function removeVietnameseTones(str) {
  if (!str) return "";
  str = str.replace(/à|á|ạ|ả|ã|â|ầ|ấ|ậ|ẩ|ẫ|ă|ằ|ắ|ặ|ẳ|ẵ/g,"a");
  str = str.replace(/è|é|ẹ|ẻ|ẽ|ê|ề|ế|ệ|ể|ễ/g,"e");
  str = str.replace(/ì|í|ị|ỉ|ĩ/g,"i");
  str = str.replace(/ò|ó|ọ|ỏ|õ|ô|ồ|ố|ộ|ổ|ỗ|ơ|ờ|ớ|ợ|ở|ỡ/g,"o");
  str = str.replace(/ù|ú|ụ|ủ|ũ|ư|ừ|ứ|ự|ử|ữ/g,"u");
  str = str.replace(/ỳ|ý|ỵ|ỷ|ỹ/g,"y");
  str = str.replace(/đ/g,"d");
  str = str.replace(/À|Á|Ạ|Ả|Ã|Â|Ầ|Ấ|Ậ|Ẩ|Ẫ|Ă|Ằ|Ắ|Ặ|Ẳ|Ẵ/g, "A");
  str = str.replace(/È|É|Ẹ|Ẻ|Ẽ|Ê|Ề|Ế|Ệ|Ể|Ễ/g, "E");
  str = str.replace(/Ì|Í|Ị|Ỉ|Ĩ/g, "I");
  str = str.replace(/Ò|Ó|Ọ|Ỏ|Õ|Ô|Ồ|Ố|Ộ|Ổ|Ỗ|Ơ|Ờ|Ớ|Ợ|Ở|Ỡ/g, "O");
  str = str.replace(/Ù|Ú|Ụ|Ủ|Ũ|Ư|Ừ|Ứ|Ự|Ử|Ữ/g, "U");
  str = str.replace(/Ỳ|Ý|Ỵ|Ỷ|Ỹ/g, "Y");
  str = str.replace(/Đ/g, "D");
  str = str.replace(/\u0300|\u0301|\u0303|\u0309|\u0323/g, "");
  str = str.replace(/\u02C6|\u0306|\u031B/g, "");
  return str.toLowerCase().trim();
}

/**
 * @swagger
 * /api/search/top-queries:
 *   get:
 *     summary: Lấy danh sách từ khóa tìm kiếm nhiều nhất
 *     tags: [Search]
 *     responses:
 *       200:
 *         description: Trả về danh sách từ khóa phổ biến.
 */
// Bộ nhớ đệm lưu các từ khóa tìm kiếm gần đây để chống trùng lặp (5 giây)
const recentSearches = new Map();

// Định kỳ dọn dẹp bộ nhớ đệm chống rò rỉ bộ nhớ
setInterval(() => {
  const now = Date.now();
  for (const [key, timestamp] of recentSearches.entries()) {
    if (now - timestamp > 10000) { // Giữ trong 10 giây
      recentSearches.delete(key);
    }
  }
}, 30000);

router.get("/top-queries", async (req, res) => {
  try {
    const snapshot = await db.collection("search_statistics")
      .orderBy("count", "desc")
      .limit(5)
      .get();
    const topQueries = snapshot.docs.map(doc => ({
      query: doc.data().query,
      count: doc.data().count
    }));
    res.status(200).json(topQueries);
  } catch (error) {
    console.error("Lỗi lấy top queries:", error);
    res.status(500).json({ message: "Lỗi máy chủ khi lấy từ khóa phổ biến." });
  }
});

router.get("/", async (req, res) => {
  try {
    const {
      q,
      category,
      subcategory,
      minPrice,
      maxPrice,
      provinceCode,
      districtCode,
      page,
    } = req.query;

    const searchQuery = q || "";
    const filters = [];

    // Lưu lịch sử tìm kiếm nếu có từ khóa và không phải là gợi ý tự động (type !== 'suggestion')
    if (searchQuery.trim() && req.query.type !== 'suggestion') {
      let userId = null;
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith("Bearer ")) {
        try {
          const token = authHeader.split("Bearer ")[1];
          const decodedToken = await admin.auth().verifyIdToken(token);
          userId = decodedToken.uid;
        } catch (err) {
          // Token không hợp lệ hoặc hết hạn -> ghi nhận ẩn danh
        }
      }

      const queryLower = searchQuery.trim().toLowerCase();
      const userIp = req.ip || req.headers['x-forwarded-for'] || 'anonymous';
      const searchKey = `${userId || userIp}:${queryLower}`;
      const now = Date.now();
      let isDuplicate = false;

      if (recentSearches.has(searchKey)) {
        const lastTime = recentSearches.get(searchKey);
        if (now - lastTime < 5000) {
          isDuplicate = true;
        }
      }

      if (!isDuplicate) {
        recentSearches.set(searchKey, now);

        // Lưu vào Firestore collection 'search_history' bất đồng bộ
        db.collection("search_history").add({
          query: searchQuery.trim(),
          userId: userId,
          category: category || null,
          provinceCode: provinceCode ? parseInt(provinceCode, 10) : null,
          createdAt: admin.firestore.FieldValue.serverTimestamp()
        }).catch(err => {
          console.error("Lỗi lưu lịch sử tìm kiếm:", err);
        });

        // Cập nhật thống kê từ khóa (search_statistics) để làm từ khóa đề xuất
        const statsRef = db.collection("search_statistics").doc(queryLower);
        db.runTransaction(async (transaction) => {
          const doc = await transaction.get(statsRef);
          if (!doc.exists) {
            transaction.set(statsRef, {
              query: searchQuery.trim(),
              count: 1,
              lastSearched: admin.firestore.FieldValue.serverTimestamp()
            });
          } else {
            transaction.update(statsRef, {
              count: (doc.data().count || 0) + 1,
              lastSearched: admin.firestore.FieldValue.serverTimestamp()
            });
          }
        }).catch(err => {
          console.error("Lỗi cập nhật search_statistics:", err);
        });
      }
    }

    if (category) filters.push(`category:'${category}'`);
    if (subcategory) filters.push(`subcategory:'${subcategory}'`);

    // Ép kiểu các giá trị nhận được từ query string về dạng số nguyên
    const numericDistrictCode = districtCode
      ? parseInt(districtCode, 10)
      : null;
    const numericProvinceCode = provinceCode
      ? parseInt(provinceCode, 10)
      : null;

    // Chỉ thêm vào filter nếu nó là một con số hợp lệ
    if (numericDistrictCode) { 
      filters.push(`districtCode = ${numericDistrictCode}`);
    } else if (numericProvinceCode) {
      filters.push(`provinceCode = ${numericProvinceCode}`);
    }

    // Cũng nên ép kiểu cho giá luôn cho chắc cú
    if (minPrice) filters.push(`price >= ${parseInt(minPrice, 10)}`);
    if (maxPrice) filters.push(`price <= ${parseInt(maxPrice, 10)}`);

    filters.push(`status:'active'`);

    console.log(
      `[Algolia Search] Query: "${searchQuery}", Filters: "${filters.join(
        " AND "
      )}"`
    );

    let {
      hits,
      nbHits,
      page: currentPage,
      nbPages,
    } = await algoliaIndex.search(searchQuery, {
      filters: filters.join(" AND "),
      page: Number(page) || 0,
      hitsPerPage: 20,
    });

    let isSuggested = false;
    let suggestedCategory = null;
    let suggestedProducts = [];

    // GỢI Ý DANH MỤC TỪ TỪ KHÓA TÌM KIẾM
    if (searchQuery.trim() !== "") {
      try {
        const categoriesSnapshot = await db.collection("categories").get();
        const categories = categoriesSnapshot.docs.map(doc => doc.data());
        const queryNormalized = removeVietnameseTones(searchQuery);
        let matchedCategory = null;
        let matchedSubcategory = null;

        for (const cat of categories) {
          const catLabelNorm = removeVietnameseTones(cat.label);
          const catValueNorm = removeVietnameseTones(cat.value);

          // Kiểm tra khớp danh mục chính
          if (queryNormalized.includes(catLabelNorm) || catLabelNorm.includes(queryNormalized) ||
              queryNormalized.includes(catValueNorm) || catValueNorm.includes(queryNormalized)) {
            matchedCategory = cat;
            break;
          }

          // Kiểm tra khớp danh mục con (subcategory)
          if (cat.subcategories && Array.isArray(cat.subcategories)) {
            for (const sub of cat.subcategories) {
              const subLabelNorm = removeVietnameseTones(sub.label);
              const subValueNorm = removeVietnameseTones(sub.value);
              if (queryNormalized.includes(subLabelNorm) || subLabelNorm.includes(queryNormalized) ||
                  queryNormalized.includes(subValueNorm) || subValueNorm.includes(queryNormalized)) {
                matchedCategory = cat;
                matchedSubcategory = sub; // Lấy danh mục con
                break;
              }
            }
            if (matchedCategory) break;
          }
        }

        if (matchedCategory) {
          // Thực hiện tìm kiếm các sản phẩm trong danh mục được gợi ý này
          const suggestFilters = [];
          if (matchedSubcategory) {
            suggestFilters.push(`subcategory:'${matchedSubcategory.value}'`);
          } else {
            suggestFilters.push(`category:'${matchedCategory.value}'`);
          }
          // Giữ các filter địa điểm, giá nếu có từ request gốc
          const numericDistrictCode = districtCode ? parseInt(districtCode, 10) : null;
          const numericProvinceCode = provinceCode ? parseInt(provinceCode, 10) : null;
          if (numericDistrictCode) {
            suggestFilters.push(`districtCode = ${numericDistrictCode}`);
          } else if (numericProvinceCode) {
            suggestFilters.push(`provinceCode = ${numericProvinceCode}`);
          }
          if (minPrice) suggestFilters.push(`price >= ${parseInt(minPrice, 10)}`);
          if (maxPrice) suggestFilters.push(`price <= ${parseInt(maxPrice, 10)}`);
          suggestFilters.push(`status:'active'`);

          const suggestSearch = await algoliaIndex.search("", {
            filters: suggestFilters.join(" AND "),
            page: 0,
            hitsPerPage: 20,
          });

          suggestedCategory = {
            value: matchedSubcategory ? matchedSubcategory.value : matchedCategory.value,
            label: matchedSubcategory ? matchedSubcategory.label : matchedCategory.label,
            isSubcategory: !!matchedSubcategory
          };

          if (hits.length === 0) {
            // Nếu không có kết quả tìm kiếm chính, dùng kết quả gợi ý làm kết quả chính
            hits = suggestSearch.hits;
            nbHits = suggestSearch.nbHits;
            currentPage = suggestSearch.page;
            nbPages = suggestSearch.nbPages;
            isSuggested = true;
          } else {
            // Nếu có kết quả tìm kiếm chính, lọc các sản phẩm đã có để gợi ý ở dưới cùng
            const mainProductIds = new Set(hits.map(h => h.objectID || h.id));
            suggestedProducts = suggestSearch.hits
              .filter(h => !mainProductIds.has(h.objectID || h.id))
              .slice(0, 10);
          }
        }
      } catch (catError) {
        console.error("Lỗi khi tìm kiếm sản phẩm danh mục gợi ý:", catError);
      }
    }

    res.status(200).json({
      results: hits,
      totalResults: nbHits,
      page: currentPage,
      totalPages: nbPages,
      isSuggested,
      suggestedCategory,
      suggestedProducts
    });
  } catch (error) {
    console.error("================ LỖI ALGOLIA CHI TIẾT ================");
    console.error("Status:", error.status);
    console.error("Message:", error.message);
    console.error("=====================================================");

    res.status(500).json({
      message: "Lỗi máy chủ khi tìm kiếm.",
      algoliaError: error.message,
    });
  }
});

module.exports = router;
