/** Telegram 通知（冇設環境變數就 no-op，唔會 throw） */
export async function sendTelegram(text) {
  const token = (process.env.TELEGRAM_BOT_TOKEN ?? '').trim();
  const chatId = (process.env.TELEGRAM_CHAT_ID ?? '').trim();
  if (!token || !chatId) {
    console.log('[notify] Telegram 未設定（TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID），跳過');
    return false;
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: String(text).slice(0, 3900), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      console.warn('[notify] Telegram HTTP', res.status);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[notify] Telegram failed', err instanceof Error ? err.message : String(err));
    return false;
  }
}
