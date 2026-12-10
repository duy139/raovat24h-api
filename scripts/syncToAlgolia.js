require('dotenv').config({ path: '../.env' });
const db = require('../config/firebaseAdminConfig');
const algoliaIndex = require('../config/algoliaClient');
const admin = require("firebase-admin"); // <<< THÊM IMPORT NÀY VÀO

// --- HÀM TIỆN ÍCH CHUYỂN ĐỔI NGÀY THÁNG THÔNG MINH ---
const convertDateToTimestamp = (dateField) => {
    if (!dateField) {
        return new Date().getTime(); // Nếu không có, lấy thời gian hiện tại
    }
    // Trường hợp 1: Nó là Timestamp của Firestore (có hàm toMillis)
    if (typeof dateField.toMillis === 'function') {
        return dateField.toMillis();
    }
    // Trường hợp 2: Nó là Date object của Javascript (có hàm getTime)
    if (dateField instanceof Date) {
        return dateField.getTime();
    }
    // Trường hợp 3: Nó là một chuỗi (string), thử parse nó
    if (typeof dateField === 'string') {
        const parsedDate = new Date(dateField);
        if (!isNaN(parsedDate)) {
            return parsedDate.getTime();
        }
    }
    // Nếu không phải các trường hợp trên, trả về timestamp hiện tại
    console.warn("Không nhận dạng được định dạng ngày tháng, dùng thời gian hiện tại.", dateField);
    return new Date().getTime();
};


async function syncFirestoreToAlgolia() {
    try {
        console.log('Bắt đầu dọn dẹp rác trên Algolia...');
        
        // 1. GỌI LỆNH XÓA VÀ CHỜ NÓ XÓA XONG 100%
        const clearTask = await algoliaIndex.clearObjects();
        // THẦN CHÚ Ở ĐÂY: Bắt code đợi Algolia xử lý xong cái task xóa
        await algoliaIndex.waitTask(clearTask.taskID); 
        console.log('✅ Đã xóa sạch bong sáng bóng index cũ trên Algolia.');

        // 2. BẮT ĐẦU LẤY DATA MỚI TỪ FIRESTORE
        console.log('Đang lấy dữ liệu "active" từ Firestore...');
        const snapshot = await db.collection('products').get();

        if (snapshot.empty) {
            console.log('Không có sản phẩm nào trên Firestore để đồng bộ.');
            return;
        }

        const objects = snapshot.docs.map(doc => {
            const data = doc.data();

            if (data.status !== 'active') {
                return null;
            }

            const algoliaObject = {
                objectID: doc.id,
                ...data,
                price: data.price ? Number(data.price) : 0,
                provinceCode: data.provinceCode ? parseInt(data.provinceCode, 10) : null,
                districtCode: data.districtCode ? parseInt(data.districtCode, 10) : null,
                createdAt: convertDateToTimestamp(data.createdAt),
                updatedAt: convertDateToTimestamp(data.updatedAt),
            };
            
            delete algoliaObject.pendingData;
            return algoliaObject;
        }).filter(Boolean);

        if (objects.length === 0) {
            console.log('Không có sản phẩm "active" nào để đồng bộ.');
            return;
        }

        console.log(`Đang chuẩn bị đồng bộ ${objects.length} sản phẩm mới lên Algolia...`);
        
        // 3. ĐẨY DATA MỚI LÊN
        const saveTask = await algoliaIndex.saveObjects(objects, {
            autoGenerateObjectIDIfNotExist: false
        });
        
        // Đợi nó lưu xong luôn cho chắc cú
        await algoliaIndex.waitTask(saveTask.taskIDs[0]);
        console.log(`Dữ liệu ứng dụng đã được dọn dẹp sạch sẽ. (hoặc Đồng bộ hoàn tất, dữ liệu rác trên Algolia đã được dọn dẹp.`);

    } catch (error) {
        console.error('Đồng bộ thất bại:', error);
    }
}

syncFirestoreToAlgolia();