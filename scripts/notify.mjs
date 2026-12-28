#!/usr/bin/env node
/**
 * CLI：node scripts/notify.mjs "訊息"（或 stdin）
 * 用喺 GitHub Actions failure step／外部 script。
 */
import { sendTelegram } from './lib/notify.mjs';

const text = process.argv.slice(2).join(' ').trim() || '九格半通知（冇內容）';
const ok = await sendTelegram(text);
process.exit(ok || (!process.env.TELEGRAM_BOT_TOKEN && !process.env.TELEGRAM_CHAT_ID) ? 0 : 1);
