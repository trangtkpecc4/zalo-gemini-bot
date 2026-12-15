#!/usr/bin/env bash
set -e

echo "======================================================"
echo "🚀 Bắt đầu cài đặt Zalo Gemini Bot 24/7 trên Ubuntu VM"
echo "======================================================"

# 1. Cài đặt Node.js 22 LTS (nếu chưa có)
if ! command -v node &> /dev/null; then
  echo "📦 Đang cài đặt Node.js 22 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
else
  echo "✅ Node.js đã được cài đặt: $(node -v)"
fi

# 2. Cài đặt PM2 (Trình quản lý chạy ngầm 24/7 và tự khởi động lại khi reboot)
if ! command -v pm2 &> /dev/null; then
  echo "📦 Đang cài đặt PM2..."
  sudo npm install -g pm2
else
  echo "✅ PM2 đã được cài đặt: $(pm2 -v)"
fi

# 3. Cài đặt thư viện của dự án
echo "📦 Đang cài đặt dependencies cho bot..."
npm install --omit=dev

# 4. Khởi chạy bot.js (Long Polling - Không cần mở port / không cần tên miền)
echo "🚀 Đang khởi động zalo-gemini-bot với PM2..."
pm2 delete zalo-gemini-bot 2>/dev/null || true
pm2 start bot.js --name "zalo-gemini-bot" --restart-delay 3000

# 5. Lưu cấu hình để tự động chạy lại nếu máy ảo Google Cloud khởi động lại
pm2 save
sudo env PATH=$PATH:/usr/bin pm2 startup systemd -u $USER --hp $HOME || true

echo "======================================================"
echo "✅ HOÀN TẤT! Bot đã chạy ngầm 24/7 trên Google Cloud VM."
echo "👉 Xem log trực tiếp: pm2 logs zalo-gemini-bot"
echo "👉 Xem trạng thái:    pm2 status"
echo "👉 Khởi động lại:     pm2 restart zalo-gemini-bot"
echo "======================================================"
