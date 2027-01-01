/**
 * Cloudflare Worker - Anniversary Cat API Proxy + Bluesky Bot
 * @updated 2026-08-07
 *
 * 環境変数（secrets）:
 *   GEMINI_API_KEY  ... Cloudflare ダッシュボード > Settings > Variables and Secrets で設定
 *
 * 環境変数（vars / wrangler.toml）:
 *   ALLOWED_ORIGIN  ... GitHub Pages の URL（例: https://hiroshikuze.github.io）
 */

import { runBot, repostBot, notifyDiscord, runMonthlyWallpaperPost } from "./bot.js";
import { saveToR2, getMetaFromR2, getImageFromR2, listExpiredIds, deleteFromR2, updateMetaInR2, collectMaterialIds, getRecentThemes } from "./r2-storage.js";
import { createSuzuriProducts, deleteSuzuriMaterial, listSuzuriMaterials, isOrphanBackTextureMaterial } from "./suzuri.js";
import { submitFalJob, getFalResult } from "./fal.js";
import { fetchWithRetry } from "./http-utils.js";
import { autoCropImage, formatAutoCropLog } from "./image-utils.js";
import { getActiveSaleInfo } from "./sale.js";
import { checkForNewSale } from "./sale-check.js";

export const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

// ---------------------------------------------------------------------------
// レート制限設定
// ---------------------------------------------------------------------------
const RATE_LIMITS = {
  generate: { perIp: 3,  global: 50  },
  research: { perIp: 10, global: null },
};

/**
 * バイパストークンが有効かチェック
 * ブラウザのコンソールで localStorage.setItem('bypassToken', '<値>') を実行しておくと
 * フロントエンドがこのヘッダーを付与し、レート制限をスキップします
 */
function isBypassed(request, env) {
  if (!env.BYPASS_TOKEN) return false;
  return request.headers.get("X-Bypass-Token") === env.BYPASS_TOKEN;
}

/**
 * レート制限チェック＆カウント更新
 * 上限超過時は { limited: true, message } を返す。問題なければ { limited: false }
 */
async function checkRateLimit(kv, ip, endpoint) {
  const limits = RATE_LIMITS[endpoint];
  if (!limits || !kv) return { limited: false };

  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
  const TTL   = 25 * 60 * 60; // 25時間（日付をまたいでも翌日リセットされる）

  // --- IP別チェック ---
  const ipKey   = `ip:${ip}:${today}:${endpoint}`;
  const ipCount = parseInt((await kv.get(ipKey)) ?? "0");
  if (ipCount >= limits.perIp) {
    return { limited: true, message: `本日の利用上限（${limits.perIp}回）に達しました。明日またお試しください。` };
  }

  // --- グローバルチェック ---
  if (limits.global !== null) {
    const globalKey   = `global:${today}:${endpoint}`;
    const globalCount = parseInt((await kv.get(globalKey)) ?? "0");
    if (globalCount >= limits.global) {
      return { limited: true, message: "本日のサービス全体の利用上限に達しました。明日またお試しください。" };
    }
    await kv.put(globalKey, String(globalCount + 1), { expirationTtl: TTL });
  }

  // --- カウント更新 ---
  await kv.put(ipKey, String(ipCount + 1), { expirationTtl: TTL });

  return { limited: false };
}

// ---------------------------------------------------------------------------
// モデル自動選択（1時間キャッシュ）
// ---------------------------------------------------------------------------
let _modelCache = { name: null, expiry: 0 };

// RATE_KV内のキー。テキスト生成で現在有効なモデル名を記憶する（TTLなし）
const TEXT_MODEL_KV_KEY = "text-model:active";

// Discovery API呼び出し自体が失敗した場合の最終フォールバック（2026-08: gemini-2.5-flash-liteを
// 2箇所にハードコードしていたところ、そのモデル自体が廃止されていたと判明したため定数化・一元化した。
// 通常運用ではDiscovery APIが応答する限りこの値は使われない（動的スコアリングが常に現行モデルを選ぶ）。
// architecture.mdの「Discovery API呼び出し自体が失敗した場合の最終フォールバック」参照
export const FALLBACK_TEXT_MODEL = "gemini-2.5-flash";

/** テスト用: モデルキャッシュをリセットする（selectBestModel()のDiscovery API失敗時フォールバックのテスト用） */
export function _resetModelCacheForTest() {
  _modelCache = { name: null, expiry: 0 };
}

/**
 * APIが返すモデル名の配列からコスト最適なモデルを選ぶ純粋関数（テスト可能）。
 * スコアリング哲学: このアプリの研究タスクは高度な推論不要 → コスト最小化優先。
 *   flash +20 / 非preview +10 / lite +5 / バージョン -= major*3+minor（低バージョン優先）
 * @param {string[]} shortNames - "models/"プレフィックスなしのモデル名配列
 * @returns {string}
 */
