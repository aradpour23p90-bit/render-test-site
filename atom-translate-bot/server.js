const express = require("express");
const path = require("path");

const app = express();
app.use(express.json({ limit: "256kb" }));
app.use(express.static(path.join(__dirname, "public")));

const PORT = process.env.PORT || 10000;
const BOT_TOKEN = process.env.BOT_TOKEN;
const PUBLIC_URL = process.env.RENDER_EXTERNAL_URL || "";
const SUPABASE_FUNCTION = "https://gjgepmfigreykxjwsapa.supabase.co/functions/v1/lifeverse-player";

async function telegram(method, body) {
  if (!BOT_TOKEN) throw new Error("BOT_TOKEN is not configured");
  const response = await fetch("https://api.telegram.org/bot" + BOT_TOKEN + "/" + method, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!data.ok) throw new Error(data.description || "Telegram API error");
  return data.result;
}

async function sendMessage(chatId, text, extra = {}) {
  return telegram("sendMessage", { chat_id: chatId, text, ...extra });
}

function gameKeyboard() {
  return { inline_keyboard: [[{ text: "🌆 ورود به LifeVerse", web_app: { url: PUBLIC_URL } }]] };
}

async function handleMessage(message) {
  if (!message?.chat?.id || !message.text) return;
  const chatId = message.chat.id;
  const text = message.text.trim();
  if (text.startsWith("/start") || text.startsWith("/lifeverse")) {
    await sendMessage(chatId,
      "🌆 به LifeVerse خوش آمدی!\n\nزندگی مجازی خودت را بساز؛ پروفایل، مهارت‌ها، اقتصاد و شهرها در دنیای بازی منتظر تو هستند.\n\nبرای شروع، دکمه زیر را بزن:",
      { reply_markup: gameKeyboard() });
    return;
  }
  if (text.startsWith("/profile") || text.startsWith("/me")) {
    await sendMessage(chatId, "برای مشاهده پروفایل و وضعیت شخصیتت، LifeVerse را باز کن:", { reply_markup: gameKeyboard() });
    return;
  }
  if (text.startsWith("/help")) {
    await sendMessage(chatId, "دستورها:\n/start - شروع بازی\n/profile - پروفایل\n/help - راهنما\n\nبازی از طریق مینی‌اپ باز می‌شود.");
  }
}

app.get("/", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.get("/healthz", (_req, res) => res.status(200).json({ ok: true, app: "LifeVerse", botTokenConfigured: Boolean(BOT_TOKEN) }));

app.post("/api/profile", async (req, res) => {
  try {
    const initData = req.body?.initData;
    if (typeof initData !== "string" || initData.length < 20) return res.status(401).json({ error: "تلگرام را از داخل خود ربات باز کن." });
    const response = await fetch(SUPABASE_FUNCTION, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ initData })
    });
    const data = await response.json();
    if (!response.ok) return res.status(response.status).json({ error: data.error || "ارتباط با پایگاه داده برقرار نشد." });
    res.json(data);
  } catch (error) {
    console.error("Profile API error:", error.message);
    res.status(502).json({ error: "سرور بازی فعلاً به پایگاه داده دسترسی ندارد." });
  }
});

app.post("/telegram-webhook", (req, res) => {
  res.sendStatus(200);
  Promise.resolve().then(async () => {
    if (req.body?.message) await handleMessage(req.body.message);
  }).catch(error => console.error("Telegram update error:", error.message));
});

app.listen(PORT, "0.0.0.0", async () => {
  console.log("LifeVerse listening on", PORT);
  if (!BOT_TOKEN || !PUBLIC_URL) {
    console.error("Missing BOT_TOKEN or RENDER_EXTERNAL_URL");
    return;
  }
  try {
    await telegram("setWebhook", {
      url: PUBLIC_URL.replace(/\/$/, "") + "/telegram-webhook",
      allowed_updates: ["message"]
    });
    await telegram("setChatMenuButton", {
      menu_button: { type: "web_app", text: "LifeVerse", web_app: { url: PUBLIC_URL } }
    });
    await telegram("setMyCommands", { commands: [
      { command: "start", description: "شروع LifeVerse" },
      { command: "profile", description: "نمایش پروفایل" },
      { command: "help", description: "راهنمای بازی" }
    ]});
    console.log("LifeVerse Telegram webhook and menu configured.");
  } catch (error) {
    console.error("Telegram setup failed:", error.message);
  }
});
