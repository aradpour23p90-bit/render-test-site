const express = require("express");
const crypto = require("crypto");
const path = require("path");

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const PORT = process.env.PORT || 10000;
const BOT_TOKEN = process.env.BOT_TOKEN;
const PUBLIC_URL = process.env.RENDER_EXTERNAL_URL;
const TELEGRAM_API = BOT_TOKEN ? "https://api.telegram.org/bot" + BOT_TOKEN : null;

const pendingTexts = new Map();
const LANGUAGES = {
  fa: { label: "🇮🇷 فارسی", name: "فارسی" },
  ru: { label: "🇷🇺 روسی", name: "روسی" },
  en: { label: "🇬🇧 انگلیسی", name: "انگلیسی" }
};

async function telegram(method, body) {
  if (!TELEGRAM_API) throw new Error("BOT_TOKEN تنظیم نشده است.");
  const response = await fetch(TELEGRAM_API + "/" + method, {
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

function detectLanguage(text) {
  const fa = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const ru = (text.match(/[\u0400-\u04FF]/g) || []).length;
  const en = (text.match(/[A-Za-z]/g) || []).length;
  const scores = [{ code: "fa", count: fa }, { code: "ru", count: ru }, { code: "en", count: en }]
    .sort((a, b) => b.count - a.count);
  if (!scores[0].count) return null;
  if (scores[1].count && scores[0].count < scores[1].count * 1.15) return null;
  return scores[0].code;
}

function decodeHtml(text) {
  return String(text)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

async function translateText(text, from, to) {
  const url = new URL("https://api.mymemory.translated.net/get");
  url.searchParams.set("q", text.slice(0, 4500));
  url.searchParams.set("langpair", from + "|" + to);
  const response = await fetch(url, { headers: { "user-agent": "AtomTranslatebot/2.0" } });
  if (!response.ok) throw new Error("سرویس ترجمه فعلاً پاسخ نمی‌دهد.");
  const data = await response.json();
  if (data.responseStatus !== 200 || !data.responseData?.translatedText) {
    throw new Error("ترجمه برای این متن در دسترس نیست. کمی بعد دوباره امتحان کنید.");
  }
  return decodeHtml(data.responseData.translatedText);
}

function verifyTelegramInitData(initData) {
  if (!BOT_TOKEN || !initData) return false;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  if (!hash || !authDate || Math.abs(Date.now() / 1000 - authDate) > 86400) return false;
  params.delete("hash");
  params.delete("signature");
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => key + "=" + value)
    .join("\n");
  const secretKey = crypto.createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  const expected = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function languageKeyboard(source) {
  const targets = ["fa", "ru", "en"].filter(code => code !== source);
  const rows = targets.map(code => [{ text: LANGUAGES[code].label, callback_data: "tr|" + code }]);
  rows.push([{ text: "🌐 ترجمه خودکار (هر دو زبان)", callback_data: "tr|auto" }]);
  return { inline_keyboard: rows };
}

async function handleMessage(message) {
  if (!message?.chat?.id || !message.text) return;
  const chatId = message.chat.id;
  const text = message.text.trim();

  if (text.startsWith("/start")) {
    pendingTexts.delete(chatId);
    const keyboard = PUBLIC_URL ? {
      inline_keyboard: [[{ text: "🌐 باز کردن مترجم", web_app: { url: PUBLIC_URL } }]]
    } : undefined;
    await sendMessage(chatId,
      "سلام! 👋 به Atom Translate خوش آمدید.\n\nمی‌توانید از مینی‌اپ برای ترجمه استفاده کنید یا متن را همین‌جا بفرستید.",
      keyboard ? { reply_markup: keyboard } : {});
    return;
  }
  if (text.startsWith("/help")) {
    await sendMessage(chatId, "متن را بفرستید و زبان مقصد را انتخاب کنید؛ یا از دکمه «باز کردن مترجم» استفاده کنید.");
    return;
  }
  if (text.startsWith("/cancel")) {
    pendingTexts.delete(chatId);
    await sendMessage(chatId, "درخواست قبلی لغو شد. متن جدید را بفرستید.");
    return;
  }
  if (text.length > 4500) {
    await sendMessage(chatId, "متن خیلی طولانی است. حداکثر حدود ۴۵۰۰ نویسه بفرستید.");
    return;
  }

  const source = detectLanguage(text);
  if (!source) {
    await sendMessage(chatId, "زبان متن را با اطمینان تشخیص ندادم. لطفاً متن فارسی، روسی یا انگلیسی واضح‌تری بفرستید.");
    return;
  }
  pendingTexts.set(chatId, { text, source });
  await sendMessage(chatId,
    "زبان متن شما: " + LANGUAGES[source].name + "\n\nزبان مقصد را انتخاب کنید:",
    { reply_markup: languageKeyboard(source) });
}

async function handleCallback(query) {
  const chatId = query.message?.chat?.id;
  const messageId = query.message?.message_id;
  if (!chatId) return;
  const choice = (query.data || "").split("|")[1];
  const pending = pendingTexts.get(chatId);
  if (!pending) {
    await telegram("answerCallbackQuery", { callback_query_id: query.id, text: "متن قبلی در دسترس نیست؛ دوباره بفرستید." });
    return;
  }
  await telegram("answerCallbackQuery", { callback_query_id: query.id, text: "در حال ترجمه..." });
  const targets = choice === "auto" ? ["fa", "ru", "en"].filter(code => code !== pending.source) : [choice];
  if (!targets.length || targets.some(code => !LANGUAGES[code] || code === pending.source)) return;
  try {
    const results = [];
    for (const target of targets) {
      const translated = await translateText(pending.text, pending.source, target);
      results.push(LANGUAGES[target].label + "\n" + translated);
    }
    await sendMessage(chatId, results.join("\n\n━━━━━━━━━━━━━━\n\n"), {
      reply_to_message_id: messageId, disable_web_page_preview: true
    });
  } catch (error) {
    await sendMessage(chatId, "❌ " + (error.message || "خطا در ترجمه"));
  }
}

app.get("/", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.get("/healthz", (_req, res) => res.status(200).json({ ok: true, botTokenConfigured: Boolean(BOT_TOKEN) }));

app.post("/api/translate", async (req, res) => {
  try {
    const { text, source, target, initData } = req.body || {};
    if (!verifyTelegramInitData(initData)) return res.status(401).json({ error: "لطفاً مینی‌اپ را از داخل تلگرام باز کنید." });
    if (typeof text !== "string" || !text.trim()) return res.status(400).json({ error: "متنی برای ترجمه وارد کنید." });
    if (text.length > 4500) return res.status(413).json({ error: "حداکثر طول متن ۴۵۰۰ نویسه است." });
    if (!LANGUAGES[target]) return res.status(400).json({ error: "زبان مقصد معتبر نیست." });
    const detected = source === "auto" ? detectLanguage(text) : source;
    if (!LANGUAGES[detected]) return res.status(400).json({ error: "زبان مبدأ را مشخص کنید یا متن واضح‌تری وارد کنید." });
    if (detected === target) return res.status(400).json({ error: "زبان مبدأ و مقصد یکسان هستند." });
    const translatedText = await translateText(text.trim(), detected, target);
    res.json({ translatedText, detectedSource: detected, sourceName: LANGUAGES[detected].name, targetName: LANGUAGES[target].name });
  } catch (error) {
    console.error("Translation failed:", error.message);
    res.status(502).json({ error: error.message || "ترجمه انجام نشد." });
  }
});

app.post("/telegram-webhook", async (req, res) => {
  res.sendStatus(200);
  try {
    if (req.body.message) await handleMessage(req.body.message);
    if (req.body.callback_query) await handleCallback(req.body.callback_query);
  } catch (error) {
    console.error("Update handling failed:", error.message);
  }
});

app.listen(PORT, "0.0.0.0", async () => {
  console.log("AtomTranslatebot listening on port", PORT);
  if (!BOT_TOKEN || !PUBLIC_URL) {
    console.log("Set BOT_TOKEN and ensure RENDER_EXTERNAL_URL is available.");
    return;
  }
  try {
    await telegram("setWebhook", {
      url: PUBLIC_URL.replace(/\/$/, "") + "/telegram-webhook",
      allowed_updates: ["message", "callback_query"]
    });
    await telegram("setChatMenuButton", {
      menu_button: { type: "web_app", text: "ترجمه", web_app: { url: PUBLIC_URL } }
    });
    console.log("Telegram webhook and Mini App menu button configured.");
  } catch (error) {
    console.error("Telegram setup failed:", error.message);
  }
});
