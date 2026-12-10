// config/ml/logReader.js
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const db = require('../firebaseAdminConfig');

// Đọc toàn bộ logs từ Firestore (nếu lỗi hoặc không có dữ liệu sẽ fallback đọc các file .jsonl local)
async function readAllLogs(maxDays = 5) {
    // 1. Thử đọc từ Firestore
    try {
        const now = new Date();
        const dateLimit = new Date(now.getFullYear(), now.getMonth(), now.getDate() - maxDays);
        
        const snapshot = await db.collection('behavior_logs')
            .where('timestamp', '>=', dateLimit.toISOString())
            .orderBy('timestamp', 'desc')
            .get();
            
        if (!snapshot.empty) {
            const logs = [];
            snapshot.forEach(doc => {
                const data = doc.data();
                // Loại bỏ createdAt (Firestore timestamp object) khi trả về để tránh lỗi serialization ở API
                const { createdAt, ...rest } = data;
                logs.push(rest);
            });
            // Trả về logs sắp xếp theo thời gian tăng dần để tương thích với các thuật toán phía sau
            return logs.reverse();
        }
    } catch (err) {
        console.warn('[ML LogReader] Lỗi đọc logs từ Firestore, chuyển sang đọc file local:', err.message);
    }

    // 2. Fallback đọc file local
    const logsDir = path.join(__dirname, '../../logs');
    if (!fs.existsSync(logsDir)) return [];

    try {
        const files = fs.readdirSync(logsDir)
            .filter(f => f.startsWith('behavior-') && f.endsWith('.jsonl'))
            .sort()
            .reverse()
            .slice(0, maxDays);

        const allLogs = [];

        for (const file of files) {
            const filePath = path.join(logsDir, file);
            const fileStream = fs.createReadStream(filePath);
            const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });

            for await (const line of rl) {
                if (!line.trim()) continue;
                try {
                    allLogs.push(JSON.parse(line));
                } catch (_) { /* Bỏ qua dòng lỗi parse */ }
            }
        }

        return allLogs;
    } catch (err) {
        console.error('[ML LogReader] Lỗi đọc file logs local:', err.message);
        return [];
    }
}

// Đọc log của một người dùng cụ thể từ Firestore (fallback đọc file .jsonl local)
async function getUserLogs(userId, sessionId, maxLogs = 50) {
    // 1. Thử đọc từ Firestore
    try {
        const now = new Date();
        const dateLimit = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 5); // Xem 5 ngày gần nhất
        
        // Truy vấn logs trong 5 ngày qua trên Firestore, sau đó lọc theo userId / sessionId trong RAM
        const snapshot = await db.collection('behavior_logs')
            .where('timestamp', '>=', dateLimit.toISOString())
            .orderBy('timestamp', 'desc')
            .limit(200)
            .get();
            
        if (!snapshot.empty) {
            const userLogs = [];
            snapshot.forEach(doc => {
                const log = doc.data();
                const matchUser = userId && userId !== 'anonymous' && log.userId === userId;
                const matchSession = sessionId && log.sessionId === sessionId;
                if (matchUser || matchSession) {
                    const { createdAt, ...rest } = log;
                    userLogs.push(rest);
                }
            });
            if (userLogs.length > 0) {
                return userLogs.slice(0, maxLogs);
            }
        }
    } catch (err) {
        console.warn('[ML LogReader] Lỗi đọc user logs từ Firestore, chuyển sang đọc file local:', err.message);
    }

    // 2. Fallback đọc file local
    const logsDir = path.join(__dirname, '../../logs');
    if (!fs.existsSync(logsDir)) {
        return [];
    }

    try {
        const files = fs.readdirSync(logsDir)
            .filter(f => f.startsWith('behavior-') && f.endsWith('.jsonl'))
            .sort()
            .reverse()
            .slice(0, 5); // Đọc tối đa 5 ngày gần nhất

        const userLogs = [];

        for (const file of files) {
            if (userLogs.length >= maxLogs) break;

            const filePath = path.join(logsDir, file);
            const fileStream = fs.createReadStream(filePath);
            const rl = readline.createInterface({
                input: fileStream,
                crlfDelay: Infinity
            });

            for await (const line of rl) {
                if (!line.trim()) continue;
                try {
                    const log = JSON.parse(line);
                    const matchUser = userId && userId !== 'anonymous' && log.userId === userId;
                    const matchSession = sessionId && log.sessionId === sessionId;

                    if (matchUser || matchSession) {
                        userLogs.push(log);
                    }
                } catch (err) {
                    // Bỏ qua dòng bị lỗi parse
                }
            }
        }

        // Sắp xếp các sự kiện mới nhất trước
        return userLogs.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, maxLogs);
    } catch (error) {
        console.error("[ML LogReader] Lỗi khi đọc file log hành vi local:", error);
        return [];
    }
}

module.exports = {
    readAllLogs,
    getUserLogs
};
