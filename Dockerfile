# Sử dụng base image Node.js 18-alpine nhẹ gọn
FROM node:18-alpine

# Thiết lập thư mục làm việc trong container
WORKDIR /usr/src/app

# Sao chép package.json và package-lock.json để cài đặt dependencies trước
COPY package*.json ./

# Cài đặt các dependencies sản xuất
RUN npm ci --only=production

# Sao chép toàn bộ mã nguồn vào container
COPY . .

# Mở cổng API
EXPOSE 5001

# Khởi chạy ứng dụng
CMD ["npm", "start"]
