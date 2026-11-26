FROM node:20-slim

# Cài đặt Python 3, pip, curl, ffmpeg và chứng chỉ SSL
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    ffmpeg \
    curl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Tải yt-dlp bản standalone mới nhất trực tiếp từ GitHub Releases
RUN curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
    && chmod a+rx /usr/local/bin/yt-dlp

WORKDIR /app

# Cài đặt các thư viện Node.js
COPY package*.json ./
RUN npm install --production

# Sao chép toàn bộ source code
COPY . .

# Render tự động gán PORT (mặc định 10000)
ENV PORT=10000
EXPOSE 10000

CMD ["node", "server.js"]
