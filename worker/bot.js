/**
 * worker/bluesky-bot.js - Bluesky 営業 Bot
 * @updated 2026-03-28
 *
 * Cloudflare Workers の Cron Trigger（月〜金 10:00 UTC = 19:00 JST）で起動。
 * worker/index.js の scheduled ハンドラから runBot(env) を呼び出す。
 *
 * 必要なシークレット（wrangler secret put で登録）:
 *   BLUESKY_IDENTIFIER    ... nyanmusu.bsky.social
 *   BLUESKY_APP_PASSWORD  ... Bluesky の App Password
 *   DISCORD_WEBHOOK_URL   ... エラー通知用 Discord Webhook URL
 *   BYPASS_TOKEN          ... /research・/generate のレート制限スキップトークン
 *   SUZURI_API_KEY        ... SUZURI API キー（商品生成用）
 */

import { saveToR2, getMetaFromR2, getImageFromR2, getRecentThemes } from "./r2-storage.js";
import { createSuzuriProducts } from "./suzuri.js";
import { pickFromPool, recordCpuCheckpoint, _deferOrAwait, _recordAutoCropCpu, getSeasonalFlower, getSeasonalFlowerEn, getSeasonalFlowerVisual } from "./index.js";
import { getActiveSaleInfo } from "./sale.js";
import { fetchWithRetry } from "./http-utils.js";
import { autoCropImage, compositeMonthlyWallpaper, formatAutoCropLog } from "./image-utils.js";
import { renderElementToPng, ensureFonts, getFonts } from "./svg-render.js";

// Photonは動的importで遅延ロード（Node.jsテスト環境での.wasmロード失敗を回避）
let _photonReady = false;
let _PhotonImage  = null;

async function ensurePhoton() {
  if (_photonReady) return;
  const { PhotonImage, initSync } = await import("@silvia-odwyer/photon");
  const { default: photonWasm }   = await import("@silvia-odwyer/photon/photon_rs_bg.wasm");
  initSync({ module: photonWasm });
  _PhotonImage  = PhotonImage;
  _photonReady  = true;
}

const BLUESKY_API            = "https://bsky.social/xrpc";
const SITE_URL               = "https://hiroshikuze.github.io/anniversary-cat-worker/";
export const BLUESKY_MAX_IMAGE_BYTES = 976_000; // Bluesky上限 1,000,000 bytes に余裕を持たせた値
// Bug#32: TextEncoderのインスタンス生成コストを避けるためモジュールスコープで使い回す
const ENCODER = new TextEncoder();

// 投稿文字数の実行時安全網（Bug#30）。theme/description異常時でも上限超過で投稿失敗しないよう
// grapheme数で切り詰める。Bluesky投稿は二重投稿防止のため意図的にリトライしない設計のため、
// 一度の投稿失敗は取り返せない（根本原因の修正とは独立した多重防御）。
const BLUESKY_MAX_GRAPHEMES  = 300;
const MASTODON_MAX_GRAPHEMES = 500;

// Bug#32: Intl.Segmenterのインスタンス生成コストを避けるためモジュールスコープで使い回す
const SEGMENTER = new Intl.Segmenter();

function graphemeLength(text) {
  return [...SEGMENTER.segment(text)].length;
}

// textをmax grapheme以内に切り詰める。max以下ならそのまま返す
function truncateToGraphemes(text, max) {
  if (max <= 0) return "";
  // Bug#32: text.length（UTF-16コード単位数）は書記素数の上界のため、
  // コード単位数だけで上限内と判定できる場合はSegmenterによる全文書記素分割を省略する
  if (text.length <= max) return text;
  const segments = [...SEGMENTER.segment(text)].map((s) => s.segment);
  if (segments.length <= max) return text;
  return segments.slice(0, max).join("");
}

const BLUESKY_SESSION_TIMEOUT_MS = 10_000;
const BLUESKY_UPLOAD_TIMEOUT_MS  = 10_000;
const BLUESKY_POST_TIMEOUT_MS    = 10_000;
const MASTODON_UPLOAD_TIMEOUT_MS = 10_000;
const MASTODON_POST_TIMEOUT_MS   = 10_000;

const HASHTAG_LIST        = ["#AIart", "#cat", "#kitten", "#ほのぼの", "#猫", "#にゃんバーサリー"];
const HASHTAGS            = HASHTAG_LIST.join(" ");
const MASTODON_EXTRA_TAGS = ["#Nyaniversary"];

// ---------------------------------------------------------------------------
// 投稿テキスト生成
// ---------------------------------------------------------------------------

/**
 * テーマ文字列をBlueskyハッシュタグ文字列（#付き）に変換する。
 * Unicode文字・数字・アンダースコア以外（空白・記号等）を除去し、最大30文字でトリム。
 * 空文字になる場合は null を返す。
 * @param {string|null} theme
 * @returns {string|null}
 */
export function buildThemeTag(theme) {
  if (!theme) return null;
  const normalized = theme.replace(/[^\p{L}\p{N}_]/gu, "");
  if (!normalized) return null;
  return `#${normalized.slice(0, 30)}`;
}

/**
 * BlueskyのAT URI（`at://{did}/app.bsky.feed.post/{rkey}`・`createPost()`戻り値の`uri`）から
 * 投稿ページURL（`https://bsky.app/profile/{identifier}/post/{rkey}`）を組み立てる。
 * didではなくハンドル（例: nyanmusu.bsky.social）を渡すことで人間に読みやすいURLになる。
 * @param {string|null} uri - AT URI
 * @param {string} identifier - env.BLUESKY_IDENTIFIER（ハンドル）
 * @returns {string|null} 抽出できない場合はnull
 */
export function buildBlueskyPostUrl(uri, identifier) {
  if (!uri) return null;
  const rkey = uri.split("/").pop();
  if (!rkey || rkey === uri) return null;
  return `https://bsky.app/profile/${identifier}/post/${rkey}`;
}

// ---------------------------------------------------------------------------
// CTA行（重み付き確率でランダム選択・「Bot感」低減のため2026-07追加）
// ---------------------------------------------------------------------------
// CAT_PERSONALITIES/CAT_EMOTIONS（worker/index.js）と同じ「重み付き配列 + pick関数」パターン。
// 各バリアントは日本語版(ja)・英語版(en)をペアで保持し、Bluesky/Mastodonで同じトーンになるようにする。
// [0]（weight最大）はbuildPostText/buildMastodonTextのcta引数デフォルト値と一致させ、
// cta省略時に従来と完全に同一の文言を返す（後方互換）。
const CTA_VARIANTS = [
  { weight: 40, ja: "あなたも今日の #にゃんバーサリー を作ってみませんか？",
                en: "Why don't you try making your own #Nyaniversary today?" },
  { weight: 15, ja: "あなたの記念日も、猫と一緒に描いてみませんか？",
                en: "Why not have a cat celebrate your own anniversary too?" },
  { weight: 15, ja: "今日という日を、あなただけの猫イラストにしてみませんか？",
                en: "Why not turn today into your own one-of-a-kind cat illustration?" },
  { weight: 15, ja: "この子みたいな猫、あなたの記念日にも登場させてみませんか？",
                en: "Why not have a cat like this star in your own anniversary?" },
  { weight: 15, ja: "あなたの大切な日も #にゃんバーサリー にしてみませんか？",
                en: "Why not make your own special day a #Nyaniversary too?" },
];

export function pickCta() {
  const total = CTA_VARIANTS.reduce((s, c) => s + c.weight, 0);
  let r = Math.random() * total;
  for (const c of CTA_VARIANTS) {
    r -= c.weight;
    if (r <= 0) return c;
  }
  return CTA_VARIANTS[0];
}

// ---------------------------------------------------------------------------
// 投稿フォーマット（short/full・重み付き確率でランダム選択・2026-10追加）
// ---------------------------------------------------------------------------
// CAT_PERSONALITIES/CTA_VARIANTSと同じ「重み付き配列 + pick関数」パターン。
// short: テーマ連動の一言（themeHook）＋URL＋タグのみで、説明文・CTAを省き宣伝ポストっぽさを抑える。
// full: 従来の説明文＋CTA構成。効果比較・「何のサービスか」の再認知のため1/5残す（ユーザー判断）。
const POST_FORMAT_VARIANTS = [
  { weight: 80, format: "short" },
  { weight: 20, format: "full" },
];

export function pickPostFormat() {
  const total = POST_FORMAT_VARIANTS.reduce((s, v) => s + v.weight, 0);
  let r = Math.random() * total;
  for (const v of POST_FORMAT_VARIANTS) {
    r -= v.weight;
    if (r <= 0) return v.format;
  }
  return POST_FORMAT_VARIANTS[0].format;
}

// 季節の花補充エントリ（「{花}の季節」）は1日限定の記念日ではないため、見出しを現在形にする
function isSeasonTheme(theme) {
  return theme.endsWith("の季節");
}

function buildHeaderJa(theme) {
  if (isSeasonTheme(theme)) return `今は「${theme}」！🐱`;
  return theme.endsWith("の日") ? `今日は「${theme}」！🐱` : `今日は「${theme}」の日！🐱`;
}

function buildHeaderEn(theme, safeThemeEn) {
  return isSeasonTheme(theme) ? `It's "${safeThemeEn}" now!` : `Today is "${safeThemeEn}"!`;
}

/**
 * Bluesky 投稿テキストを生成する。
 * Bluesky の上限は 300 grapheme。full形式では最大 ~210 grapheme 程度に収まる。
 * @param {string} theme
 * @param {string} description
 * @param {string} [pageUrl] - 個別作品URL（?id=bot/YYYY-MM-DD）。SITE_URLと同値の場合は📸行を省略
 * @param {string|null} [guestSnsTag] - ゲスト動物の英語タグ（例: "#dog"）。null の場合は省略
 * @param {{ja: string, en: string}} [cta] - CTA行（pickCta()の戻り値）。省略時は固定文言（後方互換）
 * @param {string|null} [themeHook] - テーマ連動のウィットに富んだ一言（2026-10追加）。short形式でのみ使用
 * @param {"short"|"full"} [format] - pickPostFormat()の戻り値。省略時はfull（後方互換）。
 *   "short"でもthemeHookが空の場合はfullにフォールバックする
 */
