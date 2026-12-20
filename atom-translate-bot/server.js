const express = require("express");

const app = express();
app.use(express.json({ limit: "1mb" }));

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
  return telegram("sendMessage", {
    chat_id: chatId,
    text,
    ...extra
  });
}

function detectLanguage(text) {
  const fa = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const ru = (text.match(/[\u0400-\u04FF]/g) || []).length;
  const en = (text.match(/[A-Za-z]/g) || []).length;

  const scores = [
    { code: "fa", count: fa },
    { code: "ru", count: ru },
    { code: "en", count: en }
  ].sort((a, b) => b.count - a.count);

  if (scores[0].count === 0) return null;
  if (scores[1].count > 0 && scores[0].count < scores[1].count * 1.15) return null;
  return scores[0].code;
}

function decodeHtml(text) {
  return String(text)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

async function translateText(text, from, to) {
  const url = new URL("https://api.mymemory.translated.net/get");
  url.searchParams.set("q", text.slice(0, 4500));
  url.searchParams.set("langpair", from + "|" + to);

  const response = await fetch(url, { headers: { "user-agent": "AtomTranslatebot/1.0" } });
  if (!response.ok) throw new Error("سرویس ترجمه فعلاً پاسخ نمی‌دهد.");
  const data = await response.json();

  if (data.responseStatus !== 200 || !data.responseData?.translatedText) {
    throw new Error("ترجمه برای این متن در دسترس نیست. کمی بعد دوباره امتحان کنید.");
  }

  return decodeHtml(data.responseData.translatedText);
}

function languageKeyboard(source) {
  const targets = ["fa", "ru", "en"].filter(code => code !== source);
  const rows = targets.map(code => [{
    text: LANGUAGES[code].label,
    callback_data: "tr|" + code
  }]);
  rows.push([{ text: "🌐 ترجمه خودکار (هر دو زبان)", callback_data: "tr|auto" }]);
  return { inline_keyboard: rows };
}

async function handleMessage(message) {
  if (!message?.chat?.id || !message.text) return;

  const chatId = message.chat.id;
  const text = message.text.trim();

  if (text.startsWith("/start")) {
    pendingTexts.delete(chatId);
    await sendMessage(
      chatId,
      "سلام! 👋 به ربات مترجم Atom خوش آمدید.\n\nلطفاً متن مورد نظر را بفرستید تا زبانش را تشخیص بدهم."
    );
    return;
  }

  if (text.startsWith("/help")) {
    await sendMessage(chatId, "متن را بفرستید، سپس زبان مقصد را از دکمه‌های زیر پیام انتخاب کنید. با «ترجمه خودکار» متن به هر دو زبان دیگر ترجمه می‌شود.");
    return;
  }

  if (text.startsWith("/cancel")) {
    pendingTexts.delete(chatId);
    await sendMessage(chatId, "درخواست قبلی لغو شد. متن جدید را بفرستید.");
    return;
  }

  if (text.length > 4500) {
    await sendMessage(chatId, "متن خیلی طولانی است. لطفاً متن کوتاه‌تری بفرستید (حداکثر حدود ۴۵۰۰ نویسه).");
    return;
  }

  const source = detectLanguage(text);
  if (!source) {
    await sendMessage(chatId, "نتوانستم زبان متن را با اطمینان تشخیص بدهم. لطفاً متن فارسی، روسی یا انگلیسی واضح‌تری بفرستید.");
    return;
  }

  pendingTexts.set(chatId, { text, source });
  const sourceName = LANGUAGES[source].name;
  await sendMessage(
    chatId,
    "زبان متن شما: " + sourceName + "\n\nلطفاً زبان مورد نظر برای ترجمه را انتخاب کنید:",
    { reply_markup: languageKeyboard(source) }
  );
}

async function handleCallback(query) {
  const chatId = query.message?.chat?.id;
  const messageId = query.message?.message_id;
  if (!chatId) return;

  const choice = (query.data || "").split("|")[1];
  const pending = pendingTexts.get(chatId);

  if (!pending) {
    await telegram("answerCallbackQuery", {
      callback_query_id: query.id,
      text: "متن قبلی در دسترس نیست؛ لطفاً متن را دوباره بفرستید."
    });
    return;
  }

  await telegram("answerCallbackQuery", { callback_query_id: query.id, text: "در حال ترجمه..." });

  const targets = choice === "auto"
    ? ["fa", "ru", "en"].filter(code => code !== pending.source)
    : [choice];

  if (!targets.length || targets.some(code => !LANGUAGES[code] || code === pending.source)) return;

  try {
    const results = [];
    for (const target of targets) {
      const translated = await translateText(pending.text, pending.source, target);
      results.push(LANGUAGES[target].label + "\n" + translated);
    }

    await sendMessage(chatId, results.join("\n\n━━━━━━━━━━━━━━\n\n"), {
      reply_to_message_id: messageId,
      disable_web_page_preview: true
    });
  } catch (error) {
    await sendMessage(chatId, "❌ " + (error.message || "خطا در ترجمه") + "\n\nلطفاً کمی بعد دوباره تلاش کنید.");
  }
}

app.get("/", (_req, res) => {
  res.status(200).send("AtomTranslatebot is running.");
});

app.get("/healthz", (_req, res) => {
  res.status(200).json({ ok: true, botTokenConfigured: Boolean(BOT_TOKEN) });
});

app.post("/telegram-webhook", async (req, res) => {
  res.sendStatus(200);
  try {
    const update = req.body;
    if (update.message) await handleMessage(update.message);
    if (update.callback_query) await handleCallback(update.callback_query);
  } catch (error) {
    console.error("Update handling failed:", error.message);
  }
});

app.listen(PORT, "0.0.0.0", async () => {
  console.log("AtomTranslatebot web server listening on port", PORT);

  if (!BOT_TOKEN) {
    console.log("BOT_TOKEN is not set yet; add it in Render Environment to activate the bot.");
    return;
  }

  if (!PUBLIC_URL) {
    console.error("RENDER_EXTERNAL_URL is missing; webhook could not be configured.");
    return;
  }

  try {
    await telegram("setWebhook", {
      url: PUBLIC_URL.replace(/\/$/, "") + "/telegram-webhook",
      allowed_updates: ["message", "callback_query"]
    });
    console.log("Telegram webhook configured.");
  } catch (error) {
    console.error("Webhook setup failed:", error.message);
  }
});
