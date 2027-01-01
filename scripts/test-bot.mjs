#!/usr/bin/env node
/**
 * test-bot.mjs - bot.js / index.js ユニットテスト
 *
 * 外部API（Bluesky・Gemini・Discord）への接続は不要。
 * GitHub Actionsおよびローカルで実行可能:
 *   node scripts/test-bot.mjs
 *
 * 終了コード 0 = 全件成功、1 = 1件以上失敗
 */

import { readFileSync, existsSync } from "node:fs";
import worker from "../worker/index.js";
import { updateMetaInR2, collectMaterialIds, getRecentThemes } from "../worker/r2-storage.js";
import { parseExpiryDate } from "./audit-suzuri-materials.mjs";
import { parseSinceMs, buildQueryBody, parseArgs as parseQueryLogArgs } from "./query-worker-logs.mjs";
import {
  _detectCropBox, _estimateBackgroundColor, autoCropImage, formatAutoCropLog, _setPhotonForTest as _setImageUtilsPhotonForTest,
  _daysInMonth, _buildCalendarWeeks, _buildCalendarOverlayElement,
  _dayColor, compositeMonthlyWallpaper, _setSignatureAssetForTest,
} from "../worker/image-utils.js";
import { createSuzuriProducts, SUZURI_ITEM_IDS, SUZURI_TORIBUN, _buildDescriptionForTest } from "../worker/suzuri.js";

import {
  buildPostText, buildMastodonText, buildHashtagFacets, buildUrlFacets, buildThemeTag, buildBlueskyPostUrl, notifyDiscord, runBot,
  shrinkImageIfNeeded, _setPhotonForTest, BLUESKY_MAX_IMAGE_BYTES, findAvailableR2Id, pickCta, pickPostFormat,
  buildSaleReplyTextJa, buildSaleReplyTextBilingual,
  buildMonthlyWallpaperPostText, buildMonthlyWallpaperMastodonText, runMonthlyWallpaperPost,
  containsPostMarker, repostBot, postStatusToMastodon,
  splitForDiscord, buildBotDiscordMessages, DISCORD_BODY_LIMIT,
} from "../worker/bot.js";
import { _setSaleForTest } from "../worker/sale.js";
import { extractRecentArticleUrls, buildSaleCandidateMessage, checkForNewSale } from "../worker/sale-check.js";

import { pickPersona, pickPersonality, pickEatingAction, pickGuestAnimal, _twoPhaseRace, normalizeKanjiChar, handleResearch, handleGenerate, getSeasonalFlower, getSeasonalFlowerVisual, getSeasonalFlowerEn, getSeasonalFlowerKana, getSeasonalStyleTone, filterAndDedupePool, pickFromPool, SEASONAL_FLOWER_SELECT_PROBABILITY, _buildPollinationsPrompt, _buildGeminiPrompt, _resolveImageModel, _selectFromCandidates, incrementUsageKv, incrementCpuTimeKv, recordCpuCheckpoint, _pollFalAndGetTexture, _recordBackTextureDecodeCpu, _recordAutoCropCpu, _deferOrAwait, selectBestModel, FALLBACK_TEXT_MODEL, _resetModelCacheForTest, _updateMetaOrRollback, isLastDayOfMonthJST, _isBotCronEvent, cleanupExpiredEntries, cleanupOrphanBackTextureMaterials, _generateFallbackThemeHook, generateResearchPool, pickPose, CAT_POSES, pickSeasonalFlowerEntry, isGeminiCreditDepleted } from "../worker/index.js";
import { submitFalJob, getFalResult } from "../worker/fal.js";
import { fetchWithRetry } from "../worker/http-utils.js";
import { renderElementToPng, ensureResvg, _setSatoriForTest, _setResvgForTest } from "../worker/svg-render.js";

// セール期間（worker/sale.jsの実際の_currentSale）に依存しないよう、既定をセールなしに固定する（Bug#46）。
// セール関連のテストは_setSaleForTest(SALE)で自分で設定する
_setSaleForTest(null);

let passed = 0;
let failed = 0;

function assert(label, condition) {
  if (condition) {
    console.log(`  ✅ ${label}`);
    passed++;
  } else {
    console.error(`  ❌ ${label}`);
    failed++;
  }
}

// ---------------------------------------------------------------------------
// buildPostText
// ---------------------------------------------------------------------------
console.log("\n[buildPostText]");
{
  const text = buildPostText("ねこの日", "猫を愛でる記念日です");

  assert("theme が含まれる", text.includes("ねこの日"));
  assert("description が含まれる", text.includes("猫を愛でる記念日です"));
  assert("サイトURLが含まれる", text.includes("hiroshikuze.github.io/anniversary-cat-worker/"));
  assert("ハッシュタグ #cat が含まれる", text.includes("#cat"));
  assert("ハッシュタグ #猫 が含まれる", text.includes("#猫"));
  assert("CTA に #にゃんバーサリー が含まれる", text.includes("#にゃんバーサリー"));

  // Bluesky の上限は 300 grapheme
  const graphemes = [...new Intl.Segmenter().segment(text)];
  assert(`300 grapheme以内 (実測: ${graphemes.length})`, graphemes.length <= 300);
}

// description が空のケース
{
  const text = buildPostText("記念日テスト", "");
  assert("description 空でもクラッシュしない", typeof text === "string" && text.length > 0);
  assert("description 空でもサイトURLが含まれる", text.includes("hiroshikuze.github.io"));
}

// テーマが「の日」で終わる場合は「の日」を重複しない
{
  const text = buildPostText("大仏の日", "752年に奈良・東大寺の大仏開眼供養が行われた日。");
  assert("「の日」で終わるテーマ: 「の日」が重複しない", !text.includes("の日」の日"));
  assert("「の日」で終わるテーマ: テーマが含まれる", text.includes("大仏の日"));
}

// テーマが「の日」で終わらない場合は「の日」を付ける
{
  const text = buildPostText("お花見", "桜の花を楽しむ日本の春の行事");
  assert("「の日」で終わらないテーマ: 「の日」が付く", text.includes("「お花見」の日"));
}

// ---------------------------------------------------------------------------
// buildThemeTag
// ---------------------------------------------------------------------------
console.log("\n[buildThemeTag]");
{
  // 正常系: 日本語テーマ
  assert("日本語テーマ: #を先頭に付与する",         buildThemeTag("世界猫の日") === "#世界猫の日");
  assert("英数字テーマ: そのままタグ化する",         buildThemeTag("CatDay") === "#CatDay");

  // 正規化: 空白・記号を除去
  assert("スペース除去: 「ねこ の 日」→「#ねこの日」", buildThemeTag("ねこ の 日") === "#ねこの日");
  assert("中黒除去: 「ロールプレイング・ゲームの日」→記号除去", buildThemeTag("ロールプレイング・ゲームの日") === "#ロールプレイングゲームの日");
  assert("全角スペース除去",                        buildThemeTag("ね\u3000こ") === "#ねこ");

  // 境界値: 空・記号のみ
  assert("空文字はnullを返す",    buildThemeTag("") === null);
  assert("nullはnullを返す",      buildThemeTag(null) === null);
  assert("記号のみはnullを返す",  buildThemeTag("！？・。") === null);

  // 境界値: 30文字超はトリム
  const longTheme = "あ".repeat(35);
  const tag = buildThemeTag(longTheme);
  assert("31文字以上は#込みで31文字にトリム（30文字＋#）", tag !== null && tag.length === 31);
}

// ---------------------------------------------------------------------------
// buildBlueskyPostUrl
// ---------------------------------------------------------------------------
console.log("\n[buildBlueskyPostUrl]");
{
  // 正常系: AT URIからrkeyを抽出しbsky.app URLを組み立てる
  const uri = "at://did:plc:l7dww2ntsmnqfslaftjfl3i7/app.bsky.feed.post/3mw5crumulb2l";
  assert(
    "ハンドルとrkeyからbsky.app URLを組み立てる",
    buildBlueskyPostUrl(uri, "nyanmusu.bsky.social") === "https://bsky.app/profile/nyanmusu.bsky.social/post/3mw5crumulb2l"
  );

  // 境界値: uriがnull/undefined/空文字
  assert("uriがnullの場合はnullを返す", buildBlueskyPostUrl(null, "nyanmusu.bsky.social") === null);
  assert("uriが空文字の場合はnullを返す", buildBlueskyPostUrl("", "nyanmusu.bsky.social") === null);

  // エラー系: 形式が不正なURI（rkeyが取れない）
  assert("スラッシュを含まない不正なURIはnullを返す", buildBlueskyPostUrl("not-a-uri", "nyanmusu.bsky.social") === null);
}

// ---------------------------------------------------------------------------
// buildPostText: テーマタグ追加
// ---------------------------------------------------------------------------
console.log("\n[buildPostText: テーマタグ]");
{
  const text = buildPostText("ねこの日", "猫を愛でる記念日です");
  assert("テーマタグ #ねこの日 が含まれる", text.includes("#ねこの日"));

  // テーマタグが固定タグより先頭に来ること（Instagramで末尾省略しやすくするため）
  const themeIdx = text.indexOf("#ねこの日");
  const catIdx   = text.indexOf("#cat");
  assert("テーマタグ #ねこの日 が #cat より前に来る", themeIdx < catIdx);

  // 300 grapheme以内に収まること（テーマタグ追加後）
  const graphemes = [...new Intl.Segmenter().segment(text)];
  assert(`テーマタグ追加後も300 grapheme以内 (実測: ${graphemes.length})`, graphemes.length <= 300);
}

{
  // テーマが記号のみの場合はタグ行に追加されない
  const text = buildPostText("！？", "説明文");
  assert("テーマが記号のみの場合: #は追加されない",
    !/#！/.test(text) && text.includes("#猫"));
}

// ---------------------------------------------------------------------------
// buildHashtagFacets（本文中のハッシュタグをすべて拾う・Bug#54）
// ---------------------------------------------------------------------------
console.log("\n[buildHashtagFacets]");
{
  // facetの位置から切り出した文字列の一覧（本文の順）
  const facetTexts = (text) => {
    const bytes = new TextEncoder().encode(text);
    return buildHashtagFacets(text)
      .sort((a, b) => a.index.byteStart - b.index.byteStart)
      .map((f) => new TextDecoder().decode(bytes.slice(f.index.byteStart, f.index.byteEnd)));
  };
  const facetsOverlap = (text) => {
    const fs = buildHashtagFacets(text).sort((a, b) => a.index.byteStart - b.index.byteStart);
    return fs.some((f, i) => i > 0 && f.index.byteStart < fs[i - 1].index.byteEnd);
  };

  // 正常系: 月替わり壁紙の投稿文（Bug#54の再現。#壁紙が対象外、#猫壁紙が#猫で切れていた）
  const wall = buildMonthlyWallpaperPostText(1, "椿");
  const wallTags = facetTexts(wall);
  assert("壁紙: 5つのタグすべてがリンクになる", wallTags.length === 5);
  assert("壁紙: タグが本文の順に正しい位置で切り出せる",
    JSON.stringify(wallTags) === JSON.stringify(["#壁紙", "#猫壁紙", "#AIart", "#cat", "#にゃんバーサリー"]));
  assert("壁紙: #猫壁紙が#猫で切れない", !wallTags.includes("#猫"));
  assert("壁紙: facetが重ならない", !facetsOverlap(wall));
  const wallFacet = buildHashtagFacets(wall).find((f) => f.features[0].tag === "猫壁紙");
  assert("壁紙: tagは#を除いた文字列", wallFacet !== undefined);
  assert("壁紙: $typeがapp.bsky.richtext.facet#tag", wallFacet?.features[0].$type === "app.bsky.richtext.facet#tag");

  // 正常系: 日次Bot（full版）。テーマタグ・固定タグ・CTA内のタグ
  const daily = buildPostText("ねこの日", "説明文");
  const dailyTags = facetTexts(daily);
  assert("日次: テーマタグ#ねこの日がリンクになる", dailyTags.includes("#ねこの日"));
  for (const tag of ["#AIart", "#cat", "#kitten", "#ほのぼの", "#猫", "#にゃんバーサリー"]) {
    assert(`日次: 固定タグ${tag}がリンクになる`, dailyTags.includes(tag));
  }
  assert("日次: CTA内の#にゃんバーサリーもリンクになる（2回）",
    dailyTags.filter((t) => t === "#にゃんバーサリー").length === 2);

  // 境界値: テーマタグが固定タグ#猫で始まる日（以前は#猫のfacetが#猫の日に重なっていた）
  const nekoDay = buildPostText("猫の日", "説明文");
  assert("日次: #猫の日が#猫で切れずに1つのリンクになる", facetTexts(nekoDay).includes("#猫の日"));
  assert("日次: #猫の日のfacetが重ならない", !facetsOverlap(nekoDay));

  // 正常系: ゲストのタグも本文から拾う（呼び出し元から渡さなくてよい）
  const guest = buildPostText("ねこの日", "説明文", undefined, "#dog");
  assert("日次: ゲストタグ#dogがリンクになる", facetTexts(guest).includes("#dog"));

  // 境界値: 絵文字・日本語・URLの後ろ、全角スペースの後ろ、行頭
  const mixed = "🎁🐱 #猫\nhttps://example.com/a #AIart\n#行頭タグ\u3000#全角スペース後";
  assert("絵文字・URL・行頭・全角スペースの後ろのタグを正しい位置で拾う",
    JSON.stringify(facetTexts(mixed)) === JSON.stringify(["#猫", "#AIart", "#行頭タグ", "#全角スペース後"]));

  // 境界値: 末尾の句読点は含めない
  assert("末尾の「。」「！」はタグに含めない",
    JSON.stringify(facetTexts("今日は #猫。 と #cat! です")) === JSON.stringify(["#猫", "#cat"]));

  // エラー系: タグとみなさないもの
  assert("数字だけのタグはリンクにしない", facetTexts("第 #1 位").length === 0);
  assert("#だけはリンクにしない", facetTexts("記号 # だけ").length === 0);
  assert("単語の途中の#はリンクにしない（URLの#も含む）",
    facetTexts("abc#def https://example.com/#top").length === 0);
  assert("#を除いて64文字を超えるタグはリンクにしない", facetTexts(`#${"a".repeat(65)}`).length === 0);
  assert("#を除いて64文字ちょうどのタグはリンクにする", facetTexts(`#${"a".repeat(64)}`).length === 1);
  assert("タグのない本文は空配列", buildHashtagFacets("タグなし").length === 0);
  assert("空文字は空配列", buildHashtagFacets("").length === 0);
}

// ---------------------------------------------------------------------------
// buildUrlFacets
// ---------------------------------------------------------------------------
console.log("\n[buildUrlFacets]");
{
  const text = buildPostText("テスト", "説明文");
  const facets = buildUrlFacets(text);
  const encoder = new TextEncoder();
  const textBytes = encoder.encode(text);

  assert("facets の件数が1件（SITE_URL）", facets.length === 1);

  const { byteStart, byteEnd } = facets[0].index;
  const extracted = new TextDecoder().decode(textBytes.slice(byteStart, byteEnd));
  assert("SITE_URL のバイト位置が正確", extracted === "https://hiroshikuze.github.io/anniversary-cat-worker/");
  assert("$type が app.bsky.richtext.facet#link", facets[0].features[0].$type === "app.bsky.richtext.facet#link");
  assert("uri が SITE_URL と一致", facets[0].features[0].uri === "https://hiroshikuze.github.io/anniversary-cat-worker/");
}

// ---------------------------------------------------------------------------
// buildPostText - カスタム pageUrl
// ---------------------------------------------------------------------------
console.log("\n[buildPostText: カスタムpageUrl]");
{
  const customUrl = "https://hiroshikuze.github.io/anniversary-cat-worker/?id=bot/2026-03-28";
  const text = buildPostText("ねこの日", "猫を愛でる記念日です", customUrl);
  assert("カスタムURLが📸行に含まれる", text.includes(`📸 ${customUrl}`));
  assert("CTAにSITE_URLが含まれる", text.includes("作ってみませんか？\nhttps://hiroshikuze.github.io/anniversary-cat-worker/"));

  const graphemes = [...new Intl.Segmenter().segment(text)];
  assert(`300 grapheme以内（カスタムURL、実測: ${graphemes.length}）`, graphemes.length <= 300);
}

// ---------------------------------------------------------------------------
// buildUrlFacets - カスタム url
// ---------------------------------------------------------------------------
console.log("\n[buildUrlFacets: カスタムurl]");
{
  const customUrl = "https://hiroshikuze.github.io/anniversary-cat-worker/?id=bot/2026-03-28";
  const text = buildPostText("テスト", "説明文", customUrl);
  const facets = buildUrlFacets(text, customUrl);
  const encoder = new TextEncoder();
  const textBytes = encoder.encode(text);

  assert("facets の件数が1件（カスタムURL）", facets.length === 1);
  const { byteStart, byteEnd } = facets[0].index;
  const extracted = new TextDecoder().decode(textBytes.slice(byteStart, byteEnd));
  assert("カスタムURLのバイト位置が正確", extracted === customUrl);
  assert("uri がカスタムURLと一致", facets[0].features[0].uri === customUrl);
  assert("$type が app.bsky.richtext.facet#link", facets[0].features[0].$type === "app.bsky.richtext.facet#link");
}

// ---------------------------------------------------------------------------
// buildUrlFacets - pageUrl と SITE_URL の両方を含むテキスト（重複マッチ防止）
// ---------------------------------------------------------------------------
console.log("\n[buildUrlFacets: pageUrl+SITE_URL 重複マッチ防止]");
{
  const SITE_URL = "https://hiroshikuze.github.io/anniversary-cat-worker/";
  const pageUrl  = `${SITE_URL}?id=bot/2026-05-12`;
  const text     = buildPostText("ねこの日", "説明", pageUrl);
  const encoder  = new TextEncoder();
  const textBytes = encoder.encode(text);

  // pageUrl を検索 → 1件のみ（CTA の SITE_URL にはマッチしない）
  const pageFacets = buildUrlFacets(text, pageUrl);
  assert("pageUrl facets: 1件", pageFacets.length === 1);
  const pageExtracted = new TextDecoder().decode(textBytes.slice(pageFacets[0].index.byteStart, pageFacets[0].index.byteEnd));
  assert("pageUrl facet のバイト位置が正確", pageExtracted === pageUrl);

  // SITE_URL を検索 → 1件のみ（pageUrl の前置きにはマッチしない）
  const siteFacets = buildUrlFacets(text, SITE_URL);
  assert("SITE_URL facets: 1件（pageUrl前置きにマッチしない）", siteFacets.length === 1);
  const siteExtracted = new TextDecoder().decode(textBytes.slice(siteFacets[0].index.byteStart, siteFacets[0].index.byteEnd));
  assert("SITE_URL facet のバイト位置が正確（CTAのURL）", siteExtracted === SITE_URL);
}

// ---------------------------------------------------------------------------
// runBot - GEMINI_API_KEY 未設定時は早期終了（handleResearch を呼ばない）
// ---------------------------------------------------------------------------
console.log("\n[runBot: GEMINI_API_KEY 未設定]");
{
  let researchCalled = false;
  const mockResearch = async () => { researchCalled = true; };
  const mockGenerate = async () => {};

  await runBot({ GEMINI_API_KEY: "", DISCORD_WEBHOOK_URL: "" }, mockResearch, mockGenerate);

  assert("GEMINI_API_KEY 未設定時は handleResearch を呼ばない", !researchCalled);
}

// ---------------------------------------------------------------------------
// runBot - handleResearch / handleGenerate が正しい引数で呼ばれるか
// ---------------------------------------------------------------------------
console.log("\n[runBot: 正常フロー（Bluesky認証は失敗してよい）]");
{
  let researchBody;
  let researchApiKey;
  let generateBody;
  let generateApiKey;

  const mockResearch = async (body, apiKey) => {
    researchBody   = body;
    researchApiKey = apiKey;
    return { theme: "テスト記念日", description: "テスト説明文", sourceUrl: "https://example.com" };
  };

  const mockGenerate = async (body, apiKey) => {
    generateBody   = body;
    generateApiKey = apiKey;
    return { imageData: btoa("fake-image-data"), mimeType: "image/png", source: "gemini" };
  };

  const env = {
    GEMINI_API_KEY:       "test-gemini-key",
    BLUESKY_IDENTIFIER:   "",   // 意図的に空（Bluesky認証はエラーになるが runBot が握りつぶす）
    BLUESKY_APP_PASSWORD: "",
    DISCORD_WEBHOOK_URL:  "",
  };

  await runBot(env, mockResearch, mockGenerate);

  assert("handleResearch に date が渡される", researchBody?.date !== undefined);
  assert("handleResearch の date が日本語形式（年月日）", /\d{4}年\d{1,2}月\d{1,2}日/.test(researchBody?.date ?? ""));
  assert("handleResearch に GEMINI_API_KEY が渡される", researchApiKey === "test-gemini-key");
  assert("handleGenerate に research.theme が渡される", generateBody?.theme === "テスト記念日");
  assert("handleGenerate に research.description が渡される", generateBody?.description === "テスト説明文");
  assert("handleGenerate に GEMINI_API_KEY が渡される", generateApiKey === "test-gemini-key");
}

// ---------------------------------------------------------------------------
// runBot: 受け取ったctxをhandleResearch()/handleGenerate()にそのまま転送する
// （Bug#32追加調査: ctx.waitUntil()背景化の配線確認）
// ---------------------------------------------------------------------------
console.log("\n[runBot: ctxの転送]");
{
  let researchCtx, generateCtx;

  const mockResearch = async (body, apiKey, env, ctx) => {
    researchCtx = ctx;
    return { theme: "テスト記念日", description: "テスト説明文", sourceUrl: "https://example.com" };
  };
  const mockGenerate = async (body, apiKey, env, ctx) => {
    generateCtx = ctx;
    return { imageData: btoa("fake-image-data"), mimeType: "image/png", source: "gemini" };
  };

  const env = { GEMINI_API_KEY: "test-gemini-key", BLUESKY_IDENTIFIER: "", BLUESKY_APP_PASSWORD: "", DISCORD_WEBHOOK_URL: "" };
  const mockCtx = { waitUntil() {} };

  await runBot(env, mockResearch, mockGenerate, mockCtx);

  assert("handleResearch にctxが転送される", researchCtx === mockCtx);
  assert("handleGenerate にctxが転送される", generateCtx === mockCtx);
}
{
  // ctxを渡さない場合はデフォルト値nullのまま転送される（後方互換）
  let researchCtx = "unset";

  const mockResearch = async (body, apiKey, env, ctx) => { researchCtx = ctx; return { theme: "テスト", description: "", sourceUrl: "" }; };
  const mockGenerate = async () => ({ imageData: btoa("x"), mimeType: "image/png", source: "gemini" });

  await runBot({ GEMINI_API_KEY: "test-key", DISCORD_WEBHOOK_URL: "" }, mockResearch, mockGenerate);

  assert("ctx省略時: handleResearch にctx=nullが転送される（後方互換）", researchCtx === null);
}

// ---------------------------------------------------------------------------
// runBot: shrinkImage計測もctx.waitUntil()で背景化される（Bug#32見落とし是正）
// ---------------------------------------------------------------------------
console.log("\n[runBot: shrinkImage計測のctx委譲]");
{
  // ctxあり: put()が永久に解決しなくてもrunBot()がハングせず完了し、ctx.waitUntil()に委譲される
  const mockResearch = async () => ({ theme: "テスト記念日", description: "テスト説明文", sourceUrl: "https://example.com" });
  const mockGenerate = async () => ({ imageData: btoa("fake-image-data"), mimeType: "image/png", source: "gemini" });

  const hangingKv = {
    async get() { return null; },
    async put(key) {
      if (key.startsWith("cpu-time:")) return new Promise(() => {});
    },
  };
  const waited = [];
  const mockCtx = { waitUntil(p) { waited.push(p); } };
  const env = { GEMINI_API_KEY: "key", BLUESKY_IDENTIFIER: "", BLUESKY_APP_PASSWORD: "", DISCORD_WEBHOOK_URL: "", RATE_KV: hangingKv };

  let threw = false;
  try {
    await runBot(env, mockResearch, mockGenerate, mockCtx);
  } catch {
    threw = true;
  }

  assert("ctxあり: put()が解決しなくてもrunBot()がハングせず完了する", !threw);
  assert("ctxあり: shrinkImage計測がctx.waitUntil()に委譲される", waited.length >= 1);
}
{
  // ctxなし: 従来通りKV書き込み完了までawaitされ、KVに実際に記録される（後方互換の確認）
  const mockResearch = async () => ({ theme: "テスト記念日", description: "テスト説明文", sourceUrl: "https://example.com" });
  const mockGenerate = async () => ({ imageData: btoa("fake-image-data"), mimeType: "image/png", source: "gemini" });

  const kv = makeKvMock();
  const env = { GEMINI_API_KEY: "key", BLUESKY_IDENTIFIER: "", BLUESKY_APP_PASSWORD: "", DISCORD_WEBHOOK_URL: "", RATE_KV: kv };

  await runBot(env, mockResearch, mockGenerate);

  const today = new Date().toISOString().slice(0, 10);
  const stored = JSON.parse(kv.store[`cpu-time:${today}`] ?? "{}");
  assert("ctxなし: 応答が返るまでにshrinkImageのcpu-time KVへ書き込まれている", stored.shrinkImage?.calls === 1);
}

// ---------------------------------------------------------------------------
// runBot - handleResearch 失敗時は handleGenerate を呼ばない
// ---------------------------------------------------------------------------
console.log("\n[runBot: research 失敗時]");
{
  let generateCalled = false;

  const mockResearch = async () => {
    throw new Error("research 失敗テスト");
  };
  const mockGenerate = async () => { generateCalled = true; };

  await runBot(
    { GEMINI_API_KEY: "test-key", DISCORD_WEBHOOK_URL: "" },
    mockResearch,
    mockGenerate
  );

  assert("handleResearch 失敗時は handleGenerate を呼ばない", !generateCalled);
}

// ---------------------------------------------------------------------------
// runBot - Mastodon 同時投稿
// ---------------------------------------------------------------------------
console.log("\n[runBot: Mastodon投稿]");
{
  const MASTO_INSTANCE = "https://mstdn-test.example";

  const mockResearch = async () => ({
    theme: "テスト記念日", description: "テスト説明文", sourceUrl: "https://example.com",
  });
  const mockGenerate = async () => ({
    imageData: btoa("fake-image-data"), mimeType: "image/png", source: "gemini",
  });

  function makeJsonResponse(body, status = 200) {
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => JSON.stringify(body),
    };
  }

  // URL-based fetch router
  function makeBskyMastoFetch({ mastoFail = false, mastoDisabled = false } = {}) {
    const calledUrls = [];
    const mockFetch = async (url) => {
      calledUrls.push(String(url));
      if (url.includes("createSession"))    return makeJsonResponse({ accessJwt: "mock-jwt", did: "mock-did" });
      if (url.includes("uploadBlob"))       return makeJsonResponse({ blob: { $type: "blob", ref: { $link: "r" }, mimeType: "image/png", size: 1 } });
      if (url.includes("createRecord"))     return makeJsonResponse({ uri: "at://mock", cid: "cid" });
      if (!mastoDisabled) {
        if (url.includes("/api/v2/media"))  return mastoFail
          ? makeJsonResponse({ error: "Server Error" }, 500)
          : makeJsonResponse({ id: "media123" });
        if (url.includes("/api/v1/statuses")) return makeJsonResponse({ id: "status456", url: `${MASTO_INSTANCE}/@user/456` });
      }
      // Discord webhook
      return makeJsonResponse({}, 204);
    };
    return { mockFetch, calledUrls };
  }

  // ── Mastodon設定済み: /api/v2/media と /api/v1/statuses が呼ばれる ──
  {
    const { mockFetch, calledUrls } = makeBskyMastoFetch();
    const origFetch = globalThis.fetch;
    globalThis.fetch = mockFetch;
    await runBot(
      {
        GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook",
        BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass",
        MASTODON_INSTANCE_URL: MASTO_INSTANCE, MASTODON_ACCESS_TOKEN: "masto-token",
      },
      mockResearch, mockGenerate
    );
    globalThis.fetch = origFetch;
    const mastoMedia   = calledUrls.some(u => u.includes("/api/v2/media"));
    const mastoStatus  = calledUrls.some(u => u.includes("/api/v1/statuses"));
    assert("Mastodon設定済み: /api/v2/media が呼ばれる",   mastoMedia);
    assert("Mastodon設定済み: /api/v1/statuses が呼ばれる", mastoStatus);
  }

  // ── Mastodon未設定: Mastodon APIが呼ばれない ──
  {
    const { mockFetch, calledUrls } = makeBskyMastoFetch({ mastoDisabled: true });
    const origFetch = globalThis.fetch;
    globalThis.fetch = mockFetch;
    await runBot(
      {
        GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook",
        BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass",
        // MASTODON_INSTANCE_URL と MASTODON_ACCESS_TOKEN を意図的に省略
      },
      mockResearch, mockGenerate
    );
    globalThis.fetch = origFetch;
    const mastoApiCalled = calledUrls.some(u => u.includes("/api/v2/media") || u.includes("/api/v1/statuses"));
    assert("Mastodon未設定: Mastodon APIが呼ばれない", !mastoApiCalled);
  }

  // ── Mastodon失敗でもDiscord通知が送られる ──
  {
    let discordCalled = false;
    const { mockFetch } = makeBskyMastoFetch({ mastoFail: true });
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes("discord")) { discordCalled = true; return makeJsonResponse({}, 204); }
      return mockFetch(url, opts);
    };
    await runBot(
      {
        GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook",
        BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass",
        MASTODON_INSTANCE_URL: MASTO_INSTANCE, MASTODON_ACCESS_TOKEN: "masto-token",
      },
      mockResearch, mockGenerate
    );
    globalThis.fetch = origFetch;
    assert("Mastodon失敗でもDiscord通知が送られる", discordCalled);
  }

  // ── BlueskyとMastodonが並列実行される（allSettledの確認）──
  {
    const startTimes = {};
    const { mockFetch } = makeBskyMastoFetch();
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      const u = String(url);
      if (u.includes("createSession") && !startTimes.bsky) startTimes.bsky = Date.now();
      if (u.includes("/api/v2/media") && !startTimes.masto) startTimes.masto = Date.now();
      return mockFetch(url, opts);
    };
    await runBot(
      {
        GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "",
        BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass",
        MASTODON_INSTANCE_URL: MASTO_INSTANCE, MASTODON_ACCESS_TOKEN: "masto-token",
      },
      mockResearch, mockGenerate
    );
    globalThis.fetch = origFetch;
    // 両方のタイムスタンプが記録されていれば並列実行されている
    assert("BlueskyとMastodonが両方実行された", startTimes.bsky !== undefined && startTimes.masto !== undefined);
    // 並列なので先後差は数ms以内（モックなのでほぼ同時）
    if (startTimes.bsky && startTimes.masto) {
      const diff = Math.abs(startTimes.bsky - startTimes.masto);
      assert(`開始時刻の差が 50ms 以内: ${diff}ms`, diff < 50);
    }
  }

  // ── Discord 2通目: themeEnあり → 常に送信・Mastodonテキスト含む ──
  {
    const discordBodies = [];
    const { mockFetch } = makeBskyMastoFetch();
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes("discord")) {
        discordBodies.push(JSON.parse(opts?.body ?? "{}").content ?? "");
        return makeJsonResponse({}, 204);
      }
      return mockFetch(url, opts);
    };
    await runBot(
      {
        GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook",
        BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass",
        MASTODON_INSTANCE_URL: MASTO_INSTANCE, MASTODON_ACCESS_TOKEN: "masto-token",
      },
      async () => ({ theme: "テスト記念日", description: "説明", themeEn: "Test Day", descriptionEn: "Description" }),
      mockGenerate
    );
    globalThis.fetch = origFetch;
    // 転載用テキストの通は、プロンプトがなければ2通目・あれば3通目（2026-10-27: 3通構成）
    const textsMsg = discordBodies.find(b => b.includes("Bluesky投稿テキスト"));
    assert("themeEnあり: Discord通知が2回以上送られる", discordBodies.length >= 2);
    assert("themeEnあり: 転載用の通にMastodonテキストが含まれる", textsMsg?.includes("Mastodon投稿テキスト"));
    assert("themeEnあり: 転載用の通にMastodon英語ヘッダーが含まれる", textsMsg?.includes("Today is"));
    assert("themeEnあり: 転載用の通にBluesky投稿テキストが含まれる", !!textsMsg);
    // 2026-09追加: Discord通知にBluesky/Mastodonの実投稿URLが記載される（makeBskyMastoFetch()の
    // createRecord→uri:"at://mock"・statuses→url:`${MASTO_INSTANCE}/@user/456`を使って検証）
    assert("1通目にBluesky投稿URLが含まれる", discordBodies[0]?.includes("https://bsky.app/profile/id/post/mock"));
    assert("1通目にMastodon投稿URLが含まれる", discordBodies[0]?.includes(`${MASTO_INSTANCE}/@user/456`));
  }

  // ── Discord 2通目: themeEn未取得 → 常に送信・注記が入る ──
  {
    const discordBodies = [];
    const { mockFetch } = makeBskyMastoFetch();
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes("discord")) {
        discordBodies.push(JSON.parse(opts?.body ?? "{}").content ?? "");
        return makeJsonResponse({}, 204);
      }
      return mockFetch(url, opts);
    };
    await runBot(
      {
        GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook",
        BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass",
        MASTODON_INSTANCE_URL: MASTO_INSTANCE, MASTODON_ACCESS_TOKEN: "masto-token",
      },
      mockResearch,  // themeEn なし
      mockGenerate
    );
    globalThis.fetch = origFetch;
    const textsMsg = discordBodies.find(b => b.includes("Bluesky投稿テキスト"));
    assert("themeEn未取得: Discord通知が2回以上送られる", discordBodies.length >= 2);
    assert("themeEn未取得: 転載用の通に⚠️注記が含まれる", textsMsg?.includes("⚠️"));
    assert("themeEn未取得: 転載用の通にBlueskyとの同一説明が含まれる", textsMsg?.includes("Blueskyと同一"));
  }

  // ── Discord 2通目: Pollinationsプロンプトが2通目に含まれる ──
  {
    const discordBodies = [];
    const { mockFetch } = makeBskyMastoFetch();
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes("discord")) {
        discordBodies.push(JSON.parse(opts?.body ?? "{}").content ?? "");
        return makeJsonResponse({}, 204);
      }
      return mockFetch(url, opts);
    };
    await runBot(
      {
        GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook",
        BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass",
        MASTODON_INSTANCE_URL: MASTO_INSTANCE, MASTODON_ACCESS_TOKEN: "masto-token",
      },
      async () => ({ theme: "テスト記念日", description: "説明", themeEn: "Test Day", descriptionEn: "Description" }),
      async () => ({
        imageData: btoa("fake-image-data"), mimeType: "image/png", source: "gemini",
        prompt: "gemini prompt text",
        pollinationsPrompt: "pollinations prompt text",
      })
    );
    globalThis.fetch = origFetch;
    assert("Pollinationsプロンプト: 2通目に含まれる", discordBodies[1]?.includes("Pollinationsプロンプト"));
    assert("Pollinationsプロンプト: 転載用テキストは3通目", discordBodies[2]?.includes("Bluesky投稿テキスト"));
    assert("Pollinationsプロンプト: 1通目には含まれない", !discordBodies[0]?.includes("Pollinationsプロンプト"));
    assert("Geminiプロンプト: 1通目に含まれる", discordBodies[0]?.includes("Geminiプロンプト"));
  }

  // ── Mastodon URLが https:// なし → Discord mastoLine に ❌ が出る ──
  {
    const discordBodies = [];
    const { mockFetch } = makeBskyMastoFetch();
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes("discord")) {
        discordBodies.push(JSON.parse(opts?.body ?? "{}").content ?? "");
        return makeJsonResponse({}, 204);
      }
      return mockFetch(url, opts);
    };
    await runBot(
      {
        GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook",
        BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass",
        MASTODON_INSTANCE_URL: "mstdn-test.example",  // https:// なし
        MASTODON_ACCESS_TOKEN: "masto-token",
      },
      mockResearch, mockGenerate
    );
    globalThis.fetch = origFetch;
    const allBody = discordBodies.join("\n");
    assert("https://なしURL: Mastodon APIが呼ばれない", !discordBodies[0]?.includes("✅ Mastodon投稿完了"));
    assert("https://なしURL: Discord通知に❌Mastodonエラーが含まれる", allBody.includes("❌") && allBody.includes("Mastodon"));
  }
}

// ---------------------------------------------------------------------------
// runBot: dryRunモード（2026-09追加・Bug#40・/bot/manual-run用）
// ---------------------------------------------------------------------------
console.log("\n[runBot: dryRunモード]");
{
  const MASTO_INSTANCE = "https://mstdn-test.example";

  const mockResearch = async () => ({
    theme: "テスト記念日", description: "テスト説明文", sourceUrl: "https://example.com",
  });
  const mockGenerate = async () => ({
    imageData: btoa("fake-image-data"), mimeType: "image/png", source: "gemini",
  });

  function makeJsonResponse(body, status = 200) {
    return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) };
  }

  function makeBskyMastoFetch() {
    const calledUrls = [];
    const mockFetch = async (url) => {
      calledUrls.push(String(url));
      if (url.includes("createSession"))    return makeJsonResponse({ accessJwt: "mock-jwt", did: "mock-did" });
      if (url.includes("uploadBlob"))       return makeJsonResponse({ blob: { $type: "blob", ref: { $link: "r" }, mimeType: "image/png", size: 1 } });
      if (url.includes("createRecord"))     return makeJsonResponse({ uri: "at://mock", cid: "cid" });
      if (url.includes("/api/v2/media"))    return makeJsonResponse({ id: "media123" });
      if (url.includes("/api/v1/statuses")) return makeJsonResponse({ id: "status456", url: `${MASTO_INSTANCE}/@user/456` });
      return makeJsonResponse({}, 204); // Discord webhook
    };
    return { mockFetch, calledUrls };
  }

  function makeBucketMock() {
    const puts = [];
    return {
      puts,
      async get() { return null; }, // research-pool未使用・findAvailableR2Idはスロット計算のみ
      async put(key, ...rest) { puts.push(key); },
      async head() { return null; },
    };
  }

  // ── 正常系: dryRun=true では Bluesky/Mastodon/R2 いずれも呼ばれない ──
  {
    const { mockFetch, calledUrls } = makeBskyMastoFetch();
    const bucket = makeBucketMock();
    const origFetch = globalThis.fetch;
    globalThis.fetch = mockFetch;
    const result = await runBot(
      {
        GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook",
        BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass",
        MASTODON_INSTANCE_URL: MASTO_INSTANCE, MASTODON_ACCESS_TOKEN: "masto-token",
        IMAGE_BUCKET: bucket,
      },
      mockResearch, mockGenerate, null, { dryRun: true }
    );
    globalThis.fetch = origFetch;

    assert("dryRun: Bluesky createSession が呼ばれない", !calledUrls.some(u => u.includes("createSession")));
    assert("dryRun: Bluesky uploadBlob が呼ばれない",   !calledUrls.some(u => u.includes("uploadBlob")));
    assert("dryRun: Bluesky createRecord が呼ばれない", !calledUrls.some(u => u.includes("createRecord")));
    assert("dryRun: Mastodon /api/v2/media が呼ばれない",    !calledUrls.some(u => u.includes("/api/v2/media")));
    assert("dryRun: Mastodon /api/v1/statuses が呼ばれない", !calledUrls.some(u => u.includes("/api/v1/statuses")));
    assert("dryRun: R2 put が呼ばれない（保存スキップ）", bucket.puts.length === 0);
    assert("dryRun: 戻り値 dryRun:true", result?.dryRun === true);
  }

  // ── 正常系: dryRun=true でも research/generate（Gemini呼び出し相当）は実行される ──
  {
    let researchCalled = false, generateCalled = false;
    const research = async () => { researchCalled = true; return { theme: "テスト", description: "", sourceUrl: "" }; };
    const generate = async () => { generateCalled = true; return { imageData: btoa("x"), mimeType: "image/png", source: "gemini" }; };
    const { mockFetch } = makeBskyMastoFetch();
    const origFetch = globalThis.fetch;
    globalThis.fetch = mockFetch;
    await runBot(
      { GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "" },
      research, generate, null, { dryRun: true }
    );
    globalThis.fetch = origFetch;
    assert("dryRun: handleResearch は実行される", researchCalled);
    assert("dryRun: handleGenerate は実行される", generateCalled);
  }

  // ── 正常系: dryRun=true の Discord通知にテスト実行マーカーと投稿予定テキストが含まれる ──
  {
    const discordBodies = [];
    const { mockFetch } = makeBskyMastoFetch();
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes("discord")) {
        discordBodies.push(JSON.parse(opts?.body ?? "{}").content ?? "");
        return makeJsonResponse({}, 204);
      }
      return mockFetch(url, opts);
    };
    await runBot(
      {
        GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook",
        BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass",
      },
      mockResearch, mockGenerate, null, { dryRun: true }
    );
    globalThis.fetch = origFetch;
    const allBody = discordBodies.join("\n");
    assert("dryRun: Discord通知にテスト実行マーカーが含まれる", allBody.includes("🧪") && allBody.includes("テスト実行"));
    assert("dryRun: Discord通知に投稿予定のBlueskyテキストが含まれる", allBody.includes("テスト記念日"));
    assert("dryRun: Discord通知に✅/❌の投稿成否表示が出ない", !allBody.includes("✅ Bluesky投稿完了") && !allBody.includes("❌ Bluesky投稿失敗"));
  }

  // ── 境界値: dryRun省略時は従来通り実投稿を試みる（後方互換） ──
  {
    const { mockFetch, calledUrls } = makeBskyMastoFetch();
    const bucket = makeBucketMock();
    const origFetch = globalThis.fetch;
    globalThis.fetch = mockFetch;
    const result = await runBot(
      {
        GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook",
        BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass",
        IMAGE_BUCKET: bucket,
      },
      mockResearch, mockGenerate
      // deps省略
    );
    globalThis.fetch = origFetch;
    assert("dryRun省略時: Bluesky createRecord が呼ばれる（本番同様）", calledUrls.some(u => u.includes("createRecord")));
    assert("dryRun省略時: R2 put が呼ばれる（本番同様）", bucket.puts.length > 0);
    assert("dryRun省略時: 戻り値 dryRun:false", result?.dryRun === false);
  }

  // ── エラー系: dryRun=true でもGemini生成自体が失敗すればDiscordにエラー通知される ──
  {
    const discordBodies = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes("discord")) {
        discordBodies.push(JSON.parse(opts?.body ?? "{}").content ?? "");
        return makeJsonResponse({}, 204);
      }
      return makeJsonResponse({}, 204);
    };
    await runBot(
      { GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook" },
      async () => { throw new Error("research 失敗テスト"); },
      async () => ({}),
      null, { dryRun: true }
    );
    globalThis.fetch = origFetch;
    assert("dryRun: research失敗時もDiscordにエラー通知される", discordBodies.some(b => b.includes("エラー")));
  }
}

// ---------------------------------------------------------------------------
// notifyDiscord - DISCORD_WEBHOOK_URL が空でもクラッシュしない
// ---------------------------------------------------------------------------
console.log("\n[notifyDiscord]");
{
  let threw = false;
  try {
    await notifyDiscord("", "テストメッセージ");
  } catch {
    threw = true;
  }
  assert("DISCORD_WEBHOOK_URL 空でもクラッシュしない", !threw);
}

// ---------------------------------------------------------------------------
// shrinkImageIfNeeded
// ---------------------------------------------------------------------------
console.log("\n[shrinkImageIfNeeded]");

/**
 * テスト用: base64文字列をデコードしたときにbyteCountバイトになるbase64を生成。
 * Node.js の Buffer を使用（テスト環境専用）。
 */
function makeBase64(byteCount) {
  return Buffer.alloc(byteCount).toString("base64");
}

/**
 * テスト用: fetchのモック。pollinationsへのリクエストに対して
 * fakeBytes の ArrayBuffer を返す偽レスポンスを返す。
 */
function mockFetch(fakeBytes) {
  return async (url) => {
    if (!url.includes("pollinations.ai")) throw new Error(`想定外のfetch: ${url}`);
    return {
      ok:           true,
      arrayBuffer:  async () => fakeBytes.buffer,
      headers:      { get: (h) => h === "Content-Type" ? "image/jpeg" : null },
    };
  };
}

/**
 * テスト用: PhotonImageのモック。
 * quality=70 → jpeg70Bytes、quality=40 → jpeg40Bytes を返すインスタンスを生成する。
 */
function mockPhotonImage(jpeg70Bytes, jpeg40Bytes) {
  return {
    new_from_byteslice: () => ({
      get_bytes_jpeg: (quality) => quality === 70 ? jpeg70Bytes : jpeg40Bytes,
      free:           () => {},
    }),
  };
}

{
  // ── サイズ内の画像はそのまま返る ──────────────────────────────────────
  _setPhotonForTest(null); // Photonを未初期化状態に戻す
  const imageData = makeBase64(100); // 100バイト（上限976KBよりはるかに小）
  const result    = await shrinkImageIfNeeded(imageData, "image/png", "テーマ", "説明");
  assert("上限内の画像: imageDataが変わらない",   result.imageData === imageData);
  assert("上限内の画像: mimeTypeが変わらない",    result.mimeType  === "image/png");
}

{
  // ── Photon quality=70 で圧縮成功 ─────────────────────────────────────
  const jpeg70 = new Uint8Array(100_000); // 100KB（上限内）
  _setPhotonForTest(mockPhotonImage(jpeg70, null));
  const result = await shrinkImageIfNeeded(
    makeBase64(BLUESKY_MAX_IMAGE_BYTES + 1), "image/png", "テーマ", "説明"
  );
  assert("quality=70成功: mimeTypeがimage/jpeg", result.mimeType === "image/jpeg");
  assert("quality=70成功: 上限以内のサイズ",
    Buffer.from(result.imageData, "base64").length <= BLUESKY_MAX_IMAGE_BYTES);
}

{
  // ── quality=70が大きすぎて quality=40 で成功 ──────────────────────────
  const jpeg70 = new Uint8Array(BLUESKY_MAX_IMAGE_BYTES + 1); // 上限超過
  const jpeg40 = new Uint8Array(100_000);                      // 100KB（上限内）
  _setPhotonForTest(mockPhotonImage(jpeg70, jpeg40));
  const result = await shrinkImageIfNeeded(
    makeBase64(BLUESKY_MAX_IMAGE_BYTES + 1), "image/png", "テーマ", "説明"
  );
  assert("quality=40成功: mimeTypeがimage/jpeg", result.mimeType === "image/jpeg");
  assert("quality=40成功: 上限以内のサイズ",
    Buffer.from(result.imageData, "base64").length <= BLUESKY_MAX_IMAGE_BYTES);
}

{
  // ── quality=40も超過 → Pollinationsフォールバック ─────────────────────
  const tooBig  = new Uint8Array(BLUESKY_MAX_IMAGE_BYTES + 1); // 両qualityとも超過
  const pollImg = new Uint8Array([0xff, 0xd8, 0xff]); // 3バイトの偽jpeg
  _setPhotonForTest(mockPhotonImage(tooBig, tooBig));
  const origFetch    = globalThis.fetch;
  globalThis.fetch   = mockFetch(pollImg);
  const result       = await shrinkImageIfNeeded(
    makeBase64(BLUESKY_MAX_IMAGE_BYTES + 1), "image/png", "テーマ", "説明"
  );
  globalThis.fetch   = origFetch;
  _setPhotonForTest(null);
  assert("quality=40超過: Pollinationsフォールバックが呼ばれる", result.mimeType === "image/jpeg");
  assert("quality=40超過: Pollinationsの画像データが返る",
    Buffer.from(result.imageData, "base64").length === pollImg.length);
}

{
  // ── Photon例外 → Pollinationsフォールバック ───────────────────────────
  const throwingPhoton = {
    new_from_byteslice: () => { throw new Error("WASMクラッシュ"); },
  };
  const pollImg = new Uint8Array([0xff, 0xd8, 0xff]);
  _setPhotonForTest(throwingPhoton);
  const origFetch    = globalThis.fetch;
  globalThis.fetch   = mockFetch(pollImg);
  const result       = await shrinkImageIfNeeded(
    makeBase64(BLUESKY_MAX_IMAGE_BYTES + 1), "image/png", "テーマ", "説明"
  );
  globalThis.fetch   = origFetch;
  _setPhotonForTest(null);
  assert("Photon例外: Pollinationsフォールバックが呼ばれる", result.mimeType === "image/jpeg");
  assert("Photon例外: Pollinationsの画像データが返る",
    Buffer.from(result.imageData, "base64").length === pollImg.length);
}

// ---------------------------------------------------------------------------
// createSuzuriProducts
// ---------------------------------------------------------------------------
console.log("\n[createSuzuriProducts]");

const _origFetch = globalThis.fetch;

function makeSuzuriFetch(itemsBody, materialsBody, { itemsOk = true, materialsOk = true } = {}) {
  return async (url, opts) => {
    const method = opts?.method ?? "GET";
    if (url.includes("/items") && method === "GET") {
      const body = JSON.stringify(itemsBody);
      return { ok: itemsOk, status: itemsOk ? 200 : 503, text: async () => body, json: async () => itemsBody };
    }
    if (url.includes("/materials") && method === "POST") {
      const body = JSON.stringify(materialsBody);
      return { ok: materialsOk, status: materialsOk ? 200 : 400, text: async () => body, json: async () => materialsBody };
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  };
}

const MOCK_ITEMS_ALL_OK = {
  items: Object.values(SUZURI_ITEM_IDS).map(id => ({ id, available: true })),
};

function makeMaterialsRes(overrideNames = {}) {
  // overrideNames: { slug: "APIが返すname文字列" } でname表記ゆれを再現
  const defaultNames = {
    "t-shirt": "t-shirt", "sticker": "sticker",
    "can-badge": "can-badge", "acrylic-keychain": "acrylic-keychain",
  };
  const names = { ...defaultNames, ...overrideNames };
  return {
    material: { id: 999 },
    products: Object.entries(SUZURI_ITEM_IDS).map(([slug, id]) => ({
      item:              { id, name: names[slug] ?? slug },
      sampleUrl:         `https://suzuri.jp/${slug}`,
      pngSampleImageUrl: `https://example.com/${slug}.png`,
    })),
  };
}

const ENV = { SUZURI_API_KEY: "test-key" };

{
  // 正常系: 全4商品がavailable:trueで返る
  globalThis.fetch = makeSuzuriFetch(MOCK_ITEMS_ALL_OK, makeMaterialsRes());
  const result = await createSuzuriProducts("data:image/jpeg;base64,abc", "テスト", ENV);
  globalThis.fetch = _origFetch;
  assert("正常系: materialIdが返る", result.materialId === 999);
  assert("正常系: 全4商品が返る", result.products.length === 4);
  assert("正常系: 全商品がavailable:true",
    result.products.every(p => p.available === true));
  assert("正常系: t-shirtのsampleUrlが設定される",
    result.products.find(p => p.slug === "t-shirt")?.sampleUrl === "https://suzuri.jp/t-shirt");
  assert("正常系: t-shirtのpreviewImageUrlが設定される",
    result.products.find(p => p.slug === "t-shirt")?.previewImageUrl === "https://example.com/t-shirt.png");
  assert("正常系: can-badgeのpreviewImageUrlが設定される",
    result.products.find(p => p.slug === "can-badge")?.previewImageUrl === "https://example.com/can-badge.png");
}

{
  // 【回帰テスト】item.nameが予期しない表記でもitemIdで正しくマッチする
  // 旧コード（name文字列照合）ではすべてavailable:falseになっていたバグの再発防止
  const nonStandardNames = {
    "t-shirt":          "StandardTshirt",   // ハイフンなし・CamelCase
    "sticker":          "Sticker",          // 先頭大文字
    "can-badge":        "CanBadge",         // ハイフンなし
    "acrylic-keychain": "AcrylicKeychain",  // ハイフンなし
  };
  globalThis.fetch = makeSuzuriFetch(MOCK_ITEMS_ALL_OK, makeMaterialsRes(nonStandardNames));
  const result = await createSuzuriProducts("data:image/jpeg;base64,abc", "テスト", ENV);
  globalThis.fetch = _origFetch;
  const allAvailable = result.products.every(p => p.available === true);
  assert("【回帰】item.name表記ゆれ時も全商品available:true（itemIdで照合）", allAvailable);
  assert("【回帰】item.name='StandardTshirt'でt-shirtが正しくマッチ",
    result.products.find(p => p.slug === "t-shirt")?.available === true);
}

{
  // fail-open: GET /api/v1/items が503でも POST /materials が実行される
  globalThis.fetch = makeSuzuriFetch({}, makeMaterialsRes(), { itemsOk: false });
  let threw = false;
  let result;
  try {
    result = await createSuzuriProducts("data:image/jpeg;base64,abc", "テスト", ENV);
  } catch {
    threw = true;
  }
  globalThis.fetch = _origFetch;
  assert("fail-open: /items失敗でもcreateSuzuriProductsが成功する", !threw);
  assert("fail-open: /items失敗時も全商品available:true（全件対象でmaterials呼び出し）",
    result?.products.every(p => p.available === true));
}

{
  // materialsレスポンスに含まれないslugはavailable:false
  const partialMaterialsRes = {
    material: { id: 777 },
    products: [
      // t-shirtのみ返す（他3つは在庫切れ等でSUZURI側が省略した想定）
      { item: { id: 1, name: "t-shirt" }, sampleUrl: "https://suzuri.jp/t-shirt", pngSampleImageUrl: "" },
    ],
  };
  globalThis.fetch = makeSuzuriFetch(MOCK_ITEMS_ALL_OK, partialMaterialsRes);
  const result = await createSuzuriProducts("data:image/jpeg;base64,abc", "テスト", ENV);
  globalThis.fetch = _origFetch;
  assert("部分レスポンス: t-shirtのみavailable:true",
    result.products.find(p => p.slug === "t-shirt")?.available === true);
  assert("部分レスポンス: stickerはavailable:false",
    result.products.find(p => p.slug === "sticker")?.available === false);
  assert("部分レスポンス: 4件すべて返る", result.products.length === 4);
}

// ---------------------------------------------------------------------------
// 【回帰】createSuzuriProducts: /materials が502平文レスポンスを返す場合
// ---------------------------------------------------------------------------
console.log("\n[【回帰】createSuzuriProducts: /materials 502平文レスポンス]");
{
  globalThis.fetch = async (url, opts) => {
    const method = opts?.method ?? "GET";
    if (url.includes("/items") && method === "GET") {
      return { ok: true, status: 200, json: async () => MOCK_ITEMS_ALL_OK };
    }
    // /materials が 502 + 平文ボディを返す
    return {
      ok: false,
      status: 502,
      text: async () => "error code: 502",
      json: async () => { throw new SyntaxError(`Unexpected token 'e', "error code: 502" is not valid JSON`); },
    };
  };
  let threw = false;
  let caughtError;
  try {
    await createSuzuriProducts("data:image/jpeg;base64,abc", "テスト", ENV);
  } catch (e) {
    threw = true;
    caughtError = e;
  }
  globalThis.fetch = _origFetch;
  assert("502平文レスポンス: エラーが発生する", threw);
  assert("502平文レスポンス: SyntaxErrorが伝播しない",
    !(caughtError?.message ?? "").includes("Unexpected token"));
  assert("502平文レスポンス: ステータスコードがメッセージに含まれる",
    (caughtError?.message ?? "").includes("502"));
}

// ---------------------------------------------------------------------------
// createSuzuriProducts: slugFilter
// ---------------------------------------------------------------------------
console.log("\n[createSuzuriProducts: slugFilter]");

{
  // slugFilter 指定時は指定スラッグのみ POST /materials に送る
  let capturedSlugs;
  const captureFetch2 = async (url, opts) => {
    const method = opts?.method ?? "GET";
    if (url.includes("/items") && method === "GET") {
      return { ok: true, status: 200, json: async () => MOCK_ITEMS_ALL_OK };
    }
    if (url.includes("/materials") && method === "POST") {
      const body = JSON.parse(opts.body);
      capturedSlugs = body.products.map(p => p.itemId);
      const filteredProducts = makeMaterialsRes().products.filter(p =>
        body.products.some(pp => pp.itemId === p.item.id)
      );
      const resBody = { material: { id: 111 }, products: filteredProducts };
      return { ok: true, status: 200, text: async () => JSON.stringify(resBody), json: async () => resBody };
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  };

  globalThis.fetch = captureFetch2;
  const result = await createSuzuriProducts("data:image/jpeg;base64,abc", "テスト", ENV, ["t-shirt", "sticker"]);
  globalThis.fetch = _origFetch;

  assert("slugFilter: POST /materials に t-shirt(1) と sticker(11) のみ送る",
    capturedSlugs?.length === 2 &&
    capturedSlugs.includes(SUZURI_ITEM_IDS["t-shirt"]) &&
    capturedSlugs.includes(SUZURI_ITEM_IDS["sticker"]));
  assert("slugFilter: can-badge は POST に含まれない",
    !capturedSlugs?.includes(SUZURI_ITEM_IDS["can-badge"]));
  assert("slugFilter: 結果は指定した2商品のみ返る", result.products.length === 2);
  assert("slugFilter: t-shirt が available:true", result.products.find(p => p.slug === "t-shirt")?.available === true);
  assert("slugFilter: sticker が available:true", result.products.find(p => p.slug === "sticker")?.available === true);
}

{
  // slugFilter=null（未指定）時は従来通り全4商品
  globalThis.fetch = makeSuzuriFetch(MOCK_ITEMS_ALL_OK, makeMaterialsRes());
  const result = await createSuzuriProducts("data:image/jpeg;base64,abc", "テスト", ENV, null);
  globalThis.fetch = _origFetch;
  assert("slugFilter=null: 全4商品が返る", result.products.length === 4);
}

{
  // center グループ（can-badge, acrylic-keychain）のみ
  let capturedIds;
  const captureFetch3 = async (url, opts) => {
    const method = opts?.method ?? "GET";
    if (url.includes("/items") && method === "GET") {
      return { ok: true, status: 200, json: async () => MOCK_ITEMS_ALL_OK };
    }
    if (url.includes("/materials") && method === "POST") {
      const body = JSON.parse(opts.body);
      capturedIds = body.products.map(p => p.itemId);
      const filteredProducts = makeMaterialsRes().products.filter(p =>
        body.products.some(pp => pp.itemId === p.item.id)
      );
      const resBody = { material: { id: 222 }, products: filteredProducts };
      return { ok: true, status: 200, text: async () => JSON.stringify(resBody), json: async () => resBody };
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  };
  globalThis.fetch = captureFetch3;
  const result = await createSuzuriProducts("data:image/jpeg;base64,abc", "テスト", ENV, ["can-badge", "acrylic-keychain"]);
  globalThis.fetch = _origFetch;

  assert("centerグループ: POST に can-badge(17) と acrylic-keychain(147) のみ含む",
    capturedIds?.length === 2 &&
    capturedIds.includes(SUZURI_ITEM_IDS["can-badge"]) &&
    capturedIds.includes(SUZURI_ITEM_IDS["acrylic-keychain"]));
  assert("centerグループ: 結果は2商品のみ返る", result.products.length === 2);
}

// ---------------------------------------------------------------------------
// SUZURI_TORIBUN（価格計算）
// ---------------------------------------------------------------------------
console.log("\n[SUZURI_TORIBUN]");

{
  // ベース価格 × 30% 切り捨てが正しいこと（2026-04 GET /api/v1/items exemplaryバリアントで確認）
  assert("t-shirt: Math.floor(2200 × 0.30) = 660",         SUZURI_TORIBUN["t-shirt"]         === 660);
  assert("sticker: Math.floor(466 × 0.30) = 139",          SUZURI_TORIBUN["sticker"]          === 139);
  assert("can-badge: Math.floor(720 × 0.30) = 216",        SUZURI_TORIBUN["can-badge"]        === 216);
  assert("acrylic-keychain: Math.floor(1009 × 0.30) = 302", SUZURI_TORIBUN["acrylic-keychain"] === 302);
  // 全商品に正の取り分が設定されている
  const allPositive = Object.values(SUZURI_TORIBUN).every(v => v > 0);
  assert("全商品のトリブンが 0 より大きい", allPositive);
  // SUZURIの上限（5000円）を超えていない
  const withinLimit = Object.values(SUZURI_TORIBUN).every(v => v <= 5000);
  assert("全商品のトリブンが上限 5000 円以内", withinLimit);
  // SUZURI_ITEM_IDS の全スラッグに対応するトリブンが存在する
  const allSlugsHavePrice = Object.keys(SUZURI_ITEM_IDS).every(slug => slug in SUZURI_TORIBUN);
  assert("全スラッグに対応するトリブンが定義されている", allSlugsHavePrice);
}

// ---------------------------------------------------------------------------
// createSuzuriProducts: price フィールド検証
// ---------------------------------------------------------------------------
console.log("\n[createSuzuriProducts: トリブン価格]");

{
  // POST /materials リクエストに各商品の price が含まれること
  let capturedBody;
  const captureFetch = async (url, opts) => {
    const method = opts?.method ?? "GET";
    if (url.includes("/items") && method === "GET") {
      return { ok: true, status: 200, json: async () => MOCK_ITEMS_ALL_OK };
    }
    if (url.includes("/materials") && method === "POST") {
      capturedBody = JSON.parse(opts.body);
      const resBody = makeMaterialsRes();
      return { ok: true, status: 200, text: async () => JSON.stringify(resBody), json: async () => resBody };
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  };
  globalThis.fetch = captureFetch;
  await createSuzuriProducts("data:image/jpeg;base64,abc", "テスト", ENV);
  globalThis.fetch = _origFetch;

  assert("POST /materials に products が含まれる", Array.isArray(capturedBody?.products));
  const tshirt = capturedBody?.products?.find(p => p.itemId === SUZURI_ITEM_IDS["t-shirt"]);
  const sticker = capturedBody?.products?.find(p => p.itemId === SUZURI_ITEM_IDS["sticker"]);
  assert("t-shirt の price が SUZURI_TORIBUN と一致（660円）",
    tshirt?.price === SUZURI_TORIBUN["t-shirt"]);
  assert("sticker の price が SUZURI_TORIBUN と一致（139円）",
    sticker?.price === SUZURI_TORIBUN["sticker"]);
  const allHavePrice = capturedBody?.products?.every(p => typeof p.price === "number" && p.price > 0);
  assert("全商品に正の price が設定されている", allHavePrice);
}

// ---------------------------------------------------------------------------
// parseExpiryDate（scripts/audit-suzuri-materials.mjs）
// ---------------------------------------------------------------------------
console.log("\n[parseExpiryDate]");

{
  // 正常系: 期限表記が今日より過去 → 期限切れと判定できる日付を返す
  const now = new Date("2026-06-19T00:00:00.000Z");
  const expiry = parseExpiryDate("6月1日の「テスト記念日」をテーマにしました。\n【期間限定！】6月5日（日本時間）までの販売🐱", now);
  assert("parseExpiryDate: 正常系で期限日のDateを返す", expiry instanceof Date);
  assert("parseExpiryDate: 月日が正しく抽出される", expiry?.getUTCMonth() === 5 && expiry?.getUTCDate() === 5);
  assert("parseExpiryDate: 年は現在年が採用される", expiry?.getUTCFullYear() === 2026);
}

{
  // 境界値: 素朴な今年解釈が90日超未来になる場合は前年と判断する
  // （例: 12月期限の表記を翌年6月の棚卸しで読むと素朴解釈は半年後になるため前年と判断する）
  const now = new Date("2026-06-19T00:00:00.000Z");
  const farFuture = new Date(now.getTime() + 100 * 24 * 60 * 60 * 1000);
  const desc = `【期間限定！】${farFuture.getUTCMonth() + 1}月${farFuture.getUTCDate()}日（日本時間）までの販売🐱`;
  const expiry = parseExpiryDate(desc, now);
  assert("parseExpiryDate: 100日後相当の素朴解釈は前年と判断される", expiry?.getUTCFullYear() === now.getUTCFullYear() - 1);
}

{
  // 境界値: 90日以内の未来は今年のまま判定する
  const now = new Date("2026-06-19T00:00:00.000Z");
  const nearFuture = new Date(now.getTime() + 80 * 24 * 60 * 60 * 1000);
  const desc = `【期間限定！】${nearFuture.getUTCMonth() + 1}月${nearFuture.getUTCDate()}日（日本時間）までの販売🐱`;
  const expiry = parseExpiryDate(desc, now);
  assert("parseExpiryDate: 80日以内の未来は今年のまま判定する", expiry?.getUTCFullYear() === now.getUTCFullYear());
}

{
  // エラー系: 期限表記が見つからない場合はnull
  assert("parseExpiryDate: 期限表記がない場合はnull", parseExpiryDate("普通の説明文です", new Date()) === null);
  assert("parseExpiryDate: descriptionが空文字の場合はnull", parseExpiryDate("", new Date()) === null);
  assert("parseExpiryDate: descriptionがnullの場合はnull", parseExpiryDate(null, new Date()) === null);
}

// ---------------------------------------------------------------------------
// parseSinceMs / buildQueryBody / parseArgs（scripts/query-worker-logs.mjs）
// ---------------------------------------------------------------------------
console.log("\n[parseSinceMs]");

{
  // 正常系: 分・時・日それぞれの単位を変換できる
  assert("parseSinceMs: 30m → 1,800,000ms", parseSinceMs("30m") === 30 * 60 * 1000);
  assert("parseSinceMs: 6h → 21,600,000ms", parseSinceMs("6h") === 6 * 60 * 60 * 1000);
  assert("parseSinceMs: 2d → 172,800,000ms", parseSinceMs("2d") === 2 * 24 * 60 * 60 * 1000);
}

{
  // 境界値: 1単位でも変換できる
  assert("parseSinceMs: 1m → 60,000ms", parseSinceMs("1m") === 60_000);
}

{
  // エラー系: 不正な形式・未対応の単位・空文字はthrow
  let threw = false;
  try { parseSinceMs("abc"); } catch { threw = true; }
  assert("parseSinceMs: 数値でない文字列はthrow", threw);

  threw = false;
  try { parseSinceMs("6w"); } catch { threw = true; }
  assert("parseSinceMs: 未対応の単位（週）はthrow", threw);

  threw = false;
  try { parseSinceMs(""); } catch { threw = true; }
  assert("parseSinceMs: 空文字はthrow", threw);

  threw = false;
  try { parseSinceMs(undefined); } catch { threw = true; }
  assert("parseSinceMs: undefinedはthrow", threw);
}

console.log("\n[buildQueryBody]");

{
  // 正常系: grep指定時は$metadata.serviceと$metadata.messageの2フィルターになる
  const body = buildQueryBody("anniversary-cat-worker", "fal", 6 * 60 * 60 * 1000, 200, 1_000_000);
  assert("buildQueryBody: timeframe.to が nowMs と一致する", body.timeframe.to === 1_000_000);
  assert("buildQueryBody: timeframe.from が nowMs - sinceMs と一致する", body.timeframe.from === 1_000_000 - 6 * 60 * 60 * 1000);
  assert("buildQueryBody: view は events", body.view === "events");
  assert("buildQueryBody: limit が反映される", body.limit === 200);
  assert("buildQueryBody: serviceフィルターが含まれる",
    body.parameters.filters.some((f) => f.key === "$metadata.service" && f.value === "anniversary-cat-worker"));
  assert("buildQueryBody: grep指定時はmessageフィルターが追加される",
    body.parameters.filters.some((f) => f.key === "$metadata.message" && f.operation === "includes" && f.value === "fal"));
  assert("buildQueryBody: フィルターは2件", body.parameters.filters.length === 2);
}

{
  // 境界値: grepがnullの場合はserviceフィルターのみ
  const body = buildQueryBody("anniversary-cat-worker", null, 60_000, 50, 1_000_000);
  assert("buildQueryBody: grep未指定時はフィルターが1件", body.parameters.filters.length === 1);
}

{
  // 正常系: requestId指定時はrequestIdフィルターがeqで追加される
  const body = buildQueryBody("anniversary-cat-worker", null, 60_000, 50, 1_000_000, "9f2cd1a2088fa79b69202ac5c3d2e940");
  assert("buildQueryBody: requestId指定時はフィルターが2件", body.parameters.filters.length === 2);
  assert("buildQueryBody: requestIdフィルターがeqで追加される",
    body.parameters.filters.some((f) => f.key === "$metadata.requestId" && f.operation === "eq" && f.value === "9f2cd1a2088fa79b69202ac5c3d2e940"));
}

{
  // 正常系: grepとrequestId併用時は3フィルター（AND条件）
  const body = buildQueryBody("anniversary-cat-worker", "fal", 60_000, 50, 1_000_000, "9f2cd1a2088fa79b69202ac5c3d2e940");
  assert("buildQueryBody: grep+requestId併用時はフィルターが3件", body.parameters.filters.length === 3);
  assert("buildQueryBody: filterCombinationはand", body.parameters.filterCombination === "and");
}

{
  // 境界値: requestIdがnullの場合はrequestIdフィルターが追加されない
  const body = buildQueryBody("anniversary-cat-worker", null, 60_000, 50, 1_000_000, null);
  assert("buildQueryBody: requestId未指定時はフィルターが1件", body.parameters.filters.length === 1);
}

console.log("\n[parseArgs (query-worker-logs)]");

{
  // 正常系: 全オプション指定
  const args = parseQueryLogArgs(["--grep", "fal", "--since", "6h", "--limit", "50", "--service", "test-worker", "--request-id", "abc123"]);
  assert("parseArgs: grep が反映される", args.grep === "fal");
  assert("parseArgs: since が反映される", args.since === "6h");
  assert("parseArgs: limit が反映される", args.limit === 50);
  assert("parseArgs: service が反映される", args.service === "test-worker");
  assert("parseArgs: request-id が反映される", args.requestId === "abc123");
}

{
  // 境界値: 未指定時はデフォルト値
  const args = parseQueryLogArgs([]);
  assert("parseArgs: grep のデフォルトは null", args.grep === null);
  assert("parseArgs: since のデフォルトは 3h", args.since === "3h");
  assert("parseArgs: limit のデフォルトは 200", args.limit === 200);
  assert("parseArgs: service のデフォルトは anniversary-cat-worker", args.service === "anniversary-cat-worker");
  assert("parseArgs: requestId のデフォルトは null", args.requestId === null);
}

// ---------------------------------------------------------------------------
// _detectCropBox（worker/image-utils.js）
// ---------------------------------------------------------------------------
console.log("\n[_detectCropBox]");

/**
 * 白背景（255,255,255,255）に、中央に幅marginRatio分の余白を空けて
 * 単色の「被写体」を配置したRGBAピクセル配列を作るテストヘルパー。
 * 上下左右で異なる余白にしたい場合は margins={top,bottom,left,right} を渡す。
 */
function makeTestImage(width, height, margins) {
  const { top, bottom, left, right } = margins;
  const t = Math.round(height * top);
  const b = height - 1 - Math.round(height * bottom);
  const l = Math.round(width * left);
  const r = width - 1 - Math.round(width * right);
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const inSubject = x >= l && x <= r && y >= t && y <= b;
      pixels[i]     = inSubject ? 0 : 255;
      pixels[i + 1] = inSubject ? 0 : 255;
      pixels[i + 2] = inSubject ? 0 : 255;
      pixels[i + 3] = 255;
    }
  }
  return pixels;
}

{
  // 正常系: 全辺15%の余白 → デフォルト閾値（min3%/max20%）の範囲内なのでトリミングボックスを返す
  const pixels = makeTestImage(64, 64, { top: 0.15, bottom: 0.15, left: 0.15, right: 0.15 });
  const box = _detectCropBox(pixels, 64, 64);
  assert("_detectCropBox: 15%余白でボックスを返す", box !== null);
  assert("_detectCropBox: x1が0より大きくpaddingRatio分マージンより内側", box.x1 > 0 && box.x1 < 0.15);
  assert("_detectCropBox: x2が1より小さい", box.x2 < 1 && box.x2 > 0.85);
  assert("_detectCropBox: y1/y2も同様に対称", Math.abs(box.y1 - box.x1) < 0.001 && Math.abs(box.y2 - box.x2) < 0.001);
}

{
  // 正常系: 上下左右で余白が異なる場合、辺ごとに独立して検出される
  const pixels = makeTestImage(64, 64, { top: 0.3, bottom: 0.05, left: 0.15, right: 0.15 });
  const box = _detectCropBox(pixels, 64, 64);
  assert("_detectCropBox: 上の余白が大きい方がx1相当のy1も大きい", box !== null && box.y1 > box.x1);
}

{
  // 境界値: 余白がminMarginRatio(3%)未満なら全辺そろっていてもnull（トリミング不要）
  const pixels = makeTestImage(64, 64, { top: 0.01, bottom: 0.01, left: 0.01, right: 0.01 });
  const box = _detectCropBox(pixels, 64, 64);
  assert("_detectCropBox: 余白1%（閾値未満）はnull", box === null);
}

{
  // 境界値: 余白がmaxMarginRatio(20%)を超える場合は20%にキャップされる
  const pixels = makeTestImage(64, 64, { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 });
  const box = _detectCropBox(pixels, 64, 64);
  assert("_detectCropBox: 40%余白は20%上限でキャップされる", box !== null && box.x1 <= 0.2 && box.x1 > 0.15);
}

{
  // エラー系: 全面白（被写体なし）はnull
  const pixels = new Uint8Array(64 * 64 * 4).fill(255);
  const box = _detectCropBox(pixels, 64, 64);
  assert("_detectCropBox: 全面白はnull", box === null);
}

{
  // エラー系: 全面被写体（余白なし）はnull
  const pixels = new Uint8Array(64 * 64 * 4).fill(0);
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255; // alpha
  const box = _detectCropBox(pixels, 64, 64);
  assert("_detectCropBox: 全面被写体（余白ゼロ）はnull", box === null);
}

/**
 * 単色の背景（bg=[r,g,b]）に、上下左右margins分の余白を空けて黒い被写体を置く。
 * noise>0なら背景の各ピクセルに決定的な±noiseのむら（紙の質感の代わり）を足す。
 */
function makeColoredBgImage(width, height, margins, bg, noise = 0) {
  const { top, bottom, left, right } = margins;
  const t = Math.round(height * top);
  const b = height - 1 - Math.round(height * bottom);
  const l = Math.round(width * left);
  const r = width - 1 - Math.round(width * right);
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const inSubject = x >= l && x <= r && y >= t && y <= b;
      const d = noise ? (((x * 7 + y * 13) % (2 * noise + 1)) - noise) : 0;
      for (let k = 0; k < 3; k++) {
        pixels[i + k] = inSubject ? 0 : Math.max(0, Math.min(255, bg[k] + d));
      }
      pixels[i + 3] = 255;
    }
  }
  return pixels;
}

{
  // Bug#55: 2027-01-01の投稿と同じクリーム色の背景（約250,249,241・青が245未満）でも余白を検出する
  const pixels = makeColoredBgImage(64, 64, { top: 0.17, bottom: 0.19, left: 0.16, right: 0.16 }, [250, 249, 241]);
  const bg = _estimateBackgroundColor(pixels, 64, 64);
  assert("Bug#55: クリーム色の背景色を四辺から推定する", bg !== null && bg[0] === 250 && bg[1] === 249 && bg[2] === 241);
  const box = _detectCropBox(pixels, 64, 64);
  assert("Bug#55: クリーム色の背景でもボックスを返す", box !== null);
  assert("Bug#55: クリーム色の背景で左右の余白を切る", box.x1 > 0.1 && box.x2 < 0.9);
  assert("Bug#55: クリーム色の背景で上下の余白を切る", box.y1 > 0.1 && box.y2 < 0.9);
}

{
  // Bug#55: 紙の質感のむら（±8）があっても背景とみなす
  const pixels = makeColoredBgImage(64, 64, { top: 0.15, bottom: 0.15, left: 0.15, right: 0.15 }, [247, 244, 235], 8);
  const box = _detectCropBox(pixels, 64, 64);
  assert("Bug#55: 紙の質感のむら（±8）があってもボックスを返す", box !== null && box.x1 > 0.1 && box.y1 > 0.1);
}

{
  // Bug#55: 薄いグレー（230）の背景も明るい色として推定し、余白を切る（旧判定の245ではnullだった）
  const pixels = makeColoredBgImage(64, 64, { top: 0.3, bottom: 0.3, left: 0.3, right: 0.3 }, [230, 230, 230]);
  assert("Bug#55: 薄いグレー230の背景でもボックスを返す", _detectCropBox(pixels, 64, 64) !== null);
}

{
  // Bug#55: 暗い背景（明るい外周が25%未満）は、絵が四辺まで描かれているとみなし切らない
  const pixels = makeColoredBgImage(64, 64, { top: 0.2, bottom: 0.2, left: 0.2, right: 0.2 }, [120, 90, 60]);
  assert("Bug#55: 暗い背景は背景色を推定しない", _estimateBackgroundColor(pixels, 64, 64) === null);
  assert("Bug#55: 暗い背景は切らない（null）", _detectCropBox(pixels, 64, 64) === null);
}

{
  // Bug#55: 四辺の多くまで絵が描かれ、上辺だけ白い場合も、明るい外周の中央値（白）で上の余白だけを切る
  const width = 64, height = 64;
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const white = y < 13; // 上20%だけ白、それ以外は四辺まで絵（濃い色）
      pixels[i] = white ? 255 : 60; pixels[i + 1] = white ? 255 : 120; pixels[i + 2] = white ? 255 : 80; pixels[i + 3] = 255;
    }
  }
  const box = _detectCropBox(pixels, width, height);
  assert("Bug#55: 上辺だけ白い絵は上だけ切る", box !== null && box.y1 > 0.1 && box.x1 === 0 && box.x2 === 1 && box.y2 === 1);
}

{
  // Bug#55: bgColorを指定すると推定を飛ばしてその色で判定する（autoCropImage()のログ用）
  const pixels = makeColoredBgImage(64, 64, { top: 0.15, bottom: 0.15, left: 0.15, right: 0.15 }, [250, 249, 241]);
  assert("Bug#55: bgColor指定（実際の背景色）ではボックスを返す", _detectCropBox(pixels, 64, 64, { bgColor: [250, 249, 241] }) !== null);
  assert("Bug#55: bgColor=nullを指定すると切らない", _detectCropBox(pixels, 64, 64, { bgColor: null }) === null);
}

// ---------------------------------------------------------------------------
// autoCropImage（worker/image-utils.js・依存注入でPhotonをモック）
// ---------------------------------------------------------------------------
console.log("\n[autoCropImage]");

/**
 * autoCropImage()用のPhotonモック一式を作る。
 * @param {Uint8Array} smallPixels - resize()後のget_raw_pixels()が返すピクセル（_detectCropBoxの入力）
 * @param {Uint8Array} croppedBytes - crop()後のget_bytes()が返すバイト列
 */
function makeAutoCropDeps(smallPixels, croppedBytes) {
  const freed = { small: false, img: false, cropped: false };
  const img = {
    get_width:  () => 1000,
    get_height: () => 800,
    free: () => { freed.img = true; },
  };
  const smallImage = {
    get_raw_pixels: () => smallPixels,
    free: () => { freed.small = true; },
  };
  const croppedImage = {
    get_bytes: () => croppedBytes,
    free: () => { freed.cropped = true; },
  };
  const deps = {
    ensurePhotonFn:   async () => {},
    getPhotonImageFn: () => ({ new_from_byteslice: () => img }),
    getPhotonFnsFn:   () => ({
      resize: () => smallImage,
      crop:   () => croppedImage,
      SamplingFilter: { Nearest: 1 },
    }),
  };
  return { deps, freed };
}

{
  // 正常系: トリミングされた場合、cropped:trueでbase64化されたcrop後バイト列を返す
  const smallPixels = makeTestImage(64, 64, { top: 0.15, bottom: 0.15, left: 0.15, right: 0.15 });
  const croppedBytes = new Uint8Array([1, 2, 3]); // ダミーのPNGバイト列
  const { deps, freed } = makeAutoCropDeps(smallPixels, croppedBytes);
  const result = await autoCropImage("dGVzdA==", deps); // "test"のbase64
  assert("autoCropImage: 余白ありなら cropped:true", result.cropped === true);
  assert("autoCropImage: mimeTypeはimage/png", result.mimeType === "image/png");
  assert("autoCropImage: imageDataがcrop後バイト列のbase64", result.imageData === Buffer.from(croppedBytes).toString("base64"));
  assert("autoCropImage: small画像をfreeする", freed.small === true);
  assert("autoCropImage: 元画像をfreeする", freed.img === true);
  assert("autoCropImage: crop後画像をfreeする", freed.cropped === true);
  // Bug#55: ログ用に背景色と切った範囲を返す
  assert("Bug#55: autoCropImageが推定した背景色を返す", Array.isArray(result.bgColor) && result.bgColor.join(",") === "255,255,255");
  assert("Bug#55: autoCropImageが切った範囲を返す", result.box !== null && result.box.x1 > 0 && result.box.x2 < 1);
}

{
  // Bug#55: クリーム色の背景（2027-01-01と同じ）でもautoCropImageが切る
  const smallPixels = makeColoredBgImage(64, 64, { top: 0.17, bottom: 0.19, left: 0.16, right: 0.16 }, [250, 249, 241], 4);
  const { deps } = makeAutoCropDeps(smallPixels, new Uint8Array([9]));
  const result = await autoCropImage("dGVzdA==", deps);
  assert("Bug#55: クリーム色の背景でautoCropImageがcropped:true", result.cropped === true);
  assert("Bug#55: クリーム色の背景色を返す", Array.isArray(result.bgColor) && result.bgColor[2] < 245);
}

{
  // 境界値: 余白が閾値未満（検出ボックスがnull）の場合は元のimageDataをそのまま返す
  const smallPixels = new Uint8Array(64 * 64 * 4).fill(255); // 全面白 → _detectCropBoxがnullを返す
  const { deps } = makeAutoCropDeps(smallPixels, new Uint8Array());
  const original = "dGVzdA==";
  const result = await autoCropImage(original, deps);
  assert("autoCropImage: 余白なしなら cropped:false", result.cropped === false);
  assert("autoCropImage: 元のimageDataがそのまま返る", result.imageData === original);
  assert("Bug#55: 切らないときboxはnull", result.box === null);
}

{
  // Bug#55: 自動トリミングの結果のログ行（bot・/generate共通）
  const cropped = formatAutoCropLog("[bot]", { cropped: true, bgColor: [250, 249, 241], box: { x1: 0.14, y1: 0.15, x2: 0.861, y2: 0.83 } });
  assert("Bug#55: ログに切った結果・背景色・範囲が出る", cropped === "[bot] 自動トリミング cropped=true bg=250,249,241 box=0.14,0.15,0.86,0.83");
  const none = formatAutoCropLog("[generate]", { cropped: false, bgColor: null, box: null });
  assert("Bug#55: 背景色がないときはbg=none・box=none", none === "[generate] 自動トリミング cropped=false bg=none box=none");
}

// ---------------------------------------------------------------------------
// updateMetaInR2
// ---------------------------------------------------------------------------
console.log("\n[updateMetaInR2]");

// R2のetag挙動（onlyIf.etagMatches不一致でput()がnullを返す）を再現するモック。
// I/Oを一切挟まない同期的なget/put実装のため、Promise.all()での同時呼び出しは
// JSのマイクロタスク実行順により決定的に同じ競合パターンを再現できる（flakyにならない）。
//
// Bug#34の教訓（2026-09-09追記）: 実際のworkerd R2 APIは onlyIf.etagMatches に
// クォート付き文字列（httpEtag形式）を渡すと`Conditional ETag should not be wrapped
// in quotes`で例外を投げる（本番で実際に発生・developers.cloudflare.com/r2/api/workers/
// workers-api-reference/で確認済み）。以前のモックはクォート付き同士の比較で実装の誤り
// （httpEtag使用）と平仄が合ってしまいテストで検知できなかったため、この制約を明示的に
// 再現する（クォート付きが渡されたら即throw）。
function makeMockBucket(initialMeta) {
  const store = {}; // key -> { value, etag }
  let getCallCount = 0;
  let putCallCount = 0;
  if (initialMeta !== undefined) {
    store["test-id/meta.json"] = { value: JSON.stringify(initialMeta), etag: "etag-0" };
  }
  let etagSeq = 1;
  return {
    async get(key) {
      getCallCount++;
      const entry = store[key];
      if (!entry) return null;
      return {
        etag: entry.etag,
        httpEtag: `"${entry.etag}"`,
        json: async () => JSON.parse(entry.value),
      };
    },
    async put(key, value, options) {
      putCallCount++;
      const onlyIf = options?.onlyIf;
      if (onlyIf?.etagMatches !== undefined) {
        if (/^".*"$/.test(onlyIf.etagMatches)) {
          throw new Error(`Conditional ETag should not be wrapped in quotes ("${onlyIf.etagMatches}")`);
        }
        const current = store[key];
        const currentEtag = current ? current.etag : undefined;
        if (currentEtag !== onlyIf.etagMatches) return null; // 競合: 書き込まない
      }
      store[key] = { value, etag: `etag-${etagSeq++}` };
      return { etag: store[key].etag };
    },
    _read(key) { return store[key] ? JSON.parse(store[key].value) : undefined; },
    _getCallCount() { return getCallCount; },
    _putCallCount() { return putCallCount; },
  };
}

// put()が常にnullを返す（＝常に競合する）スタブ。リトライ枯渇のテスト専用。
function makeAlwaysConflictBucket(initialMeta) {
  const store = { "test-id/meta.json": JSON.stringify(initialMeta) };
  let putCallCount = 0;
  return {
    async get(key) {
      if (!(key in store)) return null;
      return { etag: "e", httpEtag: '"e"', json: async () => JSON.parse(store[key]) };
    },
    async put() { putCallCount++; return null; },
    _putCallCount() { return putCallCount; },
  };
}

{
  // 正常系: 指定フィールドが上書きされ、他のフィールドは保持される
  const bucket = makeMockBucket({ theme: "テスト記念日", materialIds: [], products: [] });
  await updateMetaInR2(bucket, "test-id", { materialIds: [42], products: [{ slug: "sticker" }] });
  const result = bucket._read("test-id/meta.json");
  assert("updateMetaInR2: materialIds が更新される", JSON.stringify(result.materialIds) === JSON.stringify([42]));
  assert("updateMetaInR2: products が更新される", result.products[0].slug === "sticker");
  assert("updateMetaInR2: 既存フィールド theme が保持される", result.theme === "テスト記念日");
}

{
  // idが存在しない場合: エラーなく終了し何もしない
  const bucket = makeMockBucket(); // meta なし
  let threw = false;
  try {
    await updateMetaInR2(bucket, "nonexistent-id", { materialIds: [1] });
  } catch {
    threw = true;
  }
  assert("updateMetaInR2: 存在しないidでもエラーをthrowしない", !threw);
  assert("updateMetaInR2: 存在しないidでは何も書き込まれない",
    bucket._read("nonexistent-id/meta.json") === undefined);
}

{
  // updatesで渡した以外のフィールドが消えないこと
  const bucket = makeMockBucket({
    theme: "記念日A", description: "説明A", sourceUrl: "https://example.com",
    materialIds: [], products: [], createdAt: "2026-03-28T00:00:00.000Z",
  });
  await updateMetaInR2(bucket, "test-id", { materialIds: [99] });
  const result = bucket._read("test-id/meta.json");
  assert("updateMetaInR2: description が消えない", result.description === "説明A");
  assert("updateMetaInR2: sourceUrl が消えない", result.sourceUrl === "https://example.com");
  assert("updateMetaInR2: createdAt が消えない", result.createdAt === "2026-03-28T00:00:00.000Z");
}

// ---------------------------------------------------------------------------
// updateMetaInR2: materialIdsマージ（蓄積・重複排除）
// ---------------------------------------------------------------------------
console.log("\n[updateMetaInR2: materialIdsマージ]");

{
  // centerグループのmaterialId書き込み後、rightグループのmaterialIdが追記される
  const bucket = makeMockBucket({ theme: "テスト", materialIds: [10], products: [] });
  await updateMetaInR2(bucket, "test-id", { materialIds: [20] });
  const result = bucket._read("test-id/meta.json");
  assert("materialIdsマージ: 両方のIDが保持される", JSON.stringify(result.materialIds.sort()) === JSON.stringify([10, 20]));
}

{
  // 境界値: 同じIDを2回書き込んでも重複しない
  const bucket = makeMockBucket({ theme: "テスト", materialIds: [10], products: [] });
  await updateMetaInR2(bucket, "test-id", { materialIds: [10] });
  const result = bucket._read("test-id/meta.json");
  assert("materialIdsマージ: 同一IDの重複書き込みは1件にまとまる", result.materialIds.length === 1);
}

{
  // 境界値: 既存フィールドが旧スキーマ（materialIdsキー自体がない）でも書き込める
  const bucket = makeMockBucket({ theme: "テスト", products: [] });
  await updateMetaInR2(bucket, "test-id", { materialIds: [30] });
  const result = bucket._read("test-id/meta.json");
  assert("materialIdsマージ: 既存にmaterialIdsキーがなくても新規作成される", JSON.stringify(result.materialIds) === JSON.stringify([30]));
}

// ---------------------------------------------------------------------------
// collectMaterialIds（旧materialId/新materialIds互換読み出し）
// ---------------------------------------------------------------------------
console.log("\n[collectMaterialIds]");

{
  // 正常系: 新スキーマ（materialIds配列）をそのまま返す
  assert("collectMaterialIds: materialIds配列をそのまま返す",
    JSON.stringify(collectMaterialIds({ materialIds: [1, 2] })) === JSON.stringify([1, 2]));
}

{
  // 境界値: 旧スキーマ（単数materialId）を配列化して返す
  assert("collectMaterialIds: 旧materialIdを配列化する",
    JSON.stringify(collectMaterialIds({ materialId: 5 })) === JSON.stringify([5]));
}

{
  // エラー系: どちらも存在しない場合は空配列
  assert("collectMaterialIds: 両方欠落時は空配列", JSON.stringify(collectMaterialIds({})) === JSON.stringify([]));
  assert("collectMaterialIds: materialIdがnullの場合も空配列", JSON.stringify(collectMaterialIds({ materialId: null })) === JSON.stringify([]));
}

// ---------------------------------------------------------------------------
// updateMetaInR2: productsマージ（スラッグ単位 upsert）
// ---------------------------------------------------------------------------
console.log("\n[updateMetaInR2: productsマージ]");

{
  // 既存products（centerグループ）に新しいproducts（rightグループ）をマージ
  const existing = [
    { slug: "can-badge", sampleUrl: "https://suzuri.jp/cb", available: true },
    { slug: "acrylic-keychain", sampleUrl: "https://suzuri.jp/ak", available: true },
  ];
  const bucket = makeMockBucket({ theme: "テスト", materialIds: [10], products: existing });
  const newProducts = [
    { slug: "t-shirt", sampleUrl: "https://suzuri.jp/ts", available: true },
    { slug: "sticker", sampleUrl: "https://suzuri.jp/st", available: true },
  ];
  await updateMetaInR2(bucket, "test-id", { products: newProducts });
  const result = bucket._read("test-id/meta.json");
  assert("productsマージ: 全4スラッグが存在する", result.products.length === 4);
  assert("productsマージ: can-badge が保持される", result.products.some(p => p.slug === "can-badge"));
  assert("productsマージ: acrylic-keychain が保持される", result.products.some(p => p.slug === "acrylic-keychain"));
  assert("productsマージ: t-shirt が追加される", result.products.some(p => p.slug === "t-shirt"));
  assert("productsマージ: sticker が追加される", result.products.some(p => p.slug === "sticker"));
  assert("productsマージ: materialIds は変わらない", JSON.stringify(result.materialIds) === JSON.stringify([10]));
}

{
  // 既存スラッグを上書き（available が false → true に更新される場合）
  const bucket = makeMockBucket({
    theme: "テスト",
    products: [{ slug: "t-shirt", sampleUrl: "https://suzuri.jp/old", available: false }],
  });
  await updateMetaInR2(bucket, "test-id", {
    products: [{ slug: "t-shirt", sampleUrl: "https://suzuri.jp/new", available: true }],
  });
  const result = bucket._read("test-id/meta.json");
  assert("productsマージ: 既存スラッグは新しい値で上書きされる", result.products.length === 1);
  assert("productsマージ: 上書き後のsampleUrlが新しい値", result.products[0].sampleUrl === "https://suzuri.jp/new");
  assert("productsマージ: 上書き後のavailableがtrue", result.products[0].available === true);
}

{
  // 既存productsが空の場合: そのまま新しいproductsになる
  const bucket = makeMockBucket({ theme: "テスト", products: [] });
  await updateMetaInR2(bucket, "test-id", {
    products: [{ slug: "t-shirt", sampleUrl: "https://suzuri.jp/ts", available: true }],
  });
  const result = bucket._read("test-id/meta.json");
  assert("productsマージ: 既存空でも新productが追加される", result.products.length === 1);
  assert("productsマージ: 既存空でもt-shirtが存在する", result.products[0].slug === "t-shirt");
}

// ---------------------------------------------------------------------------
// updateMetaInR2: 楽観ロック（etag）競合（Bug#34回帰テスト）
// ---------------------------------------------------------------------------
console.log("\n[updateMetaInR2: 楽観ロック（etag）競合]");

{
  // 競合なし: put()は1回のみで成功する
  const bucket = makeMockBucket({ theme: "テスト", materialIds: [], products: [] });
  await updateMetaInR2(bucket, "test-id", { materialIds: [1] });
  assert("updateMetaInR2: 競合なしなら1回のputで書き込まれる", bucket._putCallCount() === 1);
}

{
  // 本番インシデントの直接回帰テスト（2026-09-09）: onlyIf.etagMatchesにhttpEtag（クォート付き）
  // を渡すと本物のworkerd R2 APIが例外を投げる（Conditional ETag should not be wrapped in
  // quotes）。updateMetaInR2()がクォートなしのetagを渡していることを確認する
  const bucket = makeMockBucket({ theme: "テスト", materialIds: [], products: [] });
  let threw = false;
  try {
    await updateMetaInR2(bucket, "test-id", { materialIds: [1] });
  } catch {
    threw = true;
  }
  assert("updateMetaInR2: onlyIf.etagMatchesにクォート付きhttpEtagを渡さない（Bug#34再発防止）", threw === false);
}

{
  // 本番インシデントの直接回帰テスト: 中央グループ・右グループが同時に書き込んでも
  // 両方のmaterialIds・全4スラッグのproductsが保持される
  const bucket = makeMockBucket({ theme: "テスト", materialIds: [], products: [] });
  const centerUpdate = {
    materialIds: [100],
    products: [
      { slug: "can-badge", sampleUrl: "https://suzuri.jp/cb", available: true },
      { slug: "acrylic-keychain", sampleUrl: "https://suzuri.jp/ak", available: true },
    ],
  };
  const rightUpdate = {
    materialIds: [200],
    products: [
      { slug: "t-shirt", sampleUrl: "https://suzuri.jp/ts", available: true },
      { slug: "sticker", sampleUrl: "https://suzuri.jp/st", available: true },
    ],
  };
  await Promise.all([
    updateMetaInR2(bucket, "test-id", centerUpdate),
    updateMetaInR2(bucket, "test-id", rightUpdate),
  ]);
  const result = bucket._read("test-id/meta.json");
  assert("updateMetaInR2: 中央/右グループ同時書き込みで両方のmaterialIdsが保持される（本番インシデント回帰）",
    JSON.stringify(result.materialIds.sort()) === JSON.stringify([100, 200]));
  assert("updateMetaInR2: 中央/右グループ同時書き込みで全4スラッグのproductsが保持される",
    result.products.length === 4);
  assert("updateMetaInR2: 2者競合時は敗者側が1回リトライし計3回putが呼ばれる", bucket._putCallCount() === 3);
  assert("updateMetaInR2: 2者競合時のget呼び出しは計3回", bucket._getCallCount() === 3);
}

{
  // 3者同時書き込み（中央・右グループ・resume-hires相当）でも全materialIdsが保持される
  const bucket = makeMockBucket({ theme: "テスト", materialIds: [], products: [] });
  await Promise.all([
    updateMetaInR2(bucket, "test-id", { materialIds: [1], products: [{ slug: "can-badge", available: true }] }),
    updateMetaInR2(bucket, "test-id", { materialIds: [2], products: [{ slug: "t-shirt", available: true }] }),
    updateMetaInR2(bucket, "test-id", { materialIds: [3], products: [{ slug: "sticker", available: true }] }),
  ]);
  const result = bucket._read("test-id/meta.json");
  assert("updateMetaInR2: 3者同時書き込みでも全materialIdsが保持される",
    JSON.stringify(result.materialIds.sort()) === JSON.stringify([1, 2, 3]));
  assert("updateMetaInR2: 3者同時書き込みでも全productsが保持される", result.products.length === 3);
}

{
  // リトライ枯渇: put()が常に競合(null)を返す場合、maxRetries回試行してthrowする
  const bucket = makeAlwaysConflictBucket({ theme: "テスト", materialIds: [], products: [] });
  let threw = false;
  try {
    await updateMetaInR2(bucket, "test-id", { materialIds: [1] }, 3);
  } catch {
    threw = true;
  }
  assert("updateMetaInR2: maxRetries回連続で競合するとthrowする", threw === true);
  assert("updateMetaInR2: リトライ枯渇時のput呼び出し回数がmaxRetriesと一致する", bucket._putCallCount() === 3);
}

{
  // 境界値: maxRetriesが1でも競合なしなら成功する
  const bucket = makeMockBucket({ theme: "テスト", materialIds: [], products: [] });
  let threw = false;
  try {
    await updateMetaInR2(bucket, "test-id", { materialIds: [1] }, 1);
  } catch {
    threw = true;
  }
  assert("updateMetaInR2: maxRetriesが1でも競合なしなら成功する", !threw);
}

// ---------------------------------------------------------------------------
// _shouldStartSuzuriRegistration（frontend/index.html のSUZURI登録の二重起動防止・Bug#49）
// ※ ブラウザなしで検証するため、同じ純粋関数をここで定義してテストする
// ---------------------------------------------------------------------------
console.log("\n[_shouldStartSuzuriRegistration]");

const SUZURI_INFLIGHT_TTL_MS = 90_000;
function shouldStartSuzuriRegistration(inflight, r2Id, now) {
  if (!r2Id) return true;
  const startedAt = inflight.get(r2Id);
  return startedAt === undefined || now - startedAt >= SUZURI_INFLIGHT_TTL_MS;
}

{
  const inflight = new Map();
  assert("登録中でなければ開始できる", shouldStartSuzuriRegistration(inflight, "bot/2026-10-28", 1_000) === true);

  inflight.set("bot/2026-10-28", 1_000);
  assert("登録中（直後）は開始しない", shouldStartSuzuriRegistration(inflight, "bot/2026-10-28", 1_001) === false);
  assert("登録中（25秒後・右グループの実測）は開始しない", shouldStartSuzuriRegistration(inflight, "bot/2026-10-28", 26_000) === false);
  assert("別のr2Idは登録中でも開始できる", shouldStartSuzuriRegistration(inflight, "bot/2026-10-27", 1_001) === true);
}

{
  // 境界: 90秒ちょうど（TTL経過）から開始できる。1ms手前はまだ開始しない
  const inflight = new Map([["bot/2026-10-28", 0]]);
  assert("89,999msはまだ開始しない", shouldStartSuzuriRegistration(inflight, "bot/2026-10-28", 89_999) === false);
  assert("90,000msちょうどで開始できる（保険の期限切れ）", shouldStartSuzuriRegistration(inflight, "bot/2026-10-28", 90_000) === true);
}

{
  // エラー系: 通信失敗時に解除（delete）すれば直後に再試行できる
  const inflight = new Map([["bot/2026-10-28", 5_000]]);
  inflight.delete("bot/2026-10-28");
  assert("失敗で解除した後は再試行できる", shouldStartSuzuriRegistration(inflight, "bot/2026-10-28", 5_100) === true);

  // r2Idがnull/空（R2保存失敗の手動生成）は判定しない
  assert("r2Idがnullなら常に開始できる", shouldStartSuzuriRegistration(new Map([[null, 0]]), null, 1) === true);
  assert("r2Idが空文字なら常に開始できる", shouldStartSuzuriRegistration(new Map(), "", 1) === true);
}

{
  // 複製した関数が本体とずれないよう、frontend/index.html の実コードも検査する
  const html = readFileSync(new URL("../frontend/index.html", import.meta.url), "utf8");
  assert("frontend: 登録中のr2Idを覚えるMapがある", /const suzuriInFlight = new Map\(\)/.test(html));
  assert("frontend: TTLが90秒", /const SUZURI_INFLIGHT_TTL_MS = 90_000;/.test(html));
  assert("frontend: 判定関数が本体と同じ式", html.includes("startedAt === undefined || now - startedAt >= SUZURI_INFLIGHT_TTL_MS"));
  const body = html.slice(html.indexOf("function createSuzuriFromImage("));
  const fnBody = body.slice(0, body.indexOf("async function loadSharedImage"));
  assert("frontend: createSuzuriFromImage の入口で判定している", /function createSuzuriFromImage\([^)]*\) \{\s*if \(!_shouldStartSuzuriRegistration\(suzuriInFlight, r2Id, Date\.now\(\)\)\) return;/.test(fnBody));
  assert("frontend: 失敗時に登録中を解除している", (fnBody.match(/suzuriInFlight\.delete\(r2Id\)/g) ?? []).length >= 2);
}

// ---------------------------------------------------------------------------
// _calcWatermarkLayout（frontend/index.html の applyWatermark 座標計算ロジック）
// ※ ブラウザCanvasなしで検証するため、同じ純粋関数をここで定義してテストする
// ---------------------------------------------------------------------------
console.log("\n[_calcWatermarkLayout]");

function calcWatermarkLayout(imgWidth, imgHeight, textWidth, position = "bottom-right") {
  const fontSize = Math.max(12, Math.round(imgWidth * 0.013));
  const padX = 8, padY = 5, margin = 12;
  const bgW  = textWidth + padX * 2;
  const bgH  = fontSize  + padY * 2;
  const bgX  = position === "bottom-center"
    ? Math.round((imgWidth - bgW) / 2)
    : imgWidth - bgW - margin;
  const bgY  = imgHeight - bgH - margin;
  return { bgX, bgY, bgW, bgH, fontSize, textX: bgX + padX, textY: bgY + bgH / 2 };
}

{
  // bottom-right（デフォルト）: 標準サイズ 1024×1024
  const layout = calcWatermarkLayout(1024, 1024, 80);
  assert("bottom-right 1024px: fontSize = max(12, round(1024×0.013)) = 13", layout.fontSize === 13);
  assert("bottom-right 1024px: bgW = textWidth + 16",  layout.bgW === 80 + 16);
  assert("bottom-right 1024px: bgH = fontSize + 10",   layout.bgH === 13 + 10);
  assert("bottom-right 1024px: 右端から margin だけ内側（bgX + bgW + margin = imgWidth）",
    layout.bgX + layout.bgW + 12 === 1024);
  assert("bottom-right 1024px: 下端から margin だけ内側（bgY + bgH + margin = imgHeight）",
    layout.bgY + layout.bgH + 12 === 1024);
  assert("bottom-right 1024px: textX = bgX + padX",    layout.textX === layout.bgX + 8);
  assert("bottom-right 1024px: textY = 背景の垂直中央", layout.textY === layout.bgY + layout.bgH / 2);
}

{
  // position 省略時は bottom-right と同じ結果になる
  const withDefault  = calcWatermarkLayout(1024, 1024, 80);
  const withExplicit = calcWatermarkLayout(1024, 1024, 80, "bottom-right");
  assert("position省略時は bottom-right と同じ bgX", withDefault.bgX === withExplicit.bgX);
}

{
  // bottom-center: bgX が水平中央に配置される
  const layout = calcWatermarkLayout(1024, 1024, 80);
  const center = calcWatermarkLayout(1024, 1024, 80, "bottom-center");
  assert("bottom-center 1024px: bgX = round((imgWidth - bgW) / 2)",
    center.bgX === Math.round((1024 - center.bgW) / 2));
  assert("bottom-center 1024px: bgX が bottom-right より左",
    center.bgX < layout.bgX);
  assert("bottom-center 1024px: bgY は bottom-right と同じ（下端margin固定）",
    center.bgY === layout.bgY);
  assert("bottom-center 1024px: textX = bgX + padX", center.textX === center.bgX + 8);
}

{
  // bottom-center: 缶バッジの円形クロップ内に収まること（内接円チェック）
  // 正方形画像の中心(W/2, H/2)から各コーナーの距離がW/2以内であること
  const W = 1024, H = 1024, textW = 80;
  const layout = calcWatermarkLayout(W, H, textW, "bottom-center");
  const cx = W / 2, cy = H / 2, r = W / 2;
  // 左端・右端の中央下部コーナーが円内に収まるか
  const leftX  = layout.bgX;
  const rightX = layout.bgX + layout.bgW;
  const bottomY = layout.bgY + layout.bgH;
  const leftInCircle  = (leftX  - cx) ** 2 + (bottomY - cy) ** 2 <= r ** 2;
  const rightInCircle = (rightX - cx) ** 2 + (bottomY - cy) ** 2 <= r ** 2;
  assert("bottom-center 1024px: ウォーターマーク左端が缶バッジ内接円内", leftInCircle);
  assert("bottom-center 1024px: ウォーターマーク右端が缶バッジ内接円内", rightInCircle);
}

{
  // bottom-center: 512×512 でも範囲内（Pollinationsフォールバック画像）
  const layout = calcWatermarkLayout(512, 512, 80, "bottom-center");
  assert("bottom-center 512px: bgX が 0 以上", layout.bgX >= 0);
  assert("bottom-center 512px: bgY が 0 以上", layout.bgY >= 0);
  assert("bottom-center 512px: bgX + bgW が imgWidth 以内", layout.bgX + layout.bgW <= 512);
  assert("bottom-center 512px: bgY + bgH が imgHeight 以内", layout.bgY + layout.bgH <= 512);
}

{
  // 極小サイズ: fontSize が最小値 12 にクランプされる
  const layout = calcWatermarkLayout(100, 100, 60);
  assert("100px: fontSize が min 12 にクランプ", layout.fontSize === 12);
}

{
  // テキスト幅が変わると bgW が変わる（bottom-right）
  const a = calcWatermarkLayout(512, 512, 50);
  const b = calcWatermarkLayout(512, 512, 100);
  assert("bottom-right: textWidth増加でbgWが増加する", b.bgW > a.bgW);
  assert("bottom-right: textWidth増加でbgXが左にずれる（右端は固定）", b.bgX < a.bgX);
}

{
  // テキスト幅が変わると bgW が変わる（bottom-center）
  const a = calcWatermarkLayout(512, 512, 50, "bottom-center");
  const b = calcWatermarkLayout(512, 512, 100, "bottom-center");
  assert("bottom-center: textWidth増加でbgWが増加する", b.bgW > a.bgW);
  assert("bottom-center: bgX は常に (imgWidth - bgW) / 2（中央固定）",
    a.bgX === Math.round((512 - a.bgW) / 2) && b.bgX === Math.round((512 - b.bgW) / 2));
}

{
  // bottom-right: 最小想定サイズ 512×512 でも範囲内に収まること
  const layout = calcWatermarkLayout(512, 512, 80);
  assert("bottom-right 512px: bgX が 0 以上", layout.bgX >= 0);
  assert("bottom-right 512px: bgY が 0 以上", layout.bgY >= 0);
  assert("bottom-right 512px: bgX + bgW が imgWidth 以内", layout.bgX + layout.bgW <= 512);
  assert("bottom-right 512px: bgY + bgH が imgHeight 以内", layout.bgY + layout.bgH <= 512);
}

// ---------------------------------------------------------------------------
// pickPersona
// ---------------------------------------------------------------------------
console.log("\n[pickPersona]");
{
  // null（おまかせ）または ASCII 文字列を返す
  const results = new Set(Array.from({ length: 200 }, () => pickPersona()));
  const strings = [...results].filter(v => v !== null);
  assert("文字列またはnullを返す", [...results].every(v => v === null || typeof v === "string"));
  assert("文字列はASCIIのみ（Pollinations プロンプトに安全）",
    strings.every(s => /^[\x20-\x7E]+$/.test(s)));
}

{
  // 1000回試行して全ペルソナ（null含む）が少なくとも1回出現する
  const seen = new Set();
  for (let i = 0; i < 1000; i++) seen.add(pickPersona());
  assert("1000回試行で Ultra Rare 以外の全ペルソナ（null含む）が出現する",
    seen.size >= 10);
  assert("1000回試行でおまかせ(null)が出現する", seen.has(null));
}

{
  // Ultra Rare（weight=1）が1000回中に高頻度で出ないこと（上限10%）
  const ultraRare = "smoke-patterned Persian, pale undercoat with dark silver tips";
  let count = 0;
  for (let i = 0; i < 1000; i++) {
    if (pickPersona() === ultraRare) count++;
  }
  assert(`Ultra Rare の出現率が10%以下 (実測: ${count}/1000)`, count <= 100);
}

{
  // 最頻出ペルソナ（weight=20）が最低頻出ペルソナ（weight=1）より多く出現すること
  const mostCommon = "orange mackerel tabby with white chest, amber eyes";
  const ultraRare  = "smoke-patterned Persian, pale undercoat with dark silver tips";
  let commonCount = 0;
  let rareCount = 0;
  for (let i = 0; i < 1000; i++) {
    const p = pickPersona();
    if (p === mostCommon) commonCount++;
    if (p === ultraRare)  rareCount++;
  }
  assert(`Common(w=20) の出現数がUltra Rare(w=1)より多い (${commonCount} vs ${rareCount})`,
    commonCount > rareCount);
}

// ---------------------------------------------------------------------------
// pickPersonality
// ---------------------------------------------------------------------------
console.log("\n[pickPersonality]");
{
  // null（おまかせ）または ASCII 文字列を返す
  const results = new Set(Array.from({ length: 200 }, () => pickPersonality()));
  const strings = [...results].filter(v => v !== null);
  assert("文字列またはnullを返す", [...results].every(v => v === null || typeof v === "string"));
  assert("文字列はASCIIのみ（Pollinations プロンプトに安全）",
    strings.every(s => /^[\x20-\x7E]+$/.test(s)));
}

{
  // 除外すべき攻撃的・神経質ワードが含まれていないこと（null はスキップ）
  const FORBIDDEN = ["aggress", "fearful", "anxious", "nervous", "attack", "hostile", "impulsive", "erratic"];
  let violations = 0;
  for (let i = 0; i < 200; i++) {
    const p = pickPersonality();
    if (p !== null && FORBIDDEN.some(w => p.toLowerCase().includes(w))) violations++;
  }
  assert("攻撃的・神経質ワードが含まれない", violations === 0);
}

{
  // 1000回試行して全6タイプ＋null が出現すること（うとうとを追加したため6種+おまかせ）
  const seen = new Set();
  for (let i = 0; i < 1000; i++) seen.add(pickPersonality());
  assert("1000回試行で全6タイプ＋おまかせ(null)が出現する", seen.size === 7);
  assert("1000回試行でおまかせ(null)が出現する", seen.has(null));
}

{
  // Cantankerous（ツンデレ・weight=3）が10%以下であること
  const tsundere = "sitting with back slightly turned, dignified aloof expression, secretly glancing back";
  let count = 0;
  for (let i = 0; i < 1000; i++) {
    if (pickPersonality() === tsundere) count++;
  }
  assert(`Cantankerous の出現率が10%以下 (実測: ${count}/1000)`, count <= 100);
}

{
  // Human Cat（weight=35）が Cantankerous（weight=3）より多く出現すること
  const humanCat     = "gazing warmly at the scene, sitting close to the theme setting, soft contented expression, as if savoring the moment";
  const cantankerous = "sitting with back slightly turned, dignified aloof expression, secretly glancing back";
  let humanCount = 0;
  let tsundereCount = 0;
  for (let i = 0; i < 1000; i++) {
    const p = pickPersonality();
    if (p === humanCat)     humanCount++;
    if (p === cantankerous) tsundereCount++;
  }
  assert(
    `Human Cat(w=35) の出現数が Cantankerous(w=3) より多い (${humanCount} vs ${tsundereCount})`,
    humanCount > tsundereCount
  );
}

// ---------------------------------------------------------------------------
// submitFalJob / getFalResult（Queue API）
// ---------------------------------------------------------------------------
console.log("\n[submitFalJob]");

{
  // FAL_KEY 未設定: fetch を呼ばず requestId=null を返す
  let fetchCalled = false;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => { fetchCalled = true; return {}; };
  const result = await submitFalJob("abc123", "image/png", {});
  globalThis.fetch = origFetch;
  assert("FAL_KEY 未設定: fetch を呼ばない", !fetchCalled);
  assert("FAL_KEY 未設定: requestId が null", result.requestId === null);
}

{
  // 正常系: queue投入してrequest_idを返す
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.includes("queue.fal.run")) {
      return { ok: true, text: async () => JSON.stringify({ request_id: "test-req-123" }) };
    }
    throw new Error("unexpected fetch");
  };
  const result = await submitFalJob("abc", "image/png", { FAL_KEY: "test-key" });
  globalThis.fetch = origFetch;
  assert("正常系: requestId が返る", result.requestId === "test-req-123");
}

{
  // HTTPエラー時: エラーをthrow
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 500, text: async () => "error" });
  let threw = false;
  try { await submitFalJob("abc", "image/png", { FAL_KEY: "test-key" }); } catch { threw = true; }
  globalThis.fetch = origFetch;
  assert("HTTP 500: エラーをthrowする", threw);
}

{
  // request_id なしのレスポンス: エラーをthrow
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, text: async () => JSON.stringify({}) });
  let threw = false;
  try { await submitFalJob("abc", "image/png", { FAL_KEY: "test-key" }); } catch { threw = true; }
  globalThis.fetch = origFetch;
  assert("request_id なし: エラーをthrowする", threw);
}

{
  // 【回帰】ok:true だが非JSON平文レスポンス（Bug#19と同じ構造）: SyntaxErrorではなく
  // 分かりやすいエラーメッセージでthrowする
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => "<html>Bad Gateway</html>" });
  let errMessage = null;
  try { await submitFalJob("abc", "image/png", { FAL_KEY: "test-key" }); } catch (e) { errMessage = e.message; }
  globalThis.fetch = origFetch;
  assert("非JSON平文レスポンス: エラーをthrowする", errMessage !== null);
  assert("非JSON平文レスポンス: SyntaxErrorが伝播しない", !errMessage?.includes("Unexpected token"));
}

console.log("\n[getFalResult]");

{
  // IN_QUEUE ステータス: cdnUrl なしで status だけ返す
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.includes("/status")) {
      return { ok: true, text: async () => JSON.stringify({ status: "IN_QUEUE" }) };
    }
    throw new Error("result fetch should not be called");
  };
  const result = await getFalResult("req-123", { FAL_KEY: "key" });
  globalThis.fetch = origFetch;
  assert("IN_QUEUE: status が返る", result.status === "IN_QUEUE");
  assert("IN_QUEUE: cdnUrl がない", result.cdnUrl === undefined);
}

{
  // COMPLETED: cdnUrl が返る
  const origFetch = globalThis.fetch;
  let callCount = 0;
  globalThis.fetch = async (url) => {
    callCount++;
    if (url.includes("/status")) {
      return { ok: true, text: async () => JSON.stringify({ status: "COMPLETED" }) };
    }
    // result fetch
    return { ok: true, text: async () => JSON.stringify({ image: { url: "https://cdn.fal.ai/hires.png" } }) };
  };
  const result = await getFalResult("req-123", { FAL_KEY: "key" });
  globalThis.fetch = origFetch;
  assert("COMPLETED: 2回fetchする（status + result）", callCount === 2);
  assert("COMPLETED: cdnUrl が返る", result.cdnUrl === "https://cdn.fal.ai/hires.png");
  assert("COMPLETED: mimeType が返る", result.mimeType === "image/png");
}

{
  // status check HTTPエラー: error を返す（throw しない）
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 404 });
  const result = await getFalResult("req-123", { FAL_KEY: "key" });
  globalThis.fetch = origFetch;
  assert("status check 失敗: error を返す", result.status === "error");
}

{
  // COMPLETED だが CDN URL なし: error を返す
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.includes("/status")) return { ok: true, text: async () => JSON.stringify({ status: "COMPLETED" }) };
    return { ok: true, text: async () => JSON.stringify({ image: {} }) };
  };
  const result = await getFalResult("req-123", { FAL_KEY: "key" });
  globalThis.fetch = origFetch;
  assert("CDN URL なし: error を返す", result.status === "error");
}

{
  // 【回帰】status check が ok:true だが非JSON平文レスポンス: クラッシュせず error を返す
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => "<html>Bad Gateway</html>" });
  const result = await getFalResult("req-123", { FAL_KEY: "key" });
  globalThis.fetch = origFetch;
  assert("status check 非JSON平文レスポンス: error を返す（クラッシュしない）", result.status === "error");
}

{
  // 【回帰】result fetch が ok:true だが非JSON平文レスポンス: クラッシュせず error を返す
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.includes("/status")) return { ok: true, text: async () => JSON.stringify({ status: "COMPLETED" }) };
    return { ok: true, status: 200, text: async () => "<html>Bad Gateway</html>" };
  };
  const result = await getFalResult("req-123", { FAL_KEY: "key" });
  globalThis.fetch = origFetch;
  assert("result fetch 非JSON平文レスポンス: error を返す（クラッシュしない）", result.status === "error");
}

// ---------------------------------------------------------------------------
// fetchWithRetry: 5xx・ネットワーク例外を指数バックオフでリトライする共通ヘルパー
// テスト用に baseDelayMs を短くして動作を検証する（Bug#28）
// ---------------------------------------------------------------------------
console.log("\n[fetchWithRetry]");

{
  // 正常系: 初回成功時はリトライなしでレスポンスを返す
  let calls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => { calls++; return { ok: true, status: 200 }; };
  const res = await fetchWithRetry("https://example.com", {}, 3, 5);
  globalThis.fetch = origFetch;
  assert("正常系: 1回のみ呼ばれる", calls === 1);
  assert("正常系: レスポンスを返す", res.status === 200);
}

{
  // 正常系: 5xx→成功のケースでリトライして最終的に成功レスポンスを返す
  let calls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    calls++;
    if (calls < 3) return { ok: false, status: 500 };
    return { ok: true, status: 200 };
  };
  const res = await fetchWithRetry("https://example.com", {}, 3, 5);
  globalThis.fetch = origFetch;
  assert("5xx→成功: 3回呼ばれる", calls === 3);
  assert("5xx→成功: 最終的に成功レスポンスを返す", res.ok === true);
}

{
  // 境界値: 429は5xxと違い即座に返す（リトライしない）
  let calls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => { calls++; return { ok: false, status: 429 }; };
  const res = await fetchWithRetry("https://example.com", {}, 3, 5);
  globalThis.fetch = origFetch;
  assert("429: 1回のみ呼ばれる（リトライしない）", calls === 1);
  assert("429: レスポンスをそのまま返す", res.status === 429);
}

{
  // 境界値: maxRetries回まで5xxが続いた場合は最後のレスポンスをそのまま返す
  let calls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => { calls++; return { ok: false, status: 503 }; };
  const res = await fetchWithRetry("https://example.com", {}, 3, 5);
  globalThis.fetch = origFetch;
  assert("5xx継続: maxRetries回(3回)で打ち切る", calls === 3);
  assert("5xx継続: 最後のレスポンスを返す", res.status === 503);
}

{
  // エラー系: ネットワーク例外（fetchがthrow）時もリトライし、最終的に例外をthrowする
  let calls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => { calls++; throw new Error("network down"); };
  let threw = false;
  try { await fetchWithRetry("https://example.com", {}, 3, 5); } catch { threw = true; }
  globalThis.fetch = origFetch;
  assert("ネットワーク例外: maxRetries回(3回)リトライする", calls === 3);
  assert("ネットワーク例外: 最終的に例外をthrowする", threw);
}

{
  // エラー系: ネットワーク例外→成功のケースは正しくリトライして成功する
  let calls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    calls++;
    if (calls < 2) throw new Error("transient network error");
    return { ok: true, status: 200 };
  };
  const res = await fetchWithRetry("https://example.com", {}, 3, 5);
  globalThis.fetch = origFetch;
  assert("ネットワーク例外→成功: 2回で成功する", calls === 2);
  assert("ネットワーク例外→成功: 成功レスポンスを返す", res.ok === true);
}

{
  // 境界値: AbortError（タイムアウト）は即throwしリトライしない
  let calls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    calls++;
    const err = new Error("aborted");
    err.name = "AbortError";
    throw err;
  };
  let threw = false;
  try { await fetchWithRetry("https://example.com", {}, 3, 5); } catch { threw = true; }
  globalThis.fetch = origFetch;
  assert("AbortError: 1回のみ呼ばれる（リトライしない）", calls === 1);
  assert("AbortError: 例外をthrowする", threw);
}

// ---------------------------------------------------------------------------
// _pollFalAndGetTexture: fal.ai Queueポーリング（Bug#28: 例外時の早期break修正）
// テスト用に deps（getFalResultFn/fetchFn/waitFn/pollIntervalMs/maxAttempts）を注入する
// ---------------------------------------------------------------------------
console.log("\n[_pollFalAndGetTexture]");

function makeR2BucketMock() {
  const store = {};
  return {
    put: async (key, buf) => { store[key] = buf; },
    store,
  };
}

{
  // 正常系: 1回目でCOMPLETEDならR2に保存しURLを返す
  const bucket = makeR2BucketMock();
  const env = { IMAGE_BUCKET: bucket };
  const getFalResultFn = async () => ({ status: "COMPLETED", cdnUrl: "https://cdn.fal.ai/x.png" });
  const fetchFn = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(100) });
  const waitFn = async () => {};
  const texture = await _pollFalAndGetTexture("req-1", env, "user/abc", "https://worker.example", { getFalResultFn, fetchFn, waitFn });
  assert("正常系: hires URLを返す", texture === "https://worker.example/hires/user/abc");
  assert("正常系: R2に保存される", bucket.store["user/abc/hires.png"] !== undefined);
}

{
  // 正常系: FAILEDは即座にnullを返す（残り試行を消費しない）
  let calls = 0;
  const getFalResultFn = async () => { calls++; return { status: "FAILED" }; };
  const texture = await _pollFalAndGetTexture("req-1", {}, "user/abc", "https://worker.example", {
    getFalResultFn, fetchFn: async () => ({ ok: false }), waitFn: async () => {},
  });
  assert("FAILED: nullを返す", texture === null);
  assert("FAILED: 1回のみポーリングする", calls === 1);
}

{
  // 回帰: Bug#28本体。1回目に例外が発生しても残りの試行を継続し、2回目でCOMPLETEDなら成功する
  const bucket = makeR2BucketMock();
  const env = { IMAGE_BUCKET: bucket };
  let calls = 0;
  const getFalResultFn = async () => {
    calls++;
    if (calls === 1) throw new Error("一時的な通信不良");
    return { status: "COMPLETED", cdnUrl: "https://cdn.fal.ai/x.png" };
  };
  const fetchFn = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(100) });
  const texture = await _pollFalAndGetTexture("req-1", env, "user/abc", "https://worker.example", {
    getFalResultFn, fetchFn, waitFn: async () => {},
  });
  assert("例外後も継続: 2回ポーリングされる（1回目の例外でbreakしない）", calls === 2);
  assert("例外後も継続: 最終的に成功しURLを返す", texture === "https://worker.example/hires/user/abc");
}

{
  // 境界値: maxAttempts回すべて例外でもクラッシュせずnullを返す
  let calls = 0;
  const getFalResultFn = async () => { calls++; throw new Error("network down"); };
  const texture = await _pollFalAndGetTexture("req-1", {}, "user/abc", "https://worker.example", {
    getFalResultFn, fetchFn: async () => ({ ok: false }), waitFn: async () => {}, maxAttempts: 3,
  });
  assert("全試行例外: maxAttempts回(3回)ポーリングする", calls === 3);
  assert("全試行例外: 最終的にnullを返す", texture === null);
}

{
  // 正常系: IN_PROGRESSのまま試行終了した場合はnullを返す
  let calls = 0;
  const getFalResultFn = async () => { calls++; return { status: "IN_PROGRESS" }; };
  const texture = await _pollFalAndGetTexture("req-1", {}, "user/abc", "https://worker.example", {
    getFalResultFn, fetchFn: async () => ({ ok: false }), waitFn: async () => {}, maxAttempts: 3,
  });
  assert("IN_PROGRESS継続: maxAttempts回(3回)ポーリングする", calls === 3);
  assert("IN_PROGRESS継続: 最終的にnullを返す", texture === null);
}

// ---------------------------------------------------------------------------
// _updateMetaOrRollback: updateMetaInR2()最終失敗時のSUZURIマテリアル削除ロールバック
// テスト用にdeps（updateMetaInR2Fn/deleteSuzuriMaterialFn/notifyDiscordFn）を注入する
// ---------------------------------------------------------------------------
console.log("\n[_updateMetaOrRollback]");

{
  // 正常系: updateMetaInR2()が成功すればロールバック・通知は一切発生しない
  let deleteCalls = 0;
  let notifyCalls = 0;
  const updateMetaInR2Fn = async () => {};
  const deleteSuzuriMaterialFn = async () => { deleteCalls++; };
  const notifyDiscordFn = async () => { notifyCalls++; };
  await _updateMetaOrRollback({ IMAGE_BUCKET: {} }, "user/abc", { materialIds: [1] }, 1, "[test]", {
    updateMetaInR2Fn, deleteSuzuriMaterialFn, notifyDiscordFn,
  });
  assert("正常系: deleteSuzuriMaterialは呼ばれない", deleteCalls === 0);
  assert("正常系: notifyDiscordは呼ばれない", notifyCalls === 0);
}

{
  // R2書き込み失敗→ロールバック成功: SUZURIマテリアルを削除し、Discord通知は行わない
  let deleteCalls = 0;
  let deletedMaterialId = null;
  let notifyCalls = 0;
  const updateMetaInR2Fn = async () => { throw new Error("etag競合、リトライ枯渇"); };
  const deleteSuzuriMaterialFn = async (materialId) => { deleteCalls++; deletedMaterialId = materialId; };
  const notifyDiscordFn = async () => { notifyCalls++; };
  await _updateMetaOrRollback({ IMAGE_BUCKET: {} }, "user/abc", { materialIds: [42] }, 42, "[test]", {
    updateMetaInR2Fn, deleteSuzuriMaterialFn, notifyDiscordFn,
  });
  assert("ロールバック成功: deleteSuzuriMaterialが1回呼ばれる", deleteCalls === 1);
  assert("ロールバック成功: 削除対象のmaterialIdが渡される", deletedMaterialId === 42);
  assert("ロールバック成功: 孤立が残らないためDiscord通知しない", notifyCalls === 0);
}

{
  // R2書き込み・ロールバック両方失敗: 孤立マテリアルが実際に残るためDiscord通知する
  let notifyCalls = 0;
  let notifyMessage = "";
  const updateMetaInR2Fn = async () => { throw new Error("etag競合、リトライ枯渇"); };
  const deleteSuzuriMaterialFn = async () => { throw new Error("SUZURI削除失敗: status=500"); };
  const notifyDiscordFn = async (webhookUrl, message) => { notifyCalls++; notifyMessage = message; };
  await _updateMetaOrRollback({ IMAGE_BUCKET: {}, DISCORD_WEBHOOK_URL: "https://discord.example" }, "user/abc", { materialIds: [99] }, 99, "[test]", {
    updateMetaInR2Fn, deleteSuzuriMaterialFn, notifyDiscordFn,
  });
  assert("両方失敗: Discord通知が1回呼ばれる", notifyCalls === 1);
  assert("両方失敗: 通知にmaterialIdが含まれる", notifyMessage.includes("99"));
  assert("両方失敗: 通知に書き込みエラーが含まれる", notifyMessage.includes("etag競合"));
  assert("両方失敗: 通知に削除エラーが含まれる", notifyMessage.includes("SUZURI削除失敗"));
}

{
  // _updateMetaOrRollback自体は例外を投げない（呼び出し元でtry/catch不要な設計）
  const updateMetaInR2Fn = async () => { throw new Error("失敗"); };
  const deleteSuzuriMaterialFn = async () => { throw new Error("失敗"); };
  const notifyDiscordFn = async () => {};
  let threw = false;
  try {
    await _updateMetaOrRollback({ IMAGE_BUCKET: {} }, "user/abc", {}, 1, "[test]", {
      updateMetaInR2Fn, deleteSuzuriMaterialFn, notifyDiscordFn,
    });
  } catch {
    threw = true;
  }
  assert("例外非伝播: 両方失敗してもthrowしない", threw === false);
}

// ---------------------------------------------------------------------------
// _twoPhaseRace: 2フェーズ画像生成レース
// テスト用に priorityMs を短くして動作を検証する
// ---------------------------------------------------------------------------
console.log("\n[_twoPhaseRace]");

// ヘルパー: 指定ms後に解決/拒否するファクトリ関数
const delayed = (ms, value) => () =>
  new Promise((resolve) => setTimeout(() => resolve(value), ms));
const delayedReject = (ms, msg) => () =>
  new Promise((_, reject) => setTimeout(() => reject(new Error(msg)), ms));

const GEMINI_IMG  = { source: "gemini",      imageData: "g", mimeType: "image/png" };
const POLLI_IMG   = { source: "pollinations", imageData: "p", mimeType: "image/jpeg" };

{
  // Phase1: Geminiがウィンドウ内（100ms < 500ms）に到着 → Gemini採用
  const result = await _twoPhaseRace(delayed(100, GEMINI_IMG), delayed(200, POLLI_IMG), 500);
  assert("Phase1: Geminiがウィンドウ内に到着した場合はGeminiを採用", result.source === "gemini");
}

{
  // Phase2: Geminiがウィンドウ超過（800ms > 500ms）→ Pollinations（既に完了済み）を即返却
  const result = await _twoPhaseRace(delayed(800, GEMINI_IMG), delayed(50, POLLI_IMG), 500);
  assert("Phase2: Geminiがウィンドウ超過時はPollinationsを採用", result.source === "pollinations");
}

{
  // Phase2: Phase2開始後もGeminiがPollinationsより先に到着 → Gemini採用
  // Gemini=600ms（ウィンドウ500msを超過するが、Phase2ではPollinationsの800msより先着）
  const result = await _twoPhaseRace(delayed(600, GEMINI_IMG), delayed(800, POLLI_IMG), 500);
  assert("Phase2: ウィンドウ超過後もGeminiがPollinationsより先ならGeminiを採用", result.source === "gemini");
}

{
  // Phase1でGemini失敗 → Phase2でPollinationsを採用
  const result = await _twoPhaseRace(delayedReject(50, "quota exceeded"), delayed(200, POLLI_IMG), 500);
  assert("Phase1: Gemini失敗時はPhase2でPollinationsを採用", result.source === "pollinations");
}

{
  // 両方失敗 → エラーをthrow
  let threw = false;
  try {
    await _twoPhaseRace(delayedReject(50, "Gemini error"), delayedReject(100, "Pollinations error"), 500);
  } catch {
    threw = true;
  }
  assert("両方失敗時はエラーをthrowする", threw);
}

// ---------------------------------------------------------------------------
// _resolveImageModel: 画像生成モデルの記憶・自動フォールバック
// ---------------------------------------------------------------------------
console.log("\n[_resolveImageModel]");

// ヘルパー: 単一キーのみを扱う最小KVモック（RATE_KVの代替）
function makeMockKv(initialValue) {
  let value = initialValue !== undefined ? initialValue : null;
  let putCount = 0;
  return {
    async get() { return value; },
    async put(_key, v) { value = v; putCount++; },
    _value() { return value; },
    _putCount() { return putCount; },
  };
}

function cascadeError(msg) {
  const e = new Error(msg);
  e.cascade = true;
  return e;
}

{
  // 正常系: KV空 → candidates[0]を使用、modelSwitchはnull（KV書き込みは行われ基準値が確立する）
  const kv = makeMockKv();
  const calls = [];
  const callModel = async (model) => { calls.push(model); return { source: "gemini", model }; };
  const result = await _resolveImageModel(kv, ["model-a", "model-b"], callModel);
  assert("KV空: candidates[0]が呼ばれる", calls.length === 1 && calls[0] === "model-a");
  assert("KV空: modelSwitchはnull", result.modelSwitch === null);
  assert("KV空: 成功モデルがKVに書き込まれる（基準値確立）", kv._value() === "model-a");
}

{
  // 正常系: 記憶済みモデルが成功 → そのモデルを最優先・KV書き込みなし・modelSwitchはnull
  const kv = makeMockKv("model-b");
  const calls = [];
  const callModel = async (model) => { calls.push(model); return { source: "gemini", model }; };
  const result = await _resolveImageModel(kv, ["model-a", "model-b"], callModel);
  assert("記憶済みモデル優先: 記憶値が最初に呼ばれる", calls.length === 1 && calls[0] === "model-b");
  assert("記憶済みモデル成功: modelSwitchはnull", result.modelSwitch === null);
  assert("記憶済みモデル成功: KVへの再書き込みは発生しない", kv._putCount() === 0);
}

{
  // 正常系: 記憶済みモデルがcascadeエラー→次の候補が成功 → KV更新+modelSwitch={from,to}
  const kv = makeMockKv("model-a");
  const calls = [];
  const callModel = async (model) => {
    calls.push(model);
    if (model === "model-a") throw cascadeError("model-a not found");
    return { source: "gemini", model };
  };
  const result = await _resolveImageModel(kv, ["model-a", "model-b", "model-c"], callModel);
  assert("記憶済みモデル失敗: 記憶値→次候補の順で呼ばれる", JSON.stringify(calls) === JSON.stringify(["model-a", "model-b"]));
  assert("記憶済みモデル失敗: modelSwitchが{from,to}を返す",
    result.modelSwitch?.from === "model-a" && result.modelSwitch?.to === "model-b");
  assert("記憶済みモデル失敗: KVが新しいモデルに更新される", kv._value() === "model-b");
}

{
  // 境界値: コールドスタート（KV空）かつ最初の候補が即cascade失敗 → KV書き込み+modelSwitchが正しく発火する
  const kv = makeMockKv();
  const callModel = async (model) => {
    if (model === "model-a") throw cascadeError("model-a not found");
    return { source: "gemini", model };
  };
  const result = await _resolveImageModel(kv, ["model-a", "model-b"], callModel);
  assert("コールドスタート即時カスケード: modelSwitchが発火する",
    result.modelSwitch?.from === "model-a" && result.modelSwitch?.to === "model-b");
  assert("コールドスタート即時カスケード: KVが更新される", kv._value() === "model-b");
}

{
  // 境界値: 記憶値がcandidatesに存在しない → デフォルト順で試行・成功時は不要な通知をしない
  const kv = makeMockKv("old-model");
  const calls = [];
  const callModel = async (model) => { calls.push(model); return { source: "gemini", model }; };
  const result = await _resolveImageModel(kv, ["model-a", "model-b"], callModel);
  assert("記憶値が候補外: candidates[0]から試行される", calls.length === 1 && calls[0] === "model-a");
  assert("記憶値が候補外: cascadeしていないのでmodelSwitchはnull", result.modelSwitch === null);
  assert("記憶値が候補外: KVは有効な候補に補正される", kv._value() === "model-a");
}

{
  // 境界値: kv=null（env未指定相当）→ ステートレスに動作し、put呼び出しでエラーにならない
  const callModel = async (model) => ({ source: "gemini", model });
  const result = await _resolveImageModel(null, ["model-a", "model-b"], callModel);
  assert("kv=null: 正常に解決される", result.model === "model-a");
  assert("kv=null: modelSwitchはnull", result.modelSwitch === null);
}

{
  // エラー系: 全候補がcascade失敗 → err.allExhausted === true
  const callModel = async (model) => { throw cascadeError(`${model} not found`); };
  let caught = null;
  try {
    await _resolveImageModel(makeMockKv(), ["model-a", "model-b"], callModel);
  } catch (e) {
    caught = e;
  }
  assert("全候補失敗: エラーがthrowされる", caught !== null);
  assert("全候補失敗: allExhausted === true", caught?.allExhausted === true);
}

{
  // エラー系: 非cascadeエラー（429相当）→ 即throw・残りの候補を試さない
  const calls = [];
  const callModel = async (model) => {
    calls.push(model);
    throw new Error(`${model} quota exceeded`);
  };
  let caught = null;
  try {
    await _resolveImageModel(makeMockKv(), ["model-a", "model-b"], callModel);
  } catch (e) {
    caught = e;
  }
  assert("非cascadeエラー: 即throwされる", caught !== null && caught.message.includes("quota exceeded"));
  assert("非cascadeエラー: 残りの候補を試さない", calls.length === 1 && calls[0] === "model-a");
}

// ---------------------------------------------------------------------------
// _selectFromCandidates: テキストモデルのコスト最適化スコアリング
// ---------------------------------------------------------------------------
console.log("\n[_selectFromCandidates]");

{
  // 正常系: flash-lite が flash より優先される（liteボーナス+5）
  const result = _selectFromCandidates(["gemini-2.5-flash", "gemini-2.5-flash-lite"]);
  assert("flash-lite が flash より優先される", result === "gemini-2.5-flash-lite");
}

{
  // 正常系: 低バージョンが高バージョンより優先される（バージョンスコアの反転）
  const result = _selectFromCandidates(["gemini-3.5-flash", "gemini-2.5-flash"]);
  assert("gemini-2.5-flash が gemini-3.5-flash より優先される", result === "gemini-2.5-flash");
}

{
  // 正常系: flash が pro より優先される（flashボーナス+20）
  const result = _selectFromCandidates(["gemini-2.5-pro", "gemini-2.5-flash"]);
  assert("gemini-2.5-flash が gemini-2.5-pro より優先される", result === "gemini-2.5-flash");
}

{
  // 正常系: 3モデル全揃い → flash-lite が最優先
  const result = _selectFromCandidates(["gemini-3.5-flash", "gemini-2.5-flash", "gemini-2.5-flash-lite"]);
  assert("3モデル全揃い: gemini-2.5-flash-lite が最優先", result === "gemini-2.5-flash-lite");
}

{
  // 正常系: flash-lite のみ → flash-lite を返す
  const result = _selectFromCandidates(["gemini-2.5-flash-lite"]);
  assert("候補が flash-lite 1件のみ: flash-lite を返す", result === "gemini-2.5-flash-lite");
}

{
  // 境界値: preview モデルは非 preview より低スコア
  const result = _selectFromCandidates(["gemini-2.5-flash-preview", "gemini-2.5-flash-lite"]);
  assert("preview より非 preview を優先する", result === "gemini-2.5-flash-lite");
}

{
  // 境界値: flash-lite が廃止されて flash のみ残った場合
  const result = _selectFromCandidates(["gemini-3.5-flash", "gemini-2.5-flash"]);
  assert("flash-lite 廃止時: gemini-2.5-flash に自動フォールバック", result === "gemini-2.5-flash");
}

{
  // 境界値: 候補が空 → フォールバック文字列を返す
  const result = _selectFromCandidates([]);
  assert("候補が空: フォールバック文字列を返す", typeof result === "string" && result.length > 0);
  assert("候補が空: FALLBACK_TEXT_MODELと一致する", result === FALLBACK_TEXT_MODEL);
}

{
  // 境界値: Discovery API呼び出し自体が失敗した場合、selectBestModel()はFALLBACK_TEXT_MODELを返す
  // （2026-08: この保険用の値もgemini-2.5-flash-liteをハードコードしていたところ、実際に
  // そのモデルが廃止されていたと判明。revision_log.md参照）
  _resetModelCacheForTest();
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("network down"); };
  const result = await selectBestModel("test-key", null, null);
  globalThis.fetch = origFetch;
  assert("Discovery API失敗時（キャッシュなし）: FALLBACK_TEXT_MODELを返す", result === FALLBACK_TEXT_MODEL);
}

{
  // 正常系: Discovery応答が正常ならスコアリングで選び、KVに記憶する（改修後も従来どおり）
  _resetModelCacheForTest();
  const kv = makeKvMock();
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ models: [
    { name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] },
    { name: "models/gemini-2.5-flash-lite", supportedGenerationMethods: ["generateContent"] },
  ] }) });
  const result = await selectBestModel("test-key", kv, null);
  globalThis.fetch = origFetch;
  assert("Discovery正常時: スコアリングで選ばれる（flash-lite）", result === "gemini-2.5-flash-lite");
  assert("Discovery正常時: KVに記憶される", kv.store["text-model:active"] === "gemini-2.5-flash-lite");
}

{
  // 【2026-10回帰】Discovery応答がエラーJSON（地域制限等・models無し）のとき、固定の
  // FALLBACK_TEXT_MODELではなくKVに記憶した直前の有効モデルを使う
  _resetModelCacheForTest();
  const kv = makeKvMock();
  kv.store["text-model:active"] = "gemini-flash-lite-latest";
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ error: { message: "User location is not supported for the API use." } }) });
  const result = await selectBestModel("test-key", kv, null);
  globalThis.fetch = origFetch;
  assert("Discovery 400エラー時: KVの直前有効モデルを使う", result === "gemini-flash-lite-latest");
  assert("Discovery 400エラー時: FALLBACK_TEXT_MODELを使わない", result !== FALLBACK_TEXT_MODEL);
}

{
  // 境界値: Discovery応答がokでもmodelsが空（generateContent対応0件）なら失敗扱い → KVを使う
  _resetModelCacheForTest();
  const kv = makeKvMock();
  kv.store["text-model:active"] = "gemini-flash-lite-latest";
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ models: [] }) });
  const result = await selectBestModel("test-key", kv, null);
  globalThis.fetch = origFetch;
  assert("Discovery models空: KVの直前有効モデルを使う", result === "gemini-flash-lite-latest");
}

{
  // 境界値: 失敗時にKVもキャッシュも空なら、最後の手段としてFALLBACK_TEXT_MODEL
  _resetModelCacheForTest();
  const kv = makeKvMock();
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 500, text: async () => "{}" });
  const result = await selectBestModel("test-key", kv, null);
  globalThis.fetch = origFetch;
  assert("Discovery失敗・KV空・キャッシュ空: FALLBACK_TEXT_MODELを最後の手段として返す", result === FALLBACK_TEXT_MODEL);
}

{
  // 境界値: KVが空でも、直前の成功によるメモリキャッシュがあればそれを使う（KVより後の優先順位）
  // キャッシュの有効期限（1時間）を過ぎてから失敗させ、失敗パスでキャッシュに戻ることを検証する
  _resetModelCacheForTest();
  const origFetch = globalThis.fetch;
  const origNow = Date.now;
  const t0 = origNow();
  Date.now = () => t0;
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ models: [
    { name: "models/gemini-2.5-flash-lite", supportedGenerationMethods: ["generateContent"] },
  ] }) });
  await selectBestModel("test-key", null, null);
  Date.now = () => t0 + 2 * 60 * 60 * 1000;
  globalThis.fetch = async () => ({ ok: false, status: 400, text: async () => "{}" });
  const result = await selectBestModel("test-key", null, null);
  globalThis.fetch = origFetch;
  Date.now = origNow;
  assert("Discovery失敗・KV空・キャッシュ期限切れ: 期限切れでも直前の有効モデル（キャッシュ）を使う", result === "gemini-2.5-flash-lite");
}

{
  // 【回帰】旧スコア式（score += major*3+minor）では gemini-3.5-flash(44) が gemini-2.5-flash(41) に勝っていた
  // 新スコア式では gemini-2.5-flash が勝つことを確認
  const result = _selectFromCandidates(["gemini-3.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-flash"]);
  assert("【回帰】旧スコア式で選ばれていた gemini-3.5-flash が最優先にならない",
    result !== "gemini-3.5-flash");
  assert("【回帰】gemini-2.5-flash-lite が選ばれる", result === "gemini-2.5-flash-lite");
}

// ---------------------------------------------------------------------------
// incrementUsageKv: KV日次集計
// ---------------------------------------------------------------------------
console.log("\n[incrementUsageKv]");

function makeKvMock() {
  const store = {};
  return {
    store,
    async get(key) { return store[key] ?? null; },
    async put(key, val) { store[key] = val; },
  };
}

{
  // 正常系: テキストトークンが集計される
  const kv = makeKvMock();
  await incrementUsageKv(kv, "text", 100, "gemini-2.5-flash-lite");
  const today = new Date().toISOString().slice(0, 10);
  const stored = JSON.parse(kv.store[`usage:${today}`]);
  assert("textCalls が 1 になる",  stored.textCalls  === 1);
  assert("textTokens が 100 になる", stored.textTokens === 100);
  assert("textModel が記録される",  stored.textModel  === "gemini-2.5-flash-lite");
}

{
  // 正常系: 画像トークンが集計される（imageModelも記録される）
  const kv = makeKvMock();
  await incrementUsageKv(kv, "image", 500, "gemini-2.5-flash-image");
  const today = new Date().toISOString().slice(0, 10);
  const stored = JSON.parse(kv.store[`usage:${today}`]);
  assert("imageCalls が 1 になる",   stored.imageCalls  === 1);
  assert("imageTokens が 500 になる", stored.imageTokens === 500);
  assert("imageModel が記録される",  stored.imageModel  === "gemini-2.5-flash-image");
  assert("textCalls は undefined",    stored.textCalls   === undefined);
}

{
  // 正常系: resolvedModel 指定時は textModelResolved が記録される
  const kv = makeKvMock();
  await incrementUsageKv(kv, "text", 100, "gemini-flash-lite-latest", "gemini-2.5-flash-lite-001");
  const today = new Date().toISOString().slice(0, 10);
  const stored = JSON.parse(kv.store[`usage:${today}`]);
  assert("textModel はエイリアス名のまま",     stored.textModel         === "gemini-flash-lite-latest");
  assert("textModelResolved に解決済み名が入る", stored.textModelResolved === "gemini-2.5-flash-lite-001");
}

{
  // 正常系: resolvedModel 指定時は imageModelResolved が記録される
  const kv = makeKvMock();
  await incrementUsageKv(kv, "image", 500, "gemini-2.5-flash-image", "gemini-2.5-flash-image-001");
  const today = new Date().toISOString().slice(0, 10);
  const stored = JSON.parse(kv.store[`usage:${today}`]);
  assert("imageModelResolved に解決済み名が入る", stored.imageModelResolved === "gemini-2.5-flash-image-001");
}

{
  // 境界値: resolvedModel 未指定（省略）のときは textModelResolved を書き込まない
  const kv = makeKvMock();
  await incrementUsageKv(kv, "text", 100, "gemini-2.5-flash-lite");
  const today = new Date().toISOString().slice(0, 10);
  const stored = JSON.parse(kv.store[`usage:${today}`]);
  assert("resolvedModel 未指定なら textModelResolved は undefined", stored.textModelResolved === undefined);
}

{
  // 境界値: 一度 resolvedModel が記録された後、次回 resolvedModel なしで呼んでも前回値を保持する
  const kv = makeKvMock();
  await incrementUsageKv(kv, "text", 100, "gemini-flash-lite-latest", "gemini-2.5-flash-lite-001");
  await incrementUsageKv(kv, "text", 100, "gemini-flash-lite-latest");
  const today = new Date().toISOString().slice(0, 10);
  const stored = JSON.parse(kv.store[`usage:${today}`]);
  assert("resolvedModel 省略時も前回値を保持する", stored.textModelResolved === "gemini-2.5-flash-lite-001");
}

{
  // 正常系: 複数回の呼び出しで累積される
  const kv = makeKvMock();
  await incrementUsageKv(kv, "text", 100, "gemini-2.5-flash-lite");
  await incrementUsageKv(kv, "text", 200, "gemini-2.5-flash-lite");
  const today = new Date().toISOString().slice(0, 10);
  const stored = JSON.parse(kv.store[`usage:${today}`]);
  assert("textCalls が 2 に累積される",   stored.textCalls  === 2);
  assert("textTokens が 300 に累積される", stored.textTokens === 300);
}

{
  // 境界値: tokens が 0 のとき KV に書き込まない
  const kv = makeKvMock();
  await incrementUsageKv(kv, "text", 0, "gemini-2.5-flash-lite");
  const today = new Date().toISOString().slice(0, 10);
  assert("tokens=0 のとき KV は空のまま", kv.store[`usage:${today}`] === undefined);
}

{
  // 境界値: kv が null のとき例外を投げない
  let threw = false;
  try { await incrementUsageKv(null, "text", 100, "gemini-2.5-flash-lite"); }
  catch { threw = true; }
  assert("kv=null でも例外を投げない", !threw);
}

// ---------------------------------------------------------------------------
// incrementCpuTimeKv: CPU時間のステップ別KV日次集計（Bug#32）
// ---------------------------------------------------------------------------
console.log("\n[incrementCpuTimeKv]");
{
  // 正常系: 1回呼び出しでcalls/totalMs/maxMsが記録される
  const kv = makeKvMock();
  await incrementCpuTimeKv(kv, "research", 12.5);
  const today = new Date().toISOString().slice(0, 10);
  const stored = JSON.parse(kv.store[`cpu-time:${today}`]);
  assert("calls が 1 になる",   stored.research.calls   === 1);
  assert("totalMs が 12.5 になる", stored.research.totalMs === 12.5);
  assert("maxMs が 12.5 になる",   stored.research.maxMs   === 12.5);
}
{
  // 正常系: 複数回の呼び出しでcalls/totalMsが累積され、maxMsは最大値を保持する
  const kv = makeKvMock();
  await incrementCpuTimeKv(kv, "generate", 10);
  await incrementCpuTimeKv(kv, "generate", 30);
  await incrementCpuTimeKv(kv, "generate", 20);
  const today = new Date().toISOString().slice(0, 10);
  const stored = JSON.parse(kv.store[`cpu-time:${today}`]);
  assert("calls が 3 に累積される",   stored.generate.calls   === 3);
  assert("totalMs が 60 に累積される", stored.generate.totalMs === 60);
  assert("maxMs が最大値(30)を保持する", stored.generate.maxMs   === 30);
}
{
  // 正常系: 異なるstep名は別々のフィールドに集計される
  const kv = makeKvMock();
  await incrementCpuTimeKv(kv, "research", 10);
  await incrementCpuTimeKv(kv, "generate", 20);
  const today = new Date().toISOString().slice(0, 10);
  const stored = JSON.parse(kv.store[`cpu-time:${today}`]);
  assert("research と generate が独立して記録される", stored.research.totalMs === 10 && stored.generate.totalMs === 20);
}
{
  // 境界値: ms=0（非常に速い処理）でも呼び出し回数として記録される
  // （incrementUsageKvのtokens<=0スキップとは異なり、0msは正当な計測値のためスキップしない）
  const kv = makeKvMock();
  await incrementCpuTimeKv(kv, "shrinkImage", 0);
  const today = new Date().toISOString().slice(0, 10);
  const stored = JSON.parse(kv.store[`cpu-time:${today}`]);
  assert("ms=0でもcallsが1に記録される", stored.shrinkImage.calls === 1);
}
{
  // 境界値: kv が null のとき例外を投げない
  let threw = false;
  try { await incrementCpuTimeKv(null, "research", 10); }
  catch { threw = true; }
  assert("kv=null でも例外を投げない", !threw);
}

// ---------------------------------------------------------------------------
// recordCpuCheckpoint: console.log + 任意でKV集計の共通ヘルパー（Bug#32）
// ---------------------------------------------------------------------------
console.log("\n[recordCpuCheckpoint]");
{
  // 正常系: kv指定時はincrementCpuTimeKv()経由でKVに記録される
  const kv = makeKvMock();
  await recordCpuCheckpoint("research", 15.5, kv);
  const today = new Date().toISOString().slice(0, 10);
  const stored = JSON.parse(kv.store[`cpu-time:${today}`]);
  assert("kv指定時: KVに記録される", stored.research.calls === 1 && stored.research.totalMs === 15.5);
}
{
  // 境界値: kv省略時はKVに何も書き込まれず、例外も投げない
  let threw = false;
  const kv = makeKvMock();
  try { await recordCpuCheckpoint("snsPost", 200); }
  catch { threw = true; }
  const today = new Date().toISOString().slice(0, 10);
  assert("kv省略時: 例外を投げない", !threw);
  assert("kv省略時: 呼び出し元のkvには書き込まれない（別インスタンスなので当然未使用）", kv.store[`cpu-time:${today}`] === undefined);
}
{
  // 正常系: 複数ステップをそれぞれ独立して記録できる
  const kv = makeKvMock();
  await recordCpuCheckpoint("research", 10, kv);
  await recordCpuCheckpoint("generate", 20, kv);
  const today = new Date().toISOString().slice(0, 10);
  const stored = JSON.parse(kv.store[`cpu-time:${today}`]);
  assert("research と generate が独立して記録される", stored.research.totalMs === 10 && stored.generate.totalMs === 20);
}

// ---------------------------------------------------------------------------
// _deferOrAwait: 「ctxがあればctx.waitUntil()・なければawait」の共通ヘルパー
// （Bug#32追加調査。handleResearch()/handleGenerate()/_recordBackTextureDecodeCpu()/
// runBot()のshrinkImage計測の4箇所で使う重複パターンを集約した）
// ---------------------------------------------------------------------------
console.log("\n[_deferOrAwait]");
{
  // ctxあり: 解決しないPromiseでもハングせず返り、ctx.waitUntil()に委譲される
  const waited = [];
  const mockCtx = { waitUntil(p) { waited.push(p); } };
  const hanging = new Promise(() => {});

  let threw = false;
  try {
    await _deferOrAwait(hanging, mockCtx);
  } catch {
    threw = true;
  }

  assert("ctxあり: 解決しないPromiseでもハングせず返る", !threw);
  assert("ctxあり: 渡したPromiseがそのままctx.waitUntil()に委譲される", waited.length === 1 && waited[0] === hanging);
}
{
  // ctxなし: Promiseの解決を最後までawaitする（後方互換）。
  // setTimeout経由の非同期解決を挟むことで、実際にawaitされていることを検証する
  // （executor内で同期的にフラグを立てるとawaitの有無に関わらずtrueになってしまうため避ける）
  let settled = false;
  const p = new Promise((resolve) => setTimeout(resolve, 5)).then(() => { settled = true; });
  await _deferOrAwait(p, null);
  assert("ctxなし: Promiseの解決をawaitする", settled === true);
}

// ---------------------------------------------------------------------------
// _recordBackTextureDecodeCpu: /suzuri-createハンドラーのsuzuriCreate-backTextureDecode
// 計測をctx.waitUntil()で背景化するヘルパー（Bug#32追加調査の横展開）
// ---------------------------------------------------------------------------
console.log("\n[_recordBackTextureDecodeCpu]");
{
  // ctxあり: put()が永久に解決しなくてもハングせず返り、ctx.waitUntil()に委譲される
  const hangingKv = {
    async get() { return null; },
    async put(key) {
      if (key.startsWith("cpu-time:")) return new Promise(() => {});
    },
  };
  const waited = [];
  const mockCtx = { waitUntil(p) { waited.push(p); } };

  let threw = false;
  try {
    await _recordBackTextureDecodeCpu(12.3, { RATE_KV: hangingKv }, mockCtx);
  } catch {
    threw = true;
  }

  assert("ctxあり: put()が解決しなくてもハングせず返る", !threw);
  assert("ctxあり: ctx.waitUntil()が呼ばれる", waited.length === 1);
}
{
  // ctxなし: 従来通りKV書き込み完了までawaitされ、KVに実際に記録される（後方互換の確認）
  const kv = makeKvMock();
  await _recordBackTextureDecodeCpu(20, { RATE_KV: kv });
  const today = new Date().toISOString().slice(0, 10);
  const stored = JSON.parse(kv.store[`cpu-time:${today}`] ?? "{}");
  assert("ctxなし: 応答が返るまでにKVへ書き込まれている", stored["suzuriCreate-backTextureDecode"]?.calls === 1);
}

// ---------------------------------------------------------------------------
// _recordAutoCropCpu: /generateハンドラーの生成後自動トリミング計測を
// ctx.waitUntil()で背景化するヘルパー（_recordBackTextureDecodeCpuと同じパターン）
// ---------------------------------------------------------------------------
console.log("\n[_recordAutoCropCpu]");
{
  // ctxあり: put()が永久に解決しなくてもハングせず返り、ctx.waitUntil()に委譲される
  const hangingKv = {
    async get() { return null; },
    async put(key) {
      if (key.startsWith("cpu-time:")) return new Promise(() => {});
    },
  };
  const waited = [];
  const mockCtx = { waitUntil(p) { waited.push(p); } };

  let threw = false;
  try {
    await _recordAutoCropCpu(45.6, { RATE_KV: hangingKv }, mockCtx);
  } catch {
    threw = true;
  }

  assert("ctxあり: put()が解決しなくてもハングせず返る", !threw);
  assert("ctxあり: ctx.waitUntil()が呼ばれる", waited.length === 1);
}
{
  // ctxなし: 従来通りKV書き込み完了までawaitされ、KVに実際に記録される（後方互換の確認）
  const kv = makeKvMock();
  await _recordAutoCropCpu(50, { RATE_KV: kv });
  const today = new Date().toISOString().slice(0, 10);
  const stored = JSON.parse(kv.store[`cpu-time:${today}`] ?? "{}");
  assert("ctxなし: 応答が返るまでにKVへ書き込まれている", stored["generate-autoCrop"]?.calls === 1);
}

// ---------------------------------------------------------------------------
// ギャラリー: toJSTDateString
// frontend/index.html と同じ実装をここで再定義してテストする
// （ブラウザ専用DOMを持たない純粋関数のため直接テスト可能）
// ---------------------------------------------------------------------------
console.log("\n[Gallery: toJSTDateString]");

// frontend/index.html の toJSTDateString と同じ実装
function toJSTDateString(date) {
  const jst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10);
}

{
  // 正常系: Bot実行時刻 UTC 10:00 → JST 19:00（同日）
  const d = new Date("2026-04-13T10:00:00Z");
  assert("UTC 10:00 → JST 19:00（同日: 2026-04-13）", toJSTDateString(d) === "2026-04-13");
}

{
  // 境界値: UTC 15:00 → JST 翌日 00:00（日付変わる）
  const d = new Date("2026-04-13T15:00:00Z");
  assert("UTC 15:00 → JST 翌日（2026-04-14）", toJSTDateString(d) === "2026-04-14");
}

{
  // 境界値: UTC 14:59 → JST 23:59（まだ当日）
  const d = new Date("2026-04-13T14:59:00Z");
  assert("UTC 14:59 → JST 23:59（当日のまま: 2026-04-13）", toJSTDateString(d) === "2026-04-13");
}

{
  // フォーマット: YYYY-MM-DD（ゼロ埋め）
  const d = new Date("2026-01-05T00:00:00Z");
  assert("フォーマット YYYY-MM-DD（ゼロ埋め）", /^\d{4}-\d{2}-\d{2}$/.test(toJSTDateString(d)));
}

// ---------------------------------------------------------------------------
// ギャラリー: 日付候補生成ロジック
// loadGallery() 内のループを抽出してテスト（DOM不要・副作用なし）
// ---------------------------------------------------------------------------
console.log("\n[Gallery: 日付候補生成]");

function makeGalleryCandidates(todayUtc, days = 14) {
  const candidates = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(todayUtc);
    d.setDate(todayUtc.getDate() - i);
    candidates.push(`bot/${toJSTDateString(d)}`);
  }
  return candidates;
}

{
  // Bot実行日（UTC 10:00 = JST 19:00）の前後を確認
  const today = new Date("2026-04-13T10:00:00Z");
  const candidates = makeGalleryCandidates(today);

  assert("14件の候補を生成", candidates.length === 14);
  assert("先頭が最新日 bot/2026-04-13", candidates[0] === "bot/2026-04-13");
  assert("末尾が13日前 bot/2026-03-31", candidates[13] === "bot/2026-03-31");
  assert("全て bot/ プレフィックス", candidates.every(c => c.startsWith("bot/")));
  assert("全て YYYY-MM-DD フォーマット", candidates.every(c => /^bot\/\d{4}-\d{2}-\d{2}$/.test(c)));
  assert("重複なし", new Set(candidates).size === candidates.length);
}

{
  // UTC 15:00（= JST 翌日 00:00）では先頭日が1日ずれる
  const today = new Date("2026-04-13T15:00:00Z");
  const candidates = makeGalleryCandidates(today);
  assert("UTC 15:00 時点では先頭が JST 翌日（2026-04-14）", candidates[0] === "bot/2026-04-14");
}

// ---------------------------------------------------------------------------
// ギャラリー: フィルタリングロジック
// loadGallery() のfetch+フィルタ部分を純粋関数として抽出してテスト
// ---------------------------------------------------------------------------
console.log("\n[Gallery: フィルタリングロジック]");

// loadGallery() の fetch+filter 相当（DOM・実fetch不要）
async function simulateGalleryFilter(candidates, mockMetas) {
  const results = await Promise.all(
    candidates.map(id => {
      const meta = mockMetas[id];
      return meta ? { id, meta } : null;
    })
  );
  return results.filter(Boolean);
}

{
  // 1件だけ存在する場合
  const candidates = makeGalleryCandidates(new Date("2026-04-13T10:00:00Z"));
  const valid = await simulateGalleryFilter(candidates, {
    "bot/2026-04-13": { theme: "決闘の日", products: [{ slug: "t-shirt" }] },
  });
  assert("1件存在 → valid.length === 1", valid.length === 1);
  assert("正しい id が返る", valid[0].id === "bot/2026-04-13");
  assert("テーマが含まれる", valid[0].meta.theme === "決闘の日");
}

{
  // 全件404 → ギャラリー非表示（valid.length === 0）
  const candidates = makeGalleryCandidates(new Date("2026-04-13T10:00:00Z"));
  const valid = await simulateGalleryFilter(candidates, {});
  assert("全件404 → valid.length === 0（ギャラリー非表示）", valid.length === 0);
}

{
  // products:[] の日もカードに含まれる（バックグラウンドでSUZURI登録対象）
  const candidates = makeGalleryCandidates(new Date("2026-04-13T10:00:00Z"));
  const valid = await simulateGalleryFilter(candidates, {
    "bot/2026-04-13": { theme: "決闘の日", products: [] },
  });
  assert("products:[] でもカードに含まれる", valid.length === 1);
  assert("products:[] の日は registerGalleryItemInBackground 対象",
    !(valid[0].meta.products?.length > 0));
}

{
  // 複数日にデータがある場合、全件返す
  const candidates = makeGalleryCandidates(new Date("2026-04-13T10:00:00Z"));
  const valid = await simulateGalleryFilter(candidates, {
    "bot/2026-04-13": { theme: "決闘の日",  products: [{ slug: "t-shirt" }] },
    "bot/2026-04-12": { theme: "別の記念日", products: [{ slug: "sticker" }] },
  });
  assert("複数日 → 全件返す", valid.length === 2);
  assert("順序: 先頭が最新日", valid[0].id === "bot/2026-04-13");
}


// ---------------------------------------------------------------------------
// pickEatingAction
// ---------------------------------------------------------------------------
console.log("\n[pickEatingAction]");
{
  // null / 空文字 は常に null
  assert("null を渡すと null を返す", pickEatingAction(null) === null);
  assert("空文字を渡すと null を返す", pickEatingAction("") === null);
}

{
  // 全角文字を含む場合は null（Pollinations ASCII 制約の 2重チェック）
  assert("全角を含む場合は null", pickEatingAction("カレー") === null);
  assert("混在文字（ASCII+全角）も null", pickEatingAction("Curry カレー") === null);
}

{
  // 有効な foodItem は確率的に action 文字列または null を返す
  // 1000回試行して action が返ることを確認（全件 null になる確率は 0.7^1000 ≈ 0）
  const results = Array.from({ length: 1000 }, () => pickEatingAction("Curry Rice"));
  const actions = results.filter(v => v !== null);
  assert("有効な foodItem で 1000回中 1件以上 action が返る", actions.length > 0);
  assert("action は文字列", actions.every(v => typeof v === "string"));
  assert("action に foodItem が含まれる", actions.every(v => v.includes("Curry Rice")));
  assert("action は ASCII のみ（Pollinations プロンプトに安全）",
    actions.every(v => /^[\x20-\x7E]+$/.test(v)));
  // 30% ± 10% 程度の出現率であることを確認（統計的に余裕を持たせた範囲）
  const rate = actions.length / 1000;
  assert(`出現率が 20%〜40% の範囲内 (実測: ${(rate * 100).toFixed(1)}%)`,
    rate >= 0.20 && rate <= 0.40);
}

{
  // 全 4 パターンが 5000 回試行で出現すること
  const seen = new Set();
  for (let i = 0; i < 5000; i++) {
    const a = pickEatingAction("Chocolate");
    if (a !== null) seen.add(a.split(",")[0].trim()); // action 先頭フレーズで識別
  }
  assert("5000回試行で全4パターンが出現する", seen.size === 4);
}

// ---------------------------------------------------------------------------
// [shouldRegisterGalleryItem] ギャラリーバックグラウンド登録の重複防止ロジック
// frontend/index.html loadGallery() の条件を純粋関数として検証
// ---------------------------------------------------------------------------
console.log("\n[shouldRegisterGalleryItem]");

const ALL_SUZURI_SLUGS_TEST = ["t-shirt", "sticker", "can-badge", "acrylic-keychain"];
function allSuzuriProductsRegistered(products) {
  const registered = new Set((products ?? []).map(p => p.slug));
  return ALL_SUZURI_SLUGS_TEST.every(s => registered.has(s));
}
// production logic: !allSuzuriProductsRegistered(products) && id !== currentPageId
function shouldRegisterGalleryItem(id, currentPageId, products) {
  return !allSuzuriProductsRegistered(products) && id !== currentPageId;
}

const ALL_4 = ALL_SUZURI_SLUGS_TEST.map(slug => ({ slug }));

assert(
  "products未登録かつ別のidは登録すべき",
  shouldRegisterGalleryItem("bot/2026-04-18", "bot/2026-04-19", []) === true
);
assert(
  "products未登録でも現在表示中のidは登録しない（loadSharedImageに委譲）",
  shouldRegisterGalleryItem("bot/2026-04-19", "bot/2026-04-19", []) === false
);
assert(
  "全4商品登録済みは登録しない",
  shouldRegisterGalleryItem("bot/2026-04-18", null, ALL_4) === false
);
assert(
  "currentPageIdがnull（通常ページ）は登録する",
  shouldRegisterGalleryItem("bot/2026-04-18", null, []) === true
);
assert(
  "【回帰】缶バッジ・アクキーのみ登録済みでTシャツ・ステッカーが未登録なら登録すべき",
  shouldRegisterGalleryItem("bot/2026-04-18", null, [{ slug: "can-badge" }, { slug: "acrylic-keychain" }]) === true
);
assert(
  "【回帰】1商品だけ登録済みでも残りが未登録なら登録すべき",
  shouldRegisterGalleryItem("bot/2026-04-18", null, [{ slug: "t-shirt" }]) === true
);

assert(
  "allSuzuriProductsRegistered: 全4件揃い → true",
  allSuzuriProductsRegistered(ALL_4) === true
);
assert(
  "allSuzuriProductsRegistered: 空配列 → false",
  allSuzuriProductsRegistered([]) === false
);
assert(
  "allSuzuriProductsRegistered: 3件（t-shirt欠け）→ false",
  allSuzuriProductsRegistered([{ slug: "sticker" }, { slug: "can-badge" }, { slug: "acrylic-keychain" }]) === false
);
assert(
  "allSuzuriProductsRegistered: undefined → false",
  allSuzuriProductsRegistered(undefined) === false
);

// ---------------------------------------------------------------------------
// buildDescription
// ---------------------------------------------------------------------------
console.log("\n[buildDescription]");
{
  // 固定タイムスタンプ: 2026-04-19 10:00 UTC = 日本時間 2026-04-19 19:00（4月19日）
  // 期限: +14日 = 2026-05-03（5月3日）
  const NOW = Date.UTC(2026, 3, 19, 10, 0, 0);

  const full = _buildDescriptionForTest("カレーの日", "説明テキスト", "bot/2026-04-19", NOW);
  assert("登録日（JST）が先頭に含まれる",          full.includes("4月19日の「カレーの日」をテーマにしました。"));
  assert("期間限定と期限日が含まれる",              full.includes("【期間限定！】5月3日（日本時間）までの販売🐱"));
  assert("descriptionブロックが含まれる",           full.includes("\n\n説明テキスト\n\n"));
  assert("r2Id付きの画像ページURLが含まれる",       full.includes("?id=bot/2026-04-19"));
  assert("固定ハッシュタグが含まれる",               full.includes("#AIイラスト #猫 #水彩画 #記念日 #にゃんバーサリー"));
  assert("テーマタグ: の日を除去して追加される",     full.includes("#カレー"));

  const noDesc = _buildDescriptionForTest("カレーの日", "", null, NOW);
  assert("descriptionなし時は空行ブロックなし",      !noDesc.includes("\n\n\n"));
  assert("r2IdなしはTOPページURL",                  noDesc.includes("https://hiroshikuze.github.io/anniversary-cat-worker/\n"));
  assert("r2Idなし時は?id=が含まれない",            !noDesc.includes("?id="));

  const noNoDhi = _buildDescriptionForTest("お花見", "", null, NOW);
  assert("テーマタグ: の日なしはそのまま追加",       noNoDhi.includes("#お花見"));

  const noTag = _buildDescriptionForTest("！！！", "", null, NOW);
  assert("テーマタグ: 記号のみは追加されない",       !noTag.includes("# ") && noTag.endsWith("#にゃんバーサリー"));

  // 月またぎ: 2026-01-20 10:00 UTC（1月20日JST）→ 期限2月3日
  const JAN = Date.UTC(2026, 0, 20, 10, 0, 0);
  const jan = _buildDescriptionForTest("テーマ", "", null, JAN);
  assert("月またぎ: 登録日1月20日",  jan.includes("1月20日の"));
  assert("月またぎ: 期限2月3日",     jan.includes("【期間限定！】2月3日（日本時間）"));
}

// ---------------------------------------------------------------------------
// normalizeKanjiChar
// ---------------------------------------------------------------------------
console.log("\n[normalizeKanjiChar]");
{
  // 有効な漢字一字 → そのまま返す
  assert("有効な漢字: 茄 → 茄", normalizeKanjiChar("茄") === "茄");
  assert("有効な漢字: 尊 → 尊", normalizeKanjiChar("尊") === "尊");
  assert("有効な漢字: 香 → 香", normalizeKanjiChar("香") === "香");
  assert("有効な漢字: 愛 → 愛", normalizeKanjiChar("愛") === "愛");
  // U+3400-U+4DBF 範囲（CJK拡張A）
  assert("CJK拡張A範囲の文字 → そのまま返す", normalizeKanjiChar("\u3400") === "\u3400");
  // U+F900-U+FAFF 範囲（CJK互換漢字）
  assert("CJK互換漢字範囲の文字 → そのまま返す", normalizeKanjiChar("\uF900") === "\uF900");
}

{
  // null / undefined / 空文字 → 😺
  assert("null → 😺", normalizeKanjiChar(null) === "😺");
  assert("undefined → 😺", normalizeKanjiChar(undefined) === "😺");
  assert("空文字 → 😺", normalizeKanjiChar("") === "😺");
}

{
  // 2文字以上 → 😺
  assert("複数文字（茄子）→ 😺", normalizeKanjiChar("茄子") === "😺");
  assert("複数文字（愛情）→ 😺", normalizeKanjiChar("愛情") === "😺");
}

{
  // 漢字以外の文字 → 😺
  assert("ひらがな（な）→ 😺", normalizeKanjiChar("な") === "😺");
  assert("カタカナ（ナ）→ 😺", normalizeKanjiChar("ナ") === "😺");
  assert("ASCII英字（A）→ 😺", normalizeKanjiChar("A") === "😺");
  assert("数字（1）→ 😺", normalizeKanjiChar("1") === "😺");
  assert("記号（@）→ 😺", normalizeKanjiChar("@") === "😺");
  assert("絵文字（😺）→ 😺", normalizeKanjiChar("😺") === "😺");
}

{
  // 前後の空白は trim してから検証する
  assert("前後スペース付き漢字（ 尊 ）→ 尊", normalizeKanjiChar(" 尊 ") === "尊");
}

// handleResearch: kanjiChar 正規化（Gemini が null を返した場合の回帰）
console.log("\n[handleResearch: kanjiChar正規化]");
{
  const makeGeminiMock = (kanjiChar) => async () =>
    new Response(JSON.stringify({
      candidates: [{
        content: { parts: [{ text: JSON.stringify({
          theme: "テスト記念日", description: "説明", visualHint: "hint",
          foodItem: null, kanjiChar, sourceUrl: "https://example.com",
        })}] },
        groundingMetadata: {},
      }],
    }), { status: 200 });

  const origFetch = globalThis.fetch;

  globalThis.fetch = makeGeminiMock(null);
  const r1 = await handleResearch({ date: "4月19日" }, "dummy-key");
  assert("Geminiがnullを返した場合: kanjiChar === '😺'", r1.kanjiChar === "😺");

  globalThis.fetch = makeGeminiMock("図");
  const r2 = await handleResearch({ date: "4月19日" }, "dummy-key");
  assert("Geminiが有効な漢字を返した場合: そのまま返す", r2.kanjiChar === "図");

  globalThis.fetch = makeGeminiMock("あ");
  const r3 = await handleResearch({ date: "4月19日" }, "dummy-key");
  assert("Geminiがひらがなを返した場合: kanjiChar === '😺'", r3.kanjiChar === "😺");

  globalThis.fetch = origFetch;
}

// handleResearch: visualHint生成指示に「テーマを猫や他の動物に擬人化しない」制約が含まれる（Bug#33）
console.log("\n[handleResearch: visualHint生成プロンプトの擬人化禁止制約]");
{
  const origFetch = globalThis.fetch;
  let capturedPrompt;

  globalThis.fetch = async (url, opts) => {
    capturedPrompt = JSON.parse(opts.body).contents[0].parts[0].text;
    return new Response(JSON.stringify({
      candidates: [{
        content: { parts: [{ text: JSON.stringify({
          theme: "草の日", description: "説明", visualHint: "grass field, wildflowers",
          foodItem: null, kanjiChar: null, sourceUrl: "https://example.com",
        })}] },
        groundingMetadata: {},
      }],
    }), { status: 200 });
  };

  await handleResearch({ date: "4月19日" }, "dummy-key");
  assert("visualHint生成指示に擬人化禁止の制約が含まれる",
    capturedPrompt.includes("テーマを猫や他の動物に擬人化しない"));

  globalThis.fetch = origFetch;
}

// handleResearch: プロンプトにthemeHook/themeHookEn生成指示が含まれる（2026-10追加）
console.log("\n[handleResearch: themeHook生成指示]");
{
  const origFetch = globalThis.fetch;
  let capturedPrompt;

  globalThis.fetch = async (url, opts) => {
    capturedPrompt = JSON.parse(opts.body).contents[0].parts[0].text;
    return new Response(JSON.stringify({
      candidates: [{
        content: { parts: [{ text: JSON.stringify({
          theme: "草の日", description: "説明", visualHint: "grass field, wildflowers",
          themeHook: "草ってかじってもいいのかにゃ？", themeHookEn: "Can I nibble on this grass?",
          foodItem: null, kanjiChar: null, sourceUrl: "https://example.com",
        })}] },
        groundingMetadata: {},
      }],
    }), { status: 200 });
  };

  const result = await handleResearch({ date: "4月19日" }, "dummy-key");
  assert("プロンプトにthemeHookフィールド名が含まれる", capturedPrompt.includes('"themeHook"'));
  assert("プロンプトにthemeHookEnフィールド名が含まれる", capturedPrompt.includes('"themeHookEn"'));
  assert("プロンプトに問いかけ・つぶやき調の指示が含まれる", capturedPrompt.includes("問いかけ・つぶやき"));
  assert("Geminiが返したthemeHookがそのまま返却される", result?.themeHook === "草ってかじってもいいのかにゃ？");
  assert("Geminiが返したthemeHookEnがそのまま返却される", result?.themeHookEn === "Can I nibble on this grass?");

  globalThis.fetch = origFetch;
}

// ---------------------------------------------------------------------------
// _generateFallbackThemeHook（季節補充フォールバック専用のthemeHook生成・2026-10追加）
// 季節補充フォールバックは静的な人手管理（kana/en/visual/style）ではなく、
// 同一テーマでも表現が変化する品質基準を満たすため例外的にGemini呼び出しで生成する
// ---------------------------------------------------------------------------
console.log("\n[_generateFallbackThemeHook]");
{
  // 正常系: Geminiが返したthemeHook/themeHookEnがそのまま返る
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/models?key=")) {
      return { ok: true, text: async () => JSON.stringify({
        models: [{ name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] }],
      }) };
    }
    return { ok: true, text: async () => JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify({
        themeHook: "この匂い、ボクのおやつかにゃ？", themeHookEn: "Is this smell my treat?",
      }) }] } }],
    }) };
  };
  _resetModelCacheForTest();
  const result = await _generateFallbackThemeHook("金木犀の季節", "今の季節を彩る金木犀", "dummy-key");
  assert("themeHookが返る", result.themeHook === "この匂い、ボクのおやつかにゃ？");
  assert("themeHookEnが返る", result.themeHookEn === "Is this smell my treat?");
  globalThis.fetch = origFetch;
}
{
  // 正常系: HTMLタグが誤って混入していても除去される（stripHtmlTags対象）
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/models?key=")) {
      return { ok: true, text: async () => JSON.stringify({
        models: [{ name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] }],
      }) };
    }
    return { ok: true, text: async () => JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify({
        themeHook: "<ruby>金木犀<rt>きんもくせい</rt></ruby>って甘いにゃ？", themeHookEn: "<b>Sweet</b>, right?",
      }) }] } }],
    }) };
  };
  _resetModelCacheForTest();
  const result = await _generateFallbackThemeHook("金木犀の季節", "今の季節を彩る金木犀", "dummy-key");
  assert("themeHookのHTMLタグが除去される", result.themeHook === "金木犀って甘いにゃ？");
  assert("themeHookEnのHTMLタグが除去される", result.themeHookEn === "Sweet, right?");
  globalThis.fetch = origFetch;
}
{
  // エラー系: API障害時はthemeHook/themeHookEnがundefinedで例外を投げない
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/models?key=")) {
      return { ok: true, text: async () => JSON.stringify({
        models: [{ name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] }],
      }) };
    }
    return { ok: false, status: 500, text: async () => "Internal Server Error" };
  };
  _resetModelCacheForTest();
  let threw = false;
  let result;
  try { result = await _generateFallbackThemeHook("金木犀の季節", "今の季節を彩る金木犀", "dummy-key"); }
  catch { threw = true; }
  assert("API障害時は例外を投げない", !threw);
  assert("themeHookはundefined", result?.themeHook === undefined);
  assert("themeHookEnはundefined", result?.themeHookEn === undefined);
  globalThis.fetch = origFetch;
}
{
  // エラー系: fetch自体が例外を投げても呼び出し元には伝播しない
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/models?key=")) {
      return { ok: true, text: async () => JSON.stringify({
        models: [{ name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] }],
      }) };
    }
    throw new Error("network down");
  };
  _resetModelCacheForTest();
  let threw = false;
  let result;
  try { result = await _generateFallbackThemeHook("金木犀の季節", "今の季節を彩る金木犀", "dummy-key"); }
  catch { threw = true; }
  assert("fetch例外時も例外を投げない", !threw);
  assert("themeHookはundefined（fetch例外時）", result?.themeHook === undefined);
  globalThis.fetch = origFetch;
}
{
  // 境界値: 2回の試行で異なる文言を返せる（固定文言にメモ化・キャッシュされていないことの確認）
  const origFetch = globalThis.fetch;
  let call = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/models?key=")) {
      return { ok: true, text: async () => JSON.stringify({
        models: [{ name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] }],
      }) };
    }
    call++;
    const hook = call === 1 ? "一言A" : "一言B";
    return { ok: true, text: async () => JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify({ themeHook: hook, themeHookEn: `hook ${call}` }) }] } }],
    }) };
  };
  _resetModelCacheForTest();
  const r1 = await _generateFallbackThemeHook("金木犀の季節", "今の季節を彩る金木犀", "dummy-key");
  const r2 = await _generateFallbackThemeHook("金木犀の季節", "今の季節を彩る金木犀", "dummy-key");
  assert("2回の呼び出しが固定文言に内部キャッシュされず、それぞれ別の応答を反映する", r1.themeHook === "一言A" && r2.themeHook === "一言B");
  globalThis.fetch = origFetch;
}
{
  // トークン使用量の記録（handleResearch()と同じパターン・2026-10追加）
  // ctxなし: 応答が返るまでにusage KVへ書き込まれている
  function makeHookFetchMockWithTokens(totalTokenCount) {
    return async (url) => {
      if (String(url).includes("/models?key=")) {
        return { ok: true, text: async () => JSON.stringify({
          models: [{ name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] }],
        }) };
      }
      return { ok: true, text: async () => JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ themeHook: "一言", themeHookEn: "hook" }) }] } }],
        usageMetadata: { totalTokenCount },
      }) };
    };
  }

  const origFetch = globalThis.fetch;
  globalThis.fetch = makeHookFetchMockWithTokens(80);
  _resetModelCacheForTest();
  const kv = makeKvMock();
  await _generateFallbackThemeHook("金木犀の季節", "今の季節を彩る金木犀", "dummy-key", { RATE_KV: kv });
  globalThis.fetch = origFetch;

  const today = new Date().toISOString().slice(0, 10);
  const usageStored = JSON.parse(kv.store[`usage:${today}`] ?? "{}");
  assert("ctxなし: 応答が返るまでにusage KVへトークン数が記録される", usageStored.textTokens === 80);
  assert("ctxなし: textCallsが1になる", usageStored.textCalls === 1);
}
{
  // ctxあり: usage KVの書き込みがctx.waitUntil()に委譲され、応答をブロックしない
  function makeHookFetchMockWithTokens(totalTokenCount) {
    return async (url) => {
      if (String(url).includes("/models?key=")) {
        return { ok: true, text: async () => JSON.stringify({
          models: [{ name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] }],
        }) };
      }
      return { ok: true, text: async () => JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ themeHook: "一言", themeHookEn: "hook" }) }] } }],
        usageMetadata: { totalTokenCount },
      }) };
    };
  }

  const origFetch = globalThis.fetch;
  globalThis.fetch = makeHookFetchMockWithTokens(80);
  _resetModelCacheForTest();

  // usage:キーのput()だけ永久にpendingにする（text-model:active書き込みは即解決させる）
  const hangingKv = {
    async get() { return null; },
    async put(key) {
      if (key.startsWith("usage:")) return new Promise(() => {});
    },
  };
  const waited = [];
  const mockCtx = { waitUntil(p) { waited.push(p); } };

  let threw = false;
  const result = await (async () => {
    try { return await _generateFallbackThemeHook("金木犀の季節", "今の季節を彩る金木犀", "dummy-key", { RATE_KV: hangingKv }, mockCtx); }
    catch { threw = true; return null; }
  })();
  globalThis.fetch = origFetch;

  assert("ctxあり: put()が解決しなくてもハングせず返る", !threw && result?.themeHook === "一言");
  assert("ctxあり: ctx.waitUntil()にusage書き込みが委譲される", waited.length === 1);
}

// ---------------------------------------------------------------------------
// generateResearchPool: 季節補充フォールバック分岐でのthemeHook配線（2026-10追加）
// ---------------------------------------------------------------------------
console.log("\n[generateResearchPool: 季節補充フォールバックのthemeHook配線]");

function makeAllNoneResearchFetchMock(themeHookResult) {
  return async (url, opts) => {
    const u = String(url);
    if (u.includes("/models?key=")) {
      return { ok: true, text: async () => JSON.stringify({
        models: [{ name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] }],
      }) };
    }
    const promptText = JSON.parse(opts.body).contents[0].parts[0].text;
    if (promptText.includes("ウィットに富んだ一言")) {
      // _generateFallbackThemeHook() からの呼び出し
      return themeHookResult();
    }
    // handleResearch()の10並列呼び出し → 全件sourceUrlKind=noneにして補充フォールバックを強制発火させる
    return { ok: true, text: async () => JSON.stringify({
      candidates: [{
        content: { parts: [{ text: JSON.stringify({ theme: "x", description: "y", sourceUrl: "" }) }] },
        groundingMetadata: { groundingChunks: [], webSearchQueries: [] },
      }],
    }) };
  };
}

function makeResearchPoolBucketMock() {
  const puts = {};
  return {
    puts,
    async get() { return null; }, // 当日プール未生成
    async put(key, val) { puts[key] = val; },
  };
}

{
  // 正常系: フォールバックエントリにthemeHook/themeHookEnが設定される
  const origFetch = globalThis.fetch;
  globalThis.fetch = makeAllNoneResearchFetchMock(() => ({
    ok: true, text: async () => JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify({
        themeHook: "この匂い、ボクのおやつかにゃ？", themeHookEn: "Is this smell my treat?",
      }) }] } }],
    }),
  }));
  _resetModelCacheForTest();
  const bucket = makeResearchPoolBucketMock();
  await generateResearchPool({ GEMINI_API_KEY: "key", IMAGE_BUCKET: bucket });
  globalThis.fetch = origFetch;

  const savedKey = Object.keys(bucket.puts).find(k => k.startsWith("research-pool/"));
  const saved = JSON.parse(bucket.puts[savedKey]);
  const fallbackEntry = saved.entries.find(e => e.isSeasonalFallback);
  assert("フォールバックエントリが存在する", !!fallbackEntry);
  assert("フォールバックエントリにthemeHookが設定される", fallbackEntry?.themeHook === "この匂い、ボクのおやつかにゃ？");
  assert("フォールバックエントリにthemeHookEnが設定される", fallbackEntry?.themeHookEn === "Is this smell my treat?");
}
{
  // エラー系: themeHook生成が失敗してもプール生成全体は成功する（themeHookはundefinedのまま）
  const origFetch = globalThis.fetch;
  globalThis.fetch = makeAllNoneResearchFetchMock(() => ({ ok: false, status: 500, text: async () => "error" }));
  _resetModelCacheForTest();
  const bucket = makeResearchPoolBucketMock();

  let threw = false;
  try {
    await generateResearchPool({ GEMINI_API_KEY: "key", IMAGE_BUCKET: bucket });
  } catch { threw = true; }
  globalThis.fetch = origFetch;

  assert("themeHook生成失敗時も例外を投げない", !threw);
  const savedKey = Object.keys(bucket.puts).find(k => k.startsWith("research-pool/"));
  assert("themeHook生成失敗時もプールは保存される", !!savedKey);
  const saved = JSON.parse(bucket.puts[savedKey]);
  const fallbackEntry = saved.entries.find(e => e.isSeasonalFallback);
  assert("themeHook生成失敗時: フォールバックエントリは存在するがthemeHookはundefined", !!fallbackEntry && fallbackEntry.themeHook === undefined);
}

// ---------------------------------------------------------------------------
// 【回帰】runBot - R2メタに kanjiChar が保存される
// ボット画像の初回訪問者がSUZURI登録する際に漢字が🐾にならないための保証
// ---------------------------------------------------------------------------
console.log("\n[runBot: R2メタにkanjiCharが保存される]");
{
  const makeEnvWithBucket = () => {
    const store = {};
    const bucket = {
      async put(key, value) { store[key] = value; },
      async get(key) {
        if (!(key in store)) return null;
        return { json: async () => JSON.parse(store[key]) };
      },
      _getMeta() {
        const key = Object.keys(store).find(k => k.endsWith("meta.json"));
        return key ? JSON.parse(store[key]) : null;
      },
    };
    return {
      bucket,
      env: {
        GEMINI_API_KEY: "test-key",
        BLUESKY_IDENTIFIER: "", BLUESKY_APP_PASSWORD: "",
        DISCORD_WEBHOOK_URL: "",
        IMAGE_BUCKET: bucket,
      },
    };
  };
  const makeGenerate = () => async () => ({
    imageData: btoa("x"), mimeType: "image/png", source: "gemini",
  });

  // 有効な漢字がR2メタに保存される
  {
    const { bucket, env } = makeEnvWithBucket();
    await runBot(
      env,
      async () => ({ theme: "記念日", description: "説明", sourceUrl: "https://example.com", kanjiChar: "塔" }),
      makeGenerate(),
    );
    const meta = bucket._getMeta();
    assert("【回帰】kanjiChar（有効な漢字）がR2メタに保存される", meta?.kanjiChar === "塔");
  }

  // kanjiChar=nullの場合もキーごと保存される（初回訪問者に🐾を渡すために必要）
  {
    const { bucket, env } = makeEnvWithBucket();
    await runBot(
      env,
      async () => ({ theme: "記念日", description: "説明", sourceUrl: "https://example.com", kanjiChar: null }),
      makeGenerate(),
    );
    const meta = bucket._getMeta();
    assert("【回帰】kanjiChar=nullもR2メタのキーとして保存される", meta !== null && "kanjiChar" in meta && meta.kanjiChar === null);
  }
}

// ---------------------------------------------------------------------------
// runBot: 生成後の自動トリミングが適用される（2026-09追加・runBot()への展開）
// ---------------------------------------------------------------------------
console.log("\n[runBot: 自動トリミング適用]");
{
  const makeEnvWithBucket = () => {
    const store = {};
    const bucket = {
      async put(key, value) { store[key] = value; },
      async get(key) {
        if (!(key in store)) return null;
        return { json: async () => JSON.parse(store[key]) };
      },
      _getImageBase64() {
        const key = Object.keys(store).find(k => k.includes("/web."));
        if (!key) return null;
        const bytes = store[key];
        return Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString("base64");
      },
    };
    return {
      bucket,
      env: {
        GEMINI_API_KEY: "test-key",
        BLUESKY_IDENTIFIER: "", BLUESKY_APP_PASSWORD: "",
        DISCORD_WEBHOOK_URL: "",
        IMAGE_BUCKET: bucket,
      },
    };
  };
  const mockResearch = async () => ({ theme: "テスト記念日", description: "説明", sourceUrl: "https://example.com" });
  const mockGenerate = async () => ({ imageData: btoa("original-image-data"), mimeType: "image/png", source: "gemini" });

  // 余白あり: トリミング後の画像がR2に保存される
  {
    const smallPixels = makeTestImage(64, 64, { top: 0.15, bottom: 0.15, left: 0.15, right: 0.15 });
    const croppedBytes = new Uint8Array([9, 9, 9]);
    const img         = { get_width: () => 1000, get_height: () => 800, free: () => {} };
    const smallImage  = { get_raw_pixels: () => smallPixels, free: () => {} };
    const croppedImage = { get_bytes: () => croppedBytes, free: () => {} };
    _setImageUtilsPhotonForTest(
      { new_from_byteslice: () => img },
      { resize: () => smallImage, crop: () => croppedImage, SamplingFilter: { Nearest: 1 } }
    );

    const { bucket, env } = makeEnvWithBucket();
    await runBot(env, mockResearch, mockGenerate);
    _setImageUtilsPhotonForTest(null);

    assert("runBot: 余白ありの場合トリミング後の画像がR2に保存される",
      bucket._getImageBase64() === Buffer.from(croppedBytes).toString("base64"));
  }

  // 余白なし（検出ボックスnull）: 元の画像がそのままR2に保存される
  {
    const smallPixels = new Uint8Array(64 * 64 * 4).fill(255); // 全面白 → 検出不可
    const img         = { get_width: () => 1000, get_height: () => 800, free: () => {} };
    const smallImage  = { get_raw_pixels: () => smallPixels, free: () => {} };
    _setImageUtilsPhotonForTest(
      { new_from_byteslice: () => img },
      { resize: () => smallImage, crop: () => { throw new Error("cropは呼ばれないはず"); }, SamplingFilter: { Nearest: 1 } }
    );

    const { bucket, env } = makeEnvWithBucket();
    await runBot(env, mockResearch, mockGenerate);
    _setImageUtilsPhotonForTest(null);

    assert("runBot: 余白なしの場合は元の画像がそのままR2に保存される",
      bucket._getImageBase64() === btoa("original-image-data"));
  }

  // Photon読み込み失敗時: 元の画像にフォールバックし投稿自体は失敗しない
  {
    _setImageUtilsPhotonForTest({ new_from_byteslice: () => { throw new Error("Photon読み込み失敗"); } }, {});

    const { bucket, env } = makeEnvWithBucket();
    let threw = false;
    try {
      await runBot(env, mockResearch, mockGenerate);
    } catch {
      threw = true;
    }
    _setImageUtilsPhotonForTest(null);

    assert("runBot: 自動トリミング失敗時も例外を投げず継続する", !threw);
    assert("runBot: 自動トリミング失敗時は元の画像がR2に保存される",
      bucket._getImageBase64() === btoa("original-image-data"));
  }
}

// ---------------------------------------------------------------------------
// 【回帰】runBot: R2プールあり→プールから取得、プールなし→handleResearch呼び出し
// ---------------------------------------------------------------------------
console.log("\n[runBot: R2プールからのresearch取得]");
{
  const makeEnvWithPool = (poolEntries) => {
    const store = {};
    // JST当日キーをあらかじめ格納
    const jst = new Date(Date.now() + 9 * 60 * 60 * 1000);
    const dateISO = `${jst.getFullYear()}-${String(jst.getMonth() + 1).padStart(2, "0")}-${String(jst.getDate()).padStart(2, "0")}`;
    if (poolEntries !== null) {
      store[`research-pool/${dateISO}.json`] = JSON.stringify({ entries: poolEntries });
    }
    const bucket = {
      async put(key, value) { store[key] = value; },
      async get(key) {
        if (!(key in store)) return null;
        return { json: async () => JSON.parse(store[key]) };
      },
    };
    return {
      GEMINI_API_KEY: "test-key",
      BLUESKY_IDENTIFIER: "", BLUESKY_APP_PASSWORD: "",
      DISCORD_WEBHOOK_URL: "",
      IMAGE_BUCKET: bucket,
    };
  };
  const makeGenerate = () => async () => ({ imageData: btoa("x"), mimeType: "image/png", source: "gemini" });

  // プールあり → handleResearch を呼ばずプールから取得する
  {
    let researchCalled = false;
    const mockResearch = async () => { researchCalled = true; return { theme: "直接呼出", description: "", sourceUrl: "" }; };
    const poolEntry = { theme: "プール記念日", description: "プール説明", visualHint: "hint", kanjiChar: "花", foodItem: null, sourceUrl: "https://example.com" };
    const env = makeEnvWithPool([poolEntry]);

    await runBot(env, mockResearch, makeGenerate());
    assert("プールあり: handleResearch()を呼ばない", !researchCalled);
  }

  // プールなし → handleResearch にフォールバックする
  {
    let researchCalled = false;
    const mockResearch = async () => { researchCalled = true; return { theme: "フォールバック記念日", description: "", sourceUrl: "", kanjiChar: null }; };
    const env = makeEnvWithPool(null);

    await runBot(env, mockResearch, makeGenerate());
    assert("プールなし: handleResearch()を呼ぶ", researchCalled);
  }
}

// ---------------------------------------------------------------------------
// getSeasonalFlower - 日付範囲テーブルから季節の花を返す
// ---------------------------------------------------------------------------
console.log("\n[getSeasonalFlower]");
{
  assert("01-01 → 寒椿", getSeasonalFlower("2026-01-01") === "寒椿");
  assert("01-15 → 寒椿（境界値）", getSeasonalFlower("2026-01-15") === "寒椿");
  assert("01-16 → 水仙", getSeasonalFlower("2026-01-16") === "水仙");
  assert("02-01 → 蝋梅", getSeasonalFlower("2026-02-01") === "蝋梅");
  assert("04-01 → 染井吉野", getSeasonalFlower("2026-04-01") === "染井吉野");
  assert("06-16 → 苔", getSeasonalFlower("2026-06-16") === "苔");
  assert("06-30 → 苔（境界値）", getSeasonalFlower("2026-06-30") === "苔");
  assert("09-16 → 彼岸花", getSeasonalFlower("2026-09-16") === "彼岸花");
  assert("12-01 → 銀杏", getSeasonalFlower("2026-12-01") === "銀杏");
  assert("12-16 → 千両", getSeasonalFlower("2026-12-16") === "千両");
  assert("12-31 → 千両（境界値）", getSeasonalFlower("2026-12-31") === "千両");
}

// ---------------------------------------------------------------------------
// getSeasonalFlowerVisual - 季節要素ごとの実際の見た目をASCII英語で返す
// Bug#25: 全エントリ共通の "flowers, ... soft petals, ..." テンプレートが
// 苔・紅葉・銀杏・千両のように花が主役でない要素にも花びらを指示してしまい、
// 画像生成モデルが季節と矛盾するビジュアル（苔のテーマで桜の花びら等）を補完していた。
// ---------------------------------------------------------------------------
console.log("\n[getSeasonalFlowerVisual]");
{
  // ── 正常系: 花が主役の要素は flower/petal 系の語を含む ──
  assert("01-01 → 寒椿: camellia を含む", getSeasonalFlowerVisual("2026-01-01").includes("camellia"));
  assert("04-01 → 染井吉野: cherry blossoms を含む", getSeasonalFlowerVisual("2026-04-01").includes("cherry blossoms"));

  // ── 境界値: 苔（花を咲かせない）は flower/petal を含まない（Bug#25の回帰チェック）──
  assert("06-16 → 苔: moss を含む", getSeasonalFlowerVisual("2026-06-16").includes("moss"));
  assert("06-16 → 苔: flower を含まない", !getSeasonalFlowerVisual("2026-06-16").includes("flower"));
  assert("06-16 → 苔: petal を含まない", !getSeasonalFlowerVisual("2026-06-16").includes("petal"));
  assert("06-30 → 苔（境界値）: petal を含まない", !getSeasonalFlowerVisual("2026-06-30").includes("petal"));

  // ── 境界値: 紅葉・銀杏（葉）・千両（実）も flower/petal を含まない ──
  assert("11-16 → 紅葉: leaves を含む",        getSeasonalFlowerVisual("2026-11-16").includes("leaves"));
  assert("11-16 → 紅葉: petal を含まない",      !getSeasonalFlowerVisual("2026-11-16").includes("petal"));
  assert("12-01 → 銀杏: leaves を含む",        getSeasonalFlowerVisual("2026-12-01").includes("leaves"));
  assert("12-01 → 銀杏: flower を含まない",     !getSeasonalFlowerVisual("2026-12-01").includes("flower"));
  assert("12-16 → 千両: berries を含む",       getSeasonalFlowerVisual("2026-12-16").includes("berries"));
  assert("12-16 → 千両（境界値）: flower を含まない", !getSeasonalFlowerVisual("2026-12-16").includes("flower"));

  // ── エラー系: 全24エントリがASCIIのみ（Pollinationsプロンプトの非ASCIIフィルター要件と整合）──
  const allDates = [
    "2026-01-01", "2026-01-16", "2026-02-01", "2026-02-15", "2026-03-01", "2026-03-16",
    "2026-04-01", "2026-04-16", "2026-05-01", "2026-05-16", "2026-06-01", "2026-06-16",
    "2026-07-01", "2026-07-16", "2026-08-01", "2026-08-16", "2026-09-01", "2026-09-16",
    "2026-10-01", "2026-10-16", "2026-11-01", "2026-11-16", "2026-12-01", "2026-12-16",
  ];
  const allAscii = allDates.every(d => /^[\x20-\x7E]*$/.test(getSeasonalFlowerVisual(d)));
  assert("全24エントリがASCIIのみ", allAscii);
}

// ---------------------------------------------------------------------------
// getSeasonalFlowerEn / getSeasonalFlowerKana - 季節補充フォールバックの
// themeEn/themeKana組み立て用フィールド（Bug#31）
// ---------------------------------------------------------------------------
console.log("\n[getSeasonalFlowerEn]");
{
  // ── 正常系 ──
  assert("01-01 → 寒椿: Camellia を含む", getSeasonalFlowerEn("2026-01-01").includes("Camellia"));
  assert("07-16 → 桔梗: Balloon Flower を含む", getSeasonalFlowerEn("2026-07-16").includes("Balloon Flower"));
  assert("12-16 → 千両: Nandina を含む", getSeasonalFlowerEn("2026-12-16").includes("Nandina"));

  // ── エラー系: 全24エントリがASCIIのみ ──
  const allDatesEn = [
    "2026-01-01", "2026-01-16", "2026-02-01", "2026-02-15", "2026-03-01", "2026-03-16",
    "2026-04-01", "2026-04-16", "2026-05-01", "2026-05-16", "2026-06-01", "2026-06-16",
    "2026-07-01", "2026-07-16", "2026-08-01", "2026-08-16", "2026-09-01", "2026-09-16",
    "2026-10-01", "2026-10-16", "2026-11-01", "2026-11-16", "2026-12-01", "2026-12-16",
  ];
  const allAsciiEn = allDatesEn.every(d => /^[\x20-\x7E]*$/.test(getSeasonalFlowerEn(d)));
  assert("全24エントリがASCIIのみ", allAsciiEn);
}

console.log("\n[getSeasonalFlowerKana]");
{
  // ── 正常系: ruby HTML形式で花の名前を含む ──
  assert("07-16 → 桔梗: rubyタグを含む", getSeasonalFlowerKana("2026-07-16").includes("<ruby>"));
  assert("07-16 → 桔梗: 「桔梗」を含む", getSeasonalFlowerKana("2026-07-16").includes("桔梗"));
  assert("07-16 → 桔梗: 読み「ききょう」を含む", getSeasonalFlowerKana("2026-07-16").includes("ききょう"));

  // ── エラー系: 全24エントリが <ruby>...<rt>...</rt></ruby> 形式で <rp> を含まない ──
  const allDatesKana = [
    "2026-01-01", "2026-01-16", "2026-02-01", "2026-02-15", "2026-03-01", "2026-03-16",
    "2026-04-01", "2026-04-16", "2026-05-01", "2026-05-16", "2026-06-01", "2026-06-16",
    "2026-07-01", "2026-07-16", "2026-08-01", "2026-08-16", "2026-09-01", "2026-09-16",
    "2026-10-01", "2026-10-16", "2026-11-01", "2026-11-16", "2026-12-01", "2026-12-16",
  ];
  const allValidRuby = allDatesKana.every(d => /<ruby>[^<]+<rt>[^<]+<\/rt><\/ruby>/.test(getSeasonalFlowerKana(d)));
  assert("全24エントリがruby HTML形式", allValidRuby);
  const noRp = allDatesKana.every(d => !getSeasonalFlowerKana(d).includes("<rp>"));
  assert("全24エントリで<rp>を含まない", noRp);
}

// ---------------------------------------------------------------------------
// getSeasonalStyleTone - Geminiプロンプト Style行用の季節カラーを返す
// Bug#26: 年間共通の"light pink and beige tones"固定文言がGeminiに桜を連想させていた問題の修正。
// SEASONAL_FLOWERSのstyleフィールド（既存24エントリの境界を再利用）から季節カラーを取得する。
// ---------------------------------------------------------------------------
console.log("\n[getSeasonalStyleTone]");
{
  // ── 正常系: 実際にピンク系の花が咲く時期はピンクトーンを維持する（桜の時期は桜があった方がよい）──
  assert("02-15 → 梅: pink を含む", getSeasonalStyleTone("2026-02-15").includes("pink"));
  assert("04-01 → 染井吉野: pink を含む", getSeasonalStyleTone("2026-04-01").includes("pink"));
  assert("07-01 → 蓮: pink を含む", getSeasonalStyleTone("2026-07-01").includes("pink"));

  // ── 境界値: 苔（6月下旬）はpink系を含まない（Bug#26の本来の発生シーン）──
  assert("06-16 → 苔: green を含む", getSeasonalStyleTone("2026-06-16").includes("green"));
  assert("06-16 → 苔: pink を含まない", !getSeasonalStyleTone("2026-06-16").includes("pink"));
  assert("06-30 → 苔（境界値）: pink を含まない", !getSeasonalStyleTone("2026-06-30").includes("pink"));

  // ── 境界値: 紅葉（11月下旬）もpink系を含まない ──
  assert("11-16 → 紅葉: red を含む", getSeasonalStyleTone("2026-11-16").includes("red"));
  assert("11-16 → 紅葉: pink を含まない", !getSeasonalStyleTone("2026-11-16").includes("pink"));

  // ── エラー系: 全24エントリがASCIIのみ（Geminiプロンプトに直接埋め込むため）──
  const allDatesForStyle = [
    "2026-01-01", "2026-01-16", "2026-02-01", "2026-02-15", "2026-03-01", "2026-03-16",
    "2026-04-01", "2026-04-16", "2026-05-01", "2026-05-16", "2026-06-01", "2026-06-16",
    "2026-07-01", "2026-07-16", "2026-08-01", "2026-08-16", "2026-09-01", "2026-09-16",
    "2026-10-01", "2026-10-16", "2026-11-01", "2026-11-16", "2026-12-01", "2026-12-16",
  ];
  const allStyleAscii = allDatesForStyle.every(d => /^[\x20-\x7E]*$/.test(getSeasonalStyleTone(d)));
  assert("全24エントリのstyleがASCIIのみ", allStyleAscii);

  // ── 回帰: Bug#27（丸皿画像・原因未確定）対応。蓮エントリのStyle行から具体的情景名詞"pond"を除去し、
  //    他エントリと同じ「色調＋抽象的雰囲気語」パターンに統一。pinkトーンは維持する ──
  assert("07-01 → 蓮: pond を含まない", !getSeasonalStyleTone("2026-07-01").includes("pond"));
  assert("07-15 → 蓮（境界値）: pond を含まない", !getSeasonalStyleTone("2026-07-15").includes("pond"));
  assert("07-01 → 蓮: pond除去後もpinkは維持", getSeasonalStyleTone("2026-07-01").includes("pink"));
}

// ---------------------------------------------------------------------------
// filterAndDedupePool - none除外 + theme重複除去
// ---------------------------------------------------------------------------
console.log("\n[filterAndDedupePool]");
{
  const entries = [
    { theme: "郵政記念日",       sourceUrlKind: "vertexaisearch-skipped", sourceUrl: "https://x.com" },
    { theme: "ネモフィラ",        sourceUrlKind: "grounding",              sourceUrl: "https://y.com" },
    { theme: "郵政記念日",       sourceUrlKind: "vertexaisearch-skipped", sourceUrl: "https://z.com" }, // 重複
    { theme: "アースデイ",        sourceUrlKind: "google-search-fallback", sourceUrl: "https://www.google.com/search?q=..." }, // 保持
    { theme: "青年海外協力隊の日", sourceUrlKind: "json",                   sourceUrl: "https://a.com" },
  ];
  const result = filterAndDedupePool(entries);
  assert("google-search-fallbackを保持する", result.some(e => e.sourceUrlKind === "google-search-fallback"));
  assert("theme重複を1件に絞る（郵政記念日は1件のみ）", result.filter(e => e.theme === "郵政記念日").length === 1);
  assert("vertexaisearch-skippedは保持する", result.some(e => e.sourceUrlKind === "vertexaisearch-skipped"));
  assert("フィルタ後4件（郵政・ネモフィラ・アースデイ・青年海外協力隊）", result.length === 4);
  assert("先着順を維持（郵政記念日は0番目）", result[0].theme === "郵政記念日");
}
{
  // sourceUrlKind=none（検索証拠ゼロ）は除外される
  const entries = [
    { theme: "A", sourceUrlKind: "none" },
    { theme: "B", sourceUrlKind: "google-search-fallback" },
  ];
  assert("sourceUrlKind=noneを除外する", filterAndDedupePool(entries).every(e => e.sourceUrlKind !== "none"));
}
{
  // Discordログで確認された実際の状況: 全10件がgoogle-search-fallback → 季節補充不要
  const allGsf = Array.from({ length: 10 }, (_, i) => ({
    theme: `記念日${i + 1}`, sourceUrlKind: "google-search-fallback",
  }));
  const result = filterAndDedupePool(allGsf);
  assert("全件google-search-fallbackでも3件以上保持する（季節補充不要）", result.length >= 3);
}

// ---------------------------------------------------------------------------
// 【回帰】Gemini 502平文レスポンスでSyntaxErrorが伝播しない
// ---------------------------------------------------------------------------
console.log("\n[【回帰】handleResearch: 502平文レスポンス]");
{
  const origFetch = globalThis.fetch;

  // Gemini が 502 + 平文ボディ（Cloudflare エラーページ形式）を返すケース
  globalThis.fetch = async () => ({
    ok: false,
    status: 502,
    text: async () => "error code: 502",
    json: async () => { throw new SyntaxError(`Unexpected token 'e', "error code: 502" is not valid JSON`); },
  });

  try {
    await handleResearch({ date: "4月24日" }, "dummy-key");
    assert("502平文レスポンス: エラーが発生しなかった（失敗すべき）", false);
  } catch (e) {
    assert("502平文レスポンス: SyntaxErrorが伝播しない", !e.message.includes("Unexpected token"));
    assert("502平文レスポンス: ステータスコードがメッセージに含まれる", e.message.includes("502"));
  }

  globalThis.fetch = origFetch;
}

console.log("\n[【回帰】handleGenerate: 502平文レスポンス（Pollinationsフォールバック確認）]");
{
  const origFetch = globalThis.fetch;

  // Gemini が 502 + 平文ボディを返し、Pollinations は成功するケース
  const POLLI_IMG = "data:image/png;base64,iVBORw0KGgo=";
  globalThis.fetch = async (url) => {
    if (typeof url === "string" && url.includes("pollinations")) {
      return { ok: true, headers: { get: () => "image/png" }, arrayBuffer: async () => Buffer.from("png") };
    }
    return {
      ok: false,
      status: 502,
      text: async () => "error code: 502",
      json: async () => { throw new SyntaxError(`Unexpected token 'e', "error code: 502" is not valid JSON`); },
    };
  };

  try {
    const result = await handleGenerate({ theme: "テスト", description: "" }, "dummy-key");
    assert("502平文レスポンス: Pollinationsフォールバックで成功する", result && result.source === "pollinations");
  } catch (e) {
    assert(`502平文レスポンス: SyntaxErrorが伝播しない (${e.message})`, !e.message.includes("Unexpected token"));
  }

  globalThis.fetch = origFetch;
}

// ---------------------------------------------------------------------------
// 【回帰】handleGenerate: body.jstDateISOが渡された場合はそれを使う（Bug#32）
// runBot()側ですでに計算済みのJST日付を再利用し、new Date()の再計算を避ける。
// ---------------------------------------------------------------------------
console.log("\n[【回帰】handleGenerate: jstDateISO受け渡し]");
{
  const origFetch = globalThis.fetch;
  let capturedPrompt = null;
  globalThis.fetch = async (url, opts) => {
    // _twoPhaseRaceがPollinationsも並列に呼ぶため、Gemini generateContent呼び出しのみ判定する
    if (typeof url === "string" && url.includes("generateContent")) {
      capturedPrompt = JSON.parse(opts.body).contents[0].parts[0].text;
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "aW1h" } }] } }],
        }),
      };
    }
    // Pollinations等その他の呼び出しはGeminiが先着する前提でエラー扱いにしておく
    // Pollinationsは_twoPhaseRaceで並列起動されるため、未処理rejectionを避けて無害な成功レスポンスを返す
    return { ok: true, status: 200, headers: { get: () => "image/png" }, arrayBuffer: async () => new ArrayBuffer(1) };
  };

  // 7/20（実際の「今日」の日付とは無関係）を明示的に指定 → 桔梗の季節カラーが使われるはず
  await handleGenerate({ theme: "テスト", description: "", jstDateISO: "2026-07-20" }, "dummy-key");
  globalThis.fetch = origFetch;

  assert("jstDateISO指定時: 指定日付の季節カラー（桔梗）がプロンプトに反映される", capturedPrompt?.includes("purple and deep green tones, summer garden depth"));
}
{
  // jstDateISO省略時は従来通り実行時の日付から自動算出（クラッシュしないことのみ確認）
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (typeof url === "string" && url.includes("generateContent")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "aW1h" } }] } }],
        }),
      };
    }
    // Pollinationsは_twoPhaseRaceで並列起動されるため、未処理rejectionを避けて無害な成功レスポンスを返す
    return { ok: true, status: 200, headers: { get: () => "image/png" }, arrayBuffer: async () => new ArrayBuffer(1) };
  };
  let result;
  try {
    result = await handleGenerate({ theme: "テスト", description: "" }, "dummy-key");
  } catch (e) {
    result = null;
  }
  globalThis.fetch = origFetch;
  assert("jstDateISO省略時: 従来通り正常に生成される", result?.source === "gemini");
}

// ---------------------------------------------------------------------------
// handleGenerate: ctx.waitUntil()によるKV書き込み背景化（Bug#32追加調査）
// incrementUsageKv()のKV往復が計測区間を水増ししていた問題の是正。
// ctxが渡された場合はKV書き込みをctx.waitUntil()に委譲し、応答をブロックしない。
// ---------------------------------------------------------------------------
console.log("\n[handleGenerate: ctx.waitUntil()によるKV書き込み背景化]");

function makeGenerateFetchMockWithTokens(imgTokens) {
  return async (url) => {
    if (typeof url === "string" && url.includes("generateContent")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "aW1h" } }] } }],
          usageMetadata: { totalTokenCount: imgTokens },
        }),
      };
    }
    // Pollinationsは_twoPhaseRaceで並列起動されるため、未処理rejectionを避けて無害な成功レスポンスを返す
    return { ok: true, status: 200, headers: { get: () => "image/png" }, arrayBuffer: async () => new ArrayBuffer(1) };
  };
}

{
  // ctxあり: put()が永久に解決しなくてもhandleGenerate()はハングせず返り、
  // ctx.waitUntil()にusage・cpu集計のPromiseが委譲される
  const origFetch = globalThis.fetch;
  globalThis.fetch = makeGenerateFetchMockWithTokens(200);

  // put()はusage:/cpu-time:キーのみ永久にpendingのまま（_resolveImageModel()のimage-model:active書き込みは
  // 即座に解決させないと、そちら側のawaitでhandleGenerate()自体がハングし本来の検証対象と混同する）
  const hangingKv = {
    async get() { return null; },
    async put(key) {
      if (key.startsWith("usage:") || key.startsWith("cpu-time:")) return new Promise(() => {});
    },
  };
  const waited = [];
  const mockCtx = { waitUntil(p) { waited.push(p); } };

  let result, threw = false;
  try {
    result = await handleGenerate({ theme: "テスト", description: "" }, "dummy-key", { RATE_KV: hangingKv }, mockCtx);
  } catch (e) {
    threw = true;
    console.error("  handleGenerate threw:", e.message);
  }
  globalThis.fetch = origFetch;

  assert("ctxあり: put()が解決しなくてもhandleGenerate()がハングせず返る", !threw && result?.source === "gemini");
  // generate・generate-jsonParseは同じKVキーへの競合を避けるため1つのPromiseにまとめてある
  // （usage用と合わせて2件）
  assert("ctxあり: ctx.waitUntil()が呼ばれる（usage・cpu(generate+jsonParse)用の2件）", waited.length === 2);
}

{
  // ctxなし: 従来通りKV書き込み完了までawaitされ、KVに実際に記録される（後方互換の確認）
  const origFetch = globalThis.fetch;
  globalThis.fetch = makeGenerateFetchMockWithTokens(300);

  const kv = makeKvMock();
  const result = await handleGenerate({ theme: "テスト", description: "" }, "dummy-key", { RATE_KV: kv });
  globalThis.fetch = origFetch;

  const today = new Date().toISOString().slice(0, 10);
  const usageStored = JSON.parse(kv.store[`usage:${today}`] ?? "{}");
  const cpuStored    = JSON.parse(kv.store[`cpu-time:${today}`] ?? "{}");

  assert("ctxなし: handleGenerate()は正常に結果を返す", result?.source === "gemini");
  assert("ctxなし: 応答が返るまでにusage KVへ書き込まれている", usageStored.imageTokens === 300);
  assert("ctxなし: 応答が返るまでにcpu-time KVへ書き込まれている", cpuStored.generate?.calls === 1);
  assert("ctxなし: generate-jsonParseもcpu-time KVへ書き込まれている", cpuStored["generate-jsonParse"]?.calls === 1);
}

// ---------------------------------------------------------------------------
// [pickGuestAnimal]
// ---------------------------------------------------------------------------
// rand() の呼び出し順序（type別）:
//   call 1: ゲスト確率（< 0.10 でゲスト発生）
//   call 2: タイプ選択（floor * 8 → 0-7）
//   call 3+: バリアント選択（タイプ依存）
//   type 0 dog:           call 3 = variant(floor*6)
//   type 1 rabbit:        call 3 = breed(floor*3), call 4 = color(floor*3)
//   type 2 panda:         追加呼び出しなし
//   type 3 penguin:       call 3 = variant(floor*2)
//   type 4 pig:           call 3 = variant(floor*2)
//   type 5 chicken:       call 3 = chick判定(<1/3), adult時: call 4 = variant(floor*2)
//   type 6 companion cat: call 3 = 毛柄(<0.6 similar/<0.9 contrast/else random), call 4 = personality(floor*3)
//   type 7 kitten:        追加呼び出しなし
// ---------------------------------------------------------------------------
console.log("\n[pickGuestAnimal]");
{
  // ── 確率テスト ──
  assert("rand >= 0.10 → null（ゲストなし）", pickGuestAnimal("orange tabby cat", () => 0.10) === null);
  assert("rand >= 0.10 → null（境界値）",     pickGuestAnimal("orange tabby cat", () => 0.99) === null);

  // ── 構造テスト（dog type 0, golden retriever） ──
  {
    const rands = [0.05, 0.0, 0.0];
    let i = 0;
    const g = pickGuestAnimal("orange tabby cat", () => rands[i++] ?? 0.5);
    assert("rand < 0.10 → オブジェクトを返す",           g !== null);
    assert("appearance フィールドが文字列",               typeof g?.appearance === "string");
    assert("personality フィールドが文字列",              typeof g?.personality === "string");
    assert("guardianModifier フィールドが存在する",        "guardianModifier" in (g ?? {}));
    assert("dog[0]: golden retriever を含む",            g?.appearance.includes("golden retriever"));
    assert("dog: guardianModifier は null",              g?.guardianModifier === null);
  }

  // ── Dog バリアント（index 4 = brindle French Bulldog） ──
  {
    const rands = [0.05, 0.0, 4 / 6 + 0.01];
    let i = 0;
    const g = pickGuestAnimal("orange tabby cat", () => rands[i++] ?? 0.5);
    assert("dog[4]: brindle French Bulldog", g?.appearance.includes("brindle French Bulldog"));
  }

  // ── Rabbit: 品種×毛色の独立抽選 ──
  const RABBIT_BREEDS = ["Netherland Dwarf", "Holland Lop", "Mini Rex"];
  const RABBIT_COLORS = ["chestnut", "cream", "mixed"];
  for (let b = 0; b < 3; b++) {
    for (let c = 0; c < 3; c++) {
      const rands = [0.05, 1 / 8 + 0.01, b / 3 + 0.001, c / 3 + 0.001];
      let i = 0;
      const g = pickGuestAnimal("orange tabby cat", () => rands[i++] ?? 0.5);
      assert(`rabbit: 品種 ${RABBIT_BREEDS[b]} が含まれる`, g?.appearance.includes(RABBIT_BREEDS[b]));
      assert(`rabbit: 毛色 ${RABBIT_COLORS[c]} が含まれる`, g?.appearance.includes(RABBIT_COLORS[c]));
    }
  }
  // Rabbit の guardianModifier は null
  {
    const rands = [0.05, 1 / 8 + 0.01, 0.0, 0.0];
    let i = 0;
    const g = pickGuestAnimal("orange tabby cat", () => rands[i++] ?? 0.5);
    assert("rabbit: guardianModifier は null", g?.guardianModifier === null);
  }

  // ── Panda（単一バリアント） ──
  {
    const rands = [0.05, 2 / 8 + 0.01];
    let i = 0;
    const g = pickGuestAnimal("orange tabby cat", () => rands[i++] ?? 0.5);
    assert("panda: giant panda cub を含む", g?.appearance.includes("giant panda cub"));
    assert("panda: guardianModifier は null",  g?.guardianModifier === null);
  }

  // ── Penguin（2バリアント） ──
  {
    const rands = [0.05, 3 / 8 + 0.01, 0.0];
    let i = 0;
    const g = pickGuestAnimal("orange tabby cat", () => rands[i++] ?? 0.5);
    assert("penguin[0]: emperor penguin chick", g?.appearance.includes("emperor penguin chick"));
  }
  {
    const rands = [0.05, 3 / 8 + 0.01, 0.6];
    let i = 0;
    const g = pickGuestAnimal("orange tabby cat", () => rands[i++] ?? 0.5);
    assert("penguin[1]: little blue penguin", g?.appearance.includes("little blue penguin"));
  }

  // ── Pig（2バリアント） ──
  {
    const rands = [0.05, 4 / 8 + 0.01, 0.0];
    let i = 0;
    const g = pickGuestAnimal("orange tabby cat", () => rands[i++] ?? 0.5);
    assert("pig[0]: pink miniature pig", g?.appearance.includes("pink miniature pig"));
  }

  // ── Chicken: ひよこと成鳥で personality が異なる ──
  let chickenAdult, chickenChick;
  {
    const rands = [0.05, 5 / 8 + 0.01, 0.5, 0.0]; // adult (rand >= 1/3), Silkie
    let i = 0;
    chickenAdult = pickGuestAnimal("orange tabby cat", () => rands[i++] ?? 0.5);
    assert("chicken adult: Silkie を含む",          chickenAdult?.appearance.includes("Silkie"));
    assert("chicken adult: pecking を含む personality", chickenAdult?.personality.includes("pecking"));
  }
  {
    const rands = [0.05, 5 / 8 + 0.01, 0.1]; // chick (rand < 1/3)
    let i = 0;
    chickenChick = pickGuestAnimal("orange tabby cat", () => rands[i++] ?? 0.5);
    assert("chicken chick: tiny fluffy yellow baby chick",  chickenChick?.appearance.includes("tiny fluffy yellow baby chick"));
    assert("chicken chick: toddling を含む personality",    chickenChick?.personality.includes("toddling"));
    assert("chicken: 成鳥とひよこで personality が異なる",  chickenAdult?.personality !== chickenChick?.personality);
  }

  // ── Companion cat（No.7）: コート選択 ──
  {
    const rands = [0.05, 6 / 8 + 0.01, 0.3, 0.0]; // similar coat, personality[0]
    let i = 0;
    const g = pickGuestAnimal("orange tabby cat", () => rands[i++] ?? 0.5);
    assert("companion cat similar: matching coat を含む", g?.appearance.includes("matching coat"));
    assert("companion cat: guardianModifier は null",    g?.guardianModifier === null);
  }
  {
    const rands = [0.05, 6 / 8 + 0.01, 0.7, 0.0]; // contrast coat
    let i = 0;
    const g = pickGuestAnimal("orange tabby cat", () => rands[i++] ?? 0.5);
    assert("companion cat contrast: contrasting を含む", g?.appearance.includes("contrasting"));
  }
  {
    const rands = [0.05, 6 / 8 + 0.01, 0.95, 0.0]; // random coat
    let i = 0;
    const g = pickGuestAnimal("orange tabby cat", () => rands[i++] ?? 0.5);
    assert("companion cat random: distinct coat を含む", g?.appearance.includes("distinct coat"));
  }

  // ── Kitten（No.8）: guardianModifier が設定される ──
  {
    const rands = [0.05, 7 / 8 + 0.01]; // kitten
    let i = 0;
    const g = pickGuestAnimal("orange tabby cat", () => rands[i++] ?? 0.5);
    assert("kitten: appearance に kitten が含まれる",   g?.appearance.includes("kitten"));
    assert("kitten: guardianModifier が null でない",   g?.guardianModifier !== null);
    assert("kitten: personality に curious eyes を含む", g?.personality.includes("curious eyes"));
  }
  // mainPersona が null の場合は fluffy kitten
  {
    const rands = [0.05, 7 / 8 + 0.01];
    let i = 0;
    const g = pickGuestAnimal(null, () => rands[i++] ?? 0.5);
    assert("kitten (mainPersona=null): fluffy kitten を含む", g?.appearance.includes("fluffy kitten"));
  }

  // ── 全タイプで appearance / personality が ASCII のみ ──
  const ASCII_RE = /^[\x20-\x7E]+$/;
  const typeRands = [
    [0.05, 0.0, 0.0],              // dog
    [0.05, 1 / 8 + 0.01, 0.0, 0.0], // rabbit
    [0.05, 2 / 8 + 0.01],          // panda
    [0.05, 3 / 8 + 0.01, 0.0],     // penguin
    [0.05, 4 / 8 + 0.01, 0.0],     // pig
    [0.05, 5 / 8 + 0.01, 0.1],     // chicken chick
    [0.05, 5 / 8 + 0.01, 0.5, 0.0], // chicken adult
    [0.05, 6 / 8 + 0.01, 0.3, 0.0], // companion cat
    [0.05, 7 / 8 + 0.01],          // kitten
  ];
  for (const rands of typeRands) {
    let i = 0;
    const g = pickGuestAnimal("orange tabby cat", () => rands[i++] ?? 0.5);
    const app = g?.appearance ?? "";
    const per = g?.personality ?? "";
    assert(`ASCII check appearance: "${app.slice(0, 40)}"`, ASCII_RE.test(app));
    assert(`ASCII check personality: "${per.slice(0, 40)}"`, per === null || ASCII_RE.test(per));
  }

  // ── snsTag / suzuriTag フィールド ──
  {
    const TAG_CASES = [
      { rands: [0.05, 0.0, 0.0],               snsTag: "#dog",     suzuriTag: "#犬" },
      { rands: [0.05, 1/8+0.01, 0.0, 0.0],     snsTag: "#rabbit",  suzuriTag: "#うさぎ" },
      { rands: [0.05, 2/8+0.01],               snsTag: "#panda",   suzuriTag: "#パンダ" },
      { rands: [0.05, 3/8+0.01, 0.0],          snsTag: "#penguin", suzuriTag: "#ペンギン" },
      { rands: [0.05, 4/8+0.01, 0.0],          snsTag: "#pig",     suzuriTag: "#豚" },
      { rands: [0.05, 5/8+0.01, 0.1],          snsTag: "#chicken", suzuriTag: "#ニワトリ" },
      { rands: [0.05, 6/8+0.01, 0.3, 0.0],     snsTag: null,       suzuriTag: null },
      { rands: [0.05, 7/8+0.01],               snsTag: null,       suzuriTag: null },
    ];
    for (const { rands, snsTag, suzuriTag } of TAG_CASES) {
      let i = 0;
      const g = pickGuestAnimal("orange tabby cat", () => rands[i++] ?? 0.5);
      assert(`snsTag: 期待値 ${snsTag}`,       g?.snsTag === snsTag);
      assert(`suzuriTag: 期待値 ${suzuriTag}`, g?.suzuriTag === suzuriTag);
    }
  }
}

// =============================================================================
// [pickFromPool]
// =============================================================================
{
  console.log("\n[pickFromPool]");

  const mkNormal   = (theme) => ({ theme, sourceUrlKind: "grounding",               isSeasonalFallback: false });
  const mkFallback = (theme) => ({ theme, sourceUrlKind: "seasonal-flower-fallback", isSeasonalFallback: true  });

  // ── SEASONAL_FLOWER_SELECT_PROBABILITY は 0 より大きく 1 未満 ──
  assert(
    "SEASONAL_FLOWER_SELECT_PROBABILITY is 0 < p < 1",
    SEASONAL_FLOWER_SELECT_PROBABILITY > 0 && SEASONAL_FLOWER_SELECT_PROBABILITY < 1
  );

  // ── 通常エントリのみ → 常に通常から選択 ──
  {
    const pool = { entries: [mkNormal("記念日A"), mkNormal("記念日B")] };
    let seenFallback = false;
    for (let i = 0; i < 100; i++) {
      const r = pickFromPool(pool);
      if (r.isSeasonalFallback) seenFallback = true;
    }
    assert("通常エントリのみ: fallbackが一度も選ばれない", !seenFallback);
  }

  // ── fallbackエントリのみ → 常にfallbackから選択 ──
  {
    const pool = { entries: [mkFallback("藤の季節")] };
    const r = pickFromPool(pool);
    assert("fallbackのみ: fallbackが返る", r?.isSeasonalFallback === true);
  }

  // ── 空プール → null を返す ──
  {
    const r = pickFromPool({ entries: [] });
    assert("空プール → null", r === null);
  }

  // ── entries フィールドなし → null を返す ──
  {
    const r = pickFromPool({});
    assert("entriesなし → null", r === null);
  }

  // ── 通常+fallback混在: rand < SEASONAL_FLOWER_SELECT_PROBABILITY → fallback ──
  {
    const pool = { entries: [mkNormal("記念日A"), mkFallback("藤の季節")] };
    // rand() の1回目が確率判定、2回目がインデックス選択
    let i = 0;
    const rands = [SEASONAL_FLOWER_SELECT_PROBABILITY - 0.001, 0.0]; // → fallback
    const r = pickFromPool(pool, () => rands[i++] ?? 0.5);
    assert("混在+rand < probability → fallback", r?.isSeasonalFallback === true);
  }

  // ── 通常+fallback混在: rand >= SEASONAL_FLOWER_SELECT_PROBABILITY → 通常 ──
  {
    const pool = { entries: [mkNormal("記念日A"), mkFallback("藤の季節")] };
    let i = 0;
    const rands = [SEASONAL_FLOWER_SELECT_PROBABILITY + 0.001, 0.0]; // → normal
    const r = pickFromPool(pool, () => rands[i++] ?? 0.5);
    assert("混在+rand >= probability → normal", r?.isSeasonalFallback === false);
  }

  // ── 確率テスト: 10,000回試行で fallback 選択率が 5%〜15% の間に収まる ──
  {
    const pool = {
      entries: [mkNormal("記念日A"), mkNormal("記念日B"), mkFallback("藤の季節")],
    };
    let fallbackCount = 0;
    const N = 10000;
    for (let i = 0; i < N; i++) {
      if (pickFromPool(pool)?.isSeasonalFallback) fallbackCount++;
    }
    const rate = fallbackCount / N;
    assert(
      `確率テスト: fallback選択率 ${(rate * 100).toFixed(1)}% が 5%〜15% の範囲内`,
      rate >= 0.05 && rate <= 0.15
    );
  }

  // ── 通常が複数ある場合、通常エントリの選択に偏りがないか（簡易確認）──
  {
    const pool = {
      entries: [mkNormal("A"), mkNormal("B"), mkNormal("C"), mkFallback("藤の季節")],
    };
    const counts = { A: 0, B: 0, C: 0 };
    const N = 9000;
    for (let i = 0; i < N; i++) {
      const r = pickFromPool(pool);
      if (!r.isSeasonalFallback && counts[r.theme] !== undefined) counts[r.theme]++;
    }
    const total = counts.A + counts.B + counts.C;
    const ratioA = counts.A / total;
    const ratioB = counts.B / total;
    const ratioC = counts.C / total;
    assert(
      `通常エントリ均等分布: A=${(ratioA * 100).toFixed(0)}% B=${(ratioB * 100).toFixed(0)}% C=${(ratioC * 100).toFixed(0)}%（各25〜42%）`,
      ratioA >= 0.25 && ratioA <= 0.42 &&
      ratioB >= 0.25 && ratioB <= 0.42 &&
      ratioC >= 0.25 && ratioC <= 0.42
    );
  }
}

// ---------------------------------------------------------------------------
// buildMastodonText
// ---------------------------------------------------------------------------
console.log("\n[buildMastodonText]");
{
  // 正常系: 日英両方あり（英語優先フォーマット）
  const text = buildMastodonText("ねこの日", "猫を愛でる記念日です", "Cat Day", "A day to celebrate cats");
  assert("themeEn が含まれる", text.includes("Cat Day"));
  assert("descriptionEn が含まれる", text.includes("A day to celebrate cats"));
  assert("日本語テーマが含まれる", text.includes("ねこの日"));
  assert("日本語説明が含まれる", text.includes("猫を愛でる記念日です"));
  assert("サイトURLが含まれる", text.includes("hiroshikuze.github.io/anniversary-cat-worker/"));
  assert("ハッシュタグ #cat が含まれる", text.includes("#cat"));
  assert("ハッシュタグ #猫 が含まれる", text.includes("#猫"));
  assert("#Nyaniversary が含まれる", text.includes("#Nyaniversary"));
  // 英語セクションが日本語セクションより前に来る（英語優先）
  const enIdx = text.indexOf("Today is");
  const jaIdx = text.indexOf("今日は");
  assert("英語セクションが日本語セクションより前に来る", enIdx < jaIdx);
  // 英語CTAのフォーマット: #Nyaniversary が目的語・today? が末尾（語順確認）
  assert("英語CTA: #Nyaniversary today? の語順", text.includes("#Nyaniversary today?"));
  assert("英語CTA: #にゃんバーサリー today? の語順でない", !text.includes("#にゃんバーサリー today?"));
  assert("#にゃんバーサリー は末尾タグ行に含まれる", text.includes("#にゃんバーサリー"));
}

{
  // themeEn が空の場合は buildPostText() 相当の日本語フォールバック
  const text = buildMastodonText("ねこの日", "猫を愛でる記念日です", "", "");
  assert("themeEn 空: 日本語テーマが含まれる", text.includes("ねこの日"));
  assert("themeEn 空: Today is が含まれない", !text.includes("Today is"));
  assert("themeEn 空: #Nyaniversary が含まれない", !text.includes("#Nyaniversary"));
}

{
  // descriptionEn が空の場合は英語説明行のみ省略
  const text = buildMastodonText("ねこの日", "猫を愛でる記念日です", "Cat Day", "");
  assert("descriptionEn 空: themeEn は含まれる", text.includes("Cat Day"));
  assert("descriptionEn 空: 英語説明は省略される", !text.includes("A day to celebrate"));
  assert("descriptionEn 空: 英語セクションは残る", text.includes("Today is"));
}

{
  // 500文字以内に収まること（Mastodon一般的な上限）
  const text = buildMastodonText(
    "世界パンダの日", "パンダを愛でる世界的な記念日。パンダの保護を考える日です。",
    "World Panda Day", "A global day to celebrate giant pandas and raise awareness of their conservation."
  );
  assert(`500文字以内 (実測: ${text.length})`, text.length <= 500);
}

{
  // テーマタグが先頭に来ること（英語優先フォーマット・ハッシュタグセクション先頭）
  const text = buildMastodonText("ねこの日", "猫の記念日", "Cat Day", "A cat day");
  assert("テーマタグ #ねこの日 が含まれる", text.includes("#ねこの日"));
  const themeIdx = text.lastIndexOf("#ねこの日");
  const catIdx   = text.lastIndexOf("#cat");
  assert("テーマタグ #ねこの日 が #cat より前に来る（ハッシュタグセクション）", themeIdx < catIdx);
}

{
  // pageUrlEn（?lang=en 英語直リンク）はpageUrl指定時のみ含まれる
  const pageUrl = "https://hiroshikuze.github.io/anniversary-cat-worker/?id=bot/2026-05-16";
  const textWithUrl = buildMastodonText("ねこの日", "猫の記念日", "Cat Day", "A cat day", pageUrl);
  assert("lang=en パラメータ付きURLが含まれる（pageUrl指定時）", textWithUrl.includes("lang=en"));
  const textWithoutUrl = buildMastodonText("ねこの日", "猫の記念日", "Cat Day", "A cat day");
  assert("pageUrlなし時: 英語直リンクなし", !textWithoutUrl.includes("lang=en"));
}

// ────────────────────────────────────────────────────────────────────────────
// _buildGeminiPrompt: 季節カラー反映・ネガティブ指示・既存パラメーターの組み込み
// Bug#26: Style行の固定文言"light pink and beige tones"を季節カラー（seasonalStyleTone引数）に
// 置き換え可能にした。明示的に渡されない場合は旧文言にフォールバックする。
// ────────────────────────────────────────────────────────────────────────────
console.log("\n[_buildGeminiPrompt]");
{
  // ── 正常系: seasonalStyleToneを渡すとStyle行に反映される ──
  {
    const prompt = _buildGeminiPrompt(
      "苔の季節", "苔の美しい季節", "orange tabby cat", "curious wide-eyed pose",
      "lush green moss, mossy stones, quiet shaded garden", null, null, null,
      "", "", "muted green and soft gray tones, quiet shaded calm"
    );
    assert("seasonalStyleToneがStyle行に含まれる", prompt.includes("muted green and soft gray tones"));
    assert("固定文言light pinkは含まれない", !prompt.includes("light pink"));
  }

  // ── 境界値: seasonalStyleTone省略時は旧固定文言にフォールバック（後方互換）──
  {
    const prompt = _buildGeminiPrompt(
      "ねこの日", "猫を愛でる日", "orange tabby cat", "curious wide-eyed pose"
    );
    assert("seasonalStyleTone省略時: light pink and beige tonesにフォールバック", prompt.includes("light pink and beige tones"));
  }

  // ── 正常系: ネガティブ指示が常に含まれる ──
  {
    const prompt = _buildGeminiPrompt("ねこの日", "猫を愛でる日", null, null);
    assert("ネガティブ指示(cherry blossoms)が含まれる", prompt.includes("Do not add cherry blossoms"));
  }

  // ── 回帰: Bug#27（丸皿画像・原因未確定）対応。物理オブジェクト化・円形フレーム化の禁止指示が常に含まれる ──
  {
    const prompt = _buildGeminiPrompt("ねこの日", "猫を愛でる日", null, null);
    assert("ネガティブ指示(plate/dish)が含まれる", prompt.includes("Do not render the scene as if painted, printed, or mounted on a plate, dish, fan, tapestry"));
    assert("ネガティブ指示(枠・縁取り・台紙を形を問わず禁止)が含まれる", prompt.includes("do not add a frame, border line, mat, or vignette of any shape (round, square, or rectangular) around the subject or along the edges of the image"));
  }

  // ── 回帰: Bug#52（色紙風の台紙と外周の茶色い枠線）。四角い枠・色紙・カードの禁止と、余白に線を描かない指示が常に含まれる ──
  {
    const prompt = _buildGeminiPrompt("ねこの日", "猫を愛でる日", null, null);
    assert("Bug#52: 色紙・カード・はがきを物の例に含む", prompt.includes("tapestry, shikishi board, greeting card, postcard, or any other physical object"));
    assert("Bug#52: 余白は線を描かない白い背景と指示する", prompt.includes("fade softly into a little plain white background near the edges, with no line, rule, or edge drawn there"));
    assert("Bug#52: 旧文言（小さく均等な余白）が残っていない", !prompt.includes("leaving only a small, even margin around the edges"));
    assert("Bug#52: 旧文言（丸い枠のみの禁止）が残っていない", !prompt.includes("do not add a circular frame"));
    const wallpaper = _buildGeminiPrompt("ねこの日", "猫を愛でる日", null, null, null, null, null, null, "", "", "light pink and beige tones", true);
    assert("Bug#52: 壁紙（reserveCalendarSpace）でも枠の禁止が含まれる", wallpaper.includes("of any shape (round, square, or rectangular)"));
  }

  // ── 回帰: 構図の余白削減指示（2026-08追加）。Composition行・余白禁止の否定指示が常に含まれる ──
  {
    const prompt = _buildGeminiPrompt("ねこの日", "猫を愛でる日", null, null);
    assert("Composition行が含まれる", prompt.includes("Composition: fill the frame with the cat and scene elements"));
    assert("余白禁止の否定指示が含まれる", prompt.includes("Do not leave large blank margins or empty corners around the subject."));
  }

  // ── 正常系: Composition行はSetting行の後・Style行の前に来る ──
  {
    const prompt = _buildGeminiPrompt(
      "ねこの日", "猫を愛でる日", null, null,
      "cat paw prints, yarn ball, cozy room"
    );
    const settingIdx     = prompt.indexOf("Setting and surrounding atmosphere");
    const compositionIdx = prompt.indexOf("Composition: fill the frame");
    const styleIdx       = prompt.indexOf("Style: soft pastel colors");
    assert("Composition行がSetting行より後・Style行より前に来る",
      settingIdx !== -1 && compositionIdx !== -1 && styleIdx !== -1 &&
      settingIdx < compositionIdx && compositionIdx < styleIdx);
  }

  // ── 正常系: 春のvisualHintに桜が明示されている場合も除外されず両立する ──
  {
    const prompt = _buildGeminiPrompt(
      "桜の季節", "桜が満開の季節", "orange tabby cat", "curious wide-eyed pose",
      "cherry blossoms, pink petals falling, Japanese garden breeze", null, null, null,
      "", "", "soft pink and pale blue tones, gentle spring breeze"
    );
    assert("春のvisualHintのcherry blossomsはSetting欄に明示される", prompt.includes("cherry blossoms, pink petals falling"));
    assert("ネガティブ指示も同時に含まれる（除外対象は明示なき追加のみ）", prompt.includes("Do not add cherry blossoms"));
  }

  // ── 回帰: Bug#53（シャンソンの日で前足が3本・テーブルに苔玉のような物）。
  //    体のつくりの指定・季節の色調は色だけ・上にない物を足さない指示が入る ──
  {
    const prompt = _buildGeminiPrompt(
      "シャンソンの日", "シャンソン喫茶にちなむ日", "black and white tuxedo cat",
      "gazing warmly at the scene, sitting close to the theme setting",
      "vintage microphone, cozy parisian cafe, red velvet curtains, warm stage spotlight, wooden small tables",
      "open-mouth play face, pure joyful delight", null, null,
      "Chanson Day", "Commemorating a historic chanson cafe in Ginza",
      "deep red and glossy green tones, winter garden accent"
    );
    assert("Bug#53: 物を持つときは前足1本と書く",
      prompt.includes("(approaching, touching, or holding one with a single front paw, as fits the scene)"));
    assert("Bug#53: 旧文言（holding them as fits the scene）は消える", !prompt.includes("holding them as fits the scene"));
    assert("Bug#53: 猫の足は4本と明記する",
      prompt.includes("Anatomy: each cat has exactly four legs and four paws in total (two front legs and two hind legs), with no extra, duplicated, or floating limbs and no human hands or arms;"));
    assert("Bug#53: 持つときは他方の前足だけが地面",
      prompt.includes("when a cat holds an item with one front paw, only its other front paw rests on the ground."));
    assert("Bug#53: ゲストがいないときはゲストの足の文を入れない", !prompt.includes("Any guest animal keeps its natural number of legs."));
    assert("Bug#53: 季節の色調は色と雰囲気だけと明記する",
      prompt.includes("deep red and glossy green tones, winter garden accent (seasonal colors and mood only, not objects to draw), gentle watercolor brushstrokes"));
    assert("Bug#53: 上に書いていない物（植物・苔・食べ物・皿）を足さない",
      prompt.includes("Do not add cherry blossoms, falling flower petals, seasonal decorations, plants, moss, food, dishes, or any other objects that are not named in the Theme, Context, Setting, or cat and guest descriptions above;"));
    assert("Bug#53: テーブル等の面は空にする",
      prompt.includes("leave tables, shelves, and other surfaces bare unless an item for them is named there."));
    assert("Bug#53: 旧Bug#26文（or other seasonal decorations that are not explicitly mentioned）は消える",
      !prompt.includes("or other seasonal decorations that are not explicitly mentioned"));
    const settingIdx = prompt.indexOf("Setting and surrounding atmosphere");
    const anatomyIdx = prompt.indexOf("Anatomy: each cat");
    const compIdx    = prompt.indexOf("Composition: fill the frame");
    assert("Bug#53: Anatomy文はSetting行の後・Composition行の前",
      settingIdx !== -1 && anatomyIdx !== -1 && compIdx !== -1 && settingIdx < anatomyIdx && anatomyIdx < compIdx);
    // 既存の禁止文（Bug#27/52の枠・Bug#33の顔）は壊さない
    assert("Bug#53: 枠の禁止文は残る", prompt.includes("do not add a frame, border line, mat, or vignette of any shape"));
    assert("Bug#53: 顔の禁止文は残る", prompt.includes("Only the cat(s) described above should have a face, eyes, or expression."));
  }

  // ── 正常系: ゲストがいるときはゲストの足の数を自然な数とする文が入る（猫の4本はゲストに当てない）──
  {
    const guest = { appearance: "a small round penguin", personality: "waddling happily" };
    const prompt = _buildGeminiPrompt("ペンギンの日", "ペンギンを愛でる日", null, null, "ice floe", null, null, guest);
    assert("Bug#53: ゲストありでゲストの足の文が入る", prompt.includes("Any guest animal keeps its natural number of legs."));
    assert("Bug#53: ゲストありでも猫の足の文は入る", prompt.includes("Anatomy: each cat has exactly four legs"));
  }

  // ── 境界値: visualHintなし・壁紙用でもAnatomy文は入り、Aspect ratio行より前に来る ──
  {
    const noHint = _buildGeminiPrompt("ねこの日", "", null, null);
    assert("Bug#53: visualHintなしでもAnatomy文が入る", noHint.includes("Anatomy: each cat has exactly four legs"));
    const wallpaper = _buildGeminiPrompt("ねこの日", "", null, null, "yarn ball", null, null, null, "", "", "soft pink and white tones", true);
    assert("Bug#53: 壁紙ではAnatomy文がAspect ratio行より前",
      wallpaper.indexOf("Anatomy: each cat") !== -1 && wallpaper.indexOf("Anatomy: each cat") < wallpaper.indexOf("Aspect ratio:"));
  }

  // ── 正常系: themeEn/descriptionEn・persona・personality・emotion・eatingAction・guestがすべて反映される ──
  {
    const guest = { appearance: "a small fluffy dog", personality: "playful and energetic" };
    const prompt = _buildGeminiPrompt(
      "ねこの日", "猫を愛でる日", "orange tabby cat", "curious wide-eyed pose",
      "cat paw prints, yarn ball", "eyes wide with surprise", "nibbling a treat", guest,
      "Cat Day", "A day to celebrate cats", "soft pink and white tones, early spring freshness"
    );
    assert("themeEnが使われる(Theme: Cat Day)", prompt.includes("Theme: Cat Day."));
    assert("descriptionEnが使われる(Context: A day to celebrate cats)", prompt.includes("Context: A day to celebrate cats."));
    assert("personaが含まれる", prompt.includes("Cat appearance: orange tabby cat."));
    assert("personalityが含まれる", prompt.includes("Cat personality and pose: curious wide-eyed pose."));
    assert("emotionが含まれる", prompt.includes("Cat facial expression and emotion: eyes wide with surprise."));
    assert("eatingActionが含まれる", prompt.includes("Cat action: nibbling a treat."));
    assert("guestが含まれる", prompt.includes("Guest animal in the scene: a small fluffy dog."));
  }

  // ── 回帰: Bug#33（草の日で草が猫に擬人化され2匹目の猫顔が出現）。
  //    猫以外への顔・擬人化禁止の常時ネガティブ指示はeatingActionの有無にかかわらず含まれる ──
  {
    const withEatingAction = _buildGeminiPrompt(
      "ねこの日", "猫を愛でる日", null, null, null, null, "nibbling a treat"
    );
    assert("eatingActionありでも常時ネガティブ指示が含まれる",
      withEatingAction.includes("Only the cat(s) described above should have a face, eyes, or expression"));
    assert("旧来のfood items専用文言は統合済み・重複しない",
      !withEatingAction.includes("all food items must be depicted as ordinary objects without faces or eyes"));

    const withoutEatingAction = _buildGeminiPrompt("草の日", "草を楽しむ日", null, null, "lush grass field, tiny wildflowers");
    assert("eatingActionなしでも常時ネガティブ指示が含まれる（Bug#33の再発防止）",
      withoutEatingAction.includes("Only the cat(s) described above should have a face, eyes, or expression"));
    assert("草・植物への顔禁止が明記される",
      withoutEatingAction.includes("Do not depict grass, plants, flowers, food, or any other scenery element with a face, eyes, or anthropomorphized expression."));
  }

  // ── 境界値: theme/description以外すべてnull・空文字でもクラッシュしない ──
  {
    const prompt = _buildGeminiPrompt("ねこの日", "", null, null, null, null, null, null, "", "", "");
    assert("最小入力でもクラッシュしない", typeof prompt === "string");
    assert("themeのみは反映される(Theme: ねこの日)", prompt.includes("Theme: ねこの日."));
  }
}

// ────────────────────────────────────────────────────────────────────────────
console.log("\n[_buildPollinationsPrompt: visualHint重複防止]");
{
  const persona = "orange tabby cat";
  const personality = "curious wide-eyed pose";

  // 通常ケース: themeAsciiあり → visualHintは丸ごと含む（重複なし）
  {
    const prompt = _buildPollinationsPrompt(
      "Cat Day", "Cats around the world", persona, personality,
      "cat paw prints, yarn ball, cozy room", null, null, null
    );
    assert("themeAsciiあり: プロンプトにthemeが含まれる", prompt.includes("Cat Day"));
    assert("themeAsciiあり: visualHintが1回だけ含まれる",
      (prompt.match(/cat paw prints/g) ?? []).length === 1);
  }

  // 日本語テーマ: themeAsciiが空 → visualHintの先頭がsubjectになる（残りも含む・重複なし）
  {
    const visualHint = "wisteria flowers, Japanese garden, soft petals, gentle breeze";
    const prompt = _buildPollinationsPrompt(
      "藤の季節", "今の季節を彩る藤", persona, personality,
      visualHint, null, null, null
    );
    assert("日本語テーマ: 先頭トークン(wisteria flowers)が含まれる", prompt.includes("wisteria flowers"));
    assert("日本語テーマ: wisteria flowersが2回重複しない",
      (prompt.match(/wisteria flowers/g) ?? []).length === 1);
    assert("日本語テーマ: 残りのvisualHint(Japanese garden)も含まれる", prompt.includes("Japanese garden"));
  }

  // visualHintがカンマなし1トークンのみ: 重複なし・残りはnull相当で省略
  {
    const prompt = _buildPollinationsPrompt(
      "春の日", "春の陽気", persona, personality,
      "cherry blossoms", null, null, null
    );
    assert("visualHint単一トークン: cherry blossomsが1回のみ", (prompt.match(/cherry blossoms/g) ?? []).length === 1);
  }

  // visualHintがnull: subject="anniversary"でクラッシュしない
  {
    const prompt = _buildPollinationsPrompt(
      "春の日", "春の陽気", persona, personality,
      null, null, null, null
    );
    assert("visualHint=null: クラッシュしない", typeof prompt === "string");
    assert("visualHint=null: kawaii watercolor catを含む", prompt.includes("kawaii watercolor cat"));
  }
}

// ────────────────────────────────────────────────────────────────────────────
// _buildPollinationsPrompt: themeEn/descriptionEn対応・visualHint先頭
// ────────────────────────────────────────────────────────────────────────────
console.log("\n[_buildPollinationsPrompt: themeEn/visualHint先頭]");
{
  const persona     = "orange tabby cat";
  const personality = "curious wide-eyed pose";

  // themeEnあり: visualHintがthemeEnより前に来る（items 10 & 12）
  {
    const prompt = _buildPollinationsPrompt(
      "藤の季節", "藤が咲く季節", persona, personality,
      "wisteria flowers, Japanese garden, stone lanterns", null, null, null,
      "Wisteria Season", "Beautiful wisteria blooms in spring"
    );
    const vhIdx     = prompt.indexOf("wisteria flowers");
    const themeIdx  = prompt.indexOf("Wisteria Season");
    assert("themeEnあり: visualHintがthemeEnより前に来る", vhIdx !== -1 && themeIdx !== -1 && vhIdx < themeIdx);
    assert("themeEnあり: themeEnがプロンプトに含まれる", prompt.includes("Wisteria Season"));
    assert("themeEnあり: visualHintが重複しない", (prompt.match(/wisteria flowers/g) ?? []).length === 1);
  }

  // themeEn + descriptionEnあり: descriptionEnの抜粋が含まれる
  {
    const prompt = _buildPollinationsPrompt(
      "図書館記念日", "図書館の日", persona, personality,
      "library books, warm reading nook, wooden shelves", null, null, null,
      "Library Day", "A day to celebrate public libraries"
    );
    assert("descriptionEnあり: Library Dayが含まれる", prompt.includes("Library Day"));
    assert("descriptionEnあり: descriptionEnの抜粋が含まれる", prompt.includes("A day to celebrate"));
    assert("descriptionEnあり: library booksが重複しない", (prompt.match(/library books/g) ?? []).length === 1);
  }

  // themeEnなし・日本語テーマ: 安全網（visualHint先頭トークン→subject）が機能する
  {
    const visualHint = "wisteria flowers, Japanese garden, stone lanterns";
    const prompt = _buildPollinationsPrompt(
      "藤の季節", "藤が咲く", persona, personality,
      visualHint, null, null, null,
      "", ""
    );
    assert("themeEnなし・日本語テーマ: wisteria flowersが重複しない",
      (prompt.match(/wisteria flowers/g) ?? []).length === 1);
    assert("themeEnなし・日本語テーマ: Japanese gardenが含まれる", prompt.includes("Japanese garden"));
  }

  // themeEnあり・visualHintなし: クラッシュしない
  {
    const prompt = _buildPollinationsPrompt(
      "ねこの日", "猫を愛でる日", persona, personality,
      null, null, null, null,
      "Cat Day", "A day to celebrate cats"
    );
    assert("themeEnあり・visualHintなし: Cat Dayが含まれる", prompt.includes("Cat Day"));
    assert("themeEnあり・visualHintなし: kawaii watercolor catを含む", prompt.includes("kawaii watercolor cat"));
  }

  // ── 回帰: 構図の余白削減指示（2026-08追加）。full frame compositionキーワードが末尾に常に含まれる ──
  {
    const prompt = _buildPollinationsPrompt("ねこの日", "猫を愛でる日", persona, personality);
    assert("full frame compositionキーワードが含まれる", prompt.includes("full frame composition, minimal empty space"));
    assert("white backgroundの後に続く", prompt.indexOf("pastel colors, white background") < prompt.indexOf("full frame composition"));
    // Bug#52: Fluxは否定語が逆効果になりやすいため、肯定形のborderlessだけを足す
    assert("Bug#52: borderlessキーワードが含まれる", prompt.includes("full frame composition, minimal empty space, borderless"));
    assert("Bug#52: 否定語のno frameは使わない", !prompt.includes("no frame") && !prompt.includes("no border"));
  }

  // ── 回帰: Bug#33（草が猫に擬人化され2匹目の猫顔が出現）。
  //    猫以外への顔禁止キーワードがeatingAction有無にかかわらず常に含まれる ──
  {
    const withEatingAction = _buildPollinationsPrompt("ねこの日", "猫を愛でる日", persona, personality, null, null, "nibbling a treat");
    assert("eatingActionありでも顔禁止キーワードが含まれる", withEatingAction.includes("only the cat has a face, no faces on other objects"));

    const withoutEatingAction = _buildPollinationsPrompt("草の日", "草を楽しむ日", persona, personality, "lush grass field, tiny wildflowers");
    assert("eatingActionなしでも顔禁止キーワードが含まれる（Bug#33の再発防止）", withoutEatingAction.includes("only the cat has a face, no faces on other objects"));
  }

  // ── 回帰: Bug#53（前足が3本）。肯定形の体のつくりキーワードが顔禁止の直後に入る（否定語は使わない）──
  {
    const prompt = _buildPollinationsPrompt("ねこの日", "猫を愛でる日", persona, personality);
    assert("Bug#53: anatomically correct cat with four legsが含まれる",
      prompt.includes("only the cat has a face, no faces on other objects, anatomically correct cat with four legs"));
    assert("Bug#53: 否定語のno extra legsは使わない", !prompt.includes("no extra legs"));
  }
}

// ────────────────────────────────────────────────────────────────────────────
// buildMastodonText: pageUrl（artworkUrl）が英語・日本語の両セクションに挿入される
// ────────────────────────────────────────────────────────────────────────────
console.log("\n[buildMastodonText: pageUrl with ?id= → &lang=en]");
{
  const pageUrl = "https://hiroshikuze.github.io/anniversary-cat-worker/?id=bot/2026-04-30";
  const text = buildMastodonText(
    "図書館記念日", "図書館の日", "Library Day", "A day to celebrate public libraries",
    pageUrl
  );
  assert("英語直リンク: 📸 ?id=...&lang=en が英語セクションに含まれる", text.includes(`📸 ${pageUrl}&lang=en`));
  assert("日本語直リンク: 📸 ?id=... が日本語セクションに含まれる", text.includes(`📸 ${pageUrl}`));
  assert("英語直リンクは日本語セクションより前にある",
    text.indexOf(`${pageUrl}&lang=en`) < text.indexOf("今日は"));
  assert("500文字以内", [...text].length <= 500);
}

// ---------------------------------------------------------------------------
// findAvailableR2Id - R2スロット決定
// ---------------------------------------------------------------------------
console.log("\n[findAvailableR2Id]");
{
  // 正常系: R2 が空 → bot/YYYY-MM-DD を返す
  const emptyBucket = { get: async () => null };
  assert("空R2: bot/2026-05-03 を返す", await findAvailableR2Id(emptyBucket, "2026-05-03") === "bot/2026-05-03");

  // 正常系: 1スロット使用済み → bot/YYYY-MM-DD-2 を返す
  const slot1Full = { get: async (k) => k === "bot/2026-05-03/meta.json" ? {} : null };
  assert("1スロット使用済み: bot/2026-05-03-2 を返す", await findAvailableR2Id(slot1Full, "2026-05-03") === "bot/2026-05-03-2");

  // 正常系: 2スロット使用済み → bot/YYYY-MM-DD-3 を返す
  const slot2Full = { get: async (k) =>
    (k === "bot/2026-05-03/meta.json" || k === "bot/2026-05-03-2/meta.json") ? {} : null
  };
  assert("2スロット使用済み: bot/2026-05-03-3 を返す", await findAvailableR2Id(slot2Full, "2026-05-03") === "bot/2026-05-03-3");

  // 境界値: 全スロット使用済み（9件）→ bot/YYYY-MM-DD-9 を返す（上書き）
  const allFull = { get: async () => ({}) };
  assert("全スロット使用済み: bot/2026-05-03-9 を返す", await findAvailableR2Id(allFull, "2026-05-03") === "bot/2026-05-03-9");

  // bucket が null の場合 → bot/YYYY-MM-DD を返す（R2未設定時）
  assert("bucket null: bot/2026-05-03 を返す", await findAvailableR2Id(null, "2026-05-03") === "bot/2026-05-03");
}

// ---------------------------------------------------------------------------
// mastoSkipped → Discord 通知に ⏭️ 表示
// ---------------------------------------------------------------------------
console.log("\n[mastoSkipped: Discord ⏭️ 表示]");
{
  const discordBodies = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes("discord")) {
      discordBodies.push(JSON.parse(opts?.body ?? "{}").content ?? "");
      return { ok: true, status: 204, text: async () => "" };
    }
    // Bluesky mock
    if (u.includes("createSession")) return { ok: true, status: 200, text: async () => JSON.stringify({ accessJwt: "jwt", did: "did:plc:test" }) };
    if (u.includes("uploadBlob"))   return { ok: true, status: 200, text: async () => JSON.stringify({ blob: { ref: { $link: "ref" }, mimeType: "image/png", size: 100 } }) };
    if (u.includes("createRecord")) return { ok: true, status: 200, text: async () => JSON.stringify({ uri: "at://test", cid: "cid" }) };
    return { ok: true, status: 200, text: async () => JSON.stringify({}) };
  };
  await runBot(
    {
      GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook",
      BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass",
      // MASTODON_INSTANCE_URL・MASTODON_ACCESS_TOKEN は未設定
    },
    async () => ({ theme: "テスト記念日", description: "説明" }),
    async () => ({ imageData: "aW1h", mimeType: "image/png", source: "gemini" })
  );
  globalThis.fetch = origFetch;
  const allBodies = discordBodies.join("\n");
  assert("Mastodon未設定: Discord通知に ⏭️ が含まれる", allBodies.includes("⏭️"));
  assert("Mastodon未設定: Discord通知に「Mastodon未設定・スキップ」が含まれる", allBodies.includes("Mastodon未設定・スキップ"));
}

// ---------------------------------------------------------------------------
// Discord通知の裏面漢字行（kanjiLine）- Bug#32でrunBot()側の正規表現判定を
// 単純な値比較に置き換えた際の回帰テスト。季節補充フォールバック由来の
// kanjiChar=null（normalizeKanjiChar()を通らない値）でも正しく「なし→🐾」に
// なることを確認する（サブエージェント提案の簡略化案はこのnullケースを
// 見落としており "null（採用）" と表示するバグを持っていたため要検証箇所）
// ---------------------------------------------------------------------------
console.log("\n[runBot: 裏面漢字行(kanjiLine)]");
function makeDiscordCaptureFetch() {
  const discordBodies = [];
  const fetchFn = async (url, opts) => {
    const u = String(url);
    if (u.includes("discord")) {
      discordBodies.push(JSON.parse(opts?.body ?? "{}").content ?? "");
      return { ok: true, status: 204, text: async () => "" };
    }
    if (u.includes("createSession")) return { ok: true, status: 200, text: async () => JSON.stringify({ accessJwt: "jwt", did: "did:plc:test" }) };
    if (u.includes("uploadBlob"))   return { ok: true, status: 200, text: async () => JSON.stringify({ blob: { ref: { $link: "ref" }, mimeType: "image/png", size: 100 } }) };
    if (u.includes("createRecord")) return { ok: true, status: 200, text: async () => JSON.stringify({ uri: "at://test", cid: "cid" }) };
    return { ok: true, status: 200, text: async () => JSON.stringify({}) };
  };
  return { fetchFn, discordBodies };
}
{
  // kanjiChar=null（季節補充フォールバック由来）→「なし→🐾」
  const { fetchFn, discordBodies } = makeDiscordCaptureFetch();
  const origFetch = globalThis.fetch;
  globalThis.fetch = fetchFn;
  await runBot(
    { GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook", BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass" },
    async () => ({ theme: "テスト記念日", description: "説明", kanjiChar: null }),
    async () => ({ imageData: "aW1h", mimeType: "image/png", source: "gemini" })
  );
  globalThis.fetch = origFetch;
  const allBodies = discordBodies.join("\n");
  assert("kanjiChar=null: 「なし→🐾」が含まれる", allBodies.includes("なし→🐾"));
  assert("kanjiChar=null: 「null」という文字列が含まれない", !allBodies.includes("null"));
}
{
  // kanjiChar="😺"（normalizeKanjiChar()のフォールバック値）→「なし→🐾」
  const { fetchFn, discordBodies } = makeDiscordCaptureFetch();
  const origFetch = globalThis.fetch;
  globalThis.fetch = fetchFn;
  await runBot(
    { GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook", BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass" },
    async () => ({ theme: "テスト記念日", description: "説明", kanjiChar: "😺" }),
    async () => ({ imageData: "aW1h", mimeType: "image/png", source: "gemini" })
  );
  globalThis.fetch = origFetch;
  const allBodies = discordBodies.join("\n");
  assert("kanjiChar=😺: 「なし→🐾」が含まれる", allBodies.includes("なし→🐾"));
}
{
  // kanjiChar="塔"（有効な漢字）→「塔（採用）」
  const { fetchFn, discordBodies } = makeDiscordCaptureFetch();
  const origFetch = globalThis.fetch;
  globalThis.fetch = fetchFn;
  await runBot(
    { GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook", BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass" },
    async () => ({ theme: "テスト記念日", description: "説明", kanjiChar: "塔" }),
    async () => ({ imageData: "aW1h", mimeType: "image/png", source: "gemini" })
  );
  globalThis.fetch = origFetch;
  const allBodies = discordBodies.join("\n");
  assert("kanjiChar=塔: 「塔（採用）」が含まれる", allBodies.includes("塔（採用）"));
}

// ---------------------------------------------------------------------------
// runBot: 投稿フォーマット（🎲行）・themeHook（💬行）のDiscord通知・配線確認
// （2026-10追加）
// ---------------------------------------------------------------------------
console.log("\n[runBot: 投稿フォーマット・themeHookの配線]");
{
  // themeHook未取得時: pickPostFormat()がshortを選んでもfullにフォールバックし、
  // 🎲行は常にfull・💬行は出力されない（決定的に検証可能なケース）
  const { fetchFn, discordBodies } = makeDiscordCaptureFetch();
  const origFetch = globalThis.fetch;
  globalThis.fetch = fetchFn;
  await runBot(
    { GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook", BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass" },
    async () => ({ theme: "テスト記念日", description: "説明文" }), // themeHookなし
    async () => ({ imageData: "aW1h", mimeType: "image/png", source: "gemini" })
  );
  globalThis.fetch = origFetch;
  const allBodies = discordBodies.join("\n");
  assert("themeHook未取得時: 🎲行は常にfull", allBodies.includes("🎲 フォーマット: full"));
  assert("themeHook未取得時: 💬行は出力されない", !allBodies.includes("💬 一言:"));
}
{
  // themeHookあり: 🎲行の値（short/full）とBluesky投稿本文の構成が整合すること
  const discordBodies = [];
  let blueskyPostText = null;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes("discord")) {
      discordBodies.push(JSON.parse(opts?.body ?? "{}").content ?? "");
      return { ok: true, status: 204, text: async () => "" };
    }
    if (u.includes("createSession")) return { ok: true, status: 200, text: async () => JSON.stringify({ accessJwt: "jwt", did: "did:plc:test" }) };
    if (u.includes("uploadBlob"))   return { ok: true, status: 200, text: async () => JSON.stringify({ blob: { ref: { $link: "ref" }, mimeType: "image/png", size: 100 } }) };
    if (u.includes("createRecord")) {
      const body = JSON.parse(opts?.body ?? "{}");
      blueskyPostText = body?.record?.text ?? null;
      return { ok: true, status: 200, text: async () => JSON.stringify({ uri: "at://test", cid: "cid" }) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({}) };
  };

  await runBot(
    { GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook", BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass" },
    async () => ({ theme: "国際協力の日", description: "説明文", themeHook: "一言テスト" }),
    async () => ({ imageData: "aW1h", mimeType: "image/png", source: "gemini" })
  );
  globalThis.fetch = origFetch;

  const allBodies = discordBodies.join("\n");
  const formatLineMatch = allBodies.match(/🎲 フォーマット: (short|full)/);
  assert("🎲フォーマット行が出力される", !!formatLineMatch);
  assert("💬一言行が出力される（themeHookあり）", allBodies.includes("💬 一言: 一言テスト"));

  if (formatLineMatch?.[1] === "short") {
    assert("short選択時: Bluesky投稿本文にthemeHookが含まれる", blueskyPostText?.includes("一言テスト"));
    assert("short選択時: Bluesky投稿本文に説明文が含まれない", !blueskyPostText?.includes("説明文"));
  } else {
    assert("full選択時: Bluesky投稿本文に説明文が含まれる", blueskyPostText?.includes("説明文"));
  }
}

// ---------------------------------------------------------------------------
// runBot: Bug#43再発防止 - R2保存でpageUrlがSITE_URLと異なる値になった状態で
// short形式が選ばれたとき、Bluesky/Mastodon投稿本文にpageUrl（?id=付き）が
// 実際に反映されることを統合テストで確認する（pickPostFormat()は確率的なため、
// short形式が選ばれるまで最大30回リトライする。80%確率なので30回中一度も
// 選ばれない確率は無視できるほど小さい）
// ---------------------------------------------------------------------------
console.log("\n[runBot: R2保存後のpageUrlがshort形式投稿本文に反映される（Bug#43再発防止）]");
{
  function makeBucketMock() {
    return {
      async get() { return null; },
      async put() {},
      async head() { return null; },
    };
  }

  let blueskyPostText = null, mastoStatusText = null, formatSeen = null;
  for (let attempt = 0; attempt < 30 && formatSeen !== "short"; attempt++) {
    blueskyPostText = null;
    mastoStatusText = null;
    const bucket = makeBucketMock();
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      const u = String(url);
      if (u.includes("discord")) {
        const body = JSON.parse(opts?.body ?? "{}").content ?? "";
        const m = body.match(/🎲 フォーマット: (short|full)/);
        if (m) formatSeen = m[1];
        return { ok: true, status: 204, text: async () => "" };
      }
      if (u.includes("createSession")) return { ok: true, status: 200, text: async () => JSON.stringify({ accessJwt: "jwt", did: "did:plc:test" }) };
      if (u.includes("uploadBlob"))   return { ok: true, status: 200, text: async () => JSON.stringify({ blob: { ref: { $link: "ref" }, mimeType: "image/png", size: 100 } }) };
      if (u.includes("createRecord")) {
        const body = JSON.parse(opts?.body ?? "{}");
        blueskyPostText = body?.record?.text ?? null;
        return { ok: true, status: 200, text: async () => JSON.stringify({ uri: "at://test", cid: "cid" }) };
      }
      if (u.includes("/api/v2/media"))    return { ok: true, status: 200, text: async () => JSON.stringify({ id: "media1" }) };
      if (u.includes("/api/v1/statuses")) {
        // postStatusToMastodon()はapplication/x-www-form-urlencodedで送信するためJSON.parseではなくURLSearchParamsで読む
        mastoStatusText = new URLSearchParams(opts?.body ?? "").get("status");
        return { ok: true, status: 200, text: async () => JSON.stringify({ id: "status1", url: "https://mstdn.example/@user/1" }) };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({}) };
    };

    await runBot(
      {
        GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook",
        BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass",
        MASTODON_INSTANCE_URL: "https://mstdn.example", MASTODON_ACCESS_TOKEN: "masto-token",
        IMAGE_BUCKET: bucket,
      },
      async () => ({
        theme: "国際協力の日", description: "説明文",
        themeEn: "International Cooperation Day", descriptionEn: "desc",
        themeHook: "一言テスト", themeHookEn: "Hook text",
      }),
      async () => ({ imageData: "aW1h", mimeType: "image/png", source: "gemini" })
    );
    globalThis.fetch = origFetch;
  }

  assert("30回以内にshort形式が選ばれる", formatSeen === "short");
  assert("short選択時: Bluesky投稿本文にR2保存後のpageUrl（?id=）が含まれる", blueskyPostText?.includes("?id=bot/"));
  assert("short選択時: Bluesky投稿本文に裸のサイトURLで終わらない（pageUrlに置き換わっている）",
    !blueskyPostText?.includes("https://hiroshikuze.github.io/anniversary-cat-worker/\n"));
  assert("short選択時: Mastodon投稿本文にR2保存後のpageUrl（?id=）が含まれる", mastoStatusText?.includes("?id=bot/"));
  assert("short選択時: Mastodon投稿本文に裸のサイトURLで終わらない（pageUrlに置き換わっている）",
    !mastoStatusText?.includes("https://hiroshikuze.github.io/anniversary-cat-worker/\n"));
}

// ---------------------------------------------------------------------------
// buildPostText: guestSnsTag
// ---------------------------------------------------------------------------
console.log("\n[buildPostText: guestSnsTag]");
{
  const text = buildPostText("ねこの日", "説明文", undefined, "#dog");
  assert("guestSnsTag が含まれる",         text.includes("#dog"));
  assert("既存の #cat も含まれる",          text.includes("#cat"));
  assert("guestSnsTag は末尾タグ行に含まれる", text.indexOf("#dog") > text.indexOf("#にゃんバーサリー を作って"));
}
{
  const text = buildPostText("ねこの日", "説明文", undefined, null);
  assert("guestSnsTag null: 文字列 'null' が含まれない", !text.includes("null"));
  assert("guestSnsTag null: #cat は含まれる", text.includes("#cat"));
}

// ---------------------------------------------------------------------------
// buildMastodonText: guestSnsTag
// ---------------------------------------------------------------------------
console.log("\n[buildMastodonText: guestSnsTag]");
{
  const text = buildMastodonText("ねこの日", "説明文", "Cat Day", "A cat day", undefined, "#dog");
  assert("guestSnsTag が含まれる",         text.includes("#dog"));
  assert("既存の #cat も含まれる",          text.includes("#cat"));
}
{
  // themeEn 空のフォールバックでも guestSnsTag が含まれる
  const text = buildMastodonText("ねこの日", "説明文", "", "", undefined, "#dog");
  assert("themeEn 空フォールバック: guestSnsTag が含まれる", text.includes("#dog"));
}
{
  const text = buildMastodonText("ねこの日", "説明文", "Cat Day", "A cat day", undefined, null);
  assert("guestSnsTag null: 文字列 'null' が含まれない", !text.includes("null"));
  assert("guestSnsTag null: #cat は含まれる", text.includes("#cat"));
}

// ---------------------------------------------------------------------------
// pickCta（CTA行のローテーション・重み付き5パターン。Bot感低減のため2026-07追加）
// ---------------------------------------------------------------------------
console.log("\n[pickCta]");
{
  const CTA_DEFAULT_JA = "あなたも今日の #にゃんバーサリー を作ってみませんか？";
  const CTA_DEFAULT_EN = "Why don't you try making your own #Nyaniversary today?";

  const results = Array.from({ length: 300 }, () => pickCta());
  assert("{ja, en} 形式のオブジェクトを返す",
    results.every(c => typeof c.ja === "string" && typeof c.en === "string"));

  const jaSeen = new Set(results.map(c => c.ja));
  assert(`300回試行で複数パターンが出現する（実測: ${jaSeen.size}種）`, jaSeen.size > 1);

  const defaultCount = results.filter(c => c.ja === CTA_DEFAULT_JA).length;
  assert(`デフォルト文言（weight最大）が最頻出寄り (実測: ${defaultCount}/300)`, defaultCount > 300 * 0.25);

  const defaultPair = results.find(c => c.ja === CTA_DEFAULT_JA);
  assert("デフォルトja とデフォルトen が対になる", defaultPair.en === CTA_DEFAULT_EN);
}

{
  // 1000回試行で複数パターンが出現すること（全5パターン到達を緩めに確認）
  const seen = new Set();
  for (let i = 0; i < 1000; i++) seen.add(pickCta().ja);
  assert(`1000回試行で複数パターンが出現する (実測: ${seen.size}種)`, seen.size >= 4);
}

// ---------------------------------------------------------------------------
// pickPostFormat（投稿フォーマットのローテーション・short80%/full20%・2026-10追加）
// ---------------------------------------------------------------------------
console.log("\n[pickPostFormat]");
{
  const results = Array.from({ length: 1000 }, () => pickPostFormat());
  assert("戻り値は\"short\"または\"full\"のみ",
    results.every(f => f === "short" || f === "full"));

  const shortCount = results.filter(f => f === "short").length;
  const shortRatio = shortCount / 1000;
  assert(`short比率がおおよそ80%（実測: ${(shortRatio * 100).toFixed(1)}%）`,
    shortRatio > 0.65 && shortRatio < 0.95);

  const fullCount = results.filter(f => f === "full").length;
  assert(`full比率がおおよそ20%（実測: ${(fullCount / 1000 * 100).toFixed(1)}%）`,
    fullCount > 0);
}

// ---------------------------------------------------------------------------
// buildPostText: short形式（themeHook＋URL＋タグのみ・2026-10追加）
// ---------------------------------------------------------------------------
console.log("\n[buildPostText: short形式]");
{
  const text = buildPostText("国際協力の日", "国際社会における協力を考える日。", undefined, null, undefined,
    "にゃんこで国際親善できないかな？", "short");
  assert("themeHookが本文に含まれる", text.includes("にゃんこで国際親善できないかな？"));
  assert("サイトURLが含まれる", text.includes("https://hiroshikuze.github.io/anniversary-cat-worker/"));
  assert("テーマタグが含まれる", text.includes("#国際協力の日"));
  assert("固定タグが含まれる", text.includes("#AIart") && text.includes("#にゃんバーサリー"));
  assert("説明文は含まれない", !text.includes("国際社会における協力を考える日。"));
  assert("CTA文言（デフォルト）は含まれない", !text.includes("あなたも今日の #にゃんバーサリー を作ってみませんか？"));
  assert("📸作品URL行の絵文字は含まれない", !text.includes("📸"));
}
{
  // ゲストタグはshort形式でも残す（設計方針通り）
  const text = buildPostText("国際協力の日", "説明文", undefined, "#dog", undefined,
    "一言テスト", "short");
  assert("short形式でもguestSnsTagが含まれる", text.includes("#dog"));
}
{
  // themeHookが空の場合はshort指定でもfullにフォールバックする
  const text = buildPostText("国際協力の日", "説明文", undefined, null, undefined, null, "short");
  assert("themeHook空時: フォールバックでヘッダー文言が含まれる", text.includes("今日は「国際協力の日」！🐱"));
  assert("themeHook空時: 説明文が含まれる（full形式）", text.includes("説明文"));
}
{
  // format省略時は従来通りfull（後方互換）
  const text = buildPostText("国際協力の日", "説明文", undefined, null, undefined, "一言テスト");
  assert("format省略時はfull形式のまま（後方互換）", text.includes("今日は「国際協力の日」！🐱"));
  assert("format省略時はthemeHookが使われない", !text.includes("一言テスト"));
}
{
  // short形式でも300 grapheme以内（念のための安全網確認）
  const longHook = "あ".repeat(400);
  const text = buildPostText("テスト", "説明文", undefined, null, undefined, longHook, "short");
  const graphemes = [...new Intl.Segmenter().segment(text)].length;
  assert(`short形式: 長いthemeHookでも300 grapheme以内 (実測: ${graphemes})`, graphemes <= 300);
}
{
  // Bug#43: short形式はSITE_URL固定ではなくpageUrl（個別作品URL）を使う。
  // 既存テストはすべてpageUrl省略（=SITE_URLと同値）のケースのみでこのバグを検出できなかったため、
  // SITE_URLと異なるカスタムpageUrlを明示的に渡して検証する。
  const pageUrl = "https://hiroshikuze.github.io/anniversary-cat-worker/?id=bot/2026-10-09";
  const text = buildPostText("国際協力の日", "説明文", pageUrl, null, undefined, "一言テスト", "short");
  assert("short形式: pageUrl（?id=付き個別作品URL）が含まれる", text.includes(pageUrl));
  assert("short形式: 裸のSITE_URLは含まれない（pageUrlに置き換わっている）",
    !text.includes("https://hiroshikuze.github.io/anniversary-cat-worker/\n"));
}

// ---------------------------------------------------------------------------
// postStatusToMastodon: 5xxのリトライ（同じIdempotency-Keyで二重投稿を避ける・2026-10-29・Bug#50）
// ---------------------------------------------------------------------------
console.log("\n[postStatusToMastodon: 5xxリトライ]");
{
  const origFetch = globalThis.fetch;
  const textRes = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => body });
  // responses: 順に返す応答。"net"はネットワーク例外、"abort"はタイムアウト（AbortError）
  const install = (responses) => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), key: init.headers["Idempotency-Key"], body: init.body });
      const r = responses[Math.min(calls.length - 1, responses.length - 1)];
      if (r === "net")   throw new TypeError("fetch failed");
      if (r === "abort") { const e = new Error("timeout"); e.name = "AbortError"; throw e; }
      return r;
    };
    return calls;
  };
  const OK = textRes(200, JSON.stringify({ id: "s1", url: "https://m.test/@x/1" }));
  const HTML503 = textRes(503, "<!DOCTYPE html><html>503</html>");
  const post = () => postStatusToMastodon("https://m.test", "tok", "本文", "media1", null, 1);
  try {
    {
      const calls = install([OK]);
      const d = await post();
      assert("リトライ: 1回目で成功すれば1回だけ呼ぶ", calls.length === 1 && d.id === "s1");
    }
    {
      const calls = install([HTML503, OK]);
      const d = await post();
      assert("リトライ: 503のあと成功すれば投稿結果を返す", d.id === "s1" && calls.length === 2);
      assert("リトライ: 再送でも同じIdempotency-Key（二重投稿を避ける）", calls[0].key && calls[0].key === calls[1].key);
      assert("リトライ: 再送でも同じ本文", calls[0].body === calls[1].body);
    }
    {
      const calls = install([HTML503, HTML503, HTML503]);
      let err = null;
      try { await post(); } catch (e) { err = e; }
      assert("リトライ: 3回とも503なら失敗する（3試行まで）", err && calls.length === 3);
      assert("リトライ: 失敗時のメッセージにstatus=503を含む", err?.message.includes("status=503"));
      assert("リトライ: 3試行とも同じキー", new Set(calls.map(c => c.key)).size === 1);
    }
    {
      const calls = install(["net", OK]);
      const d = await post();
      assert("リトライ: ネットワーク例外のあと成功すれば投稿結果を返す", d.id === "s1" && calls.length === 2 && calls[0].key === calls[1].key);
    }
    {
      const calls = install([textRes(422, JSON.stringify({ error: "Validation failed" }))]);
      let err = null;
      try { await post(); } catch (e) { err = e; }
      assert("リトライ: 4xxはリトライしない", err && calls.length === 1 && err.message.includes("status=422"));
    }
    {
      const calls = install([textRes(429, JSON.stringify({ error: "Too many requests" }))]);
      let err = null;
      try { await post(); } catch (e) { err = e; }
      assert("リトライ: 429はリトライしない", err && calls.length === 1);
    }
    {
      const calls = install(["abort"]);
      let err = null;
      try { await post(); } catch (e) { err = e; }
      assert("リトライ: タイムアウト（AbortError）はリトライしない", err && calls.length === 1);
    }
    {
      // 別の呼び出しでは別のキー（投稿ごとに固有）
      const calls = install([OK]);
      await post(); await post();
      assert("リトライ: 呼び出しごとに別のIdempotency-Key", calls.length === 2 && calls[0].key !== calls[1].key);
    }
  } finally {
    globalThis.fetch = origFetch;
  }
}

// ---------------------------------------------------------------------------
// 「の季節」の見出し（季節の花補充エントリ・2026-10-28追加）
// ---------------------------------------------------------------------------
console.log("\n[見出し: 「の季節」は現在形]");
{
  // Bluesky full版: 「今日は〜の日！」ではなく「今は「〜」！」
  const text = buildPostText("秋桜の季節", "今の季節を彩る秋桜");
  assert("季節: 見出しが「今は「秋桜の季節」！🐱」で始まる", text.startsWith("今は「秋桜の季節」！🐱"));
  assert("季節: 「今日は」を含まない", !text.includes("今日は"));
  assert("季節: 「の日」を付けない", !text.includes("の季節」の日"));
}
{
  // 通常テーマ・「の日」で終わるテーマの見出しは変わらない
  assert("通常テーマは従来どおり", buildPostText("お花見", "説明").startsWith("今日は「お花見」の日！🐱"));
  assert("「の日」で終わるテーマは従来どおり", buildPostText("大仏の日", "説明").startsWith("今日は「大仏の日」！🐱"));
  // 境界: 「の季節」を途中に含むだけ（末尾でない）なら従来どおり
  assert("「の季節」が末尾でなければ従来どおり", buildPostText("の季節外れ", "説明").startsWith("今日は「の季節外れ」の日！🐱"));
}
{
  // Mastodon full版（英日）
  const text = buildMastodonText("秋桜の季節", "今の季節を彩る秋桜", "Cosmos Season", "Cosmos in bloom");
  assert("Mastodon季節: 英語見出しが It's \"...\" now!", text.startsWith('It\'s "Cosmos Season" now!'));
  assert("Mastodon季節: 英語に Today is を含まない", !text.includes("Today is"));
  assert("Mastodon季節: 日本語見出しが「今は…」", text.includes("今は「秋桜の季節」！🐱"));
  assert("Mastodon季節: 「今日は」を含まない", !text.includes("今日は"));
}
{
  // Mastodon: themeEnが空の日本語のみフォールバックも同じ見出し
  const text = buildMastodonText("秋桜の季節", "今の季節を彩る秋桜", "", "");
  assert("Mastodon季節（themeEn空）: 日本語見出しが「今は…」", text.startsWith("今は「秋桜の季節」！🐱"));
}
{
  // Mastodon: 通常テーマの英語見出しは変わらない
  const text = buildMastodonText("国際協力の日", "説明", "International Cooperation Day", "desc");
  assert("Mastodon通常: 英語見出しは Today is のまま", text.startsWith('Today is "International Cooperation Day"!'));
}
{
  // short形式は見出しを使わないため影響しない
  const text = buildPostText("秋桜の季節", "説明", undefined, null, undefined, "一言テスト", "short");
  assert("short形式: 見出しなし（themeHookが先頭）", text.startsWith("一言テスト"));
}

// ---------------------------------------------------------------------------
// buildMastodonText: short形式（themeHookEn/themeHook＋URL＋タグのみ・2026-10追加）
// ---------------------------------------------------------------------------
console.log("\n[buildMastodonText: short形式]");
{
  const text = buildMastodonText("国際協力の日", "説明文", "International Cooperation Day", "desc",
    undefined, null, undefined, "にゃんこで国際親善できないかな？", "Can cats help world peace?", "short");
  assert("英語themeHookEnが含まれる", text.includes("Can cats help world peace?"));
  assert("英語URL（?lang=en）が含まれる", text.includes("?lang=en"));
  assert("日本語themeHookが含まれる", text.includes("にゃんこで国際親善できないかな？"));
  assert("日本語URLが含まれる", text.includes("https://hiroshikuze.github.io/anniversary-cat-worker/"));
  assert("説明文（英日いずれも）は含まれない", !text.includes("desc") && !text.includes("説明文"));
  assert("CTA文言は含まれない", !text.includes("Why don't you try making your own"));
}
{
  // themeHookEnが空の場合は日本語のみ（Blueskyと同一テキスト）にフォールバック
  const text = buildMastodonText("国際協力の日", "説明文", "International Cooperation Day", "desc",
    undefined, null, undefined, "にゃんこで国際親善できないかな？", "", "short");
  assert("themeHookEn空時: 英語ブロックを含まない", !text.includes("?lang=en"));
  assert("themeHookEn空時: 日本語themeHookは含まれる", text.includes("にゃんこで国際親善できないかな？"));
}
{
  // ゲストタグはMastodon short形式でも残す（2026-10・ユーザー確認済み。
  // buildPostText側の同種テストと対にする）
  const text = buildMastodonText("国際協力の日", "説明文", "International Cooperation Day", "desc",
    undefined, "#dog", undefined, "一言テスト", "Hook text", "short");
  assert("Mastodon short形式でもguestSnsTagが含まれる", text.includes("#dog"));
}
{
  // themeHook（日本語）が空の場合はshort指定でもfullにフォールバックする
  const text = buildMastodonText("国際協力の日", "説明文", "International Cooperation Day", "desc",
    undefined, null, undefined, null, "Can cats help world peace?", "short");
  assert("themeHook空時: フォールバックで英語ヘッダーが含まれる", text.includes('Today is "International Cooperation Day"!'));
}
{
  // format省略時は従来通りfull（後方互換）
  const text = buildMastodonText("国際協力の日", "説明文", "International Cooperation Day", "desc",
    undefined, null, undefined, "一言テスト");
  assert("format省略時はfull形式のまま（後方互換）", text.includes('Today is "International Cooperation Day"!'));
  assert("format省略時はthemeHookが使われない", !text.includes("一言テスト"));
}
{
  // Bug#43: Mastodon short形式も日英どちらのURL行もpageUrlを使う（SITE_URL固定ではない）。
  // pageUrlはすでに?id=を持つため、full形式のenArtworkLineと同じく区切りは"&lang=en"（"?lang=en"ではない）。
  const pageUrl = "https://hiroshikuze.github.io/anniversary-cat-worker/?id=bot/2026-10-09";
  const text = buildMastodonText("国際協力の日", "説明文", "International Cooperation Day", "desc",
    pageUrl, null, undefined, "一言テスト", "Hook text", "short");
  assert("short形式: 英語URL行がpageUrl+&lang=en", text.includes(`${pageUrl}&lang=en`));
  assert("short形式: 日本語URL行がpageUrl", text.includes(`\n${pageUrl}\n`));
  assert("short形式: 裸のSITE_URLは含まれない（pageUrlに置き換わっている）",
    !text.includes("https://hiroshikuze.github.io/anniversary-cat-worker/\n") &&
    !text.includes("https://hiroshikuze.github.io/anniversary-cat-worker/?lang=en\n"));
}
{
  // pageUrl省略（=SITE_URLと同値）の場合は従来通り"?lang=en"（query文字列がまだないため）。
  const text = buildMastodonText("国際協力の日", "説明文", "International Cooperation Day", "desc",
    undefined, null, undefined, "一言テスト", "Hook text", "short");
  assert("short形式: pageUrl省略時は英語URLが?lang=en", text.includes("https://hiroshikuze.github.io/anniversary-cat-worker/?lang=en"));
  assert("short形式: pageUrl省略時は日本語URLがSITE_URL単体", text.includes("https://hiroshikuze.github.io/anniversary-cat-worker/\n"));
}

// ---------------------------------------------------------------------------
// buildPostText: cta引数
// ---------------------------------------------------------------------------
console.log("\n[buildPostText: cta引数]");
{
  const customCta = { ja: "テスト用CTA文言です", en: "Test CTA text" };
  const text = buildPostText("ねこの日", "説明文", undefined, null, customCta);
  assert("カスタムcta.jaが本文に反映される", text.includes("テスト用CTA文言です"));
  assert("デフォルトCTA文言は含まれない", !text.includes("あなたも今日の #にゃんバーサリー を作ってみませんか？"));
}
{
  // cta省略時は現行の固定文言のまま（後方互換）
  const text = buildPostText("ねこの日", "説明文");
  assert("cta省略時はデフォルト文言のまま", text.includes("あなたも今日の #にゃんバーサリー を作ってみませんか？"));
}

// ---------------------------------------------------------------------------
// buildMastodonText: cta引数
// ---------------------------------------------------------------------------
console.log("\n[buildMastodonText: cta引数]");
{
  const customCta = { ja: "テスト用CTA文言です", en: "Test CTA text" };
  const text = buildMastodonText("ねこの日", "説明文", "Cat Day", "A cat day", undefined, null, customCta);
  assert("カスタムcta.enが英語セクションに反映される", text.includes("Test CTA text"));
  assert("カスタムcta.jaが日本語セクションに反映される", text.includes("テスト用CTA文言です"));
  assert("デフォルトCTA文言は含まれない", !text.includes("あなたも今日の #にゃんバーサリー を作ってみませんか？"));
}
{
  // themeEn 空のフォールバックでも cta.ja が反映される
  const customCta = { ja: "テスト用CTA文言です", en: "Test CTA text" };
  const text = buildMastodonText("ねこの日", "説明文", "", "", undefined, null, customCta);
  assert("themeEn 空フォールバック: カスタムcta.jaが反映される", text.includes("テスト用CTA文言です"));
}
{
  // cta省略時は現行の固定文言のまま（後方互換）
  const text = buildMastodonText("ねこの日", "説明文", "Cat Day", "A cat day");
  assert("cta省略時: デフォルト英語CTAのまま", text.includes("Why don't you try making your own #Nyaniversary today?"));
  assert("cta省略時: デフォルト日本語CTAのまま", text.includes("あなたも今日の #にゃんバーサリー を作ってみませんか？"));
}

// ---------------------------------------------------------------------------
// CTA全パターン: 300 grapheme境界値ガード（Bluesky上限を壊さないことの確認）
// ---------------------------------------------------------------------------
console.log("\n[CTA全パターン: grapheme境界値]");
{
  const longTheme       = "世界パンダ保護と環境未来を考える日";
  const longDescription = "パンダの保護と地球環境の未来について、家族や友人と一緒に考えるきっかけとなる記念日です。";
  let maxGraphemes = 0;
  for (let i = 0; i < 100; i++) {
    const cta       = pickCta();
    const text       = buildPostText(longTheme, longDescription, undefined, null, cta);
    const graphemes  = [...new Intl.Segmenter().segment(text)].length;
    maxGraphemes = Math.max(maxGraphemes, graphemes);
  }
  assert(`全CTAパターンで300 grapheme以内 (実測最大: ${maxGraphemes})`, maxGraphemes <= 300);
}

// ---------------------------------------------------------------------------
// buildPostText / buildMastodonText: grapheme上限の実行時安全網（Bug#30）
// theme/description異常時でもheader・URL・CTA・タグを保持したまま上限内に収める
// ---------------------------------------------------------------------------
console.log("\n[buildPostText / buildMastodonText: grapheme安全網]");

function graphemeCount(text) {
  return [...new Intl.Segmenter().segment(text)].length;
}

{
  // 回帰: ruby HTML混入等でdescriptionが異常に長い場合でも300 grapheme以内に収まる
  const brokenDescription = "あ".repeat(400);
  const text = buildPostText("大仏の日", brokenDescription, "https://example.com/?id=bot/2026-07-24");
  assert("異常に長いdescriptionでも300 grapheme以内", graphemeCount(text) <= 300);
  assert("headerは保持される", text.includes("今日は「大仏の日」！🐱"));
  assert("artworkUrlは保持される", text.includes("https://example.com/?id=bot/2026-07-24"));
  assert("SITE_URLは保持される", text.includes("https://hiroshikuze.github.io/anniversary-cat-worker/"));
}
{
  // 境界値: 通常のtheme/descriptionは従来通り変化しない
  const text = buildPostText("大仏の日", "東大寺の大仏開眼法要が行われた記念日。");
  assert("通常時は従来通りの本文", text.startsWith("今日は「大仏の日」！🐱\n東大寺の大仏開眼法要が行われた記念日。"));
}
{
  // 境界値: descriptionが空でもクラッシュしない
  const text = buildPostText("大仏の日", "");
  assert("description空でもクラッシュしない", typeof text === "string" && graphemeCount(text) <= 300);
}

{
  // 回帰: Mastodon版もdescriptionEn/description異常時に500 grapheme以内に収まる
  const brokenDescription = "あ".repeat(400);
  const text = buildMastodonText("大仏の日", brokenDescription, "Great Buddha Day", "x".repeat(400));
  assert("異常に長いdescription/descriptionEnでも500 grapheme以内", graphemeCount(text) <= 500);
}
{
  // 境界値: themeEn空フォールバック時も500 grapheme以内に収まる
  const brokenDescription = "あ".repeat(400);
  const text = buildMastodonText("大仏の日", brokenDescription, "", "");
  assert("themeEn空フォールバック時も500 grapheme以内", graphemeCount(text) <= 500);
}
{
  // 境界値: 通常のtheme/descriptionは従来通り変化しない
  const text = buildMastodonText("大仏の日", "東大寺の大仏開眼法要が行われた記念日。", "Great Buddha Day", "Anniversary of the eye-opening ceremony.");
  assert("通常時は従来通り英語ヘッダーで始まる", text.startsWith('Today is "Great Buddha Day"!'));
}

// ---------------------------------------------------------------------------
// buildPostText: grapheme切り詰めのfast path回帰（Bug#32）
// text.length（UTF-16コード単位数）は書記素数の上界であることを利用し、
// text.length <= budgetの場合はIntl.Segmenterを呼ばずに済ませる最適化を追加した。
// UTF-16コード単位数と書記素数がズレる絵文字混じりの入力でも、正しく
// Segmenterベースの判定にフォールバックすることを確認する。
// ---------------------------------------------------------------------------
console.log("\n[buildPostText: grapheme fast path回帰]");
{
  // fast pathが使われるケース: 短いdescription（コード単位数 <= budget）はそのまま
  const text = buildPostText("大仏の日", "短い説明文");
  assert("fast path: 短いdescriptionはそのまま含まれる", text.includes("短い説明文"));
}
{
  // fast pathを迂回する必要があるケース: サロゲートペア絵文字を含み、
  // コード単位数 > 書記素数になる文字列でも正しく切り詰められる
  const emojiDescription = "🐱".repeat(200); // 1絵文字 = UTF-16コード単位2つ・書記素1つ
  const text = buildPostText("大仏の日", emojiDescription);
  const graphemes = [...new Intl.Segmenter().segment(text)].length;
  assert("絵文字混じりでも300 grapheme以内", graphemes <= 300);
}

// ---------------------------------------------------------------------------
// handleResearch: themeKana / descriptionKana
// ---------------------------------------------------------------------------
console.log("\n[handleResearch: themeKana / descriptionKana]");

// URL でモデル選択 API と research API を分岐するユーティリティ
function makeResearchFetchMock(researchJson) {
  return async (url) => {
    if (url.includes("/models?key=")) {
      // selectBestModel 用
      return {
        ok: true,
        text: async () => JSON.stringify({
          models: [{ name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] }],
        }),
      };
    }
    // handleResearch の generateContent 呼び出し
    return {
      ok: true,
      text: async () => JSON.stringify({
        candidates: [{
          content: { parts: [{ text: JSON.stringify(researchJson) }] },
          groundingMetadata: { groundingChunks: [], webSearchQueries: ["test query"] },
        }],
      }),
    };
  };
}

{
  // Gemini が themeKana / descriptionKana を返した場合はそのまま返却する
  const origFetch = globalThis.fetch;
  globalThis.fetch = makeResearchFetchMock({
    theme: "大仏の日",
    themeEn: "Great Buddha Day",
    description: "東大寺の大仏開眼法要が行われた記念日。",
    descriptionEn: "Anniversary of the eye-opening ceremony.",
    themeKana: "<ruby>大仏<rt>だいぶつ</rt></ruby>の<ruby>日<rt>ひ</rt></ruby>",
    descriptionKana: "<ruby>東大寺<rt>とうだいじ</rt></ruby>の<ruby>記念<rt>きねん</rt></ruby><ruby>日<rt>び</rt></ruby>。",
    visualHint: "large Buddha statue, temple, incense",
    foodItem: null,
    kanjiChar: "尊",
    sourceUrl: "https://example.com",
  });

  let result;
  try {
    result = await handleResearch({ date: "2026年5月21日" }, "test-key");
  } catch (e) {
    result = null;
    console.error("  handleResearch threw:", e.message);
  }
  globalThis.fetch = origFetch;

  assert("themeKana が返却される", typeof result?.themeKana === "string" && result.themeKana.includes("<ruby>"));
  assert("descriptionKana が返却される", typeof result?.descriptionKana === "string" && result.descriptionKana.includes("<ruby>"));
}
{
  // Gemini が themeKana を返さなかった場合は undefined になる
  const origFetch = globalThis.fetch;
  globalThis.fetch = makeResearchFetchMock({
    theme: "大仏の日",
    themeEn: "Great Buddha Day",
    description: "記念日の説明。",
    descriptionEn: "Description.",
    visualHint: "Buddha statue",
    foodItem: null,
    kanjiChar: "尊",
    sourceUrl: "https://example.com",
  });

  let result2;
  try {
    result2 = await handleResearch({ date: "2026年5月21日" }, "test-key");
  } catch (e) {
    result2 = null;
  }
  globalThis.fetch = origFetch;

  assert("themeKana 未返却時は undefined", !result2?.themeKana);
}

// ---------------------------------------------------------------------------
// handleResearch: プレーンテキストフィールドのHTMLタグ除去（Bug#30）
// Geminiがtheme等に誤ってruby HTMLを混入させるケースの回帰テスト
// ---------------------------------------------------------------------------
console.log("\n[handleResearch: HTMLタグ除去]");

{
  // 回帰: theme/description/themeEn/descriptionEnにruby HTMLが混入していても除去される
  const origFetch = globalThis.fetch;
  globalThis.fetch = makeResearchFetchMock({
    theme: "<ruby>劇画<rt>げきが</rt></ruby>の<ruby>日<rt>ひ</rt></ruby>",
    themeEn: "<b>Gekiga</b> Day",
    description: "大人向けの<ruby>劇画<rt>げきが</rt></ruby>文化を祝う記念日",
    descriptionEn: "A day celebrating <i>gekiga</i> culture.",
    themeKana: "<ruby>劇画<rt>げきが</rt></ruby>の<ruby>日<rt>ひ</rt></ruby>",
    descriptionKana: "<ruby>劇画<rt>げきが</rt></ruby>文化を祝う<ruby>記念日<rt>きねんび</rt></ruby>",
    themeHook: "<ruby>劇画<rt>げきが</rt></ruby>って猫目線でもアツいにゃ",
    themeHookEn: "<b>Gekiga</b> is intense, even for a cat.",
    visualHint: "cat reading manga",
    foodItem: null,
    kanjiChar: "画",
    sourceUrl: "https://example.com",
  });

  let result;
  try {
    result = await handleResearch({ date: "2026年7月24日" }, "test-key");
  } catch (e) {
    result = null;
    console.error("  handleResearch threw:", e.message);
  }
  globalThis.fetch = origFetch;

  assert("themeからHTMLタグが除去される", result?.theme === "劇画の日");
  assert("descriptionからHTMLタグが除去される", result?.description === "大人向けの劇画文化を祝う記念日");
  assert("themeEnからHTMLタグが除去される", result?.themeEn === "Gekiga Day");
  assert("descriptionEnからHTMLタグが除去される", result?.descriptionEn === "A day celebrating gekiga culture.");
  assert("themeHookからHTMLタグが除去される（2026-10追加）", result?.themeHook === "劇画って猫目線でもアツいにゃ");
  assert("themeHookEnからHTMLタグが除去される（2026-10追加）", result?.themeHookEn === "Gekiga is intense, even for a cat.");
  assert("themeKanaのruby HTMLは保持される（サニタイズ対象外）", result?.themeKana === "<ruby>劇画<rt>げきが</rt></ruby>の<ruby>日<rt>ひ</rt></ruby>");
  assert("descriptionKanaのruby HTMLは保持される（サニタイズ対象外）", result?.descriptionKana === "<ruby>劇画<rt>げきが</rt></ruby>文化を祝う<ruby>記念日<rt>きねんび</rt></ruby>");
}
{
  // themeHook/themeHookEn未返却時はundefined（旧データ・取得失敗時の後方互換確認）
  const origFetch = globalThis.fetch;
  globalThis.fetch = makeResearchFetchMock({
    theme: "大仏の日",
    themeEn: "Great Buddha Day",
    description: "記念日の説明。",
    descriptionEn: "Description.",
    visualHint: "Buddha statue",
    foodItem: null,
    kanjiChar: "尊",
    sourceUrl: "https://example.com",
  });

  let result;
  try {
    result = await handleResearch({ date: "2026年5月21日" }, "test-key");
  } catch (e) {
    result = null;
  }
  globalThis.fetch = origFetch;

  assert("themeHook未返却時はundefined（2026-10追加）", !result?.themeHook);
  assert("themeHookEn未返却時はundefined（2026-10追加）", !result?.themeHookEn);
}

{
  // 境界値: HTMLタグを含まない通常のtheme/descriptionは変化しない
  const origFetch = globalThis.fetch;
  globalThis.fetch = makeResearchFetchMock({
    theme: "大仏の日",
    themeEn: "Great Buddha Day",
    description: "東大寺の大仏開眼法要が行われた記念日。",
    descriptionEn: "Anniversary of the eye-opening ceremony.",
    visualHint: "large Buddha statue",
    foodItem: null,
    kanjiChar: "尊",
    sourceUrl: "https://example.com",
  });

  let result;
  try {
    result = await handleResearch({ date: "2026年5月21日" }, "test-key");
  } catch (e) {
    result = null;
  }
  globalThis.fetch = origFetch;

  assert("タグなしのthemeは変化しない", result?.theme === "大仏の日");
  assert("タグなしのdescriptionは変化しない", result?.description === "東大寺の大仏開眼法要が行われた記念日。");
}

// ---------------------------------------------------------------------------
// handleResearch: ctx.waitUntil()によるKV書き込み背景化（Bug#32追加調査）
// incrementUsageKv()のKV往復が計測区間を水増ししていた問題の是正。
// ctxが渡された場合はKV書き込みをctx.waitUntil()に委譲し、応答をブロックしない。
// ---------------------------------------------------------------------------
console.log("\n[handleResearch: ctx.waitUntil()によるKV書き込み背景化]");

function makeResearchFetchMockWithTokens(researchJson, totalTokenCount) {
  return async (url) => {
    if (url.includes("/models?key=")) {
      return {
        ok: true,
        text: async () => JSON.stringify({
          models: [{ name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] }],
        }),
      };
    }
    return {
      ok: true,
      text: async () => JSON.stringify({
        candidates: [{
          content: { parts: [{ text: JSON.stringify(researchJson) }] },
          groundingMetadata: { groundingChunks: [], webSearchQueries: ["test query"] },
        }],
        usageMetadata: { totalTokenCount },
      }),
    };
  };
}

{
  // ctxあり: put()が永久に解決しなくてもhandleResearch()はハングせず返り、
  // ctx.waitUntil()にusage・cpu集計のPromiseが委譲される
  const origFetch = globalThis.fetch;
  globalThis.fetch = makeResearchFetchMockWithTokens(
    { theme: "テスト記念日", description: "説明", sourceUrl: "https://example.com" },
    100
  );

  // put()はusage:/cpu-time:キーのみ永久にpendingのまま（selectBestModel()のtext-model:active書き込みは
  // 即座に解決させないと、そちら側のawaitでhandleResearch()自体がハングし本来の検証対象と混同する）
  const hangingKv = {
    async get() { return null; },
    async put(key) {
      if (key.startsWith("usage:") || key.startsWith("cpu-time:")) return new Promise(() => {});
    },
  };
  const waited = [];
  const mockCtx = { waitUntil(p) { waited.push(p); } };

  let result, threw = false;
  try {
    result = await handleResearch({ date: "2026年1月1日" }, "test-key", { RATE_KV: hangingKv }, mockCtx);
  } catch (e) {
    threw = true;
    console.error("  handleResearch threw:", e.message);
  }
  globalThis.fetch = origFetch;

  assert("ctxあり: put()が解決しなくてもhandleResearch()がハングせず返る", !threw && result?.theme === "テスト記念日");
  assert("ctxあり: ctx.waitUntil()が呼ばれる（usage・cpu用の2件）", waited.length === 2);
}

{
  // ctxなし: 従来通りKV書き込み完了までawaitされ、KVに実際に記録される（後方互換の確認）
  const origFetch = globalThis.fetch;
  globalThis.fetch = makeResearchFetchMockWithTokens(
    { theme: "テスト記念日2", description: "説明2", sourceUrl: "https://example.com" },
    150
  );

  const kv = makeKvMock();
  const result = await handleResearch({ date: "2026年1月2日" }, "test-key", { RATE_KV: kv });
  globalThis.fetch = origFetch;

  const today = new Date().toISOString().slice(0, 10);
  const usageStored = JSON.parse(kv.store[`usage:${today}`] ?? "{}");
  const cpuStored    = JSON.parse(kv.store[`cpu-time:${today}`] ?? "{}");

  assert("ctxなし: handleResearch()は正常に結果を返す", result?.theme === "テスト記念日2");
  assert("ctxなし: 応答が返るまでにusage KVへ書き込まれている", usageStored.textTokens === 150);
  assert("ctxなし: 応答が返るまでにcpu-time KVへ書き込まれている", cpuStored.research?.calls === 1);
}

// ----------------------------------------------------------
// formatDateKana: 日付ふりがな生成（frontend/index.html と同一ロジック）
// ----------------------------------------------------------
console.log("\n[formatDateKana]");
{
  function formatDateKana(d) {
    const parts = new Intl.DateTimeFormat("ja-JP", {
      year: "numeric", month: "numeric", day: "numeric", weekday: "long",
      timeZone: "Asia/Tokyo",
    }).formatToParts(d);
    const get = type => parts.find(p => p.type === type)?.value ?? "";
    const weekdayKana = {
      "日曜日": "にちようび", "月曜日": "げつようび", "火曜日": "かようび",
      "水曜日": "すいようび", "木曜日": "もくようび", "金曜日": "きんようび", "土曜日": "どようび",
    };
    const wd = get("weekday");
    const r = (k, f) => `<ruby>${k}<rp>(</rp><rt>${f}</rt><rp>)</rp></ruby>`;
    return `${get("year")}${r("年","ねん")}${get("month")}${r("月","がつ")}${get("day")}${r("日","にち")}${r(wd, weekdayKana[wd] ?? "")}`;
  }

  // 2026-05-24（日曜日）
  const sun = new Date("2026-05-24T12:00:00+09:00");
  const sunResult = formatDateKana(sun);
  assert("年数を含む", sunResult.includes("2026"));
  assert("年にrubyがある", sunResult.includes('<ruby>年<rp>(</rp><rt>ねん</rt><rp>)</rp></ruby>'));
  assert("月にrubyがある", sunResult.includes('<ruby>月<rp>(</rp><rt>がつ</rt><rp>)</rp></ruby>'));
  assert("日にrubyがある", sunResult.includes('<ruby>日<rp>(</rp><rt>にち</rt><rp>)</rp></ruby>'));
  assert("日曜日にrubyがある", sunResult.includes('<ruby>日曜日<rp>(</rp><rt>にちようび</rt><rp>)</rp></ruby>'));

  // 2026-05-25（月曜日）
  const mon = new Date("2026-05-25T12:00:00+09:00");
  const monResult = formatDateKana(mon);
  assert("月曜日にrubyがある", monResult.includes('<ruby>月曜日<rp>(</rp><rt>げつようび</rt><rp>)</rp></ruby>'));

  // 月（がつ）と月曜日（げつようび）が混在しても正しく分離される
  // 月曜日の結果: "...月<ruby>月曜日..." ではなく "...<ruby>月曜日..." になっているはず
  assert("月（数字）と月曜日が二重にrubyにならない", !monResult.includes('<ruby>月<rp>(</rp><rt>がつ</rt><rp>)</rp></ruby><ruby>月曜日'));
}

// ---------------------------------------------------------------------------
// buildSaleReplyTextJa / buildSaleReplyTextBilingual
// ---------------------------------------------------------------------------
console.log("\n[buildSaleReplyTextJa / buildSaleReplyTextBilingual]");
{
  const sale = {
    id: "test-sale",
    discountYen: 800,
    endDisplay: { month: 9, day: 3, weekdayJa: "木" },
    url: "https://suzuri.jp/nyanmusu",
  };

  const ja = buildSaleReplyTextJa(sale);
  assert("buildSaleReplyTextJa: URLが含まれる", ja.includes(sale.url));
  assert("buildSaleReplyTextJa: 割引額が含まれる", ja.includes("800円"));
  assert("buildSaleReplyTextJa: 終了日が含まれる", ja.includes("9/3"));
  assert("buildSaleReplyTextJa: 曜日が含まれる", ja.includes("木"));

  const bi = buildSaleReplyTextBilingual(sale);
  assert("buildSaleReplyTextBilingual: URLが含まれる", bi.includes(sale.url));
  assert("buildSaleReplyTextBilingual: 日本語割引額が含まれる", bi.includes("800円"));
  assert("buildSaleReplyTextBilingual: 英語割引額が含まれる", bi.includes("¥800"));
  assert("buildSaleReplyTextBilingual: 英語が日本語より先に来る", bi.indexOf("Sale") < bi.indexOf("今なら"));

  // stickerExcluded: 「ステッカーを除く」は対象外のセール（true）のときだけ付ける（2026-11）
  assert("stickerExcluded未定義: 日本語リプライに「ステッカーを除く」を付けない", !ja.includes("ステッカーを除く"));
  assert("stickerExcluded未定義: 英語リプライに「stickers excluded」を付けない", !bi.includes("stickers excluded"));
  assert("stickerExcluded未定義: バイリンガルの日本語側にも「ステッカーを除く」を付けない", !bi.includes("ステッカーを除く"));

  const saleExcl = { ...sale, stickerExcluded: true };
  const jaExcl = buildSaleReplyTextJa(saleExcl);
  const biExcl = buildSaleReplyTextBilingual(saleExcl);
  assert("stickerExcluded=true: 日本語リプライに「ステッカーを除く」を付ける", jaExcl.includes("ステッカーを除く"));
  assert("stickerExcluded=true: 英語リプライに「stickers excluded」を付ける", biExcl.includes("stickers excluded"));
  assert("stickerExcluded=true: バイリンガルの日本語側にも「ステッカーを除く」を付ける", biExcl.includes("ステッカーを除く"));
  assert("stickerExcluded=true: 終了日・URLは保持される", jaExcl.includes("9/3(木)") && jaExcl.includes(sale.url) && biExcl.includes("Sep 3"));

  const saleIncl = { ...sale, stickerExcluded: false };
  assert("stickerExcluded=false: 日本語リプライに「ステッカーを除く」を付けない", !buildSaleReplyTextJa(saleIncl).includes("ステッカーを除く"));
  assert("stickerExcluded=false: 英語リプライに「stickers excluded」を付けない", !buildSaleReplyTextBilingual(saleIncl).includes("stickers excluded"));

  // ブラックフライデー（最大1,000円・12/8（火）・ステッカー対象）の文面
  const bf = { ...sale, discountYen: 1000, endDisplay: { month: 12, day: 8, weekdayJa: "火" }, stickerExcluded: false };
  const jaBf = buildSaleReplyTextJa(bf);
  assert("BF: 日本語リプライは最大1000円・12/8(火)まで", jaBf.includes("最大1000円OFF") && jaBf.includes("12/8(火)まで"));
  assert("BF: 英語リプライは¥1000・Dec 8", buildSaleReplyTextBilingual(bf).includes("¥1000 off until Dec 8"));
  assert("BF: Bluesky 300字以内", [...new Intl.Segmenter("ja", { granularity: "grapheme" }).segment(jaBf)].length <= 300);
}

// ---------------------------------------------------------------------------
// frontend: _composeSaleBanner（window公開の純粋関数と同等のロジックを検証）
// ---------------------------------------------------------------------------
console.log("\n[frontend: _composeSaleBanner（バナー文言の出し分け）]");
{
  // frontend/index.html の _composeSaleBanner と同一ロジック（_calcWatermarkLayout と同じ検証方式）
  function composeSaleBanner(banner, note, amount, endDate, stickerExcluded) {
    const base = banner.replace("{amount}", amount).replace("{endDate}", endDate);
    return stickerExcluded === true ? base + note : base;
  }
  const BANNER = "SUZURIセール中！{endDate}まで最大{amount}円OFF";
  const NOTE   = "（ステッカーを除く）";

  assert("stickerExcluded=true: 注記が付く", composeSaleBanner(BANNER, NOTE, 800, "9/3(木)", true) === "SUZURIセール中！9/3(木)まで最大800円OFF（ステッカーを除く）");
  assert("stickerExcluded=false: 注記が付かない", composeSaleBanner(BANNER, NOTE, 1000, "12/8(火)", false) === "SUZURIセール中！12/8(火)まで最大1000円OFF");
  assert("stickerExcluded未定義: 注記が付かない（対象外と誤って書かない側に倒す）", composeSaleBanner(BANNER, NOTE, 1000, "12/8(火)", undefined) === "SUZURIセール中！12/8(火)まで最大1000円OFF");

  // frontendの翻訳に「ステッカーを除く」が基本文言へ残っていないこと（ハードコード再発防止）
  const html = readFileSync(new URL("../frontend/index.html", import.meta.url), "utf8");
  const bannerLines = html.split("\n").filter(l => /^\s*saleBanner\s*:/.test(l));
  assert("saleBanner（ja/en/kana）の3言語が存在する", bannerLines.length === 3);
  assert("saleBanner基本文言に「ステッカーを除く」「stickers excluded」を含まない", bannerLines.every(l => !l.includes("ステッカー") && !l.includes("stickers excluded") && !l.includes("のぞ")));
  const noteLines = html.split("\n").filter(l => /^\s*saleBannerStickerNote\s*:/.test(l));
  assert("saleBannerStickerNote（ja/en/kana）の3言語が存在する", noteLines.length === 3);
  assert("frontendが_composeSaleBannerを公開している", html.includes("window._composeSaleBanner"));
}

// ---------------------------------------------------------------------------
// GET /sale-info: stickerExcludedをフロントへ渡す
// ---------------------------------------------------------------------------
console.log("\n[GET /sale-info: stickerExcluded]");
{
  const mkSale = (stickerExcluded) => ({
    id: "test-sale", startUtcMs: Date.now() - 1000, endUtcMs: Date.now() + 1000 * 60 * 60,
    discountYen: 1000, endDisplay: { month: 12, day: 8, weekdayJa: "火" },
    ...(stickerExcluded === undefined ? {} : { stickerExcluded }),
    url: "https://suzuri.jp/nyanmusu",
  });
  const call = async () => {
    const res = await worker.fetch(new Request("https://x.example/sale-info"), {}, { waitUntil() {} });
    return res.json();
  };
  try {
    _setSaleForTest(mkSale(false));
    const incl = await call();
    assert("/sale-info: stickerExcluded=falseを返す", incl.active === true && incl.stickerExcluded === false && incl.discountYen === 1000);

    _setSaleForTest(mkSale(true));
    assert("/sale-info: stickerExcluded=trueを返す", (await call()).stickerExcluded === true);

    _setSaleForTest(mkSale(undefined));
    const undef = await call();
    assert("/sale-info: 未定義はfalseに正規化する（frontendが厳密比較できる）", undef.stickerExcluded === false);

    _setSaleForTest(null);
    const none = await call();
    assert("/sale-info: セールなしは{active:false}のみ", none.active === false && !("stickerExcluded" in none));
  } finally {
    _setSaleForTest(null);
  }
}

// ---------------------------------------------------------------------------
// runBot: セール告知リプライ
// ---------------------------------------------------------------------------
console.log("\n[runBot: セール告知リプライ]");
{
  const MASTO_INSTANCE = "https://mstdn-sale.example";
  const SALE = {
    id: "test-sale", startUtcMs: Date.now() - 1000, endUtcMs: Date.now() + 1000 * 60 * 60 * 24,
    discountYen: 800, endDisplay: { month: 9, day: 3, weekdayJa: "木" }, url: "https://suzuri.jp/nyanmusu",
  };

  const mockResearch = async () => ({ theme: "テスト記念日", description: "テスト説明文", sourceUrl: "https://example.com" });
  const mockGenerate = async () => ({ imageData: btoa("fake-image-data"), mimeType: "image/png", source: "gemini" });

  function makeJsonResponse(body, status = 200) {
    return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) };
  }

  // セール期間中: createRecordが2回（本体+リプライ）、statusesが2回（本体+リプライ）呼ばれ、
  // 2回目の呼び出しにそれぞれreply/in_reply_to_idが含まれる
  {
    _setSaleForTest(SALE);
    let createRecordCalls = 0;
    let statusesCalls = 0;
    const bodies = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      const u = String(url);
      if (u.includes("createSession"))  return makeJsonResponse({ accessJwt: "mock-jwt", did: "mock-did" });
      if (u.includes("uploadBlob"))     return makeJsonResponse({ blob: { $type: "blob", ref: { $link: "r" }, mimeType: "image/png", size: 1 } });
      if (u.includes("createRecord")) {
        createRecordCalls++;
        const body = JSON.parse(opts?.body ?? "{}");
        bodies.push(body);
        return createRecordCalls === 1
          ? makeJsonResponse({ uri: "at://main-post", cid: "cid-main" })
          : makeJsonResponse({ uri: "at://reply-post", cid: "cid-reply" });
      }
      if (u.includes("/api/v2/media"))  return makeJsonResponse({ id: "media123" });
      if (u.includes("/api/v1/statuses")) {
        statusesCalls++;
        const params = new URLSearchParams(opts?.body ?? "");
        bodies.push(Object.fromEntries(params));
        return makeJsonResponse({ id: `status-${statusesCalls}`, url: `${MASTO_INSTANCE}/@user/${statusesCalls}` });
      }
      return makeJsonResponse({}, 204);
    };
    await runBot(
      {
        GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "",
        BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass",
        MASTODON_INSTANCE_URL: MASTO_INSTANCE, MASTODON_ACCESS_TOKEN: "masto-token",
      },
      mockResearch, mockGenerate
    );
    globalThis.fetch = origFetch;
    _setSaleForTest(null);

    assert("セール期間中: createRecordが2回呼ばれる（本体+リプライ）", createRecordCalls === 2);
    assert("セール期間中: statusesが2回呼ばれる（本体+リプライ）", statusesCalls === 2);
    const blueskyReplyBody = bodies.find(b => b.record?.reply);
    assert("セール期間中: Blueskyリプライにreply.parentが含まれる", blueskyReplyBody?.record?.reply?.parent?.uri === "at://main-post");
    const mastoReplyBody = bodies.find(b => b.in_reply_to_id);
    assert("セール期間中: Mastodonリプライにin_reply_to_idが含まれる", mastoReplyBody?.in_reply_to_id === "status-1");
  }

  // セール期間外: リプライが送られない（既存フローに影響なし）
  {
    _setSaleForTest(null);
    let createRecordCalls = 0;
    let statusesCalls = 0;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("createSession"))  return makeJsonResponse({ accessJwt: "mock-jwt", did: "mock-did" });
      if (u.includes("uploadBlob"))     return makeJsonResponse({ blob: { $type: "blob", ref: { $link: "r" }, mimeType: "image/png", size: 1 } });
      if (u.includes("createRecord")) { createRecordCalls++; return makeJsonResponse({ uri: "at://main-post", cid: "cid-main" }); }
      if (u.includes("/api/v2/media"))  return makeJsonResponse({ id: "media123" });
      if (u.includes("/api/v1/statuses")) { statusesCalls++; return makeJsonResponse({ id: "status-1" }); }
      return makeJsonResponse({}, 204);
    };
    await runBot(
      {
        GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "",
        BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass",
        MASTODON_INSTANCE_URL: MASTO_INSTANCE, MASTODON_ACCESS_TOKEN: "masto-token",
      },
      mockResearch, mockGenerate
    );
    globalThis.fetch = origFetch;

    assert("セール期間外: createRecordは1回のみ（リプライなし）", createRecordCalls === 1);
    assert("セール期間外: statusesは1回のみ（リプライなし）", statusesCalls === 1);
  }

  // 本体投稿失敗時: リプライも送られない（parent情報がないため）
  {
    _setSaleForTest(SALE);
    let createRecordCalls = 0;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("createSession"))  return makeJsonResponse({ accessJwt: "mock-jwt", did: "mock-did" });
      if (u.includes("uploadBlob"))     return makeJsonResponse({ blob: { $type: "blob", ref: { $link: "r" }, mimeType: "image/png", size: 1 } });
      if (u.includes("createRecord")) { createRecordCalls++; return makeJsonResponse({ error: "InternalServerError" }, 500); }
      return makeJsonResponse({}, 204);
    };
    await runBot(
      {
        GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "",
        BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "pass",
        // Mastodon未設定・Blueskyのみ検証
      },
      mockResearch, mockGenerate
    );
    globalThis.fetch = origFetch;
    _setSaleForTest(null);

    assert("本体投稿失敗時: createRecordは1回のみ（リプライも送られない）", createRecordCalls === 1);
  }
}

// ---------------------------------------------------------------------------
// extractRecentArticleUrls / buildSaleCandidateMessage
// ---------------------------------------------------------------------------
console.log("\n[extractRecentArticleUrls / buildSaleCandidateMessage]");
{
  // 2026-11-23にSUZURIセール一覧（https://suzuri.jp/media/category/sale/）を実際に取得し、
  // 記事リンクの並び順（新着順）・リンク形式（相対パス・同じ記事のリンクが画像とタイトルで2回出る）を
  // そのまま再現した実データフィクスチャ。机上の推測パターンではなく、実際のHTML構造でテストする
  // （testing.mdの外部API調査ルールに準拠）
  const SALE_LIST_SLUGS_2026_11 = [
    "black_friday_202611", "keyboard-keychain-campaign-202611", "ninnin-sale_202610",
    "autumn_big_sale_202609", "ninnin-sale_202608", "gift-free-shipping-campaign-2607",
    "tshirt-sale-campaign_202607", "t-shirts-sale_202607",
  ];
  function makeRelativeListHtml(slugs) {
    return slugs
      .map(slug => `<a href="/media/journal_${slug}/"><img src="/x.jpg"></a>\n<a href="/media/journal_${slug}/">title</a>`)
      .join("\n") + '\n<a href="/media/category/sale/">sale</a><a href="/media/page/2/">2</a>';
  }
  function makeAbsoluteListHtml(slugs) {
    return slugs.map(slug => `<a class="c_linkto" href="https://suzuri.jp/media/journal_${slug}/">`).join("\n");
  }
  const BASE = "https://suzuri.jp/media/journal_";

  {
    const urls = extractRecentArticleUrls(makeRelativeListHtml(SALE_LIST_SLUGS_2026_11));
    assert("実データ（相対パス）: 上位3件を新着順で返す",
      JSON.stringify(urls) === JSON.stringify([
        `${BASE}black_friday_202611/`, `${BASE}keyboard-keychain-campaign-202611/`, `${BASE}ninnin-sale_202610/`,
      ]));
    assert("スラッグにsaleを含まない記事（black_friday）も先頭で拾える（2026-11の見逃しの再現）",
      urls[0] === `${BASE}black_friday_202611/`);
    assert("同じ記事への複数リンク（画像・タイトル）は1件にまとめる", new Set(urls).size === urls.length);
    assert("相対パスは絶対URLに正規化される", urls.every(u => u.startsWith("https://suzuri.jp/media/journal_")));
  }

  {
    const urls = extractRecentArticleUrls(makeAbsoluteListHtml(["ninnin-sale_202608", "gift-feature", "price-revision-20260818", "x1"]));
    assert("絶対URLのリンクにも対応する", urls[0] === `${BASE}ninnin-sale_202608/` && urls.length === 3);
  }

  {
    const mixed = makeRelativeListHtml(["a1"]) + "\n" + makeAbsoluteListHtml(["a1", "b2"]);
    const urls = extractRecentArticleUrls(mixed);
    assert("相対と絶対が混在しても同じ記事は重複しない", JSON.stringify(urls) === JSON.stringify([`${BASE}a1/`, `${BASE}b2/`]));
  }

  {
    const html = makeRelativeListHtml(SALE_LIST_SLUGS_2026_11);
    assert("limit=1: 先頭の1件のみ", extractRecentArticleUrls(html, 1).length === 1);
    assert("limit=100: 一覧の全記事（8件）", extractRecentArticleUrls(html, 100).length === 8);
    assert("limit=0: 空配列", extractRecentArticleUrls(html, 0).length === 0);
  }

  {
    const html = '<a href="/media/category/sale/">x</a><a href="/media/page/2/">y</a><a href="https://example.com/media/journal_evil/">z</a><a href="/media/">top</a>';
    assert("記事以外のリンク・他ドメインのリンクは対象外", extractRecentArticleUrls(html).length === 0);
  }

  {
    assert("空HTMLでも空配列を返す", extractRecentArticleUrls("").length === 0);
    assert("null/undefinedでもクラッシュせず空配列を返す", extractRecentArticleUrls(null).length === 0 && extractRecentArticleUrls(undefined).length === 0);
  }

  const sampleSaleInfo = {
    isSale: true,
    saleName: "ニンニンSALE",
    startDisplay: "2026-08-28 12:00 JST",
    endDisplay: "2026-09-03 23:59 JST",
    items: [
      { name: "Tシャツ", discountYen: 800, included: true },
      { name: "缶バッジ", discountYen: 100, included: true },
      { name: "アクリルキーホルダー", discountYen: 100, included: true },
      { name: "ステッカー", discountYen: 0, included: false },
    ],
  };
  const msg = buildSaleCandidateMessage(sampleSaleInfo, "https://suzuri.jp/media/journal_ninnin-sale_202608/");
  assert("buildSaleCandidateMessage: セール名が含まれる", msg.includes("ニンニンSALE"));
  assert("buildSaleCandidateMessage: 期間が含まれる", msg.includes("2026-08-28 12:00 JST") && msg.includes("2026-09-03 23:59 JST"));
  assert("buildSaleCandidateMessage: 対象商品の割引額が含まれる", msg.includes("Tシャツ 800円引き"));
  assert("buildSaleCandidateMessage: 対象外商品が明示される", msg.includes("ステッカー 対象外"));
  assert("buildSaleCandidateMessage: 元記事URLが含まれる", msg.includes("https://suzuri.jp/media/journal_ninnin-sale_202608/"));
  assert("buildSaleCandidateMessage: _currentSale更新の案内が含まれる", msg.includes("worker/sale.js"));

  // _currentSaleに入れる値の案内（2026-11・Bug#51）
  assert("ステッカー対象外: stickerExcluded: true を案内する", msg.includes("stickerExcluded: true"));
  assert("discountYenには対象商品の最大額（800）を案内する", msg.includes("discountYen: 800"));

  const bfInfo = {
    isSale: true, saleName: "SUZURIのブラックフライデー",
    startDisplay: "2026-11-27 12:00 JST", endDisplay: "2026-12-08 23:59 JST",
    items: [
      { name: "Tシャツ", discountYen: 1000, included: true },
      { name: "ステッカー", discountYen: 50, included: true },
      { name: "缶バッジ", discountYen: 50, included: true },
      { name: "アクリルキーホルダー", discountYen: 300, included: true },
    ],
  };
  const bfMsg = buildSaleCandidateMessage(bfInfo, "https://suzuri.jp/media/journal_black_friday_202611/");
  assert("ステッカー対象: stickerExcluded: false を案内する", bfMsg.includes("stickerExcluded: false") && !bfMsg.includes("stickerExcluded: true"));
  assert("最大額は商品の並び順によらず1000円", bfMsg.includes("discountYen: 1000"));

  const noStickerMsg = buildSaleCandidateMessage({ ...bfInfo, items: [{ name: "Tシャツ", discountYen: 1000, included: true }] }, "https://example.com/a");
  assert("ステッカーが抽出結果にない: 記事での確認を促し、true/falseを断定しない",
    noStickerMsg.includes("stickerExcluded") && noStickerMsg.includes("記事で確認") && !/stickerExcluded: (true|false)/.test(noStickerMsg));

  const noItemsMsg = buildSaleCandidateMessage({ isSale: true, saleName: "X", items: [] }, "https://example.com/b");
  assert("対象商品なし: discountYenも記事での確認を促し、0円を案内しない", !noItemsMsg.includes("discountYen: 0") && noItemsMsg.includes("discountYen"));
  assert("items未定義でもクラッシュしない", typeof buildSaleCandidateMessage({ isSale: true }, "https://example.com/c") === "string");
  assert("案内は人間の確認前提（記事で確認する旨を含む）", bfMsg.includes("記事で確認"));
}

// ---------------------------------------------------------------------------
// checkForNewSale: 統合テスト
// ---------------------------------------------------------------------------
// 2026-08にgemini-2.5-flash-liteを固定文字列でハードコードしていたため、実際のCron発火で
// モデル廃止(404)により抽出が失敗した（revision_log.md参照）。selectBestModel()による動的選択に
// 修正したため、ここではモデル名を仮定せず「/models?key=」→「:generateContent」の順で
// 呼ばれることを検証する（handleResearch()のテストと同じパターン）。
// 2026-11: 取得元をcategory/sale/へ変更し、スラッグのキーワード判定をやめて、未処理の記事を
// 上位3件までGeminiのisSaleで判定する方式に変更した（ブラックフライデーの見逃し・revision_log.md参照）
console.log("\n[checkForNewSale: 統合テスト]");
{
  const SALE_LIST_URL = "https://suzuri.jp/media/category/sale/";
  const BF  = "https://suzuri.jp/media/journal_black_friday_202611/";
  const KBD = "https://suzuri.jp/media/journal_keyboard-keychain-campaign-202611/";
  const NIN = "https://suzuri.jp/media/journal_ninnin-sale_202610/";
  const AUT = "https://suzuri.jp/media/journal_autumn_big_sale_202609/";
  const slugOf = (u) => u.replace("https://suzuri.jp/media/journal_", "").replace(/\/$/, "");
  const listHtml = (urls) => urls.map(u => `<a href="/media/journal_${slugOf(u)}/">x</a>`).join("\n");

  const GEMINI_BY_MARK = {
    black_friday_202611: { isSale: true, saleName: "SUZURIのブラックフライデー", startDisplay: "2026-11-27 12:00 JST", endDisplay: "2026-12-08 23:59 JST", items: [{ name: "Tシャツ", discountYen: 1000, included: true }] },
    "ninnin-sale_202610": { isSale: true, saleName: "ニンニンSALE", startDisplay: "2026-10-23", endDisplay: "2026-10-27", items: [{ name: "Tシャツ", discountYen: 700, included: true }] },
    "keyboard-keychain-campaign-202611": { isSale: false, saleName: "", startDisplay: "", endDisplay: "", items: [] },
  };

  // fetchモック。記事本文には「MARK_<slug>」を埋め込み、generateContentのリクエスト本文からどの記事の
  // 判定かを見分けて返す。calls[]に取得したURLを記録する
  function makeFetchMock({ listHtml: html, geminiStatus = 200, failArticle = null, listStatus = 200 } = {}) {
    const calls = [];
    const fn = async (url, opts) => {
      const u = String(url);
      calls.push(u);
      if (u === SALE_LIST_URL || u.includes("/media/category/")) {
        return { ok: listStatus < 400, status: listStatus, text: async () => html ?? "" };
      }
      if (u.includes("/models?key=")) {
        return { ok: true, text: async () => JSON.stringify({ models: [{ name: "models/gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] }] }) };
      }
      if (/:generateContent/.test(u)) {
        const body = String(opts?.body ?? "");
        const slug = Object.keys(GEMINI_BY_MARK).find(s => body.includes(`MARK_${s}`));
        const json = GEMINI_BY_MARK[slug] ?? { isSale: false, saleName: "", startDisplay: "", endDisplay: "", items: [] };
        return {
          ok: geminiStatus < 400, status: geminiStatus,
          text: async () => JSON.stringify(
            geminiStatus < 400
              ? { candidates: [{ content: { parts: [{ text: JSON.stringify(json) }] } }] }
              : { error: { message: "not available" } }
          ),
        };
      }
      if (u.includes("/media/journal_")) {
        if (failArticle && u.includes(failArticle)) return { ok: false, status: 500, text: async () => "error" };
        return { ok: true, text: async () => `<html><body>MARK_${slugOf(u)}</body></html>` };
      }
      return { ok: true, text: async () => "{}" };
    };
    fn.calls = calls;
    return fn;
  }

  async function run(env, fetchMock) {
    const sent = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = fetchMock;
    try {
      await checkForNewSale({ GEMINI_API_KEY: "test-key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook", ...env }, null, async (w, message) => { sent.push(message); });
    } finally {
      globalThis.fetch = origFetch;
    }
    return sent;
  }
  const processedOf = (kv) => JSON.parse(kv.store["sale-check:processed"] ?? "null");

  // ── 正常系: スラッグにsaleを含まない記事（ブラックフライデー）を検知→Gemini抽出→Discord通知→既読化 ──
  {
    const kv = makeKvMock();
    const f = makeFetchMock({ listHtml: listHtml([BF, KBD, NIN]) });
    const sent = await run({ RATE_KV: kv }, f);
    assert("スラッグにsaleを含まないセール記事を検知して通知する", sent.some(m => m.includes("ブラックフライデー")));
    assert("取得元はセール一覧（category/sale/）で、category/news/は見ない", f.calls[0] === SALE_LIST_URL && !f.calls.some(u => u.includes("/category/news/")));
    assert("セール以外の記事（isSale=false）は通知しない", !sent.some(m => m.includes(KBD)));
    const processed = processedOf(kv);
    assert("処理済みURLに、セール記事・セール以外の記事の両方が記録される", processed?.includes(BF) && processed?.includes(KBD));
    assert("処理済みURLは新しい順（一覧の並び）で保持される", processed?.indexOf(BF) < processed?.indexOf(KBD));
  }

  // ── セール以外の記事が先頭でも、その下のセール記事を拾う（直近1件だけ見る方式の欠陥） ──
  {
    const kv = makeKvMock();
    const sent = await run({ RATE_KV: kv }, makeFetchMock({ listHtml: listHtml([KBD, BF]) }));
    assert("セール以外の記事が先頭でも、下のセール記事を通知する", sent.some(m => m.includes("ブラックフライデー")));
  }

  // ── 上限: 上位3件までしか見ない（4件目は取得もGemini判定もしない） ──
  {
    const f = makeFetchMock({ listHtml: listHtml([BF, KBD, NIN, AUT]) });
    await run({ RATE_KV: makeKvMock() }, f);
    assert("4件目の記事は取得しない（サブリクエストの上限対策）", !f.calls.some(u => u.includes("autumn_big_sale")));
    assert("上位3件の記事は取得する", [BF, KBD, NIN].every(u => f.calls.includes(u)));
  }

  // ── 移行: 旧キー（sale-check:last-notified）のURLは処理済みとして扱い、再通知しない ──
  {
    const kv = makeKvMock();
    kv.store["sale-check:last-notified"] = NIN;
    const f = makeFetchMock({ listHtml: listHtml([BF, KBD, NIN]) });
    const sent = await run({ RATE_KV: kv }, f);
    assert("旧キーのURLは再取得も再通知もしない", !f.calls.includes(NIN) && !sent.some(m => m.includes("ニンニンSALE")));
    assert("旧キー以外の新しい記事は通常どおり通知する", sent.some(m => m.includes("ブラックフライデー")));
  }

  // ── 境界値: すべて処理済みなら、記事取得もGemini呼び出しもせずに終了する（大半の日はここで終了） ──
  {
    const kv = makeKvMock();
    kv.store["sale-check:processed"] = JSON.stringify([BF, KBD, NIN]);
    const f = makeFetchMock({ listHtml: listHtml([BF, KBD, NIN]) });
    const sent = await run({ RATE_KV: kv }, f);
    assert("処理済みの記事は再通知しない", sent.length === 0);
    assert("処理済みのみのときは一覧取得以外のfetchをしない（Gemini・記事取得なし）", f.calls.length === 1 && f.calls[0] === SALE_LIST_URL);
  }

  // ── 2回目の実行（実際のCronの流れ）: 初回で既読化された記事は、翌日は何もしない ──
  {
    const kv = makeKvMock();
    const html = listHtml([BF, KBD, NIN]);
    await run({ RATE_KV: kv }, makeFetchMock({ listHtml: html }));
    const f2 = makeFetchMock({ listHtml: html });
    const sent2 = await run({ RATE_KV: kv }, f2);
    assert("翌日の実行では再通知しない", sent2.length === 0);
    assert("翌日の実行は一覧取得のみで終わる", f2.calls.length === 1);
  }

  // ── 新しい記事が追加された日: 新しい記事だけを判定する ──
  {
    const kv = makeKvMock();
    kv.store["sale-check:processed"] = JSON.stringify([KBD, NIN]);
    const f = makeFetchMock({ listHtml: listHtml([BF, KBD, NIN]) });
    const sent = await run({ RATE_KV: kv }, f);
    assert("新しい記事（先頭）だけを取得・通知する", f.calls.includes(BF) && !f.calls.includes(KBD) && sent.some(m => m.includes("ブラックフライデー")));
    const processed = processedOf(kv);
    assert("新しい記事が処理済み配列の先頭に追加され、既存分も残る", processed[0] === BF && processed.includes(KBD) && processed.includes(NIN));
  }

  // ── 処理済み配列の上限（PROCESSED_MAX=20）: 古いものから捨てる ──
  {
    const kv = makeKvMock();
    const old = Array.from({ length: 25 }, (_, i) => `https://suzuri.jp/media/journal_old-${i}/`);
    kv.store["sale-check:processed"] = JSON.stringify(old);
    await run({ RATE_KV: kv }, makeFetchMock({ listHtml: listHtml([BF]) }));
    const processed = processedOf(kv);
    assert("処理済み配列は最大20件に収まる", processed.length === 20);
    assert("新しい記事は残り、最も古い記事が捨てられる", processed[0] === BF && !processed.includes(old[24]));
  }

  // ── エラー系: Geminiモデルが404等で失敗した場合は「手動確認要」を通知し、既読にしない ──
  {
    const kv = makeKvMock();
    const sent = await run({ RATE_KV: kv }, makeFetchMock({ listHtml: listHtml([BF]), geminiStatus: 404 }));
    assert("Gemini抽出失敗時は手動確認要の通知を送る", sent.some(m => m.includes("手動確認") && m.includes(BF)));
    assert("Gemini抽出失敗時は処理済みに追加しない（翌日再試行される）", kv.store["sale-check:processed"] === undefined);
  }

  // ── エラー系: 一部の記事だけ取得に失敗しても、他の記事の処理は続ける ──
  {
    const kv = makeKvMock();
    const sent = await run({ RATE_KV: kv }, makeFetchMock({ listHtml: listHtml([BF, NIN]), failArticle: "ninnin-sale_202610" }));
    assert("取得に失敗した記事は手動確認要の通知を送る", sent.some(m => m.includes("手動確認") && m.includes(NIN)));
    assert("他の記事（ブラックフライデー）は通常どおり通知する", sent.some(m => m.includes("ブラックフライデー")));
    const processed = processedOf(kv);
    assert("成功した記事だけが処理済みになり、失敗した記事は翌日再試行される", processed?.includes(BF) && !processed?.includes(NIN));
  }

  // ── エラー系: 一覧取得自体が失敗した場合 ──
  {
    const kv = makeKvMock();
    const sent = await run({ RATE_KV: kv }, makeFetchMock({ listHtml: "", listStatus: 500 }));
    assert("一覧取得失敗時は手動確認要の通知を送る", sent.some(m => m.includes("セール一覧取得エラー") && m.includes("手動確認")));
    assert("一覧取得失敗時はKVを更新しない", kv.store["sale-check:processed"] === undefined);
  }

  // ── 境界値: 一覧に記事リンクが1件もない場合はクラッシュせず通常運用として終了 ──
  {
    const kv = makeKvMock();
    const sent = await run({ RATE_KV: kv }, makeFetchMock({ listHtml: "<html>no articles</html>" }));
    assert("記事リンクなしでも通知もKV更新もせず終了する", sent.length === 0 && kv.store["sale-check:processed"] === undefined);
  }

  // ── GEMINI_API_KEY未設定: 抽出をスキップし、既読にしない ──
  {
    const kv = makeKvMock();
    const f = makeFetchMock({ listHtml: listHtml([BF]) });
    const sent = await run({ RATE_KV: kv, GEMINI_API_KEY: "" }, f);
    assert("GEMINI_API_KEY未設定時は記事を取得せず、既読にもしない", sent.length === 0 && !f.calls.includes(BF) && kv.store["sale-check:processed"] === undefined);
  }
}

console.log("\n[renderElementToPng: Satori+resvgのモック経由呼び出し]");
{
  {
    let receivedSvg = null;
    const mockSatori = async (element, options) => {
      receivedSvg = `<svg width="${options.width}" height="${options.height}"></svg>`;
      return receivedSvg;
    };
    const mockPngBytes = new Uint8Array([1, 2, 3]);
    class MockResvg {
      constructor(svg, opts) { this.svg = svg; this.opts = opts; }
      render() { return { asPng: () => mockPngBytes }; }
    }
    _setSatoriForTest(mockSatori);
    _setResvgForTest(MockResvg);

    const element = { type: "div", props: { children: "test" } };
    const png = await renderElementToPng(element, { width: 100, height: 50, fonts: [] });

    assert("Satoriが呼ばれてSVGを生成する", receivedSvg?.includes("width=\"100\""));
    assert("resvgのレンダリング結果（PNGバイト列）が返る", png === mockPngBytes);

    _setSatoriForTest(null);
    _setResvgForTest(null);
  }

  {
    // ensureResvg()自体が失敗した場合（WASM初期化失敗等）はrenderElementToPngもエラーを伝播する
    _setSatoriForTest(async () => "<svg></svg>");
    _setResvgForTest(null);
    let threw = false;
    try {
      await renderElementToPng({ type: "div", props: {} }, { width: 10, height: 10, fonts: [] }, {
        ensureResvgFn: async () => { throw new Error("resvg wasm init failed"); },
      });
    } catch {
      threw = true;
    }
    assert("resvg初期化失敗時はエラーを投げる", threw);
    _setSatoriForTest(null);
  }

  {
    // 2026-09実機バグ: compositeMonthlyWallpaper()がカレンダー版・署名版を
    // Promise.all()で並行生成するため、ensureResvg()も並行に呼ばれる。
    // 一度きりのロード関数（@resvg/resvg-wasmのinitWasm()を模擬）を2回呼んでしまうと
    // 本番で"Already initialized"例外になっていた。シングルフライトで1回に限定されることを検証する
    _setResvgForTest(null);
    let loadCalls = 0;
    const loadResvgFn = async () => {
      loadCalls += 1;
      if (loadCalls > 1) throw new Error("Already initialized. The `initWasm()` function can be used only once.");
      await new Promise((resolve) => setTimeout(resolve, 10)); // 並行呼び出しが重なる時間を確保
      return class MockResvg {};
    };
    await Promise.all([
      ensureResvg({ loadResvgFn }),
      ensureResvg({ loadResvgFn }),
    ]);
    assert("並行呼び出しでもロード関数は1回しか呼ばれない", loadCalls === 1);
    _setResvgForTest(null);
  }
}

console.log("\n[_daysInMonth: 正常系・境界値]");
{
  assert("2026年9月は30日", _daysInMonth(2026, 9) === 30);
  assert("2026年10月は31日", _daysInMonth(2026, 10) === 31);
  assert("2026年2月（平年）は28日", _daysInMonth(2026, 2) === 28);
  assert("2028年2月（うるう年）は29日", _daysInMonth(2028, 2) === 29);
  assert("2026年12月は31日", _daysInMonth(2026, 12) === 31);
}

console.log("\n[_buildCalendarWeeks: 正常系・境界値]");
{
  const octWeeks = _buildCalendarWeeks(2026, 10);
  const octFlat = octWeeks.flat().filter((d) => d !== null);
  assert("10月の日数合計が31件そろう", octFlat.length === 31);
  assert("10月1日が正しい曜日列に入る（2026-10-01は木曜=col4）", octWeeks[0][4] === 1);
  assert("最終週に31日が含まれる", octWeeks[octWeeks.length - 1].includes(31));

  const febWeeks = _buildCalendarWeeks(2026, 2);
  const febFlat = febWeeks.flat().filter((d) => d !== null);
  assert("平年2月の日数合計が28件そろう", febFlat.length === 28);

  const leapFebWeeks = _buildCalendarWeeks(2028, 2);
  const leapFebFlat = leapFebWeeks.flat().filter((d) => d !== null);
  assert("うるう年2月の日数合計が29件そろう", leapFebFlat.length === 29);
}

console.log("\n[_dayColor: 日曜/祝日/土曜/平日の色分け]");
{
  assert("日曜（weekday=0）は赤系", _dayColor(2026, 10, 4, 0) === "#c0392b");
  assert("土曜（weekday=6）は青系", _dayColor(2026, 10, 3, 6) === "#2e6da4");
  assert("元日（祝日）は平日曜日でも赤系", _dayColor(2026, 1, 1, 4) === "#c0392b");
  assert("通常の平日は既定色", _dayColor(2026, 10, 5, 1) === "#2b2b2b");
}

console.log("\n[_buildCalendarOverlayElement: 構造]");
{
  const el = _buildCalendarOverlayElement(2026, 10, { width: 1080, height: 1920 });
  assert("ルート要素はdiv", el.type === "div");
  // Bug#39: 署名（© nyanmusu）は事前生成PNGアセット化し、watermark()でPhoton側から貼り付ける
  // ようになったため、Satori要素ツリーからは削除された（badge・calendarPanelの2要素のみ）
  assert("badge・calendarPanelの2要素を持つ（署名要素は含まない）", el.props.children.length === 2);
  // Bug#37: 月名バッジ（先頭の子要素）に月番号（例: 10月→"10"）が含まれていることを検証。
  // el全体に対する文字列チェックだとカレンダー本体の日付セル（10月なら「10日」）と衝突して
  // 誤検知するため、monthBadge要素（children[0]）だけを対象にする
  const monthBadgeJson = JSON.stringify(el.props.children[0]);
  assert("月名バッジに月番号を含む（10月→\"10\"）", monthBadgeJson.includes("\"10\""));
  assert("月名バッジに英語月名を含む（10月→October）", monthBadgeJson.includes("October"));
  assert("要素ツリーに署名テキストを含まない（PNGアセット化されたため）", !JSON.stringify(el).includes("nyanmusu"));

  // Bug#38: スマートフォン実機（iPhone 17 Pro）で月名バッジ・カレンダー帯が画面端に
  // 見切れていた。SAFE_AREA_RATIO（全高の約9%）・CALENDAR_MARGIN_RATIO（全幅の約12.25%、
  // カレンダー帯の横幅は約75.5%に相当）を1080x1920基準で検証する
  const safeArea = Math.round(1920 * 0.09); // 173
  const calMargin = Math.round(1080 * 0.1225); // 132
  const monthBadgeStyle = el.props.children[0].props.style;
  const calendarPanelStyle = el.props.children[1].props.style;
  // 2026-09追記: 月名バッジのみユーザー指定の具体的な座標(160px, 260px / 1080x1920基準)を使う。
  // calendarPanelのSAFE_AREA_RATIO/CALENDAR_MARGIN_RATIOとは意図的に一致しない
  const badgeLeft = Math.round(1080 * (160 / 1080)); // 160
  const badgeTop = Math.round(1920 * (260 / 1920)); // 260
  assert("月名バッジのtopがユーザー指定の座標(260px相当)", monthBadgeStyle.top === badgeTop);
  assert("月名バッジのleftがユーザー指定の座標(160px相当)", monthBadgeStyle.left === badgeLeft);
  assert("カレンダー帯の左右マージンが約12.25%（横幅約75.5%相当）", calendarPanelStyle.left === calMargin && calendarPanelStyle.right === calMargin);
  assert("カレンダー帯のbottomが下部セーフエリア＋署名との間隔分だけ浮いている", calendarPanelStyle.bottom === safeArea + 32);
}

console.log("\n[_buildCalendarOverlayElement: 縮小解像度でのフォントサイズスケーリング]");
{
  // 2026-09追記: error 1102対策として、compositeMonthlyWallpaper()の出力解像度をデフォルト
  // 1080x1920から540x960へ変更した（詳細はarchitecture.mdの「最終拡大の撤回」参照）。
  // 固定px値だったフォントサイズ等が基準幅1080に対する比率(elementScale)でスケールされることを検証する
  const elHalf = _buildCalendarOverlayElement(2026, 10, { width: 540, height: 960 });
  const monthNumberStyleHalf = elHalf.props.children[0].props.children[0].props.style;
  const headerCellStyleHalf = elHalf.props.children[1].props.children[0].props.children[0].props.style;
  assert("width=540のとき月名バッジの月番号フォントサイズは半分(72→36)", monthNumberStyleHalf.fontSize === 36);
  assert("width=540のとき曜日見出しフォントサイズは半分(22→11)", headerCellStyleHalf.fontSize === 11);

  // width=1080（基準）指定時は従来と完全に同じ値になる（後方互換）
  const elFull = _buildCalendarOverlayElement(2026, 10, { width: 1080, height: 1920 });
  const monthNumberStyleFull = elFull.props.children[0].props.children[0].props.style;
  assert("width=1080（基準）のとき月番号フォントサイズは従来通り72", monthNumberStyleFull.fontSize === 72);
}

console.log("\n[compositeMonthlyWallpaper: モック経由の合成]");
{
  const mockBytes = new Uint8Array([1, 2, 3]);
  // Bug#37: get_raw_pixelsを追加（_detectCropBox()用）。デフォルトは全面白（255）を返し、
  // _detectCropBox()がnullを返す＝再センタリング不要という既存挙動を変えない
  function makeMockPhotonImage(w = 2000, h = 1000, pixels = null) {
    return {
      get_width: () => w,
      get_height: () => h,
      get_bytes: () => mockBytes,
      get_raw_pixels: () => pixels ?? new Uint8Array(w * h * 4).fill(255),
      free: () => {},
    };
  }
  const MockPhotonImage = {
    new_from_byteslice: () => makeMockPhotonImage(),
  };
  const resizeCalls = [];
  // Bug#39: 署名は事前生成PNGアセット化されwatermark()で貼り付けられる。何が貼り付けられたか
  // を検証できるよう、watermarkCallsに(target, stamp, x, y)を記録する
  const watermarkCalls = [];
  const mockFns = {
    resize: (img, w, h, filter) => { resizeCalls.push({ w, h, filter }); return makeMockPhotonImage(w, h); },
    crop: () => makeMockPhotonImage(1080, 1920),
    SamplingFilter: { Lanczos3: "Lanczos3", Nearest: "Nearest" },
    watermark: (target, stamp, x, y) => { watermarkCalls.push({ target, stamp, x, y }); },
  };

  const renderCalls = [];
  const renderElementToPngFn = async (element, options) => {
    renderCalls.push({ element, options });
    return new Uint8Array([9, 9, 9]);
  };

  const mockSignatureBytes = new Uint8Array([7, 7, 7]);
  _setSignatureAssetForTest(mockSignatureBytes);

  const result = await compositeMonthlyWallpaper("YmFzZTY0", 2026, 10, {
    ensurePhotonFn: async () => {},
    getPhotonImageFn: () => MockPhotonImage,
    getPhotonFnsFn: () => mockFns,
    renderElementToPngFn,
    ensureFontsFn: async () => {},
    getFontsFn: () => [],
  });

  assert("合成成功時はcomposited=true", result.composited === true);
  assert("カレンダーあり版・なし版の両方を返す", typeof result.calendarImageData === "string" && typeof result.noCalendarImageData === "string");
  // Bug#37追記: カレンダーなし版のSatori/resvg呼び出しを廃止したため、Satori/resvg経由の
  // renderElementToPngFn()はカレンダー版1回のみ呼ばれる（従来の2回から半減）
  assert("Satori/resvg経由のオーバーレイ描画はカレンダー版1回のみ", renderCalls.length === 1);
  // Bug#39: カレンダー版はカレンダー格子オーバーレイ＋署名の2回、カレンダーなし版は署名のみの1回、
  // 合計3回watermark()が呼ばれる（署名はPhotonのdraw系APIではなく事前生成PNGを貼り付ける方式に統一）
  assert("watermark()はカレンダー版2回＋カレンダーなし版1回の計3回呼ばれる", watermarkCalls.length === 3);

  // 2026-09追記: 3回連続でerror 1102が再発したため、最終拡大(Lanczos3)ステップを撤回し
  // 540x960のまま配信する方式に変更した（詳細はarchitecture.mdの「最終拡大の撤回」参照）。
  // compositeMonthlyWallpaper()の出力解像度そのものが540x960になる（デフォルト値の変更）
  assert("Satori/resvg描画・出力ともに540x960で行われる（デフォルト解像度）", renderCalls[0].options.width === 540 && renderCalls[0].options.height === 960);
  {
    // 2026-09追記: 署名PNGの可視テキストがカレンダーの可視テキストより左に寄って見える問題を修正。
    // 当初はpaddingの理論差分（約5px）で補正したが、実際の合成済み出力画像（540x960）を
    // ユーザーがPaint.NETで実測したところ約22px、Pythonでの直接ピクセル解析でも21px
    // （カレンダー"sun"の可視開始位置x=96、署名の旧可視開始位置x=75の差）とズレが大きく、
    // 理論値がWorkSansフォント自体の左サイドベアリングを考慮できていなかったと判明した。
    // 以降はpadding差の理論計算ではなく、実際の出力画像を直接計測して得た値を定数として使う
    const calMargin = Math.round(540 * 0.1225); // 66
    const SIGNATURE_X_OFFSET_PX = 21; // 実機出力画像（width=540）の直接ピクセル計測値
    const expectedX = calMargin + SIGNATURE_X_OFFSET_PX; // 87
    assert("カレンダー版署名のxがカレンダーの可視テキスト開始位置と揃う", Number(watermarkCalls[1].x) === expectedX);
    assert("カレンダーなし版署名のxがカレンダーの可視テキスト開始位置と揃う", Number(watermarkCalls[2].x) === expectedX);
  }
  {
    const upscaleCalls = resizeCalls.filter((c) => c.filter === "Lanczos3" && c.w === 1080 && c.h === 1920);
    assert("目標解像度(1080x1920)へのLanczos3拡大は行わない（撤回済み）", upscaleCalls.length === 0);
  }

  // 失敗時フォールバック
  const failResult = await compositeMonthlyWallpaper("YmFzZTY0", 2026, 10, {
    ensurePhotonFn: async () => { throw new Error("photon load failed"); },
  });
  assert("失敗時はcomposited=false", failResult.composited === false);
  assert("失敗時は元画像をそのまま返す", failResult.calendarImageData === "YmFzZTY0" && failResult.noCalendarImageData === "YmFzZTY0");

  _setSignatureAssetForTest(null);
}

console.log("\n[compositeMonthlyWallpaper: Bug#37 カレンダーなし版の被写体センタリング]");
{
  const mockBytes = new Uint8Array([1, 2, 3]);
  function makeMockPhotonImage(w = 2000, h = 1000, pixels = null) {
    return {
      get_width: () => w,
      get_height: () => h,
      get_bytes: () => mockBytes,
      get_raw_pixels: () => pixels ?? new Uint8Array(w * h * 4).fill(255),
      free: () => {},
    };
  }
  // Bug#37追記: ズームイン方式（追加のLanczos3リサイズ）が本番でCPU予算超過（error 1102）を
  // 招いたため、リサイズなしの「scaledImg内でのシフトのみ」方式に変更した。テスト用の元画像は
  // 幅1080×高さ2400（cover-fit後にscaledH=2400・height=1920で480pxの垂直方向の余剰スラックが
  // 生まれる）にし、シフトが実際に発生しうる状態を再現する
  const MockPhotonImage = { new_from_byteslice: () => makeMockPhotonImage(1080, 2400) };
  // Bug#39: 署名は事前生成PNGアセットをwatermark()で貼り付ける方式になったため、
  // ensureSignatureAssetFn/getSignatureAssetFnのデフォルト実装（動的import）が
  // Node環境で失敗しないようモックを注入する
  _setSignatureAssetForTest(new Uint8Array([7, 7, 7]));

  // 上半分が被写体（非白）・下半分が背景（白）のサンプル画像を模擬する
  // （reserveCalendarSpaceで画像下部に余白を空けさせた状態を再現）
  function makeBiasedPixels(w, h) {
    const pixels = new Uint8Array(w * h * 4).fill(255);
    for (let y = 0; y < h / 2; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        pixels[i] = pixels[i + 1] = pixels[i + 2] = 0; // 非白（被写体）
      }
    }
    return pixels;
  }

  {
    // 正常系: 被写体が上寄り（下半分が余白）の場合、scaledImgから窓をずらす追加crop()が走る
    // （resize()は追加で呼ばれない＝CPU負荷を増やさないことも暗に検証）
    let cropCalls = 0;
    const mockFns = {
      resize: (img, w, h, filter) => filter === "Nearest"
        ? makeMockPhotonImage(64, 114, makeBiasedPixels(64, 114))
        : makeMockPhotonImage(1080, 2400),
      crop: () => { cropCalls++; return makeMockPhotonImage(1080, 1920); },
      SamplingFilter: { Lanczos3: "Lanczos3", Nearest: "Nearest" },
      watermark: () => {},
    };
    const result = await compositeMonthlyWallpaper("YmFzZTY0", 2026, 10, {
      ensurePhotonFn: async () => {},
      getPhotonImageFn: () => MockPhotonImage,
      getPhotonFnsFn: () => mockFns,
      renderElementToPngFn: async () => new Uint8Array([9, 9, 9]),
      ensureFontsFn: async () => {},
      getFontsFn: () => [],
    });
    assert("被写体検出時は合成成功", result.composited === true);
    // 通常のcrop呼び出し（base 1回）に加え、シフト後の窓を切り出す追加のcrop呼び出しが発生する
    assert("被写体が上寄りの場合、通常より多くcrop()が呼ばれる（再センタリング発火）", cropCalls > 1);
  }

  {
    // 境界値: 被写体が既に中央付近（余白が小さい）場合は再センタリングしない
    let cropCalls = 0;
    const mockFns = {
      resize: (img, w, h, filter) => filter === "Nearest"
        ? makeMockPhotonImage(64, 114, null) // 全面白 → _detectCropBoxはnullを返す
        : makeMockPhotonImage(1080, 2400),
      crop: () => { cropCalls++; return makeMockPhotonImage(1080, 1920); },
      SamplingFilter: { Lanczos3: "Lanczos3", Nearest: "Nearest" },
      watermark: () => {},
    };
    const result = await compositeMonthlyWallpaper("YmFzZTY0", 2026, 10, {
      ensurePhotonFn: async () => {},
      getPhotonImageFn: () => MockPhotonImage,
      getPhotonFnsFn: () => mockFns,
      renderElementToPngFn: async () => new Uint8Array([9, 9, 9]),
      ensureFontsFn: async () => {},
      getFontsFn: () => [],
    });
    assert("余白が小さい場合も合成成功", result.composited === true);
    assert("余白が小さい場合はcrop()がベース分の1回のみ", cropCalls === 1);
  }

  {
    // エラー系: 再センタリング処理自体が失敗してもカレンダーあり版の生成は成功する
    const mockFns = {
      resize: (img, w, h, filter) => {
        if (filter === "Nearest") throw new Error("resize for detection failed");
        return makeMockPhotonImage(1920, 960);
      },
      crop: () => makeMockPhotonImage(1080, 1920),
      SamplingFilter: { Lanczos3: "Lanczos3", Nearest: "Nearest" },
      watermark: () => {},
    };
    const result = await compositeMonthlyWallpaper("YmFzZTY0", 2026, 10, {
      ensurePhotonFn: async () => {},
      getPhotonImageFn: () => MockPhotonImage,
      getPhotonFnsFn: () => mockFns,
      renderElementToPngFn: async () => new Uint8Array([9, 9, 9]),
      ensureFontsFn: async () => {},
      getFontsFn: () => [],
    });
    assert("再センタリング処理が失敗しても全体は失敗しない", result.composited === true);
  }

  _setSignatureAssetForTest(null);
}

console.log("\n[isLastDayOfMonthJST: 正常系・境界値]");
{
  assert("月末日はtrue（2026-10-31）", isLastDayOfMonthJST("2026-10-31") === true);
  assert("月末前日はfalse（2026-10-30）", isLastDayOfMonthJST("2026-10-30") === false);
  assert("年末（12/31）もtrue", isLastDayOfMonthJST("2026-12-31") === true);
  assert("うるう年2月末（2028-02-29）はtrue", isLastDayOfMonthJST("2028-02-29") === true);
  assert("平年2月末（2026-02-28）はtrue", isLastDayOfMonthJST("2026-02-28") === true);
}

// ---------------------------------------------------------------------------
// _isBotCronEvent（2026-09追加・Bug#40）
// scheduled()のBot Cron分岐に入る条件を明示チェックする純粋関数。
// "0 22 * * 1-5"以外（ダッシュボードの手動Scheduled送信で渡りうる未知の値・空文字含む）は
// falseを返し、投稿をスキップさせる判定に使われる。
// ---------------------------------------------------------------------------
console.log("\n[_isBotCronEvent: 正常系・境界値・エラー系]");
{
  assert("正規のBot Cron文字列はtrue", _isBotCronEvent("0 22 * * 1-5") === true);
  assert("リサーチプールCronはfalse", _isBotCronEvent("0 15 * * *") === false);
  assert("セール検知Cronはfalse", _isBotCronEvent("0 16 * * *") === false);
  assert("Bug#40で実際に観測された想定外の値（過去に使われていた独立Cron）はfalse", _isBotCronEvent("0 3 * * *") === false);
  assert("空文字（ダッシュボード手動送信でありうる）はfalse", _isBotCronEvent("") === false);
  assert("undefined（event.cronが存在しない呼び出し）はfalse", _isBotCronEvent(undefined) === false);
  assert("null はfalse", _isBotCronEvent(null) === false);
  assert("前後に空白が付いた同一文字列は一致しないためfalse（厳密一致）", _isBotCronEvent(" 0 22 * * 1-5") === false);
}

// ---------------------------------------------------------------------------
// cleanupExpiredEntries（2026-09追加・Bot Cronからの障害を受け"0 16 * * *"へ移設）
// 期限切れR2/SUZURIエントリの削除処理。テスト用にdeps
// （listExpiredIdsFn/getMetaFromR2Fn/deleteSuzuriMaterialFn/deleteFromR2Fn）を注入する。
// ---------------------------------------------------------------------------
console.log("\n[cleanupExpiredEntries]");

{
  // 正常系: 期限切れ2件・SUZURI_API_KEYありでmaterialIdsも削除する
  const deletedMaterials = [];
  const deletedR2Ids = [];
  const listExpiredIdsFn = async () => ["bot/2026-09-01", "user/abc"];
  const getMetaFromR2Fn = async (bucket, id) =>
    (id === "bot/2026-09-01" ? { materialIds: [1, 2] } : { materialIds: [3] });
  const deleteSuzuriMaterialFn = async (materialId) => { deletedMaterials.push(materialId); };
  const deleteFromR2Fn = async (bucket, id) => { deletedR2Ids.push(id); };
  await cleanupExpiredEntries({ IMAGE_BUCKET: {}, SUZURI_API_KEY: "key" }, {
    listExpiredIdsFn, getMetaFromR2Fn, deleteSuzuriMaterialFn, deleteFromR2Fn,
    cleanupOrphanBackTextureMaterialsFn: async () => {},
  });
  assert("正常系: 全materialIdsが削除される", JSON.stringify(deletedMaterials) === JSON.stringify([1, 2, 3]));
  assert("正常系: 全R2 idが削除される", JSON.stringify(deletedR2Ids) === JSON.stringify(["bot/2026-09-01", "user/abc"]));
}

{
  // SUZURI_API_KEY未設定時はSUZURIマテリアル削除をスキップしR2削除のみ行う
  const deletedMaterials = [];
  const deletedR2Ids = [];
  const listExpiredIdsFn = async () => ["bot/2026-09-01"];
  const getMetaFromR2Fn = async () => { throw new Error("呼ばれてはいけない"); };
  const deleteSuzuriMaterialFn = async (materialId) => { deletedMaterials.push(materialId); };
  const deleteFromR2Fn = async (bucket, id) => { deletedR2Ids.push(id); };
  await cleanupExpiredEntries({ IMAGE_BUCKET: {} }, {
    listExpiredIdsFn, getMetaFromR2Fn, deleteSuzuriMaterialFn, deleteFromR2Fn,
    cleanupOrphanBackTextureMaterialsFn: async () => {},
  });
  assert("SUZURI_API_KEY未設定: getMetaFromR2は呼ばれない", deletedMaterials.length === 0);
  assert("SUZURI_API_KEY未設定: R2削除は行われる", JSON.stringify(deletedR2Ids) === JSON.stringify(["bot/2026-09-01"]));
}

{
  // 1件のSUZURIマテリアル削除が失敗しても、残りの処理・R2削除は継続する
  const deletedMaterials = [];
  const deletedR2Ids = [];
  const listExpiredIdsFn = async () => ["bot/2026-09-01"];
  const getMetaFromR2Fn = async () => ({ materialIds: [1, 2] });
  const deleteSuzuriMaterialFn = async (materialId) => {
    if (materialId === 1) throw new Error("SUZURI削除失敗: status=500");
    deletedMaterials.push(materialId);
  };
  const deleteFromR2Fn = async (bucket, id) => { deletedR2Ids.push(id); };
  await cleanupExpiredEntries({ IMAGE_BUCKET: {}, SUZURI_API_KEY: "key" }, {
    listExpiredIdsFn, getMetaFromR2Fn, deleteSuzuriMaterialFn, deleteFromR2Fn,
    cleanupOrphanBackTextureMaterialsFn: async () => {},
  });
  assert("1件失敗しても他のmaterialId削除は続行", JSON.stringify(deletedMaterials) === JSON.stringify([2]));
  assert("1件失敗してもR2削除は続行", JSON.stringify(deletedR2Ids) === JSON.stringify(["bot/2026-09-01"]));
}

{
  // IMAGE_BUCKET未設定時は即座に何もせず終了（例外を投げない）
  let listCalled = false;
  const listExpiredIdsFn = async () => { listCalled = true; return []; };
  let threw = false;
  try {
    await cleanupExpiredEntries({}, { listExpiredIdsFn });
  } catch {
    threw = true;
  }
  assert("IMAGE_BUCKET未設定: listExpiredIdsは呼ばれない", listCalled === false);
  assert("IMAGE_BUCKET未設定: 例外を投げない", threw === false);
}

{
  // listExpiredIds自体が失敗してもcleanupExpiredEntries全体は例外を投げない
  const listExpiredIdsFn = async () => { throw new Error("R2一覧取得失敗"); };
  let threw = false;
  try {
    await cleanupExpiredEntries({ IMAGE_BUCKET: {} }, { listExpiredIdsFn });
  } catch {
    threw = true;
  }
  assert("listExpiredIds失敗時も例外を投げない", threw === false);
}

console.log("\n[cleanupOrphanBackTextureMaterials]");
{
  // 正常系: 判定がtrueの素材のみ削除する
  const nowMs = Date.UTC(2026, 9, 3);
  const deleted = [];
  const page = [{ id: 1, orphan: true }, { id: 2, orphan: false }, { id: 3, orphan: true }];
  const result = await cleanupOrphanBackTextureMaterials({ SUZURI_API_KEY: "key" }, {
    listSuzuriMaterialsFn: async (env, offset) => (offset === 0 ? page : []),
    isOrphanFn: (mat) => mat.orphan,
    deleteSuzuriMaterialFn: async (id) => { deleted.push(id); },
    nowMs,
  });
  assert("正常系: 判定trueの素材のみ削除", JSON.stringify(deleted) === JSON.stringify([1, 3]));
  assert("正常系: 削除件数を返す", result.deleted === 2);
}

{
  // 1ページ50件ちょうどなら次ページも取得し、maxPagesで打ち切る
  const offsets = [];
  const fullPage = Array.from({ length: 50 }, (_, i) => ({ id: i }));
  await cleanupOrphanBackTextureMaterials({ SUZURI_API_KEY: "key" }, {
    listSuzuriMaterialsFn: async (env, offset) => { offsets.push(offset); return fullPage; },
    isOrphanFn: () => false,
    deleteSuzuriMaterialFn: async () => {},
    maxPages: 2,
  });
  assert("maxPages=2で2ページ取得して打ち切る", JSON.stringify(offsets) === JSON.stringify([0, 50]));
}

{
  // 50件未満のページが返ったら次ページは取得しない
  const offsets = [];
  await cleanupOrphanBackTextureMaterials({ SUZURI_API_KEY: "key" }, {
    listSuzuriMaterialsFn: async (env, offset) => { offsets.push(offset); return [{ id: 1 }]; },
    isOrphanFn: () => false,
    deleteSuzuriMaterialFn: async () => {},
  });
  assert("最終ページ（50件未満）で取得を止める", JSON.stringify(offsets) === JSON.stringify([0]));
}

{
  // maxDeletesを超える対象があっても上限で打ち切る（サブリクエスト予算・Bug#41）
  const deleted = [];
  const page = Array.from({ length: 30 }, (_, i) => ({ id: i }));
  await cleanupOrphanBackTextureMaterials({ SUZURI_API_KEY: "key" }, {
    listSuzuriMaterialsFn: async () => page,
    isOrphanFn: () => true,
    deleteSuzuriMaterialFn: async (id) => { deleted.push(id); },
    maxDeletes: 10,
  });
  assert("maxDeletes=10で削除を打ち切る", deleted.length === 10);
}

{
  // 1件の削除失敗でも残りの削除は続行する
  const deleted = [];
  await cleanupOrphanBackTextureMaterials({ SUZURI_API_KEY: "key" }, {
    listSuzuriMaterialsFn: async () => [{ id: 1 }, { id: 2 }],
    isOrphanFn: () => true,
    deleteSuzuriMaterialFn: async (id) => { if (id === 1) throw new Error("status=500"); deleted.push(id); },
  });
  assert("1件失敗しても他の削除は続行", JSON.stringify(deleted) === JSON.stringify([2]));
}

{
  // 一覧取得失敗時も例外を投げない
  let threw = false;
  try {
    await cleanupOrphanBackTextureMaterials({ SUZURI_API_KEY: "key" }, {
      listSuzuriMaterialsFn: async () => { throw new Error("status=503"); },
      deleteSuzuriMaterialFn: async () => {},
    });
  } catch { threw = true; }
  assert("一覧取得失敗時も例外を投げない", threw === false);
}

{
  // SUZURI_API_KEY未設定時は何もしない
  let listCalled = false;
  await cleanupOrphanBackTextureMaterials({}, {
    listSuzuriMaterialsFn: async () => { listCalled = true; return []; },
  });
  assert("SUZURI_API_KEY未設定: 一覧取得しない", listCalled === false);
}

{
  // cleanupExpiredEntriesの末尾から背面画像の削除が呼ばれる（R2期限切れが0件でも）
  let orphanCalled = false;
  await cleanupExpiredEntries({ IMAGE_BUCKET: {}, SUZURI_API_KEY: "key" }, {
    listExpiredIdsFn: async () => [],
    cleanupOrphanBackTextureMaterialsFn: async () => { orphanCalled = true; },
  });
  assert("cleanupExpiredEntriesから背面画像の削除が呼ばれる", orphanCalled === true);
}

{
  // listExpiredIdsが失敗しても背面画像の削除は実行される（独立したtry/catch）
  let orphanCalled = false;
  await cleanupExpiredEntries({ IMAGE_BUCKET: {}, SUZURI_API_KEY: "key" }, {
    listExpiredIdsFn: async () => { throw new Error("R2一覧取得失敗"); },
    cleanupOrphanBackTextureMaterialsFn: async () => { orphanCalled = true; },
  });
  assert("R2側が失敗しても背面画像の削除は実行される", orphanCalled === true);
}

console.log("\n[_buildGeminiPrompt / _buildPollinationsPrompt: reserveCalendarSpace]");
{
  const withSpace = _buildGeminiPrompt("金木犀の季節", "説明", null, null, null, null, null, null, "", "", "light pink and beige tones", true);
  const without    = _buildGeminiPrompt("金木犀の季節", "説明", null, null, null, null, null, null, "", "", "light pink and beige tones", false);
  assert("trueのとき縦長9:16の指示を含む", withSpace.includes("9:16"));
  assert("trueのときカレンダー用余白の指示を含む", withSpace.includes("bottom third"));
  assert("falseのとき9:16指示を含まない（従来通り）", !without.includes("9:16"));

  const pWithSpace = _buildPollinationsPrompt("金木犀の季節", "説明", null, null, "fragrant olive blossoms", null, null, null, "", "", true);
  const pWithout    = _buildPollinationsPrompt("金木犀の季節", "説明", null, null, "fragrant olive blossoms", null, null, null, "", "", false);
  assert("Pollinations: trueのとき9:16 keywordを含む", pWithSpace.includes("9:16"));
  assert("Pollinations: falseのとき9:16 keywordを含まない", !pWithout.includes("9:16"));
}

console.log("\n[buildMonthlyWallpaperPostText / buildMonthlyWallpaperMastodonText]");
{
  const ja = buildMonthlyWallpaperPostText(10, "金木犀");
  assert("月数字を含む", ja.includes("10月"));
  assert("テーマ名を含む", ja.includes("金木犀"));
  assert("ハッシュタグを含む", ja.includes("#壁紙"));

  const masto = buildMonthlyWallpaperMastodonText(10, "金木犀", "Fragrant Olive");
  assert("英語月名を含む", masto.includes("October"));
  assert("英語テーマ名を含む", masto.includes("Fragrant Olive"));
  assert("日本語セクションも含む（二言語）", masto.includes("金木犀"));
}

console.log("\n[runMonthlyWallpaperPost: GEMINI_API_KEY 未設定]");
{
  let generateCalled = false;
  const mockGenerate = async () => { generateCalled = true; };
  const result = await runMonthlyWallpaperPost({ GEMINI_API_KEY: "", DISCORD_WEBHOOK_URL: "" }, mockGenerate);
  assert("GEMINI_API_KEY未設定時はhandleGenerateを呼ばない", !generateCalled);
  assert("エラーを返す", typeof result.error === "string");
}

console.log("\n[runMonthlyWallpaperPost: 正常フロー（モック合成・R2保存確認）]");
{
  const store = {};
  const bucket = {
    async put(key, value) { store[key] = value; },
    async get(key) { return key in store ? { arrayBuffer: async () => new ArrayBuffer(0) } : null; },
  };
  const kv = makeKvMock();
  const env = {
    GEMINI_API_KEY: "test-key",
    BLUESKY_IDENTIFIER: "", BLUESKY_APP_PASSWORD: "",
    DISCORD_WEBHOOK_URL: "",
    IMAGE_BUCKET: bucket,
    RATE_KV: kv,
  };

  let generateBody;
  const mockGenerate = async (body) => {
    generateBody = body;
    return { imageData: btoa("fake-image"), mimeType: "image/png", source: "gemini", prompt: "test prompt" };
  };
  const mockComposite = async (imageData, year, month) => ({
    calendarImageData: btoa("calendar"), noCalendarImageData: btoa("no-calendar"),
    mimeType: "image/png", composited: true,
  });

  const result = await runMonthlyWallpaperPost(env, mockGenerate, null, { compositeMonthlyWallpaperFn: mockComposite });

  assert("handleGenerateにreserveCalendarSpace=trueが渡される", generateBody?.reserveCalendarSpace === true);
  assert("handleGenerateにthemeが渡される（季節名+の季節）", /の季節$/.test(generateBody?.theme ?? ""));
  assert("結果にyear/monthが含まれる", typeof result.year === "number" && typeof result.month === "number");
  const savedKeys = Object.keys(store);
  assert("R2にcalendar.pngが保存される", savedKeys.some(k => k.endsWith("/calendar.png")));
  assert("R2にno-calendar.pngが保存される", savedKeys.some(k => k.endsWith("/no-calendar.png")));
  assert("R2にmeta.jsonが保存される", savedKeys.some(k => k.endsWith("/meta.json")));
  assert("保存キーがmonthly-wallpaper/プレフィックス", savedKeys.every(k => k.startsWith("monthly-wallpaper/")));
  // Bug#37再発防止（1102対策）: compositeMonthlyWallpaperFn()呼び出しのCPU/壁時計時間が
  // recordCpuCheckpoint()経由でKVに記録されることを検証（実際の所要時間は0msになりうる点に
  // 注意。architecture.mdの「CPU時間の計測追加」参照）
  const today = new Date().toISOString().slice(0, 10);
  const cpuStored = JSON.parse(kv.store[`cpu-time:${today}`] ?? "{}");
  assert("monthly-wallpaper-compositeのCPU計測がKVに記録される", cpuStored["monthly-wallpaper-composite"]?.calls === 1);
}

console.log("\n[runMonthlyWallpaperPost: Discord通知にBluesky/Mastodon投稿URLが記載される（2026-09追加）]");
{
  const bucket = { async put() {}, async get() { return null; } };
  const MASTO_INSTANCE_WP = "https://masto.example";
  const env = {
    GEMINI_API_KEY: "test-key",
    BLUESKY_IDENTIFIER: "nyanmusu.bsky.social", BLUESKY_APP_PASSWORD: "pass",
    MASTODON_INSTANCE_URL: MASTO_INSTANCE_WP, MASTODON_ACCESS_TOKEN: "masto-token",
    DISCORD_WEBHOOK_URL: "https://discord.example/webhook",
    IMAGE_BUCKET: bucket,
  };
  const mockGenerate = async () => ({ imageData: btoa("fake-image"), mimeType: "image/png", source: "gemini", prompt: "test prompt" });
  const mockComposite = async () => ({
    calendarImageData: btoa("calendar"), noCalendarImageData: btoa("no-calendar"),
    mimeType: "image/png", composited: true,
  });

  const discordBodies = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes("discord")) {
      discordBodies.push(JSON.parse(opts?.body ?? "{}").content ?? "");
      return { ok: true, status: 204, text: async () => "" };
    }
    if (u.includes("createSession")) return { ok: true, status: 200, text: async () => JSON.stringify({ accessJwt: "jwt", did: "did:mock" }) };
    if (u.includes("uploadBlob"))    return { ok: true, status: 200, text: async () => JSON.stringify({ blob: { $type: "blob", ref: { $link: "r" }, mimeType: "image/png", size: 1 } }) };
    if (u.includes("createRecord"))  return { ok: true, status: 200, text: async () => JSON.stringify({ uri: "at://did:plc:x/app.bsky.feed.post/wallpaper1", cid: "cid" }) };
    if (u.includes("/api/v2/media")) return { ok: true, status: 200, text: async () => JSON.stringify({ id: "media1" }) };
    if (u.includes("/api/v1/statuses")) return { ok: true, status: 200, text: async () => JSON.stringify({ id: "status1", url: `${MASTO_INSTANCE_WP}/@nyanmusu/status1` }) };
    return { ok: true, status: 200, text: async () => "{}" };
  };
  await runMonthlyWallpaperPost(env, mockGenerate, null, { compositeMonthlyWallpaperFn: mockComposite });
  globalThis.fetch = origFetch;

  assert("1通目にBluesky投稿URLが含まれる", discordBodies[0]?.includes("https://bsky.app/profile/nyanmusu.bsky.social/post/wallpaper1"));
  assert("1通目にMastodon投稿URLが含まれる", discordBodies[0]?.includes(`${MASTO_INSTANCE_WP}/@nyanmusu/status1`));
}

// ─── 猫のポーズ（A）: pickPose / プロンプト反映（2026-10追加） ──────────────
console.log("\n[猫のポーズ] CAT_POSES / pickPose");
{
  const isAscii = (t) => /^[\x20-\x7E]+$/.test(t);
  const totalWeight = CAT_POSES.reduce((sum, e) => sum + e.weight, 0);
  const real = CAT_POSES.filter(e => e.gemini);

  assert("CAT_POSES: 重みの合計が100", totalWeight === 100);
  assert("CAT_POSES: ポーズ指定なし（gemini=null）が含まれる", CAT_POSES.some(e => e.gemini === null));
  assert("CAT_POSES: ポーズ指定なしの重みは30〜50（従来の挙動を残す）", (() => {
    const w = CAT_POSES.find(e => e.gemini === null).weight;
    return w >= 30 && w <= 50;
  })());
  assert("CAT_POSES: gemini文字列はすべてASCIIのみ", real.every(e => isAscii(e.gemini)));
  assert("CAT_POSES: pollinations文字列はnullまたはASCIIのみ", real.every(e => e.pollinations === null || isAscii(e.pollinations)));
  assert("CAT_POSES: 小道具が必要なポーズ（needsProp）はpollinations=null", real.filter(e => e.needsProp).every(e => e.pollinations === null));
  assert("CAT_POSES: 小道具が不要なポーズはpollinationsを持つ", real.filter(e => !e.needsProp).every(e => typeof e.pollinations === "string" && e.pollinations.length > 0));
  assert("CAT_POSES: 小道具が必要なポーズの重み合計は15以下（まれにする）", real.filter(e => e.needsProp).reduce((sum, e) => sum + e.weight, 0) <= 15);
  assert("CAT_POSES: 小道具が必要なポーズが3つある（狭い所・踏み踏み・背中をこする）", real.filter(e => e.needsProp).length === 3);
  assert("CAT_POSES: ユーザー指定の7種類の仕草が揃う", [
    /box|bucket/i, /belly/i, /kneading/i, /groom/i, /meow/i, /curled up/i, /rubbing its back/i,
  ].every(re => real.some(e => re.test(e.gemini))));

  // 正常系: randの値で決定的に選ばれる（先頭・末尾）
  const first = pickPose({}, () => 0);
  assert("pickPose: rand=0で先頭のポーズ（指定あり）", first !== null && first.gemini === CAT_POSES[0].gemini);
  assert("pickPose: rand≈1で末尾（ポーズ指定なし）→ null", pickPose({}, () => 0.999999) === null);

  // 除外条件: 題材と合わない場面ではポーズ軸を使わない
  assert("pickPose: eatingActionがあるとnull（動作が競合する）", pickPose({ eatingAction: "nibbling on a rice ball" }, () => 0) === null);
  assert("pickPose: reserveCalendarSpace（壁紙）ではnull", pickPose({ reserveCalendarSpace: true }, () => 0) === null);
  assert("pickPose: eatingAction=nullなら除外されない", pickPose({ eatingAction: null }, () => 0) !== null);

  // 境界値: 引数省略でも動く
  let threw = false;
  try { pickPose(); } catch { threw = true; }
  assert("pickPose: 引数省略でも例外を投げない", !threw);

  // 分布: 本番乱数でポーズ指定なしが重みどおり（41%前後）・全ポーズが出現する
  const N = 20000;
  let nullCount = 0;
  const seen = new Set();
  for (let i = 0; i < N; i++) {
    const r = pickPose();
    if (r === null) nullCount++; else seen.add(r.gemini);
  }
  const nullRate = nullCount / N;
  assert(`pickPose: ポーズ指定なしの割合が重みどおり（${(nullRate * 100).toFixed(1)}%）`, nullRate > 0.36 && nullRate < 0.46);
  assert("pickPose: すべてのポーズが一度は選ばれる", seen.size === real.length);
}

console.log("\n[猫のポーズ] プロンプトへの反映");
{
  const POSE = { gemini: "relaxed lying on its back showing its fluffy belly", pollinations: "lying on back showing belly", needsProp: false };
  const PROP = { gemini: "squeezing into a small cozy container", pollinations: null, needsProp: true };

  const withPose = _buildGeminiPrompt("テーマ", "説明", "orange tabby", "gazing warmly", "vh", "serene", null, null, "Theme", "Desc", "tone", false, POSE);
  assert("Geminiプロンプト: ポーズ行が入る", withPose.includes("Cat pose and framing") && withPose.includes(POSE.gemini));
  assert("Geminiプロンプト: 性格のポーズより優先する指示が入る", withPose.includes("overrides any pose implied above"));
  assert("Geminiプロンプト: 題材に合う場合のみ適用する条件が入る", /only if it fits the Theme and Setting naturally/.test(withPose));
  assert("Geminiプロンプト: ポーズ行は性格行より後・Theme行より前", (() => {
    const a = withPose.indexOf("Cat personality and pose");
    const b = withPose.indexOf("Cat pose and framing");
    const c = withPose.indexOf("Theme:");
    return a >= 0 && a < b && b < c;
  })());
  const noPose = _buildGeminiPrompt("テーマ", "説明", "orange tabby", "gazing warmly", "vh", "serene", null, null, "Theme", "Desc", "tone", false);
  assert("Geminiプロンプト: ポーズ省略時はポーズ行を含まない（後方互換）", !noPose.includes("Cat pose and framing"));
  const nullPose = _buildGeminiPrompt("テーマ", "説明", "orange tabby", "gazing warmly", "vh", "serene", null, null, "Theme", "Desc", "tone", false, null);
  assert("Geminiプロンプト: pose=nullは省略時と同一", nullPose === noPose);

  const pollWith = _buildPollinationsPrompt("テーマ", "説明", "orange tabby", "gazing warmly", "vh", "serene", null, null, "Theme", "Desc", false, POSE);
  assert("Pollinationsプロンプト: ポーズのフレーズが入る", pollWith.includes(POSE.pollinations));
  assert("Pollinationsプロンプト: ポーズは性格の後・感情の前", (() => {
    const a = pollWith.indexOf("gazing warmly");
    const b = pollWith.indexOf(POSE.pollinations);
    const c = pollWith.indexOf("serene");
    return a >= 0 && a < b && b < c;
  })());
  const pollProp = _buildPollinationsPrompt("テーマ", "説明", "orange tabby", "gazing warmly", "vh", "serene", null, null, "Theme", "Desc", false, PROP);
  const pollNone = _buildPollinationsPrompt("テーマ", "説明", "orange tabby", "gazing warmly", "vh", "serene", null, null, "Theme", "Desc", false);
  assert("Pollinationsプロンプト: 小道具が必要なポーズ（pollinations=null）は渡さない", pollProp === pollNone);
  assert("Pollinationsプロンプト: ポーズはASCIIのみ", /^[\x20-\x7E]+$/.test(pollWith));

  // handleGenerate: 戻り値のpose（壁紙では常にnull・通常はプロンプトのポーズ行と整合）
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (typeof url === "string" && url.includes("pollinations")) {
      return { ok: true, headers: { get: () => "image/png" }, arrayBuffer: async () => Buffer.from("png") };
    }
    return { ok: false, status: 500, text: async () => "error" };
  };
  try {
    const wall = await handleGenerate({ theme: "テスト", description: "", reserveCalendarSpace: true }, "dummy-key");
    assert("handleGenerate: 壁紙（reserveCalendarSpace）ではposeがnull", wall.pose === null && !wall.prompt.includes("Cat pose and framing"));
    let consistent = true;
    for (let i = 0; i < 10; i++) {
      const g = await handleGenerate({ theme: "テスト", description: "" }, "dummy-key");
      const hasLine = g.prompt.includes("Cat pose and framing");
      if (!("pose" in g) || (g.pose === null) === hasLine) consistent = false;
      if (g.pose !== null && !g.prompt.includes(g.pose)) consistent = false;
    }
    assert("handleGenerate: poseの有無とプロンプトのポーズ行が整合する", consistent);
  } finally {
    globalThis.fetch = origFetch;
  }
}

// ─── Pollinationsの失敗理由ログ（2026-10-26追加・Bug#47） ───────────────
console.log("\n[handleGenerate] Pollinationsの失敗理由ログ");
{
  const origFetch = globalThis.fetch;
  const origWarn  = console.warn;
  const warns = [];
  console.warn = (...args) => { warns.push(args.join(" ")); };
  try {
    // Gemini: 即座に400で失敗（リトライなし）。Pollinations: モデルごとに異なる失敗（402・500・通信例外・429）
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("pollinations")) {
        const model = new URL(u).searchParams.get("model");
        if (model === "turbo")        return { ok: false, status: 402, headers: { get: () => "" } };
        if (model === "flux")         return { ok: false, status: 500, headers: { get: () => "" } };
        if (model === "flux-realism") throw new Error("network down");
        return { ok: false, status: 429, headers: { get: () => "" } }; // flux-anime
      }
      return { ok: false, status: 400, text: async () => "bad request", json: async () => ({}) };
    };
    let threw = null;
    try { await handleGenerate({ theme: "テスト", description: "" }, "dummy-key"); } catch (e) { threw = e; }
    const text = warns.join("\n");
    assert("Pollinations失敗ログ: すべて失敗すると例外になる（従来どおり）", threw !== null);
    assert("Pollinations失敗ログ: turboのHTTPステータス（402）が記録される", text.includes("[pollinations] model=turbo failed status=402"));
    assert("Pollinations失敗ログ: fluxのHTTPステータス（500）が記録される", text.includes("[pollinations] model=flux failed status=500"));
    assert("Pollinations失敗ログ: flux-animeのHTTPステータス（429）が記録される", text.includes("[pollinations] model=flux-anime failed status=429"));
    assert("Pollinations失敗ログ: 通信例外のメッセージが記録される", text.includes("[pollinations] model=flux-realism failed: network down"));
    assert("Pollinations失敗ログ: プロンプト（URL）は記録しない", !text.includes("kawaii watercolor cat") && !text.includes("image.pollinations.ai"));

    // 成功時は失敗ログを出さない
    warns.length = 0;
    globalThis.fetch = async (url) => {
      if (String(url).includes("pollinations")) {
        return { ok: true, headers: { get: () => "image/png" }, arrayBuffer: async () => Buffer.from("png") };
      }
      return { ok: false, status: 400, text: async () => "bad request", json: async () => ({}) };
    };
    const ok = await handleGenerate({ theme: "テスト", description: "" }, "dummy-key");
    assert("Pollinations失敗ログ: 成功時は失敗ログを出さない", ok.source === "pollinations" && !warns.join("\n").includes("[pollinations] model="));
  } finally {
    globalThis.fetch = origFetch;
    console.warn = origWarn;
  }
}

// ─── Gemini前払いクレジット枯渇の専用通知（2026-10-28追加・Bug#48） ─────
console.log("\n[isGeminiCreditDepleted] 枯渇メッセージの判定");
{
  const real = "Your prepayment credits are depleted. Please go to AI Studio at https://ai.studio/projects to manage your project and billing.";
  assert("枯渇判定: 実際のエラー文はtrue", isGeminiCreditDepleted(real) === true);
  assert("枯渇判定: 大文字小文字を区別しない", isGeminiCreditDepleted("PREPAYMENT CREDITS ARE DEPLETED") === true);
  assert("枯渇判定: 前後に別の文があってもtrue", isGeminiCreditDepleted(`x: ${real} (y)`) === true);
  assert("枯渇判定: クォータ超過はfalse", isGeminiCreditDepleted("Resource has been exhausted (e.g. check quota).") === false);
  assert("枯渇判定: 一部のみ一致（credits depletedの語順違い）はfalse", isGeminiCreditDepleted("credits depleted") === false);
  assert("枯渇判定: 空文字はfalse", isGeminiCreditDepleted("") === false);
  assert("枯渇判定: null/undefinedはfalse", isGeminiCreditDepleted(null) === false && isGeminiCreditDepleted(undefined) === false);
}

console.log("\n[handleGenerate] Gemini前払いクレジット枯渇の専用Discord通知");
{
  const origFetch = globalThis.fetch;
  const origWarn  = console.warn;
  console.warn = () => {};
  const makeKv = () => {
    const store = new Map();
    const puts = [];
    return {
      async get(k) { return store.has(k) ? store.get(k) : null; },
      async put(k, v, opts) { store.set(k, v); puts.push({ k, v, opts }); },
      puts,
    };
  };
  const setupFetch = (geminiMsg, discordBodies) => {
    globalThis.fetch = async (url, init) => {
      const u = String(url);
      if (u.includes("discord.test")) { discordBodies.push(JSON.parse(init.body).content); return { ok: true, status: 204 }; }
      if (u.includes("pollinations")) {
        return { ok: true, headers: { get: () => "image/png" }, arrayBuffer: async () => Buffer.from("png") };
      }
      return { ok: false, status: 400, text: async () => JSON.stringify({ error: { message: geminiMsg } }) };
    };
  };
  try {
    const depleted = "Your prepayment credits are depleted. Please go to AI Studio at https://ai.studio/projects to manage your project and billing.";

    // 正常系: 枯渇を検知 → 専用通知が1通出る。Pollinationsで画像は返る（従来どおり）
    {
      const kv = makeKv(); const bodies = [];
      setupFetch(depleted, bodies);
      const r = await handleGenerate({ theme: "テスト", description: "" }, "dummy-key", { DISCORD_WEBHOOK_URL: "https://discord.test/hook", RATE_KV: kv });
      const credit = bodies.filter((b) => b.includes("前払いクレジット"));
      assert("枯渇通知: Pollinationsにフォールバックして画像は返る", r.source === "pollinations");
      assert("枯渇通知: 専用のDiscord通知が1通出る", credit.length === 1);
      assert("枯渇通知: 対処（AI Studioでチャージ）が書かれている", credit[0].includes("AI Studio") && credit[0].includes("💳"));
      assert("枯渇通知: 重複抑制キーが1時間のTTLで書かれる", kv.puts.some((p) => p.k === "gemini-credit-alert" && p.opts?.expirationTtl === 3600));
    }

    // 重複抑制: 抑制キーがあれば再通知しない
    {
      const kv = makeKv(); await kv.put("gemini-credit-alert", "1"); const bodies = [];
      setupFetch(depleted, bodies);
      await handleGenerate({ theme: "テスト", description: "" }, "dummy-key", { DISCORD_WEBHOOK_URL: "https://discord.test/hook", RATE_KV: kv });
      assert("枯渇通知: 抑制キーがあれば再通知しない", bodies.filter((b) => b.includes("前払いクレジット")).length === 0);
    }

    // 境界: KV未バインドでも通知は出る（毎回通知）
    {
      const bodies = [];
      setupFetch(depleted, bodies);
      await handleGenerate({ theme: "テスト", description: "" }, "dummy-key", { DISCORD_WEBHOOK_URL: "https://discord.test/hook" });
      assert("枯渇通知: KV未バインドでも通知は出る", bodies.filter((b) => b.includes("前払いクレジット")).length === 1);
    }

    // エラー系: 枯渇以外のGeminiエラーでは専用通知を出さない
    {
      const kv = makeKv(); const bodies = [];
      setupFetch("Resource has been exhausted (e.g. check quota).", bodies);
      await handleGenerate({ theme: "テスト", description: "" }, "dummy-key", { DISCORD_WEBHOOK_URL: "https://discord.test/hook", RATE_KV: kv });
      assert("枯渇通知: 別のエラーでは専用通知を出さない", bodies.filter((b) => b.includes("前払いクレジット")).length === 0 && kv.puts.length === 0);
    }
  } finally {
    globalThis.fetch = origFetch;
    console.warn = origWarn;
  }
}

// ─── 直近テーマの除外（B）: getRecentThemes / pickFromPool / 季節の花の代替 ──
console.log("\n[直近テーマ] getRecentThemes（直近の投稿3件・最大7日・2026-10-26仕様）");
{
  const makeBucket = (metas, { throwOn = [] } = {}) => {
    const calls = [];
    return {
      calls,
      async get(key) {
        calls.push(key);
        if (throwOn.includes(key)) throw new Error("R2 get failed");
        const m = key.match(/^(bot\/\d{4}-\d{2}-\d{2})\/meta\.json$/);
        if (m && metas[m[1]]) return { json: async () => metas[m[1]] };
        return null;
      },
    };
  };

  {
    // 正常系: 投稿があった日を飛ばさず、直近3件を返す（当日は含めない・欠けた日は数えない）
    const bucket = makeBucket({
      "bot/2026-10-21": { theme: "今日のテーマ" },          // 当日は含めない
      "bot/2026-10-20": { theme: "金木犀の季節" },
      "bot/2026-10-19": { theme: "秋桜の季節" },
      // 10-18 は投稿なし（数えない）
      "bot/2026-10-17": { theme: "3件目のテーマ" },
      "bot/2026-10-16": { theme: "4件目（対象外）のテーマ" },
    });
    const r = await getRecentThemes(bucket, "2026-10-21");
    assert("getRecentThemes: 直近3件（10-20・10-19・10-17）を返す", r.size === 3 && r.has("金木犀の季節") && r.has("秋桜の季節") && r.has("3件目のテーマ"));
    assert("getRecentThemes: 当日と4件目以降は含めない", !r.has("今日のテーマ") && !r.has("4件目（対象外）のテーマ"));
    assert("getRecentThemes: 投稿のない日（10-18）は件数に数えない", r.has("3件目のテーマ"));
  }
  {
    // 月曜（平日のみ投稿）: 土日を飛ばして金・木・水の3件を返す（旧仕様は金曜の1件だけだった）
    const bucket = makeBucket({
      "bot/2026-10-23": { theme: "金曜のテーマ" },
      "bot/2026-10-22": { theme: "木曜のテーマ" },
      "bot/2026-10-21": { theme: "水曜のテーマ" },
      "bot/2026-10-20": { theme: "火曜のテーマ" },
    });
    const r = await getRecentThemes(bucket, "2026-10-26"); // 月曜
    assert("getRecentThemes: 月曜は土日を飛ばして金・木・水の3件を返す", r.size === 3 && r.has("金曜のテーマ") && r.has("木曜のテーマ") && r.has("水曜のテーマ"));
    assert("getRecentThemes: 月曜でも4件目（火曜）は含めない", !r.has("火曜のテーマ"));
  }
  {
    // 件数指定・早期終了
    const bucket = makeBucket({ "bot/2026-10-20": { theme: "A" }, "bot/2026-10-19": { theme: "B" }, "bot/2026-10-18": { theme: "C" } });
    const one = await getRecentThemes(bucket, "2026-10-21", 1);
    assert("getRecentThemes: count=1なら直近1件だけ", one.size === 1 && one.has("A"));
    const bucket2 = makeBucket({ "bot/2026-10-20": { theme: "A" }, "bot/2026-10-19": { theme: "B" }, "bot/2026-10-18": { theme: "C" }, "bot/2026-10-17": { theme: "D" } });
    await getRecentThemes(bucket2, "2026-10-21");
    assert("getRecentThemes: 3件そろった時点で読み取りを止める（3回）", bucket2.calls.length === 3);
  }
  {
    // 境界値: 最大7日まで。それより古い投稿は対象外・投稿がなければ7回読んで空
    const bucket = makeBucket({ "bot/2026-10-13": { theme: "8日前のテーマ" } }); // 10-21の8日前
    const r = await getRecentThemes(bucket, "2026-10-21");
    assert("getRecentThemes: 8日前の投稿は対象外（maxDays=7）", r.size === 0);
    assert("getRecentThemes: 投稿が見つからない場合は7日分（7回）読んで終わる", bucket.calls.length === 7);
    const bucket7 = makeBucket({ "bot/2026-10-14": { theme: "7日前のテーマ" } }); // ちょうど7日前
    const r7 = await getRecentThemes(bucket7, "2026-10-21");
    assert("getRecentThemes: ちょうど7日前の投稿は対象", r7.has("7日前のテーマ"));
    const small = makeBucket({ "bot/2026-10-18": { theme: "3日前のテーマ" } });
    assert("getRecentThemes: maxDays=2なら3日前は対象外", (await getRecentThemes(small, "2026-10-21", 3, 2)).size === 0);
  }
  {
    // 月・年をまたぐ
    const bucket = makeBucket({});
    await getRecentThemes(bucket, "2026-11-01", 3, 3);
    assert("getRecentThemes: 月をまたぐ（11-01→10-31,10-30,10-29）", ["bot/2026-10-31", "bot/2026-10-30", "bot/2026-10-29"].every(id => bucket.calls.includes(`${id}/meta.json`)));
    const bucket2 = makeBucket({});
    await getRecentThemes(bucket2, "2027-01-02", 3, 3);
    assert("getRecentThemes: 年をまたぐ（01-02→01-01,12-31,12-30）", ["bot/2027-01-01", "bot/2026-12-31", "bot/2026-12-30"].every(id => bucket2.calls.includes(`${id}/meta.json`)));
  }
  {
    // エラー系: 一部の日の取得失敗は飛ばして、さらに古い日で件数を埋める・bucketなし・themeなしのメタは数えない
    const bucket = makeBucket({
      "bot/2026-10-19": { theme: "B" }, "bot/2026-10-18": {}, "bot/2026-10-17": { theme: "C" }, "bot/2026-10-16": { theme: "D" },
    }, { throwOn: ["bot/2026-10-20/meta.json"] });
    const r = await getRecentThemes(bucket, "2026-10-21");
    assert("getRecentThemes: 取得失敗（10-20）・themeなし（10-18）は数えず、B・C・Dの3件を返す", r.size === 3 && r.has("B") && r.has("C") && r.has("D"));
    const none = await getRecentThemes(null, "2026-10-21");
    assert("getRecentThemes: bucketなしは空のSet", none instanceof Set && none.size === 0);
  }
}

console.log("\n[直近テーマ] pickFromPool の除外");
{
  const mkNormal   = (theme) => ({ theme, sourceUrlKind: "grounding", isSeasonalFallback: false });
  const mkFallback = (theme) => ({ theme, sourceUrlKind: "seasonal-flower-fallback", isSeasonalFallback: true });

  {
    const pool = { entries: [mkNormal("A"), mkNormal("B")] };
    let everA = false;
    for (let i = 0; i < 100; i++) if (pickFromPool(pool, Math.random, new Set(["A"])).theme === "A") everA = true;
    assert("除外: 除外テーマは選ばれない", !everA);
  }
  {
    const pool = { entries: [mkNormal("A"), mkNormal("B")] };
    const r = pickFromPool(pool, Math.random, new Set(["A", "B"]));
    assert("除外: 全件除外になる場合は除外せず全体から選ぶ（投稿を止めない）", r !== null && ["A", "B"].includes(r.theme));
  }
  {
    const pool = { entries: [mkNormal("A"), mkFallback("藤の季節")] };
    const r = pickFromPool(pool, () => 0.99, new Set(["A"]));
    assert("除外: 通常エントリが全件除外ならfallbackを選ぶ", r?.theme === "藤の季節");
  }
  {
    const pool = { entries: [mkNormal("A"), mkFallback("藤の季節")] };
    // rand=0 は通常ならfallbackを選ぶ判定だが、fallbackを除外したら通常から選ぶ
    const r = pickFromPool(pool, () => 0, new Set(["藤の季節"]));
    assert("除外: 除外されたfallbackは選ばれない", r?.theme === "A");
  }
  {
    const pool = { entries: [mkFallback("金木犀の季節")] };
    const r = pickFromPool(pool, Math.random, new Set(["金木犀の季節"]));
    assert("除外: 候補がfallback1件だけで除外対象でも返す（繰り返しを許す）", r?.theme === "金木犀の季節");
  }
  {
    const pool = { entries: [mkNormal("A"), mkNormal("B")] };
    const seen = new Set();
    for (let i = 0; i < 100; i++) {
      seen.add(pickFromPool(pool, Math.random, null).theme);
      seen.add(pickFromPool(pool, Math.random, new Set()).theme);
    }
    assert("除外: null・空のSetは従来どおり全体から選ぶ", seen.has("A") && seen.has("B"));
  }
  assert("除外: 空プールは除外指定があってもnull", pickFromPool({ entries: [] }, Math.random, new Set(["A"])) === null);
}

console.log("\n[直近テーマ] pickSeasonalFlowerEntry");
{
  const today = pickSeasonalFlowerEntry("2026-10-20", new Set());
  assert("季節の花: 直近テーマなしなら当日の窓の花", today.name === "金木犀");
  assert("季節の花: entryに名前・英語名・ふりがな・visualがある", ["name", "en", "kana", "visual"].every(k => typeof today[k] === "string" && today[k].length > 0));
  assert("季節の花: recent=null・省略でも当日の花", pickSeasonalFlowerEntry("2026-10-20", null).name === "金木犀" && pickSeasonalFlowerEntry("2026-10-20").name === "金木犀");
  assert("季節の花: 当日の花が直近なら前の窓の花（秋桜）", pickSeasonalFlowerEntry("2026-10-20", new Set(["金木犀の季節"])).name === "秋桜");
  assert("季節の花: 前の窓も直近なら次の窓の花（菊）", pickSeasonalFlowerEntry("2026-10-20", new Set(["金木犀の季節", "秋桜の季節"])).name === "菊");
  assert("季節の花: 前後すべて直近なら当日の花", pickSeasonalFlowerEntry("2026-10-20", new Set(["金木犀の季節", "秋桜の季節", "菊の季節"])).name === "金木犀");
  assert("季節の花: 年初（寒椿）の前の窓は年末の千両に循環する", pickSeasonalFlowerEntry("2026-01-01", new Set(["寒椿の季節"])).name === "千両");
  assert("季節の花: 年末（千両）の次の窓は年初の寒椿に循環する", pickSeasonalFlowerEntry("2026-12-31", new Set(["千両の季節", "銀杏の季節"])).name === "寒椿");
  assert("季節の花: 無関係な直近テーマは影響しない", pickSeasonalFlowerEntry("2026-10-20", new Set(["猫の日"])).name === "金木犀");
}

console.log("\n[直近テーマ] generateResearchPool・runBotへの配線");
{
  const jstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const iso = (d) => d.toISOString().slice(0, 10);
  const todayISO     = iso(jstNow);
  const yesterdayISO = iso(new Date(jstNow.getTime() - 24 * 60 * 60 * 1000));
  const todayFlower  = getSeasonalFlower(todayISO);

  {
    // generateResearchPool: 前日が当日の花だった場合は別の花で補充する
    const puts = {};
    const bucket = {
      puts,
      async get(key) {
        if (key === `bot/${yesterdayISO}/meta.json`) return { json: async () => ({ theme: `${todayFlower}の季節` }) };
        return null;
      },
      async put(key, val) { puts[key] = val; },
    };
    const origFetch = globalThis.fetch;
    globalThis.fetch = makeAllNoneResearchFetchMock(() => ({ ok: false, status: 500, text: async () => "error" }));
    _resetModelCacheForTest();
    await generateResearchPool({ GEMINI_API_KEY: "key", IMAGE_BUCKET: bucket });
    globalThis.fetch = origFetch;
    const savedKey = Object.keys(puts).find(k => k.startsWith("research-pool/"));
    const entry = JSON.parse(puts[savedKey]).entries.find(e => e.isSeasonalFallback);
    assert("generateResearchPool: 前日が同じ花なら別の花で補充する", !!entry && entry.theme !== `${todayFlower}の季節` && entry.theme.endsWith("の季節"));
    assert("generateResearchPool: 別の花のvisualHintに切り替わる", entry?.visualHint !== getSeasonalFlowerVisual(todayISO));
  }
  {
    // 直近テーマがなければ従来どおり当日の花
    const puts = {};
    const bucket = { puts, async get() { return null; }, async put(key, val) { puts[key] = val; } };
    const origFetch = globalThis.fetch;
    globalThis.fetch = makeAllNoneResearchFetchMock(() => ({ ok: false, status: 500, text: async () => "error" }));
    _resetModelCacheForTest();
    await generateResearchPool({ GEMINI_API_KEY: "key", IMAGE_BUCKET: bucket });
    globalThis.fetch = origFetch;
    const savedKey = Object.keys(puts).find(k => k.startsWith("research-pool/"));
    const entry = JSON.parse(puts[savedKey]).entries.find(e => e.isSeasonalFallback);
    assert("generateResearchPool: 直近テーマなしは当日の花で補充する", entry?.theme === `${todayFlower}の季節`);
  }

  // runBot: プールから選ぶとき、前日のテーマを避ける
  const makeBotEnv = ({ yesterdayMeta, throwOnYesterday = false }) => {
    const store = {
      [`research-pool/${todayISO}.json`]: JSON.stringify({ entries: [
        { theme: "直近記念日", description: "d", visualHint: "h", sourceUrl: "https://example.com" },
        { theme: "別の記念日", description: "d", visualHint: "h", sourceUrl: "https://example.com" },
      ] }),
    };
    const bucket = {
      async put(key, value) { store[key] = value; },
      async get(key) {
        if (key === `bot/${yesterdayISO}/meta.json`) {
          if (throwOnYesterday) throw new Error("R2 get failed");
          return yesterdayMeta ? { json: async () => yesterdayMeta } : null;
        }
        if (!(key in store)) return null;
        return { json: async () => JSON.parse(store[key]) };
      },
    };
    return { GEMINI_API_KEY: "k", BLUESKY_IDENTIFIER: "", BLUESKY_APP_PASSWORD: "", DISCORD_WEBHOOK_URL: "", IMAGE_BUCKET: bucket };
  };
  const runOnce = async (env) => {
    let theme = null;
    await runBot(env, async () => { throw new Error("プールがあるので呼ばれない"); },
      async (body) => { theme = body.theme; return { imageData: btoa("x"), mimeType: "image/png", source: "gemini" }; });
    return theme;
  };

  {
    let pickedRecent = 0;
    for (let i = 0; i < 20; i++) {
      if (await runOnce(makeBotEnv({ yesterdayMeta: { theme: "直近記念日" } })) === "直近記念日") pickedRecent++;
    }
    assert("runBot: 前日のテーマはプールから選ばない（20回）", pickedRecent === 0);
  }
  {
    const seen = new Set();
    for (let i = 0; i < 30; i++) seen.add(await runOnce(makeBotEnv({ yesterdayMeta: null })));
    assert("runBot: 前日のメタがなければ両方のテーマが選ばれうる", seen.has("直近記念日") && seen.has("別の記念日"));
  }
  {
    // 週末をまたぐ（月曜の朝を想定）: 前の投稿が5日前でも、直近3件に数えて避ける
    const fiveDaysAgoISO = iso(new Date(jstNow.getTime() - 5 * 24 * 60 * 60 * 1000));
    const makeEnvOld = () => {
      const env = makeBotEnv({ yesterdayMeta: null });
      const origGet = env.IMAGE_BUCKET.get.bind(env.IMAGE_BUCKET);
      env.IMAGE_BUCKET.get = async (key) => {
        if (key === `bot/${fiveDaysAgoISO}/meta.json`) return { json: async () => ({ theme: "直近記念日" }) };
        return origGet(key);
      };
      return env;
    };
    let pickedRecent = 0;
    for (let i = 0; i < 20; i++) {
      if (await runOnce(makeEnvOld()) === "直近記念日") pickedRecent++;
    }
    assert("runBot: 5日前の投稿のテーマも直近3件として避ける（週末をまたぐ・20回）", pickedRecent === 0);
  }
  {
    // エラー系: 前日メタの取得が失敗しても投稿を止めない
    const theme = await runOnce(makeBotEnv({ throwOnYesterday: true }));
    assert("runBot: 直近テーマの取得に失敗しても投稿処理を続ける", theme === "直近記念日" || theme === "別の記念日");
  }
}

// ─── POST /bot/manual-run: パラメーター解釈・ルーティング（2026-10追加・Bug#45） ──
// 本番投稿になるのは`?dryRun=false`と完全一致したときだけ（安全側がデフォルト）。
// iPhoneからの実行で「本番のつもりがテストのまま」になる事象があったため、解釈を固定する。
console.log("\n[/bot/manual-run] パラメーター解釈・ルーティング");
{
  const ctx = { waitUntil() {} };
  // GEMINI_API_KEYなし → runBot()が外部通信せず、解釈されたdryRunを返して終了する
  const callRun = async (query, { token = "t", env = { BYPASS_TOKEN: "t" } } = {}) => {
    const headers = token === null ? {} : { "X-Bypass-Token": token };
    const res = await worker.fetch(new Request(`https://x.example/bot/manual-run${query}`, { method: "POST", headers }), env, ctx);
    return { status: res.status, body: JSON.parse(await res.text()) };
  };

  // 認証
  const noToken = await callRun("?dryRun=false", { token: null });
  assert("manual-run: トークンなしは403", noToken.status === 403 && typeof noToken.body.error === "string");
  const badToken = await callRun("?dryRun=false", { token: "wrong" });
  assert("manual-run: 誤ったトークンは403", badToken.status === 403);
  assert("manual-run: BYPASS_TOKEN未設定のWorkerではトークンがあっても403", (await callRun("", { env: {} })).status === 403);

  // dryRunの解釈（安全側がデフォルト）
  assert("manual-run: dryRun省略はテスト実行（true）", (await callRun("")).body.dryRun === true);
  assert("manual-run: ?dryRun=falseは本番（false）", (await callRun("?dryRun=false")).body.dryRun === false);
  assert("manual-run: ?dryRun=trueはtrue", (await callRun("?dryRun=true")).body.dryRun === true);
  assert("manual-run: ?dryRun=False（大文字）はテスト実行のまま", (await callRun("?dryRun=False")).body.dryRun === true);
  assert("manual-run: ?dryRun=FALSEはテスト実行のまま", (await callRun("?dryRun=FALSE")).body.dryRun === true);
  assert("manual-run: ?dryrun=false（パラメーター名の大文字小文字違い）はテスト実行のまま", (await callRun("?dryrun=false")).body.dryRun === true);
  assert("manual-run: ?dryRun=（空）はテスト実行のまま", (await callRun("?dryRun=")).body.dryRun === true);
  assert("manual-run: ?dryRun=0はテスト実行のまま", (await callRun("?dryRun=0")).body.dryRun === true);

  // mode=repostのルーティング（IMAGE_BUCKETなしのためrepostBot()がエラーを返す）
  const repost = await callRun("?mode=repost&date=2026-10-21");
  assert("manual-run: mode=repostはrepostBot()へ（dryRunデフォルトtrue）", repost.status === 400 && repost.body.dryRun === true && /IMAGE_BUCKET/.test(repost.body.error));
  const repostLive = await callRun("?mode=repost&date=2026-10-21&dryRun=false");
  assert("manual-run: mode=repostでも?dryRun=falseが反映される", repostLive.body.dryRun === false);
  const repostNoDate = await callRun("?mode=repost");
  assert("manual-run: mode=repostでdateなしは400（誤った日を再投稿しない）", repostNoDate.status === 400 && /date/.test(repostNoDate.body.error));
  const repostBadPf = await callRun("?mode=repost&date=2026-10-21&platform=x");
  assert("manual-run: mode=repostでplatform不正は400", repostBadPf.status === 400 && /platform/.test(repostBadPf.body.error));
  const otherMode = await callRun("?mode=unknown");
  assert("manual-run: 未知のmodeは通常のrunBot()（repostにならない）", otherMode.status === 200 && /GEMINI_API_KEY/.test(otherMode.body.error));
  const repostNoToken = await callRun("?mode=repost&date=2026-10-21&dryRun=false", { token: null });
  assert("manual-run: mode=repostもトークンなしは403", repostNoToken.status === 403);
}

// ─── Discord通知のポーズ行（2026-10追加） ──────────────────────────────
console.log("\n[runBot] Discord通知のポーズ行");
{
  const run = async (generated) => {
    const bodies = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes("discord")) bodies.push(JSON.parse(opts.body).content);
      return { ok: true, status: 200, text: async () => "{}" };
    };
    await runBot(
      { GEMINI_API_KEY: "key", DISCORD_WEBHOOK_URL: "https://discord.example/webhook" },
      async () => ({ theme: "テスト記念日", description: "説明", sourceUrl: "" }),
      async () => ({ imageData: btoa("x"), mimeType: "image/png", source: "gemini", ...generated }),
      null, { dryRun: true }
    );
    globalThis.fetch = origFetch;
    return bodies.join("\n");
  };

  const withPose = await run({ emotion: "serene composed expression", pose: "relaxed lying on its back showing its fluffy belly" });
  assert("Discord通知: ポーズ指定ありなら🤸ポーズ行が出る", withPose.includes("🤸 ポーズ: relaxed lying on its back showing its fluffy belly"));
  const nullPose = await run({ pose: null });
  assert("Discord通知: ポーズ指定なし（null）なら🤸ポーズ行が出ない", !nullPose.includes("🤸"));
  const noField = await run({});
  assert("Discord通知: pose項目なし（旧形式）でも🤸ポーズ行が出ない", !noField.includes("🤸"));
  assert("Discord通知: ポーズ行は感情行の後に出る", (() => {
    const a = withPose.indexOf("💭 感情");
    const b = withPose.indexOf("🤸 ポーズ");
    return a >= 0 && b > a;
  })());
}

// ─── Discord通知の3通構成（2026-10-27変更） ─────────────────────────────
console.log("\n[splitForDiscord] 長文の分割");
{
  const LIMIT = 100;
  const stripWs = (t) => t.replace(/\s+/g, "");

  const short = splitForDiscord("短い文", LIMIT);
  assert("splitForDiscord: 上限以内なら分割しない", short.length === 1 && short[0] === "短い文");
  assert("splitForDiscord: 空文字は空の1件", splitForDiscord("", LIMIT).length === 1);
  const exact = "a".repeat(LIMIT);
  assert("splitForDiscord: ちょうど上限なら分割しない（境界値）", splitForDiscord(exact, LIMIT).length === 1);
  assert("splitForDiscord: 上限+1字は2つに分かれる（境界値）", splitForDiscord("a".repeat(LIMIT + 1), LIMIT).length === 2);

  // 文の区切りで分け、つなぐと元の文字列に戻る（切り捨てない）
  const sentences = Array.from({ length: 30 }, (_, i) => `This is sentence number ${i}.`).join(" ");
  const chunks = splitForDiscord(sentences, LIMIT);
  assert("splitForDiscord: 長文は複数に分かれる", chunks.length >= 2);
  assert("splitForDiscord: すべての断片が上限以内", chunks.every(c => c.length <= LIMIT));
  assert("splitForDiscord: 断片をつなぐと元の文字列に戻る（切り捨てない）", chunks.join("") === sentences);
  assert("splitForDiscord: 文の途中で切らず、文の区切り（. ）で終わる", chunks.slice(0, -1).every(c => /\. $/.test(c)));

  // 改行を優先する
  const lines = Array.from({ length: 20 }, (_, i) => `line ${i} of the long message text`).join("\n");
  const lc = splitForDiscord(lines, LIMIT);
  assert("splitForDiscord: 改行があれば改行で区切る", lc.slice(0, -1).every(c => c.endsWith("\n")) && lc.join("") === lines);

  // 日本語の句点
  const ja = Array.from({ length: 20 }, (_, i) => `これは${i}番目の長い文章です。`).join("");
  const jc = splitForDiscord(ja, LIMIT);
  assert("splitForDiscord: 日本語は句点（。）で区切る", jc.slice(0, -1).every(c => c.endsWith("。")) && jc.join("") === ja);

  // 区切りがない長い文字列は強制的に分ける
  const hard = "x".repeat(LIMIT * 3 + 7);
  const hc = splitForDiscord(hard, LIMIT);
  assert("splitForDiscord: 区切りがなければ上限で強制分割する", hc.length === 4 && hc.every(c => c.length <= LIMIT) && hc.join("") === hard);

  // サロゲートペア（絵文字）を途中で切らない
  const emoji = "😺".repeat(41); // 82 UTF-16 units
  const ec = splitForDiscord(emoji, 11);
  assert("splitForDiscord: 絵文字（サロゲートペア）を途中で切らない", ec.every(c => !/[\uD800-\uDBFF]$/.test(c) && !/^[\uDC00-\uDFFF]/.test(c)) && ec.join("") === emoji);
  assert("splitForDiscord: 空白を除いても内容が欠けない", stripWs(chunks.join("")) === stripWs(sentences));
}

console.log("\n[buildBotDiscordMessages] 3通構成の組み立て");
{
  const HEADER_MAX = "🧪 にゃんバーサリーBot\n".length; // 絵文字が2単位の場合が最長
  const statusInfo = [
    "✅ Bluesky投稿完了 2026年10月27日 https://bsky.app/profile/x/post/abc",
    "✅ Mastodon投稿完了 https://mastodon.social/@x/1",
    "📅 テーマ: 金木犀の季節",
  ].join("\n");
  const mk = (n) => Array.from({ length: n }, (_, i) => `Sentence ${i} of the prompt.`).join(" ");
  const typicalPrompt = mk(80);                 // 約2,200字（実際のGeminiプロンプトと同程度）
  const texts = "📣 Bluesky投稿テキスト（X・Instagram等に転載用）:\n本文です\n\n📣 Mastodon投稿テキスト（二言語・転載用）:\nMastodon body";
  const fits = (m) => `${m.emoji} にゃんバーサリーBot\n${m.body}`.length <= 2000;

  {
    const ms = buildBotDiscordMessages({
      statusAndInfo: statusInfo, statusEmoji: "✅",
      geminiBlock: `📋 Geminiプロンプト（採用）:\n${typicalPrompt}`,
      pollinationsBlock: "📋 Pollinationsプロンプト:\npollinations text",
      textsBlock: texts,
    });
    assert("3通構成: 通常は3通", ms.length === 3);
    assert("3通構成: 絵文字は✅（1通目）・📋（2通目）・📣（3通目）", ms[0].emoji === "✅" && ms[1].emoji === "📋" && ms[2].emoji === "📣");
    assert("3通構成: どの通も2,000字以内（ヘッダーを含む）", ms.every(fits));
    assert("3通構成: 1通目に成否とテーマ情報がある", ms[0].body.includes("✅ Bluesky投稿完了") && ms[0].body.includes("📅 テーマ"));
    assert("3通構成: 2〜3通目に投稿結果（成否）を書かない", ms.slice(1).every(m => !/投稿完了|投稿失敗|スキップ|未設定/.test(m.body)));
    assert("3通構成: 2通目にGeminiプロンプトの続きとPollinationsプロンプトがある", ms[1].body.startsWith("（Geminiプロンプトの続き）") && ms[1].body.includes("📋 Pollinationsプロンプト"));
    assert("3通構成: 3通目は転載用テキストだけ", ms[2].body.startsWith("📣 Bluesky投稿テキスト") && !ms[2].body.includes("Geminiプロンプト"));
    // 切り捨てない: 1通目の末尾＋2通目の続きで、プロンプト全文がそろう
    const joined = (ms[0].body + ms[1].body.replace("（Geminiプロンプトの続き）", "")).replace(/\s+/g, "");
    assert("3通構成: Geminiプロンプトの全文が1〜2通目にそろう（切り捨てない）", joined.includes(typicalPrompt.replace(/\s+/g, "")));
    assert("3通構成: 「...」の切り詰め記号が付かない", ms.every(m => !m.body.endsWith("\n...")));
  }
  {
    // 短いプロンプト: 続きなし・2通目はPollinationsのみ
    const ms = buildBotDiscordMessages({
      statusAndInfo: statusInfo, statusEmoji: "✅",
      geminiBlock: "📋 Geminiプロンプト（採用）:\nshort gemini",
      pollinationsBlock: "📋 Pollinationsプロンプト:\nshort poll",
      textsBlock: texts,
    });
    assert("短いプロンプト: 3通でGeminiの続きは付かない", ms.length === 3 && !ms[1].body.includes("続き") && ms[1].body.startsWith("📋 Pollinationsプロンプト"));
    assert("短いプロンプト: Geminiプロンプトは1通目に全文ある", ms[0].body.includes("short gemini"));
  }
  {
    // プロンプトなし: 2通（成否情報＋転載用）
    const ms = buildBotDiscordMessages({ statusAndInfo: statusInfo, statusEmoji: "✅", geminiBlock: null, pollinationsBlock: null, textsBlock: texts });
    assert("プロンプトなし: 1通目と転載用の2通", ms.length === 2 && ms[1].emoji === "📣");
    // Pollinationsだけなし: 1通目＋転載用
    const ms2 = buildBotDiscordMessages({ statusAndInfo: statusInfo, statusEmoji: "❌", geminiBlock: "📋 Geminiプロンプト:\nshort", pollinationsBlock: null, textsBlock: texts });
    assert("Pollinationsなし・Geminiが収まる: 2通（1通目の絵文字は渡した値）", ms2.length === 2 && ms2[0].emoji === "❌");
  }
  {
    // 極端に長いプロンプト: 通を追加し、切り捨てない
    const huge = mk(400); // 約11,000字
    const ms = buildBotDiscordMessages({
      statusAndInfo: statusInfo, statusEmoji: "✅",
      geminiBlock: `📋 Geminiプロンプト（採用）:\n${huge}`, pollinationsBlock: null, textsBlock: texts,
    });
    assert("極端に長いプロンプト: 3通を超えて続きの通が追加される", ms.length > 3);
    assert("極端に長いプロンプト: どの通も2,000字以内", ms.every(fits));
    const all = ms.filter(m => m.emoji !== "📣").map(m => m.body.replace("（Geminiプロンプトの続き）", "")).join("").replace(/\s+/g, "");
    assert("極端に長いプロンプト: 全文が届く（切り捨てない）", all.includes(huge.replace(/\s+/g, "")));
    assert("極端に長いプロンプト: 続きの通にも投稿結果を書かない", ms.slice(1).every(m => !/投稿完了|投稿失敗/.test(m.body)));
  }
  {
    // 転載用テキストが長い場合も切り捨てない
    const longTexts = "📣 Bluesky投稿テキスト:\n" + mk(300);
    const ms = buildBotDiscordMessages({ statusAndInfo: statusInfo, statusEmoji: "✅", geminiBlock: null, pollinationsBlock: null, textsBlock: longTexts });
    assert("転載用テキストが長い場合: 📣の通が追加され全文が届く", ms.filter(m => m.emoji === "📣").length >= 2 && ms.every(fits)
      && ms.filter(m => m.emoji === "📣").map(m => m.body).join("").replace(/\s+/g, "").includes(mk(300).replace(/\s+/g, "")));
  }
  assert("DISCORD_BODY_LIMIT: 2,000字からヘッダー分を引いた値", DISCORD_BODY_LIMIT <= 2000 - HEADER_MAX && DISCORD_BODY_LIMIT >= 1900);
}

console.log("\n[runBot] Discord通知の3通構成（統合）");
{
  const MASTO = "https://mstdn-3msg.example";
  const jsonRes = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) });
  const prompt = _buildGeminiPrompt("金木犀の季節", "説明", "orange tabby", "gazing warmly", "fragrant olive blossoms, tiny orange flowers", "serene", null, null, "Fragrant Olive Season", "Fragrant Olive is the highlight of this season.", "warm orange and beige tones", false, CAT_POSES[0]);
  const pollinations = "kawaii watercolor cat, fragrant olive blossoms, Fragrant Olive Season, orange tabby, gazing warmly, serene, pastel colors, white background";

  const run = async ({ dryRun = false, bskyFail = false } = {}) => {
    const bodies = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      const u = String(url);
      if (u.includes("discord")) { bodies.push(JSON.parse(opts?.body ?? "{}").content ?? ""); return jsonRes({}, 204); }
      if (u.includes("createSession")) return bskyFail ? jsonRes({ error: "AuthFailed" }, 401) : jsonRes({ accessJwt: "jwt", did: "did:plc:x" });
      if (u.includes("uploadBlob"))    return jsonRes({ blob: { $type: "blob", ref: { $link: "r" }, mimeType: "image/png", size: 1 } });
      if (u.includes("createRecord"))  return jsonRes({ uri: "at://did:plc:x/app.bsky.feed.post/abc", cid: "c" });
      if (u.includes("/api/v2/media")) return jsonRes({ id: "m1" });
      if (u.includes("/api/v1/statuses")) return jsonRes({ id: "s1", url: `${MASTO}/@u/1` });
      return jsonRes({}, 204);
    };
    await runBot(
      { GEMINI_API_KEY: "k", DISCORD_WEBHOOK_URL: "https://discord.example/hook", BLUESKY_IDENTIFIER: "id", BLUESKY_APP_PASSWORD: "p", MASTODON_INSTANCE_URL: MASTO, MASTODON_ACCESS_TOKEN: "t" },
      async () => ({ theme: "金木犀の季節", description: "説明", themeEn: "Fragrant Olive Season", descriptionEn: "Fragrant Olive is the highlight of this season." }),
      async () => ({ imageData: btoa("x"), mimeType: "image/png", source: "gemini", prompt, pollinationsPrompt: pollinations, pose: CAT_POSES[0].gemini }),
      null, { dryRun }
    );
    globalThis.fetch = origFetch;
    return bodies;
  };

  const ok = await run();
  assert("runBot通知: 成功時は3通", ok.length === 3);
  assert("runBot通知: 1通目に成否（✅）とURLがある", ok[0].startsWith("✅") && ok[0].includes("✅ Bluesky投稿完了") && ok[0].includes("✅ Mastodon投稿完了") && ok[0].includes(`${MASTO}/@u/1`));
  assert("runBot通知: 2通目は📋・3通目は📣", ok[1]?.startsWith("📋") && ok[2]?.startsWith("📣"));
  assert("runBot通知: 2〜3通目にSNSの投稿結果を書かない", ok.slice(1).every(b => !/投稿完了|投稿失敗|⏭️/.test(b)));
  assert("runBot通知: どの通も2,000字以内", ok.every(b => b.length <= 2000));
  assert("runBot通知: Geminiプロンプトの全文が届く（切り捨てない）", ok.slice(0, 2).map(b => b.replace(/^\S+ にゃんバーサリーBot\n/, "").replace("（Geminiプロンプトの続き）", "")).join("").replace(/\s+/g, "").includes(prompt.replace(/\s+/g, "")));
  assert("runBot通知: プロンプトの末尾（顔の禁止指示）まで届く", ok.join("\n").includes("scenery element with a face, eyes, or anthropomorphized expression."));
  assert("runBot通知: 3通目に転載用のBluesky・Mastodonテキストがある", ok[2].includes("Bluesky投稿テキスト") && ok[2].includes("Mastodon投稿テキスト"));

  const fail = await run({ bskyFail: true });
  assert("runBot通知: Bluesky失敗時は1通目が❌で、失敗理由が1通目にだけある", fail[0].startsWith("❌") && fail[0].includes("❌ Bluesky投稿失敗") && fail.slice(1).every(b => !b.includes("Bluesky投稿失敗")));

  const dry = await run({ dryRun: true });
  assert("runBot通知: dryRunでも3通・1通目に🧪テスト実行の表記", dry.length === 3 && dry[0].startsWith("🧪") && dry[0].includes("🧪 テスト実行"));
  assert("runBot通知: dryRunの2〜3通目にも「投稿スキップ」の行を書かない", dry.slice(1).every(b => !b.includes("投稿スキップ")));
}

// ─── repostBot: 投稿済み確認つきの再投稿（2026-10追加） ──────────────────
console.log("\n[repostBot] 投稿済み確認つき再投稿");
{
  const ID = "bot/2026-10-21";
  const marker = "?id=bot/2026-10-21";

  // containsPostMarker: -2スロットへの前方一致・別日の誤判定を防ぐ
  assert("containsPostMarker: URL末尾（&lang付き）で一致", containsPostMarker(`📸 https://x/?id=bot/2026-10-21&lang=en`, ID));
  assert("containsPostMarker: 行末（改行直前）で一致", containsPostMarker(`📸 https://x/?id=bot/2026-10-21\n\nCTA`, ID));
  assert("containsPostMarker: HTML属性の引用符直前で一致", containsPostMarker(`<a href="https://x/?id=bot/2026-10-21">`, ID));
  assert("containsPostMarker: -2スロットに前方一致しない", !containsPostMarker(`https://x/?id=bot/2026-10-21-2`, ID));
  assert("containsPostMarker: 別日は一致しない", !containsPostMarker(`https://x/?id=bot/2026-10-20`, ID));
  assert("containsPostMarker: 空文字・非文字列は一致しない", !containsPostMarker("", ID) && !containsPostMarker(undefined, ID));
  assert("containsPostMarker: -2スロット自体は一致する", containsPostMarker(`https://x/?id=bot/2026-10-21-2`, "bot/2026-10-21-2"));

  const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
  function makeRepostBucket({ withMeta = true, withImage = true } = {}) {
    return {
      async get(key) {
        if (key === `${ID}/meta.json` && withMeta) {
          return { json: async () => ({
            theme: "金木犀の季節", description: "今の季節を彩る金木犀",
            themeEn: "Fragrant Olive Season", descriptionEn: "Fragrant Olive is the highlight of this season.",
          }) };
        }
        if (key === `${ID}/web.png` && withImage) {
          return { arrayBuffer: async () => PNG.buffer.slice(0), httpMetadata: { contentType: "image/png" } };
        }
        return null;
      },
    };
  }
  const baseEnv = (bucket) => ({
    IMAGE_BUCKET: bucket,
    BLUESKY_IDENTIFIER: "nyanmusu.bsky.social", BLUESKY_APP_PASSWORD: "pw",
    MASTODON_INSTANCE_URL: "https://mastodon.test", MASTODON_ACCESS_TOKEN: "tok",
    DISCORD_WEBHOOK_URL: "https://discord.test/hook",
  });
  const textRes = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => body });

  // blueskyList / mastoList: "found" | "empty" | "502"
  function installFetch({ blueskyList = "empty", mastoList = "empty" }) {
    const calls = [];
    const authByUrl = {};
    const orig = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      const u = String(url);
      calls.push(u);
      authByUrl[u] = init?.headers?.Authorization ?? null;
      if (u.includes("listRecords")) {
        if (blueskyList === "502") return textRes(502, "error code: 502");
        const records = blueskyList === "found"
          ? [{ value: { text: `今日は！\n📸 https://h.example/?id=${ID}\n#tag` } }]
          : [{ value: { text: "別の日の投稿 ?id=bot/2026-10-20" } }];
        return textRes(200, JSON.stringify({ records }));
      }
      if (u.includes("verify_credentials")) return textRes(200, JSON.stringify({ id: "42" }));
      if (u.includes("/accounts/42/statuses")) {
        // 実機のBotトークンは read:statuses を持たないため、認証付きの投稿一覧取得は403になる（Bug#50）
        if (init?.headers?.Authorization) {
          return textRes(403, JSON.stringify({ error: "This action is outside the authorized scopes" }));
        }
        if (mastoList === "502") return textRes(502, "error code: 502");
        const body = mastoList === "found"
          ? [{ content: `<p><a href="https://h.example/?id=${ID}">link</a></p>` }]
          : [{ content: "<p>別の日</p>" }];
        return textRes(200, JSON.stringify(body));
      }
      if (u.includes("createSession")) return textRes(200, JSON.stringify({ accessJwt: "jwt", did: "did:plc:x" }));
      if (u.includes("uploadBlob"))    return textRes(200, JSON.stringify({ blob: { $type: "blob", ref: { $link: "r" }, mimeType: "image/png", size: 1 } }));
      if (u.includes("createRecord"))  return textRes(200, JSON.stringify({ uri: "at://did:plc:x/app.bsky.feed.post/repost1", cid: "cid" }));
      if (u.includes("/api/v2/media")) return textRes(200, JSON.stringify({ id: "media1" }));
      if (u.includes("/api/v1/statuses")) return textRes(200, JSON.stringify({ id: "status1" }));
      return textRes(200, "{}");
    };
    return { calls, authByUrl, restore: () => { globalThis.fetch = orig; } };
  }
  const posted = (calls) => ({
    bsky:  calls.some(u => u.includes("createRecord")),
    masto: calls.some(u => u.endsWith("/api/v1/statuses")),
  });

  {
    // dryRun（デフォルト）: 両方未投稿でも投稿しない・確認結果のみ返す
    const f = installFetch({});
    const r = await repostBot(baseEnv(makeRepostBucket()), { date: "2026-10-21" });
    f.restore();
    assert("repost dryRun: dryRunがtrue", r.dryRun === true);
    assert("repost dryRun: Blueskyはmissing", r.bluesky?.status === "missing");
    assert("repost dryRun: Mastodonはmissing", r.mastodon?.status === "missing");
    assert("repost dryRun: どちらにも投稿しない", !posted(f.calls).bsky && !posted(f.calls).masto);
    assert("repost dryRun: Discordに通知する", f.calls.some(u => u.includes("discord.test")));
  }
  {
    // Bug#50: 投稿一覧は認証なし、アカウント確認は認証ありで呼ぶ
    const f = installFetch({});
    await repostBot(baseEnv(makeRepostBucket()), { date: "2026-10-21" });
    f.restore();
    const statusesUrl = f.calls.find(u => u.includes("/accounts/42/statuses"));
    const verifyUrl   = f.calls.find(u => u.includes("verify_credentials"));
    assert("repost: Mastodon投稿一覧は認証ヘッダーなしで取得する（read:statuses不要）", statusesUrl && f.authByUrl[statusesUrl] === null);
    assert("repost: アカウント確認は従来どおり認証ありで取得する", verifyUrl && f.authByUrl[verifyUrl] === "Bearer tok");
  }
  {
    // 両方投稿済み: dryRun=falseでも投稿しない
    const f = installFetch({ blueskyList: "found", mastoList: "found" });
    const r = await repostBot(baseEnv(makeRepostBucket()), { date: "2026-10-21", dryRun: false });
    f.restore();
    assert("repost: 両方existsと判定", r.bluesky?.status === "exists" && r.mastodon?.status === "exists");
    assert("repost: 投稿済みなら投稿しない", !posted(f.calls).bsky && !posted(f.calls).masto);
  }
  {
    // Blueskyだけ未投稿: Blueskyにだけ投稿する
    const f = installFetch({ blueskyList: "empty", mastoList: "found" });
    const r = await repostBot(baseEnv(makeRepostBucket()), { date: "2026-10-21", dryRun: false });
    f.restore();
    assert("repost: Blueskyにだけ投稿する", posted(f.calls).bsky && !posted(f.calls).masto);
    assert("repost: Blueskyのposted=true", r.bluesky?.status === "missing" && r.bluesky?.posted === true);
    assert("repost: Mastodonはexistsで投稿なし", r.mastodon?.status === "exists" && !r.mastodon?.posted);
  }
  {
    // Mastodonだけ未投稿: Mastodonにだけ投稿する
    const f = installFetch({ blueskyList: "found", mastoList: "empty" });
    const r = await repostBot(baseEnv(makeRepostBucket()), { date: "2026-10-21", dryRun: false });
    f.restore();
    assert("repost: Mastodonにだけ投稿する", !posted(f.calls).bsky && posted(f.calls).masto);
    assert("repost: Mastodonのposted=true", r.mastodon?.posted === true);
  }
  {
    // 確認APIが失敗（502）: unknownで投稿しない（二重投稿を避ける側に倒す）
    const f = installFetch({ blueskyList: "502", mastoList: "found" });
    const r = await repostBot(baseEnv(makeRepostBucket()), { date: "2026-10-21", dryRun: false });
    f.restore();
    assert("repost: 確認失敗はunknown", r.bluesky?.status === "unknown");
    assert("repost: unknownのエラー内容を返す", typeof r.bluesky?.error === "string" && r.bluesky.error.length > 0);
    assert("repost: unknownでは投稿しない", !posted(f.calls).bsky);
  }
  {
    // platform指定: blueskyのみ指定ならMastodon APIを一切呼ばない
    const f = installFetch({});
    const r = await repostBot(baseEnv(makeRepostBucket()), { date: "2026-10-21", platform: "bluesky", dryRun: false });
    f.restore();
    assert("repost: platform=blueskyでMastodonは対象外(null)", r.mastodon === null);
    assert("repost: platform=blueskyでMastodon APIを呼ばない", !f.calls.some(u => u.includes("mastodon.test")));
    assert("repost: platform=blueskyでBlueskyには投稿する", posted(f.calls).bsky);
  }
  {
    // Mastodon未設定: skipped
    const f = installFetch({});
    const env = { ...baseEnv(makeRepostBucket()), MASTODON_INSTANCE_URL: undefined, MASTODON_ACCESS_TOKEN: undefined };
    const r = await repostBot(env, { date: "2026-10-21", dryRun: false });
    f.restore();
    assert("repost: Mastodon未設定はskipped", r.mastodon?.status === "skipped");
    assert("repost: Mastodon未設定でもBlueskyは投稿する", posted(f.calls).bsky && !posted(f.calls).masto);
  }
  {
    // エラー系: 日付形式不正・R2にメタ/画像なし・platform不正
    const f = installFetch({});
    const bad    = await repostBot(baseEnv(makeRepostBucket()), { date: "2026/10/21" });
    const noMeta = await repostBot(baseEnv(makeRepostBucket({ withMeta: false })), { date: "2026-10-21" });
    const noImg  = await repostBot(baseEnv(makeRepostBucket({ withImage: false })), { date: "2026-10-21" });
    const badPf  = await repostBot(baseEnv(makeRepostBucket()), { date: "2026-10-21", platform: "x" });
    f.restore();
    assert("repost: 日付形式不正はerror", typeof bad.error === "string");
    assert("repost: R2にメタなしはerror", typeof noMeta.error === "string");
    assert("repost: R2に画像なしはerror", typeof noImg.error === "string");
    assert("repost: platform不正はerror", typeof badPf.error === "string");
    assert("repost: エラー系ではSNSのAPIを呼ばない", !f.calls.some(u => u.includes("listRecords") || u.includes("createRecord") || u.includes("mastodon.test")));
  }
}

// ─── SEO/AIO: サイト全体のJSON-LDとllms.txt ─────────────────
console.log("\n[SEO/AIO] JSON-LD・llms.txt");
{
  const html = readFileSync(new URL("../frontend/index.html", import.meta.url), "utf-8");
  const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert("index.htmlにJSON-LDが埋め込まれている", !!m);

  let ld = null;
  try { ld = JSON.parse(m?.[1] ?? ""); } catch { /* 正常系では起きない */ }
  assert("JSON-LDがJSONとしてパースできる", ld !== null);
  assert("@contextがschema.org", ld?.["@context"] === "https://schema.org");
  assert("@typeがWebApplication", ld?.["@type"] === "WebApplication");

  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
  const title     = html.match(/<title>([^<]+)<\/title>/)?.[1];
  const metaDesc  = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
  assert("JSON-LDのurlがcanonicalと一致", !!canonical && ld?.url === canonical);
  assert("JSON-LDのnameが<title>と一致", !!title && ld?.name === title);
  assert("JSON-LDのdescriptionが<meta description>と一致", !!metaDesc && ld?.description === metaDesc);
  assert("JSON-LDが無料(price=0)を表す", String(ld?.offers?.price) === "0" && ld?.offers?.priceCurrency === "JPY");
  assert("JSON-LDのinLanguageにjaとenを含む", Array.isArray(ld?.inLanguage) && ld.inLanguage.includes("ja") && ld.inLanguage.includes("en"));
  assert("JSON-LDのsameAsが空でない配列", Array.isArray(ld?.sameAs) && ld.sameAs.length > 0);

  const llmsUrl = new URL("../frontend/llms.txt", import.meta.url);
  assert("frontend/llms.txtが存在する", existsSync(llmsUrl));
  const llms = existsSync(llmsUrl) ? readFileSync(llmsUrl, "utf-8") : "";
  assert("llms.txtが先頭でサイト名のH1を持つ", llms.startsWith("# にゃんバーサリー"));
  assert("llms.txtにサイトURLを含む", !!canonical && llms.includes(canonical));
  assert("llms.txtにRSSのURLを含む", llms.includes("https://anniversary-cat-worker.hiroshikuze.workers.dev/rss.xml"));
}

console.log(`\n${passed + failed}件中 ${passed}件成功、${failed}件失敗`);
if (failed > 0) process.exit(1);
