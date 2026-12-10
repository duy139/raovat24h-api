// Cấu hình để script đọc được biến môi trường và khởi tạo Firebase
require('dotenv').config({ path: '../.env' }); // Chỉ đường dẫn tới file .env của backend
const db = require('../config/firebaseAdminConfig');
const path = require('path');

// --- HÀM IMPORT DỮ LIỆU TỪ FRONTEND ---
function getCategoryData() {
    // Xây dựng đường dẫn tuyệt đối đến file categoryData.js
    // ../../ -> đi từ 'raovat-api/scripts' ra thư mục gốc
    // Sau đó đi vào 'raovat-web/src/data/categoryData.js'
    const dataPath = path.resolve(__dirname, '../../raovat-web/src/data/categoryData.js');
    
    // Vì file frontend dùng 'export', mình không thể 'require' trực tiếp
    // Ta sẽ dùng một mẹo nhỏ là đọc file và eval nó (cách này chỉ an toàn cho script nội bộ)
    const fs = require('fs');
    try {
        const fileContent = fs.readFileSync(dataPath, 'utf8');
        // Xóa dòng 'export' để Node.js có thể hiểu được
        const parsableContent = fileContent.replace('export const categories =', 'module.exports =');
        
        // Tạo một module ảo để load data
        const Module = require('module');
        const tempModule = new Module();
        tempModule._compile(parsableContent, '');

        return tempModule.exports;

    } catch (error) {
        console.error("LỖI: Không đọc được file categoryData.js. Vui lòng check lại đường dẫn.");
        console.error("Đường dẫn đang tìm:", dataPath);
        throw error;
    }
}


async function seedCategories() {
    try {
        const categories = getCategoryData();
        
        if (!categories || categories.length === 0) {
            console.log("Không tìm thấy dữ liệu danh mục để import.");
            return;
        }

        console.log(`Tìm thấy ${categories.length} danh mục. Bắt đầu ném lên Firestore...`);

        // Dùng Batch Write để thực hiện tất cả các thao tác ghi trong một lần, nhanh và an toàn hơn
        const batch = db.batch();

        for (const category of categories) {
            if (!category.value) {
                console.warn(`Bỏ qua danh mục "${category.label}" vì không có 'value' (ID).`);
                continue;
            }
            // Lấy `category.value` làm Document ID
            const docRef = db.collection('categories').doc(category.value);
            // Dùng `set` để ghi đè (tạo mới hoặc cập nhật nếu đã tồn tại)
            batch.set(docRef, category);
        }

        // Commit batch lên Firestore
        await batch.commit();

        console.log(`✅✅✅ THÀNH CÔNG! Đã ném ${categories.length} danh mục lên collection 'categories'.`);

    } catch (error) {
        console.error('❌❌❌ THẤT BẠI! Có lỗi xảy ra:');
        console.error(error);
    }
}

// Chạy hàm chính
seedCategories();