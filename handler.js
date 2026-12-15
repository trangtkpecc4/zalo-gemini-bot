import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, ".env") });

export const ZALO_BOT_TOKEN = process.env.ZALO_BOT_TOKEN;
export const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
// Ưu tiên 3: Sử dụng model siêu tốc gemini-3.5-flash-lite làm mặc định
export const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
// Ưu tiên 2: Tối ưu mức độ suy nghĩ (minimal cho 3.5-flash-lite, low cho 3.8-flash)
export const THINKING_LEVEL =
  process.env.THINKING_LEVEL ||
  (GEMINI_MODEL.includes("3.8") || GEMINI_MODEL.includes("4-") ? "low" : "minimal");

export const SYSTEM_INSTRUCTION =
  process.env.SYSTEM_INSTRUCTION ||
  "Bạn là trợ lý AI thông minh trên Zalo. Hãy trả lời thân thiện, rõ ràng và ngắn gọn.";

export function validateEnv() {
  if (
    !ZALO_BOT_TOKEN ||
    ZALO_BOT_TOKEN === "your_zalo_bot_token_here" ||
    !GEMINI_API_KEY ||
    GEMINI_API_KEY === "your_gemini_api_key_here"
  ) {
    console.error(
      "❌ Vui lòng điền ZALO_BOT_TOKEN và GEMINI_API_KEY thật vào file .env (hoặc Environment Variables) trước khi chạy!"
    );
    process.exit(1);
  }
}

const BASE_URL = `https://bot-api.zaloplatforms.com/bot${ZALO_BOT_TOKEN}`;
const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

// Lưu trữ interaction.id theo chatId để Gemini nhớ ngữ cảnh hội thoại
const chatSessions = new Map();

/**
 * Gọi phương thức API của Zalo Bot Platform
 */
export async function callZaloApi(method, body = {}) {
  const response = await fetch(`${BASE_URL}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return response.json();
}

/**
 * Gửi tin nhắn về Zalo (tự động chia nhỏ nếu vượt quá giới hạn 2000 ký tự)
 */
export async function sendMessage(chatId, text) {
  const MAX_LENGTH = 2000;
  for (let i = 0; i < text.length; i += MAX_LENGTH) {
    const chunk = text.slice(i, i + MAX_LENGTH);
    const res = await callZaloApi("sendMessage", {
      chat_id: chatId,
      text: chunk,
    });
    if (!res?.ok) {
      console.error("⚠️ Lỗi gửi tin nhắn Zalo:", res);
    }
  }
}

/**
 * Tải file media (Hình ảnh / Video / Audio) từ URL về dạng Base64 và xác định mime_type
 */
async function downloadMediaAsBase64(url, defaultMimeType) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Không thể tải media từ URL (${response.status})`);
  }
  const contentType = response.headers.get("content-type")?.split(";")[0]?.trim();
  const mimeType =
    contentType && contentType !== "application/octet-stream"
      ? contentType
      : defaultMimeType;
  const arrayBuffer = await response.arrayBuffer();
  const base64Data = Buffer.from(arrayBuffer).toString("base64");
  return { data: base64Data, mimeType };
}

/**
 * Trích xuất link YouTube hoặc link video trực tiếp trong văn bản (nếu có)
 */
function extractVideoUrlFromText(text) {
  if (!text) return null;
  const ytRegex =
    /https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)[\w-]+/i;
  const ytMatch = text.match(ytRegex);
  if (ytMatch) {
    return { type: "youtube", url: ytMatch[0] };
  }
  const directVideoRegex = /https?:\/\/[^\s]+\.(?:mp4|mov|webm|avi)(?:\?[^\s]*)?/i;
  const directMatch = text.match(directVideoRegex);
  if (directMatch) {
    return { type: "direct", url: directMatch[0] };
  }
  return null;
}

/**
 * Phát hiện tất cả liên kết Google Sheets hoặc Google Docs trong tin nhắn
 */