export function buildPostText(theme, description, pageUrl = SITE_URL, guestSnsTag = null, cta = CTA_VARIANTS[0], themeHook = null, format = "full") {
  const themeTag    = buildThemeTag(theme);
  const baseTags    = themeTag ? `${themeTag} ${HASHTAGS}` : HASHTAGS;
  const allTags     = guestSnsTag ? `${baseTags} ${guestSnsTag}` : baseTags;
  const tags        = `\n\n${allTags}`;

  // short形式: テーマ連動の一言＋pageUrl（個別作品URL。R2保存失敗時はSITE_URL）＋タグのみ
  // （説明文・CTA行は省略）。themeHookが空の場合はshort指定でもfullにフォールバックする
  // （short版はthemeHook必須）。Bug#43: ここでSITE_URL固定にしていたためpageUrlが無視されていた。
  if (format === "short" && themeHook) {
    return truncateToGraphemes(`${themeHook}\n${pageUrl}` + tags, BLUESKY_MAX_GRAPHEMES);
  }

  const header      = buildHeaderJa(theme);
  const artworkLine = pageUrl !== SITE_URL ? `\n\n📸 ${pageUrl}` : "";
  const ctaLine     = `\n\n${cta.ja}\n${SITE_URL}`;
  const footer      = artworkLine + ctaLine + tags;

  // Bug#30: theme破損等の想定外要因で300 grapheme上限を超えないよう、header・URL・CTA・
  // タグは常に保持し、descriptionのみ残り予算に合わせて切り詰める
  // （descriptionありの場合は区切りの改行1文字分も予算から差し引く）
  const budget = BLUESKY_MAX_GRAPHEMES - graphemeLength(header + footer) - (description ? 1 : 0);
  const body   = description ? `\n${truncateToGraphemes(description, budget)}` : "";
  return header + body + footer;
}

/**
 * Mastodon 投稿テキストを生成する（英語優先・日英二言語）。
 * themeEn が空の場合は buildPostText() 相当の日本語のみにフォールバック。
 * descriptionEn が空の場合は英語説明行のみ省略（英語セクションは残す）。
 * @param {string} theme
 * @param {string} description
 * @param {string} [themeEn]
 * @param {string} [descriptionEn]
 * @param {string} [pageUrl]
 * @param {string|null} [guestSnsTag] - ゲスト動物の英語タグ（例: "#dog"）。null の場合は省略
 * @param {{ja: string, en: string}} [cta] - CTA行（pickCta()の戻り値）。省略時は固定文言（後方互換）
 * @param {string|null} [themeHook] - テーマ連動のウィットに富んだ一言（日本語・2026-10追加）。short形式でのみ使用
 * @param {string} [themeHookEn] - themeHookの英語版。空の場合はshort形式でも日本語のみ（Blueskyと同一テキスト）
 * @param {"short"|"full"} [format] - pickPostFormat()の戻り値。省略時はfull（後方互換）。
 *   "short"でもthemeHookが空の場合はfullにフォールバックする
 */
export function buildMastodonText(theme, description, themeEn = "", descriptionEn = "", pageUrl = SITE_URL, guestSnsTag = null, cta = CTA_VARIANTS[0], themeHook = null, themeHookEn = "", format = "full") {
  const safeThemeEn = (themeEn ?? "").replace(/[^\x20-\x7E]/g, "").trim();
  const safeDescEn  = (descriptionEn ?? "").replace(/[^\x20-\x7E]/g, "").trim();

  const themeTag    = buildThemeTag(theme);
  const mastoTags   = [...MASTODON_EXTRA_TAGS, ...HASHTAG_LIST];
  const baseTagStr  = themeTag ? `${themeTag} ${mastoTags.join(" ")}` : mastoTags.join(" ");
  const tagStr      = guestSnsTag ? `${baseTagStr} ${guestSnsTag}` : baseTagStr;

  // short形式: themeHookEn＋英語URL（ある場合）＋themeHook＋日本語URL＋タグのみ。
  // themeHookが空の場合はshort指定でもfullにフォールバックする（short版はthemeHook必須）。
  // Bug#43: ここでSITE_URL固定にしていたためpageUrlが無視されていた。
  // pageUrlがすでに?id=...を持つ場合（R2保存成功時）はenArtworkLineと同じく&lang=enで連結し、
  // SITE_URLと同値のまま（R2保存失敗時）は従来通り?lang=enにする。
  if (format === "short" && themeHook) {
    const safeHookEn = (themeHookEn ?? "").replace(/[^\x20-\x7E]/g, "").trim();
    const enPageUrl   = pageUrl !== SITE_URL ? `${pageUrl}&lang=en` : `${SITE_URL}?lang=en`;
    const enHookBlock = safeHookEn ? `${safeHookEn}\n${enPageUrl}\n\n` : "";
    return truncateToGraphemes(`${enHookBlock}${themeHook}\n${pageUrl}\n\n${tagStr}`, MASTODON_MAX_GRAPHEMES);
  }

  const artworkLine   = pageUrl !== SITE_URL ? `\n\n📸 ${pageUrl}` : "";
  const enArtworkLine = pageUrl !== SITE_URL ? `\n\n📸 ${pageUrl}&lang=en` : "";

  // themeEn がない場合は日本語のみ（buildPostText 相当）
  if (!safeThemeEn) {
    const header           = buildHeaderJa(theme);
    const jpDesc          = description ? `\n${description}` : "";
    const ctaLine          = `\n\n${cta.ja}\n${SITE_URL}`;
    const baseFallbackTags = themeTag ? `${themeTag} ${HASHTAGS}` : HASHTAGS;
    const fallbackTags     = guestSnsTag ? `${baseFallbackTags} ${guestSnsTag}` : baseFallbackTags;
    return truncateToGraphemes(header + jpDesc + artworkLine + ctaLine + `\n\n${fallbackTags}`, MASTODON_MAX_GRAPHEMES);
  }

  const enHeader = buildHeaderEn(theme, safeThemeEn);
  const enDesc   = safeDescEn ? `\n${safeDescEn}` : "";
  const enCta    = `\n\n${cta.en}`;

  const jaHeader = buildHeaderJa(theme);
  const jaDesc   = description ? `\n${description}` : "";
  const jaCta    = `\n\n${cta.ja}\n${SITE_URL}`;

  // Bug#30: theme/description異常時でも500 grapheme上限を超えないよう全体を切り詰める安全網
  return truncateToGraphemes(
    enHeader + enDesc + enArtworkLine + enCta + "\n\n" + jaHeader + jaDesc + artworkLine + jaCta + `\n\n${tagStr}`,
    MASTODON_MAX_GRAPHEMES
  );
}

const MONTH_NAMES_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function enMonthDay(month, day) {
  return `${MONTH_NAMES_EN[month - 1]} ${day}`;
}

/**
 * セール告知リプライ文（Bluesky用・日本語のみ、buildPostText()と同じ方針）。
 * @param {{discountYen: number, endDisplay: {month: number, day: number, weekdayJa: string}, url: string}} sale - getActiveSaleInfo()の戻り値
 */
export function buildSaleReplyTextJa(sale) {
  const { month, day, weekdayJa } = sale.endDisplay;
  // 「ステッカーを除く」は対象外のセールのときだけ付ける（未定義でも付けない・2026-11）
  const note = sale.stickerExcluded === true ? "ステッカーを除く・" : "";
  return `🛍️ 今なら${sale.url}で最大${sale.discountYen}円OFF中！（${note}${month}/${day}(${weekdayJa})まで）\n\n${sale.url}`;
}

/**
 * セール告知リプライ文（Mastodon用・英語優先→日本語、buildMastodonText()と同じ方針）。
 * @param {{discountYen: number, endDisplay: {month: number, day: number, weekdayJa: string}, url: string}} sale - getActiveSaleInfo()の戻り値
 */
export function buildSaleReplyTextBilingual(sale) {
  const { month, day } = sale.endDisplay;
  const excl = sale.stickerExcluded === true;
  return `🛍️ SUZURI Sale! Up to ¥${sale.discountYen} off until ${enMonthDay(month, day)}${excl ? " (stickers excluded)" : ""}\n${sale.url}\n\n` +
         `🛍️ 今なら最大${sale.discountYen}円OFF中！（${excl ? "ステッカーを除く・" : ""}${month}/${day}まで）\n${sale.url}`;
}

// 行頭か空白の直後の「#」から次の空白までをハッシュタグとみなす（Bug#54）。
// 判定はBlueskyの公式ライブラリ（@atproto/apiのRichText.detectFacets()）のタグの規則にならう。
const HASHTAG_CANDIDATE_RE = /(^|\s)#(\S+)/gu;
const TRAILING_PUNCT_RE    = /\p{P}+$/u;
const HAS_TAG_CHAR_RE      = /[^\d\p{P}]/u; // 数字と句読点だけのタグ（#1 等）は除く
const HASHTAG_MAX_LENGTH   = 64;

/**
 * テキスト中のハッシュタグを AT Protocol の facets 形式（UTF-8 バイト位置）に変換する。
 * 本文に書かれたタグをすべて拾う。以前は固定のタグ一覧だけを探していたため、
 * 一覧にないタグ（#壁紙）がリンクにならず、#猫壁紙 が #猫 で切れていた（Bug#54）。
 * JavaScript 文字列は UTF-16 のため、バイト位置計算に TextEncoder を使う。
 * @param {string} text
 */
export function buildHashtagFacets(text) {
  const encoder = ENCODER; // Bug#32: モジュールスコープのインスタンスを再利用
  const facets  = [];

  for (const m of text.matchAll(HASHTAG_CANDIDATE_RE)) {
    const tag = m[2].replace(TRAILING_PUNCT_RE, "");
    if (!tag || tag.length > HASHTAG_MAX_LENGTH || !HAS_TAG_CHAR_RE.test(tag)) continue;
    const start     = m.index + m[1].length; // 「#」の位置
    const byteStart = encoder.encode(text.slice(0, start)).length;
    const byteEnd   = byteStart + encoder.encode("#" + tag).length;
    facets.push({
      index:    { byteStart, byteEnd },
      features: [{ $type: "app.bsky.richtext.facet#tag", tag }],
    });
  }

  return facets;
}

/**
 * テキスト中の URL を AT Protocol の facets 形式（link タイプ）に変換する。
 * iOSなど一部クライアントではURLをfacetで明示しないとリンクにならないため必要。
 * @param {string} text
 * @param {string} [url] - 検索・リンク先 URL（デフォルト: SITE_URL）
 */
