// config/ml/knn.js
/**
 * ---------------------------------------------------------------------------
 * TẦNG 1: K-NEAREST NEIGHBORS (KNN) - COLLABORATIVE FILTERING
 * ---------------------------------------------------------------------------
 * Ý tưởng: "Những người có hành vi giống bạn trong quá khứ có xu hướng thích những thứ giống bạn trong tương lai."
 * Quy trình hoạt động:
 * 1. Build Vector: Chuyển đổi lịch sử hành vi (logs) của user thành một vector số học dựa trên EVENT_WEIGHTS.
 * 2. Cosine Similarity: Tính góc lệch giữa vector của user hiện tại với tất cả user khác trong hệ thống để tìm độ tương đồng.
 * 3. K-Neighbors: Lọc ra K user có độ tương đồng cao nhất (> 0).
 * 4. Aggregation: Tổng hợp và tính tổng điểm các danh mục mà K user này đã tương tác.
 * 5. Recommend: Trả về top danh mục có tổng điểm cao nhất.
 * ---------------------------------------------------------------------------
 */
const { EVENT_WEIGHTS } = require('./weights');

// Xây dựng vector hành vi của 1 user
function buildUserVector(userLogs) {
    const vector = {};
    userLogs.forEach(log => {
        const weight = EVENT_WEIGHTS[log.eventType] || 1;
        let cat = log.eventData?.category;
        if (log.eventType === 'view_category') {
            cat = log.eventData?.categoryValue;
        }
        if (cat) {
            vector[cat] = (vector[cat] || 0) + weight;
        }
    });
    return vector;
}

// Tính Cosine Similarity giữa 2 vector
// Công thức: cos(θ) = (A · B) / (||A|| * ||B||)
// Giải thích: 
// 1. (A · B) (dotProduct) = Tổng các tích của các phần tử tương ứng: Σ(Ai * Bi)
// 2. ||A|| (normA) = Độ dài (chuẩn) của vector A = √(Σ(Ai²))
// 3. Kết quả chạy từ 0 đến 1 (do điểm luôn dương), càng gần 1 thì 2 user càng giống nhau.
function cosineSimilarity(vecA, vecB) {
    const allKeys = new Set([...Object.keys(vecA), ...Object.keys(vecB)]);
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;

    allKeys.forEach(key => {
        const a = vecA[key] || 0;
        const b = vecB[key] || 0;
        dotProduct += a * b; // Tính Tử số (A · B)
        normA += a * a;      // Tính Mẫu số phần A
        normB += b * b;      // Tính Mẫu số phần B
    });

    if (normA === 0 || normB === 0) return 0; // Tránh chia cho 0
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

// Gợi ý danh mục dựa trên KNN
function predictKNN(allLogs, userLogs, k = 5) {
    if (userLogs.length < 5) return null; // Cần ít nhất 5 log mới đủ tin cậy

    const currentVector = buildUserVector(userLogs);
    if (Object.keys(currentVector).length === 0) return null;

    // Gom nhóm logs theo userId (loại bỏ anonymous)
    const userMap = {};
    allLogs.forEach(log => {
        if (!log.userId || log.userId === 'anonymous') return;
        if (!userMap[log.userId]) userMap[log.userId] = [];
        userMap[log.userId].push(log);
    });

    const currentUserId = userLogs[0]?.userId;

    // Tính cosine similarity với tất cả user khác
    const similarities = [];
    Object.entries(userMap).forEach(([uid, logs]) => {
        if (uid === currentUserId) return; // Không so sánh với chính mình
        if (logs.length < 3) return; // Bỏ qua user quá ít logs
        const otherVector = buildUserVector(logs);
        const sim = cosineSimilarity(currentVector, otherVector);
        if (sim > 0.1) { // Chỉ lấy những người đủ tương đồng
            similarities.push({ uid, similarity: sim, vector: otherVector });
        }
    });

    if (similarities.length < 2) return null; // Không đủ hàng xóm

    // Lấy Top-K hàng xóm gần nhất
    const topK = similarities
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, k);

    // Tổng hợp điểm số danh mục từ K hàng xóm (có trọng số similarity)
    const aggregatedScores = {};
    topK.forEach(neighbor => {
        Object.entries(neighbor.vector).forEach(([cat, score]) => {
            aggregatedScores[cat] = (aggregatedScores[cat] || 0) + score * neighbor.similarity;
        });
    });

    const sortedCategories = Object.entries(aggregatedScores)
        .sort((a, b) => b[1] - a[1])
        .map(([cat]) => cat)
        .slice(0, 5);

    if (sortedCategories.length === 0) return null;

    return {
        categories: sortedCategories,
        tier: 'KNN Collaborative Filtering',
        neighborCount: topK.length
    };
}

module.exports = {
    buildUserVector,
    cosineSimilarity,
    predictKNN
};
