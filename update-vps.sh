#!/bin/bash
# ========================================================
# Script Cập Nhật LockTune Trên Ubuntu VPS
# ========================================================

set -e

echo "=== [1/3] Kéo code mới nhất từ GitHub ==="
git pull origin main

echo "=== [2/3] Cập nhật dependencies & yt-dlp ==="
npm install --production
sudo /usr/local/bin/yt-dlp -U || sudo yt-dlp -U || true

echo "=== [3/3] Khởi động lại LockTune bằng PM2 ==="
pm2 restart locktune || PORT=80 pm2 start server.js --name locktune
pm2 save

echo ""
echo "=========================================================="
echo "  ✅ Đã cập nhật LockTune lên phiên bản mới nhất!       "
echo "  👉 Kiểm tra log: pm2 logs locktune --lines 30           "
echo "=========================================================="
