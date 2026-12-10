// config/ml/revenueForecast.js

/**
 * Dự đoán doanh thu tương lai sử dụng hồi quy tuyến tính (Linear Regression)
 * @param {number[]} historicalData - Mảng số liệu doanh thu lịch sử theo thứ tự thời gian
 * @param {number} monthsToForecast - Số tháng cần dự báo tiếp theo
 * @returns {{ forecastData: number[], r2: number, slope: number }}
 */
function forecastRevenue(historicalData, monthsToForecast = 3) {
    const n = historicalData.length;
    if (n < 2) {
        // Nếu không đủ dữ liệu, dự báo tĩnh bằng giá trị gần nhất
        const lastVal = n === 1 ? historicalData[0] : 0;
        return {
            forecastData: Array(monthsToForecast).fill(lastVal),
            r2: 1.0,
            slope: 0
        };
    }

    // Thiết lập x: [0, 1, 2, ..., n-1]
    const x = Array.from({ length: n }, (_, i) => i);
    const y = historicalData;

    // Tính trung bình
    const meanX = x.reduce((sum, val) => sum + val, 0) / n;
    const meanY = y.reduce((sum, val) => sum + val, 0) / n;

    // Tính toán hệ số góc (slope - a) và hệ số chặn (intercept - b)
    // y = ax + b
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
        num += (x[i] - meanX) * (y[i] - meanY);
        den += (x[i] - meanX) ** 2;
    }

    const slope = den === 0 ? 0 : num / den;
    const intercept = meanY - slope * meanX;

    // Tính R2 (Hệ số xác định) để đo mức độ tin cậy của mô hình
    let ssRes = 0;
    let ssTot = 0;
    for (let i = 0; i < n; i++) {
        const predictedY = slope * x[i] + intercept;
        ssRes += (y[i] - predictedY) ** 2;
        ssTot += (y[i] - meanY) ** 2;
    }
    const r2 = ssTot === 0 ? 1.0 : 1 - (ssRes / ssTot);

    // Dự báo doanh thu cho N tháng tiếp theo
    const forecastData = [];
    for (let i = 0; i < monthsToForecast; i++) {
        const nextX = n + i;
        const predicted = slope * nextX + intercept;
        // Doanh thu không thể âm, nên giới hạn tối thiểu bằng 0
        forecastData.push(Math.max(0, Math.round(predicted)));
    }

    return {
        forecastData,
        r2: Math.max(0, Math.min(1, r2)), // Giới hạn R2 trong [0, 1]
        slope
    };
}

module.exports = {
    forecastRevenue
};