export function _selectFromCandidates(shortNames) {
  const scored = shortNames.map(name => {
    let score = 0;
    if (name.includes("flash"))    score += 20;
    if (!name.includes("preview")) score += 10;
    if (name.includes("lite"))     score +=  5;
    const ver = name.match(/gemini-(\d+)\.(\d+)/);
    if (ver) score -= parseInt(ver[1]) * 3 + parseInt(ver[2]);
    return { name, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.name ?? FALLBACK_TEXT_MODEL;
}

export async function selectBestModel(apiKey, kv = null, webhookUrl = null) {
  const now = Date.now();
  if (_modelCache.name && now < _modelCache.expiry) {
    return _modelCache.name;
  }

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`,
      { signal: AbortSignal.timeout(10_000) }
    );
    const resText = await res.text();
    let data;
    try { data = JSON.parse(resText); } catch {
      throw new Error(`[model-select] 非JSONレスポンス: status=${res.status} body=${resText.slice(0, 120)}`);
    }

    if (!res.ok) {
      throw new Error(`[model-select] Discovery失敗: status=${res.status} body=${resText.slice(0, 120)}`);
    }

    const shortNames = (data.models ?? [])
      .filter(m => (m.supportedGenerationMethods ?? []).includes("generateContent"))
      .filter(m => m.name.includes("gemini"))
      .filter(m => !m.name.includes("embedding") && !m.name.includes("aqa"))
      // -exp 単体モデルは無料枠クォータが0のため除外（-exp-image-generation は別途扱う）
      .filter(m => !/models\/.*-exp$/.test(m.name))
      .map(m => m.name.replace("models/", ""));

    if (shortNames.length === 0) {
      throw new Error(`[model-select] generateContent対応の候補が0件: status=${res.status} body=${resText.slice(0, 120)}`);
    }

    const selected = _selectFromCandidates(shortNames);

    console.log("[model-select] selected:", selected,
      "| top candidates:", shortNames
        .map(n => {
          let s = 0;
          if (n.includes("flash"))    s += 20;
          if (!n.includes("preview")) s += 10;
          if (n.includes("lite"))     s +=  5;
          const v = n.match(/gemini-(\d+)\.(\d+)/);
          if (v) s -= parseInt(v[1]) * 3 + parseInt(v[2]);
          return { n, s };
        })
        .sort((a, b) => b.s - a.s)
        .slice(0, 3)
        .map(x => `${x.n}(${x.s})`)
        .join(", "));

    // KV記憶：前回と異なればDiscordに通知してKVを更新
    if (kv) {
      try {
        const remembered = await kv.get(TEXT_MODEL_KV_KEY);
        if (remembered && remembered !== selected) {
          await notifyDiscord(
            webhookUrl,
            `テキストモデルを切替: ${remembered} → ${selected}`,
            "🔄"
          );
          console.log(`[model-select] 切替通知: ${remembered} → ${selected}`);
        }
        if (selected !== remembered) {
          await kv.put(TEXT_MODEL_KV_KEY, selected);
        }
      } catch (e) {
        console.warn("[model-select] KV操作失敗:", e.message);
      }
    }

    _modelCache = { name: selected, expiry: now + 60 * 60 * 1000 };
    return selected;
  } catch (e) {
    console.warn("[model-select] fallback due to:", e.message);
    return (await _lastKnownTextModel(kv)) ?? FALLBACK_TEXT_MODEL;
  }
}

async function _lastKnownTextModel(kv) {
  if (kv) {
    try {
      const remembered = await kv.get(TEXT_MODEL_KV_KEY);
      if (remembered) return remembered;
    } catch (e) {
      console.warn("[model-select] KV読み取り失敗:", e.message);
    }
  }
  return _modelCache.name;
}

// ---------------------------------------------------------------------------
// Gemini APIトークン使用量のKV日次集計
// ---------------------------------------------------------------------------
export async function incrementUsageKv(kv, kind, tokens, model, resolvedModel = null) {
  if (!kv || tokens <= 0) return;
  const today = new Date().toISOString().slice(0, 10); // UTC YYYY-MM-DD
  const key   = `usage:${today}`;
  try {
    const raw    = await kv.get(key);
    const stored = raw ? JSON.parse(raw) : {};
    if (kind === "text") {
      stored.textCalls  = (stored.textCalls  ?? 0) + 1;
      stored.textTokens = (stored.textTokens ?? 0) + tokens;
      stored.textModel  = model;
      if (resolvedModel) stored.textModelResolved = resolvedModel;
    } else {
      stored.imageCalls  = (stored.imageCalls  ?? 0) + 1;
      stored.imageTokens = (stored.imageTokens ?? 0) + tokens;
      stored.imageModel  = model;
      if (resolvedModel) stored.imageModelResolved = resolvedModel;
    }
    await kv.put(key, JSON.stringify(stored), { expirationTtl: 32 * 24 * 60 * 60 });
  } catch (e) {
    console.warn("[usage] KV集計失敗:", e.message);
  }
}

// Bug#32: CPU時間のステップ別日次集計（/usage・incrementUsageKv()と同じパターン）。
// アプリケーションコードから直接呼ばれることは想定しておらず、常にrecordCpuCheckpoint()
// 経由で呼ばれる。KV書き込みは1日1,000回までのため、既存のレート制限で呼び出し回数が
// 有界な経路（research/generate/suzuri-create・Cron）のみrecordCpuCheckpoint()にkvを渡す。
// レート制限のない高頻度経路（/image/:id等）はkvを省略し、このnullガードで安全に何もしない
export async function incrementCpuTimeKv(kv, step, ms) {
  if (!kv) return;
  const today = new Date().toISOString().slice(0, 10); // UTC YYYY-MM-DD
  const key   = `cpu-time:${today}`;
  try {
    const raw    = await kv.get(key);
    const stored = raw ? JSON.parse(raw) : {};
    const s = stored[step] ?? { calls: 0, totalMs: 0, maxMs: 0 };
    s.calls++;
    s.totalMs += ms;
    s.maxMs = Math.max(s.maxMs, ms);
    stored[step] = s;
    await kv.put(key, JSON.stringify(stored), { expirationTtl: 32 * 24 * 60 * 60 });
  } catch (e) {
    console.warn("[cpu] KV集計失敗:", e.message);
  }
}

// Bug#32: CPU時間チェックポイントの共通ヘルパー。console.logは常に行い、
// incrementCpuTimeKv()は無条件で呼ぶ（kv未指定時はincrementCpuTimeKv()自身の
// nullガードで安全に何もしないため、ここで`if (kv)`のような分岐を重ねない）。
// レート制限のない高頻度経路ではkvを省略してconsole.logのみに留める
export async function recordCpuCheckpoint(step, ms, kv = null) {
  console.log(`[cpu] ${step}: ${ms.toFixed(1)}ms`);
  await incrementCpuTimeKv(kv, step, ms);
}

// Bug#32追加調査: KV書き込みPromiseを「ctxがあればctx.waitUntil()で背景化・なければawait」する
// 共通ヘルパー。handleResearch()/handleGenerate()/_recordBackTextureDecodeCpu()/runBot()の
// shrinkImage計測の4箇所で重複していたパターンを集約した。
// ctxが渡された場合はKV書き込みの完了を待たずに呼び出し元へ制御を返す（クリティカルパスから
// 分離）。ctxが渡されない場合（テスト等）は従来通りKV書き込み完了までawaitする後方互換動作
export async function _deferOrAwait(promise, ctx) {
  if (ctx) {
    ctx.waitUntil(promise);
  } else {
    await promise;
  }
}

// Bug#32追加調査: /suzuri-createハンドラーのsuzuriCreate-backTextureDecode計測も
// recordCpuCheckpoint()のKV書き込みがawaitでクリティカルパスをブロックしていたため、
// handleResearch()/handleGenerate()と同じパターンを適用。
// fetch()ハンドラー内にインラインで書かれておりexportされた関数がなかったため、
// _pollFalAndGetTexture()と同じ「依存関数を引数で受け取る」パターンでテスト可能な形に切り出した
export async function _recordBackTextureDecodeCpu(cpuMs, env, ctx = null) {
  await _deferOrAwait(recordCpuCheckpoint("suzuriCreate-backTextureDecode", cpuMs, env.RATE_KV), ctx);
}

// 生成後の余白自動トリミング（計測フェーズ・2026-08追加）のCPU計測。
// 上記_recordBackTextureDecodeCpu()と同じパターン。
export async function _recordAutoCropCpu(cpuMs, env, ctx = null) {
  await _deferOrAwait(recordCpuCheckpoint("generate-autoCrop", cpuMs, env.RATE_KV), ctx);
}

// ---------------------------------------------------------------------------
// CORS ヘッダー生成
// ---------------------------------------------------------------------------
function makeCorsHeaders(origin, allowedOrigin) {
  const isLocal =
    origin.startsWith("http://localhost") ||
    origin.startsWith("http://127.0.0.1");
  const isAllowed = !allowedOrigin || origin === allowedOrigin || isLocal;

  return {
    "Access-Control-Allow-Origin": isAllowed ? origin : (allowedOrigin || "*"),
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Bypass-Token",
    "Access-Control-Max-Age": "86400",
  };
}

// ---------------------------------------------------------------------------
// XML特殊文字エスケープ（RSS生成用）
// ---------------------------------------------------------------------------
function escapeXml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// JST日付文字列（YYYY-MM-DD）を返す
function toJSTDateStringWorker(date) {
  const jst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10);
}

// dateStr（JST基準のYYYY-MM-DD）が月末日かどうかを判定する（純粋関数）
export function isLastDayOfMonthJST(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const nextDay = new Date(Date.UTC(y, m - 1, d + 1));
  return nextDay.getUTCMonth() !== m - 1;
}

// Bug#40: scheduled()のBot Cron分岐（本番投稿）に入ってよいevent.cron値かどうかを
// 判定する純粋関数。"0 22 * * 1-5"との厳密一致のみを許可する（空白混入・大文字小文字等は
// 意図的に許容しない）。ダッシュボードの手動Scheduled送信で渡りうる未知の値・空文字・
// undefined/nullをすべて弾く多層防御として使う（本命の対策はPOST /bot/manual-runへの統一）
export function _isBotCronEvent(cron) {
  return cron === "0 22 * * 1-5";
}

// 期限切れR2/SUZURIエントリのクリーンアップ（2026-09・"0 16 * * *"へ移設。詳細はarchitecture.md
// 「期限切れR2/SUZURIエントリのクリーンアップ」参照）。当初はBot Cron（"0 22 * * 1-5"）の一部
// だったが、削除件数が多い日（実測141件）はサブリクエストを大量消費し、直後に開始する
// runBot()のgenerate()（Gemini+Pollinations計5本の同時fetch）と同一event・同一サブリクエスト
// 予算を共有していたためBot投稿失敗の一因になった。deps引数はテスト用
// （_pollFalAndGetTexture()・_updateMetaOrRollback()と同じ「依存関数を引数で受け取る」パターン）
export async function cleanupExpiredEntries(env, deps = {}) {
  const {
    listExpiredIdsFn      = listExpiredIds,
    getMetaFromR2Fn        = getMetaFromR2,
    deleteSuzuriMaterialFn = deleteSuzuriMaterial,
    deleteFromR2Fn          = deleteFromR2,
    cleanupOrphanBackTextureMaterialsFn = cleanupOrphanBackTextureMaterials,
  } = deps;
  if (!env.IMAGE_BUCKET) return;
  try {
    const expiredIds = await listExpiredIdsFn(env.IMAGE_BUCKET);
    for (const id of expiredIds) {
      if (env.SUZURI_API_KEY) {
        const meta = await getMetaFromR2Fn(env.IMAGE_BUCKET, id);
        for (const materialId of collectMaterialIds(meta)) {
          try {
            await deleteSuzuriMaterialFn(materialId, env);
            console.log(`[cleanup] SUZURI material=${materialId} 削除完了`);
          } catch (e) {
            console.warn(`[cleanup] SUZURI material=${materialId} 削除失敗: ${e.message}`);
          }
        }
      }
      await deleteFromR2Fn(env.IMAGE_BUCKET, id);
      console.log(`[cleanup] R2 id=${id} 削除完了`);
    }
    if (expiredIds.length > 0) {
      console.log(`[cleanup] ${expiredIds.length}件削除完了`);
    }
  } catch (e) {
    console.error(`[cleanup] エラー: ${e.message}`);
  }
  // R2側の失敗とは独立して実行する（関数内で例外を握りつぶす）
  await cleanupOrphanBackTextureMaterialsFn(env);
}

// Tシャツ背面画像のSUZURIマテリアル（sub_materialsが自動作成し、materialIdsに記録されない）を
// 素材一覧から探して削除する（Bug#42。詳細はarchitecture.md「Tシャツ背面画像マテリアルの一括削除」参照）。
// サブリクエスト予算（Bug#41）を考慮し、一覧取得はmaxPagesページ・削除はmaxDeletes件までに制限する
export async function cleanupOrphanBackTextureMaterials(env, deps = {}) {
  const {
    listSuzuriMaterialsFn  = listSuzuriMaterials,
    deleteSuzuriMaterialFn = deleteSuzuriMaterial,
    isOrphanFn             = isOrphanBackTextureMaterial,
    nowMs                  = Date.now(),
    maxPages               = 2,
    maxDeletes             = 10,
  } = deps;
  if (!env.SUZURI_API_KEY) return { deleted: 0 };
  const PAGE_SIZE = 50;
  let scanned = 0;
  let deleted = 0;
  try {
    const targets = [];
    for (let page = 0; page < maxPages; page++) {
      const materials = await listSuzuriMaterialsFn(env, page * PAGE_SIZE, PAGE_SIZE);
      scanned += materials.length;
      targets.push(...materials.filter(m => isOrphanFn(m, nowMs)));
      if (materials.length < PAGE_SIZE) break;
    }
    for (const mat of targets.slice(0, maxDeletes)) {
      try {
        await deleteSuzuriMaterialFn(mat.id, env);
        deleted++;
      } catch (e) {
        console.warn(`[cleanup-backtexture] material=${mat.id} 削除失敗: ${e.message}`);
      }
    }
    console.log(`[cleanup-backtexture] 一覧${scanned}件中 対象${targets.length}件 削除${deleted}件`);
  } catch (e) {
    console.warn(`[cleanup-backtexture] エラー: ${e.message}`);
  }
  return { deleted };
}

// ---------------------------------------------------------------------------
// 事前リサーチプール ― SEASONAL_FLOWERS / getSeasonalFlower / filterAndDedupePool
// ---------------------------------------------------------------------------

// visual: その季節要素の実際の見た目をASCII英語で記述したvisualHint用フィールド。
// 苔・紅葉・銀杏・千両は花を咲かせない（または花が主役でない）ため flowers/petals を含めない
// （Bug#25: 全件共通の "flowers, ... soft petals, ..." テンプレートが季節と矛盾する画像の原因だった）
// style: Gemini画像生成のStyle指示用の季節カラー（ASCII英語）。
// 旧"light pink and beige tones"固定文言が年間を通じて桜を連想させていた問題の修正
// （Bug#26: テーマ・visualHintに花の言及がない日でもGeminiが桜の花びらを装飾として補完していた）
// kana: 花の名前のruby HTML（Bug#31・季節補充フォールバックのthemeKana/descriptionKana組み立て用）
// en: 花の英語名（Bug#31・季節補充フォールバックのthemeEn/descriptionEn組み立て用）
const SEASONAL_FLOWERS = [
  { startMd: "01-01", endMd: "01-15", name: "寒椿",   visual: "winter camellia blossoms, deep red petals, snow-dusted garden", style: "deep red and white tones, crisp winter clarity", kana: "<ruby>寒椿<rt>かんつばき</rt></ruby>", en: "Winter Camellia" },
  { startMd: "01-16", endMd: "01-31", name: "水仙",   visual: "narcissus flowers, white and yellow blooms, winter garden", style: "soft white and pale yellow tones, clean winter brightness", kana: "<ruby>水仙<rt>すいせん</rt></ruby>", en: "Narcissus" },
  { startMd: "02-01", endMd: "02-14", name: "蝋梅",   visual: "wintersweet blossoms, pale yellow flowers, bare winter branches", style: "pale yellow and warm brown tones, quiet winter calm", kana: "<ruby>蝋梅<rt>ろうばい</rt></ruby>", en: "Wintersweet" },
  { startMd: "02-15", endMd: "02-28", name: "梅",     visual: "plum blossoms, pink and white flowers, early spring branches", style: "soft pink and white tones, early spring freshness", kana: "<ruby>梅<rt>うめ</rt></ruby>", en: "Plum Blossom" },
  { startMd: "03-01", endMd: "03-15", name: "菜の花", visual: "rapeseed flowers, bright yellow blooms, spring countryside field", style: "warm yellow and soft green tones, spring countryside light", kana: "<ruby>菜<rt>な</rt></ruby>の<ruby>花<rt>はな</rt></ruby>", en: "Rapeseed Blossom" },
  { startMd: "03-16", endMd: "03-31", name: "彼岸桜", visual: "higan cherry blossoms, soft pink petals, drifting spring breeze", style: "soft pink and pale blue tones, gentle spring breeze", kana: "<ruby>彼岸桜<rt>ひがんざくら</rt></ruby>", en: "Higan Cherry Blossom" },
  { startMd: "04-01", endMd: "04-15", name: "染井吉野", visual: "cherry blossoms, pink petals falling, Japanese garden breeze", style: "soft pink and pale blue tones, gentle spring breeze", kana: "<ruby>染井吉野<rt>そめいよしの</rt></ruby>", en: "Somei Yoshino Cherry Blossom" },
  { startMd: "04-16", endMd: "04-30", name: "藤",     visual: "wisteria flowers, hanging purple clusters, trellis garden", style: "soft purple and lavender tones, late spring elegance", kana: "<ruby>藤<rt>ふじ</rt></ruby>", en: "Wisteria" },
  { startMd: "05-01", endMd: "05-15", name: "杜若",   visual: "iris flowers, purple blooms, pond-side garden", style: "purple and fresh green tones, early summer calm", kana: "<ruby>杜若<rt>かきつばた</rt></ruby>", en: "Iris" },
  { startMd: "05-16", endMd: "05-31", name: "皐月",   visual: "satsuki azalea blossoms, vivid pink flowers, garden hedge", style: "vivid pink and fresh green tones, early summer brightness", kana: "<ruby>皐月<rt>さつき</rt></ruby>", en: "Satsuki Azalea" },
  { startMd: "06-01", endMd: "06-15", name: "紫陽花", visual: "hydrangea flowers, blue and purple blooms, rainy season garden", style: "blue, purple and soft gray tones, rainy season mood", kana: "<ruby>紫陽花<rt>あじさい</rt></ruby>", en: "Hydrangea" },
  { startMd: "06-16", endMd: "06-30", name: "苔",     visual: "lush green moss, mossy stones, quiet shaded garden", style: "muted green and soft gray tones, quiet shaded calm", kana: "<ruby>苔<rt>こけ</rt></ruby>", en: "Moss" },
  { startMd: "07-01", endMd: "07-15", name: "蓮",     visual: "lotus flowers, pink blooms, pond with green leaves", style: "soft pink and deep green tones, tranquil summer calm", kana: "<ruby>蓮<rt>はす</rt></ruby>", en: "Lotus" },
  { startMd: "07-16", endMd: "07-31", name: "桔梗",   visual: "balloon flowers, purple star-shaped blooms, summer garden", style: "purple and deep green tones, summer garden depth", kana: "<ruby>桔梗<rt>ききょう</rt></ruby>", en: "Balloon Flower" },
  { startMd: "08-01", endMd: "08-15", name: "向日葵", visual: "sunflowers, bright yellow blooms, summer field", style: "vivid yellow and deep blue tones, bright summer energy", kana: "<ruby>向日葵<rt>ひまわり</rt></ruby>", en: "Sunflower" },
  { startMd: "08-16", endMd: "08-31", name: "百日紅", visual: "crape myrtle blossoms, vivid pink flowers, late summer garden", style: "vivid pink and deep green tones, late summer vibrance", kana: "<ruby>百日紅<rt>さるすべり</rt></ruby>", en: "Crape Myrtle" },
  { startMd: "09-01", endMd: "09-15", name: "萩",     visual: "bush clover flowers, small purple-pink blooms, autumn garden", style: "soft purple-pink and beige tones, early autumn warmth", kana: "<ruby>萩<rt>はぎ</rt></ruby>", en: "Bush Clover" },
  { startMd: "09-16", endMd: "09-30", name: "彼岸花", visual: "red spider lilies, vivid red blooms, autumn rice field", style: "vivid red and deep green tones, autumn field accent", kana: "<ruby>彼岸花<rt>ひがんばな</rt></ruby>", en: "Red Spider Lily" },
  { startMd: "10-01", endMd: "10-15", name: "秋桜",   visual: "cosmos flowers, pink and white blooms, autumn breeze field", style: "soft pink and pale blue tones, autumn breeze softness", kana: "<ruby>秋桜<rt>こすもす</rt></ruby>", en: "Cosmos" },
  { startMd: "10-16", endMd: "10-31", name: "金木犀", visual: "fragrant olive blossoms, tiny orange flowers, sweet autumn scent", style: "warm orange and beige tones, sweet autumn glow", kana: "<ruby>金木犀<rt>きんもくせい</rt></ruby>", en: "Fragrant Olive" },
  { startMd: "11-01", endMd: "11-15", name: "菊",     visual: "chrysanthemum flowers, layered autumn blooms, garden display", style: "warm amber and deep red tones, autumn garden richness", kana: "<ruby>菊<rt>きく</rt></ruby>", en: "Chrysanthemum" },
  { startMd: "11-16", endMd: "11-30", name: "紅葉",   visual: "autumn maple leaves, red and gold foliage, falling leaves", style: "warm red and golden tones, autumn foliage glow", kana: "<ruby>紅葉<rt>もみじ</rt></ruby>", en: "Autumn Maple Leaves" },
  { startMd: "12-01", endMd: "12-15", name: "銀杏",   visual: "ginkgo leaves, golden fan-shaped foliage, tree-lined avenue", style: "golden yellow and brown tones, late autumn warmth", kana: "<ruby>銀杏<rt>いちょう</rt></ruby>", en: "Ginkgo" },
  { startMd: "12-16", endMd: "12-31", name: "千両",   visual: "nandina red berries, glossy green leaves, winter garden", style: "deep red and glossy green tones, winter garden accent", kana: "<ruby>千両<rt>せんりょう</rt></ruby>", en: "Nandina" },
];

/** 日付文字列（YYYY-MM-DD）から季節の花名を返す */
export function getSeasonalFlower(dateStr) {
  const md = dateStr.slice(5); // "YYYY-MM-DD" → "MM-DD"
  return SEASONAL_FLOWERS.find(e => md >= e.startMd && md <= e.endMd)?.name ?? "梅";
}

/** 日付文字列（YYYY-MM-DD）から季節要素の実際の見た目（visualHint用ASCII記述）を返す */
export function getSeasonalFlowerVisual(dateStr) {
  const md = dateStr.slice(5);
  return SEASONAL_FLOWERS.find(e => md >= e.startMd && md <= e.endMd)?.visual
    ?? "plum blossoms, pink and white flowers, early spring branches";
}

/** 日付文字列（YYYY-MM-DD）からGeminiプロンプトStyle行用の季節カラー（ASCII記述）を返す */
export function getSeasonalStyleTone(dateStr) {
  const md = dateStr.slice(5);
  return SEASONAL_FLOWERS.find(e => md >= e.startMd && md <= e.endMd)?.style
    ?? "soft pink and white tones, early spring freshness";
}

/** 日付文字列（YYYY-MM-DD）から季節要素の英語名を返す（Bug#31: 季節補充フォールバックのthemeEn用） */
export function getSeasonalFlowerEn(dateStr) {
  const md = dateStr.slice(5);
  return SEASONAL_FLOWERS.find(e => md >= e.startMd && md <= e.endMd)?.en ?? "Plum Blossom";
}

/** 日付文字列（YYYY-MM-DD）から季節要素の名前のruby HTMLを返す（Bug#31: 季節補充フォールバックのthemeKana用） */
export function getSeasonalFlowerKana(dateStr) {
  const md = dateStr.slice(5);
  return SEASONAL_FLOWERS.find(e => md >= e.startMd && md <= e.endMd)?.kana ?? "<ruby>梅<rt>うめ</rt></ruby>";
}

/**
 * 季節補充フォールバック用に、直近のテーマと重ならない季節の花のエントリを返す（2026-10追加）。
 * 当日の窓の花（`${name}の季節`）が直近テーマに含まれていれば、前の窓→次の窓の順に隣の花へ切り替える。
 * 隣もすべて直近テーマなら当日の花を返す（補充自体は止めない）。窓は年初と年末で循環する。
 * @param {string} dateStr - "YYYY-MM-DD"
 * @param {Set<string>|null} [recentThemes]
 * @returns {{ name: string, en: string, kana: string, visual: string }}
 */
export function pickSeasonalFlowerEntry(dateStr, recentThemes = null) {
  const md = dateStr.slice(5);
  let idx = SEASONAL_FLOWERS.findIndex(e => md >= e.startMd && md <= e.endMd);
  if (idx < 0) idx = SEASONAL_FLOWERS.findIndex(e => e.name === "梅"); // getSeasonalFlower()と同じ既定
  const n = SEASONAL_FLOWERS.length;
  const candidates = [idx, (idx - 1 + n) % n, (idx + 1) % n].map(i => SEASONAL_FLOWERS[i]);
  const recent = recentThemes ?? new Set();
  return candidates.find(e => !recent.has(`${e.name}の季節`)) ?? candidates[0];
}

/**
 * handleResearch()の結果配列から none（検索証拠ゼロ）を除外し theme 重複を除去する。
 * google-search-fallback（webSearchQueriesあり）はGeminiが検索した証拠があるため保持する。
 * Gemini 2.5以降、groundingChunksが返らずwebSearchQueriesのみ返るケースが増加したため
 * 除外条件をgoogle-search-fallback→noneに緩和した（2026-05）。
 * @param {object[]} entries - handleResearch()の戻り値の配列
 * @returns {object[]}
 */
export function filterAndDedupePool(entries) {
  const valid = entries.filter(e => e.sourceUrlKind !== "none");
  const seen = new Set();
  return valid.filter(e => {
    if (seen.has(e.theme)) return false;
    seen.add(e.theme);
    return true;
  });
}

/** 季節の花（isSeasonalFallback: true）エントリが選ばれる確率 */
export const SEASONAL_FLOWER_SELECT_PROBABILITY = 0.10;

/**
 * プールから1件を確率制御付きでランダム選択する。
 * 通常エントリが存在する場合、季節の花は SEASONAL_FLOWER_SELECT_PROBABILITY（10%）の確率でのみ選ばれる。
 * 季節の花のみの場合は通常通りランダム選択する。
 *
 * @param {{ entries?: object[] }} pool - R2から取得したプールオブジェクト
 * @param {() => number} [rand=Math.random] - テスト用乱数関数
 * @param {Set<string>|null} [excludeThemes] - 除外するテーマ（直近の投稿のテーマ）
 * @returns {object|null}
 */
export function pickFromPool(pool, rand = Math.random, excludeThemes = null) {
  let entries  = pool.entries ?? [];
  // 直近のテーマを除外する（2026-10追加）。除外すると候補がゼロになる場合は除外せず全体から選ぶ
  // （同じテーマの繰り返しを許してでも、投稿を止めない）
  if (excludeThemes?.size > 0) {
    const filtered = entries.filter(e => !excludeThemes.has(e.theme));
    if (filtered.length > 0) entries = filtered;
  }
  const normal   = entries.filter(e => !e.isSeasonalFallback);
  const fallback = entries.filter(e => e.isSeasonalFallback);

  if (normal.length === 0) {
    return entries[Math.floor(rand() * entries.length)] ?? null;
  }
  if (fallback.length > 0 && rand() < SEASONAL_FLOWER_SELECT_PROBABILITY) {
    return fallback[Math.floor(rand() * fallback.length)];
  }
  return normal[Math.floor(rand() * normal.length)];
}

/**
 * 季節補充フォールバック専用のthemeHook/themeHookEn生成（2026-10追加）。
 * kana/en/visual/styleと異なり、固定文言だと同じ花が複数回選ばれた際に
 * 同じボケの繰り返しになるため、例外的にGemini呼び出しで生成する。
 * 失敗時（API障害・JSON解析失敗等）は{}を返し、呼び出し元を失敗させない。
 * themeHook欠落時は既存の安全網（buildPostText()/buildMastodonText()が
 * short指定でもfullにフォールバックする仕組み）に委ねるため、この関数自体に
 * 追加のリトライ・フォールバック文言は持たせない。
 */
export async function _generateFallbackThemeHook(theme, description, apiKey, env = null, ctx = null) {
  try {
    const model = await selectBestModel(apiKey, env?.RATE_KV, env?.DISCORD_WEBHOOK_URL);
    const prompt =
      `あなたは「にゃんバーサリー」という、猫のイラストで日本の記念日を紹介するSNSアカウントの中の人です。\n` +
      `以下のテーマについて、猫目線で呟くような、ウィットに富んだ一言をひとつ考えてください。\n\n` +
      `テーマ: ${theme}\n` +
      `説明: ${description}\n\n` +
      `条件:\n` +
      `- 説明文の内容をそのまま要約しない（事実説明ではなく問いかけ・つぶやき・ボケ寄りのトーン）\n` +
      `- 猫が話している/思っているていで書く（「〜かな？」「〜してみたい」等の口語）\n` +
      `- 日本語は20〜30文字程度、短く\n` +
      `- 絵文字は使わない\n` +
      `- 英語版（themeHookEn）も用意する。直訳ではなく英語として自然な短いフレーズにする\n\n` +
      `回答は以下のJSONのみ（マークダウン・説明文は不要）:\n` +
      `{"themeHook":"日本語の一言","themeHookEn":"English one-liner"}`;

    const res = await fetchWithRetry(
      `${GEMINI_BASE}/${model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.9 },
        }),
      }
    );
    const resText = await res.text();
    if (!res.ok) {
      console.warn(`[pool] themeHook生成失敗（fullにフォールバックされる）: status=${res.status}`);
      return {};
    }
    const data = JSON.parse(resText);
    const rawText = data.candidates?.[0]?.content?.parts?.find(p => p.text && !p.thought)?.text
      ?? data.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
    const parsed = JSON.parse(rawText.replace(/```json\s*|\s*```/g, "").trim());

    const totalTokens = data.usageMetadata?.totalTokenCount ?? 0;
    await _deferOrAwait(
      incrementUsageKv(env?.RATE_KV, "text", totalTokens, model, data.modelVersion ?? null),
      ctx
    );

    return {
      themeHook:   typeof parsed.themeHook   === "string" ? stripHtmlTags(parsed.themeHook)   : undefined,
      themeHookEn: typeof parsed.themeHookEn === "string" ? stripHtmlTags(parsed.themeHookEn) : undefined,
    };
  } catch (e) {
    console.warn(`[pool] themeHook生成失敗（fullにフォールバックされる）: ${e.message}`);
    return {};
  }
}

