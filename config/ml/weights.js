// config/ml/weights.js
// Trọng số hành vi người dùng
const EVENT_WEIGHTS = {
    view_product: 1,
    view_category: 1.5,
    search: 2,
    like_product: 3,
    comment_product: 4,
    click_contact: 5
};

module.exports = {
    EVENT_WEIGHTS
};
