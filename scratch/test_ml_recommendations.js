// scratch/test_ml_recommendations.js
const ml = require('../config/mlRecommender');

async function testML() {
    console.log("=== BẮT ĐẦU KIỂM TRA MÔ HÌNH GỢI Ý (KNN & NAIVE BAYES) ===");
    
    console.log("\n1. Đang tải logs hệ thống...");
    const allLogs = await ml.readAllLogs(10); // Đọc tối đa 10 ngày qua
    console.log(`- Tổng số logs nạp được: ${allLogs.length}`);

    if (allLogs.length === 0) {
        console.warn("Cảnh báo: Không có logs nào trong hệ thống! Không thể thực hiện kiểm tra mô hình gợi ý.");
        return;
    }

    // Gom nhóm logs theo userId để tìm các ứng cử viên test
    const userGroups = {};
    allLogs.forEach(log => {
        if (!log.userId || log.userId === 'anonymous') return;
        if (!userGroups[log.userId]) userGroups[log.userId] = [];
        userGroups[log.userId].push(log);
    });

    console.log(`- Tìm thấy ${Object.keys(userGroups).length} user có định danh trong logs.`);

    // Tìm user có >= 5 logs để test cả KNN và Naive Bayes
    const candidateKnn = Object.entries(userGroups).find(([uid, logs]) => logs.length >= 5);
    // Tìm user có >= 2 logs để test Naive Bayes
    const candidateBayes = Object.entries(userGroups).find(([uid, logs]) => logs.length >= 2);

    if (candidateKnn) {
        const [userId, userLogs] = candidateKnn;
        console.log(`\n2. Chạy thử nghiệm KNN cho User ID: "${userId}" (${userLogs.length} logs)`);
        
        try {
            const knnResult = ml.predictKNN(allLogs, userLogs, 5);
            console.log("-> Kết quả KNN:", JSON.stringify(knnResult, null, 2));
            if (knnResult && knnResult.categories.length > 0) {
                console.log("=> TẦNG 1 (KNN): HOẠT ĐỘNG HOÀN HẢO!");
            } else {
                console.log("=> TẦNG 1 (KNN): Trả về rỗng (Có thể không đủ số hàng xóm tương đồng).");
            }
        } catch (err) {
            console.error("=> TẦNG 1 (KNN) BỊ LỖI:", err);
        }
    } else {
        console.log("\n2. Không tìm thấy user nào có >= 5 logs để test KNN (Tầng 1).");
    }

    if (candidateBayes) {
        const [userId, userLogs] = candidateBayes;
        console.log(`\n3. Chạy thử nghiệm Naive Bayes cho User ID: "${userId}" (${userLogs.length} logs)`);
        
        try {
            const model = ml.trainNaiveBayes(allLogs);
            const bayesResult = ml.predictNaiveBayes(model, userLogs);
            console.log("-> Kết quả Naive Bayes:", JSON.stringify(bayesResult, null, 2));
            if (bayesResult && bayesResult.categories.length > 0) {
                console.log("=> TẦNG 2 (NAIVE BAYES): HOẠT ĐỘNG HOÀN HẢO!");
            } else {
                console.log("=> TẦNG 2 (NAIVE BAYES): Trả về rỗng (Độ tự tin dưới ngưỡng).");
            }
        } catch (err) {
            console.error("=> TẦNG 2 (NAIVE BAYES) BỊ LỖI:", err);
        }
    } else {
        console.log("\n3. Không tìm thấy user nào có >= 2 logs để test Naive Bayes (Tầng 2).");
    }

    console.log("\n=== KẾT THÚC KIỂM TRA MÔ HÌNH ===");
}

testML().then(() => process.exit(0)).catch(err => {
    console.error("Lỗi kịch bản kiểm tra:", err);
    process.exit(1);
});
