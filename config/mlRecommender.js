// config/mlRecommender.js
// =============================================================
// 🧠 HYBRID ML RECOMMENDATION ENGINE (FACADE)
// =============================================================

const { EVENT_WEIGHTS } = require('./ml/weights');
const { readAllLogs, getUserLogs } = require('./ml/logReader');
const { buildUserVector, cosineSimilarity, predictKNN } = require('./ml/knn');
const { trainNaiveBayes, predictNaiveBayes } = require('./ml/naiveBayes');
const { analyzeUserInterests } = require('./ml/heuristic');
const { getTrendingCategories } = require('./ml/trending');

module.exports = {
    // Trọng số
    EVENT_WEIGHTS,

    // Log Reader
    readAllLogs,
    getUserLogs,

    // KNN
    buildUserVector,
    cosineSimilarity,
    predictKNN,

    // Naive Bayes
    trainNaiveBayes,
    predictNaiveBayes,

    // Heuristic
    analyzeUserInterests,

    // Trending
    getTrendingCategories
};
