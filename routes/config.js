const express = require('express');
const router = express.Router();

const applicationConfig = {
    prices: {
        boostPost: 10000,
        // Bảng giá VIP mới, chi tiết hơn
        vipPackages: [
            {
                id: 'vip_1m',
                durationMonths: 1,
                name: 'Gói 1 Tháng',
                price: 200000,
                discount: 0, // Không giảm giá
                description: 'Trải nghiệm các tính năng VIP cơ bản.'
            },
            {
                id: 'vip_3m',
                durationMonths: 3,
                name: 'Gói 3 Tháng',
                price: 540000, // 180k/tháng
                discount: 10,  // Giảm 10%
                description: 'Tiết kiệm hơn cho người dùng thường xuyên.'
            },
            {
                id: 'vip_6m',
                durationMonths: 6,
                name: 'Gói 6 Tháng',
                price: 960000, // 160k/tháng
                discount: 20, // Giảm 20%
                description: 'Lựa chọn phổ biến nhất.'
            },
            {
                id: 'vip_12m',
                durationMonths: 12,
                name: 'Gói 1 Năm',
                price: 1800000, // 150k/tháng
                discount: 25, // Giảm 25%
                description: 'Tiết kiệm tối đa cho người dùng chuyên nghiệp.'
            }
        ]
    },
};

router.get('/', (req, res) => {
    res.status(200).json(applicationConfig);
});

module.exports = router;
module.exports = { router, applicationConfig };