export function buildUrlFacets(text, url = SITE_URL) {
  const encoder = ENCODER; // Bug#32: モジュールスコープのインスタンスを再利用
  const facets  = [];
  let searchFrom = 0;

  while (true) {
    const idx = text.indexOf(url, searchFrom);
    if (idx === -1) break;
    // URLの直後が ? や # の場合は別URLの前置きとしてスキップ（例: SITE_URL?id=... の中の SITE_URL）
    const afterChar = text[idx + url.length];
    if (afterChar && /[?#]/.test(afterChar)) {
      searchFrom = idx + url.length;
      continue;
    }
    const byteStart = encoder.encode(text.slice(0, idx)).length;
    const byteEnd   = byteStart + encoder.encode(url).length;
    facets.push({
      index:    { byteStart, byteEnd },
      features: [{ $type: "app.bsky.richtext.facet#link", uri: url }],
    });
    searchFrom = idx + url.length;
  }

  return facets;
}

// ---------------------------------------------------------------------------
// Bluesky AT Protocol ヘルパー
// ---------------------------------------------------------------------------

/** App Password でセッションを作成し accessJwt と did を返す */
export async function createBlueskySession(identifier, password) {
  const res = await fetch(`${BLUESKY_API}/com.atproto.server.createSession`, {
    method:  "POST",
    headers: { "Content-Type": "application/json" },
    body:    JSON.stringify({ identifier, password }),
    signal:  AbortSignal.timeout(BLUESKY_SESSION_TIMEOUT_MS),
  });
  const resText = await res.text();
  let data = {};
  try {
    data = JSON.parse(resText);
  } catch (e) {
    data = { error: `Bluesky認証：レスポンスのJSON解析失敗: ${e.message}`, raw: resText };
  }
  if (!res.ok) {
    throw new Error(`Bluesky認証失敗: ${data.error ?? res.status} ${data.message ?? ""}`);
  }
  return { accessJwt: data.accessJwt, did: data.did };
}

/** ArrayBuffer を base64 文字列に変換 */
function arrayBufferToBase64(buffer) {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/** base64 文字列を Uint8Array に変換（Cloudflare Workers の atob を使用） */
function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes  = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Uint8Array を base64 文字列に変換 */
function uint8ArrayToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Pollinationsから512×512の小サイズ画像を再取得する（最終フォールバック）。
 */
async function shrinkByPollinations(theme, description) {
  const toAscii = (s) => (s ?? "").replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim();
  const subject = toAscii(theme) || toAscii(description) || "anniversary";
  const prompt  = `kawaii watercolor cat, ${subject}, pastel colors, white background`;
  const seed    = Math.floor(Math.random() * 1_000_000);
  const url     = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}` +
                  `?model=flux&width=512&height=512&seed=${seed}&nologo=true`;

  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`画像縮小取得失敗: Pollinations status=${res.status}`);

  const buffer  = await res.arrayBuffer();
  const newMime = res.headers.get("Content-Type") || "image/jpeg";
  const bytes   = new Uint8Array(buffer);
  console.log(`[bot] Pollinations縮小画像取得完了 (${buffer.byteLength} bytes)`);
  return { imageData: arrayBufferToBase64(buffer), mimeType: newMime, bytes };
}

/**
 * Bluesky上限（~976KB）を超える画像をPhotonでJPEG圧縮する。
 * Photon失敗時またはJPEG圧縮後もサイズ超過の場合はPollinationsで再取得する。
 * Bug#32: 呼び出し元での再デコードを避けるため、戻り値にデコード済みbytesを含める
 * （すべての分岐で既にデコード/生成済みのUint8Arrayをそのまま返す）。
 */
async function shrinkImageIfNeeded(imageData, mimeType, theme, description) {
  const bytes = base64ToBytes(imageData);
  if (bytes.length <= BLUESKY_MAX_IMAGE_BYTES) {
    return { imageData, mimeType, bytes };
  }
  console.log(`[bot] 画像サイズ超過 (${bytes.length} bytes > ${BLUESKY_MAX_IMAGE_BYTES})、Photon JPEG圧縮を試みます`);

  try {
    await ensurePhoton();

    // quality 70 で圧縮
    const img1      = _PhotonImage.new_from_byteslice(bytes);
    const jpeg70    = img1.get_bytes_jpeg(70);
    img1.free();
    if (jpeg70.length <= BLUESKY_MAX_IMAGE_BYTES) {
      console.log(`[bot] Photon圧縮完了 quality=70 (${jpeg70.length} bytes)`);
      return { imageData: uint8ArrayToBase64(jpeg70), mimeType: "image/jpeg", bytes: jpeg70 };
    }

    // quality 40 で再試行
    const img2      = _PhotonImage.new_from_byteslice(bytes);
    const jpeg40    = img2.get_bytes_jpeg(40);
    img2.free();
    if (jpeg40.length <= BLUESKY_MAX_IMAGE_BYTES) {
      console.log(`[bot] Photon圧縮完了 quality=40 (${jpeg40.length} bytes)`);
      return { imageData: uint8ArrayToBase64(jpeg40), mimeType: "image/jpeg", bytes: jpeg40 };
    }

    console.log(`[bot] Photon圧縮後もサイズ超過 (${jpeg40.length} bytes)、Pollinationsフォールバック`);
  } catch (err) {
    console.log(`[bot] Photon圧縮失敗 (${err.message})、Pollinationsフォールバック`);
  }

  return shrinkByPollinations(theme, description);
}

export { shrinkImageIfNeeded };

/**
 * テスト用: PhotonImageのモックを注入する。
 * Node.jsテスト環境ではWASMが使えないため、この関数でモックに差し替える。
 * @param {object|null} mockPhotoImage - モックするPhotoImageオブジェクト。nullでリセット。
 */
export function _setPhotonForTest(mockPhotoImage) {
  _PhotonImage = mockPhotoImage;
  _photonReady = mockPhotoImage !== null;
}

/** 画像データを Bluesky にアップロードして blob 参照を返す */
export async function uploadBlob(accessJwt, imageBytes, mimeType) {
  const res = await fetch(`${BLUESKY_API}/com.atproto.repo.uploadBlob`, {
    method:  "POST",
    headers: {
      "Authorization": `Bearer ${accessJwt}`,
      "Content-Type":  mimeType,
    },
    body:   imageBytes,
    signal: AbortSignal.timeout(BLUESKY_UPLOAD_TIMEOUT_MS),
  });
  const resText = await res.text();
  let data = {};
  try {
    data = JSON.parse(resText);
  } catch (e) {
    data = { error: `Bluesky画像アップロード：レスポンスのJSON解析失敗: ${e.message}`, raw: resText };
  }
  if (!res.ok) {
    throw new Error(`Bluesky画像アップロード失敗: ${data.error ?? res.status} ${data.message ?? ""}`);
  }
  return data.blob;
}

/** テキスト・画像・ファセットを含む投稿レコードを作成する */
async function createPost(accessJwt, did, text, blobRef, mimeType, altText, pageUrl = SITE_URL) {
  // pageUrl と SITE_URL が異なる場合（📸行 + CTA行 の2URL構成）は両方をfacet化する
  const urlFacets = pageUrl !== SITE_URL
    ? [...buildUrlFacets(text, pageUrl), ...buildUrlFacets(text, SITE_URL)]
    : buildUrlFacets(text, SITE_URL);
  const record = {
    $type:     "app.bsky.feed.post",
    text,
    facets:    [...buildHashtagFacets(text), ...urlFacets],
    embed:     {
      $type:  "app.bsky.embed.images",
      images: [{
        image: blobRef,
        alt:   altText,
      }],
    },
    createdAt: new Date().toISOString(),
  };

  const res = await fetch(`${BLUESKY_API}/com.atproto.repo.createRecord`, {
    method:  "POST",
    headers: {
      "Authorization": `Bearer ${accessJwt}`,
      "Content-Type":  "application/json",
    },
    body:   JSON.stringify({ repo: did, collection: "app.bsky.feed.post", record }),
    signal: AbortSignal.timeout(BLUESKY_POST_TIMEOUT_MS),
  });
  const resText = await res.text();
  let data = {};
  try {
    data = JSON.parse(resText);
  } catch (e) {
    data = { error: `Bluesky投稿：レスポンスのJSON解析失敗: ${e.message}`, raw: resText };
  }
  if (!res.ok) {
    throw new Error(`Bluesky投稿作成失敗: ${data.error ?? res.status} ${data.message ?? ""}`);
  }
  return data;
}

/**
 * 既存投稿へのリプライを作成する（セール告知リプライ用）。
 * createPost()とほぼ同じHTTP呼び出しパターンだが、共通化は2箇所のみのため見送り
 * （future-ideas.mdの3箇所ルールに達しない）。
 * @param {string} accessJwt
 * @param {string} did
 * @param {string} text
 * @param {string} url - リプライ本文中のリンク（facet化用）
 * @param {{uri: string, cid: string}} parentRef - 親（リプライ先）投稿の参照
 * @param {{uri: string, cid: string}} [rootRef] - スレッドrootの参照（単発リプライのためデフォルトはparentRefと同一）
 */
async function createReplyPost(accessJwt, did, text, url, parentRef, rootRef = parentRef) {
  const record = {
    $type:     "app.bsky.feed.post",
    text,
    facets:    buildUrlFacets(text, url),
    reply:     { root: { uri: rootRef.uri, cid: rootRef.cid }, parent: { uri: parentRef.uri, cid: parentRef.cid } },
    createdAt: new Date().toISOString(),
  };

  const res = await fetch(`${BLUESKY_API}/com.atproto.repo.createRecord`, {
    method:  "POST",
    headers: {
      "Authorization": `Bearer ${accessJwt}`,
      "Content-Type":  "application/json",
    },
    body:   JSON.stringify({ repo: did, collection: "app.bsky.feed.post", record }),
    signal: AbortSignal.timeout(BLUESKY_POST_TIMEOUT_MS),
  });
  const resText = await res.text();
  let data = {};
  try {
    data = JSON.parse(resText);
  } catch (e) {
    data = { error: `Blueskyリプライ：レスポンスのJSON解析失敗: ${e.message}`, raw: resText };
  }
  if (!res.ok) {
    throw new Error(`Blueskyリプライ作成失敗: ${data.error ?? res.status} ${data.message ?? ""}`);
  }
  return data;
}

// ---------------------------------------------------------------------------
// Mastodon 投稿
// ---------------------------------------------------------------------------

/** Mastodon に画像をアップロードして media_id を返す。 */
export async function uploadMediaToMastodon(instanceUrl, accessToken, imageBytes, mimeType, altText) {
  const form = new FormData();
  form.append("file", new Blob([imageBytes], { type: mimeType }), "image.jpg");
  if (altText) form.append("description", altText.slice(0, 1500));

  const res = await fetch(`${instanceUrl}/api/v2/media`, {
    method:  "POST",
    headers: { "Authorization": `Bearer ${accessToken}` },
    body:    form,
    signal:  AbortSignal.timeout(MASTODON_UPLOAD_TIMEOUT_MS),
  });
  const resText = await res.text();
  let data = {};
  try {
    data = JSON.parse(resText);
  } catch (e) {
    data = { error: `Mastodon画像アップロード：レスポンスのJSON解析失敗: ${e.message}`, raw: resText };
  }
  if (!res.ok) {
    throw new Error(`Mastodon画像アップロード失敗: status=${res.status} ${data.error ?? ""}`);
  }
  return data.id;
}

/**
 * Mastodon にステータスを投稿する。inReplyToId指定時はセール告知リプライ等のスレッド返信になる。
 * mediaIdは単一ID・ID配列（月替わり壁紙の複数画像投稿用）・nullのいずれも受け付ける。
 */
export async function postStatusToMastodon(instanceUrl, accessToken, text, mediaId = null, inReplyToId = null, retryDelayMs = 1000) {
  const params = new URLSearchParams({ status: text });
  const mediaIds = mediaId == null ? [] : Array.isArray(mediaId) ? mediaId : [mediaId];
  for (const id of mediaIds) params.append("media_ids[]", id);
  if (inReplyToId) params.append("in_reply_to_id", inReplyToId);

  // 5xx・ネットワーク例外は最大3試行でリトライする（Bug#50: 2026-10-29にMastodonが503を返し投稿が止まった）。
  // Idempotency-Keyはここで1度だけ生成し、options（headers）ごと全試行で使い回す。Mastodonは同じキーの
  // 再送に最初の投稿を返すため二重投稿にならない。Blueskyは冪等性キーがなく、リトライしない設計のまま。
  // タイムアウト（AbortError）・4xx・429はfetchWithRetry()の既存仕様どおりリトライしない
  const res = await fetchWithRetry(`${instanceUrl}/api/v1/statuses`, {
    method:  "POST",
    headers: {
      "Authorization":   `Bearer ${accessToken}`,
      "Content-Type":    "application/x-www-form-urlencoded",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body:   params.toString(),
    signal: AbortSignal.timeout(MASTODON_POST_TIMEOUT_MS),
  }, 3, retryDelayMs);
  const resText = await res.text();
  let data = {};
  try {
    data = JSON.parse(resText);
  } catch (e) {
    data = { error: `Mastodon投稿：レスポンスのJSON解析失敗: ${e.message}`, raw: resText };
  }
  if (!res.ok) {
    throw new Error(`Mastodon投稿失敗: status=${res.status} ${data.error ?? ""}`);
  }
  return data;
}

// ---------------------------------------------------------------------------
// Discord 通知
// ---------------------------------------------------------------------------

// Discordの1通あたりの本文の上限。Webhookのcontentは2,000字上限で、先頭に`{emoji} にゃんバーサリーBot\n`
// （絵文字が2単位でも14字）が付くため、余裕を見て16字を引く
export const DISCORD_BODY_LIMIT = 2000 - 16;

/**
 * 長い文字列をDiscordの1通に収まる断片に分ける（2026-10-27）。切り捨てず、断片を順につなぐと
 * 元の文字列に戻る。区切りは、改行→句点（。）→文末（`. `）→空白の順に、上限の手前の
 * 後半（上限の半分以降）で最も後ろのものを選ぶ。見つからなければ上限で強制的に分ける。
 * サロゲートペア（絵文字）は途中で切らない。
 * @param {string} text
 * @param {number} [maxLen]
 * @returns {string[]}
 */
export function splitForDiscord(text, maxLen = DISCORD_BODY_LIMIT) {
  if (text.length <= maxLen) return [text];
  const chunks = [];
  let rest = text;
  while (rest.length > maxLen) {
    const window = rest.slice(0, maxLen);
    const minCut = Math.floor(maxLen / 2);
    let cut = -1;
    for (const find of [
      () => { const i = window.lastIndexOf("\n"); return i + 1; },
      () => { const i = window.lastIndexOf("。"); return i + 1; },
      () => { const i = window.lastIndexOf(". "); return i < 0 ? 0 : i + 2; },
      () => { const i = window.lastIndexOf(" "); return i + 1; },
    ]) {
      const c = find();
      if (c > minCut) { cut = c; break; }
    }
    if (cut < 0) {
      cut = maxLen;
      // 上位サロゲートで終わる位置では切らない（絵文字を壊さない）
      const last = rest.charCodeAt(cut - 1);
      if (last >= 0xD800 && last <= 0xDBFF) cut -= 1;
    }
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest.length > 0) chunks.push(rest);
  return chunks;
}

/**
 * 平日朝のBot投稿のDiscord通知（3通構成・2026-10-27）を組み立てる。
 *   1通目: 成否（SNSの投稿結果）＋テーマ情報＋Geminiプロンプト（入るだけ）
 *   2通目: 1通目に入りきらなかったGeminiプロンプトの続き＋Pollinationsプロンプト
 *   3通目: 転載用テキスト（Bluesky・Mastodon）
 * 2〜3通目にはSNSの投稿結果を書かない。どの通も切り捨てず、上限を超える分は続きの通を追加する
 * （通常は3通。プロンプトも転載用テキストもなければ2通）。
 * @param {{ statusAndInfo: string, statusEmoji: string, geminiBlock?: string|null,
 *           pollinationsBlock?: string|null, textsBlock: string, limit?: number }} p
 * @returns {{ emoji: string, body: string }[]}
 */
export function buildBotDiscordMessages({ statusAndInfo, statusEmoji, geminiBlock = null, pollinationsBlock = null, textsBlock, limit = DISCORD_BODY_LIMIT }) {
  const messages = [];
  const trim = (t) => t.replace(/\s+$/, "");

  // 1通目: 成否＋テーマ情報＋Geminiプロンプト。入りきらない分は2通目の先頭へ続ける
  const first = [statusAndInfo, geminiBlock].filter(Boolean).join("\n\n");
  const firstChunks = splitForDiscord(first, limit);
  messages.push({ emoji: statusEmoji, body: trim(firstChunks[0]) });
  const carry = firstChunks.slice(1).join("");

  // 2通目: Geminiプロンプトの続き＋Pollinationsプロンプト（どちらもなければ作らない）
  const second = [carry ? `（Geminiプロンプトの続き）\n${carry}` : null, pollinationsBlock].filter(Boolean).join("\n\n");
  if (second) {
    for (const chunk of splitForDiscord(second, limit)) messages.push({ emoji: "📋", body: trim(chunk) });
  }

  // 3通目: 転載用テキスト
  for (const chunk of splitForDiscord(textsBlock, limit)) messages.push({ emoji: "📣", body: trim(chunk) });
  return messages;
}

/** Discord Webhook にメッセージを送信する。emoji省略時は❌（エラー用） */
export async function notifyDiscord(webhookUrl, message, emoji = "❌") {
  if (!webhookUrl) return;
  const header  = `${emoji} にゃんバーサリーBot\n`;
  const maxBody = 2000 - header.length;
  const body    = message.length > maxBody ? message.slice(0, maxBody - 4) + "\n..." : message;
  try {
    const res = await fetch(webhookUrl, {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify({ content: header + body }),
      signal:  AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.warn(`[bot] Discord 通知失敗: status=${res.status}`);
  } catch (e) {
    console.error("[bot] Discord 通知失敗:", e.message);
  }
}

// ---------------------------------------------------------------------------
// Bot メイン処理
// ---------------------------------------------------------------------------

/**
 * 同日に複数回 runBot() が実行された場合に上書きを防ぐため、
 * R2 に存在しない最初のスロット ID を返す。
 * 例: bot/2026-05-03 → bot/2026-05-03-2 → bot/2026-05-03-3 ... 最大 bot/2026-05-03-9
 *
 * @param {R2Bucket|null} bucket
 * @param {string} jstDateISO - "YYYY-MM-DD" 形式
 * @returns {Promise<string>}
 */
export async function findAvailableR2Id(bucket, jstDateISO) {
  const base = `bot/${jstDateISO}`;
  if (!bucket) return base;
  if (!(await bucket.get(`${base}/meta.json`))) return base;
  for (let n = 2; n <= 9; n++) {
    const id = `${base}-${n}`;
    if (!(await bucket.get(`${id}/meta.json`))) return id;
  }
  return `${base}-9`;
}

// ---------------------------------------------------------------------------
// 再投稿モード（2026-10追加）: 投稿済みかを確認したうえで、未投稿のSNSにだけ再投稿する
// ---------------------------------------------------------------------------
// 背景: Bluesky/Mastodon投稿は二重投稿を避けるため意図的にリトライしない設計のため、
// 502等で片方だけ失敗した場合に、後から失敗した側だけを投稿し直す手段が必要になった。
// 502・タイムアウトは「サーバー側では投稿が作られていた」可能性があるため、再投稿の前に
// 必ず投稿済みかを確認する。確認自体に失敗した場合は投稿しない（二重投稿を避ける側に倒す）。

const REPOST_DATE_RE          = /^\d{4}-\d{2}-\d{2}(?:-[2-9])?$/;
const REPOST_PLATFORMS        = ["bluesky", "mastodon", "both"];
const REPOST_CHECK_LIMIT      = 30;
const REPOST_CHECK_TIMEOUT_MS = 10_000;

/**
 * 本文に`?id={id}`（共有URL）が含まれるかを判定する。
 * `?id=bot/2026-10-21`が`?id=bot/2026-10-21-2`（同日2件目）に前方一致して誤判定しないよう、
 * 直後が英数字・`_`・`-`以外であることを要求する。
 */
export function containsPostMarker(text, id) {
  if (typeof text !== "string" || !text) return false;
  const escaped = `?id=${id}`.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`${escaped}(?![\\w-])`).test(text);
}

/** GETして本文をJSONとして返す。非2xx・非JSONはthrow（coding.mdの外部HTTP標準パターン） */
async function fetchJsonOrThrow(url, options, label) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(REPOST_CHECK_TIMEOUT_MS) });
  const resText = await res.text();
  let data;
  try { data = JSON.parse(resText); } catch {
    throw new Error(`${label} 非JSONレスポンス: status=${res.status} body=${resText.slice(0, 120)}`);
  }
  if (!res.ok) {
    throw new Error(`${label} エラー: status=${res.status} message=${data?.message ?? data?.error ?? JSON.stringify(data)}`);
  }
  return data;
}

/** Blueskyの直近の自分の投稿に当該idの共有URLが含まれるか（認証不要・PDSを直接読む） */
async function findExistingBlueskyPost(identifier, id) {
  if (!identifier) throw new Error("BLUESKY_IDENTIFIER が設定されていません");
  const url = `${BLUESKY_API}/com.atproto.repo.listRecords?repo=${encodeURIComponent(identifier)}` +
    `&collection=app.bsky.feed.post&limit=${REPOST_CHECK_LIMIT}`;
  const data = await fetchJsonOrThrow(url, {}, "Bluesky投稿一覧取得");
  return (data.records ?? []).some(r => containsPostMarker(r?.value?.text, id));
}

/** Mastodonの直近の自分の投稿（リプライ除く）に当該idの共有URLが含まれるか */
async function findExistingMastodonPost(instanceUrl, accessToken, id) {
  if (!instanceUrl.startsWith("https://")) {
    throw new Error("設定エラー: MASTODON_INSTANCE_URL が https:// で始まっていません");
  }
  const headers = { "Authorization": `Bearer ${accessToken}` };
  const me = await fetchJsonOrThrow(`${instanceUrl}/api/v1/accounts/verify_credentials`, { headers }, "Mastodonアカウント確認");
  // 投稿一覧は認証なしで取得する（Bug#50）。Botのトークンは read:statuses を持たず、
  // 認証付きで呼ぶと403（outside the authorized scopes）になる。Botの投稿は公開のため不要
  const statuses = await fetchJsonOrThrow(
    `${instanceUrl}/api/v1/accounts/${me.id}/statuses?limit=${REPOST_CHECK_LIMIT}&exclude_replies=true`,
    {}, "Mastodon投稿一覧取得"
  );
  return (Array.isArray(statuses) ? statuses : []).some(st => containsPostMarker(st?.content, id));
}

/** 投稿済み確認を3値（exists/missing/unknown）に畳む。確認失敗はunknown（投稿しない） */
async function checkPosted(findFn) {
  try {
    return { status: (await findFn()) ? "exists" : "missing" };
  } catch (e) {
    return { status: "unknown", error: e.message };
  }
}

function formatRepostLine(label, r, dryRun) {
  if (!r) return null;
  switch (r.status) {
    case "exists":  return `✅ ${label}: 投稿済み（再投稿不要）`;
    case "skipped": return `⏭️ ${label}: 未設定・スキップ`;
    case "unknown": return `❓ ${label}: 投稿済みか確認できず、投稿していません: ${r.error}`;
    default:
      if (dryRun)            return `⚠️ ${label}: 未投稿（dryRun=falseで再投稿できます）`;
      if (r.posted === true) return `✅ ${label}: 再投稿完了${r.url ? ` ${r.url}` : ""}`;
      return `❌ ${label}: 再投稿失敗: ${r.error}`;
  }
}

/**
 * 指定日のR2保存済みの画像・メタ情報を使い、投稿済みかを確認したうえで未投稿のSNSにだけ再投稿する。
 * 新しいリサーチ・画像生成は行わない。R2メタにthemeHook・ゲストSNSタグは保存されていないため
 * 常にfull形式で組み立てる（元の投稿と文面が変わりうる）。
 *
 * @param {object} env
 * @param {{ date: string, platform?: "bluesky"|"mastodon"|"both", dryRun?: boolean }} opts
 *   dateはYYYY-MM-DD（同日の2件目以降はYYYY-MM-DD-2〜-9）。dryRunは省略時true（確認のみ）
 * @returns {Promise<{ dryRun: boolean, id?: string, bluesky?: object|null, mastodon?: object|null, error?: string }>}
 */
export async function repostBot(env, { date, platform = "both", dryRun = true } = {}) {
  if (!REPOST_DATE_RE.test(date ?? "")) {
    return { dryRun, error: "dateはYYYY-MM-DD形式（同日の2件目以降はYYYY-MM-DD-2〜-9）で指定してください" };
  }
  if (!REPOST_PLATFORMS.includes(platform)) {
    return { dryRun, error: `platformはbluesky/mastodon/bothのいずれかで指定してください: ${platform}` };
  }
  if (!env.IMAGE_BUCKET) return { dryRun, error: "IMAGE_BUCKET が設定されていません" };

  const id     = `bot/${date}`;
  const prefix = `[bot repost] ${id}`;
  const meta   = await getMetaFromR2(env.IMAGE_BUCKET, id);
  if (!meta) return { dryRun, error: `R2に${id}のメタ情報がありません（保存は14日間です）` };
  const image = await getImageFromR2(env.IMAGE_BUCKET, id);
  if (!image) return { dryRun, error: `R2に${id}の画像がありません` };

  const wantBsky  = platform !== "mastodon";
  const wantMasto = platform !== "bluesky";
  const mastoConfigured = !!(env.MASTODON_INSTANCE_URL && env.MASTODON_ACCESS_TOKEN);

  // ── 1. 投稿済みか確認（dryRunでも必ず実行する） ──
  const [bskyCheck, mastoCheck] = await Promise.all([
    wantBsky ? checkPosted(() => findExistingBlueskyPost(env.BLUESKY_IDENTIFIER, id)) : null,
    wantMasto
      ? (mastoConfigured
          ? checkPosted(() => findExistingMastodonPost(env.MASTODON_INSTANCE_URL, env.MASTODON_ACCESS_TOKEN, id))
          : { status: "skipped" })
      : null,
  ]);
  console.log(`${prefix} 確認結果 bluesky=${bskyCheck?.status ?? "-"} mastodon=${mastoCheck?.status ?? "-"} dryRun=${dryRun}`);

  let bluesky  = bskyCheck;
  let mastodon = mastoCheck;

  // ── 2. 未投稿と確認できたSNSにだけ投稿する（dryRun時は投稿しない） ──
  const bskyMissing  = bskyCheck?.status === "missing";
  const mastoMissing = mastoCheck?.status === "missing";
  if (!dryRun && (bskyMissing || mastoMissing)) {
    const desc    = meta.description ?? "";
    const shrunk  = await shrinkImageIfNeeded(image.data, image.mimeType || "image/png", meta.theme, desc);
    const pageUrl = `${SITE_URL}?id=${id}`;
    const cta     = pickCta();
    const altText = desc
      ? `にゃんバーサリー - 「${meta.theme}」の日！${desc}（AIが生成した水彩画風の猫イラスト）`
      : `にゃんバーサリー - 「${meta.theme}」をテーマにAIが生成した水彩画風の猫イラスト`;

    const postBluesky = async () => {
      const { accessJwt, did } = await createBlueskySession(env.BLUESKY_IDENTIFIER, env.BLUESKY_APP_PASSWORD);
      const blobRef = await uploadBlob(accessJwt, shrunk.bytes, shrunk.mimeType);
      const text    = buildPostText(meta.theme, desc, pageUrl, null, cta, null, "full");
      const data    = await createPost(accessJwt, did, text, blobRef, shrunk.mimeType, altText, pageUrl);
      return { url: buildBlueskyPostUrl(data?.uri, env.BLUESKY_IDENTIFIER) };
    };
    const postMastodon = async () => {
      const mediaId = await uploadMediaToMastodon(
        env.MASTODON_INSTANCE_URL, env.MASTODON_ACCESS_TOKEN, shrunk.bytes, shrunk.mimeType, altText
      );
      const text = buildMastodonText(
        meta.theme, desc, meta.themeEn ?? "", meta.descriptionEn ?? "", pageUrl, null, cta, null, "", "full"
      );
      const data = await postStatusToMastodon(env.MASTODON_INSTANCE_URL, env.MASTODON_ACCESS_TOKEN, text, mediaId);
      return { url: data?.url ?? null };
    };
    const attempt = async (fn) => {
      try { return { posted: true, ...(await fn()) }; }
      catch (e) { return { posted: false, error: e.message }; }
    };

    const [bskyPost, mastoPost] = await Promise.all([
      bskyMissing  ? attempt(postBluesky)  : null,
      mastoMissing ? attempt(postMastodon) : null,
    ]);
    if (bskyPost)  bluesky  = { ...bskyCheck,  ...bskyPost };
    if (mastoPost) mastodon = { ...mastoCheck, ...mastoPost };
    for (const [label, r] of [["Bluesky", bskyPost], ["Mastodon", mastoPost]]) {
      if (!r) continue;
      if (r.posted) console.log(`${prefix} ${label} 再投稿 完了 ${r.url ?? ""}`);
      else console.error(`${prefix} ${label} 再投稿 失敗: ${r.error}`);
    }
  }

  // ── 3. Discord通知 ──
  const header = dryRun
    ? `🧪 再投稿の確認のみ（投稿は行われていません） ${id}`
    : `🔁 再投稿 ${id}`;
  const lines = [
    header,
    formatRepostLine("Bluesky", bluesky, dryRun),
    formatRepostLine("Mastodon", mastodon, dryRun),
  ].filter(Boolean);
  await notifyDiscord(env.DISCORD_WEBHOOK_URL, lines.join("\n"), dryRun ? "🧪" : "🔁");

  return { dryRun, id, bluesky: bluesky ?? null, mastodon: mastodon ?? null };
}

/**
 * Cron Trigger から呼び出されるエントリポイント。
 * 失敗時はログ記録と Discord 通知を行い、リトライはしない。
 * （/generate 内部に Pollinations フォールバックがあるため外側リトライは二重投稿の恐れあり）
 *
 * @param {object} env - Cloudflare Workers の環境変数
 * @param {Function} handleResearch - index.js の handleResearch 関数
 * @param {Function} handleGenerate - index.js の handleGenerate 関数
 */
export async function runBot(env, handleResearch, handleGenerate, ctx = null, deps = {}) {
  const dryRun = deps.dryRun === true;
  // JST で日付文字列を生成（UTC+9）
  const jst        = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const dateStr    = `${jst.getFullYear()}年${jst.getMonth() + 1}月${jst.getDate()}日`;
  const jstDateISO = `${jst.getFullYear()}-${String(jst.getMonth() + 1).padStart(2, "0")}-${String(jst.getDate()).padStart(2, "0")}`;
  const r2Id       = await findAvailableR2Id(env.IMAGE_BUCKET ?? null, jstDateISO);
  const prefix     = `[bot] ${dateStr}`;

  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) {
    const msg = `${prefix} エラー: GEMINI_API_KEY が設定されていません`;
    console.error(msg);
    await notifyDiscord(env.DISCORD_WEBHOOK_URL, msg);
    return { error: msg, dryRun };
  }

  try {
    // Bug#32: runBot合計（壁時計時間）計測用の起点。個別ステップのCPU時間は
    // handleResearch()/handleGenerate()/shrinkImageIfNeeded()内部で計測済み
    const tRunBotStart = performance.now();

    // ── 1. 記念日リサーチ（R2プール優先・フォールバックはリアルタイムGemini）──
    // Bug#32: CPU時間計測はhandleResearch()内部に実装済み（[cpu] research: ...ms）。
    // ここでは外側から壁時計時間（ネットワーク待ち含む）を測ってもCPU時間の近似にならないため測らない
    let research;
    if (env.IMAGE_BUCKET) {
      const poolObj = await env.IMAGE_BUCKET.get(`research-pool/${jstDateISO}.json`);
      if (poolObj) {
        const pool = await poolObj.json();
        // 直近のBot作品と同じテーマを避ける（取得失敗は空Setで、プール選択は従来どおり）
        const recentThemes = await getRecentThemes(env.IMAGE_BUCKET, jstDateISO);
        research = pickFromPool(pool, Math.random, recentThemes);
        if (research) {
          console.log(`${prefix} research プール取得 theme="${research.theme}" fallback=${!!research.isSeasonalFallback}`);
        }
      }
    }
    if (!research) {
      console.log(`${prefix} research 開始`);
      research = await handleResearch({ date: dateStr }, apiKey, env, ctx);
      console.log(`${prefix} research 完了 theme="${research.theme}"`);
    }

    // ── 2. 画像生成 ────────────────────────────────────────────────────────
    // Bug#32: CPU時間計測はhandleGenerate()内部に実装済み（[cpu] generate: ...ms）
    console.log(`${prefix} generate 開始`);
    const generated = await handleGenerate(
      { theme: research.theme, description: research.description, visualHint: research.visualHint ?? null, foodItem: research.foodItem ?? null, themeEn: research.themeEn ?? "", descriptionEn: research.descriptionEn ?? "", jstDateISO },
      apiKey,
      env,
      ctx
    );
    console.log(`${prefix} generate 完了 source=${generated.source}`);

    // 生成後の余白自動トリミング（2026-09: /generateに続きrunBot()にも適用。
    // /generateハンドラーと同じパターン：ctxを渡さず常に同期awaitする（同一KVキーへの
    // 並行書き込みraceを避けるため。architecture.mdの「runBot()への適用」参照）
    if (generated.imageData) {
      const tCropStart = performance.now();
      try {
        const cropResult = await autoCropImage(generated.imageData);
        await _recordAutoCropCpu(performance.now() - tCropStart, env, null);
        console.log(formatAutoCropLog(prefix, cropResult));
        if (cropResult.cropped) {
          generated.imageData = cropResult.imageData;
          generated.mimeType  = cropResult.mimeType;
        }
      } catch (e) {
        console.warn(`${prefix} 自動トリミング失敗（元画像で継続）: ${e.message}`);
      }
    }

    // ── 3. R2 保存（best-effort） ─────────────────────────────────────────
    // SUZURI商品登録はボットでは行わない。
    // 最初にBlueskyリンクを踏んだユーザーのブラウザで高品質（2048px）登録を行う設計。
    let pageUrl = SITE_URL;

    // dryRun時はR2保存をスキップする（テスト実行でスロット・ギャラリー枠を消費しないため）
    if (env.IMAGE_BUCKET && !dryRun) {
      try {
        const meta = {
          theme:           research.theme,
          description:     research.description   ?? "",
          themeEn:         research.themeEn       ?? "",
          descriptionEn:   research.descriptionEn ?? "",
          themeKana:       research.themeKana     ?? "",
          descriptionKana: research.descriptionKana ?? "",
          sourceUrl:       research.sourceUrl     ?? "",
          kanjiChar:       research.kanjiChar     ?? null,
          guestSuzuriTag:  generated.guest?.suzuriTag ?? null,
          materialIds:     [],
          products:        [],
          createdAt:       new Date().toISOString(),
        };
        await saveToR2(
          env.IMAGE_BUCKET,
          r2Id,
          { data: generated.imageData, mimeType: generated.mimeType || "image/png" },
          meta
        );
        pageUrl = `${SITE_URL}?id=${r2Id}`;
        console.log(`${prefix} R2保存完了 id=${r2Id}`);
      } catch (err) {
        console.warn(`${prefix} R2保存失敗（投稿は継続）: ${err.message}`);
      }
    }

    // ── 5. 共有データ準備 ─────────────────────────────────────────────────
    // Bug#32: descはこの後複数箇所で使うため1回だけ評価して使い回す
    // Bug#32: 通常系（976KB以下・Photon圧縮）は同期処理のみでCPU時間の近似値になるが、
    // 976KB超過かつPhoton圧縮後もサイズ超過という稀なケースのみPollinationsへのfetch
    // （ネットワーク待ち）を含む点に留意する
    const tShrinkStart = performance.now();
    const desc        = research.description ?? "";
    const shrunk       = await shrinkImageIfNeeded(
      generated.imageData, generated.mimeType || "image/png",
      research.theme, desc
    );
    // Bug#32: shrinkImageIfNeeded()がデコード済みbytesを返すため再デコード不要
    const imageBytes  = shrunk.bytes;
    const mimeType    = shrunk.mimeType;
    // Bug#32追加調査: 見落としていたKV書き込みブロッキングを是正。ctxがあればwaitUntil()で背景化する
    await _deferOrAwait(recordCpuCheckpoint("shrinkImage", performance.now() - tShrinkStart, env.RATE_KV), ctx);

    const guestSnsTag = generated.guest?.snsTag ?? null;
    const cta         = pickCta();
    // 投稿フォーマット（short/full・2026-10追加）。themeHookが空の場合は
    // buildPostText()/buildMastodonText()内部でfullにフォールバックされる
    const themeHook    = research.themeHook   ?? null;
    const themeHookEn  = research.themeHookEn ?? "";
    const postFormat   = pickPostFormat();
    const effectivePostFormat = (postFormat === "short" && themeHook) ? "short" : "full";
    const text        = buildPostText(research.theme, desc, pageUrl, guestSnsTag, cta, themeHook, postFormat);
    const mastoText   = buildMastodonText(
      research.theme, desc,
      research.themeEn ?? "", research.descriptionEn ?? "",
      pageUrl, guestSnsTag, cta, themeHook, themeHookEn, postFormat
    );
    const altText  = desc
      ? `にゃんバーサリー - 「${research.theme}」の日！${desc}（AIが生成した水彩画風の猫イラスト）`
      : `にゃんバーサリー - 「${research.theme}」をテーマにAIが生成した水彩画風の猫イラスト`;

    // ── 5. Bluesky + Mastodon 並列投稿 ───────────────────────────────────
    // Bug#32: この区間はネットワーク待ちが支配的なため壁時計時間であり、
    // CPU時間そのものの近似値にはならない点に注意（参考値として記録）
    // Bug#40: dryRun時はBluesky/Mastodonへの実POSTを一切行わない（/bot/manual-run用）
    let bskyResult, mastoResult;
    if (dryRun) {
      console.log(`${prefix} テスト実行のためBluesky/Mastodon投稿をスキップ`);
      bskyResult  = { status: "fulfilled", value: null };
      mastoResult = { status: "fulfilled", value: null };
    } else {
      const tPostStart = performance.now();
      console.log(`${prefix} Bluesky + Mastodon 投稿 開始`);
      [bskyResult, mastoResult] = await Promise.allSettled([
        // Bluesky（日本語のみ）
        (async () => {
          const { accessJwt, did } = await createBlueskySession(
            env.BLUESKY_IDENTIFIER, env.BLUESKY_APP_PASSWORD
          );
          const blobRef = await uploadBlob(accessJwt, imageBytes, mimeType);
          return createPost(accessJwt, did, text, blobRef, mimeType, altText, pageUrl);
        })(),
        // Mastodon（日英二言語・シークレット未設定時はスキップ）
        (env.MASTODON_INSTANCE_URL && env.MASTODON_ACCESS_TOKEN)
          ? (async () => {
              if (!env.MASTODON_INSTANCE_URL.startsWith("https://")) {
                // return nullではなくthrowしてDiscordのmastoLineにエラーを出す
                throw new Error(`設定エラー: MASTODON_INSTANCE_URL が https:// で始まっていません`);
              }
              const mediaId = await uploadMediaToMastodon(
                env.MASTODON_INSTANCE_URL, env.MASTODON_ACCESS_TOKEN, imageBytes, mimeType, altText
              );
              return postStatusToMastodon(
                env.MASTODON_INSTANCE_URL, env.MASTODON_ACCESS_TOKEN, mastoText, mediaId
              );
            })()
          : Promise.resolve(null),
      ]);
      await recordCpuCheckpoint("SNS投稿（壁時計時間・ネットワーク待ち含む）", performance.now() - tPostStart);
    }

    // dryRun時はbskyResult.value/mastoResult.valueが常にnullのため、bskyOk/mastoOkは
    // 常にfalse・mastoSkippedはtrueになる（後段のbskyLine/mastoLine組み立てはdryRunを別途分岐する）
    const bskyOk      = !dryRun && bskyResult.status === "fulfilled" && bskyResult.value !== null;
    const mastoSkipped = mastoResult.status === "fulfilled" && mastoResult.value === null;
    const mastoOk      = !dryRun && mastoResult.status === "fulfilled" && mastoResult.value !== null;

    if (dryRun) {
      console.log(`${prefix} テスト実行のため投稿ログをスキップ`);
    } else if (bskyOk) {
      console.log(`${prefix} Bluesky 投稿 完了 uri=${bskyResult.value?.uri ?? "(不明)"} identifier=${env.BLUESKY_IDENTIFIER}`);
    } else {
      console.error(`${prefix} Bluesky 投稿 失敗: ${bskyResult.reason?.message}`);
    }
    if (!dryRun) {
      if (mastoOk) {
        console.log(`${prefix} Mastodon 投稿 完了 id=${mastoResult.value?.id ?? "(不明)"}`);
      } else if (mastoSkipped) {
        console.log(`${prefix} Mastodon 未設定・スキップ`);
      } else {
        const mastoErrMsg = mastoResult.reason?.message ?? "";
        const isAuthError = /status=40[13]/.test(mastoErrMsg);
        console.error(`${prefix} Mastodon 投稿 失敗: ${isAuthError ? "設定エラー（認証失敗）: " : ""}${mastoErrMsg}`);
      }
    }

    // ── 5.5. セール告知リプライ（セール期間中のみ・本体投稿成功時にbest-effort） ──────
    // 本体投稿の成否とは独立したbest-effort。本体が失敗した媒体にはparent情報がなく
    // 物理的にリプライを送れないため、bskyOk/mastoOkそれぞれの成功時のみ実行する。
    // dryRun時はbskyOk/mastoOkが常にfalseのため自動的にスキップされるが、意図を明示するため条件にも加える。
    let saleReplyBskyOk = null;
    let saleReplyMastoOk = null;
    const activeSale = getActiveSaleInfo();
    if (activeSale && !dryRun) {
      if (bskyOk) {
        try {
          const { accessJwt, did } = await createBlueskySession(env.BLUESKY_IDENTIFIER, env.BLUESKY_APP_PASSWORD);
          const parentRef = { uri: bskyResult.value.uri, cid: bskyResult.value.cid };
          await createReplyPost(accessJwt, did, buildSaleReplyTextJa(activeSale), activeSale.url, parentRef);
          saleReplyBskyOk = true;
          console.log(`${prefix} セールリプライ Bluesky 完了`);
        } catch (err) {
          saleReplyBskyOk = false;
          console.warn(`${prefix} セールリプライ Bluesky 失敗: ${err.message}`);
        }
      }
      if (mastoOk) {
        try {
          await postStatusToMastodon(
            env.MASTODON_INSTANCE_URL, env.MASTODON_ACCESS_TOKEN,
            buildSaleReplyTextBilingual(activeSale), null, mastoResult.value.id
          );
          saleReplyMastoOk = true;
          console.log(`${prefix} セールリプライ Mastodon 完了`);
        } catch (err) {
          saleReplyMastoOk = false;
          console.warn(`${prefix} セールリプライ Mastodon 失敗: ${err.message}`);
        }
      }
    }

    // ── 6. Discord通知（成否によらず常に送信） ──────────────────────────
    try {
      const bskyPostUrl = bskyOk ? buildBlueskyPostUrl(bskyResult.value?.uri, env.BLUESKY_IDENTIFIER) : null;
      // Bug#40: dryRun時は投稿していないため✅/❌ではなく専用の「テスト実行」表示にする
      // （mastoSkippedと文言が混同しないよう、dryRunの判定をmastoSkippedより先に評価する）
      const bskyLine  = dryRun
        ? "⏭️ テスト実行のため投稿スキップ（実際には投稿されていません）"
        : bskyOk
          ? `✅ Bluesky投稿完了 ${dateStr}${bskyPostUrl ? ` ${bskyPostUrl}` : ""}`
          : `❌ Bluesky投稿失敗: ${bskyResult.reason?.message}`;
      const mastoLine = dryRun
        ? "⏭️ テスト実行のため投稿スキップ（実際には投稿されていません）"
        : mastoSkipped
          ? "⏭️ Mastodon未設定・スキップ"
          : mastoOk
            ? `✅ Mastodon投稿完了${mastoResult.value?.url ? ` ${mastoResult.value.url}` : ""}`
            : `❌ Mastodon投稿失敗: ${mastoResult.reason?.message}`;

      // Bug#32: research.kanjiCharはhandleResearch()経由ならnormalizeKanjiChar()で
      // 既に正規化済み（有効な漢字1文字 or "😺"）。季節補充フォールバック由来の場合のみ
      // 正規化されずnullになりうる。いずれのケースも正規表現は不要で単純な値比較で足りる
      const _k = research.kanjiChar;
      const kanjiLine = `🈁 裏面漢字: ${_k && _k !== "😺" ? `${_k}（採用）` : "なし→🐾"}`;
      const saleReplyLine = activeSale
        ? `🛍️ セールリプライ: Bluesky${saleReplyBskyOk === null ? "-" : saleReplyBskyOk ? "✅" : "❌"} / Mastodon${saleReplyMastoOk === null ? "-" : saleReplyMastoOk ? "✅" : "❌"}`
        : null;
      const infoLines = [
        dryRun ? "🧪 テスト実行（投稿は行われていません）" : null,
        bskyLine,
        mastoLine,
        saleReplyLine,
        `🎲 フォーマット: ${effectivePostFormat}`,
        `📅 テーマ: ${research.theme}`,
        research.description ? `📝 説明: ${research.description}` : null,
        research.visualHint  ? `🎨 視覚ヒント: ${research.visualHint}` : null,
        themeHook             ? `💬 一言: ${themeHook}`              : null,
        generated.persona       ? `🐱 毛柄: ${generated.persona}`                      : null,
        generated.personality   ? `😺 性格: ${generated.personality}`                  : null,
        generated.emotion       ? `💭 感情: ${generated.emotion}`                      : null,
        generated.pose          ? `🤸 ポーズ: ${generated.pose}`                       : null,
        generated.eatingAction  ? `🍴 食べ物アクション: ${generated.eatingAction}`      : null,
        generated.guest         ? `🐾 ゲスト外見: ${generated.guest.appearance}`        : null,
        generated.guest         ? `🐾 ゲスト性格: ${generated.guest.personality}`       : null,
        kanjiLine,
        `🖼 ソース: ${generated.source}`,
      ].filter(Boolean).join("\n");
      // 3通構成（2026-10-27）: 1通目=成否＋情報＋Geminiプロンプト、2通目=Geminiの続き＋Pollinationsプロンプト、
      // 3通目=転載用テキスト。2〜3通目にはSNSの投稿結果を書かない。長文は切り捨てず続きの通へ送る
      const textsBlock = [
        `📣 Bluesky投稿テキスト（X・Instagram等に転載用）:\n${text}`,
        mastoText !== text
          ? `📣 Mastodon投稿テキスト（二言語・転載用）:\n${mastoText}`
          : "⚠️ themeEn未取得のためMastodon投稿テキストはBlueskyと同一（日本語のみ）",
      ].join("\n\n");
      const messages = buildBotDiscordMessages({
        statusAndInfo: infoLines,
        statusEmoji: dryRun ? "🧪" : (bskyOk ? "✅" : "❌"),
        geminiBlock: generated.prompt ? `📋 Geminiプロンプト${generated.source === "gemini" ? "（採用）" : ""}:\n${generated.prompt}` : null,
        pollinationsBlock: generated.pollinationsPrompt
          ? `📋 Pollinationsプロンプト${generated.source === "pollinations" ? "（採用）" : ""}:\n${generated.pollinationsPrompt}`
          : null,
        textsBlock,
      });
      for (const m of messages) await notifyDiscord(env.DISCORD_WEBHOOK_URL, m.body, m.emoji);
    } catch (_) { /* 通知失敗は無視 */ }

    // Bug#32: 合計時間。Cloudflareダッシュボードのトリガーイベント欄のCPU時間と
    // 比較することで、CPU時間予算に対してどのステップが支配的かを分析する
    await recordCpuCheckpoint("runBot合計（壁時計時間）", performance.now() - tRunBotStart);

    return { dryRun, bskyOk, mastoOk, theme: research.theme };
  } catch (err) {
    const msg = `${prefix} エラー: ${err.message}`;
    console.error(msg);
    await notifyDiscord(env.DISCORD_WEBHOOK_URL, msg);
    return { error: err.message, dryRun };
  }
}

