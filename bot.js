import http from "http";
import {
  GEMINI_MODEL,
  THINKING_LEVEL,
  validateEnv,
  callZaloApi,
  handleIncomingEvent,
} from "./handler.js";

validateEnv();

// Mở cổng HTTP phụ nếu chạy trên Render Web Service (Miễn phí) để vượt qua bước kiểm tra cổng (Port Binding)
const PORT = process.env.PORT;
if (PORT) {
  http
    .createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          status: "online",
          mode: "long-polling-24-7",
          model: GEMINI_MODEL,
        })
      );
    })
    .listen(PORT, () => {
      console.log(`🌐 Đã mở cổng Health Check tại PORT ${PORT} (Tương thích Render/Railway/Fly.io)`);
    });
}

/**
 * Vòng lặp Long Polling lấy tin nhắn mới (Chạy 24/7 bằng lệnh node bot.js - Không dùng Webhook)
 */
async function startPolling() {
  try {
    const [me] = await Promise.all([
      callZaloApi("getMe"),
      callZaloApi("deleteWebhook"),
    ]);

    if (!me?.ok) {
      console.error("❌ Không thể xác thực ZALO_BOT_TOKEN. Phản hồi:", me);
      process.exit(1);
    }
    console.log(
      `✅ Đã kết nối Bot (Long Polling): ${me.result?.account_name || me.result?.id || "Zalo Bot"}`
    );
    console.log(
      `⚡ Cấu hình tốc độ cao: model=${GEMINI_MODEL} | thinking_level=${THINKING_LEVEL}`
    );
    console.log(
      "📸 Đã bật tính năng đọc: Văn bản + Google Sheets/Docs + Web URL + Hình ảnh + Video + Ghi âm"
    );
    console.log("🚀 Đang lắng nghe tin nhắn qua getUpdates (Long Polling)...");
  } catch (err) {
    console.error("❌ Lỗi khởi tạo kết nối Zalo Bot Platform:", err.message);
    process.exit(1);
  }

  while (true) {
    try {
      const data = await callZaloApi("getUpdates", { timeout: 30 });

      if (data?.ok && data.result) {
        const updates = Array.isArray(data.result) ? data.result : [data.result];

        for (const update of updates) {
          if (update?.event_name && update?.message) {
            // Chạy bất đồng bộ để không chặn các tin nhắn tiếp theo
            handleIncomingEvent(update);
          }
        }
      }
    } catch (error) {
      console.error("⚠️ Lỗi kết nối Polling, thử lại sau 2 giây:", error.message);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

startPolling();