/**
 * 当日分のリサーチプールを生成してR2に保存し、Discord通知を送る。
 * Cron `0 15 * * *`（毎日0:00 JST）から呼ばれる。
 */
export async function generateResearchPool(env, ctx = null) {
  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey || !env.IMAGE_BUCKET) {
    console.log("[pool] スキップ: GEMINI_API_KEY または IMAGE_BUCKET 未設定");
    return;
  }

  const todayJst = toJSTDateStringWorker(new Date());
  const poolKey  = `research-pool/${todayJst}`;

  // 既存プールがあればスキップ（Cron重複発火対策）
  const existing = await env.IMAGE_BUCKET.get(`${poolKey}.json`);
  if (existing) {
    console.log(`[pool] ${todayJst} 既存プールあり・スキップ`);
    return;
  }

  // Geminiプロンプト用の日付文字列
  const [year, month, day] = todayJst.split("-").map(Number);
  const dateStr = `${year}年${month}月${day}日`;

  // 10件並列生成
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, () => handleResearch({ date: dateStr }, apiKey, env, ctx))
  );

  const raw          = results.filter(r => r.status === "fulfilled").map(r => r.value);
  const failedCount  = results.filter(r => r.status === "rejected").length;
  const noneCount    = raw.filter(e => e.sourceUrlKind === "none").length;
  const gsfCount     = raw.filter(e => e.sourceUrlKind === "google-search-fallback").length;
  let   entries      = filterAndDedupePool(raw);

  console.log(`[pool] 取得 ${raw.length}/10件（失敗 ${failedCount}件・none除外 ${noneCount}件・gsf保持 ${gsfCount}件）→ dedup後 ${entries.length}件`);

  // 3件未満なら季節の花で補充
  let supplemented = false;
  if (entries.length < 3) {
    // 直近のBot作品と同じ花が続かないよう、隣の窓の花に切り替える（getRecentThemes()は失敗しても空Set）
    const recentThemes = await getRecentThemes(env.IMAGE_BUCKET, todayJst);
    const flower      = pickSeasonalFlowerEntry(todayJst, recentThemes);
    const flowerName  = flower.name;
    const flowerEn    = flower.en;
    const flowerKana  = flower.kana;
    const fallbackTheme       = `${flowerName}の季節`;
    const fallbackDescription = `今の季節を彩る${flowerName}`;
    // themeHookのみ例外的にGemini呼び出しで生成する（kana/en/visual/styleは静的・Gemini呼び出しなし）。
    // 理由: 固定の一言だと同じ花が複数回選ばれた際に同じボケの繰り返しになり、
    // themeHook機能の核心的な品質基準（試行ごとに表現が変化すること）を満たせないため
    const fallbackHook = await _generateFallbackThemeHook(fallbackTheme, fallbackDescription, apiKey, env, ctx);
    entries = [...entries, {
      theme:              fallbackTheme,
      themeEn:            `${flowerEn} Season`,
      description:        fallbackDescription,
      descriptionEn:      `${flowerEn} is the highlight of this season.`,
      themeKana:          `${flowerKana}の<ruby>季節<rt>きせつ</rt></ruby>`,
      descriptionKana:    `<ruby>今<rt>いま</rt></ruby>の<ruby>季節<rt>きせつ</rt></ruby>を<ruby>彩<rt>いろど</rt></ruby>る${flowerKana}`,
      visualHint:         flower.visual,
      themeHook:          fallbackHook.themeHook,
      themeHookEn:        fallbackHook.themeHookEn,
      foodItem:           null,
      kanjiChar:          null,
      sourceUrl:          "",
      sourceUrlKind:      "seasonal-flower-fallback",
      isSeasonalFallback: true,
    }];
    supplemented = true;
    console.log(`[pool] 季節の花補充: ${flowerName}`);
  }

  await env.IMAGE_BUCKET.put(
    `${poolKey}.json`,
    JSON.stringify({ entries, generatedAt: new Date().toISOString(), date: todayJst }),
    { httpMetadata: { contentType: "application/json" } }
  );

  const themeList = entries.map((e, i) => `  [${i + 1}] ${e.theme}`).join("\n");
  const msg = [
    `✅ リサーチプール生成完了 ${todayJst}`,
    `📊 生成 ${raw.length}/10件 → none除外 ${noneCount}件・gsf保持 ${gsfCount}件 → 重複除去後 ${entries.length - (supplemented ? 1 : 0)}件${supplemented ? " → 季節補充1件追加" : ""}`,
    `📅 テーマ一覧:\n${themeList}`,
  ].join("\n");

  try {
    await notifyDiscord(env.DISCORD_WEBHOOK_URL, msg, "✅");
  } catch (e) {
    console.warn(`[pool] Discord通知失敗: ${e.message}`);
  }

  console.log(`[pool] ${todayJst} 完了 ${entries.length}件`);
}

// プレーンテキスト前提のフィールドからHTMLタグを除去する（Bug#30）
// <rt>（ふりがな）・<rp>（フォールバック括弧）は中身ごと除去し、残りのタグは
// 中身のテキストを残したままタグのみ除去する（<ruby>劇画<rt>げきが</rt></ruby> → 劇画）
function stripHtmlTags(str) {
  return str
    .replace(/<rt>[\s\S]*?<\/rt>/gi, "")
    .replace(/<rp>[\s\S]*?<\/rp>/gi, "")
    .replace(/<[^>]*>/g, "");
}

// ---------------------------------------------------------------------------
// /research  ― Gemini + Google Search で今日の記念日を調査
// ---------------------------------------------------------------------------
export async function handleResearch(body, apiKey, env = null, ctx = null) {
  const { date } = body;
  if (!date) throw new Error("date フィールドが必要です");

  const model = await selectBestModel(apiKey, env?.RATE_KV, env?.DISCORD_WEBHOOK_URL);

  const prompt =
    `今日は${date}です。この日の日本の記念日・季節の行事・季節の花を` +
    `Google検索で調べ、最も特徴的なものを1つ選んでください（速報ニュース・災害・事故・訃報は除く）。` +
    `回答は以下のJSONのみ（マークダウン・説明文は不要）:\n` +
    `{"theme":"記念日名","themeEn":"English name of this theme (5 words max, ASCII only)","description":"50文字以内の説明（日付・曜日は含めない）","descriptionEn":"English description in 50 chars or less (ASCII only, omit dates/weekdays)","themeKana":"themeをHTML ruby形式でふりがな付きに変換（例: <ruby>大仏<rt>だいぶつ</rt></ruby>の<ruby>日<rt>ひ</rt></ruby>）。ひらがなのみ・カタカナ・英数字はrubyなしそのまま","descriptionKana":"descriptionをHTML ruby形式でふりがな付きに変換。漢字のみrubyを付ける","visualHint":"このテーマをかわいい猫のイラストで表現するとき使えるASCII英語キーワード5〜8語。テーマの象徴となる動物・物・人物を先頭1〜2語に必ず含め、続いて背景・小物・雰囲気を続ける。先頭の名詞はテーマそのものの実際の姿で表現し、テーマを猫や他の動物に擬人化しない（例: 象の日→large friendly elephant, Kyoto imperial garden, pine trees, stone lanterns。草の日のような植物テーマではgreen catのような猫化はせずgrass fieldのようにそのまま表現する）","foodItem":"その記念日の主な行為・目的が食べることである場合のみ食材・料理名をASCII英語で1〜3語。農業・収穫・行事の象徴として食材が登場するだけの場合はnull。そうでなければnull","kanjiChar":"このテーマを象徴する漢字一字（常用漢字・旧字体不可）。具体的な漢字が思い浮かばない場合はnull","themeHook":"テーマに絡めた猫目線のウィットに富んだ一言。事実説明ではなく問いかけ・つぶやき・ボケ調（例: 「〜かな？」「〜してみたい」）。20〜30文字程度、絵文字は使わない","themeHookEn":"themeHookの英語版。直訳ではなく英語として自然な短いフレーズにする（ASCII only）","sourceUrl":"参照した実際のURL"}`;

  const res = await fetchWithRetry(
    `${GEMINI_BASE}/${model}:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }],
        generationConfig: { temperature: 0.2 },
      }),
    }
  );

  const resText = await res.text();
  // Bug#32: ここから先はfetchを含まない同期処理のみのためCPU時間の近似値になる。
  // fetchWithRetry()自体（ネットワーク待ち）は意図的に含めない
  const tCpuStart = performance.now();
  if (!res.ok) {
    let msg;
    try { msg = JSON.parse(resText).error?.message; } catch { msg = resText.slice(0, 120); }
    throw new Error(`Gemini API エラー (${res.status}): ${msg ?? ""}`);
  }
  let data;
  try { data = JSON.parse(resText); } catch {
    throw new Error(`Gemini レスポンス解析エラー: ${resText.slice(0, 120)}`);
  }

  const rawText =
    data.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
  const groundingChunks =
    data.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];

  let result;
  try {
    const cleaned = rawText.replace(/```json\s*|\s*```/g, "").trim();
    const match = cleaned.match(/\{[\s\S]*?\}/);
    result = JSON.parse(match ? match[0] : cleaned);
  } catch {
    result = {
      theme: "記念日",
      description: rawText.slice(0, 50),
      sourceUrl: "",
    };
  }

  // Bug#30: Geminiがtheme等のプレーンテキストフィールドにthemeKana用のruby HTMLを
  // 誤って混入させることがあるため除去する。themeKana/descriptionKanaはruby HTMLが
  // 仕様上必要なため対象外。
  for (const field of ["theme", "description", "themeEn", "descriptionEn", "themeHook", "themeHookEn"]) {
    if (typeof result[field] === "string") result[field] = stripHtmlTags(result[field]);
  }

  const queries =
    data.candidates?.[0]?.groundingMetadata?.webSearchQueries ?? [];

  // JSON内のsourceUrlがvertexaisearchリダイレクトの場合は除去してフォールバックへ
  if (result.sourceUrl?.includes("vertexaisearch.cloud.google.com")) {
    result.sourceUrl = "";
  }

  // sourceUrlKind を確定する
  // 優先順: json > grounding > vertexaisearch-skipped > google-search-fallback > none
  // vertexaisearch-skipped はグラウンディングが存在する（URLが非表示なだけ）ので
  // google-search-fallback とは区別し、プールフィルタを通過させる。
  const groundingUri = groundingChunks[0]?.web?.uri ?? "";
  let sourceUrlKind;

  if (result.sourceUrl) {
    sourceUrlKind = "json";
  } else if (groundingUri && !groundingUri.includes("vertexaisearch.cloud.google.com")) {
    result.sourceUrl = groundingUri;
    sourceUrlKind = "grounding";
  } else if (groundingUri) {
    // vertexaisearch URL → グラウンディングあり・URL非表示。Googleサーチで代替
    sourceUrlKind = "vertexaisearch-skipped";
    if (queries.length > 0) {
      result.sourceUrl = `https://www.google.com/search?q=${encodeURIComponent(queries[0])}`;
    }
  } else if (queries.length > 0) {
    // グラウンディングなし → google-search-fallback（プールフィルタで除外対象）
    result.sourceUrl = `https://www.google.com/search?q=${encodeURIComponent(queries[0])}`;
    sourceUrlKind = "google-search-fallback";
  } else {
    sourceUrlKind = "none";
  }

  result.kanjiChar = normalizeKanjiChar(result.kanjiChar);
  result.sourceUrlKind = sourceUrlKind;

  const totalTokens = data.usageMetadata?.totalTokenCount ?? 0;
  console.log(
    `[research] model=${model}` +
    ` theme="${result.theme}"` +
    ` descLen=${result.description?.length ?? 0}` +
    ` kanjiChar=${result.kanjiChar}` +
    ` sourceUrlKind=${sourceUrlKind}` +
    ` sourceUrl=${result.sourceUrl ? result.sourceUrl.slice(0, 80) : "(none)"}` +
    ` tokens=${totalTokens}`
  );

  // Bug#32追加調査: 計測をKV呼び出しより前に確定させる（incrementUsageKv()のKV往復を
  // 計測区間に含めない）。両方のPromiseを先に生成してから_deferOrAwait()に渡すことで、
  // ctxなし（await）の場合でも2つのKV書き込みが直列ではなく並行に走る
  const cpuMs = performance.now() - tCpuStart;
  const usagePromise = incrementUsageKv(env?.RATE_KV, "text", totalTokens, model, data.modelVersion ?? null);
  const cpuPromise = recordCpuCheckpoint("research", cpuMs, env?.RATE_KV);
  await _deferOrAwait(usagePromise, ctx);
  await _deferOrAwait(cpuPromise, ctx);

  return result;
}

