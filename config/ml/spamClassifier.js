// config/ml/spamClassifier.js
const fs = require('fs');
const path = require('path');

let model = null;
let blacklist = [];

// Hàm chuẩn hóa và tách từ đơn giản cho tiếng Việt
function tokenize(text) {
    if (!text || typeof text !== 'string') return [];
    return text
        .toLowerCase()
        .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?\"']/g, " ") // Bỏ dấu câu
        .split(/\s+/)                                    // Tách theo khoảng trắng
        .filter(word => word.length > 1);                // Bỏ từ quá ngắn
}

// Huấn luyện mô hình Naive Bayes từ file RaoVatSpam.json và nạp Blacklist
function trainSpamClassifier() {
    try {
        // 1. Nạp blacklist.json
        const blacklistPath = path.join(__dirname, 'blacklist.json');
        if (fs.existsSync(blacklistPath)) {
            try {
                const rawBlacklist = fs.readFileSync(blacklistPath, 'utf8');
                blacklist = JSON.parse(rawBlacklist)
                    .map(item => item.text.toLowerCase().trim())
                    .filter(word => word.length > 0)
                    .sort((a, b) => b.length - a.length); // Sắp xếp từ dài nhất lên đầu
                console.log(`[SpamClassifier] Đã nạp thành công blacklist: ${blacklist.length} từ cấm (đã sắp xếp theo độ dài giảm dần)`);
            } catch (err) {
                console.error('[SpamClassifier] Lỗi khi nạp blacklist.json:', err.message);
            }
        }

        // 2. Huấn luyện Naive Bayes
        const filePath = path.join(__dirname, 'RaoVatSpam.json');
        if (!fs.existsSync(filePath)) {
            console.error('[SpamClassifier] Không tìm thấy file RaoVatSpam.json');
            return;
        }

        const rawData = fs.readFileSync(filePath, 'utf8');
        const dataset = JSON.parse(rawData);

        const classCounts = { ham: 0, spam: 0 };
        const wordCounts = { ham: {}, spam: {} };
        const totalWords = { ham: 0, spam: 0 };
        const vocabulary = new Set();

        dataset.forEach(item => {
            const label = item.label;
            if (label !== 'ham' && label !== 'spam') return;

            classCounts[label]++;
            const words = tokenize(item.text);

            words.forEach(word => {
                vocabulary.add(word);
                wordCounts[label][word] = (wordCounts[label][word] || 0) + 1;
                totalWords[label]++;
            });
        });

        const totalDocuments = dataset.length;
        const priors = {
            ham: classCounts.ham / totalDocuments,
            spam: classCounts.spam / totalDocuments
        };

        model = {
            priors,
            wordCounts,
            totalWords,
            vocabSize: vocabulary.size
        };

        console.log(`[SpamClassifier] Huấn luyện Naive Bayes thành công: vocabSize=${vocabulary.size}, totalDocs=${totalDocuments}`);
    } catch (error) {
        console.error('[SpamClassifier] Lỗi khi huấn luyện:', error);
    }
}

// Phân loại văn bản
function classify(text) {
    // Tự động train/nạp blacklist nếu chưa khởi tạo
    if (!model || blacklist.length === 0) {
        trainSpamClassifier();
    }

    // BƯỚC 1: KIỂM TRA BỘ LỌC TỪ CẤM (BLACKLIST HEURISTICS)
    if (text && typeof text === 'string') {
        const lowerText = text.toLowerCase();
        const matchedWords = blacklist.filter(word => lowerText.includes(word));
        
        if (matchedWords.length > 0) {
            const matchedWordString = matchedWords.join(', ');
            console.log(`[SpamClassifier] [Blacklist Triggered] Phát hiện từ cấm: "${matchedWordString}"`);
            return {
                label: 'spam',
                confidence: 1.0, // Tự tin tuyệt đối 100% khi dính từ cấm
                probSpam: 1.0,
                probHam: 0.0,
                isBlacklisted: true,
                matchedWords: matchedWords,
                matchedWord: matchedWordString
            };
        }
    }

    // BƯỚC 2: PHÂN LOẠI BẰNG NAIVE BAYES
    if (!model) return { label: 'ham', confidence: 0.5 }; // Fallback an toàn

    const words = tokenize(text);
    const scores = { ham: Math.log(model.priors.ham), spam: Math.log(model.priors.spam) };

    const alpha = 1; // Laplace Smoothing

    ['ham', 'spam'].forEach(label => {
        const wordCountMap = model.wordCounts[label];
        const denom = model.totalWords[label] + alpha * model.vocabSize;

        words.forEach(word => {
            const count = wordCountMap[word] || 0;
            const likelihood = (count + alpha) / denom;
            scores[label] += Math.log(likelihood);
        });
    });

    // Softmax để tính xác suất (confidence)
    const maxScore = Math.max(scores.ham, scores.spam);
    const expHam = Math.exp(scores.ham - maxScore);
    const expSpam = Math.exp(scores.spam - maxScore);
    const sumExp = expHam + expSpam;

    const probHam = expHam / sumExp;
    const probSpam = expSpam / sumExp;

    const predictedLabel = probSpam > probHam ? 'spam' : 'ham';
    const confidence = predictedLabel === 'spam' ? probSpam : probHam;

    return {
        label: predictedLabel,
        confidence,
        probSpam,
        probHam,
        isBlacklisted: false
    };
}

module.exports = {
    trainSpamClassifier,
    classify
};