// ---------------------------------------------------------------------------
// 月替わり壁紙プレゼント（Bluesky/Mastodon限定・2026-09追加）
// architecture.mdの「月替わり壁紙プレゼント機能」参照
// ---------------------------------------------------------------------------

const MONTH_NAMES_FULL_EN = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** 投稿作成: カレンダーあり・なし2枚を同一投稿に添付する（Bluesky）。createPost()と似た構造だが
 * 複数画像embedのため別関数として保持する（future-ideas.mdの3箇所ルールに達しないため共通化は見送り）。
 */
async function createMonthlyWallpaperPost(accessJwt, did, text, images) {
  const urlFacets = buildUrlFacets(text, SITE_URL);
  const record = {
    $type:     "app.bsky.feed.post",
    text,
    facets:    [...buildHashtagFacets(text), ...urlFacets],
    embed:     {
      $type:  "app.bsky.embed.images",
      images: images.map((img) => ({ image: img.blobRef, alt: img.altText })),
    },
    createdAt: new Date().toISOString(),
  };

  const res = await fetch(`${BLUESKY_API}/com.atproto.repo.createRecord`, {
    method:  "POST",
    headers: {
      "Authorization": `Bearer ${accessJwt}`,
      "Content-Type":  "application/json",
    },
    body:   JSON.stringify({ repo: did, collection: "app.bsky.feed.post", record }),
    signal: AbortSignal.timeout(BLUESKY_POST_TIMEOUT_MS),
  });
  const resText = await res.text();
  let data = {};
  try {
    data = JSON.parse(resText);
  } catch (e) {
    data = { error: `Bluesky月間壁紙投稿：レスポンスのJSON解析失敗: ${e.message}`, raw: resText };
  }
  if (!res.ok) {
    throw new Error(`Bluesky月間壁紙投稿作成失敗: ${data.error ?? res.status} ${data.message ?? ""}`);
  }
  return data;
}