// ---------------------------------------------------------------------------
// 画像生成モデルを動的に選択
// ---------------------------------------------------------------------------
// 画像生成 Gemini モデルの既知候補リスト（優先度順）。
// 配列自体は静的・人手メンテナンス（Discovery API 呼び出しは tryGemini() の
// レイテンシ増加の原因になるため使用しない）。配列内のどのモデルが現在有効かは
// _resolveImageModel() が RATE_KV に記憶し、実行時の試行順は記憶値が優先される。
// 候補が全滅した場合は配列に新しいモデルを追記する。
// 確認先: https://ai.google.dev/gemini-api/docs/models
const KNOWN_IMAGE_CANDIDATES = [
  "gemini-2.5-flash-image",              // 2026-03 現在の stable（メイン）
  "gemini-2.0-flash-exp",                // フォールバック
  "gemini-2.0-flash-preview-image-generation",  // 廃止済みの可能性あり
];

// RATE_KV内のキー。画像生成で現在有効なモデル名を記憶する（TTLなし）
const IMAGE_MODEL_KV_KEY = "image-model:active";

// 画像生成モデルの記憶・自動フォールバック（2026-06追加）
// candidates を順に callModel(model) で試行する。callModel が err.cascade=true を
// 投げた場合のみ次の候補へ進む（404等のモデル廃止のみが対象。429クォータ超過・
// 画像パートなし等は呼び出し側で即throwし、ここまで伝播しない）。
// 成功したモデルが remembered と異なれば KV を更新する（候補リストとの整合を保つ）。
// modelSwitch は「今回の試行で実際にカスケードが発生したか」（成功モデルが
// order[0]と異なるか）で判定する。KVが空の状態で先頭候補が失敗した場合も
// 正しくカスケード発生として通知される。
export async function _resolveImageModel(kv, candidates, callModel) {
  const remembered = kv ? await kv.get(IMAGE_MODEL_KV_KEY) : null;
  const order = remembered && candidates.includes(remembered)
    ? [remembered, ...candidates.filter((m) => m !== remembered)]
    : candidates;

  let lastError;
  for (const model of order) {
    try {
      const result = await callModel(model);
      if (kv && model !== remembered) await kv.put(IMAGE_MODEL_KV_KEY, model);
      const modelSwitch = model !== order[0] ? { from: order[0], to: model } : null;
      return { ...result, modelSwitch };
    } catch (e) {
      if (!e.cascade) throw e;
      lastError = e;
    }
  }
  const err = new Error(lastError?.message ?? "Gemini: 利用可能な画像モデルが見つかりませんでした");
  err.allExhausted = true;
  throw err;
}

// Bug#48: Gemini APIの前払いクレジット枯渇を示すエラー文かどうかを判定する純粋関数
export function isGeminiCreditDepleted(message) {
  return /prepayment credits are depleted/i.test(message ?? "");
}

const GEMINI_CREDIT_ALERT_KV_KEY = "gemini-credit-alert";
const GEMINI_CREDIT_ALERT_TTL_SEC = 3600;

// 枯渇の専用Discord通知。連続失敗で通知が溢れないよう、RATE_KVの抑制キーが
// ある間（1時間）は再通知しない。KV未バインド時は毎回通知する
export async function notifyGeminiCreditDepleted(env) {
  const kv = env?.RATE_KV;
  if (kv && await kv.get(GEMINI_CREDIT_ALERT_KV_KEY)) return;
  await notifyDiscord(
    env?.DISCORD_WEBHOOK_URL,
    "Gemini APIの前払いクレジットが枯渇しました。画像生成が止まっています（Pollinationsにフォールバック中）。\nGoogle AI Studio（https://ai.studio/projects）の請求ページで残高をチャージしてください。\n※この通知は1時間に1回までです",
    "💳"
  );
  if (kv) await kv.put(GEMINI_CREDIT_ALERT_KV_KEY, "1", { expirationTtl: GEMINI_CREDIT_ALERT_TTL_SEC });
}