function extractGoogleLinks(text) {
  if (!text) return [];
  const results = [];

  // 1. Phát hiện Google Sheets: https://docs.google.com/spreadsheets/d/{ID}/...
  const sheetRegex =
    /https?:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9-_]+)(?:\/[^\s]*)?/gi;
  let match;
  while ((match = sheetRegex.exec(text)) !== null) {
    const fullUrl = match[0];
    const spreadsheetId = match[1];
    const gidMatch = fullUrl.match(/[#&?]gid=(\d+)/i);
    const gid = gidMatch ? gidMatch[1] : null;
    results.push({
      type: "sheets",
      url: fullUrl,
      id: spreadsheetId,
      gid,
    });
  }

  // 2. Phát hiện Google Docs: https://docs.google.com/document/d/{ID}/...
  const docRegex =
    /https?:\/\/docs\.google\.com\/document\/d\/([a-zA-Z0-9-_]+)(?:\/[^\s]*)?/gi;
  while ((match = docRegex.exec(text)) !== null) {
    results.push({
      type: "docs",
      url: match[0],
      id: match[1],
    });
  }

  return results;
}

/**
 * Tải trực tiếp nội dung bảng tính Google Sheets (CSV) hoặc Google Docs (TXT)
 */
async function fetchGoogleWorkspaceContent(linkInfo) {
  let exportUrl = "";
  if (linkInfo.type === "sheets") {
    exportUrl = `https://docs.google.com/spreadsheets/d/${linkInfo.id}/export?format=csv`;
    if (linkInfo.gid) {
      exportUrl += `&gid=${linkInfo.gid}`;
    }
  } else if (linkInfo.type === "docs") {
    exportUrl = `https://docs.google.com/document/d/${linkInfo.id}/export?format=txt`;
  }

  const response = await fetch(exportUrl, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
    },
    redirect: "follow",
  });

  const contentType = response.headers.get("content-type") || "";

  // Nếu Google chuyển hướng về trang đăng nhập (HTML) hoặc trả lỗi 401/403
  if (
    !response.ok ||
    (linkInfo.type === "sheets" && contentType.includes("text/html"))
  ) {
    throw new Error("PRIVATE_OR_INACCESSIBLE");
  }

  const rawContent = await response.text();
  // Giới hạn độ dài an toàn (~150,000 ký tự) để xử lý mượt các bảng tính lớn
  const MAX_CHARS = 150000;
  const truncatedContent =
    rawContent.length > MAX_CHARS
      ? rawContent.slice(0, MAX_CHARS) + "\n...[Đã lược bớt phần cuối do file quá dài]"
      : rawContent;

  return truncatedContent;
}

/**
 * Xử lý mọi loại sự kiện tin nhắn (Văn bản, Google Sheets/Docs, Hình ảnh, Video, Voice) với Gemini
 */