/**
 * Bluesky投稿テキスト（日本語のみ）を組み立てる。
 * @param {string} monthNameJa - 例: "10"（月数字）
 * @param {string} themeName - 季節要素名（例: "金木犀"）
 */
export function buildMonthlyWallpaperPostText(month, themeName) {
  return (
    `🎁 ${month}月の壁紙プレゼント！🐱\n` +
    `${themeName}の香る季節をイメージしました。スマホの待受にどうぞ。\n\n` +
    `📥 画像を長押し保存してお使いください（カレンダー付き🗓️）\n\n` +
    `にゃんバーサリー ${SITE_URL}\n\n` +
    `#壁紙 #猫壁紙 #AIart #cat #にゃんバーサリー`
  );
}

/**
 * Mastodon投稿テキスト（英語優先の日英二言語）を組み立てる。
 */
export function buildMonthlyWallpaperMastodonText(month, themeName, themeNameEn) {
  const monthNameEn = MONTH_NAMES_FULL_EN[month - 1];
  return (
    `🎁 ${monthNameEn} wallpaper gift! A cozy cat for the ${themeNameEn} season🐱\n` +
    `Long-press to save as your phone wallpaper (calendar included🗓️)\n\n` +
    `にゃんバーサリー ${SITE_URL}?lang=en\n\n` +
    `🎁 ${month}月の壁紙プレゼント！🐱\n` +
    `${themeName}の香る季節をイメージしました。長押し保存してお使いください（カレンダー付き）\n\n` +
    `にゃんバーサリー ${SITE_URL}\n\n` +
    `#wallpaper #cat #AIart #にゃんバーサリー`
  );
}

