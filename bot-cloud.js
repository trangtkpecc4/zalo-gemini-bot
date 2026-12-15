import http from "http";
import {
  GEMINI_MODEL,
  THINKING_LEVEL,
  validateEnv,
  callZaloApi,
  handleIncomingEvent,
} from "./handler.js";

validateEnv();

const PORT = process.env.PORT || 3000;
const PUBLIC_URL = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || "";
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || "";

const server = http.createServer((req, res) => {
  // 1. Health check endpoint (GET /) để các nền tảng Cloud kiểm tra trạng thái sống
  if (req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(
      JSON.stringify({
        status: "online",
        mode: "cloud-webhook",
        model: GEMINI_MODEL,
        thinking_level: THINKING_LEVEL,
      })
    );
    return;
  }

  // 2. Nhận sự kiện Webhook POST từ Zalo Bot Platform (/webhook hoặc /)
  if (req.method === "POST") {
    // Kiểm tra X-Bot-Api-Secret-Token nếu có cài đặt WEBHOOK_SECRET
    if (WEBHOOK_SECRET) {
      const incomingToken = req.headers["x-bot-api-secret-token"];
      if (incomingToken !== WEBHOOK_SECRET) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, description: "Forbidden: Invalid secret token" }));
        return;
      }
    }

    let rawBody = "";
    req.on("data", (chunk) => {
      rawBody += chunk.toString();
    });

    req.on("end", () => {
      // Phản hồi 200 OK ngay lập tức (< 2s theo yêu cầu của Zalo Webhook)
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));

      try {
        const payload = JSON.parse(rawBody || "{}");
        // Zalo Webhook có thể gửi trực tiếp { event_name, message } hoặc bọc trong { result: { event_name, message } }
        const update = payload.result || payload;

        if (update?.event_name && update?.message) {
          handleIncomingEvent(update);
        }
      } catch (err) {
        console.error("❌ Lỗi phân tích JSON từ Webhook:", err.message);
      }
    });
    return;
  }

  res.writeHead(405, { "Content-Type": "text/plain" });
  res.end("Method Not Allowed");
});

server.listen(PORT, async () => {
  console.log(`☁️ Zalo Cloud Bot (Webhook Server) đang chạy tại cổng ${PORT}`);
  console.log(
    `⚡ Cấu hình tốc độ cao: model=${GEMINI_MODEL} | thinking_level=${THINKING_LEVEL}`
  );

  // Nếu có truyền biến môi trường PUBLIC_URL (hoặc tự động trên Render), tự động đăng ký setWebhook
  if (PUBLIC_URL) {
    const webhookUrl = `${PUBLIC_URL.replace(/\/$/, "")}/webhook`;
    try {
      const body = { url: webhookUrl };
      if (WEBHOOK_SECRET) {
        body.secret_token = WEBHOOK_SECRET;
      }
      const res = await callZaloApi("setWebhook", body);
      if (res?.ok) {
        console.log(`✅ Đã tự động đăng ký Zalo Webhook tại: ${webhookUrl}`);
      } else {
        console.error("⚠️ Không thể tự động đăng ký setWebhook:", res);
      }
    } catch (err) {
      console.error("⚠️ Lỗi khi gọi setWebhook:", err.message);
    }
  } else {
    console.log(
      "ℹ️ Gợi ý: Đặt biến môi trường PUBLIC_URL=https://ten-mien-cloud-cua-ban.com để bot tự động kích hoạt setWebhook khi khởi động."
    );
  }
});
