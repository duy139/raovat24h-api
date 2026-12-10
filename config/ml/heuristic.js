// config/ml/heuristic.js
/**
 * ---------------------------------------------------------------------------
 * TẦNG 3: HEURISTIC SCORING (RULE-BASED FALLBACK)
 * ---------------------------------------------------------------------------
 * Ý tưởng: "Mỗi hành động của bạn có một trọng số cố định, hệ thống sẽ cộng điểm lại để xem bạn đang thích gì nhất."
 * Quy trình hoạt động:
 * 1. Thu thập: Đọc toàn bộ lịch sử hành vi (logs) của user (không cần phải quá nhiều, 1-2 hành động là đủ).
 * 2. Tính điểm: Tra cứu trọng số tĩnh trong EVENT_WEIGHTS (ví dụ: view = 1 điểm, like = 5 điểm).
 * 3. Tổng hợp: Cộng dồn điểm số theo từng danh mục.
 * 4. Recommend: Trả về danh sách các danh mục có tổng điểm cao nhất. Đóng vai trò màng lọc an toàn 
 *    nếu 2 tầng Machine Learning phía trên không đủ dữ liệu để dự đoán.
 * ---------------------------------------------------------------------------
 */
const { EVENT_WEIGHTS } = require('./weights');

// Phân tích điểm sở thích danh mục (Tầng 3 - Heuristic Scoring)
function analyzeUserInterests(userLogs) {
    const categoryScores = {};

    userLogs.forEach(log => {
        const { eventType, eventData } = log;
        const weight = EVENT_WEIGHTS[eventType] || 1;

        let category = eventData?.category;
        if (eventType === 'view_category') {
            category = eventData?.categoryValue;
        }

        if (category) {
            categoryScores[category] = (categoryScores[category] || 0) + weight;
        }
    });

    return Object.entries(categoryScores)
        .map(([category, score]) => ({ category, score }))
        .sort((a, b) => b.score - a.score);
}

module.exports = {
    analyzeUserInterests
};
