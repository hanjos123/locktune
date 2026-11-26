#!/bin/bash
# ========================================================
# Script Tự Động Cài Đặt LockTune Trên Ubuntu VPS (Không Docker)
# Hỗ trợ: Ubuntu 20.04 / 22.04 / 24.04
# ========================================================

set -e

echo "=== [1/5] Cập nhật hệ thống và cài đặt công cụ cần thiết ==="
sudo apt-get update
sudo apt-get install -y curl ffmpeg python3 python3-pip git ufw

echo "=== [2/5] Cài đặt yt-dlp bản mới nhất từ GitHub ==="
sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp
sudo chmod a+rx /usr/local/bin/yt-dlp

echo "=== [3/5] Cài đặt Node.js 20 LTS ==="
if ! command -v node &> /dev/null; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
    sudo apt-get install -y nodejs
fi

echo "=== [4/5] Cài đặt PM2 và các thư viện dự án ==="
sudo npm install -g pm2
npm install

echo "=== [5/5] Mở cổng tường lửa 80 và 3000 ==="
sudo ufw allow 80/tcp || true
sudo ufw allow 3000/tcp || true

echo "=== [HOÀN TẤT] Khởi chạy LockTune trên cổng 80 bằng PM2 ==="
# Dừng phiên bản cũ nếu có
pm2 delete locktune || true

# Chạy trực tiếp trên cổng 80 (truy cập bằng IP không cần gõ :port)
PORT=80 pm2 start server.js --name locktune

# Lưu trạng thái để tự khởi động lại cùng VPS khi reboot
pm2 save
pm2 startup | tail -n 1 | sudo bash || true

echo ""
echo "=========================================================="
echo "  🎉 LockTune đã khởi chạy thành công trên VPS của bạn!   "
echo "  👉 Truy cập ngay: http://$(curl -s ifconfig.me)          "
echo "=========================================================="
