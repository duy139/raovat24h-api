// config/ml/naiveBayes.js
/**
 * ---------------------------------------------------------------------------
 * TẦNG 2: NAÏVE BAYES CLASSIFIER - CONTENT-BASED FILTERING
 * ---------------------------------------------------------------------------
 * Ý tưởng: "Dựa vào các hành động hiện tại của bạn, xác suất cao nhất bạn đang tìm kiếm danh mục nào?"
 * Quy trình hoạt động:
 * 1. Training (Huấn luyện): Đọc toàn bộ logs trên hệ thống để thống kê xác suất tiên nghiệm P(Category) 
 *    và xác suất hậu nghiệm P(Event | Category) sử dụng mô hình Bag-of-Words.
 * 2. Laplace Smoothing: Cộng thêm 1 vào các tần số sự kiện để tránh lỗi xác suất bằng 0 khi gặp sự kiện hiếm.
 * 3. Prediction (Dự đoán): Khi user có một chuỗi hành động (vd: view -> like -> search), áp dụng định lý Bayes 
 *    để tính xác suất P(Category | Chuỗi hành động).
 * 4. Recommend: Trả về các danh mục có xác suất (Probability) cao nhất.
 * ---------------------------------------------------------------------------
 */
const { EVENT_WEIGHTS } = require('./weights');

// Huấn luyện mô hình Naïve Bayes từ toàn bộ logs
function trainNaiveBayes(allLogs) {
    const categoryCounts = {};   // Số lần xuất hiện của từng danh mục
    const eventByCat = {};       // { category: { eventType: count } }
    let totalWithCat = 0;

    allLogs.forEach(log => {
        const { eventType, eventData } = log;
        let cat = eventData?.category;
        if (eventType === 'view_category') cat = eventData?.categoryValue;
        if (!cat) return;

        totalWithCat++;
        categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
        if (!eventByCat[cat]) eventByCat[cat] = {};
        eventByCat[cat][eventType] = (eventByCat[cat][eventType] || 0) + 1;
    });

    const categories = Object.keys(categoryCounts);
    const eventTypes = Object.keys(EVENT_WEIGHTS);
    const alpha = 1; // Hệ số Laplace Smoothing

    // Tính Prior P(C)
    const categoryPrior = {};
    categories.forEach(cat => {
        categoryPrior[cat] = categoryCounts[cat] / (totalWithCat || 1);
    });

    // Tính Likelihood P(eventType | category) với Laplace Smoothing
    const likelihood = {};
    categories.forEach(cat => {
        likelihood[cat] = {};
        const catTotal = Object.values(eventByCat[cat] || {}).reduce((s, v) => s + v, 0);
        eventTypes.forEach(evt => {
            const count = (eventByCat[cat]?.[evt] || 0);
            likelihood[cat][evt] = (count + alpha) / (catTotal + alpha * eventTypes.length);
        });
    });

    return { categoryPrior, likelihood, categories, eventTypes };
}

// Dự đoán danh mục cho một user
function predictNaiveBayes(model, userLogs) {
    if (!model || model.categories.length === 0) return null;
    if (userLogs.length < 2) return null; // Cần ít nhất 2 log

    const { categoryPrior, likelihood, categories } = model;

    const scores = {};
    
    // Tính điểm (Log Probability) cho từng danh mục
    // Công thức Naïve Bayes (sử dụng Log để tránh tràn số học do nhân nhiều xác suất nhỏ):
    // Score(C) = Log( P(C) ) + Σ [ Count(E) * Log( P(E | C) ) ]
    categories.forEach(cat => {
        let logProb = Math.log(categoryPrior[cat] || 1e-10); // Bắt đầu với Log xác suất tiên nghiệm (P(C))

        userLogs.forEach(log => {
            const evt = log.eventType;
            const lhVal = likelihood[cat]?.[evt];
            if (lhVal && lhVal > 0) {
                // Cộng Log xác suất hậu nghiệm (P(E|C))
                logProb += Math.log(lhVal); 
            }
        });

        scores[cat] = logProb;
    });

    // Tính Softmax đơn giản để chuyển Log Score thành Xác Suất (0 -> 1)
    // Công thức: P(C) = exp(Score(C) - MaxScore) / Σ exp(Score(i) - MaxScore)
    // Dùng MaxScore để tránh lỗi tràn số dương vô cực (Overflow)
    const maxScore = Math.max(...Object.values(scores));
    const expScores = {};
    let sumExp = 0;
    Object.entries(scores).forEach(([cat, s]) => {
        expScores[cat] = Math.exp(s - maxScore);
        sumExp += expScores[cat];
    });

    const probabilities = {};
    Object.entries(expScores).forEach(([cat, e]) => {
        probabilities[cat] = e / sumExp;
    });

    const sorted = Object.entries(probabilities)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);

    if (sorted.length === 0 || sorted[0][1] < 0.05) return null; // Độ tin cậy quá thấp

    return {
        categories: sorted.map(([cat]) => cat),
        probabilities: Object.fromEntries(sorted),
        tier: 'Naïve Bayes Classifier'
    };
}

module.exports = {
    trainNaiveBayes,
    predictNaiveBayes
};
