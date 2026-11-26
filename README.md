# LockTune Web

> Modern, lightweight YouTube playlist player with background lock-screen audio, synchronized lyrics, audio crossfade, and iOS glassmorphic UI.

---

## 🌐 Language Navigation / Chuyển đổi ngôn ngữ / 语言导航 / 言語ナビゲーション

* [Tiếng Việt](#-ti%E1%BA%BFng-vi%E1%BB%87t)
* [English](#-english)
* [简体中文](#-简体中文)
* [日本語](#-日本語)

---

## 🇻🇳 Tiếng Việt

### Tính năng chính
* **Phát trực tiếp không quảng cáo:** Sử dụng cơ chế phân giải luồng âm thanh thông minh, truyền phát trực tiếp không chứa video quảng cáo.
* **Chuyển bài mượt mà (Crossfade):** Kiến trúc âm thanh kép với thuật toán Equal-Power Crossfade (2s, 3s, 5s, 8s hoặc Tắt), giữ trọn vẹn mức năng lượng âm thanh giữa các bài hát.
* **Hỗ trợ chạy nền & Màn hình khóa (MediaSession API):** Điều khiển phát, tạm dừng, chuyển bài và hiển thị bìa album trực tiếp trên thanh thông báo/màn hình khóa di động.
* **Lời bài hát đồng bộ thời gian thực:** Tự động tìm kiếm và cuộn lời bài hát từ các nguồn mở (LRCLIB, Unison).
* **Chuyển đổi Nghe nhạc & Video 16:9:** Dễ dàng đổi qua lại giữa ảnh bìa độ phân giải cao và video YouTube 16:9 không cắt viền.
* **Giao diện phong cách iOS Glassmorphism:** Thiết kế bo góc mềm mại, hiệu ứng mờ kính tinh tế, hỗ trợ chế độ Sáng / Tối (Light / Dark).
* **Ghi nhớ trạng thái phát:** Tự động lưu bài đang nghe và mốc thời gian vào bộ nhớ cục bộ (`localStorage`).

### Cài đặt & Chạy dự án
1. Yêu cầu cài đặt [Node.js](https://nodejs.org/) (phiên bản 18 trở lên).
2. Tải mã nguồn về máy và chuyển vào thư mục dự án:
   ```bash
   cd LockTune-Web
   ```
3. Cài đặt các gói phụ thuộc:
   ```bash
   npm install
   ```
4. Khởi chạy máy chủ:
   ```bash
   npm start
   ```
5. Mở trình duyệt và truy cập: `http://localhost:3000`

### Phím tắt bàn phím
* `Phím cách (Space)`: Phát / Tạm dừng.
* `Mũi tên Trái / Phải` hoặc `J / L`: Tua lùi / tiến 5 giây.
* `Mũi tên Lên / Xuống`: Tăng / Giảm âm lượng 5%.

---

## 🇬🇧 English

### Key Features
* **Ad-Free Direct Audio Streaming:** Native lightweight stream resolver delivering smooth audio without video ads.
* **Studio Equal-Power Crossfade:** Dual-audio pipeline enabling smooth song transitions (Off, 2s, 3s, 5s, 8s) without audio dips.
* **Background & Lock-screen Playback:** Full MediaSession API integration for mobile notifications and lockscreen controls.
* **Realtime Synced Lyrics:** Automatic lyric retrieval and smooth auto-scrolling powered by LRCLIB and Unison providers.
* **Art & Video Mode Switching:** Seamless toggle between high-res artwork display and uncropped 16:9 YouTube video playback.
* **iOS Glassmorphic Design:** Elegant frosted-glass aesthetic, tactile micro-interactions, responsive mobile layout, and Dark/Light modes.
* **Instant Session Memory:** Remembers your playback position and current track automatically via `localStorage`.

### Installation & Quick Start
1. Ensure [Node.js](https://nodejs.org/) (v18+) is installed.
2. Clone or navigate to the repository directory:
   ```bash
   cd LockTune-Web
   ```
3. Install dependencies:
   ```bash
   npm install
   ```
4. Launch the application:
   ```bash
   npm start
   ```
5. Open your browser at `http://localhost:3000`.

### Keyboard Shortcuts
* `Space`: Play / Pause toggle.
* `ArrowLeft` / `ArrowRight` or `J` / `L`: Seek backward / forward 5 seconds.
* `ArrowUp` / `ArrowDown`: Adjust volume up / down by 5%.

---

## 🇨🇳 简体中文

### 主要特点
* **纯净无广告音频串流:** 智能流媒体解析引擎，免受视频贴片广告干扰。
* **专业级平滑淡入淡出 (Crossfade):** 双音频通道架构配合等功率交叉淡化算法（支持 2s、3s、5s、8s 或 关闭），让切歌过渡丝滑自然。
* **后台与锁屏播放支持 (MediaSession API):** 适配手机通知栏与锁屏控件，随时随地切歌或暂停。
* **实时滚动歌词:** 自动匹配歌词源（LRCLIB、Unison）并随音乐精确滚动高亮。
* **封面图与 16:9 视频自由切换:** 随心切换高清专辑封面或无黑边 YouTube 视频画面。
* **iOS 拟物磨砂玻璃界面 (Glassmorphism):** 细腻的毛玻璃光影质感，支持明暗双色主题，适配桌面端与移动端。
* **播放进度即时记忆:** 基于 `localStorage` 自动记忆当前歌曲及播放秒数。

### 运行指南
1. 请确保系统已安装 [Node.js](https://nodejs.org/) (18.x 或更高版本)。
2. 进入项目主目录：
   ```bash
   cd LockTune-Web
   ```
3. 安装依赖包：
   ```bash
   npm install
   ```
4. 启动服务：
   ```bash
   npm start
   ```
5. 在浏览器中访问：`http://localhost:3000`

### 快捷键指南
* `空格键 (Space)`: 播放 / 暂停。
* `方向左 / 右键` 或 `J / L`: 快退 / 快进 5 秒。
* `方向上 / 下键`: 音量增加 / 减少 5%。

---

## 🇯🇵 日本語

### 主な機能
* **広告なしのダイレクトオーディオ再生:** 動画広告のない軽量な音声ストリーミングを実現。
* **スムーズなクロスフェード (Equal-Power Crossfade):** デュアルオーディオエンジンにより、曲間の音量を自然につなぐスタジオ品質の移行効果（2秒、3秒、5秒、8秒、オフ）。
* **バックグラウンド＆ロック画面再生:** MediaSession API に対応し、スマホの通知エリアやロック画面から曲操作が可能。
* **リアルタイム同期歌詞:** 楽曲に合わせて歌詞を自動取得し、再生位置に追従して自動スクロール。
* **アートワーク / 16:9 動画モード切替:** 高画質なアルバムアート表示とクロップのない 16:9 YouTube 映像を瞬時に切り替え。
* **iOS スタイルのグラスモフィズム UI:** すりガラス効果を取り入れたスタイリッシュなデザイン。ライト／ダークモード完全対応。
* **前回の再生状態を自動復元:** `localStorage` を利用し、前回聴いていた曲と再生位置を自動保存。

### 起動手順
1. [Node.js](https://nodejs.org/) (バージョン 18 以上) をインストールしてください。
2. リポジトリのフォルダに移動します：
   ```bash
   cd LockTune-Web
   ```
3. 依存ライブラリをインストール：
   ```bash
   npm install
   ```
4. サーバーを起動：
   ```bash
   npm start
   ```
5. ブラウザで `http://localhost:3000` にアクセスしてください。

### キーボードショートカット
* `スペースキー (Space)`: 再生 / 一時停止。
* `左 / 右矢印キー` または `J / L`: 5秒 巻き戻し / 早送り。
* `上 / 下矢印キー`: 音量を 5% 上下。

---

## 📄 License
This project is open-source and released under the terms of the MIT License.