// ---------------------------------------------------------------------------
// Pollinations.ai フォールバック（base64 画像を返す）
// ---------------------------------------------------------------------------
function arrayBufferToBase64(buffer) {
  let binary = "";
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

// ---------------------------------------------------------------------------
// 猫ペルソナ（重み付き確率でランダム選択）
// ---------------------------------------------------------------------------
const CAT_PERSONAS = [
  // Common (weight 60)
  { weight: 20, desc: "orange mackerel tabby with white chest, amber eyes" },
  { weight: 15, desc: "gray and black classic tabby, swirling coat pattern" },
  { weight: 10, desc: "black and white tuxedo cat" },
  { weight: 10, desc: "silver tabby with distinct striped markings" },
  { weight:  5, desc: "cream solid-colored cat with soft fluffy coat" },
  // Uncommon (weight 25)
  { weight: 10, desc: "tortoiseshell cat with brindled black and orange fur" },
  { weight:  8, desc: "gray Scottish Fold with folded ears and round face" },
  { weight:  7, desc: "white Ragdoll with blue eyes and fluffy long coat" },
  // Rare (weight 12)
  { weight:  7, desc: "calico cat with white, black, and orange tri-color patches" },
  { weight:  5, desc: "Bengal cat with leopard-like spotted rosette pattern" },
  // Ultra Rare (weight 3)
  { weight:  2, desc: "male tortoiseshell cat, extremely rare coloring" },
  { weight:  1, desc: "smoke-patterned Persian, pale undercoat with dark silver tips" },
  // Omakase: AIに外見を自由に決めさせる (weight 10)
  { weight: 10, desc: null },
];

export function pickPersona() {
  const total = CAT_PERSONAS.reduce((s, p) => s + p.weight, 0);
  let r = Math.random() * total;
  for (const p of CAT_PERSONAS) {
    r -= p.weight;
    if (r <= 0) return p.desc;
  }
  return CAT_PERSONAS[0].desc;
}

// ---------------------------------------------------------------------------
// 猫の性格（重み付き確率でランダム選択・毛柄とは独立）
// ---------------------------------------------------------------------------
// Finka(2017) リンカーン大学5タイプを参考に、本サービスのトーン（記念日・かわいい）に合わせ調整。
// 攻撃的・神経質・触られ嫌い・衝動的なタイプは除外。ツンデレはRare(3%)。
const CAT_PERSONALITIES = [
  { weight: 35, desc: "gazing warmly at the scene, sitting close to the theme setting, soft contented expression, as if savoring the moment" },
  { weight: 30, desc: "crouching in playful pounce position, alert bright eyes, paw reaching for theme item" },
  { weight: 25, desc: "leaning forward with wide curious eyes, carefully investigating the theme item" },
  { weight:  7, desc: "grooming itself serenely, self-contained and peaceful" },
  { weight:  7, desc: "curled up softly, head gently drooping in a cozy drowsy nap" },
  { weight:  3, desc: "sitting with back slightly turned, dignified aloof expression, secretly glancing back" },
  // Omakase: AIにポーズ・表情を自由に決めさせる (weight 10)
  { weight: 10, desc: null },
];

export function pickPersonality() {
  const total = CAT_PERSONALITIES.reduce((s, p) => s + p.weight, 0);
  let r = Math.random() * total;
  for (const p of CAT_PERSONALITIES) {
    r -= p.weight;
    if (r <= 0) return p.desc;
  }
  return CAT_PERSONALITIES[0].desc;
}

// ---------------------------------------------------------------------------
// 猫の感情の瞬間（重み付き確率でランダム選択・毛柄・性格とは独立）
// ---------------------------------------------------------------------------
// Florkiewicz & Scott(2023)の友好的表情カテゴリおよびスロウブリンク研究をベースに、
// 「キャラクターの感情が伝わることで視聴者の心が動く」ことを目的とした設計。
// personality が「気質・傾向」を表すのに対し、emotion は「その瞬間の感情状態」を表す。
const CAT_EMOTIONS = [
  { weight: 25, desc: "serene composed expression, dignified and self-possessed" },
  { weight: 25, desc: "eyes narrowed with intense focus, completely absorbed in play" },
  { weight: 20, desc: "eyes wide with surprise, ears pricked forward, caught off-guard" },
  { weight: 20, desc: "open-mouth play face, pure joyful delight" },
  { weight: 20, desc: "eyes peacefully closed, warm drowsy contentment, slow-blink expression" },
  // Omakase: AIに感情表現を自由に決めさせる (weight 10)
  { weight: 10, desc: null },
];

export function pickEmotion() {
  const total = CAT_EMOTIONS.reduce((s, p) => s + p.weight, 0);
  let r = Math.random() * total;
  for (const p of CAT_EMOTIONS) {
    r -= p.weight;
    if (r <= 0) return p.desc;
  }
  return CAT_EMOTIONS[0].desc;
}

// ---------------------------------------------------------------------------
// 猫のポーズ・画角（重み付き確率でランダム選択・毛柄・性格・感情とは独立・2026-10追加）
// ---------------------------------------------------------------------------
// 同じテーマ・同じ毛柄・性格の組み合わせだと構図が似通う問題（2026-10-20/21）への対策。
// 性格（CAT_PERSONALITIES）はポーズも含むが、このポーズ軸はプロンプトで優先させる。
// 題材と合わない場合は採用しない:
//   - コード側: 食べ物の動作（eatingAction）・壁紙（reserveCalendarSpace）ではpickPose()がnullを返す
//   - プロンプト側: 「テーマ・場面に自然に合う場合のみ適用」と明記し、判断はモデルに任せる
// needsProp: 小道具（容器・寝具等）が要るポーズ。重みを小さくし、Fluxに渡さない（pollinations: null）。
// 文字列はASCIIのみ（Pollinations APIのURL埋め込みで安全）。最後の要素（gemini: null）が「指定なし」。
export const CAT_POSES = [
  { weight: 8, needsProp: false, gemini: "relaxed lying on its back showing its fluffy belly, paws curled up, trusting expression", pollinations: "lying on back showing fluffy belly" },
  { weight: 8, needsProp: false, gemini: "sitting and looking up with an open mouth meowing, wide hopeful eyes", pollinations: "looking up meowing with open mouth" },
  { weight: 6, needsProp: false, gemini: "curled up in a tight round ball, sleeping peacefully", pollinations: "curled up in a round ball sleeping" },
  { weight: 6, needsProp: false, gemini: "licking a front paw and grooming itself", pollinations: "licking paw grooming" },
  { weight: 5, needsProp: false, gemini: "looking back over its shoulder at the viewer", pollinations: "looking back over shoulder" },
  { weight: 5, needsProp: false, gemini: "close-up portrait framing, face and upper body filling the frame", pollinations: "close-up portrait of face and upper body" },
  { weight: 5, needsProp: false, gemini: "peeking out playfully from behind the theme items", pollinations: "peeking out from behind" },
  { weight: 5, needsProp: false, gemini: "viewed from a slightly high angle, looking up at the viewer", pollinations: "high angle view looking up at viewer" },
  { weight: 4, needsProp: true,  gemini: "squeezing itself into a small cozy container that suits the scene, such as a cardboard box, a bucket, or a fishbowl", pollinations: null },
  { weight: 4, needsProp: true,  gemini: "kneading a soft blanket or cushion with its front paws, eyes half-closed", pollinations: null },
  { weight: 3, needsProp: true,  gemini: "rolling and rubbing its back on soft bedding, belly partly showing", pollinations: null },
  // 指定なし: 従来どおり性格のポーズのみ (weight 41)
  { weight: 41, needsProp: false, gemini: null, pollinations: null },
];

/**
 * ポーズを重み付きでランダムに選ぶ。指定なしの場合・題材と合わない場面ではnullを返す。
 * @param {{ eatingAction?: string|null, reserveCalendarSpace?: boolean }} [opts]
 * @param {() => number} [rand=Math.random] - テスト用乱数関数
 * @returns {{ weight: number, needsProp: boolean, gemini: string, pollinations: string|null }|null}
 */
export function pickPose({ eatingAction = null, reserveCalendarSpace = false } = {}, rand = Math.random) {
  // 食べ物の動作と競合する・壁紙は全身を収めて余白を確保する構図のためポーズ軸を使わない
  if (eatingAction || reserveCalendarSpace) return null;
  const total = CAT_POSES.reduce((s, p) => s + p.weight, 0);
  let r = rand() * total;
  for (const p of CAT_POSES) {
    r -= p.weight;
    if (r <= 0) return p.gemini ? p : null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 食べ物テーマの eating action（foodItem が指定された場合のみ 30% で追加）
// ---------------------------------------------------------------------------
const EATING_ACTION_PROBABILITY = 0.30;

const CAT_EATING_ACTIONS = [
  (food) => `holding a tiny ${food} with both paws, taking a delighted bite`,
  (food) => `nibbling on ${food}, eyes half-closed in bliss`,
  (food) => `licking ${food} with tongue out, whiskers twitching happily`,
  (food) => `sniffing ${food} curiously, nose twitching with interest`,
];

/**
 * foodItem から eating action 文字列を返す。
 * - null / 空文字 / 全角文字を含む場合は null を返す（Pollinations ASCII 制約）
 * - EATING_ACTION_PROBABILITY（30%）の確率でランダムな action を選択
 * @param {string|null} foodItem
 * @returns {string|null}
 */
// ---------------------------------------------------------------------------
// 漢字一字の正規化（Tシャツ背面印刷用）
// ---------------------------------------------------------------------------

/**
 * Gemini が返した kanjiChar を検証し、有効な漢字一字ならそのまま返す。
 * null / 無効 / 漢字以外の場合は "😺" を返す（印刷可能なフォールバック）。
 * @param {string|null|undefined} raw
 * @returns {string}
 */
export function normalizeKanjiChar(raw) {
  if (!raw || typeof raw !== "string") return "😺";
  const c = raw.trim();
  if (c.length === 1 && /[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF]/.test(c)) return c;
  return "😺";
}

export function pickEatingAction(foodItem) {
  if (!foodItem) return null;
  // 全角文字（非ASCII）を含む場合は除外（2重チェック: research プロンプトでも英語限定を指示）
  if (/[^\x20-\x7E]/.test(foodItem)) return null;
  if (Math.random() > EATING_ACTION_PROBABILITY) return null;
  const fn = CAT_EATING_ACTIONS[Math.floor(Math.random() * CAT_EATING_ACTIONS.length)];
  return fn(foodItem);
}

// ---------------------------------------------------------------------------
// ゲストキャラクター（10%確率で登場・メイン猫の感情を共有）
// ---------------------------------------------------------------------------
const GUEST_ANIMAL_PROBABILITY = 0.10;
const GUEST_TYPE_COUNT = 8; // 将来タイプを追加する場合はこの値とswitchを更新

// No.1 犬
const DOG_VARIANTS = [
  "golden retriever",
  "red shiba inu",
  "black-and-tan shiba inu",
  "cream shiba inu",
  "brindle French Bulldog",
  "pied French Bulldog",
];
const DOG_PERSONALITY = "friendly and energetic, approaching the cat with enthusiasm";

// No.2 ウサギ（品種×毛色を独立抽選）
const RABBIT_BREEDS = ["Netherland Dwarf rabbit", "Holland Lop rabbit", "Mini Rex rabbit"];
const RABBIT_COLORS = ["chestnut", "cream", "mixed"];
const RABBIT_PERSONALITY = "sitting neatly with ears alert, nose twitching with curiosity";

// No.3 パンダ
const PANDA_VARIANT = "giant panda cub";
const PANDA_PERSONALITY = "sitting peacefully nearby, watching the cat with calm gentle eyes, relaxed and unhurried";

// No.4 ペンギン
const PENGUIN_VARIANTS = ["emperor penguin chick", "little blue penguin"];
const PENGUIN_PERSONALITY = "waddling cheerfully with flippers out, sociable and bright-eyed";

// No.5 豚
const PIG_VARIANTS = ["pink miniature pig", "black and white spotted miniature pig"];
const PIG_PERSONALITY = "trotting over with snout twitching, cheerful and friendly";

// No.6 鶏（1/3の確率でひよこ、2/3で成鳥）
const CHICKEN_CHICK_PROBABILITY = 1 / 3;
const CHICKEN_ADULT_VARIANTS = ["fluffy white Silkie chicken", "colorful bantam rooster"];
const CHICKEN_ADULT_PERSONALITY = "pecking nearby and tilting head sideways with sharp curious eyes";
const CHICKEN_CHICK_VARIANT = "tiny fluffy yellow baby chick";
const CHICKEN_CHICK_PERSONALITY = "toddling unsteadily with tiny wings flapping, wide-eyed and curious";

// No.7 伴侶猫（独立選択の性格・毛柄は主人公との関係で決定）
const COMPANION_CAT_COAT_WEIGHTS = { similar: 60, contrast: 30, random: 10 }; // 合計100
const COMPANION_CAT_APPEARANCES = {
  similar:  "a companion cat with a matching coat to the main cat, sitting together as close friends",
  contrast: "a companion cat with contrasting markings, sharing the scene as a friendly pair",
  random:   "another cat with a distinct coat, joining the scene as a companion",
};
const COMPANION_CAT_PERSONALITIES = [
  "sitting calmly, sharing the scene with gentle companionship",
  "watching curiously with bright eyes, attentive and present",
  "relaxed and at ease, a quiet friendly presence",
];

// No.8 子猫（主人公の性格に保護者修飾を追加）
const KITTEN_PERSONALITY = "leaning forward with wide curious eyes, captivated by everything";
const KITTEN_GUARDIAN_MODIFIER = "calmly watching over the kitten nearby";

/**
 * ゲスト動物を選択する。
 * GUEST_ANIMAL_PROBABILITY（10%）の確率でゲストを返し、それ以外は null を返す。
 * rand はテスト用のランダム関数差し替え口（デフォルト Math.random）。
 * @param {string|null} mainPersona - メイン猫のペルソナ文字列（No.7/8の毛柄選択に使用）
 * @param {() => number} rand
 * @returns {{ appearance: string, personality: string, guardianModifier: string|null }|null}
 */
export function pickGuestAnimal(mainPersona, rand = Math.random) {
  if (rand() >= GUEST_ANIMAL_PROBABILITY) return null;

  const typeIndex = Math.floor(rand() * GUEST_TYPE_COUNT);
  switch (typeIndex) {
    case 0: { // 犬
      const v = DOG_VARIANTS[Math.floor(rand() * DOG_VARIANTS.length)];
      return { appearance: v, personality: DOG_PERSONALITY, guardianModifier: null, snsTag: "#dog", suzuriTag: "#犬" };
    }
    case 1: { // ウサギ（品種×毛色を独立抽選）
      const breed = RABBIT_BREEDS[Math.floor(rand() * RABBIT_BREEDS.length)];
      const color = RABBIT_COLORS[Math.floor(rand() * RABBIT_COLORS.length)];
      return { appearance: `${color} ${breed}`, personality: RABBIT_PERSONALITY, guardianModifier: null, snsTag: "#rabbit", suzuriTag: "#うさぎ" };
    }
    case 2: { // パンダ
      return { appearance: PANDA_VARIANT, personality: PANDA_PERSONALITY, guardianModifier: null, snsTag: "#panda", suzuriTag: "#パンダ" };
    }
    case 3: { // ペンギン
      const v = PENGUIN_VARIANTS[Math.floor(rand() * PENGUIN_VARIANTS.length)];
      return { appearance: v, personality: PENGUIN_PERSONALITY, guardianModifier: null, snsTag: "#penguin", suzuriTag: "#ペンギン" };
    }
    case 4: { // 豚
      const v = PIG_VARIANTS[Math.floor(rand() * PIG_VARIANTS.length)];
      return { appearance: v, personality: PIG_PERSONALITY, guardianModifier: null, snsTag: "#pig", suzuriTag: "#豚" };
    }
    case 5: { // 鶏（ひよこ or 成鳥）
      if (rand() < CHICKEN_CHICK_PROBABILITY) {
        return { appearance: CHICKEN_CHICK_VARIANT, personality: CHICKEN_CHICK_PERSONALITY, guardianModifier: null, snsTag: "#chicken", suzuriTag: "#ニワトリ" };
      }
      const v = CHICKEN_ADULT_VARIANTS[Math.floor(rand() * CHICKEN_ADULT_VARIANTS.length)];
      return { appearance: v, personality: CHICKEN_ADULT_PERSONALITY, guardianModifier: null, snsTag: "#chicken", suzuriTag: "#ニワトリ" };
    }
    case 6: { // 伴侶猫（毛柄はメイン猫との関係で決定・#catと重複するためタグなし）
      const coatRand = rand();
      let coatType;
      if (coatRand < COMPANION_CAT_COAT_WEIGHTS.similar / 100) {
        coatType = "similar";
      } else if (coatRand < (COMPANION_CAT_COAT_WEIGHTS.similar + COMPANION_CAT_COAT_WEIGHTS.contrast) / 100) {
        coatType = "contrast";
      } else {
        coatType = "random";
      }
      const appearance  = COMPANION_CAT_APPEARANCES[coatType];
      const personality = COMPANION_CAT_PERSONALITIES[Math.floor(rand() * COMPANION_CAT_PERSONALITIES.length)];
      return { appearance, personality, guardianModifier: null, snsTag: null, suzuriTag: null };
    }
    case 7: { // 子猫（メイン猫に保護者修飾を付与・#kittenと重複するためタグなし）
      const appearance = mainPersona
        ? "a tiny kitten with a matching coat to the main cat"
        : "a tiny fluffy kitten";
      return { appearance, personality: KITTEN_PERSONALITY, guardianModifier: KITTEN_GUARDIAN_MODIFIER, snsTag: null, suzuriTag: null };
    }
    default:
      return null;
  }
}

export function _buildPollinationsPrompt(theme, description, persona, personality, visualHint = null, emotion = null, eatingAction = null, guest = null, themeEn = "", descriptionEn = "", reserveCalendarSpace = false, pose = null) {
  // Pollinations API のプロンプトは ASCII のみ使用
  // 日本語等の非ASCII文字はURLパス内でサーバー側エラー(500)の原因になるためフィルタリング
  const toAscii = (s) => (s ?? "").replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim();
  const themeAscii = toAscii(themeEn || theme);
  const descAscii  = toAscii(descriptionEn || description).slice(0, 30);
  // theme・descriptionが日本語のみで空になった場合、visualHintをsubjectとして使う（安全網）
  // その場合はvisualHintの先頭トークンをsubjectに充当し、残りをvhForPartsとして別途追加する（重複防止）
  const usedVhAsSubject = !themeAscii && !descAscii && !!visualHint;
  const subject    = themeAscii || descAscii || visualHint?.split(",")[0]?.trim() || "anniversary";
  const vhForParts = usedVhAsSubject
    ? (visualHint.includes(",") ? visualHint.slice(visualHint.indexOf(",") + 1).trim() : null)
    : visualHint;
  // visualHintをsubjectより前に置くことでFluxモデルが前半トークンを重視する特性を活用
  // 「kawaii watercolor cat」にcatが含まれるため persona が null のときの "cat" フォールバックは不要
  const guestPart  = guest ? `with ${guest.appearance}` : null;
  const calendarParts = reserveCalendarSpace ? ["vertical 9:16 portrait", "wide empty margin at bottom third", "empty margin top left corner", "no text or numbers"] : [];
  const parts = ["kawaii watercolor cat", vhForParts, subject, descAscii || null, persona, personality, pose?.pollinations ?? null, emotion, eatingAction, guestPart, "pastel colors, white background", "full frame composition, minimal empty space, borderless", "only the cat has a face, no faces on other objects", "anatomically correct cat with four legs", ...calendarParts];
  return parts.filter(Boolean).join(", ");
}

// seasonalStyleTone省略時は旧固定文言にフォールバック（呼び出し元が季節カラーを渡さない場合の後方互換）
export function _buildGeminiPrompt(theme, description, persona, personality, visualHint = null, emotion = null, eatingAction = null, guest = null, themeEn = "", descriptionEn = "", seasonalStyleTone = "light pink and beige tones", reserveCalendarSpace = false, pose = null) {
  const promptTheme = themeEn || theme;
  const promptContext = descriptionEn || description;
  return (
    `Create a cute kawaii watercolor style cat character illustration. ` +
    (persona     ? `Cat appearance: ${persona}. `                      : "") +
    (personality ? `Cat personality and pose: ${personality}. `        : "") +
    (emotion     ? `Cat facial expression and emotion: ${emotion}. `   : "") +
    (pose?.gemini ? `Cat pose and framing (overrides any pose implied above; apply it only if it fits the Theme and Setting naturally, otherwise ignore it and keep a natural pose for the theme): ${pose.gemini}. ` : "") +
    (eatingAction ? `Cat action: ${eatingAction}. `                    : "") +
    (guest        ? `Guest animal in the scene: ${guest.appearance}. Guest demeanor: ${guest.personality}. ` : "") +
    `Theme: ${promptTheme}. ` +
    (promptContext ? `Context: ${promptContext}. `              : "") +
    (visualHint   ? `Setting and surrounding atmosphere; the cat may naturally interact with theme-related items (approaching, touching, or holding one with a single front paw, as fits the scene): ${visualHint}. ` : "") +
    // Bug#53: 体のつくりの指定がなく、座る姿勢＋物を持つで前足が3本になった。足4本は猫だけに限り、ゲストは自然な数とする
    `Anatomy: each cat has exactly four legs and four paws in total (two front legs and two hind legs), with no extra, duplicated, or floating limbs and no human hands or arms; when a cat holds an item with one front paw, only its other front paw rests on the ground. ` +
    (guest        ? `Any guest animal keeps its natural number of legs. ` : "") +
    (reserveCalendarSpace ? `Aspect ratio: vertical 9:16 portrait, suitable for a phone wallpaper. Leave a flat, evenly lit, uncluttered margin across the bottom third of the image for a calendar grid to be overlaid later, and a flat uncluttered margin in the top-left corner for a small month label to be overlaid later. ` : "") +
    `Composition: fill the frame with the cat and scene elements, letting the scene's watercolor washes fade softly into a little plain white background near the edges, with no line, rule, or edge drawn there. Avoid large empty corners or a distant, isolated subject floating in excess white space — the illustration should feel full and immersive, not small or shrunken. ` +
    // Bug#53: 季節の色調（例: winter garden accent）を物として描き、テーブルに苔玉のような物を置いたため、色と雰囲気だけと明記する
    `Style: soft pastel colors, ${seasonalStyleTone} (seasonal colors and mood only, not objects to draw), gentle watercolor brushstrokes, ` +
    `white background, Japanese illustration style. ` +
    `High quality charming illustration. ` +
    `IMPORTANT: Do not include any text, letters, words, titles, captions, or typography in the image. ` +
    // Bug#26→Bug#53: 季節の飾りに限らず、上に書いていない物（植物・苔・食べ物・皿など）を足さず、面は空にする。
    // ポーズ・食べ物の動作・ゲストの行に書いた小道具は「cat and guest descriptions」として許す
    `Do not add cherry blossoms, falling flower petals, seasonal decorations, plants, moss, food, dishes, or any other objects that are not named in the Theme, Context, Setting, or cat and guest descriptions above; leave tables, shelves, and other surfaces bare unless an item for them is named there. ` +
    `Do not render the scene as if painted, printed, or mounted on a plate, dish, fan, tapestry, shikishi board, greeting card, postcard, or any other physical object, and do not add a frame, border line, mat, or vignette of any shape (round, square, or rectangular) around the subject or along the edges of the image. ` +
    `Do not leave large blank margins or empty corners around the subject. ` +
    `Only the cat(s) described above should have a face, eyes, or expression. Do not depict grass, plants, flowers, food, or any other scenery element with a face, eyes, or anthropomorphized expression.`
  );
}

function buildPollinationsUrl(theme, description, persona, personality, model = "flux", visualHint = null, emotion = null, eatingAction = null, guest = null, themeEn = "", descriptionEn = "", reserveCalendarSpace = false, pose = null) {
  const prompt = _buildPollinationsPrompt(theme, description, persona, personality, visualHint, emotion, eatingAction, guest, themeEn, descriptionEn, reserveCalendarSpace, pose);
  const seed = Math.floor(Math.random() * 1_000_000);
  return (
    `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}` +
    `?model=${model}&width=1024&height=1024&seed=${seed}&nologo=true`
  );
}

// ---------------------------------------------------------------------------
// /generate  ― Gemini と Pollinations を並列実行し、先に成功した方を返す
// ---------------------------------------------------------------------------
export async function handleGenerate(body, apiKey, env, ctx = null) {
  const { theme, description } = body;
  if (!theme) throw new Error("theme フィールドが必要です");

  const themeEn       = body.themeEn ?? "";
  const descriptionEn = body.descriptionEn ?? "";
  const reserveCalendarSpace = body.reserveCalendarSpace ?? false;
  const persona      = pickPersona();
  const personality  = pickPersonality();
  const emotion      = pickEmotion();
  const visualHint   = body.visualHint ?? null;
  const eatingAction = pickEatingAction(body.foodItem ?? null);
  const pose         = pickPose({ eatingAction, reserveCalendarSpace });
  const guest        = pickGuestAnimal(persona);
  // No.8 子猫の場合はメイン猫の性格に保護者修飾を追加
  const effectivePersonality = (personality && guest?.guardianModifier)
    ? `${personality}, ${guest.guardianModifier}`
    : personality;
  // Bug#26: 季節カラー（getSeasonalStyleTone）でStyle行の固定文言"light pink and beige tones"を置き換える
  // Bug#32: runBot()側で計算済みのJST日付があれば再利用し、new Date()の再計算を避ける
  const seasonalStyleTone = getSeasonalStyleTone(body.jstDateISO ?? toJSTDateStringWorker(new Date()));
  const prompt = _buildGeminiPrompt(theme, description, persona, effectivePersonality, visualHint, emotion, eatingAction, guest, themeEn, descriptionEn, seasonalStyleTone, reserveCalendarSpace, pose);

  async function callModel(model) {
    // 1モデルあたり最大 15 秒（実測最大 ~10s + 余裕5s）
    const res = await fetchWithRetry(
      `${GEMINI_BASE}/${model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseModalities: ["IMAGE", "TEXT"] },
        }),
        signal: AbortSignal.timeout(15_000),
      }
    );
    const resText = await res.text();
    if (!res.ok) {
      let msg;
      try { msg = JSON.parse(resText).error?.message; } catch { msg = resText.slice(0, 120); }
      msg = msg ?? `Gemini エラー (${res.status})`;
      // モデルが存在しない / API バージョン非対応 → 次の候補へ
      if (res.status === 404 || msg.includes("not found") || msg.includes("not supported")) {
        console.warn(`[generate] model=${model} unavailable(${res.status}): ${msg.slice(0, 100)}`);
        const err = new Error(msg);
        err.cascade = true;
        throw err;
      }
      // クォータ超過
      if (res.status === 429) {
        console.warn(`[generate] model=${model} quota exceeded: ${msg.slice(0, 100)}`);
      }
      // その他のエラー（クォータ超過・安全フィルタ等）は即座に失敗
      throw new Error(msg);
    }
    // Bug#32: ここから先はfetchを含まない同期処理のみのためCPU時間の近似値になる。
    // base64画像データを含む大きめのJSONをパースする箇所のため計測対象にした
    const tCpuStart = performance.now();
    let data;
    try { data = JSON.parse(resText); } catch {
      throw new Error(`Gemini レスポンス解析エラー: ${resText.slice(0, 120)}`);
    }
    // Bug#32追加調査: generateステップ全体の計測値が高い場合にJSON.parse()自体が
    // 支配的コストかどうかを推測ではなく実測で切り分けるため、単体でも計測する
    const jsonParseMs = performance.now() - tCpuStart;
    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const imagePart = parts.find((p) => p.inlineData);
    if (!imagePart) {
      const msg = parts.find((p) => p.text)?.text ?? "";
      console.warn(`[generate] model=${model} no image part. text="${msg.slice(0, 80)}"`);
      throw new Error("Gemini: 画像パートなし" + (msg ? `: ${msg.slice(0, 80)}` : ""));
    }
    const imgTokens = data.usageMetadata?.totalTokenCount ?? 0;
    console.log(`[generate] Gemini success model=${model} mimeType=${imagePart.inlineData.mimeType} tokens=${imgTokens}`);
    // Bug#32追加調査: handleResearch()と同じパターン。callModel()はhandleGenerate()の
    // クロージャのためctxを追加引数なしで参照できる
    const cpuMs = performance.now() - tCpuStart;
    const usagePromise = incrementUsageKv(env?.RATE_KV, "image", imgTokens, model, data.modelVersion ?? null);
    // generate と generate-jsonParse は同じKVキー（cpu-time:YYYY-MM-DD）にGET→PUTするため、
    // 2つを並行実行するとread-modify-writeが競合し一方の更新が失われる（incrementCpuTimeKv()は
    // アトミックインクリメントではない）。1つの非同期関数にまとめて内部でawaitし直列化することで、
    // ctx.waitUntil()に渡す背景タスクとしても単一のPromiseにする
    const cpuPromise = (async () => {
      await recordCpuCheckpoint("generate", cpuMs, env?.RATE_KV);
      await recordCpuCheckpoint("generate-jsonParse", jsonParseMs, env?.RATE_KV);
    })();
    await _deferOrAwait(usagePromise, ctx);
    await _deferOrAwait(cpuPromise, ctx);
    return { imageData: imagePart.inlineData.data, mimeType: imagePart.inlineData.mimeType || "image/png", source: "gemini" };
  }

  async function tryGemini() {
    // 無限ループ防止: 最大 4 候補まで
    const MAX_TRIES = 4;
    try {
      const { modelSwitch, ...image } = await _resolveImageModel(
        env?.RATE_KV, KNOWN_IMAGE_CANDIDATES.slice(0, MAX_TRIES), callModel
      );
      if (modelSwitch) {
        await notifyDiscord(
          env?.DISCORD_WEBHOOK_URL,
          `🔄 画像生成モデルを切替: ${modelSwitch.from} → ${modelSwitch.to}\n旧モデルが廃止/利用不可になったため自動切替しました`,
          "🔄"
        );
      }
      return image;
    } catch (e) {
      if (e.allExhausted) {
        await notifyDiscord(
          env?.DISCORD_WEBHOOK_URL,
          `🚨 画像生成モデル全滅: ${KNOWN_IMAGE_CANDIDATES.join(", ")}\n${e.message}\nKNOWN_IMAGE_CANDIDATESに新モデルを追加してください`
        );
      }
      if (isGeminiCreditDepleted(e?.message)) {
        console.warn("[generate] Gemini prepayment credits depleted");
        await notifyGeminiCreditDepleted(env);
      }
      throw e;
    }
  }

  async function tryPollinations() {
    // 遅延なし: Phase制御（下記）でGemini優先ウィンドウを管理するためここでは即座に開始する
    // 1モデルあたり最大 20 秒。4モデル並列なので全体も最大 20 秒で完結する
    const POLLINATIONS_TIMEOUT_MS = 20_000;
    const MODELS = ["flux", "turbo", "flux-realism", "flux-anime"];
    return Promise.any(
      MODELS.map(async (model) => {
        const url = buildPollinationsUrl(theme, description, persona, effectivePersonality, model, visualHint, emotion, eatingAction, guest, themeEn, descriptionEn, reserveCalendarSpace, pose);
        console.log(`[pollinations] trying model=${model}`);
        try {
          const imgRes = await fetch(url, { signal: AbortSignal.timeout(POLLINATIONS_TIMEOUT_MS) });
          if (!imgRes.ok) {
            // 失敗理由を記録する（2026-10-26・Bug#47。全モデル失敗時に原因が分からなかったため）。
            // プロンプト（URL）は記録しない
            console.warn(`[pollinations] model=${model} failed status=${imgRes.status}`);
            throw new Error(`status=${imgRes.status}`);
          }
          const buffer = await imgRes.arrayBuffer();
          const base64 = arrayBufferToBase64(buffer);
          const mimeType = imgRes.headers.get("Content-Type") || "image/jpeg";
          console.log(`[pollinations] success model=${model} size=${buffer.byteLength}`);
          return { imageData: base64, mimeType, source: "pollinations" };
        } catch (e) {
          // HTTPエラー（上でログ済み）以外の通信例外・タイムアウトを記録する
          if (!/^status=\d+$/.test(e?.message ?? "")) {
            console.warn(`[pollinations] model=${model} failed: ${e?.message ?? e}`);
          }
          throw e;
        }
      })
    );
  }

  const pollinationsPrompt = _buildPollinationsPrompt(theme, description, persona, effectivePersonality, visualHint, emotion, eatingAction, guest, themeEn, descriptionEn, reserveCalendarSpace, pose);

  // 2フェーズ方式の実行（ロジックは _twoPhaseRace に切り出し済み）
  const result = await _twoPhaseRace(tryGemini, tryPollinations);
  return { ...result, persona, personality: effectivePersonality, emotion, pose: pose?.gemini ?? null, eatingAction, guest, prompt, pollinationsPrompt };
}

// ---------------------------------------------------------------------------
// 2フェーズ画像生成レース（テスト可能なようにexport）
//
// Phase1（0〜priorityMs）: Gemini優先ウィンドウ。時間内に完了すればGeminiを採用。
// Phase2（priorityMs〜）:  ウィンドウ超過 or Gemini失敗 → 先着優先。
//                          Pollinationsが既に完了済みの場合は即返却。
//
// 引数:
//   tryGemini      - () => Promise<{imageData, mimeType, source}>
//   tryPollinations - () => Promise<{imageData, mimeType, source}>
//   priorityMs     - Gemini優先ウィンドウの長さ（ms）。デフォルト 12_000。
// ---------------------------------------------------------------------------
export async function _twoPhaseRace(tryGemini, tryPollinations, priorityMs = 12_000) {
  const geminiPromise      = tryGemini();
  const pollinationsPromise = tryPollinations();

  const phase1 = await Promise.race([
    geminiPromise.then((r) => ({ winner: "gemini", result: r })),
    new Promise((resolve) => setTimeout(() => resolve({ winner: "timeout" }), priorityMs)),
  ]).catch((err) => ({ winner: "gemini-error", error: err }));

  if (phase1.winner === "gemini") {
    console.log("[generate] final source=gemini (phase1 priority window)");
    return phase1.result;
  }
  if (phase1.winner === "gemini-error") {
    console.warn(`[generate] Gemini失敗 (phase1): ${phase1.error?.message}`);
  } else {
    console.log("[generate] phase1 timeout → phase2 先着優先");
  }

  try {
    const result = await Promise.any([geminiPromise, pollinationsPromise]);
    console.log(`[generate] final source=${result.source} (phase2)`);
    return result;
  } catch (err) {
    const reasons = err instanceof AggregateError
      ? err.errors.map((e) => e?.message ?? String(e))
      : [err?.message ?? String(err)];
    console.error("[generate] ALL SOURCES FAILED:", reasons.join(" | "));
    throw new Error(`画像生成に失敗しました（${reasons.join(" / ")}）`);
  }
}

// ---------------------------------------------------------------------------
// /image/:id  ― R2 から画像とメタデータを返す
// ---------------------------------------------------------------------------
async function handleGetImage(id, env, corsH) {
  if (!env.IMAGE_BUCKET) {
    return new Response("Not Found", { status: 404, headers: corsH });
  }
  const [meta, image] = await Promise.all([
    getMetaFromR2(env.IMAGE_BUCKET, id),
    getImageFromR2(env.IMAGE_BUCKET, id),
  ]);
  if (!meta || !image) {
    return new Response("Not Found", { status: 404, headers: corsH });
  }
  return Response.json(
    { ...meta, imageData: image.data, mimeType: image.mimeType },
    { headers: corsH }
  );
}

// ---------------------------------------------------------------------------
// /proxy-image  ― Pollinations.ai の画像をプロキシ（CORS 回避）
// ---------------------------------------------------------------------------
async function handleProxyImage(request, corsH) {
  const url = new URL(request.url);
  const targetUrl = url.searchParams.get("url");

  // Pollinations.ai 以外は拒否（オープンプロキシ化を防止）
  if (!targetUrl || !targetUrl.startsWith("https://image.pollinations.ai/")) {
    return new Response("Invalid URL", { status: 403, headers: corsH });
  }

  const imageRes = await fetchWithRetry(targetUrl, {}, 3);
  return new Response(imageRes.body, {
    status: 200,
    headers: {
      ...corsH,
      "Content-Type": imageRes.headers.get("Content-Type") || "image/png",
      "Cache-Control": "public, max-age=3600",
    },
  });
}

// ---------------------------------------------------------------------------
// fal.ai Queueをポーリングし、完了すればR2に保存してsuzuriTexture URLを返す。
// 3回のポーリング中に例外（一時的な通信不良等）が発生しても残り試行を継続する
// （Bug#28: 修正前は catch 節で即座に break しており、1回の失敗で残り試行を放棄していた）。
// deps はテスト用の依存注入（本番は省略時デフォルト値で動作）。
// ---------------------------------------------------------------------------
export async function _pollFalAndGetTexture(falRequestId, env, r2Id, workerOrigin, deps = {}) {
  const {
    getFalResultFn = getFalResult,
    fetchFn        = fetch,
    waitFn         = (ms) => new Promise((r) => setTimeout(r, ms)),
    pollIntervalMs = 5_000,
    maxAttempts    = 3,
  } = deps;

  for (let i = 0; i < maxAttempts; i++) {
    await waitFn(pollIntervalMs);
    try {
      const result = await getFalResultFn(falRequestId, env);
      if (result.status === "COMPLETED" && result.cdnUrl) {
        const cdnRes = await fetchFn(result.cdnUrl, { signal: AbortSignal.timeout(10_000) });
        console.log(`[suzuri-create] CDN fetch status=${cdnRes.status}`);
        if (cdnRes.ok) {
          const buf = await cdnRes.arrayBuffer();
          console.log(`[suzuri-create] CDN byteLength=${buf.byteLength}`);
          if (buf.byteLength > 0 && buf.byteLength <= 20_000_000 && r2Id && env.IMAGE_BUCKET) {
            await env.IMAGE_BUCKET.put(`${r2Id}/hires.png`, buf, {
              httpMetadata: { contentType: "image/png" },
            });
            const suzuriTexture = `${workerOrigin}/hires/${r2Id}`;
            console.log(`[suzuri-create] hires R2保存完了 → ${suzuriTexture}`);
            return suzuriTexture;
          } else if (buf.byteLength > 20_000_000) {
            console.warn(`[suzuri-create] hires 20MB超のためbase64フォールバック byteLength=${buf.byteLength}`);
            await notifyDiscord(env.DISCORD_WEBHOOK_URL,
              `fal.ai 出力画像が20MB超（SUZURI上限超過）\nbyteLength=${buf.byteLength}\nモデルの出力サイズを確認してください`);
          }
        }
        return null;
      }
      if (result.status === "FAILED" || result.status === "error") return null;
      // IN_QUEUE or IN_PROGRESS: 次のポーリングへ
    } catch (e) {
      console.warn(`[suzuri-create] poll ${i + 1} 失敗: ${e.message}`);
      // 一時的な通信不良の可能性があるため諦めず残り試行を継続する
    }
  }
  return null;
}

/**
 * updateMetaInR2()を試み、リトライ枯渇後も最終的に失敗したら、直前に作成した
 * SUZURIマテリアルを削除する補償トランザクション（ロールバック）を行う。
 *
 * createSuzuriProducts()はすでに成功済み（課金対象の商品ページがSUZURI上に存在）だが
 * R2メタへの記録に失敗すると孤立マテリアルが残り、次の訪問で「未登録」と誤認されて
 * 再登録が繰り返される（実際に1日で8件発生する事故が起きた。詳細は
 * .claude/bugs-history.md のBug#34参照）。放置してDiscord通知するだけでは実害
 * （孤立の累積）は防げないため、削除まで自動化する。
 *
 * ロールバック（削除）が成功すれば孤立は実際には残らないためDiscord通知しない
 * （console.errorのログのみ）。削除自体も失敗した場合のみ、実際に孤立マテリアルが
 * 残るためDiscord通知する。この関数自体は例外を投げない（呼び出し元でtry/catch不要）。
 *
 * @param {object} env
 * @param {string} r2Id
 * @param {object} updates - updateMetaInR2()に渡すフィールド（materialIds/products等）
 * @param {number} materialId - 失敗時に削除するSUZURIマテリアルID
 * @param {string} logPrefix - ログ・Discord通知に使うプレフィックス（例: "[suzuri-create] rightグループ"）
 * @param {object} deps - テスト用の依存注入（updateMetaInR2Fn・deleteSuzuriMaterialFn・notifyDiscordFn）
 */
export async function _updateMetaOrRollback(env, r2Id, updates, materialId, logPrefix, deps = {}) {
  const {
    updateMetaInR2Fn      = updateMetaInR2,
    deleteSuzuriMaterialFn = deleteSuzuriMaterial,
    notifyDiscordFn        = notifyDiscord,
  } = deps;
  try {
    await updateMetaInR2Fn(env.IMAGE_BUCKET, r2Id, updates);
  } catch (e) {
    console.error(`${logPrefix}: R2メタ書き込み失敗、SUZURIマテリアルをロールバック materialId=${materialId} ${e.message}`);
    try {
      await deleteSuzuriMaterialFn(materialId, env);
      console.log(`${logPrefix}: ロールバック完了 materialId=${materialId}`);
    } catch (delErr) {
      await notifyDiscordFn(env.DISCORD_WEBHOOK_URL,
        `${logPrefix}: SUZURIマテリアル作成済み(materialId=${materialId})だがR2メタ書き込み・削除ロールバックの両方が失敗\nr2Id=${r2Id}\n書き込みエラー: ${e.message}\n削除エラー: ${delErr.message}`);
    }
  }
}

// ---------------------------------------------------------------------------
// メインハンドラ
// ---------------------------------------------------------------------------
export default {
  // ── Cron Trigger ──────────────────────────────────────────────────────────
  // "0 15 * * *"   → 毎日 0:00 JST  リサーチプール生成 + 月替わり壁紙（月末のみ発火・bot.js runMonthlyWallpaperPost()）
  // "0 16 * * *"   → 毎日 1:00 JST  SUZURIセール自動検知（sale-check.js）
  // "0 22 * * 1-5" → 月〜金 7:00 JST  Bluesky/Mastodon 営業 Bot
  // 2026-09: 月替わり壁紙は当初独立Cron"0 3 * * *"（12:00 JST）を予定していたが、Cloudflareアカウント
  // 全体のCron Trigger上限（Workers Freeは5本/アカウント。他プロジェクトyobiko/yobiko-stagingが
  // 各1本使用済みで、このWorkerの4本目デプロイが上限超過で失敗）のため、既存の"0 15 * * *"に
  // 相乗りさせる設計に変更した。実行時刻はユーザー希望の正午JST頃から深夜0:00 JSTに変わる
  async scheduled(event, env, ctx) {
    if (event.cron === "0 15 * * *") {
      ctx.waitUntil(generateResearchPool(env, ctx));
      ctx.waitUntil((async () => {
        const jstDateISO = toJSTDateStringWorker(new Date());
        if (!isLastDayOfMonthJST(jstDateISO)) return;
        await runMonthlyWallpaperPost(env, handleGenerate, ctx);
      })());
      return;
    }

    if (event.cron === "0 16 * * *") {
      ctx.waitUntil(checkForNewSale(env, ctx, notifyDiscord));
      ctx.waitUntil(cleanupExpiredEntries(env));
      return;
    }

    // Bug#40: event.cronが上記のいずれにも一致しない値（ダッシュボードの手動Scheduled送信で
    // 渡りうる未知の値・空文字等）の場合、本番投稿を伴うBot Cron分岐には入らせない。
    // Cronイベントログ・監査ログのいずれにも記録が残らない手動送信で想定外の本番投稿が
    // 発生した事故（Bug#40）を受けての多層防御。手動テスト・リカバリーは
    // POST /bot/manual-run（BYPASS_TOKEN保護）を使う（.claude/rules/testing.md参照）
    if (!_isBotCronEvent(event.cron)) {
      console.warn(`[scheduled] 未知のcron値のため投稿をスキップ: event.cron=${event.cron}`);
      return;
    }

    // Bot Cron（月〜金）。期限切れエントリのクリーンアップは"0 16 * * *"へ移設済み
    // （2026-09・cleanup+generate()の同一event内サブリクエスト予算競合によるBot投稿失敗を受けて）
    ctx.waitUntil(runBot(env, handleResearch, handleGenerate, ctx));
  },

  async fetch(request, env, ctx) {
    const origin = request.headers.get("Origin") ?? "";
    const corsH = makeCorsHeaders(origin, env.ALLOWED_ORIGIN ?? "");
    const url = new URL(request.url);

    // プリフライト
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsH });
    }

    // GET: 画像プロキシ
    if (request.method === "GET" && url.pathname === "/proxy-image") {
      return handleProxyImage(request, corsH);
    }

    // GET: R2画像取得（/image/bot/YYYY-MM-DD または /image/user/{uuid}）
    if (request.method === "GET" && url.pathname.startsWith("/image/")) {
      const id = url.pathname.slice("/image/".length);
      return handleGetImage(id, env, corsH);
    }

    // GET: R2メタデータのみ取得（ポーリング用軽量エンドポイント）
    if (request.method === "GET" && url.pathname.startsWith("/meta/")) {
      const id = url.pathname.slice("/meta/".length);
      if (!env.IMAGE_BUCKET) return new Response("Not Found", { status: 404, headers: corsH });
      const meta = await getMetaFromR2(env.IMAGE_BUCKET, id);
      if (!meta) return new Response("Not Found", { status: 404, headers: corsH });
      return Response.json(meta, { headers: corsH });
    }

    // GET: R2画像バイナリを直接返す（ギャラリーサムネイル用・base64不要）
    if (request.method === "GET" && url.pathname.startsWith("/thumb/")) {
      const id = url.pathname.slice("/thumb/".length);
      if (!id || !env.IMAGE_BUCKET) return new Response("Not Found", { status: 404, headers: corsH });
      // saveToR2() は web.png または web.jpg で保存するため両方試みる
      let obj = await env.IMAGE_BUCKET.get(`${id}/web.png`);
      if (!obj) obj = await env.IMAGE_BUCKET.get(`${id}/web.jpg`);
      if (!obj) return new Response("Not Found", { status: 404, headers: corsH });
      return new Response(obj.body, {
        headers: {
          "Content-Type": obj.httpMetadata?.contentType ?? "image/png",
          "Cache-Control": "public, max-age=86400",
          ...corsH,
        },
      });
    }

    // GET: Tシャツ背面印刷テクスチャ（R2に保存された back.jpg を返す・SUZURI向け）
    if (request.method === "GET" && url.pathname.startsWith("/back/")) {
      const id = decodeURIComponent(url.pathname.slice("/back/".length));
      if (!id || !env.IMAGE_BUCKET) return new Response("Not Found", { status: 404, headers: corsH });
      const obj = await env.IMAGE_BUCKET.get(`${id}/back.jpg`);
      if (!obj) return new Response("Not Found", { status: 404, headers: corsH });
      return new Response(obj.body, {
        headers: {
          "Content-Type": obj.httpMetadata?.contentType ?? "image/jpeg",
          "Cache-Control": "public, max-age=86400",
          ...corsH,
        },
      });
    }

    // GET: RSSフィード（直近14日のボット作品）
    if (request.method === "GET" && url.pathname === "/rss.xml") {
      const PAGES_URL  = "https://hiroshikuze.github.io/anniversary-cat-worker";
      const WORKER_URL = "https://anniversary-cat-worker.hiroshikuze.workers.dev";
      const RSS_DAYS   = 14;

      // 直近14日分のメタデータを並列取得
      const now = new Date();
      const ids = [];
      for (let i = 0; i < RSS_DAYS; i++) {
        const d = new Date(now);
        d.setDate(now.getDate() - i);
        ids.push(`bot/${toJSTDateStringWorker(d)}`);
      }
      const metas = env.IMAGE_BUCKET
        ? await Promise.all(ids.map(id =>
            getMetaFromR2(env.IMAGE_BUCKET, id)
              .then(meta => meta ? { id, meta } : null)
              .catch(() => null)
          ))
        : [];
      const items = metas.filter(Boolean);

      const itemsXml = items.map(({ id, meta }) => {
        const dateStr   = id.replace("bot/", "");
        const [, m, d]  = dateStr.split("-");
        const title     = `${parseInt(m)}月${parseInt(d)}日 - ${meta.theme ?? ""}`;
        const link      = `${PAGES_URL}/?id=${id}`;
        const thumbUrl  = `${WORKER_URL}/thumb/${id}`;
        const pubDate   = meta.createdAt ? new Date(meta.createdAt).toUTCString() : "";
        const descHtml  = [
          `<img src="${thumbUrl}" alt="${escapeXml(meta.theme ?? "")}"/>`,
          meta.description ? `<p>${escapeXml(meta.description)}</p>` : "",
        ].filter(Boolean).join("");
        return [
          "    <item>",
          `      <title>${escapeXml(title)}</title>`,
          `      <link>${link}</link>`,
          `      <description><![CDATA[${descHtml}]]></description>`,
          pubDate ? `      <pubDate>${pubDate}</pubDate>` : "",
          `      <guid isPermaLink="true">${link}</guid>`,
          `      <enclosure url="${thumbUrl}" type="image/png" length="0"/>`,
          "    </item>",
        ].filter(Boolean).join("\n");
      }).join("\n");

      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>にゃんバーサリー</title>
    <link>${PAGES_URL}/</link>
    <description>今日の記念日をAIが調べて、水彩画風の猫イラストを生成します</description>
    <language>ja</language>
    <image>
      <url>${PAGES_URL}/images/og-image.png</url>
      <title>にゃんバーサリー</title>
      <link>${PAGES_URL}/</link>
    </image>
${itemsXml}
  </channel>
</rss>`;

      return new Response(xml, {
        headers: {
          "Content-Type": "application/rss+xml; charset=utf-8",
          "Cache-Control": "public, max-age=3600",
          ...corsH,
        },
      });
    }

    // GET: Gemini APIトークン使用量（直近30日・認証なし・統計のみ）
    if (request.method === "GET" && url.pathname === "/usage") {
      if (!env.RATE_KV) return Response.json({ error: "KV not available" }, { status: 503, headers: corsH });
      const days = [];
      const now = new Date();
      for (let i = 0; i < 30; i++) {
        const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
        days.push(d.toISOString().slice(0, 10));
      }
      const entries = await Promise.all(
        days.map(async d => {
          const raw = await env.RATE_KV.get(`usage:${d}`);
          return { date: d, ...(raw ? JSON.parse(raw) : {}) };
        })
      );
      const nonEmpty = entries.filter(e => e.textCalls || e.imageCalls);
      return Response.json({ days: nonEmpty }, { headers: corsH });
    }

    // GET: ステップ別CPU時間集計（直近30日・Bug#32）
    if (request.method === "GET" && url.pathname === "/cpu-usage") {
      if (!env.RATE_KV) return Response.json({ error: "KV not available" }, { status: 503, headers: corsH });
      const days = [];
      const now = new Date();
      for (let i = 0; i < 30; i++) {
        const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
        days.push(d.toISOString().slice(0, 10));
      }
      const entries = await Promise.all(
        days.map(async d => {
          const raw = await env.RATE_KV.get(`cpu-time:${d}`);
          return { date: d, ...(raw ? JSON.parse(raw) : {}) };
        })
      );
      const nonEmpty = entries.filter(e => Object.keys(e).length > 1);
      return Response.json({ days: nonEmpty }, { headers: corsH });
    }

    // GET: 現在有効なSUZURIセール情報（一次情報源はworker/sale.jsのみ）
    if (request.method === "GET" && url.pathname === "/sale-info") {
      const sale = getActiveSaleInfo();
      const payload = sale
        ? { active: true, endUtcMs: sale.endUtcMs, discountYen: sale.discountYen, endDisplay: sale.endDisplay, stickerExcluded: sale.stickerExcluded === true }
        : { active: false };
      return Response.json(payload, { headers: { ...corsH, "Cache-Control": "public, max-age=300" } });
    }

    // GET: fal.ai高解像度画像をR2から返す（SUZURI向け安定URL）
    if (request.method === "GET" && url.pathname.startsWith("/hires/")) {
      const id = url.pathname.slice("/hires/".length);
      if (!env.IMAGE_BUCKET) return new Response("Not Found", { status: 404, headers: corsH });
      const obj = await env.IMAGE_BUCKET.get(`${id}/hires.png`);
      if (!obj) return new Response("Not Found", { status: 404, headers: corsH });
      const buf = await obj.arrayBuffer();
      return new Response(buf, {
        headers: { "Content-Type": "image/png", "Content-Length": String(buf.byteLength), ...corsH },
      });
    }

    // GET /resume-hires/:id - fal.ai queue結果確認 → 必要なら SUZURI 登録を完了させる（安全網）
    if (request.method === "GET" && url.pathname.startsWith("/resume-hires/")) {
      const id = url.pathname.slice("/resume-hires/".length);
      if (!id || !env.IMAGE_BUCKET) return new Response("Not Found", { status: 404, headers: corsH });
      const meta = await getMetaFromR2(env.IMAGE_BUCKET, id);
      if (!meta) return new Response("Not Found", { status: 404, headers: corsH });

      // t-shirt がすでに登録済み → 重複防止
      if ((meta.products ?? []).some(p => p.slug === "t-shirt")) {
        return Response.json({ products: meta.products }, { headers: corsH });
      }

      if (!env.SUZURI_API_KEY) {
        return Response.json({ error: "SUZURI_API_KEY 未設定" }, { status: 503, headers: corsH });
      }

      const RIGHT_SLUGS = ["t-shirt", "sticker"];
      const workerOrigin = new URL(request.url).origin;
      let suzuriTexture = null;

      // fal.ai queue から結果を取得
      if (meta.falRequestId && env.FAL_KEY) {
        try {
          const result = await getFalResult(meta.falRequestId, env);
          if (result.status === "IN_QUEUE" || result.status === "IN_PROGRESS") {
            console.log(`[resume-hires] fal まだ処理中 status=${result.status}`);
            return Response.json({ stillProcessing: true }, { headers: corsH });
          }
          if (result.status === "COMPLETED" && result.cdnUrl) {
            const cdnRes = await fetch(result.cdnUrl, { signal: AbortSignal.timeout(10_000) });
            if (cdnRes.ok) {
              const buf = await cdnRes.arrayBuffer();
              if (buf.byteLength > 0 && buf.byteLength <= 20_000_000) {
                await env.IMAGE_BUCKET.put(`${id}/hires.png`, buf, {
                  httpMetadata: { contentType: "image/png" },
                });
                suzuriTexture = `${workerOrigin}/hires/${id}`;
                console.log(`[resume-hires] hires R2保存完了 → ${suzuriTexture}`);
              } else if (buf.byteLength > 20_000_000) {
                console.warn(`[resume-hires] hires 20MB超のためbase64フォールバック byteLength=${buf.byteLength}`);
                await notifyDiscord(env.DISCORD_WEBHOOK_URL,
                  `fal.ai 出力画像が20MB超（SUZURI上限超過）\nbyteLength=${buf.byteLength}\nモデルの出力サイズを確認してください`);
              }
            }
          }
        } catch (e) {
          console.warn(`[resume-hires] fal result取得失敗: ${e.message}`);
        }
      }

      // フォールバック: オリジナル画像を R2 から取得して base64 で登録
      if (!suzuriTexture) {
        const img = await getImageFromR2(env.IMAGE_BUCKET, id);
        if (!img) return Response.json({ error: "画像データが見つかりません" }, { status: 404, headers: corsH });
        suzuriTexture = `data:${img.mimeType};base64,${img.data}`;
        console.log(`[resume-hires] base64フォールバック`);
      }

      let sr;
      try {
        sr = await createSuzuriProducts(suzuriTexture, meta.theme ?? "", env, RIGHT_SLUGS, null, meta.description ?? "", id, meta.guestSuzuriTag ?? null);
      } catch (e) {
        console.error(`[resume-hires] SUZURI登録失敗: ${e.message}`);
        return Response.json({ error: e.message }, { status: 500, headers: corsH });
      }
      await _updateMetaOrRollback(env, id, { materialIds: [sr.materialId], products: sr.products }, sr.materialId, "[resume-hires]");
      console.log(`[resume-hires] SUZURI登録完了`);
      return Response.json({ products: sr.products }, { headers: corsH });
    }

    // POST: 月替わり壁紙の手動再生成（月末Cronと同じrunMonthlyWallpaperPost()を呼ぶ）
    if (request.method === "POST" && url.pathname === "/monthly-wallpaper/regenerate") {
      if (!isBypassed(request, env)) {
        return Response.json({ error: "X-Bypass-Tokenが必要です" }, { status: 403, headers: corsH });
      }
      try {
        const wpResult = await runMonthlyWallpaperPost(env, handleGenerate, ctx);
        return Response.json(wpResult, { headers: corsH });
      } catch (e) {
        console.error(`[monthly-wallpaper] 手動再生成失敗: ${e.message}`);
        return Response.json({ error: e.message }, { status: 500, headers: corsH });
      }
    }

    // POST: Bot Cronの手動実行・テスト（Bug#40。ダッシュボードのScheduled手動送信の代替）。
    // デフォルトはdryRun=true（安全側）。実投稿したい場合のみ ?dryRun=false を明示する。
    if (request.method === "POST" && url.pathname === "/bot/manual-run") {
      if (!isBypassed(request, env)) {
        return Response.json({ error: "X-Bypass-Tokenが必要です" }, { status: 403, headers: corsH });
      }
      const dryRun = url.searchParams.get("dryRun") !== "false";
      // 再投稿モード（2026-10追加）: 投稿済みかを確認したうえで未投稿のSNSにだけ再投稿する
      if (url.searchParams.get("mode") === "repost") {
        try {
          const result = await repostBot(env, {
            date:     url.searchParams.get("date"),
            platform: url.searchParams.get("platform") ?? "both",
            dryRun,
          });
          return Response.json(result, { status: result.error ? 400 : 200, headers: corsH });
        } catch (e) {
          console.error(`[bot manual-run repost] 失敗: ${e.message}`);
          return Response.json({ error: e.message }, { status: 500, headers: corsH });
        }
      }
      try {
        const result = await runBot(env, handleResearch, handleGenerate, ctx, { dryRun });
        return Response.json(result, { headers: corsH });
      } catch (e) {
        console.error(`[bot manual-run] 失敗: ${e.message}`);
        return Response.json({ error: e.message }, { status: 500, headers: corsH });
      }
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405, headers: corsH });
    }

    const apiKey = env.GEMINI_API_KEY;
    if (!apiKey) {
      return Response.json(
        { error: "GEMINI_API_KEY が設定されていません" },
        { status: 500, headers: corsH }
      );
    }

    try {
      const body = await request.json();
      let result;

      if (url.pathname === "/research") {
        if (!isBypassed(request, env)) {
          const clientIp = request.headers.get("CF-Connecting-IP") ?? "unknown";
          const rl = await checkRateLimit(env.RATE_KV, clientIp, "research");
          if (rl.limited) {
            return Response.json({ error: rl.message }, { status: 429, headers: corsH });
          }
        }
        // プールから取得を試みる（R2が利用可能かつ当日プールが存在する場合）
        if (env.IMAGE_BUCKET) {
          const todayJst = toJSTDateStringWorker(new Date());
          const poolObj  = await env.IMAGE_BUCKET.get(`research-pool/${todayJst}.json`);
          if (poolObj) {
            const pool = await poolObj.json();
            result = pickFromPool(pool);
            if (result) {
              console.log(`[research] pool hit date=${todayJst} theme="${result.theme}" fallback=${!!result.isSeasonalFallback}`);
            }
          }
        }
        // プールがない場合はリアルタイムGeminiにフォールバック
        if (!result) {
          result = await handleResearch(body, apiKey, env, ctx);
        }
      } else if (url.pathname === "/generate") {
        if (!isBypassed(request, env)) {
          const clientIp = request.headers.get("CF-Connecting-IP") ?? "unknown";
          const rl = await checkRateLimit(env.RATE_KV, clientIp, "generate");
          if (rl.limited) {
            return Response.json({ error: rl.message }, { status: 429, headers: corsH });
          }
        }
        result = await handleGenerate(body, apiKey, env, ctx);

        // 生成後の余白自動トリミング（計測フェーズ・2026-08追加）
        // /generate（レート制限あり）のみに適用し、runBot()には組み込まない。
        // 詳細はarchitecture.mdの「生成後の自動トリミング」参照
        if (result.imageData) {
          const tCropStart = performance.now();
          try {
            const cropResult = await autoCropImage(result.imageData);
            // handleGenerate()内部のgenerate/generate-jsonParse計測は同じKVキー（cpu-time:YYYY-MM-DD）に
            // ctx.waitUntil()で背景書き込みされており、ここでも同じctxで背景化すると2つの独立した
            // background taskがGET→PUTで競合し一方の更新を失う（architecture.mdの「同一KVキーへの
            // 並行書き込みraceの回避」と同じ問題）。handleGenerate()内部のPromiseへは外部から
            // アクセスできず直列化できないため、ctxを渡さず常に同期awaitすることでこの書き込み自体を
            // 単発化し、競合の可能性を下げる（計測フェーズの診断値のため取りこぼしがあっても致命的ではない）
            await _recordAutoCropCpu(performance.now() - tCropStart, env, null);
            console.log(formatAutoCropLog("[generate]", cropResult));
            if (cropResult.cropped) {
              result = { ...result, imageData: cropResult.imageData, mimeType: cropResult.mimeType };
            }
          } catch (e) {
            console.warn(`[generate] 自動トリミング失敗（元画像で継続）: ${e.message}`);
          }
        }

        // R2保存（best-effort: 失敗しても imageData は返す）
        // SUZURI商品生成はフロントでウォーターマーク合成後に /suzuri-create で行う
        if (env.IMAGE_BUCKET) {
          try {
            const r2Id = `user/${crypto.randomUUID()}`;
            const meta = {
              theme:           body.theme,
              description:     body.description    ?? "",
              themeEn:         body.themeEn        ?? "",
              descriptionEn:   body.descriptionEn  ?? "",
              themeKana:       body.themeKana      ?? "",
              descriptionKana: body.descriptionKana ?? "",
              sourceUrl:       "",
              materialIds:     [],
              guestSuzuriTag:  result.guest?.suzuriTag ?? null,
              products:        [],
              createdAt:       new Date().toISOString(),
            };
            await saveToR2(
              env.IMAGE_BUCKET,
              r2Id,
              { data: result.imageData, mimeType: result.mimeType },
              meta
            );
            result = { ...result, id: r2Id };
          } catch (e) {
            console.warn(`[generate] R2保存失敗: ${e.message}`);
          }
        }
      } else if (url.pathname === "/suzuri-create") {
        // フロントでウォーターマーク合成済み画像を受け取りSUZURI登録する
        if (!env.SUZURI_API_KEY) {
          return Response.json({ error: "SUZURI_API_KEY が設定されていません" }, { status: 503, headers: corsH });
        }
        const { imageData, mimeType, theme, r2Id, slugs, hiresImageData, description, backTexture } = body;
        if (!imageData || !mimeType || !theme) {
          return Response.json({ error: "imageData, mimeType, theme が必要です" }, { status: 400, headers: corsH });
        }

        // 重複防止: 対象スラッグが既に全件登録済みなら既存データを返して終了
        // （ボット画像の初回訪問者トリガー登録で、複数ユーザーが同時訪問した場合の二重登録防止）
        let guestSuzuriTag = null;
        if (r2Id && env.IMAGE_BUCKET) {
          try {
            const existingMeta = await getMetaFromR2(env.IMAGE_BUCKET, r2Id);
            guestSuzuriTag = existingMeta?.guestSuzuriTag ?? null;
            if ((slugs ?? []).length > 0) {
              const existingSlugs = new Set((existingMeta?.products ?? []).map(p => p.slug));
              if ((slugs ?? []).every(s => existingSlugs.has(s))) {
                console.log(`[suzuri-create] 重複スキップ slugs=${slugs.join(",")} r2Id=${r2Id}`);
                return Response.json(
                  { products: (existingMeta.products ?? []).filter(p => slugs.includes(p.slug)) },
                  { headers: corsH }
                );
              }
            }
          } catch (_) { /* R2読み取り失敗は無視して続行 */ }
        }

        // t-shirt / sticker は fal.ai アップスケールを試みるため ctx.waitUntil() でバックグラウンド処理
        // can-badge / acrylic-keychain は即時処理して先にレスポンスを返す
        const RIGHT_SLUGS = ["t-shirt", "sticker"];
        const isRightGroup = (slugs ?? []).some(s => RIGHT_SLUGS.includes(s));

        if (isRightGroup) {
          const workerOrigin = new URL(request.url).origin;

          // backTexture を R2 にアップロードして Worker URL に変換する
          // （SUZURI の sub_materials.texture は base64 data URI を受け付けず無視するため）
          let resolvedBackTexture = backTexture ?? null;
          if (backTexture?.startsWith("data:") && r2Id && env.IMAGE_BUCKET) {
            // Bug#32: base64デコードのループ部分（同期処理のみ）を計測。R2 put自体は
            // ネットワーク待ちのため計測対象に含めない
            const tCpuStart = performance.now();
            try {
              const [, dataPart] = backTexture.split(",", 2);
              const binaryStr = atob(dataPart);
              const bytes = new Uint8Array(binaryStr.length);
              for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
              await _recordBackTextureDecodeCpu(performance.now() - tCpuStart, env, ctx);
              await env.IMAGE_BUCKET.put(`${r2Id}/back.jpg`, bytes, {
                httpMetadata: { contentType: "image/jpeg" },
              });
              resolvedBackTexture = `${workerOrigin}/back/${r2Id}`;
              console.log(`[suzuri-create] backTexture R2保存完了 → ${resolvedBackTexture}`);
            } catch (e) {
              console.warn(`[suzuri-create] backTexture R2保存失敗（base64フォールバック）: ${e.message}`);
            }
          }

          // fal.ai Queue にジョブ投入（ctx.waitUntil 前に実行 → request_id を確実に R2 保存）
          let falRequestId = null;
          try {
            const { requestId } = await submitFalJob(imageData, mimeType, env);
            falRequestId = requestId;
          } catch (e) {
            console.warn(`[suzuri-create] fal queue投入失敗（base64で継続）: ${e.message}`);
          }
          if (falRequestId && r2Id && env.IMAGE_BUCKET) {
            try {
              await updateMetaInR2(env.IMAGE_BUCKET, r2Id, { falRequestId });
            } catch (e) {
              console.warn(`[suzuri-create] falRequestId R2保存失敗: ${e.message}`);
            }
          }

          // バックグラウンド: queue をポーリング（最大3回・5秒間隔）
          // → 15秒以内に完了すれば高解像度 SUZURI、それ以外は base64 フォールバック
          ctx.waitUntil((async () => {
            console.log(`[suzuri-create] bg開始 falRequestId=${falRequestId ?? "none"}`);
            let suzuriTexture = falRequestId
              ? await _pollFalAndGetTexture(falRequestId, env, r2Id, workerOrigin)
              : null;

            if (!suzuriTexture) {
              // ポーリング3回未完了またはFAILED → フォールバック画像で継続するが運営に通知
              if (falRequestId) {
                await notifyDiscord(env.DISCORD_WEBHOOK_URL,
                  `fal.ai アップスケール未完了（base64フォールバック）\nrequestId=${falRequestId}\n3回×5秒ポーリングで完了せず。Cloudflareログを確認してください`);
              }
              // hiresImageData があればブラウザ側 2048px bicubic リサイズ版を優先（元画像より印刷品質が高い）
              const fallbackData = hiresImageData ?? imageData;
              suzuriTexture = `data:${mimeType};base64,${fallbackData}`;
              console.log(`[suzuri-create] base64フォールバック source=${hiresImageData ? "hires(2048px bicubic)" : "original"}`);
            }
            console.log(`[suzuri-create] texture type=${suzuriTexture.startsWith("data:") ? "base64" : "url"}`);
            let sr;
            try {
              sr = await createSuzuriProducts(suzuriTexture, theme, env, slugs ?? null, resolvedBackTexture, description ?? "", r2Id ?? null, guestSuzuriTag);
            } catch (e) {
              console.error(`[suzuri-create] right グループ失敗: ${e.message}`);
              return;
            }
            if (r2Id && env.IMAGE_BUCKET) {
              await _updateMetaOrRollback(env, r2Id, { materialIds: [sr.materialId], products: sr.products }, sr.materialId, "[suzuri-create] rightグループ");
            }
            console.log(`[suzuri-create] right グループ完了 slugs=${slugs?.join(",")}`);
          })());
          result = { queued: true, slugs };
        } else {
          // center グループ: 即時処理
          const suzuriTexture = `data:${mimeType};base64,${imageData}`;
          const suzuriResult = await createSuzuriProducts(suzuriTexture, theme, env, slugs ?? null, null, description ?? "", r2Id ?? null, guestSuzuriTag);
          if (r2Id && env.IMAGE_BUCKET) {
            await _updateMetaOrRollback(env, r2Id, {
              materialIds: [suzuriResult.materialId],
              products:    suzuriResult.products,
            }, suzuriResult.materialId, "[suzuri-create] centerグループ");
          }
          result = { products: suzuriResult.products, materialId: suzuriResult.materialId };
        }
      } else {
        return new Response("Not Found", { status: 404, headers: corsH });
      }

      return Response.json(result, { headers: corsH });
    } catch (err) {
      return Response.json(
        { error: err.message },
        { status: 500, headers: corsH }
      );
    }
  },
};