export async function handleIncomingEvent(update) {
  const eventName = update?.event_name;
  const message = update?.message;
  if (!message) return;

  const chatId = message.chat?.id;
  const senderName = message.from?.display_name || "Người dùng";
  if (!chatId) return;

  const startTime = Date.now();

  try {
    // 1. Trường hợp Zalo chặn hoặc không hỗ trợ định dạng file
    if (eventName === "message.unsupported.received") {
      console.log(`⚠️ [${senderName} (${chatId})]: Gửi định dạng message.unsupported.received`);
      await sendMessage(
        chatId,
        "⚠️ Zalo Bot Platform đôi khi ẩn tin nhắn chỉ chứa mỗi đường link trần (message.unsupported.received). Để Bot đọc được link Google Sheets/YouTube/Web, bạn chỉ cần gõ thêm 1 từ bất kỳ trước link (ví dụ: 'Đọc file này https://docs.google.com/spreadsheets/...') nhé!"
      );
      return;
    }

    // 2. Gửi hiệu ứng "typing" song song ngay lập tức (không dùng await chặn luồng)
    callZaloApi("sendChatAction", {
      chat_id: chatId,
      action: "typing",
    }).catch(() => {});

    let inputPayload = null;
    let useUrlTools = false;
    const rawText = (message.text || message.caption || "").trim();

    // Kiểm tra lệnh làm mới cuộc trò chuyện
    if (rawText.toLowerCase() === "/reset" || rawText.toLowerCase() === "/start") {
      chatSessions.delete(chatId);
      await sendMessage(
        chatId,
        "🔄 Đã bắt đầu cuộc trò chuyện mới! Bạn có thể gửi văn bản, link Google Sheets, hình ảnh hoặc video cho mình nhé."
      );
      return;
    }

    // 3. Phân loại và xử lý Hình ảnh (message.image.received)
    const imageUrl =
      message.photo ||
      message.photo_url ||
      message.attachments?.find((a) => a.type === "image" || a.type === "photo")?.payload?.url;

    // 4. Phân loại và xử lý Video (message.video.received hoặc attachments dạng video)
    const videoUrl =
      message.video ||
      message.video_url ||
      message.attachments?.find((a) => a.type === "video")?.payload?.url;

    // 5. Phân loại và xử lý Ghi âm / Voice (message.voice.received)
    const voiceUrl =
      message.voice ||
      message.voice_url ||
      message.audio ||
      message.attachments?.find((a) => a.type === "voice" || a.type === "audio")?.payload?.url;

    if (eventName === "message.image.received" || imageUrl) {
      const promptText =
        rawText || "Hãy phân tích và mô tả chi tiết nội dung trong hình ảnh này.";
      console.log(`🖼️ [${senderName} (${chatId})] Gửi ảnh: ${imageUrl} | Caption: "${rawText}"`);

      const { data, mimeType } = await downloadMediaAsBase64(imageUrl, "image/jpeg");
      inputPayload = [
        { type: "text", text: promptText },
        { type: "image", data, mime_type: mimeType },
      ];
    } else if (eventName === "message.video.received" || videoUrl) {
      const promptText =
        rawText || "Hãy xem và tóm tắt chi tiết nội dung trong video này.";
      console.log(`🎬 [${senderName} (${chatId})] Gửi video: ${videoUrl} | Caption: "${rawText}"`);

      const { data, mimeType } = await downloadMediaAsBase64(videoUrl, "video/mp4");
      inputPayload = [
        { type: "text", text: promptText },
        { type: "video", data, mime_type: mimeType },
      ];
    } else if (eventName === "message.voice.received" || voiceUrl) {
      const promptText =
        rawText || "Hãy nghe đoạn âm thanh này và trả lời hoặc tóm tắt nội dung.";
      console.log(`🎤 [${senderName} (${chatId})] Gửi voice: ${voiceUrl}`);

      const { data, mimeType } = await downloadMediaAsBase64(voiceUrl, "audio/mp3");
      inputPayload = [
        { type: "text", text: promptText },
        { type: "audio", data, mime_type: mimeType },
      ];
    } else if (rawText) {
      // 6. Kiểm tra xem tin nhắn có chứa liên kết Google Sheets hoặc Google Docs không
      const googleLinks = extractGoogleLinks(rawText);

      if (googleLinks.length > 0) {
        const fetchedSections = [];
        for (const link of googleLinks) {
          console.log(
            `📊 [${senderName} (${chatId})] Đang tải dữ liệu Google ${link.type.toUpperCase()} (ID: ${link.id}${link.gid ? `, gid: ${link.gid}` : ""})...`
          );
          try {
            const content = await fetchGoogleWorkspaceContent(link);
            fetchedSections.push(
              `--- DỮ LIỆU TRÍCH XUẤT TỪ GOOGLE ${link.type.toUpperCase()} (${link.url}) ---\n${content}\n--- KẾT THÚC DỮ LIỆU ---`
            );
          } catch (err) {
            if (err.message === "PRIVATE_OR_INACCESSIBLE") {
              await sendMessage(
                chatId,
                `🔒 Không thể đọc được file Google ${link.type === "sheets" ? "Sheets" : "Docs"} này vì file đang để ở chế độ Riêng tư (Private).\n\n👉 Cách mở quyền: Mở file Google ${link.type === "sheets" ? "Sheets" : "Docs"} -> Bấm nút "Chia sẻ" (Share) -> Chọn "Bất kỳ ai có đường liên kết" (Anyone with the link) -> Quyền "Người xem" (Viewer), sau đó gửi lại cho mình nhé!`
              );
              return;
            }
            throw err;
          }
        }

        const userQuestion =
          rawText
            .replace(/https?:\/\/docs\.google\.com\/[^\s]+/gi, "")
            .trim() ||
          "Hãy đọc, phân tích và tóm tắt các thông tin quan trọng nhất trong bảng dữ liệu này.";

        inputPayload = `${userQuestion}\n\nDưới đây là toàn bộ nội dung thực tế trong file Google mà người dùng vừa gửi:\n\n${fetchedSections.join("\n\n")}`;
      } else {
        // Kiểm tra xem trong tin nhắn văn bản có chứa link YouTube hoặc link file .mp4 không
        const detectedVideo = extractVideoUrlFromText(rawText);
        if (detectedVideo?.type === "youtube") {
          console.log(
            `🎬 [${senderName} (${chatId})] Gửi link YouTube: ${detectedVideo.url}`
          );
          inputPayload = [
            {
              type: "text",
              text:
                rawText.replace(detectedVideo.url, "").trim() ||
                "Hãy tóm tắt nội dung video này.",
            },
            { type: "video", uri: detectedVideo.url },
          ];
        } else if (detectedVideo?.type === "direct") {
          console.log(
            `🎬 [${senderName} (${chatId})] Gửi link Video MP4: ${detectedVideo.url}`
          );
          const { data, mimeType } = await downloadMediaAsBase64(
            detectedVideo.url,
            "video/mp4"
          );
          inputPayload = [
            {
              type: "text",
              text:
                rawText.replace(detectedVideo.url, "").trim() ||
                "Hãy phân tích nội dung video này.",
            },
            { type: "video", data, mime_type: mimeType },
          ];
        } else {
          // Nếu có chứa URL trang web bên ngoài bất kỳ (http/https), tự động bật công cụ url_context cho Gemini
          if (/https?:\/\/[^\s]+/i.test(rawText)) {
            useUrlTools = true;
            console.log(`🌐 [${senderName} (${chatId})] Gửi kèm URL Web: ${rawText}`);
          } else {
            console.log(`💬 [${senderName} (${chatId})]: ${rawText}`);
          }
          inputPayload = rawText;
        }
      }
    } else {
      console.log(`ℹ️ Bỏ qua sự kiện chưa xác định (${eventName}):`, JSON.stringify(update));
      return;
    }

    const previousInteractionId = chatSessions.get(chatId);

    // Gọi Gemini qua Interactions API
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: inputPayload,
      system_instruction: SYSTEM_INSTRUCTION,
      generation_config: {
        thinking_level: THINKING_LEVEL,
      },
      ...(useUrlTools && {
        tools: [{ type: "url_context" }],
      }),
      ...(previousInteractionId && {
        previous_interaction_id: previousInteractionId,
      }),
    });

    // Lưu lại ID lượt hội thoại để duy trì ngữ cảnh (nhớ cả nội dung Google Sheets/ảnh/video vừa gửi)
    if (interaction.id) {
      chatSessions.set(chatId, interaction.id);
    }

    if (interaction.output_text) {
      const elapsedMs = Date.now() - startTime;
      console.log(
        `⚡ [Gemini (${elapsedMs}ms) -> ${senderName}]: ${interaction.output_text}`
      );
      await sendMessage(chatId, interaction.output_text);
    }
  } catch (error) {
    console.error("❌ Lỗi khi xử lý với Gemini:", error);
    await sendMessage(
      chatId,
      "Xin lỗi, hệ thống AI gặp sự cố khi đọc dữ liệu này. Bạn vui lòng thử lại nhé!"
    );
  }
}
