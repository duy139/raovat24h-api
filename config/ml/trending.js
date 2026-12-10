// config/ml/trending.js
const { EVENT_WEIGHTS } = require('./weights');

// Lấy top danh mục thịnh hành trong khoảng thời gian gần đây
function getTrendingCategories(allLogs, hoursBack = 24, topN = 5) {
    const cutoff = new Date(Date.now() - hoursBack * 60 * 60 * 1000);
    const categoryScores = {};
    const categoryBreakdown = {};

    allLogs.forEach(log => {
        const logTime = new Date(log.timestamp);
        if (logTime < cutoff) return; // Chỉ tính trong khoảng thời gian chỉ định

        const weight = EVENT_WEIGHTS[log.eventType] || 1;
        let cat = log.eventData?.category;
        if (log.eventType === 'view_category') cat = log.eventData?.categoryValue;
        if (!cat) return;

        categoryScores[cat] = (categoryScores[cat] || 0) + weight;

        if (!categoryBreakdown[cat]) categoryBreakdown[cat] = {};
        categoryBreakdown[cat][log.eventType] = (categoryBreakdown[cat][log.eventType] || 0) + 1;
    });

    return Object.entries(categoryScores)
        .map(([category, score]) => ({
            category,
            score,
            eventBreakdown: categoryBreakdown[category] || {}
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, topN);
}

module.exports = {
    getTrendingCategories
};