/**
 * 月替わり壁紙の対象年月（対象月＝次の暦月）をJST基準で決定する。
 * 月末チェック（"0 15 * * *"の分岐内でisLastDayOfMonthJST()が月末日のみ発火させる）
 * から呼ばれた場合、当日が属する月の「翌月分」の壁紙を作る（例: 9/30発火 → 10月の壁紙）。
 * 手動再生成も同じロジックを使う。
 */
function resolveTargetYearMonth() {
  const jst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  let year  = jst.getFullYear();
  let month = jst.getMonth() + 2; // 翌月（getMonth()は0始まり、+1で今月、+2で翌月）
  if (month > 12) { month -= 12; year += 1; }
  return { year, month };
}

/**
 * Cron（月末）・手動再生成エンドポイントの両方から呼び出されるエントリポイント。
 * runBot()と同じ構造（研究データはSEASONAL_FLOWERSから直接組み立て、画像生成→カレンダー合成→
 * R2保存→Bluesky/Mastodon投稿→Discord通知）を踏襲する。
 *
 * @param {object} env
 * @param {Function} handleGenerate - index.js の handleGenerate 関数
 * @param {import("@cloudflare/workers-types").ExecutionContext|null} [ctx]
 * @param {object} [deps] - テスト用の依存注入（_pollFalAndGetTexture()等と同じパターン）。
 *   compositeMonthlyWallpaperFn: 重いWASM処理（Satori/resvg）を伴うため必ずモック可能にする
 */
