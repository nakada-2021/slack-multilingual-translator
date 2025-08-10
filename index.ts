import 'dotenv/config';
import { App, LogLevel } from '@slack/bolt';
import OpenAI from 'openai';

const app = new App({
  token: process.env.SLACK_BOT_TOKEN!,
  signingSecret: process.env.SLACK_SIGNING_SECRET!,
  logLevel: LogLevel.INFO,
});

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

const TARGET_LANG_LABELS = [
  { key: 'JP', title: '日本語' },
  { key: 'EN', title: 'English' },
  { key: 'ZH-TW', title: '繁體中文' },
] as const;

type TargetKey = typeof TARGET_LANG_LABELS[number]['key'];

const POST_MODE = (process.env.POST_MODE || 'thread') as 'thread' | 'inline';
const CHANNEL_ALLOWLIST = (process.env.TRANSLATE_CHANNEL_IDS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const IDEMPOTENCY_TTL_SEC = Number(process.env.IDEMPOTENCY_TTL_SEC || 3600);

/**
 * シンプルなプロセス内 TTL キャッシュ（event_id 用）
 */
const idCache = new Map<string, number>(); // key -> expireEpochSec
function idSeen(eventId?: string): boolean {
  if (!eventId) return false;
  const now = Math.floor(Date.now() / 1000);
  // GC（軽量）
  for (const [k, exp] of idCache) {
    if (exp < now) idCache.delete(k);
  }
  const exp = idCache.get(eventId);
  if (exp && exp > now) return true; // 既に見た
  idCache.set(eventId, now + IDEMPOTENCY_TTL_SEC);
  return false;
}

function channelAllowed(channel: string | undefined) {
  if (!channel) return false;
  if (CHANNEL_ALLOWLIST.length === 0) return true;
  return CHANNEL_ALLOWLIST.includes(channel);
}

function looksAlreadyTranslated(text: string) {
  if (process.env.SKIP_IF_FORMAT_PRESENT !== 'true') return false;
  return /(^|\n)(JP:|EN:|ZH-TW:)/i.test(text);
}

function stripSlackArtifacts(text: string) {
  return text.trim();
}

const SYSTEM_PROMPT = [
  'You are a professional multilingual translator for Slack. Translate the user\'s message into all of the following languages and output in a strict, fixed format.',
  '',
  'Languages to output:',
  '- JP (Japanese)',
  '- EN (English)',
  '- ZH-TW (Traditional Chinese)',
  '',
  'Rules:',
  '1) Output format MUST be exactly:',
  'JP: <Japanese>',
  'EN: <English>',
  'ZH-TW: <Traditional Chinese>',
  '2) Do not add explanations or extra commentary.',
  '3) Preserve names, @mentions, #channels, URLs, code blocks, and inline code.',
  '4) If the source contains code blocks (``` ... ```), keep them unchanged and do not translate inside code.',
  '5) Keep tone and level of formality natural for business Slack.'
].join('\n');

async function translateAll(message: string): Promise<Record<TargetKey, string>> {
  const userText = stripSlackArtifacts(message);

  const completion = await openai.chat.completions.create({
    model: 'gpt-5-nano',
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userText },
    ],
    temperature: 0.2,
  });

  const raw = completion.choices[0]?.message?.content || '';
  const out: Record<TargetKey, string> = { 'JP': '', 'EN': '', 'ZH-TW': '' } as any;
  for (const { key } of TARGET_LANG_LABELS) {
    const m = raw.match(new RegExp(`${key}:(.*?)(?:\n[A-Z\-]+:|$)`, 'is'));
    out[key as TargetKey] = (m?.[1] || '').trim();
  }
  return out;
}

function buildBlocks(original: string, t: Record<TargetKey, string>) {
  const blocks: any[] = [];
  blocks.push({ type: 'section', text: { type: 'mrkdwn', text: '*\uD83C\uDF10 自動翻訳 / Auto Translation*' } });
  blocks.push({ type: 'divider' });
  for (const lang of TARGET_LANG_LABELS) {
    const text = t[lang.key as TargetKey];
    if (!text) continue;
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: `*${lang.title}*\n${text}` },
    });
  }
  blocks.push({ type: 'context', elements: [ { type: 'mrkdwn', text: '原文 / Original:\n' + cutForContext(original, 400) } ] });
  return blocks;
}

function cutForContext(s: string, max = 400) {
  if (s.length <= max) return s;
  return s.slice(0, max - 3) + '...';
}

// メッセージイベント
app.message(async ({ message, client, logger, say, context }) => {
  try {
    const m = message as any;

    // === 1) Bot由来メッセージのスキップ ===
    if (m.subtype === 'bot_message') return;
    if (process.env.SKIP_BOT_MESSAGES === 'true' && (m.bot_id || (m.user && m.user === (context as any).botUserId))) return;

    const channel = m.channel as string | undefined;
    if (!channelAllowed(channel)) return;

    const text = (m.text || '').toString();
    if (!text) return;

    // === 2) 既に翻訳済み形式の再翻訳抑止 ===
    if (looksAlreadyTranslated(text)) return;

    // === 3) Slackの同一イベント再送（冪等性） ===
    const eventId = (context as any).body?.event_id as string | undefined;
    if (idSeen(eventId)) return; // 既に処理済み

    // === 4) 自分が投下した翻訳メッセージ（メタデータ）を無視 ===
    if (m.metadata?.event_type === 'auto_translation') return;

    // スレッド返信固定（原文のスレッドにだけ投稿）
    const thread_ts = POST_MODE === 'thread' ? (m.thread_ts || m.ts) : undefined;

    const translated = await translateAll(text);

    if (POST_MODE === 'thread') {
      await client.chat.postMessage({
        channel: channel!,
        thread_ts,
        blocks: buildBlocks(text, translated),
        text: `Auto translation: JP/EN/ZH-TW`,
        metadata: { event_type: 'auto_translation', event_payload: { languages: ['JP', 'EN', 'ZH-TW'] } } as any,
      });
    } else {
      const header = await client.chat.postMessage({
        channel: channel!,
        text: ':globe_with_meridians: Auto translation below',
        metadata: { event_type: 'auto_translation', event_payload: { mode: 'inline' } } as any,
      });
      for (const lang of TARGET_LANG_LABELS) {
        const body = translated[lang.key as TargetKey];
        if (!body) continue;
        const messageOptions: any = {
          channel: channel!,
          text: `${lang.key}: ${body}`,
          metadata: { event_type: 'auto_translation', event_payload: { lang: lang.key } } as any,
        };
        if (header.ts) {
          messageOptions.thread_ts = header.ts;
        }
        await client.chat.postMessage(messageOptions);
      }
    }
  } catch (err) {
    console.error(err);
  }
});

// ヘルスチェック用（Ops）
app.command('/translate-ping', async ({ ack, respond }) => {
  await ack();
  await respond({ text: 'pong' });
});

// 起動
(async () => {
  const port = process.env.PORT ? Number(process.env.PORT) : 3000;
  await app.start({ port });
  console.log(`⚡️ Translator Bot is running on port ${port}`);
})();
