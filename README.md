# Zalo Bot Platform + Gemini (Local Polling & Cloud Webhook)

Dự án kết nối **Zalo Bot Platform** (`https://bot.zaloplatforms.com`) với **Google Gemini API** (`@google/genai`), hỗ trợ đọc **Văn bản, Hình ảnh, Video (file/YouTube/MP4) và Ghi âm**.

## Cấu trúc thư mục
- [`handler.js`](file:///C:/Users/USER/.gemini/antigravity/scratch/zalo-gemini-bot/handler.js): Module lõi xử lý tin nhắn Zalo và gọi Gemini (dùng chung cho cả bản Máy cá nhân và bản Cloud).
- [`bot.js`](file:///C:/Users/USER/.gemini/antigravity/scratch/zalo-gemini-bot/bot.js): **Bản chạy trên máy cá nhân (Local)** qua cơ chế `getUpdates` (Long Polling) — không cần mở port, không cần tên miền.
- [`bot-cloud.js`](file:///C:/Users/USER/.gemini/antigravity/scratch/zalo-gemini-bot/bot-cloud.js): **Bản chạy trên Cloud 24/7 (Webhook Server)** dùng cho **Google Cloud Run, Render, Railway, Fly.io**. Tự động kích hoạt `setWebhook` nếu cấu hình biến `PUBLIC_URL`.
- [`api/webhook.js`](file:///C:/Users/USER/.gemini/antigravity/scratch/zalo-gemini-bot/api/webhook.js): **Bản Serverless cho Vercel** (chạy miễn phí không cần nuôi server).
- [`Dockerfile`](file:///C:/Users/USER/.gemini/antigravity/scratch/zalo-gemini-bot/Dockerfile): File đóng gói Docker để deploy 1-click lên Google Cloud Run / Railway / Render.

---

## 1. Chạy trên máy cá nhân (Local Polling)
```bash
npm run start:local
# hoặc: node bot.js
```

## 2. Chạy trên Cloud 24/7 (Google Cloud Run / Render / Railway)
Khi đưa lên Cloud, đặt Start Command là:
```bash
npm run start:cloud
# hoặc: node bot-cloud.js
```
Các biến môi trường (Environment Variables) cần điền trên Cloud:
- `ZALO_BOT_TOKEN`: Token của Zalo Bot
- `GEMINI_API_KEY`: API Key của Google Gemini
- `GEMINI_MODEL`: `gemini-3.5-flash-lite`
- `THINKING_LEVEL`: `minimal`
- `PUBLIC_URL`: Địa chỉ HTTPS của ứng dụng sau khi deploy (ví dụ: `https://my-zalo-bot.onrender.com`). Khi có biến này, `bot-cloud.js` sẽ **tự động gọi `setWebhook`** gắn vào Zalo cho bạn!

> **Lưu ý:** Zalo chỉ cho phép chạy 1 trong 2 chế độ tại một thời điểm (hoặc **Cloud Webhook**, hoặc **Local Polling**). Khi chạy lại `node bot.js` ở máy, bot sẽ tự động tắt Webhook để chuyển quyền nhận tin nhắn về máy cá nhân.