export async function runMonthlyWallpaperPost(env, handleGenerate, ctx = null, deps = {}) {
  const { compositeMonthlyWallpaperFn = compositeMonthlyWallpaper } = deps;
  const { year, month } = resolveTargetYearMonth();
  const r2Prefix = `monthly-wallpaper/${year}-${String(month).padStart(2, "0")}`;
  const prefix   = `[monthly-wallpaper] ${year}年${month}月`;

  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) {
    const msg = `${prefix} エラー: GEMINI_API_KEY が設定されていません`;
    console.error(msg);
    await notifyDiscord(env.DISCORD_WEBHOOK_URL, msg);
    return { error: msg };
  }

  try {
    // ── 1. 月テーマ決定（対象月の末日をSEASONAL_FLOWERSに渡す・新規テーブルなし） ──────
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const lookupDateStr = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    const themeName   = getSeasonalFlower(lookupDateStr);
    const themeNameEn = getSeasonalFlowerEn(lookupDateStr);
    const visualHint  = getSeasonalFlowerVisual(lookupDateStr);
    const theme       = `${themeName}の季節`;
    const themeEn     = `${themeNameEn} Season`;
    const description = `今の季節を彩る${themeName}`;
    console.log(`${prefix} テーマ: ${theme}`);

    // ── 2. 画像生成（既存handleGenerate()を拡張利用・reserveCalendarSpace=true） ──────
    console.log(`${prefix} generate 開始`);
    const generated = await handleGenerate(
      { theme, description, visualHint, themeEn, descriptionEn: "", jstDateISO: lookupDateStr, reserveCalendarSpace: true },
      apiKey, env, ctx
    );
    console.log(`${prefix} generate 完了 source=${generated.source}`);

    // ── 3. カレンダー・署名オーバーレイ合成 ─────────────────────────────
    // Bug#37追記: 過去にこの処理がCPU予算を超過しCloudflare Workersに強制終了された
    // （error 1102）ことがあるため、所要時間を計測してKVに記録する。ただしSatori/resvg/Photonは
    // いずれも同期的なWASM呼び出しでI/Oを挟まないため、performance.now()がここで一切進まず
    // 計測値が0msになる可能性がある（architecture.mdの「CPU時間の計測追加」参照）
    console.log(`${prefix} カレンダー合成 開始`);
    const tCompositeStart = performance.now();
    const composite = await compositeMonthlyWallpaperFn(generated.imageData, year, month, {
      renderElementToPngFn: renderElementToPng,
      ensureFontsFn: ensureFonts,
      getFontsFn: getFonts,
    });
    await _deferOrAwait(recordCpuCheckpoint("monthly-wallpaper-composite", performance.now() - tCompositeStart, env.RATE_KV), ctx);
    console.log(`${prefix} カレンダー合成 完了 composited=${composite.composited}`);
    if (!composite.composited) {
      console.warn(`${prefix} カレンダー合成失敗、未加工画像で継続`);
    }

    // ── 4. R2保存（手動再生成は同一年月キーを上書き） ────────────────────
    if (env.IMAGE_BUCKET) {
      try {
        const calendarBytes   = base64ToBytes(composite.calendarImageData);
        const noCalendarBytes = base64ToBytes(composite.noCalendarImageData);
        await Promise.all([
          env.IMAGE_BUCKET.put(`${r2Prefix}/calendar.png`, calendarBytes, { httpMetadata: { contentType: "image/png" } }),
          env.IMAGE_BUCKET.put(`${r2Prefix}/no-calendar.png`, noCalendarBytes, { httpMetadata: { contentType: "image/png" } }),
          env.IMAGE_BUCKET.put(`${r2Prefix}/meta.json`, JSON.stringify({
            year, month, theme, themeEn, description, composited: composite.composited, createdAt: new Date().toISOString(),
          }), { httpMetadata: { contentType: "application/json" } }),
        ]);
        console.log(`${prefix} R2保存完了 prefix=${r2Prefix}`);
      } catch (err) {
        console.warn(`${prefix} R2保存失敗（投稿は継続）: ${err.message}`);
      }
    }

    // ── 5. Bluesky + Mastodon 並列投稿（カレンダーあり・なし2枚添付） ────
    const text      = buildMonthlyWallpaperPostText(month, themeName);
    const mastoText = buildMonthlyWallpaperMastodonText(month, themeName, themeNameEn);
    const altCalendar   = `にゃんバーサリー - ${month}月の壁紙（カレンダー付き）。AIが生成した水彩画風の猫イラスト`;
    const altNoCalendar = `にゃんバーサリー - ${month}月の壁紙（カレンダーなし）。AIが生成した水彩画風の猫イラスト`;
    const mimeType = "image/png";

    const [bskyResult, mastoResult] = await Promise.allSettled([
      (async () => {
        const { accessJwt, did } = await createBlueskySession(env.BLUESKY_IDENTIFIER, env.BLUESKY_APP_PASSWORD);
        const calendarBlob   = await uploadBlob(accessJwt, base64ToBytes(composite.calendarImageData), mimeType);
        const noCalendarBlob = await uploadBlob(accessJwt, base64ToBytes(composite.noCalendarImageData), mimeType);
        return createMonthlyWallpaperPost(accessJwt, did, text, [
          { blobRef: calendarBlob, altText: altCalendar },
          { blobRef: noCalendarBlob, altText: altNoCalendar },
        ]);
      })(),
      (env.MASTODON_INSTANCE_URL && env.MASTODON_ACCESS_TOKEN)
        ? (async () => {
            if (!env.MASTODON_INSTANCE_URL.startsWith("https://")) {
              throw new Error(`設定エラー: MASTODON_INSTANCE_URL が https:// で始まっていません`);
            }
            const calendarMediaId   = await uploadMediaToMastodon(env.MASTODON_INSTANCE_URL, env.MASTODON_ACCESS_TOKEN, base64ToBytes(composite.calendarImageData), mimeType, altCalendar);
            const noCalendarMediaId = await uploadMediaToMastodon(env.MASTODON_INSTANCE_URL, env.MASTODON_ACCESS_TOKEN, base64ToBytes(composite.noCalendarImageData), mimeType, altNoCalendar);
            return postStatusToMastodon(env.MASTODON_INSTANCE_URL, env.MASTODON_ACCESS_TOKEN, mastoText, [calendarMediaId, noCalendarMediaId]);
          })()
        : Promise.resolve(null),
    ]);

    const bskyOk       = bskyResult.status === "fulfilled";
    const mastoSkipped = mastoResult.status === "fulfilled" && mastoResult.value === null;
    const mastoOk       = mastoResult.status === "fulfilled" && mastoResult.value !== null;

    if (bskyOk) {
      console.log(`${prefix} Bluesky 投稿 完了 uri=${bskyResult.value?.uri ?? "(不明)"}`);
    } else {
      console.error(`${prefix} Bluesky 投稿 失敗: ${bskyResult.reason?.message}`);
    }
    if (mastoOk) {
      console.log(`${prefix} Mastodon 投稿 完了 id=${mastoResult.value?.id ?? "(不明)"}`);
    } else if (mastoSkipped) {
      console.log(`${prefix} Mastodon 未設定・スキップ`);
    } else {
      console.error(`${prefix} Mastodon 投稿 失敗: ${mastoResult.reason?.message}`);
    }

    // ── 6. Discord通知（2通構成・成否ステータスは1通目のみ） ─────────────
    try {
      const bskyPostUrl = bskyOk ? buildBlueskyPostUrl(bskyResult.value?.uri, env.BLUESKY_IDENTIFIER) : null;
      const bskyLine  = bskyOk
        ? `✅ Bluesky投稿完了${bskyPostUrl ? ` ${bskyPostUrl}` : ""}`
        : `❌ Bluesky投稿失敗: ${bskyResult.reason?.message}`;
      const mastoLine = mastoSkipped
        ? "⏭️ Mastodon未設定・スキップ"
        : mastoOk
          ? `✅ Mastodon投稿完了${mastoResult.value?.url ? ` ${mastoResult.value.url}` : ""}`
          : `❌ Mastodon投稿失敗: ${mastoResult.reason?.message}`;
      const lines1 = [
        bskyLine, mastoLine,
        `📅 テーマ: ${theme}（${year}年${month}月）`,
        generated.prompt ? `\n📋 Geminiプロンプト:\n${generated.prompt}` : null,
      ].filter(Boolean).join("\n");
      await notifyDiscord(env.DISCORD_WEBHOOK_URL, lines1, bskyOk ? "✅" : "❌");

      const lines2 = [
        `📣 Bluesky投稿テキスト（X・Instagram等に転載用）:\n${text}`,
        `📣 Mastodon投稿テキスト（Facebook・mixi2等に転載用）:\n${mastoText}`,
      ].join("\n\n");
      await notifyDiscord(env.DISCORD_WEBHOOK_URL, lines2, "📣");
    } catch (_) { /* 通知失敗は無視 */ }

    return { bskyOk, mastoOk, theme, year, month, composited: composite.composited };
  } catch (err) {
    const msg = `${prefix} エラー: ${err.message}`;
    console.error(msg);
    await notifyDiscord(env.DISCORD_WEBHOOK_URL, msg);
    return { error: err.message };
  }
}
