# 将来拡張メモ

## 目次（2026-10追加）

見出しの括弧内の状態（未着手・議論中断・完了等）で探す。

- Cloudflare Workers AI移行調査（2026-05・完了・保留）
- リファクタリング候補（テスト容易性の改善）
- 将来の拡張に関する設計方針メモ
- 未使用だが将来有用な機能
- かなモード（ふりがな表示）設計メモ（2026-05・実装待ち）
- Playwright MCPによるUI検証・suzuri.jp調査の自動化（未着手・2026-06）
- health-check.jsへのFAL_KEY検証追加（未着手・2026-06）
- メインキャラクター「ニャンばー」「サリー」の導入（未着手・Issue #160・2026-08）
- fal.aiポーリングをCloudflare Queuesに移行する案（未着手・2026-08）
- 集客・マーケティング診断（2026-09）
- SUZURIセール関連: 自動反映ルール導入＋SNSセール告知バナー（2026-09・議論中断・未承認）
- 作品ごとのSEO/AIO対応（2026-10・保留・次回未定）
- 運用改善（2026-10-21の事象から・未着手）

## Cloudflare Workers AI移行調査（2026-05・完了・保留）

### 調査の背景

2026年4月のGemini API費用¥2,609削減を目的に、Cloudflare Workers AIへの移行可否を調査した。

### コストの主因（重要）

月額¥2,609の大部分はテキストトークン費ではなく**Google Search grounding費**と推定される。

```
プール生成Cron: 10並列 × 30日 = 300クエリ/月
ユーザー/research: 推定150クエリ/月
合計: ~450クエリ × $0.035/クエリ = $15.75/月 ≒ ¥2,400
```

残り¥200前後がテキストトークン費（入力~400 tokens + 出力~200 tokens/リクエスト）と画像生成費。

### 月間Gemini呼び出し数（実コード確認済み）

| 呼び出し元 | モデル | 月間回数 | 備考 |
| --- | --- | --- | --- |
| プール生成Cron（`0 15 * * *`）| `gemini-2.5-flash`系（自動選択） | 300回 | 10並列 × 30日 |
| Bot Cron（`0 22 * * 1-5`）| `gemini-2.5-flash-image` | 22回 | 画像生成のみ（プールヒット時はresearch不要） |
| ユーザー`/research` | 同上 | 不定（上限なし） | プールヒット時は呼ばれない |
| ユーザー`/generate` | 同上 | 不定（上限50回/日） | |

### Workers AI代替可否

| 機能 | 代替可否 | 理由 |
| --- | --- | --- |
| `handleResearch()`（テキスト＋検索） | **実質不可** | `google_search: {}`ツールがWorkers AIにない。Llamaで特定日の記念日を生成するとハルシネーションリスクが高い |
| `handleGenerate()`（画像生成） | 技術的には可だが意味なし | FLUXはPollinationsフォールバックとして**すでに実装済み**。Workerに移行しても品質は現在の「Gemini失敗時」と同等 |

### Workers AI画像生成のNeurons試算

```
FLUX.1 Schnell: ~580 neurons/画像

最大利用時: 50回/日 × 580 = 29,000 neurons/日
無料枠: 10,000 neurons/日
課金対象: 19,000 × $0.011/1,000 ≈ $0.21/日 ≈ ¥6,200/月（最大時）
```

最大利用時は現状¥2,609より**高コスト**になるリスクがある。

### 推奨アクション（未実施）

1. **Google AI Studio無料tierへの移行可否を確認する（優先度高）**
   - 現在のエンドポイント`generativelanguage.googleapis.com`はGoogle AI StudioのAPI
   - Free tier制限: 15 RPM・1,500 RPD・Google Search groundingが無料tierで使えるかどうかの確認が必要
   - 無料tierで使えれば¥0になる可能性がある（要Google Cloud Console確認）

2. **Workers AI移行は採算が合わない（不採用）**
   - researchの主コスト（Search grounding）は代替不可
   - 画像生成はPollinationsで無料フォールバック済み
   - 有料Workers AIは最大利用時に現状より高コスト

---

## リファクタリング候補（テスト容易性の改善）

### 判断基準（2026-05 議論で確定）

リファクタリングすべきシグナルは3つに限定する:

1. **テストできない関数が生まれた** → 純粋な計算部分を切り出して`_setXxxForTest`パターンで差し替え可能にする
2. **同じAPIエラーハンドリングが3箇所以上** → 共通ヘルパーに集約する（既存の動作を変えない）
3. **1ファイルが肥大化してCIが遅くなった** → 機能単位で分割する

「3箇所似ているから共通化したい」だけの動機・バグ修正のついでの周辺整理・将来拡張のための抽象化は行わない。

### bot.js の具体的なリファクタリング候補

#### 優先度高: `postToMastodon()` の切り出し（現在は無名IIFEが`Promise.allSettled`内に埋め込まれている）

**現状の問題:**

```js
// runBot() の内部 - 匿名IIFEのため独立テスト不可能
(env.MASTODON_INSTANCE_URL && env.MASTODON_ACCESS_TOKEN)
  ? (async () => {
      if (!env.MASTODON_INSTANCE_URL.startsWith("https://")) {
        throw new Error(`設定エラー...`);
      }
      const mediaId = await uploadMediaToMastodon(...);
      return postStatusToMastodon(...);
    })()
  : Promise.resolve(null),
```

Mastodonに問題が起きたとき（過去に苦戦した経緯）は、https://チェック・uploadMedia・postStatusのどのステップで失敗したかを独立テストで確認できない。`runBot()`全体を通した結合テストでしか検証できない。

**修正案:**

```js
// export して独立テスト可能にする
export async function postToMastodon(env, imageBytes, mimeType, altText, mastoText) {
  if (!env.MASTODON_INSTANCE_URL || !env.MASTODON_ACCESS_TOKEN) return null;
  if (!env.MASTODON_INSTANCE_URL.startsWith("https://")) {
    throw new Error(`設定エラー: MASTODON_INSTANCE_URL が https:// で始まっていません`);
  }
  const mediaId = await uploadMediaToMastodon(env.MASTODON_INSTANCE_URL, env.MASTODON_ACCESS_TOKEN, imageBytes, mimeType, altText);
  return postStatusToMastodon(env.MASTODON_INSTANCE_URL, env.MASTODON_ACCESS_TOKEN, mastoText, mediaId);
}
```

これにより `test-bot.mjs` で `globalThis.fetch` をモックして https://チェック・upload失敗・post失敗を独立してテストできる。

#### 優先度中: `buildBotDiscordMessages()` の切り出し（現在は`runBot()`内20行以上のインライン構築）

**現状の問題:**

`runBot()` の後半に 20行以上の `lines` 配列構築ロジックが埋め込まれており、Discord通知の文言を変えたときに正しく構築されるかを確認するには `runBot()` 全体を流す必要がある。

**修正案:**

```js
// 純粋関数として切り出し → test-bot.mjs で直接呼べる
export function buildBotDiscordMessages({ research, generated, bskyOk, bskyError, mastoOk, mastoSkipped, mastoError, dateStr, text, mastoText }) {
  // lines 構築 → { msg1, msg2 } を返す
}
```

引数はすべてプリミティブか単純なオブジェクトのため、外部APIモックなしにテストできる。

#### 優先度低: `uploadMediaToMastodon` / `postStatusToMastodon` の`_`-prefix export

現在はprivate関数のためpublic APIの`postToMastodon()`切り出し後に合わせて検討する。

### 着手タイミング

次にMastodon関連の修正が発生したタイミングで `postToMastodon()` の切り出しを一緒に行う（バグ修正のついでではなく、Mastodon関連タスクのついで）。`buildBotDiscordMessages()` はDiscord通知の文言変更タスクが来たタイミングで。

---

## 将来の拡張に関する設計方針メモ

### ユーザーによる記念日の自由入力（未実装・保留中）

現状は事前に用意された候補から選ぶ形のみ。自由入力を実装しない理由はCLAUDE.mdの「変えてはいけない設計判断」を参照。

将来検討する場合の前提条件:

1. このサービス専用のGoogleアカウントを作成し、そちらにGemini APIキーを移す（メインアカウントとリスク分離）
2. その上でサーバーサイドでの入力フィルタリング・文字数制限等を実装する

### SUZURIグッズ連携（未実装・実装予定）

#### 市場調査結果（2026-03時点）

- 売れ筋カテゴリ: Tシャツ（圧倒的首位）、ステッカー、スマホケース、缶バッジ、アクリルキーホルダー
- 売れるデザイン傾向: 猫・動物系が最強、ゆるかわ・シンプル、色数3色以内のワンポイント配置
- AI生成画像はSUZURI公式が容認スタンス（商用利用可のサービス使用が条件）
- 「水彩画風」は汎用的なスタイル指定であり著作権上問題なし

#### 想定するユーザーフロー

```text
Bluesky投稿（Bot）
  └→ リンクをクリック
      └→ Webページ（Web用画像を表示）
          ├→ 再作成ボタン
          ├→ 共有するボタン
          └→ グッズを買うボタン
              └→ 商品選択（ステッカー / 缶バッジ / アクリルキーホルダー / Tシャツ）
                  └→ 透過処理オプション（ステッカー・バッジ等で有効）
                      └→ SUZURIへ遷移
```

既存サイト（生成ボタン押下時）も同様に3種類の画像を生成してストレージに格納する。

#### 画像3種類の仕様

| 用途 | 仕様 | 備考 |
| --- | --- | --- |
| Bluesky用 | 現行のまま（1MB以内） | 実装済み |
| Web表示用 | 現行のまま | 変更不要 |
| グッズ用高画質 | SUZURI推奨3000×3000px以上 | Geminiの出力解像度確認が必要 |

#### ストレージ設計

- **Cloudflare R2**を使用（KVはバイナリ保存に不向き）
- 保持期間: **14日間**
- クリーンアップ: Cron Trigger起動時に14日以上前の画像を削除
- 期限切れアクセス時:「この記念日画像は期限が切れました」＋再作成ボタンを表示

#### SUZURI API連携

SUZURIアカウントがあれば即時利用可能（招待制ではない）。

- Developer Center（`https://suzuri.jp/developer`）にログイン状態でアクセスしAPIキーを取得する
- 認証: `Authorization: Bearer <APIキー>`ヘッダー
- レートリミット: レスポンスヘッダー `X-RateLimit-Limit` / `X-RateLimit-Remaining` / `X-RateLimit-Reset` で確認可能

```text
画像生成完了
  └→ POST /api/v1/materials（SUZURIに商品を動的生成）
      └→ レスポンスのproducts[].sampleUrlを「グッズを買う」ボタンのリンクに使う
```

**POST /api/v1/materials リクエスト仕様:**

```json
{
  "texture": "https://example.com/image.png",
  "title": "タイトル（任意）",
  "products": [
    {
      "itemId": 1,
      "price": 594,
      "published": true
    }
  ]
}
```

| フィールド | 型 | 必須 | 説明 |
| --- | --- | --- | --- |
| `texture` | string | 必須 | 画像のURLまたはbase64データURI（どちらも可） |
| `title` | string | 任意 | マテリアルのタイトル |
| `products[].itemId` | integer | 必須 | アイテム種別ID（`GET /api/v1/items`で確認） |
| `products[].price` | integer | 任意 | トリブン（クリエイター利益額）。0〜5000の範囲。商品ごとに個別設定 |
| `products[].published` | boolean | 任意 | `true`=公開、`false`=非公開 |

**POST /api/v1/materials レスポンス仕様（重要フィールド）:**

| フィールド | 説明 |
| --- | --- |
| `material.id` | 作成されたマテリアルID（DELETE時に使用） |
| `products[].sampleUrl` | SUZURIの商品詳細ページURL（「グッズを買う」ボタンのリンク先） |
| `products[].sampleImageUrl` | グッズのプレビュー画像URL（WebP形式） |
| `products[].pngSampleImageUrl` | グッズのプレビュー画像URL（PNG形式） |
| `products[].item.id` | アイテム種別ID |
| `products[].item.humanizeName` | アイテム名（日本語、例: `"スタンダードTシャツ"`） |

**アイテムID一覧（2026-03確認済み）:**

| itemId | name（英語スラッグ） | 商品名 |
| --- | --- | --- |
| 1 | `t-shirt` | スタンダードTシャツ |
| 11 | `sticker` | ステッカー |
| 17 | `can-badge` | 缶バッジ |
| 147 | `acrylic-keychain` | アクリルキーホルダー |

注意: APIの`name`フィールドは英語スラッグ（`"t-shirt"`等）を返す。日本語名ではフィルタリングできない。全件は`GET /api/v1/items`または`scripts/test-suzuri-api.mjs`（Step 1）で確認できる。

**マテリアル削除:**

```text
DELETE /api/v1/materials/{material_id}
```

テスト後の商品削除や、7日経過したマテリアルのクリーンアップに使用する。

#### SUZURIショップ設定（完了済み・2026-03）

- **ショップ名**: にゃんむす / **アカウント**: nyanmusu
- **Webサイト**: `https://hiroshikuze.github.io/anniversary-cat-worker/`
- 表示項目: グッズのみON（デジタルコンテンツ・コミッション・デザイン等はOFF）
- トリブン: ベース価格の30%（`worker/suzuri.js` `SUZURI_TORIBUN`で定義）

| 商品 | ベース価格 | トリブン（30%） | 参考販売価格 | 備考 |
| --- | --- | --- | --- | --- |
| スタンダードTシャツ | 2,200円 | 660円 | 2,860円 | 2026-04-23改定（+220円）。次回APIで要確認 |
| ステッカー | 466円 | 139円 | 605円 | 2026-04確認済み（exemplary: Mホワイト） |
| 缶バッジ | 720円 | 216円 | 936円 | 2026-04確認済み（exemplary: 75mmホワイト） |
| アクリルキーホルダー | 1,009円 | 302円 | 1,311円 | 2026-04確認済み（exemplary: 50x50mmクリア） |

ベース価格はSUZURI側の改定で変わる場合がある。変わった場合は`SUZURI_BASE_PRICES`の値を`GET /api/v1/items`の各商品exemplaryバリアントの`price`フィールドで更新する。

- 振込先申請（「金にする」ボタン）は実際に売れてから対応

#### 透過処理

背景除去には外部API（remove.bg等）が必要。追加コスト・処理時間が発生するため後回しでよい。Tシャツは透過不要なので商品種別によって制御する。

---

### fal.ai ESRGANアップスケーリング（実装済み・ctx.waitUntil()方式で有効化）

#### 目的

Gemini生成画像（通常1024px前後）をSUZURI印刷に適した解像度に引き上げ、Tシャツ等の印刷品質を改善する。SUZURI推奨3000×3000px以上には届かないが、2048px（2倍）でも元画像比で品質が改善する。

#### 現状ステータス（2026-04）

`worker/fal.js`として実装済み。Queue API方式を採用（`queue.fal.run`）。

#### モデル選定経緯（2026-04）

当初AuraSR（4倍）を採用していたが、1024px入力→4096px PNG≈24MBとなりSUZURIの20MB上限を常に超過し、結果的にbase64フォールバック（元画像）になっていた。ESRGAN（2倍）に切り替えることで1024px→2048px PNG≈6MBとなり安定してSUZURIに高解像度登録できる。

| モデル | 出力 | 1024px入力時サイズ | 速度 | 採否 |
| --- | --- | --- | --- | --- |
| AuraSR（4x） | 4096px PNG | ~24 MB ❌ SUZURI超過 | 3.2秒 | 廃止 |
| AuraSR `upscaling_factor=2` | 4096px PNG（パラメーター無視） | ~24 MB ❌ | 3.2秒 | 廃止 |
| **ESRGAN（2x）** | **2048px PNG** | **~6 MB ✅** | **3.2秒** | **採用** |
| Clarity Upscaler（2x） | 2048px PNG | ~6 MB ✅ | 9.6秒 | 遅いため不採用 |

#### アーキテクチャ（Queue API + ctx.waitUntil()方式）

フロントエンドが2リクエストを並列送信し、ユーザーの待ち時間を最小化する。

```text
【Request A】slugs=["can-badge","acrylic-keychain"]（bottom-center画像・fal.aiなし）
  → Worker が即時SUZURI登録 → 即返答（products含む）
  → r2Id付きで呼び出し → R2 meta.json に products を書き込む

【Request B】slugs=["t-shirt","sticker"]（bottom-right画像・fal.ai挑戦）
  フロント送信前: Canvas imageSmoothingQuality:"high" で 2048px にリサイズ（hiresImageData）
  → { imageData: 1024px, hiresImageData: 2048px bicubic } を送信
  → fal.ai Queue に imageData(1024px) でジョブ投入（<1s）→ request_id を R2 meta.json に保存
  → 即返答（{ queued: true }）← ユーザーを待たせない
  → ctx.waitUntil() バックグラウンド:
      queue ステータスを5秒間隔で最大3回ポーリング（15秒）
      15秒以内に完了 → CDN URL → R2 hires.png → Worker URL → ESRGAN 2048px SUZURI登録
      完了しない → hiresImageData(2048px bicubic) でSUZURI登録（~3秒、計~20秒で完了）
  → R2 meta.json に products をスラッグ単位でマージ

  ※ hiresImageData を fal.ai に投入しない理由: 2048px 入力 → ESRGAN 2x → 4096px PNG ≈ 24MB で
    SUZURI 20MB上限を超過するため。imageData(1024px) を fal.ai 用に維持する。

【フロントエンドのポーリング】
  → Request B の queued:true を受け取ったら polling 開始
  → GET /meta/{r2Id} を5秒間隔で最大12回（60秒）確認
  → products に t-shirt エントリが現れたらボタンを有効化（通常~20秒で完了）
  → 60秒超過かつ meta.falRequestId あり → GET /resume-hires/{r2Id} を呼ぶ（安全網）
```

#### /resume-hires/:id エンドポイント（安全網）

ctx.waitUntil()が途中終了した稀なケース向け。フロントの60秒ポーリングが失敗した後に呼ばれる。

| レスポンス | 意味 |
| --- | --- |
| `{ products: [...] }` | 登録完了（t-shirt既存 or 今回登録成功） |
| `{ stillProcessing: true }` | fal.ai がまだ処理中（CDN TTL内なら後で再試行も可） |
| `{ error: "..." }` | 画像データなし等の致命的エラー |

処理順序: ①t-shirt重複チェック（既存なら即返却）→ ②fal.ai queue結果取得 → ③R2オリジナル画像でbase64フォールバック → ④SUZURI登録

#### ポーリング中のボタン表示

| 状態 | t-shirt / sticker ボタン |
| --- | --- |
| queued中 | 「準備中…」グレーアウト（クリック不可） |
| 登録完了（通常~20秒） | 通常のSUZURI遷移ボタン |
| 60秒タイムアウト→resume完了 | 通常のSUZURI遷移ボタン |
| resume→stillProcessing | 「準備できませんでした」（クリック不可） |

#### productsマージロジック（r2-storage.js）

2グループが別々にmeta.jsonを更新するため、`updateMetaInR2` にスラッグ単位のマージを追加。

```text
既存: [{ slug: "can-badge", ... }, { slug: "acrylic-keychain", ... }]
新規: [{ slug: "t-shirt", ... }, { slug: "sticker", ... }]
→ Map by slug で upsert → 全4件になる
```

`materialId`は2グループそれぞれの`createSuzuriProducts()`呼び出しで別々に発行される（画像1件につきSUZURI側マテリアルは2つ作成される）。R2メタは`materialIds`（配列）で両方を蓄積し、14日後のクリーンアップで全件削除する（2026-06修正・旧設計では片方のみ保持しクリーンアップ漏れが発生していた）。

#### GET /meta/:id エンドポイント

ポーリング専用の軽量エンドポイント。`/image/:id` と異なり画像データを含まないため、ポーリングのトラフィックを最小化できる。

```json
{ "theme": "...", "products": [...], "materialIds": [123, 456], "createdAt": "..." }
```

#### 技術仕様

| 項目 | 内容 |
| --- | --- |
| 使用モデル | `fal-ai/esrgan`（2倍アップスケール） |
| 出力解像度 | 1024px → 2048px PNG（≈6MB・SUZURI 20MB上限内） |
| レイテンシ | 実測 ~3.2秒（Queue API経由） |
| 入力 | base64 data URI（フロントCanvas合成後のJPEG） |
| API方式 | Queue API（`queue.fal.run`）。submitFalJob()でジョブ投入→getFalResult()で結果取得 |
| 出力 | CDN URL（R2経由でSUZURIに渡す） |
| Cloudflare Workers対応 | Cloudflare AI Gatewayと公式統合済み ✅ |
| 認証 | `Authorization: Key <FAL_KEY>` ヘッダー |
| 料金 | 従量課金（残高不足の場合はstatus=403） |

#### 必要なシークレット

| シークレット名 | 登録先 | 状態 |
| --- | --- | --- |
| `FAL_KEY` | Cloudflare Workers（設定 → 変数とシークレット） | 登録済み |
| `FAL_KEY` | GitHub Actions（Settings → Secrets → Actions） | 登録済み |

取得先: `fal.ai` ダッシュボード → API Keys → Add key

#### 注意事項

- `FAL_KEY`未設定時はアップスケールをスキップして元画像でSUZURI登録する（best-effortで継続）
- CDN URLを直接SUZURIに渡す設計（base64変換はしない）→ Workers CPU時間節約
- 残高不足時はstatus=403「Exhausted balance」エラー → Discordに通知＋`fal.ai/dashboard/billing`でチャージ
- ジョブFAILED時・ポーリング未完了base64フォールバック時・出力20MB超時もDiscordに通知
- fal.aiのクレジット残高をREST APIで事前取得するエンドポイントは非公開のため、0になった時点（403）でのみ通知が届く
- bluesky-bot.jsの`runBot()`ではfal.ai呼び出しは引き続き無効（scheduledハンドラーではctx.waitUntil()の効果が限定的）

---

### 共有URL機能（未実装・実装予定）

#### 概要

ユーザーが生成した画像にも`?id=user/{uuid}`付きの共有URLを付与し、そのURLを受け取った人が同じ画像・SUZURIグッズ購入画面を見られるようにする。

#### ボタン仕様（共有URLから遷移した場合）

| ボタン | 動作 | 備考 |
| --- | --- | --- |
| 「✨ 新しく生成」 | `startResearch()`呼び出し | 通常の「🔄 もう一度生成」と差し替え |
| 「共有する」/「保存する」 | 現行のまま | `?id=`付きURLを共有 |
| SUZURIグッズ4ボタン | 現行のまま | `data.products`があれば表示 |
| ~~「グッズを生成」~~ | **非表示** | `data.products`がある場合は重複作成防止のため非表示 |

- `bot/YYYY-MM-DD`（Bluesky経由）と`user/{uuid}`（ユーザー共有）の両方に適用
- `loadSharedImage()`実行時にフラグを立てて出し分け

#### SUZURI重複作成の防止

- 判定基準: R2 meta.jsonの`products`フィールドの有無（SUZURIのAPIは「登録済み確認」エンドポイント非提供）
- `data.products?.length > 0`の場合はグッズ生成ボタンを非表示にする

---

### 他プラットフォームへの自動投稿（2026-05 調査・不採用）

#### Instagram

Meta Content Publishing API（Graph API）で画像投稿は技術的に可能。ただし以下の理由でコストが高く不採用とした。

- Facebookページと紐づいたInstagramビジネス/クリエイターアカウントが必須（`@nyanmusu.bsky.social`とは別アカウント）
- Metaデベロッパーアプリ作成＋`instagram_content_publish`スコープのMetaアプリレビュー（数週間〜）が必要
- レート制限: 25件/日（実用上は問題なし）

将来的に専用Instagramアカウントを取得し、アプリ審査を通過した場合に再検討する。

#### mixi2

2024年12月リリースの新プラットフォーム。外部向け自動投稿APIが公開されているか2026年5月時点で未確認（サンドボックスからのfetchがブロックされため公式ドキュメントを直接確認できていない）。APIが公開されれば検討する。

---

### 将来の改善アイデア（検討中・未実装）

#### バックアップCron追加によるBot発火信頼性向上（2026-05・未実装）

Cloudflare WorkersのCronは「ベストエフォート」配信であり、まれに発火しないケースがある（2026-05-21の実例：`0 22 * * 1-5`エントリが当日のCronイベント履歴に存在しなかった。Discord通知が届かず、手動トリガーで復旧）。

##### 課題

- Bot CronとリサーチプールCronが1日1回しか発火しない設計のため、未発火の場合はその日のBluesky投稿が欠ける
- 現在は`POST /bot/manual-run?dryRun=false`（`X-Bypass-Token`保護）で代替できるが、毎回人的対応が必要（2026-09追記・Bug#40: 従来案内していたCloudflareダッシュボードからの「Scheduled」手動送信は、監査ログ・Cronイベントログいずれにも記録が残らず実行者を特定できない事故を起こしたため廃止し、このエンドポイントに統一した。詳細は`.claude/rules/testing.md`の「Botの手動テスト・手動復旧」参照）

##### 提案する解決策（案A: バックアップCron追加）

`wrangler.toml`に`"30 22 * * 1-5"`（7:30 JST）を追加し、`runBot()`の冒頭に冪等チェックを追加する。

```toml
# wrangler.toml
crons = ["0 15 * * *", "0 22 * * 1-5", "30 22 * * 1-5"]
#                                        ^^ 7:30 JST バックアップ（1回目が発火しなかった場合のみ実行）
```

`runBot()`冒頭（`findAvailableR2Id()`の前）に追加:

```js
// 当日の bot/YYYY-MM-DD に投稿済みフラグがあれば二重投稿をスキップ
const existingMeta = await getMetaFromR2(env.IMAGE_BUCKET, `bot/${jstDateISO}`);
if (existingMeta && existingMeta.blueskyPostUri) {
  console.log(`[bot] 本日のBot投稿は完了済み（${jstDateISO}）・スキップ`);
  return;
}
```

二重投稿防止には`blueskyPostUri`フィールドをR2メタに保存することが前提。現状このフィールドが保存されているか`worker/bot.js`の`saveToR2()`呼び出し箇所を確認してから実装する。

**トレードオフ:**

| 項目 | 内容 |
| --- | --- |
| 最大遅延 | 発火失敗時に最大30分遅れて投稿される |
| 二重投稿リスク | `blueskyPostUri`チェックで防止。フィールド未保存の場合は二重投稿になるため要確認 |
| コスト | 追加Cronは月22回発火分のCPU時間（ほぼ無視できる） |
| 実装工数 | `wrangler.toml`1行＋`runBot()`5〜8行＋テスト追加 |

##### 案B: トリプル発火（7:00 + 7:30 + 8:00 JST）

`"30 22 * * 1-5"` + `"0 23 * * 1-5"`（3点発火）。統計的に2回以上ミスする確率は極めて低く（Cloudflare公式は「まれに1回ミス」という水準）、案Bは過剰な可能性がある。

##### 着手条件

- Cron未発火が再発した場合（2回以上の証拠がたまったら優先度を上げる）
- または現行の手動復旧コストが高くなった場合

---

#### 外部記念日データソース調査結果（2026-04・補助的利用の検討）

補助的な記念日情報源として以下の2ソースを調査した。

**重要な注意**: サンドボックス環境からja.wikipedia.orgへのfetchが403でブロックされたため、Wikipedia APIに関する情報はエージェントの学習データ由来であり、公式ドキュメントを直接確認できていない。実装前に公式ドキュメント（`mediawiki.org/wiki/API:Main_page`、`api.wikimedia.org`）で再確認すること。

##### 1. Wikipedia MediaWiki API

| 項目 | 内容 |
| --- | --- |
| ライセンス | CC BY-SA 4.0（クレジット表記・ShareAlike必須） |
| 商用利用 | 可 |
| レート制限 | 500リクエスト/時/IP（非認証）、5,000リクエスト/時（Personal API Token） |
| User-Agent | 必須。未設定または汎用値は403。`NyanversaryBot/1.0 (URL; email)`形式で設定 |

**致命的な問題点:**

- REST v1 `/page/summary/`の`extract`フィールドに記念日セクションは含まれない。Action API（wikitext全文取得）が必要
- wikitextのパースが複雑（`[[リンク]]`・`{{テンプレート}}`の除去、セクション番号変動への対応）
- `onthisday/holidays` APIは日本語版の記念日を構造化データで返さない（英語版専用）
- Cloudflare WorkersはIPが共有のため、500リクエスト/時の枠を他Workerと奪い合うリスク
- 日によって記念日の掲載数が0〜10件以上とばらつく

**補助的活用案**: `sourceUrlKind=none`（検索証拠ゼロ）のエントリをWikipedia日付記事で照合し、記載があればWikipedia URLをsourceUrlとして採用する二次検証に利用できる。ただし実装コストが高く、Geminiのトレーニングデータ自体がWikipediaを含むため循環的な検証になるという限界もある。

##### 2. 内閣府 祝日CSV / @holiday-jp

| 項目 | 内容 |
| --- | --- |
| ライセンス | 政府標準利用規約（CC BY 4.0相当）、出典明記必須 |
| フォーマット | Shift-JIS CSV・15〜25KB・2026〜2027年分収録 |
| Workers対応 | `TextDecoder('shift-jis')`で対応可能 |

**致命的な制限**: 国民の祝日のみ収録。「カレーの日」「大仏の日」のような記念日は一切含まれない。記念日リサーチの補助にはならない。

**有用な用途**:「祝日当日にボットを休止する」「祝日であることをDiscord通知に付記する」等の祝日判定に限定して使える。

**推奨実装**: 内閣府サーバーへの直接アクセス可否が未確認のため、`@holiday-jp/holiday_jp` npmパッケージ（MIT・2050年までのデータをバンドル・約211KB・ネットワーク不要）が安全。

##### 総合結論

`google-search-fallback`率74.3%は外部ソース追加より以下の方法でコスト対効果高く対処できる:

1. 並列生成数を10件→15〜20件に増やす
2. `handleResearch()`プロンプトを強化してGeminiにsourceUrlを付けさせやすくする

外部ソースを追加するとしても、記念日リサーチへの直接的な貢献は限定的。`@holiday-jp`は祝日判定など別用途に、Wikipedia APIは二次検証として、それぞれ限定的に使うのが現実的。

#### ゲストランダム参加機能（実装済み・2026-04）

メインの猫に加えて、`GUEST_ANIMAL_PROBABILITY`（10%）の確率でゲスト動物がもう1匹登場する演出。

- **実装場所**: `worker/index.js` `pickGuestAnimal(mainPersona, rand)`（export済み）
- **戻り値**: `{ appearance: string, personality: string, guardianModifier: string|null }` or `null`
- **感情**: 主人公と同じ感情を共有する（独立抽選しない）
- **Discord通知**: ゲスト登場時に`🐾 ゲスト外見:`・`🐾 ゲスト性格:`の2行を追加
- **No.8子猫の特例**: `guardianModifier`（`"calmly watching over the kitten nearby"`）を主人公の性格に追記し、`handleGenerate()`が`effectivePersonality`として両プロンプトに渡す

##### ゲスト種別とパラメーター（2026-04 実装確定）

| No | ゲスト種別 | 毛柄方針 | 性格方針 |
| --- | --- | --- | --- |
| 1〜6 | 犬・ウサギ・パンダ・ペンギン・豚・鶏 | 種固有の1〜2択（定数化） | 動物固有の1行（その動物らしさ優先） |
| 7 | 似た年齢の猫（兄弟/友人） | 同系・対照・ランダムから確率抽選 | 主人公と独立抽選 |
| 8 | 子猫（主人公が親/師匠） | 主人公と同系優遇 | 好奇心旺盛固定。**主人公側プロンプト変更あり** |

##### 動物ゲスト（No.1〜6）の設計方針（実装済み）

- **毛柄**: 種ごとに代表色・模様を定数化。確定値は「確定事項」セクション参照
- **性格**: 動物固有の1行（`personality`定数）で固定。猫の5タイプはそのまま当てはめない
- **ウサギのみ**: 品種（3種）×毛色（3種）を独立抽選（最大9通り）

##### 猫ゲスト（No.7）似た年齢の猫（実装済み）

毛柄の選び方で関係性のニュアンスが変わる。確率比は `COMPANION_CAT_COAT_WEIGHTS`（同系60・対照30・ランダム10）で定義済み。

| 毛柄の選び方 | 確率 | appearance（実装値） |
| --- | --- | --- |
| 同系 | 60% | `"a companion cat with a matching coat to the main cat, sitting together as close friends"` |
| 対照 | 30% | `"a companion cat with contrasting markings, sharing the scene as a friendly pair"` |
| ランダム | 10% | `"another cat with a distinct coat, joining the scene as a companion"` |

性格（personality）は `COMPANION_CAT_PERSONALITIES`（3種）からランダム選択（`rand`引数経由・テスト可能）:

- `"sitting calmly, sharing the scene with gentle companionship"`
- `"watching curiously with bright eyes, attentive and present"`
- `"relaxed and at ease, a quiet friendly presence"`

##### 子猫ゲスト（No.8）の特殊性（実装済み）

他の動物ゲストと異なり、**主人公側のプロンプトも変更が必要**な唯一のパターン。

- **子猫側**:
  - 毛柄: mainPersonaがある場合は`"a tiny kitten with a matching coat to the main cat"`、nullなら`"a tiny fluffy kitten"`
  - 性格: `"leaning forward with wide curious eyes, captivated by everything"`（`KITTEN_PERSONALITY`定数）
- **主人公側**:
  - `guardianModifier = "calmly watching over the kitten nearby"`（`KITTEN_GUARDIAN_MODIFIER`定数）
  - `handleGenerate()`で`effectivePersonality = "${personality}, ${guardianModifier}"`として追記（上書きではない）

##### 確定事項（2026-04-23）

1. **猫ゲスト（No.7）の毛柄確率比**: 同系60・対照30・ランダム10
2. **子猫（No.8）の主人公プロンプト変更**: 既存の性格プロンプトに保護者修飾を追記（完全上書きしない）
3. **ゲスト全体確率**: `GUEST_ANIMAL_PROBABILITY`定数で定義し、必要に応じて修正可能にする

##### 確定事項（2026-04-27）

1. **CAT_PERSONALITIES に「丸まってうとうと」を追加（weight 7）**
   - desc: `"curled up softly, head gently drooping in a cozy drowsy nap"`
   - 追加後の合計weight: 117（各比率は下記）
   - 見つめる・寄り添う35/117=29.9%、テーマに手を伸ばす30/117=25.6%、好奇心旺盛25/117=21.4%
   - 丸まってうとうと7/117=6.0%、セルフグルーミング7/117=6.0%、ツンデレ3/117=2.6%、おまかせ10/117=8.5%

2. **犬ゲストのバリアント確定**（SNS人気データを基に選定）

   | 犬種 | バリアント | 根拠 |
   | --- | --- | --- |
   | ゴールデンレトリーバー | `"golden retriever"` 1種 | 毛色バリアント不要 |
   | 柴犬 | `"red shiba inu"` / `"black-and-tan shiba inu"` / `"cream shiba inu"` | Instagram日本No.1「まる」は赤柴。クリームはSNS人気上昇中 |
   | フレンチブルドッグ | `"brindle French Bulldog"` / `"pied French Bulldog"` | ブリンドルが人気1位、パイドが2位。Instagram世界ハッシュタグ数1位犬種 |

   - 白柴はソフトバンクお父さん犬（実際は**北海道犬**）との混同注意。クリーム柴として収録
   - 北海道犬は別途追加しない（犬種数過多を避ける）

3. **ウサギゲストのバリアント**（確定・2026-04-27）
   - 品種: ネザーランドドワーフ / ホーランドロップ / ミニレッキスの3種
   - 毛色: 栗色（chestnut）/ クリーム（cream）/ 混合（mixed）の3種
   - 組み合わせ方: 品種と毛色を**独立抽選**（最大9通り）。全組み合わせが実在する毛色のため問題なし
   - プロンプト例: `"chestnut Netherland Dwarf rabbit"` / `"cream Holland Lop rabbit"` / `"mixed Mini Rex rabbit"` など

4. **その他動物ゲストの確定事項**（2026-04-28）

   | 種別 | バリアント（確定） | 性格（固定） |
   | --- | --- | --- |
   | パンダ | `"giant panda cub"` 1種（固定） | `"sitting peacefully nearby, watching the cat with calm gentle eyes, relaxed and unhurried"` |
   | ペンギン | `"emperor penguin chick"` / `"little blue penguin"` 2種 | `"waddling cheerfully with flippers out, sociable and bright-eyed"` |
   | 豚 | `"pink miniature pig"` / `"black and white spotted miniature pig"` 2種 | `"trotting over with snout twitching, cheerful and friendly"` |
   | 鶏（成鳥） | `"fluffy white Silkie chicken"` / `"colorful bantam rooster"` 2種 | `"pecking nearby and tilting head sideways with sharp curious eyes"` |
   | 鶏（ひよこ） | `"tiny fluffy yellow baby chick"` 1種 | `"toddling unsteadily with tiny wings flapping, wide-eyed and curious"` |

   **犬ゲスト（確定・別掲）:**
   - バリアント（6種ランダム）: `"golden retriever"` / `"red shiba inu"` / `"black-and-tan shiba inu"` / `"cream shiba inu"` / `"brindle French Bulldog"` / `"pied French Bulldog"`
   - 性格（固定）: `"friendly and energetic, approaching the cat with enthusiasm"`

   **ウサギゲスト（確定・別掲）:**
   - 品種（3種・独立抽選）: `"Netherland Dwarf rabbit"` / `"Holland Lop rabbit"` / `"Mini Rex rabbit"`
   - 毛色（3種・独立抽選）: `"chestnut"` / `"cream"` / `"mixed"`
   - 性格（固定）: `"hopping close with nose twitching and big curious eyes"`

#### 事前リサーチプール方式（実装済み・2026-04）

ハルシネーション対策として、毎日深夜に翌日（当日）の記念日候補を複数件生成・フィルタリングしてR2に保存し、ボット投稿・ユーザー手動操作の両方でそのプールから選択する方式。

##### 背景・動機

- 現行は「リサーチ → 生成 → 投稿」を1回のCron実行内で完結させるため検証時間ゼロ
- `sourceUrlKind=google-search-fallback`（根拠URLなし）のまま投稿される事例が発生（2026-04-21: 東京スカイツリータウン開業14周年のハルシネーション）
- 複数候補をフィルタリングすることで「全件がハルシネーション」の確率を下げられる
- ユーザーの手動操作時も同じプールを使うため品質向上効果がサービス全体に波及する

##### 確定した設計決定（2026-04-22 実測・議論により確定）

| 項目 | 決定値 | 根拠 |
| --- | --- | --- |
| 生成方式 | **シングル並列方式**（バッチ方式は却下） | バッチはgrounding全候補共通→個別フィルター不能。`scripts/test-gemini-research-batch.mjs`で実証 |
| 並列生成件数 | **10件** | dedup+filter後平均2.4件（7日間実測）。季節補充込み |
| Cron時刻 | **0:00 JST = `0 15 * * *`（UTC）** | 毎日実行。週末ユーザーアクセスにも対応 |
| フィルタリング基準 | **①`none`除外 ②theme重複除去** | ①: Gemini 2.5以降`groundingChunks`が返らず`google-search-fallback`が常態化したため2026-05に緩和。`none`（検索証拠ゼロ）のみ除外。②: 4/20実測で郵政記念日3件・ネモフィラ2件の重複あり |
| `vertexaisearch-skipped`の扱い | **フィルター対象外（保持）** | groundingは存在する。URLが表示できないだけで内容は根拠あり |
| 事前算出フィールド | **theme/description/visualHint/kanjiChar/foodItem/sourceUrl全件** | 現行`handleResearch()`出力構造をそのまま利用 |
| 猫ペルソナ・性格・感情 | **generate時にランダム抽選（変更なし）** | テーマ依存でなく毎回異なる猫を出す設計を維持 |
| 記念日の使い回し | **OK（poolは枯渇しない）** | poolはキューでなくサンプリング母集団。複数ユーザーが同テーマを選んでも問題なし |
| ユーザーの「もう一度」体験 | **同日プール内でランダム選択** | テーマが変わる回数は候補数が上限（許容済み） |
| 最低件数閾値 | **3件未満でSEASONAL_FLOWERS補充** | 日本に花のない月はないため常に最低1件保証 |
| 季節の花選択確率 | **`SEASONAL_FLOWER_SELECT_PROBABILITY = 0.10`（10%）** | 非fallbackエントリが存在する場合のみ適用。fallbackのみの場合は100% |
| プールのR2キー | **`research-pool/YYYY-MM-DD`** | 既存の`bot/`・`user/`と分離。保持期間1〜2日で十分 |
| Discord通知 | **pool生成完了後に件数・filter結果を通知** | 毎日の品質モニタリング |
| コスト | 固定で1日10回のGemini呼び出し（リアルタイムと比べて変動なし） | バッチ実測で試算済み |

##### プロンプト修正が必要な箇所（実装前に適用）

現行の`handleResearch()`プロンプトに2箇所の修正が必要。

**①速報ニュース・災害の除外**（現行Botにも同リスクあり）:

```js
// 現在
`日本の記念日・季節の花・重要なイベントを調べ`

// 修正後
`日本の記念日・季節の行事・季節の花を調べ（速報ニュース・災害・事故・訃報は除く）`
```

**②descriptionへの日付文字列混入を防止**:

```js
// 修正後（descriptionフィールドの指示に追記）
`"description":"50文字以内の説明（日付・曜日は含めない）"`
```

**注意**: ①の修正はプール方式に限らず現行Botにも即時適用すべき。過去に三陸沖地震（実在の速報）がGemini候補に入り込んだことを確認済み（`google-search-fallback`フィルターでは除外できない）。

##### SEASONAL_FLOWERS 定数（最低件数保証・確定版）

フィルタリング後に3件未満になった場合の補充用。半月単位の日付範囲で定義。
月単位より粒度が細かいため、季節感がより正確に反映される。
苔（6月下旬）・銀杏（12月上旬）は京都の季節感に基づく。

各エントリは`visual`フィールドを持つ。`visualHint`生成テンプレートを`"${name} flowers, ... soft petals, ..."`で固定していたところ、苔・紅葉・銀杏・千両のように花を咲かせない（または花が主役でない）季節要素にも「flowers」「soft petals」と指示してしまい、画像生成モデルが実際の見た目と矛盾するビジュアル（例: 苔のテーマで桜の花びらが舞う）を補完する不具合があった（Bug#25参照）。`visual`は各要素の実際の見た目（花・葉・実等）をASCII英語で個別に記述し、テンプレートの一括適用を廃止する。

```js
// [MM-DD, MM-DD] の範囲で当日がどの区間か判定して flower_name / visual を返す
const SEASONAL_FLOWERS = [
  { startMd: "01-01", endMd: "01-15", name: "寒椿",   visual: "winter camellia blossoms, deep red petals, snow-dusted garden" },
  { startMd: "01-16", endMd: "01-31", name: "水仙",   visual: "narcissus flowers, white and yellow blooms, winter garden" },
  { startMd: "02-01", endMd: "02-14", name: "蝋梅",   visual: "wintersweet blossoms, pale yellow flowers, bare winter branches" },
  { startMd: "02-15", endMd: "02-28", name: "梅",     visual: "plum blossoms, pink and white flowers, early spring branches" },
  { startMd: "03-01", endMd: "03-15", name: "菜の花", visual: "rapeseed flowers, bright yellow blooms, spring countryside field" },
  { startMd: "03-16", endMd: "03-31", name: "彼岸桜", visual: "higan cherry blossoms, soft pink petals, drifting spring breeze" },
  { startMd: "04-01", endMd: "04-15", name: "染井吉野", visual: "cherry blossoms, pink petals falling, Japanese garden breeze" },
  { startMd: "04-16", endMd: "04-30", name: "藤",     visual: "wisteria flowers, hanging purple clusters, trellis garden" },
  { startMd: "05-01", endMd: "05-15", name: "杜若",   visual: "iris flowers, purple blooms, pond-side garden" },
  { startMd: "05-16", endMd: "05-31", name: "皐月",   visual: "satsuki azalea blossoms, vivid pink flowers, garden hedge" },
  { startMd: "06-01", endMd: "06-15", name: "紫陽花", visual: "hydrangea flowers, blue and purple blooms, rainy season garden" },
  { startMd: "06-16", endMd: "06-30", name: "苔",     visual: "lush green moss, mossy stones, quiet shaded garden" },       // 西芳寺（苔寺）が見頃。花ではないため flowers/petals を含めない
  { startMd: "07-01", endMd: "07-15", name: "蓮",     visual: "lotus flowers, pink blooms, pond with green leaves" },
  { startMd: "07-16", endMd: "07-31", name: "桔梗",   visual: "balloon flowers, purple star-shaped blooms, summer garden" },
  { startMd: "08-01", endMd: "08-15", name: "向日葵", visual: "sunflowers, bright yellow blooms, summer field" },
  { startMd: "08-16", endMd: "08-31", name: "百日紅", visual: "crape myrtle blossoms, vivid pink flowers, late summer garden" },
  { startMd: "09-01", endMd: "09-15", name: "萩",     visual: "bush clover flowers, small purple-pink blooms, autumn garden" },
  { startMd: "09-16", endMd: "09-30", name: "彼岸花", visual: "red spider lilies, vivid red blooms, autumn rice field" },
  { startMd: "10-01", endMd: "10-15", name: "秋桜",   visual: "cosmos flowers, pink and white blooms, autumn breeze field" },
  { startMd: "10-16", endMd: "10-31", name: "金木犀", visual: "fragrant olive blossoms, tiny orange flowers, sweet autumn scent" },
  { startMd: "11-01", endMd: "11-15", name: "菊",     visual: "chrysanthemum flowers, layered autumn blooms, garden display" },
  { startMd: "11-16", endMd: "11-30", name: "紅葉",   visual: "autumn maple leaves, red and gold foliage, falling leaves" },   // 葉であり花ではない
  { startMd: "12-01", endMd: "12-15", name: "銀杏",   visual: "ginkgo leaves, golden fan-shaped foliage, tree-lined avenue" }, // 京都では12月上旬まで見頃。葉であり花ではない
  { startMd: "12-16", endMd: "12-31", name: "千両",   visual: "nandina red berries, glossy green leaves, winter garden" },     // 実であり花ではない
];

// 当日の MM-DD を取得して該当エントリの flower_name を返す
function getSeasonalFlower(dateStr) {
  const md = dateStr.slice(5); // "YYYY-MM-DD" → "MM-DD"
  return SEASONAL_FLOWERS.find(e => md >= e.startMd && md <= e.endMd)?.name ?? "梅";
}

// 当日の MM-DD を取得して該当エントリの visual（visualHint用ASCII記述）を返す
function getSeasonalFlowerVisual(dateStr) {
  const md = dateStr.slice(5);
  return SEASONAL_FLOWERS.find(e => md >= e.startMd && md <= e.endMd)?.visual
    ?? "plum blossoms, pink and white flowers, early spring branches";
}
```

日本に花のない期間はないため、常に最低1件の補充が保証される。AIの誤動作なし・追加APIコストなし・完全決定論的。`visualHint`には`getSeasonalFlowerVisual()`の戻り値をそのまま使用し（`generateResearchPool()`内のテンプレート文字列は廃止）、`theme`/`description`表示用の花名取得は引き続き`getSeasonalFlower()`を使う。

##### 実測データ（`scripts/test-gemini-research-batch.mjs` / 2026-04-22）

方式選定時のバッチ比較:

| 方式 | 件数 | 所要時間 | sourceUrlKind | 特記事項 |
| --- | --- | --- | --- | --- |
| シングル直列 | 5件 | 83,946ms | skipped×4・fallback×1 | 重複多（郵政3件・ネモフィラ2件） |
| シングル並列（推定） | 10件 | **〜17,000ms** | 個別判定可能 | dedup後4〜6件見込み |
| バッチ | 10件 | 34,879ms | skipped（全件共通） | 個別フィルター不能→**却下** |

##### 7日間シミュレーション結果（`scripts/test-pool-30days.mjs` / 2026-04-22）

`GEMINI_API_KEY=xxx node scripts/test-pool-30days.mjs --days 7`を実行し、本実装のフィルタリングロジックを実際のAPIで検証した。

| 指標 | 値 |
| --- | --- |
| テスト日数 | 7日 |
| 合計生成 | 70件（10件/日 × 7日） |
| fallback除外率（旧基準・google-search-fallback） | **74.3%** ※旧フィルターでの実測（2026-04） |
| 重複除去率 | 3.3% |
| **平均プール件数/日** | **2.4件**（季節補充込み・旧フィルター時） |
| 季節補充発動 | **5/7日（71.4%）**（旧フィルター時） |
| ハルシネーション検出 | **0件**（フィルター後残存テーマに不正な候補なし） |

**考察（2026-05フィルター緩和後）:**

- Gemini 2.5以降`groundingChunks`が返らず`webSearchQueries`のみ返るようになり、全件が`google-search-fallback`に分類されて季節補充が毎日発動した（2026-05確認）
- フィルターを`none`（検索証拠ゼロ）のみ除外に緩和したことで季節補充が解消し、実記念日テーマがプールに残るようになった
- `google-search-fallback`（`webSearchQueries`あり）はGeminiが検索した証拠があるため信頼できる。Gemini 2.5ではこの形式が標準になった模様
- `vertexaisearch-skipped`はgroundingが存在するため引き続き保持

**既知の制限事項:**

- **ソフト重複**:「花桃」と「花桃の季節」のような意味的重複はtheme文字列の完全一致では除去できない。exact-match deduplicationのみ実装。実運用上の影響は軽微として受容

##### pickFromPool（季節の花選択確率制御）

プールから1件を選ぶ関数。非fallbackエントリが存在する場合は季節の花（`isSeasonalFallback: true`）が選ばれる確率を `SEASONAL_FLOWER_SELECT_PROBABILITY`（10%）に抑える。

```js
export const SEASONAL_FLOWER_SELECT_PROBABILITY = 0.10;

export function pickFromPool(pool, rand = Math.random) {
  const entries  = pool.entries ?? [];
  const normal   = entries.filter(e => !e.isSeasonalFallback);
  const fallback = entries.filter(e => e.isSeasonalFallback);

  // 非fallbackなし → 全エントリからランダム
  if (normal.length === 0) {
    return entries[Math.floor(rand() * entries.length)] ?? null;
  }

  // 非fallbackあり → 10%確率でfallbackから選択、90%で通常から選択
  if (fallback.length > 0 && rand() < SEASONAL_FLOWER_SELECT_PROBABILITY) {
    return fallback[Math.floor(rand() * fallback.length)];
  }
  return normal[Math.floor(rand() * normal.length)];
}
```

補充エントリには `isSeasonalFallback: true` フラグを付与する（`generateResearchPool()` の補充ブロック）。

##### 処理フロー（確定版・実装済み）

```text
0:00 JST Cron（`0 15 * * *` UTC・毎日）:
  → generateResearchPool()
  → handleResearch() × 10件を並列実行（当日のJST日付で）
  → フィルタリング: none除外 → theme重複除去
  → 3件未満の場合: SEASONAL_FLOWERS[当日区間]から補充（isSeasonalFallback: true を付与）
  → R2に research-pool/YYYY-MM-DD.json として保存
  → Discord通知（件数・除外数・補充有無）

当日 ユーザー操作:
  POST /research → pickFromPool(pool) で1件選択（季節の花10%確率）
  （プール未存在またはエントリなし: 現行リアルタイムGeminiリサーチにフォールバック）

当日 19:00 Bot（月〜金）:
  → pickFromPool(pool) で1件選択（季節の花10%確率）→ handleGenerate() → Bluesky投稿
  （プール未存在: 現行フローにフォールバック）
```

**実装箇所:**

- `generateResearchPool(env)`: `worker/index.js` L207〜（補充エントリに`isSeasonalFallback: true`追加）
- `SEASONAL_FLOWER_SELECT_PROBABILITY`: `worker/index.js`（export済み・定数）
- `pickFromPool(pool, rand)`: `worker/index.js`（export済み・`test-bot.mjs`でテスト）
- `filterAndDedupePool(entries)`: `worker/index.js`（export済み・`test-bot.mjs`でテスト）
- `getSeasonalFlower(dateStr)`: `worker/index.js`（export済み・`test-bot.mjs`でテスト）
- `getSeasonalFlowerVisual(dateStr)`: `worker/index.js`（export済み・`test-bot.mjs`でテスト・2026-06追加。Bug#25対応）
- `scheduled()`のcron分岐: `event.cron === "0 15 * * *"` → `generateResearchPool(env)` を `ctx.waitUntil()`
- `/research`エンドポイント: R2プール優先 → `pickFromPool()` → フォールバックの2段構え
- `runBot()`: R2プール優先 → `pickFromPool()` → フォールバックの2段構え
- R2キー: `research-pool/YYYY-MM-DD.json`（`bot/`・`user/`と分離）

---

#### 記念日先回り実施機能（未着手・2026-04）

12/24（クリスマスイブ）など需要が高い記念日のグッズを、当日のBotより前に生成・登録しておく機能。

- **対象候補**: 12/24（クリスマスイブ）・1/1（元日）・2/14（バレンタイン）・3/14（ホワイトデー）・10/31（ハロウィン）など
- **実装方針案**:
  - 対象日リストをコードに定数として持ち、Cron起動時に「N日後が対象日か」を判定して先行生成する
  - または別Cron（例: 毎週月曜）で向こう7日以内に対象日があれば生成する
- **検討事項**: 先行生成したグッズと当日Botが生成するグッズが別々に登録されないよう、R2メタの重複防止チェックとの整合性を確認する
- **実装タイミング**: 初回は12/24の数週間前（11月中旬頃）に着手する

#### Geminiにイラスト用プロンプトを生成させる（imagePrompt方式）

- **背景**: 現状のテンプレート（`The cat is holding or surrounded by items related to the theme`）は構図が単調。「花見」なら桜の下でピクニックシートに座る猫が描けるはずだが、現状はテーマ関連アイテムを持った猫にとどまる
- **アイデア**: `handleResearch()`のJSON出力に`imagePrompt`フィールドを追加し、Geminiにシーン・構図・小道具・雰囲気を英語で描写させる。追加APIコールなしで実現できる
- **設計の注意点**:
  - Geminiが担当する部分: 場面・構図・小道具・雰囲気（テーマ依存）
  - コードが固定する部分: 猫の毛柄・性格・画風（watercolor kawaii・テキスト禁止）。混ぜるとスタイルがブレる
  - Pollinationsフォールバックはプロンプトが長文・日本語に弱いため、短縮形か現行形式を継続する必要あり
- **実装タイミング**:「猫だけ写ってテーマがまったく伝わらない」ケースが継続するようであれば着手する

#### 3Dフィギュア化ワークフロー（検討中・未着手・2026-04）

猫画像をフィギュアとして製造・販売するワークフローの追加を検討中。Webhook+通知で非同期処理を案内するUX設計を前提とする。

##### 提案サービスと実態

| 当初案 | 実態・問題点 | 推奨代替 |
| --- | --- | --- |
| nanobanana（多視点生成） | 独立サービスではなくGemini 3.1 Flash Imageの別称。多視点生成はプロンプト指示で可能だが、3D再構成に十分な精度かは要実測 | Gemini直接（既存統合を流用） |
| Threedium（3Dモデリング） | ECサイト向け3Dビューアー特化。製造用STL出力には非対応 | **Meshy API**（Image→3D・STL出力対応・$10/月〜）または**Tripo3D API**（$12/月〜） |
| DMM.make API（製造・販売） | クリエイターAPIが公開済み。STL/OBJアップロード→価格設定→マーケット出品まで自動化可能 | そのまま採用（ただし事前審査あり） |

##### 想定パイプライン（アーキテクチャ）

```text
ユーザー「3Dフィギュア化」ボタン押下
  → POST /3d-start
      ① Geminiで前・後ろ・左・右の4視点画像を生成（4並列）
      ② Meshy APIにImage-to-3Dジョブ投入 → task_id取得（<1秒）
      ③ R2メタに task_id を保存
      → 即返答 { queued: true }

  ctx.waitUntil() バックグラウンド（またはMeshyのWebhook受信）:
      ④ Meshyポーリング（通常5〜20分）
      ⑤ STLをR2に保存
      ⑥ DMM.make クリエイターAPIにSTLをアップロード → 商品登録
      ⑦ R2メタに dmmUrl を書き込む
      ⑧ Discordに完了通知

フロント: GET /meta/:id を定期ポーリング（30秒間隔・最大20分）
  → dmmUrl が現れたら「フィギュアを注文する」ボタンを有効化
```

既存のfal.ai Queue API方式（ctx.waitUntil + R2 + ポーリング）と同じパターンで実装できる。

##### 着手前の確認事項（要実機検証）

| 確認事項 | 重要度 | 対処 |
| --- | --- | --- |
| DMM.make クリエイターAPI審査の通過 | 高 | 先行して審査申請（数日〜数週間かかる可能性） |
| Meshy Image-to-3Dの出力品質（水彩猫イラスト入力） | 高 | Meshyの無料トライアルで手動テスト |
| Gemini多視点画像がMeshyの精度要件を満たすか | 中 | 実測で確認 |
| Meshy処理時間の実測（設計値の根拠） | 中 | `scripts/test-meshy-timing.mjs`を作成して計測してから実装 |
| DMM.makeの販売手数料・最低品質基準 | 中 | 問い合わせ要 |
| フィギュア製造コスト（ユーザー負担）の明示 | 低 | UIで素材別価格を表示（ポリプロピレン63円〜/cm³） |

##### 実装タイミング

DMM.make審査通過後、かつMeshyの品質が許容水準であることを実測で確認してから着手する。
「計測→設計→実装」の順序を守り、Meshy処理時間の実測なしに非同期設計値（ポーリング間隔等）を決めない（2026-04の教訓）。

#### 食べ物テーマでの eating action（実装済み・2026-04）

食べ物・飲み物に関する記念日の場合、ランダムで猫が食べるアクションをプロンプトに追加する。

##### 設計方針

- `/research`のJSON出力に `"foodItem"` フィールドを追加（Geminiが英語で判定）
  - 指示:「主な行為・目的が食べることである場合のみASCII英語で1〜3語。農業・収穫・行事の象徴のみの場合はnull」
  - Gemini AI Studioでの事前検証で勤労感謝の日（収穫祭）の誤検出を確認→指示を強化して解消
- フロントエンドが `foodItem` を `/generate` に渡す（`visualHint` と同じ経路）
- `handleGenerate()` で `pickEatingAction(foodItem)` を呼び出し
  - `EATING_ACTION_PROBABILITY = 0.30`（30%）の確率でeating actionを選択
  - null / 空文字 / 全角文字を含む場合は必ずnullを返す（2重チェック）
  - Geminiプロンプトに `Cat action: {eatingAction}.` として追加
  - Pollinationsプロンプトの `parts` に `eatingAction` を追加（emotion直後）
- Discord通知に `🍴 食べ物アクション:` 行を追加

##### eating action 定数

```js
const EATING_ACTION_PROBABILITY = 0.30;

const CAT_EATING_ACTIONS = [
  (food) => `holding a tiny ${food} with both paws, taking a delighted bite`,
  (food) => `nibbling on ${food}, eyes half-closed in bliss`,
  (food) => `licking ${food} with tongue out, whiskers twitching happily`,
  (food) => `sniffing ${food} curiously, nose twitching with interest`,
];
```

##### foodItem の検証結果（2026-04 Gemini AI Studioで手動確認）

| テーマ | foodItem | 評価 |
| --- | --- | --- |
| カレーの日 | `"Curry Rice"` | ✅ 正解 |
| バレンタインデー | `"Chocolate"` | ✅ 許容範囲 |
| 節分 | `"Ehomaki"` | ✅ 正解 |
| 半夏生 | `"Octopus"` | ✅ 正解 |
| 建国記念の日 | `null` | ✅ 正解 |
| 勤労感謝の日（指示強化前） | `"Rice"` | ⚠️ 誤検出 |
| 勤労感謝の日（指示強化後） | `null` | ✅ 解消 |
| 外食の日 | `"Restaurant Meal"` | △ 抽象的だが許容範囲（ガードなし） |

##### emotionとの両立

eating actionは「ポーズ・動作」、emotionは「表情・気持ち」のため基本的に両立する。「真剣な表情でカレーをほおばっている」「驚きながら食べている」なども自然な組み合わせ。

---

#### 漢字一字の背面印刷（実装済み・2026-04）

記念日テーマを象徴する漢字一字をGeminiに選ばせ、SUZURIのTシャツ背面に大きく印刷する機能。

##### kanjiChar設計方針

- `/research`のJSON出力に `"kanjiChar"` フィールドを追加（Geminiが常用漢字で回答）
  - 指示:「テーマの核心・象徴を表す常用漢字1文字。ひらがな・カタカナ・数字・記号は不可。適切な漢字がない場合はnull」
  - 事前検証結果（Gemini AI Studio高速モード）:

| テーマ | kanjiChar | 評価 |
| --- | --- | --- |
| 大仏の日 | `"尊"` | ◎ 「仏」より崇敬の本質を捉えた |
| カレーの日 | `"香"` | ◎ 「辛」より香りの側面を重視 |
| 世界ペンギンの日 | `"燕"` | ○ ペンギン専用漢字がないため渡り鳥で代替 |
| バレンタインデー | `"恋"` | ◎ 異論なし |
| 勤労感謝の日 | `"労"` | △ シンプルすぎてデザインが弱い可能性 |

- フロントエンドが `kanjiChar` を `/generate` へ渡す（`visualHint`・`foodItem`と同じ経路）
- Workerは `normalizeKanjiChar(raw)` でバリデーション後、フロントに返却
- `kanjiChar`がnullまたは無効値の場合は`"🐾"`を使用（肉球フォールバック。offscreen Canvas + source-atopで `#aaaaaa` グレー化）
- SUZURIのTシャツのみに `sub_materials`（背面印刷）として適用。ステッカー・缶バッジ・アクキーには適用しない

##### normalizeKanjiChar（worker/index.js からexport）

```js
// CJK統合漢字（U+4E00-U+9FFF）・拡張A（U+3400-U+4DBF）・互換（U+F900-U+FAFF）のみ許可
export function normalizeKanjiChar(raw) {
  if (!raw || typeof raw !== "string") return "😺";
  const c = raw.trim();
  if (c.length === 1 && /[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF]/.test(c)) return c;
  return "😺";
}
```

##### Canvasによる漢字テクスチャ生成（frontend/index.html）

```js
// generateKanjiTexture(char) → base64 JPEG
// ローカルフォント優先（ネットワーク読み込み不要）
const KANJI_FONT_STACK = '"Hiragino Mincho ProN", "Yu Mincho", "游明朝", "Noto Serif CJK JP", serif';
```

| 項目 | 値 |
| --- | --- |
| Canvasサイズ | 2000×2000px |
| フォント | 明朝体ローカルフォント（iOS: Hiragino Mincho、Windows: Yu Mincho、fallback: serif） |
| フォントウェイト | 900（最太） |
| フォントサイズ | Canvasに収まる最大サイズ（余白5%） |
| 文字色 | `#aaaaaa`（薄いグレー。漢字・🐾共通） |
| 背景 | 白（`#ffffff`） |
| 出力形式 | JPEG（quality 0.92）→ base64 data URI |
| 🐾フォールバック | `kanjiChar`がnullの場合。offscreen Canvas に描画→ source-atop で `#aaaaaa` グレー化 |

##### SUZURI sub_materials 仕様（t-shirtのみ）

```json
{
  "products": [
    {
      "itemId": 1,
      "published": true,
      "sub_materials": [
        {
          "texture": "<base64 data URI or URL>",
          "printSide": "back",
          "enabled": true
        }
      ]
    }
  ]
}
```

詳細は`.claude/rules/suzuri-api-reference.md`の「3. 背面印刷」を参照。

---

## 未使用だが将来有用な機能

> **本文は[`.claude/docs/suzuri-api-unused-features.md`](docs/suzuri-api-unused-features.md)に移動した**（2026-10）。SUZURI APIのうち、このプロジェクトでまだ使っていない（または一部だけ使っている）機能の一覧。

---

## かなモード（ふりがな表示）設計メモ（2026-05・実装待ち）

### 概要

子供・日本語学習者向けに JP / **かな** / EN の3言語モードを追加する。
「かな」モードでは日本語テキストに`<ruby>`タグでふりがなを付ける。

### 確定した設計判断

#### 言語トグルUI

- 現在: `JP | EN`（`toggleLang()`で2値切り替え）
- 変更後: `JP | かな | EN`（`setLang(lang)`で各スパンを独立クリック）
- URLパラメーター: `?lang=kana`を追加（既存の`?lang=en`と同じ方式）

#### ふりがなデータの取得元（2種類）

| 対象 | 方法 |
| --- | --- |
| UIテキスト（ボタン・ラベル等） | kuroshiroで一括生成済み（`translations.kana`に格納予定） |
| 動的コンテンツ（theme・description） | `handleResearch()`でGeminiに`themeKana`/`descriptionKana`（ruby HTML）を追加生成させR2に保存 |

- `themeKana`/`descriptionKana`は`themeEn`/`descriptionEn`と同じパターンで実装する
- 既存R2データ（`themeKana`なし）ではかなモードで`theme`（日本語）にフォールバック

#### translations.kana 生成状況

`scripts/generate-kana-translations.mjs`（kuroshiro使用）で全43キーの変換済みruby HTMLを生成・目視確認済み。

修正確定事項:

- `saleBanner`の`火`→`<ruby>火<rt>かようび</rt></ruby>`（曜日略語のため「かようび」と読む）
- `saleBanner`は2026-08以降、`worker/sale.js`の`_currentSale`を1箇所編集するだけでよくなった（`GET /sale-info`経由でfrontendが取得・`ja`/`en`/`kana`いずれも動的に日付・金額を埋め込む方式に変更したため、frontend側のハードコード更新は不要）。詳細は`.claude/rules/architecture.md`の「SUZURIセール情報の一元管理」参照

#### applyLang() の innerHTML 対応

かなモードのキーのみ`innerHTML`で設定し、ja/enは従来通り`textContent`を維持する。

```js
if (currentLang === "kana" || key === "footer") {
  el.innerHTML = val;
} else {
  el.textContent = val;
}
```

#### SUZURIセクションの扱い

**かなモード・ENモード両方でSUZURIセクションを表示する**（非表示にしない）。
「わからないだろうからカット」はユーザーへの失礼にあたる。リンク先が日本語のみであることを注釈で明示し、判断はユーザーに委ねる。

| モード | 注釈テキスト |
| --- | --- |
| かな | `<ruby>リンク先<rt>りんくさき</rt></ruby>はにほんごのみです` |
| EN | `Note: The SUZURI shop is available in Japanese only.` |

実装方法: `translations`に`goodsJaOnly`キーを追加し、`showGoods()`内でグッズラベルの下に表示する。

#### Umami計測

- `?lang=kana` URLにより自動で別ページとして集計される（追加実装不要）
- `setLang()`に`umami?.track("lang-switch", { lang })`を1行追加して言語切り替えをカスタムイベント計測する

### 実装済み作業（2026-05）

1. ✅ ドキュメント更新: `CLAUDE.md`のフロントエンド機能一覧にかなモードを追記、`architecture.md`のフロントエンド機能概要を更新
2. ✅ テスト: `handleResearch()`が`themeKana`/`descriptionKana`を返すことを`test-bot.mjs`で確認
3. ✅ `handleResearch()`に`themeKana`/`descriptionKana`を追加（Worker側）
4. ✅ R2保存・`/image/:id`レスポンスに`themeKana`/`descriptionKana`を含める（`...meta`スプレッドで自動包含）
5. ✅ `translations.kana`オブジェクトを`frontend/index.html`に追加（43キー・ruby HTML）
6. ✅ `toggleLang()` → `setLang(lang)`リファクタリング + URLパラメーター対応（`?lang=kana`）
7. ✅ `applyLang()`の`innerHTML`分岐追加（kanaモード時は全キーを`innerHTML`で設定）
8. ✅ `currentLang`初期化に`kana`を追加（`URLSearchParams`読み取り）
9. ✅ `loadSharedImage()`・`buildGalleryCard()`の`kana`分岐追加
10. ✅ `showGoods()`に`goodsJaOnly`注釈表示追加（静的`<p data-i18n="goodsJaOnly">`をHTML側に追加）
11. ✅ `setLang()`にUmamiイベント追加（`umami?.track("lang-switch", { lang })`）

**補足事項:**

- `saleBanner`の`火`は「かようび」と読む（設計メモ確定事項）。kuroshiro自動生成は「ひ」と誤読したため手動修正済み。2026-08以降は`worker/sale.js`側の`endDisplay.weekdayJa`（例:「木」）をfrontendの`kanaForWeekday1Char()`が既存の`weekdayKana`対応表で自動的に正しい読みに変換するため、セール期間変更のたびに`saleBanner`側を手動修正する必要はなくなった
- `health-check.yml`に`translations.kana`・`setLang`・`formatDateKana`・`setErrText`チェックを追加済み
- `testing.md`のチェックリストを更新済み（かなモード4件追加・`toggleLang`→`setLang`説明修正）

**保留: translations.kana完全性テスト（2026-05）**

`translations.ja`の全キーが`translations.kana`にも存在するかを`test-bot.mjs`で自動検証したい。現在はCIのgrep存在チェックのみで、キーの網羅性は手動確認に頼っている。
実装方針: `frontend/index.html`を`fs.readFileSync`で読み込み、正規表現で各翻訳オブジェクトのキー一覧を抽出して比較する。難点はテンプレートリテラルと入れ子構造のパースが煩雑なこと。`vm.runInNewContext`を使えば実行できるが、`window`依存部分をスタブする必要がある。

### プレビューツール

```bash
node scripts/preview-kana.mjs "テーマ名" "説明文"
# → /tmp/kana-preview.html を生成してブラウザで確認
```

---

## Playwright MCPによるUI検証・suzuri.jp調査の自動化（未着手・2026-06）

### 背景

WebFetchはHTTPリクエストのみでJavaScriptを実行しない。そのため：

- JS描画後のUIを検証できない（ボタン表示・バナー表示・グッズカード等）
- suzuri.jpはCloudflare等のWAFでWebFetchを403で弾く（Tシャツセール調査ができない）

現状は手動スクリーンショットをClaudeに渡す運用で対応している。

**Worker側`fetch()`は別問題として2026-08に部分検証済み**: 上記はClaude CodeのWebFetchツールに対する制約であり、Cloudflare Worker自身の`fetch()`が同様にブロックされるかは別物だった。SUZURIセール自動検知Cron（`worker/sale-check.js`）の実装前に、このセッションのサンドボックスから`curl`で`https://suzuri.jp/media/category/news/`へ直接アクセスしたところ200 OKで取得でき、想定していた記事URLパターン（`journal_ninnin-sale_202608`等）も実際に確認できた。ただしこれはサンドボックス環境からの疎通確認であり、Cloudflare Workersのエッジネットワークからの`fetch()`が同様に成功するかは実際のデプロイ・Cron発火まで確定しない。詳細・失敗時の設計は`.claude/rules/architecture.md`の「SUZURIセール自動検知Cron」参照。

### 解決策：Playwright MCPサーバー（無料）

```bash
npx @playwright/mcp@latest
```

`~/.claude.json`に追加:

```json
{
  "mcpServers": {
    "playwright": {
      "command": "npx",
      "args": ["@playwright/mcp@latest"]
    }
  }
}
```

設定後はClaudeがheadless Chromiumを起動してJS描画後のページを自律的に取得・分析できる。

### できるようになること

- suzuri.jpのセール記事（`https://suzuri.jp/media/category/news/`）をClaudeが自分で調査
- にゃんバーサリーのUIをJS実行後の状態で検証（バナー表示・グッズカード・ポーリング挙動等）
- スクリーンショットの手動共有が不要になる

### 制約

**ローカル環境専用**。Claude Code CLIまたはデスクトップアプリが必要。ブラウザ版・スマホアプリ・GitHub連携では利用不可（MCPサーバーをローカルで起動できないため）。

### 着手タイミング

自宅Windows環境でClaude Code CLIまたはデスクトップアプリをセットアップするタイミング。

## health-check.jsへのFAL_KEY検証追加（未着手・2026-06）

### 背景

health-check.jsにSUZURI/Mastodon/Cloudflareのキー検証を追加した際（2026-06）、fal.aiのFAL_KEYも同様に検証対象へ加える案を検討した。

### 見送った理由

fal.aiの公式ドキュメント（`docs.fal.ai`・`fal.ai/docs`）がサンドボックスから403でアクセスできず、安全に呼び出せる軽量エンドポイント（例: モデル一覧・ユーザー情報取得等）のパスを一次情報で確認できなかった。WebSearchの二次情報では「通常スコープのAPIキーでモデル検索系エンドポイントにアクセスできる」という手がかりはあったが、確証度が低く誤判定（false positive/negative）のリスクを避けて見送った。

### 着手タイミング

実際にcurlやfal.aiダッシュボードでエンドポイント仕様を確認できるタイミング（自宅環境等、サンドボックス外でfal.ai公式ドキュメントにアクセスできるとき）。確認後、`worker/fal.js`の`Authorization: Key`形式に合わせて`checkFalAuth(falKey)`を`scripts/health-check.js`に追加する。

## メインキャラクター「ニャンばー」「サリー」の導入（未着手・Issue #160・2026-08）

### 概要

Issue #160。毎回ランダム生成される猫とは別に、たまに登場する固定のメインキャラクター2匹を作り、長期ユーザーの愛着を狙う（mofusandのサメにゃん相当）。

- **ニャンばー**: faviconの外観がベース
- **サリー**: GitHubの説明ページの外観がベース
- 2匹ともパーティー帽を被っている。仲がよい設定
- それぞれ別途性格を定義する必要あり（掛け合いをさせる想定）

### 検討した方向性と決定事項（2026-08-11）

既存の`CAT_PERSONAS`/`CAT_PERSONALITIES`と同じ「重み付きpick」パターンには乗せられるが、**外見の再現性**が課題になる。Gemini/Pollinationsはテキストプロンプトのみで画像生成しており、参照画像による見た目の固定は行っていない。テキスト記述だけで「ニャンばー」「サリー」の外見を毎回同じに寄せようとしても、生成のたびに毛柄・体型がブレる可能性が高く、mofusandのサメにゃんのような「一目でそれとわかる版権キャラ」には育ちにくい。

検討した2方向:

1. テキストプロンプトのみで外見を固定しようとする（実装は簡単・既存パターン踏襲だが、日によって微妙に別猫に見えるリスクを許容する）
2. **Geminiに固定リファレンス画像を渡して画風・外見を寄せる（image-to-image的アプローチ）**

→ **2の方向で進める**と決定（ユーザー指示）。視覚的一貫性を優先する。

### 未確定・実装前に詰める必要がある点

- Geminiの画像生成API（`gemini-2.5-flash-image`系）がテキスト+参照画像入力（画像編集/キャラクター一貫性のための画像条件付け）に対応しているかの確認（現行の`tryGemini()`はテキストのみ送信）
- リファレンス画像自体の用意（ニャンばー=favicon画像、サリー=GitHub説明ページの画像を流用できるか、別途描き起こしが必要か）
- リファレンス画像の保存場所（R2 or リポジトリ同梱の静的アセット）
- 登場頻度（ゲストキャラの`GUEST_ANIMAL_PROBABILITY`10%のような定数化を想定。メイン猫の代わりに登場させるのか、ゲストのように追加登場させるのかも未確定）
- 2匹の「掛け合い」をさせる場合、1枚の画像に2キャラクターを一貫した外見で収める必要があり、単体キャラより一貫性維持の難度が上がる
- 性格定義（`CAT_PERSONALITIES`と同様の定数化を想定。2匹それぞれ独立に定義が必要）
- Bot投稿頻度（毎平日）の中でどのくらいの割合で登場させるか、Discord通知にどう反映するか

### 行動履歴フィードバック案（未確定・2026-08-17ブレスト）

キャラクターが登場するたびに「その回どう行動したか」を記録・蓄積し、次回以降の生成プロンプトにフィードバックすることで、外見だけでなく性格・エピソードの一貫性も育てられないかという案。

**保存先の切り分け:**

| データ | 保存先 | 理由 |
| --- | --- | --- |
| 固定リファレンス画像（T字ポーズ等） | GitHub（`frontend/images/`等の静的アセット） | 滅多に変わらない・レビュー可能な形が望ましい。GitHub Pages経由で公開URLになるため、Worker側は新規トークンなしで`fetch()`できる（`/proxy-image`と同じ発想） |
| キャラクターの行動履歴・性格設定 | Cloudflare R2 | 生成のたびに増える動的データ。既存のresearch pool・meta.json等と同じ置き場所 |

**画像生成API側の非対称性（未検証・要確認）:**

- Gemini（`gemini-2.5-flash-image`系）はテキスト+参照画像入力に対応している可能性が高いという認識だが、公式ドキュメント・実機での確認はまだ（サンドボックス制限）
- Pollinations.aiは現行の`_buildPollinationsPrompt()`がテキストのみのtxt2imgで、画像入力を受け付けない。2フェーズレースでPollinationsにフォールバックした場合、参照画像なしでキャラクターの一貫性が崩れる
- 対策案: Geminiがタイムアウト・失敗した場合、R2の履歴更新（下記canonTraits等）はキャンセルしてPollinations採用として扱う（Gemini経由で生成できた回のみ「公式設定」に反映する）

**R2更新方式の検討: 生ログ蓄積 vs AI判断による選定**

最初「生ログをそのまま溜めて直近数件をサンプリング」を提案したが、以下の理由で不十分と判断:

- 生データをそのまま並べても、Gemini呼び出しのたびに「どう解釈するか」が再解釈されてブレる
- 矛盾する記録が溜まっても取捨選択する仕組みがなく、キャラクター性が一貫しにくい

→ **AIに「今回追加・更新すべき設定は何か」を判断させる方式**の方が、狙っている「個性・ストーリー性がにじみ出る」効果に近いと結論。ただし新規API呼び出しはコスト・レイテンシーの追加懸念があるため、**既存の`handleResearch()`のGemini呼び出しに相乗りさせる**（`themeKana`等と同じく「ついでに1フィールド増やす」パターン）ことでこれを回避する案を検討中。

想定するR2データ構造（未確定）:

- `history`: 生ログ（append-only・監査/デバッグ用・件数上限で切り詰め）
- `canonTraits`: AIが選定した「公式設定」リスト（上限件数を決めて古いものと入れ替え・統合するルール。プロンプトに実際に注入するのはこちら）

### 着手タイミング

方向性（2ベース）は確定済み。行動履歴フィードバック案は2026-08-17時点でアイデア段階（未確定）。実装計画は次にこのIssueに着手するタイミングでPlan Modeから開始する。

## fal.aiポーリングをCloudflare Queuesに移行する案（未着手・2026-08）

### 背景

fal.aiアップスケール未完了によるbase64フォールバックの調査中、「`ctx.waitUntil()`の~28秒予算が尽きそうになったら、新しいHTTPリクエストとして自分自身（または別エンドポイント）を呼べば、そちらは独立した新しい予算でスタートするのでは」という案をユーザーから相談された。

### 調査結果

- **`ctx.waitUntil()`の~28秒予算は1回のHTTP invocationに紐づく**。別の新規HTTPリクエストとして呼び出せば、Cloudflare側はそれを完全に別のinvocationとして扱い、独立した新しい予算で実行される（一般的なWorkersの挙動からの推測であり、公式ドキュメントに明言箇所はなし・未検証）
- **正式にサポートされている実現手段はCloudflare Queues**。Queue Consumerハンドラーは壁時間上限**15分**（[公式ドキュメント](https://developers.cloudflare.com/queues/platform/limits/)で確認済み）で、`ctx.waitUntil()`の~28秒とは比較にならないほど余裕がある。**Freeプランでも利用可能**（メッセージ保持期間はFreeが24時間固定・Paidは最大14日という差はある）
- 自前のself-fetch（Workerが自分自身のURLを再度叩く）でも技術的には可能と思われるが、`CLAUDE.md`の「BotはHTTP自己呼び出しをせず直接呼ぶ」という既存の設計判断と同種のリスク（自分のURLのハードコード・レート制限との衝突・無限ループ防止）を抱える。Queuesの方がクリーン

### 想定する実装イメージ（未確定）

- `/suzuri-create`の`ctx.waitUntil()`側でfal.aiのrequest_idをQueueに送信（`env.MY_QUEUE.send()`）
- 別のQueue Consumer Workerが受け取り、15分の余裕を持ってポーリング・R2保存・SUZURI登録まで完遂する
- 現行の`falRequestId`をR2に先行保存する設計（Bug#28周辺）は流用できる

### 現状の代替: `/resume-hires/:id`ですでに同種の発想を実装済み

このプロジェクトはすでに「新しい予算での続き」を`/resume-hires/:id`エンドポイントで実現している。ただしWorker自身が自分を呼ぶのではなく、**フロントエンド（ユーザーのブラウザ）がトリガー**する形（60秒ポーリング後に1回呼ぶ）でself-fetchのリスクを回避している。Queues移行で得られるのは「フロント側の訪問・ポーリングに依存せず、確実に完遂する」という信頼性向上だが、新しいインフラ（Queue作成・Consumer Worker追加）が必要な設計変更のため、本格着手には別途計画が必要。

### 着手タイミング

未定。ユーザーから「今は記録のみ」との指示（2026-08-17）。fal.aiのbase64フォールバック頻度が実運用上問題になるレベルで増える場合に再検討する。

## 集客・マーケティング診断（2026-09）

### 背景

PR #175〜#177（etagバグ修正・SUZURI削除ロールバック）完了後、ユーザーから「露出・導線の強化とセール機能の活用に時間を使うとは具体的に何が考えられるか」と相談を受けた。当初は一般的なSNS施策・トリブン調整を提案したが、ユーザーから「そもそもにゃんむすSUZURIを訪れている人が少なすぎるのでは」と鋭い指摘があり、実データで検証した結果、**この指摘が正しいことが確定した**。

### 実データで確認した現状（2026-09診断時点）

**フロントエンドのUmami（直近30日）**: Visitors 10・Visits 12・Events 17（`lang-switch`/`suzuri-click`/`gallery-click`）。SNS経由でサイトに来る人自体が月10人しかいない。

**Bluesky（`@nyanmusu.bsky.social`・認証不要の公開AT Protocol API `public.api.bsky.app`で確認可能）**:

- フォロワー106・フォロー109・総投稿数620（アカウント作成2024-02-08）
- 直近15投稿のエンゲージメント: いいね計11件・リポスト0件・返信1件（`app.bsky.feed.getAuthorFeed?actor=nyanmusu.bsky.social`）

**Mastodon（`mastodon.social/@nyanmusu`・認証不要の`/api/v1/accounts/lookup?acct=nyanmusu`で確認可能）**:

- フォロワー24・フォロー14・総投稿数836
- 直近15投稿のエンゲージメント: favs計2件・reblog0件
- **`discoverable: null`・`indexable: false`だった**（Mastodonのプロフィールディレクトリ・エクスプローラー・検索結果からアカウントが除外される設定。新規フォロワー獲得の入口が実質閉じていた）

### 診断結果: ボトルネックは価格・セールではなく「露出（リーチ）」

1,456投稿（Bluesky+Mastodon合計）という発信量に対しフォロワー合計130人・エンゲージメントほぼゼロという状態から、**投稿頻度でもSUZURI側の価格・セール訴求でもなく、そもそも見る人がいない段階**であると判断した。ファネルで言うと「SNSインプレッション→サイト訪問（月10人）→SUZURIクリック→購入」のうち、**サイト訪問に到達する以前の最上流（SNS上での到達・発見）がボトルネック**。

見つかった具体的な改善点（優先順位順）:

1. **【対応済み・2026-09】Mastodonの`discoverable`/`indexable`をオン**: Web UI「設定→プライバシーとつながりやすさ」→「Feature me in discovery experiences」「公開投稿を検索できるようにする」にチェックを入れて保存。API再確認で`discoverable: true`・`indexable: true`になったことを確認済み。コストゼロで即実施できる改善だった
2. **【未対応】アカウントの人格が「にゃんバーサリー」に一本化されていない**: 両アカウントとも自己紹介文が「自動生成AIなニャンコな画像をつくったりしてるWebシステム技術者です」で始まり、`#にゃんバーサリー`とは別プロジェクト（AIコンテンツ批評アプリ等）の告知も同一アカウントに混在している。猫・記念日好きが見つけてフォローする理由が伝わりにくい構造
3. **【未対応】能動的なフォロワー獲得行動が必要**: 106+24人という規模で2年以上・1,400件超投稿しても伸びていない＝投稿を続けるだけでは新規フォロワーは増えないフェーズ。既存の猫・記念日好きコミュニティへの能動的な交流（他アカウントとの相互フォロー・関連ハッシュタグでの検索経由の発見等）が必要

### 参考: 調査時に見つけた一般的なSUZURI集客事例（未検証の外部情報）

- トリブンを初期は低め（缶バッジ・アクキー100〜200円、Tシャツ300〜500円程度）に設定し、実績とファンがついてから引き上げる型が複数記事で推奨されている（[original-goods-guide.com](https://original-goods-guide.com/2026/08/21/suzuri-not-selling-marketing-tips/)）
- SUZURI内「ズッキュン」機能を活用し初期反応を集めるとおすすめ欄に載りやすくなる（同上）
- SUZURI商品説明文はURLが自動的にクリッカブルリンク化される仕様を活かし、他媒体への導線として使う事例（[too-long-for-sns.hatenablog.com](https://too-long-for-sns.hatenablog.com/entry/2025/01/11/061223)）
- ただし上記は「一定のアクセスがある前提」の施策であり、**現状のにゃんバーサリーには時期尚早**。上記②③の露出改善が先

### 次のアクション（未着手）

②のアカウント人格一本化・③の能動的交流について、ユーザーの承認を得てから着手する。着手時は`worker/bot.js`のBluesky/Mastodonプロフィール文自体はコード管理外（各SNSのWeb UIで手動設定するもの）のため、コード変更は発生しない見込み。

---

## SUZURIセール関連: 自動反映ルール導入＋SNSセール告知バナー（2026-09・議論中断・未承認）

「秋のBIGセール」の`_currentSale`反映漏れ（検知から9日間未反映）をきっかけに、2つの議論が並行して進んでいたが、ユーザーの指示で中断した。次回セッションはここから再開する。

### A. `_currentSale`自動反映ルールの導入（2026-09-30・新設計を検討中・未承認）

**背景**: `checkForNewSale()`は検知・Discord通知までは自動だが、`_currentSale`への反映は意図的に人間レビュー必須（`CLAUDE.md`の「変えてはいけない設計判断」参照）。今回その反映が9日間漏れ、フロントのセールバナー非表示・Bot投稿後のセール告知リプライ未発火という実害が出た。

**設計の変遷**:

1. 旧案（2026-09・破棄）: 検知結果をKV・専用エンドポイント・リポジトリ内の状態ファイルに保存し、24時間待機してからClaudeの定期セッション（Routine）が反映する。可動部が多く複雑
2. 中間案（2026-09-29）: Workerの検知（1時）は残し、深夜2時にClaudeのRoutineがプルリクエストを作る。ユーザーがマージ＝承認、閉じる＝拒否
3. 現行案（2026-09-30）: **検知・読み取り・Discord通知・プルリクエスト作成をすべてGitHub Actionsに移す**。Claudeのセッションは使わない。Cloudflareの`0 16 * * *`のCronを廃止して2本に減らす

**現行案の構成**（方法A）:

- Actions（毎日1回・時刻は「毎時0分」を避ける）が、(1) `POST /cleanup`（新設・`BYPASS_TOKEN`保護・1回20件まで）を`curl`で叩いて期限切れR2/SUZURIエントリを削除、(2) セール検知スクリプトを実行、の2つを行う
- セール検知スクリプト: ニュース一覧取得→新しいセール記事を検出→Geminiで読み取り→`worker/sale.js`を書き換え→プルリクエスト作成→Discord通知
- 削除処理をActionsから直接動かす案（方法B・R2のS3互換API）は、新しい秘密情報が増え書き直しも大きいため見送り。方法Aで外部通信の回数超過（Bug#41）が起きた場合の次の手段として残す
- 削除する物: `worker/sale-check.js`・`0 16 * * *`のCron・関連テスト・ドキュメント

**実装前に詰める点**（Planで提示済み・回答待ち）:

| 論点 | 案 |
| --- | --- |
| Geminiのモデル名（固定すると廃止で404になる。Actionsにはworkerの`selectBestModel()`がない） | スクリプト内でモデル一覧を取得して選ぶ。workerの`_selectFromCandidates()`（純粋関数）をNodeから読み込めるか要確認 |
| 重複防止（ActionsにはKVがない） | 記事スラッグをブランチ名（`sale-<スラッグ>`）にし、同名ブランチや`_currentSale.id`がすでにあればスキップ |
| 日時の形式（今のGemini出力は「10月4日」のような文字列） | Geminiに日本時間のISO形式で出させ、コードで`Date.UTC`用の数値に変換。読めなければプルリクエスト本文に「要確認」と書く |
| 商品ごとの割引（`sale.js`は割引額を1つしか持てない） | プルリクエスト本文に商品ごとの内訳を書き、`discountYen`は最大額を入れる。細かい判断はマージ前にユーザーが確認 |
| プルリクエスト作成の許可 | リポジトリ設定で「Actionsによるプルリクエスト作成」の許可が必要。Actionsが作ったプルリクエストではヘルスチェックが自動で走らない場合がある（知識にもとづく・公式は未確認） |
| 切り替え順（Actionsは`main`のファイルからしか動かない） | 1回目のマージで「Actionsと`/cleanup`を追加」→`workflow_dispatch`で手動確認→2回目のマージで「Cloudflare側を削除」 |
| 秘密情報 | `GEMINI_API_KEY`・`DISCORD_WEBHOOK_URL`は登録済み。`WORKER_URL`・`BYPASS_TOKEN`は任意扱いで登録状況を要確認 |

**Cron枠について**: 上限はアカウント単位（Workers Freeは5本）。現在3本、廃止後2本。GitHub Actionsのスケジュール実行は本数無制限・公開リポジトリなら無料だが、時刻が10〜30分以上ずれる、まれに飛ばされる、`main`からしか動かない、60日間リポジトリの更新がないと停止する、という制約がある（知識にもとづく・公式は未確認）。朝7時のBot投稿は時刻ずれの影響が大きいためCloudflareに残す。

**未着手の理由**: Plan提示までは完了したが、ユーザー発言が「考えてます」（検討・壁打ち）の段階で、明示的な承認語（`進めて`等）はまだない。次回は下記の回答を得て、承認から再開する。

### B. SNSセール告知バナー（ビジュアル方向性・議論中）

**背景**: mofusandのSUZURIセール告知ツイート（実商品写真+ポップなタイポグラフィ）を参考に、`worker/bot.js`のセール告知リプライ（現状テキストのみ）にバナー画像を添付する案を検討している。Bluesky（`app.bsky.embed.images`、月替わり壁紙で実装済みのパターンを流用可）・Mastodon（`uploadMediaToMastodon()`を流用可）とも技術的には添付可能。X（旧Twitter）への自動投稿は引き続き不可のため、Discord経由の転載用テキストという既存フローを維持する。

**画像サイズ**: WebSearchで調査した結果、Bluesky/Mastodonとも1200×1200（正方形、mofusandと同じ）・1200×675（16:9）のいずれも許容範囲内。グラフィック・宣伝カード系コンテンツには正方形が一般的とされ、mofusand実例とも一致するため正方形が有力候補。

**モックアップの試行錯誤（Python/PIL・`/tmp`スクラッチパッドで作成、コミットはしていない）**:

1. 1回目（design_a.png/design_b.png）: `Gloock`/`WorkSans`フォント使用 → **日本語グリフがなく文字化け**（この2フォントは月替わり壁紙の英数字専用で日本語非対応と判明）
2. 2回目（design_final.png、1200×675）: 実際のBot生成イラスト（`bot/2026-09-25`のサムネイルを`/thumb/:id`から取得）をTシャツ・ステッカーのポリゴン描画に合成。ユーザー評価:「テキストのみでは評価できない」「割引商品と販売中商品のイラストを載せるべき」との指摘を受けて対応
3. 3回目（design_square_v3.png、1200×1200）: 日本語フォントをサンドボックスの`IPAGothic`に変更・正方形化・タグ重なりを解消
4. 4回目（design_v4.png）: ユーザー評価「mofusandに比べて手抜き感がある、可愛くない、フォントが面白くない」を受けて改訂。原因分析: (a) ポリゴン手描きのTシャツ輪郭が素人っぽい、(b) `IPAGothic`が業務文書向けの無個性フォント、(c) 配色が全部同系色でメリハリがない、(d) 要素が均等配置で視線誘導がない。対策として、Google Fontsから`MochiyPopOne`（ポップ体見出し用）・`ZenMaruGothic`（丸ゴシック本文用）・`KiwiMaru`（未使用・手書き風の予備候補）を取得し使用、割引バッジを同系色ピンクから**黄色スターバースト**（紺の差し色と合わせ高コントラスト化）に変更。ユーザーからの評価待ちで議論中断

**残課題（未解決）**:

- Tシャツの表現が依然「ポリゴンで手描きした輪郭線」であり、実写プロダクト写真の質感には及ばない。本番実装時にどう解決するか要検討（selected candidates: (a) SUZURI公式の商品写真・テンプレート画像を人間が用意して都度差し替える運用にする、(b) 簡易ベクター表現のクオリティをさらに上げる、(c) 他の表現手法を探す）
- 本番実装するフォント（`MochiyPopOne`/`ZenMaruGothic`等）はOFLライセンスのGoogle Fontsだが、`worker/assets/fonts/`への追加が必要（Gloock/WorkSansと同じ「ビルド時ESM静的import」パターンを踏襲する想定）
- どの日のBot生成イラストをバナーに使うかという運用ルール（セール検知時点の最新投稿を使う案が有力・未確定）は前回セッションで指摘済みで、まだ結論が出ていない
- モックアップ自体はコミットされておらず、次回セッションで再現する場合は`worker/assets/fonts/`にフォントを追加し`/thumb/bot/YYYY-MM-DD`から実イラストを取得するスクリプトを再度書く必要がある（このセッションでのPythonスクリプトは`/tmp`スクラッチパッド内で消える）

**上記の残課題のうち、Tシャツの質感・フォント・イラスト選定は下記「C. Gemini×Satori分業方式」でおおむね方向性が出た（2026-09-29）。**

### C. Gemini×Satori分業方式（2026-09-29・パターン1の試作でユーザー評価「かなり魅力的になった」）

**経緯**: 同じ要件をGemini（無料版アプリ）に4パターン（1: ポップ・賑やか、2: 秋の季節感、3: 猫が宣伝、4: 上品・ミニマル）で描かせたところ、Claudeのモックアップより楽しげな雰囲気が大きく増した。ただしGeminiは文字・商品の正確さに欠けた（実際の誤り: 扱っていないリュックを描く、「最大」を二重に書く、缶バッジに猫でない柄を描く）。ユーザーは1・2を好み、まずパターン1で分業方式を試した。

**分業の役割（合意済み）**:

| 担当 | 内容 | 理由 |
| --- | --- | --- |
| Gemini | 完成図の草案 → 草案から文字と商品を消した背景（猫・紙吹雪・落ち葉等を残す）＋文字の配置情報（JSON） | 絵の演出・構図の発想はGeminiが得意。正確さが不要な部分 |
| SUZURI実画像 | セール対象グッズ（R2メタの`products[].previewImageUrl`） | 実物なので商品の取り違えが起きない |
| Satori（+resvg） | 割引額・締切・ショップ名・URL・値札の描画と、背景・グッズとの合成 | 指定どおりの文字を一字も間違えずに描ける |

**試作で確認できたこと**:

- **Geminiの文字・商品消去**: 背景に消し跡は見当たらず、そのまま使えた（無料版アプリで手動実行）
- **グッズ画像の取得**: `GET /meta/bot/YYYY-MM-DD`（認証なし）の`products[].previewImageUrl`（`lens.suzuri.jp`、500×500の透過PNG）を、MCPサーバーやSUZURI APIキーなしにクラウドセッションから取得できた。URL内の`500x500`を変えると大きい画像が取れる可能性があるが未検証
- **Satoriで再現できた表現**（Node.jsで`@cf-wasm/satori/dist/node.js`＋`@resvg/resvg-wasm`を使用、1080×1080で1枚約7秒）:
  - アーチ状の見出し: 1文字ずつ`transform: rotate()`して円弧上に絶対配置。文字幅が一律だと「I」「ッ」の前後が空くため、文字ごとに幅係数を持たせて補正した
  - グラデーション文字＋二重の縁取り: `backgroundClip: "text"`のグラデーションは縁取り（`textShadow`）と同じ要素で併用できないため、「焦げ茶の縁取り層」「白の縁取り層」「グラデーション層」の3枚を同じ位置に重ねた。縁取りは`textShadow`を円周16方向に並べて太さを出す
  - 両端に切り込みのあるリボン: CSSの三角形（`border`の透明色トリック）はSatoriで描けなかったため、SVGを`data:`URIの`<img>`として敷いた
- **白Tシャツが白背景に溶ける問題**: 色付きの円（Tシャツはオレンジ`#F4A259`、ステッカーは緑`#8FC1A9`）に白フチ・影を付けた台座に載せて解決。SUZURIプレビューURLの`white`を別色に変える案は、実際に販売していない色を見せることになるため不採用
- **値札**: 商品ごとに「Tシャツ 1,000円OFF」「ステッカー 100円OFF」の赤い丸バッジを付けた。見出しの「最大1,000円OFF」だけだと、ステッカーも1,000円引きと誤解されるため

**パターン2（秋の季節感）の試作結果（2026-09-29）**:

- Geminiの背景は草案（クリーム色の紙＋下半分の木の棚）と構図が異なり、画面全体が木の板の背景に描き直されていた。「消して」と頼んでも描き直されることがある
- 木の板が中間色のため、白いTシャツ・ステッカーは台座なしで目立った
- 初回は配置情報（JSON）の書式どおりに作ったところ、見出しが草案と違って見えるとユーザーから指摘があった。JSONは「白文字＋焦げ茶の縁取り」だったが、草案は逆の「焦げ茶の文字＋白の縁取り」で、アーチ配置・「最大」の縦書き・「円／OFF」の縦積みもJSONに含まれていなかった。Claudeが草案の画像を直接見て書式を合わせ直し（フォントも草案に近い極太の丸ゴシック＝Zen丸ゴシック Blackに統一）、草案にかなり近づいた
- 教訓: **配置情報（JSON）の書式情報（色・縁取りの向き・アーチ等）は当てにならない。位置の目安にとどめ、書式はClaudeが草案の画像を見て合わせる**。信頼度の一覧は`.claude/skills/sale-announcement/reference.md`の「配置情報（JSON）の信頼度」参照

**Google AI Studio版の作成と実投稿（2026-09-29）**:

- ユーザーの判断で、パターン1の方向性をGoogle AI Studio（Nano Banana＝`gemini-2.5-flash-image`＋APIキー）で作り直した。AI Studioの画像生成モデルはすべて有料で、Playgroundで使うにはGoogle AI PlanかAPIキーが必要だった
- 配置情報（JSON）は頼まず、草案と背景の2枚だけを用意してもらった。グッズは草案に使われたイラスト（`bot/2026-09-29`招き猫の日）の実物画像を`fetch-assets.sh`で取得した
- 背景は同じ会話で編集を頼んでも描き直され、文字の余白がなかったため、場面を切り出して縮小・下寄せする組み直しを合成側で行った。右下の硬貨1枚はユーザーの判断で手作業で消した
- 完成版を`compose-aistudio.mjs`として保存（投稿画像とバイト単位で同一の出力を再現確認済み）。JPEG（約300KB）に変換してユーザーがBluesky・Mastodonに手動投稿した。手順・設定・投稿文は`.claude/skills/sale-announcement/`参照
- **反響の確認**: セール終了翌日（2026-10-05）に、Bluesky（`public.api.bsky.app`の`getAuthorFeed`・`nyanmusu.bsky.social`）とMastodon（`mastodon.social/@nyanmusu`）の公開APIで、この投稿のいいね・リポスト（ブースト）・返信を確認する。同じ週の通常のBot投稿の反響と比べ、告知バナーに効果があったかを判断する材料にする
- **反響の確認結果（2026-10-04・10-05に公開APIで確認）**: 告知バナーに目立った効果は見られなかった
  - Bluesky: いいね1・リポスト0・返信1（自分の10/3の続きの投稿のみ）・引用0。同期間（9/29〜10/5）の通常のBot投稿4件は平均いいね2.25・リポスト0.25
  - Mastodon: fav0・ブースト0・返信1（自分の続きの投稿のみ）。比較用の通常投稿は抽出できなかった（公開APIの投稿一覧に該当が出なかったため。未精査）
  - フォロワー: Bluesky 106→111、Mastodon 24→25（告知との因果は不明）
  - 規模が小さい（診断時点で直近15投稿のいいね計11件）ため、1投稿の差はノイズの範囲。画像のデザインで反響が変わるかは判断できない
  - 未確認: SUZURIの売上・バナー経由のアクセス（Umami）、X・Instagram・Facebook・mixi2の数字（ユーザーに確認を依頼する）

**Bluesky・Mastodonへの自動投稿とDiscord送信（2026-09-29・実運用で成功）**:

- ユーザーの希望で、告知の投稿を手動からGitHub Actions経由の自動投稿に切り替えた（`.github/workflows/sale-announcement.yml`＋`scripts/post-sale-announcement.mjs`）。Discordには「両SNSの成否（投稿URL付き）」「X・Instagram等への転載用の本文（ハッシュタグ5つまで）」「Mastodon用の本文」「共通の代替テキスト」を送る
- 実投稿: Bluesky `https://bsky.app/profile/nyanmusu.bsky.social/post/3mwnyup3ahd2n`、Mastodon `https://mastodon.social/@nyanmusu/117354716984838537`（いずれも2026-09-29 23:07 JST。公開APIで1件ずつ投稿されたことを確認）
- ユーザーによる手動転載（2026-09-29、Discordの転載用テキストを使用）:
  - X: `https://x.com/hiroshikuze/status/2104949230502809603`（ユーザー個人のアカウント）
  - Instagram: `https://www.instagram.com/p/Dd4B_mpvpzb/`
  - Facebook: `https://www.facebook.com/share/p/19dQHjSkjS/`
  - mixi2: `https://mixi.social/@nyanmusu/posts/939f5f0a-44dc-4b58-8043-73e88afc61c0`
  - Discord（自動投稿の結果・転載用テキストの通知。ユーザーの非公開サーバー内のため、閲覧にはそのサーバーへの参加が必要）: `https://discordapp.com/channels/1390567808148045907/1480490867600134164/1554513631847125075`
  - 反響の確認方法: Bluesky・Mastodonは公開APIで取得できる。**Xは`https://api.fxtwitter.com/<ユーザー名>/status/<投稿ID>`で取得できる**（認証不要。応答の`tweet`に`likes`・`retweets`・`replies`・`quotes`・`bookmarks`・`views`。2026-11-23に確認。x.com本体はWebFetch・curlとも402で読めない）。Instagram・Facebookは認証や有料APIが必要で、Claude Codeからは取得できないため、ユーザーに各アプリの数字（いいね等）を教えてもらう。mixi2の公開APIの有無は未確認
- 途中で起きたこと:
  - GitHub Actionsに`MASTODON_*`が未登録だった（Workerにのみ登録）。ユーザーが登録したが、`MASTODON_INSTANCE_URL`の値の誤り（最初は接続不可、次は`/@nyanmusu`付きでHTMLが返る）でHealth Checkが2回失敗し、`https://mastodon.social`に直して通過した
  - 本番の1回目のpushで、お試し用フォルダから本番用フォルダへのファイルの入れ直しをgitが「名前の変更」と判定し、「追加」だけを探すワークフローが投稿を飛ばした。`git diff --no-renames`で修正し、やり直して投稿できた
- 手順全体（誰が何をするか）はスキル`sale-announcement`（`.claude/skills/sale-announcement/SKILL.md`）の「手順」にまとめた。次回はそこから始める

**秋のビッグセールの反響（2026-11-23に後から取得・10/5に予定していた確認の結果は記録されていなかった）**:

| 投稿 | いいね | リポスト | 返信 | その他 |
| --- | --- | --- | --- | --- |
| Bluesky（`3mwnyup3ahd2n`） | 1 | 0 | 1 | 引用0 |
| Mastodon（`117354716984838537`） | 0（お気に入り） | 0（ブースト） | 1 | - |
| X（`hiroshikuze/status/2104949230502809603`・`api.fxtwitter.com`で取得） | 1 | 0 | 1 | 引用0・ブックマーク0・**表示69** |

- 数字は2026-11-23時点の累計（セール終了翌日の10/5時点ではない）。セールから約2か月たっており、その後の増加はほぼないとみられる
- Xだけ表示回数が取れる。今後のセールでも、Xの表示回数を「どれだけ見られたか」の指標に使える
- Instagram・Facebook・mixi2は取得できず未確認

**ニンニンSALE（2026-10-23〜10-27）の予告投稿（2026-10-17・予告/開催中の2段階告知で初実施）**:

- セール開始の6日前に検知通知を受け、記事を手動確認（Gemini構造化抽出が地域制限エラーで失敗したため。詳細は`.claude/docs/architecture/sale-check-and-cleanup.md`の「2回目の構造化抽出失敗」参照）。対象はショップのTシャツ（700円引き）・缶バッジ（100円引き）・アクリルキーホルダー（100円引き）、**ステッカーは対象外**
- `worker/sale.js`の`_currentSale`を更新（PR #208でmain反映済み）
- 開始前のため「開催中」ではなく「開催予告」として先に認知を広げる案をユーザーが選択。`SKILL.md`「予告と開催中の2段階告知」として手順化した
- イラストは`bot/2026-10-14`（コスモス畑で微笑む白黒猫）。対象商品が3点のため、Bot作品の猫も含めて消した「花畑のみ」の背景に変更（商品が目立つ・`SKILL.md`「商品点数が多いときの背景」参照）。商品には白いカード台座＋影を付けて背景に埋もれないようにした
- 実投稿（2026-10-17 9:00 JST）: Bluesky `https://bsky.app/profile/nyanmusu.bsky.social/post/3mxzrxoux6g2g`、Mastodon `@nyanmusu/117453310174407671`
- 手動転載（予告・2026-10-17 12:04 JST）: X `https://x.com/hiroshikuze/status/2111292245806928170`（2026-11-23にユーザーが共有）。開催中版（10/23）のXは、ユーザーによると当時転載し忘れた可能性があり、記録も見つからないため、**Xには未転載（または不明）として扱う**（2026-11-23確認）。Bluesky・Mastodonへは投稿済み
- 途中で起きたこと: `git mv`＋`git reset`の組み合わせで誤って旧文言のままお試しプレビューをDiscordへ送ってしまった（`SKILL.md`「`git mv`は使わない」参照）
- 10/23 9:00 JSTに「開催中」版への差し替え・本番投稿のリマインダー、10/28 10:00 JSTに反響確認のリマインダーをClaude Code Remoteの`send_later`で予約済み
- 開催中版の実投稿（2026-10-23 20:20 JST）: Bluesky `https://bsky.app/profile/nyanmusu.bsky.social/post/3myk2pzn7uk2k`、Mastodon `@nyanmusu/117489955499829817`

**ニンニンSALEの反響確認（2026-10-28 10:00 JST・Bluesky/Mastodonの公開APIで取得）**:

| 投稿 | Bluesky（いいね/リポスト/返信） | Mastodon（お気に入り/ブースト/返信） |
| --- | --- | --- |
| 予告（10/17） | 3 / 0 / 0 | 0 / 0 / 0 |
| 開催中（10/23） | 0 / 0 / 0 | 0 / 0 / 0 |
| セール告知リプライ（10/26・10/27のBot投稿へ付いたもの） | （リプライは本一覧の対象外） | 0 / 0 / 0 |

- **通常のBot投稿との比較**（2026-10-14〜10-27のBot投稿10件）: Blueskyのいいねは0〜4件（合計18件・平均1.8件）、リポストは1件のみ。Mastodonは全投稿が0件。つまり、セール告知（予告3件・開催中0件）は通常投稿の範囲内に収まる
- **考察**: 2段階告知（予告→開催中）に、Bluesky/Mastodonの反響として測れる効果は見えない。ただしフォロワーが少なく、通常投稿でも反応が0〜数件のため、差が出るほどの母数がない。この数字だけで「効果なし」とは言えず、「測れなかった」が正確。SUZURIの売上（管理画面）は、このセッションからは取得できず未確認
- **Xの反響（2026-11-23に`api.fxtwitter.com`で後から取得）**: 予告（10/17）は表示44・いいね0・リポスト0・返信0・引用0・ブックマーク0。開催中版（10/23）のXは未転載の可能性があり取得できない（上記）
- 未確認: Instagram・Facebook・mixi2への転載分の反響は、Claude Codeから取得できない。ユーザーに数字を尋ねる

**SUZURIのブラックフライデー（2026-11-27 12:00〜12-08 23:59）の予告投稿（2026-11-23・予告/開催中の2段階告知の2回目）**:

- 記事（2026-11-20公開・`https://suzuri.jp/media/journal_black_friday_202611/`）はセール検知Cronが拾えず、ユーザーが共有して発覚した（Bug#51で検知を修正）。このショップの4商品は**すべて対象**: Tシャツ1,000円引き・アクリルキーホルダー300円引き・缶バッジ50円引き・ステッカー50円引き。`_currentSale`へ反映済み（PR #228。ステッカーも対象のため`stickerExcluded: false`を新設）
- イラストは`bot/2026-11-23`（紅葉の上で毛づくろいする三毛猫）。背景はブラックフライデーらしく黒地に金と紅葉（白いTシャツが白地に溶ける問題も避けられる）。対象商品が4点のため、文字・グッズ・猫をすべて消した背景を使い、商品を2×2の白いカード＋金の値引きバッジで並べた（`compose-blackfriday.mjs`）
- 草案に、添付したBot作品ではなく**mofusandによく似た猫**が描かれた。指示文の品質の目安に「e.g. mofusand」と書いていたためとみられる。背景から猫ごと消し、最終画像には残していない。指示文から他社名を外した（`prompts.md`の「他社キャラクターの名前を指示文に書かない」参照）
- 草案の文字は今回は正確だった（2026-09は崩れていた）。合成では、草案の配置・書式に合わせて描き直した
- 投稿文のリンクは11/23のTシャツの商品ページ（`https://suzuri.jp/nyanmusu/21455543/t-shirt/s/white`）。このデザインは14日間の販売のため**12/6〜7頃に販売終了**し、セール終了（12/8）より早い。開催中版では、その時点で販売中のデザインに替える予定
- 実投稿（2026-11-23 22:34 JST）: Bluesky `https://bsky.app/profile/nyanmusu.bsky.social/post/3n2yanfkec427`、Mastodon `@nyanmusu/117666012256546234`。公開APIで1件ずつ・画像付きを確認
- 途中で起きたこと: 環境のPillowが壊れていて使えず、JPEG変換はImageMagickの`convert`で行った（`SKILL.md`の「JPEG変換」参照）。お試し実行のpushで、Health Checkの`[3] Research`がJSONパースで1回だけ失敗した（告知とは無関係。`.claude/bugs-history.md`の「未対応バグ・改善項目」参照）
- Claude Code Remoteの`send_later`で予約済み: 11/27 10:00 JSTに開催中版の準備（投稿は12:00以降）、12/9 10:00 JSTに反響確認
- **開催中版の実投稿（2026-11-27 20:29 JST・ユーザー承認後）**: Bluesky `https://bsky.app/profile/nyanmusu.bsky.social/post/3n3c3jp6kiq2l`、Mastodon `@nyanmusu/117688170289064338`。公開APIで1件ずつ・画像付きを確認。予約の準備は10:00 JSTに行い、お試し実行は午前、本番はユーザーの承認が20:00台になったため、セール開始の約8時間半後の投稿になった
- 開催中版は、**11/24「和食の日」**の作品（グレーの猫・紅葉の背景）のグッズ画像とTシャツのリンク（`https://suzuri.jp/nyanmusu/21466844/t-shirt/s/white`）にした。11/23の作品は12/6〜7頃に販売終了しセール終了（12/8）より早いため、ユーザーが選んだ。販売は12/7〜8頃までの見込みで、セール終了の直前までリンクが有効
- 開催中版の手動転載（2026-11-27・ユーザー）: X `https://x.com/hiroshikuze/status/2126279170728903128`（2026-11-27 20:37 JST）、Instagram `https://www.instagram.com/p/DgPl6IcvqC0/`、Facebook `https://www.facebook.com/share/p/1DkZYn5x5Z/`、mixi2 `https://mixi.social/@nyanmusu/posts/acc589b9-2902-4265-bf7e-b72af0edaa1d`（追跡用のクエリ文字列は外した）。予告版と違い、4つとも転載された
- Xの反響（2026-11-27夜・投稿の約10分後・`api.fxtwitter.com`）: 表示7・いいね0・リポスト0・返信0・引用0・ブックマーク0。12/9の反響確認では、これと予告版（11/23）を、セール終了翌日の時点で比べる

**SUZURIのブラックフライデーの反響確認（2026-12-09 10:00 JST・セール終了の翌日・Bluesky/Mastodon/Xの公開APIで取得）**:

| 投稿 | Bluesky（いいね/リポスト/返信） | Mastodon（お気に入り/ブースト/返信） | X（表示/いいね/リポスト/返信） |
| --- | --- | --- | --- |
| 予告（11/23） | 2 / 0 / 0 | 1 / 0 / 0 | 40 / 0 / 0 / 0 |
| 開催中（11/27） | 3 / 0 / 0 | 0 / 0 / 0 | 33 / 0 / 0 / 0 |

- **通常のBot投稿との比較**（Bluesky・2026-11-15〜12-08の平日朝のBot投稿18件）: いいねは1〜10件（平均約5.1件）、リポストは多くて2件。告知2件（2・3件）は、いずれも通常投稿の平均を下回った。Mastodonは通常投稿も0〜1件で、告知（1・0件）は通常の範囲内
- **過去のセールとの比較（Xの表示）**: 秋のビッグセール（9/29）69、ニンニンSALE予告（10/17）44、ブラックフライデー予告40・開催中33。ブラックフライデーは2回の投稿の合計でも73で、1回の投稿で比べるとやや少ない。いいね・リポスト・返信は、3セールを通じてほぼ0
- **考察**: 告知の反響は、Bluesky・Mastodon・Xとも通常のBot投稿を上回らなかった。フォロワーが少なく母数が小さいため、差が出るほどの数字ではない（「効果なし」とは言えず「測れなかった」）。SUZURIの売上（管理画面）との照合は、このセッションからは取得できず未確認。Bluesky・Mastodonの「返信」には、Botが自分のBot投稿に付けるセール告知リプライが含まれる
- 未取得: Instagram・Facebook・mixi2の反響（Claude Codeから取得できない。ユーザーに数字を尋ねる）
- **SUZURIの売上（2026-12-09・ユーザーが管理画面で確認）: セール期間（11/27〜12/8）の売上は0**。ニンニンSALE・秋のビッグセールの売上は、このセッションでは未確認
- **セール期間の来訪（成長ループの週次集計・`growth:metrics`のIssue #225より）**: Umami訪問者（7日）は、11/30時点で125、12/7時点で78（セール前の11/23時点は86）。`suzuri-click`（7日）は、11/30時点・12/7時点とも**0**で、30日の合計も1（セール前の1件）。つまり、セール期間中もサイトへの来訪は週80〜130人あったが、サイトのグッズボタンからSUZURIへ進んだ人は0だった。**詰まっているのは「サイトを見る」から「SUZURIへ進む」の段階**で、割引の大きさ以前の問題とみられる
- 注意: `suzuri-click`は、サイト内のグッズボタンのクリックだけを数える。SNS告知のTシャツ商品ページへの直接リンクのクリックは、SUZURI側の計測（管理画面）でしか分からず、ここには入らない
- 後始末: `worker/sale.js`の`_currentSale`は、セール終了後も古い値（ブラックフライデー）が残る。`isSaleActive()`は期間外なら`false`を返すため、バナーやリプライは出ない（`/sale-info`は`{"active":false}`を確認済み）。次のセールで差し替えるため、`null`に戻すことは必須ではない
- 手動の転載（2026-11-23・ユーザー）: X `https://x.com/hiroshikuze/status/2124863559914168335`、Instagram `https://www.instagram.com/p/DgFiK32P0Nd/`、mixi2 `https://mixi.social/@nyanmusu/posts/249ff37e-1d45-4ef9-b2c4-588d765ca0e7`、Facebook（URLは個人アカウントのIDを含むため記録しない）。追跡用のクエリ文字列は外した。12/9の反響確認では、Xは`api.fxtwitter.com`で取得し（2026-11-23時点: 表示19・いいね0・リポスト0・返信0）、Instagram・Facebook・mixi2はユーザーに数字を尋ねる

**Geminiの配置情報をそのまま使えなかった点**（パターン1のSatori合成時に手動で補正した）:

- 見出し「SUZURI 秋のビッグセール 開催中！」を1行・58pxで指定してきたが、1080px幅に収まらないため「開催中！」を右下に分けた
- 見出しの位置が猫のパーティー帽と重なった
- 締切リボンが割引額に近すぎ、「1,000」のカンマの尾が隠れて「1.000」に見えた
- グッズの配置は情報に含まれていなかった

→ 本番化するなら、配置情報を人間（またはレビューするClaude Codeセッション）が確認する工程か、重なりを自動補正する仕組みが要る。

**セール対象商品の確認結果（秋のビッグセール 2026-09）**: SUZURIのセール記事（`https://suzuri.jp/media/journal_autumn_big_sale_202609/`、サンドボックスの`curl`で直接取得）によると、このショップの4商品のうち対象は**スタンダードTシャツ（1,000円引き）とステッカー（100円引き）のみ**。缶バッジ・アクリルキーホルダーは対象一覧に載っていない。最初の試作は4商品すべてを載せており、ユーザーの指摘で判明した。このショップのTシャツがスタンダードTシャツであることは未確認。

**運用フロー（合意済み・未実装）**:

- Geminiの呼び出しはGitHub Actions経由（`GEMINI_API_KEY`はActionsシークレットに登録済み）。セッションへのキー登録は「別セッションに引き継げない」「使い捨てキーの管理が負担」のためユーザーが却下
- Actionsの成果物はプレビュー専用ブランチにコミットし、Claude Codeセッションが取得してチャットに表示する（Discordからのコピペ往復は手間が大きいためユーザーが却下）
- Satori合成はキー不要なので、Claude Codeセッション内で待ち時間なしに何度でも作り直す。Actionsの1分待ちは「背景を描き直すとき」だけにする
- Workerでの自動生成はしない。月替わり壁紙でSatori/resvgがCPU上限を超え`error 1102`を繰り返したため（詳細は`architecture.md`の「月替わり壁紙プレゼント機能」参照）
- 本番ではGoogle AI Studio（API）で背景を作り直す必要がある（今回はGemini無料版アプリの出力で試した）

**残課題（未解決）**:

- 台座の下側がオレンジの帯に隠れる。要素の重なり順が指定どおりにならない原因は未調査
- Tシャツの値札が「1,000」の左下に少し重なっている
- 対象商品・値引き額をどこから取るか。`checkForNewSale()`がすでに商品ごとの`included`/`discountYen`を抽出しているので、人間が確認して`worker/sale.js`へ反映した値をバナーでも使う案が有力（Aの自動反映ルールと関係する）
- Geminiへの指示文のうち「文字と商品を消す」「配置情報をJSONで出す」の2つは、ユーザーが実際に入力した文面が記録されていない（`.claude/skills/sale-announcement/`にClaudeの再構成案を置いた）

**スキル一式の保存先**（2026-09-29に`.claude/prototypes/sale-banner/`から移動し、正式なスキル`sale-announcement`にした）: `.claude/skills/sale-announcement/`（合成スクリプト`compose-aistudio.mjs`〔実投稿版〕・`compose.mjs`〔パターン1〕・`compose-pattern2.mjs`〔パターン2〕・素材取得`fetch-assets.sh`・手順`SKILL.md`・参考情報`reference.md`・Geminiへの指示文`prompts.md`）。本番コードではない。新しい作業ディレクトリで`fetch-assets.sh`→`compose.mjs`を実行し、ユーザー評価済みの画像とバイト単位で同一の出力が再現できることを確認済み（2026-09-29）。素材（背景・グッズ画像・フォント約12MB）はコミットしていない。

### 次のアクション

次回セッション冒頭で、このセクションを読んでからA・B/Cどちらから再開するかユーザーに確認する。Aは2026-09-30に現行案（Actionsに集約）へ設計変更済み。再開時に、上の「実装前に詰める点」への回答（とくに`WORKER_URL`・`BYPASS_TOKEN`の登録状況とプルリクエスト作成の許可設定）と承認を得る。Cは2026-09-29にAI Studio版を自動投稿の仕組みで実投稿済み。2026-10-05に反響を確認し、結果をこの節に追記する（Claude Code Remoteの`send_later`で予約済み）。次のセールではスキル`sale-announcement`（`.claude/skills/sale-announcement/SKILL.md`）の「手順」から始める。

---

## 作品ごとのSEO/AIO対応（2026-10・保留・次回未定）

サイト全体のJSON-LDと`llms.txt`は実装済み（`.claude/rules/architecture.md`の「SEO/AIO対策」参照）。作品（`?id=bot/YYYY-MM-DD`）ごとの対応は、下記の制約と選択肢があるため保留した。

### 現状の制約

- フロントはGitHub Pagesの静的配信。`?id=`付きURLでも返るHTMLは毎回同じ`index.html`
- canonicalがトップ固定のため、検索エンジンは作品URLをトップと同じページとして扱う
- 作品の中身は`loadSharedImage()`がJSで後から描画する。JSを実行しないクローラー・多くの生成AIの取得ボットには見えない可能性がある
- `sitemap.xml`は、掲載したい作品URL（`github.io`）と同じホストに置く必要がある。Workerに置いても受理されない。作品URLを評価させる設計とセットでないと意味が薄い

### 選択肢

| 案 | 内容 | 長所 | 短所 |
| --- | --- | --- | --- |
| A. JSで書き換え | `loadSharedImage()`成功時に、`document.title`・canonical・JSON-LDを動的に書き換える | 変更が小さい | JS非実行のクローラー・AIボットには効かない。確実性が低い |
| B. Worker配信ページ | `/page/bot/YYYY-MM-DD`のようなURLでWorkerが構造化データ入りHTMLを返す（canonical・title・JSON-LD・本文を含む）。共有URLもこちらに寄せる | 確実。完全自動 | 新しいエンドポイントと共有URLの仕様変更が必要。規模が大きい |

### 決めること

- A・Bのどちらにするか（Bなら共有URL・Bot投稿のリンク先・RSSの`<link>`を新URLにするか）
- `sitemap.xml`の置き場所（Bなら、Workerの`workers.dev`に置く構成が成立する）
- ルートの`robots.txt`（リポジトリ`hiroshikuze.github.io`側）を管理できるか

---

## 運用改善（2026-10-21の事象から・未着手）

2026-10-21のBluesky 502・同テーマ連続の対応（Bug#45・PR #212）の際に挙がった、未実装の改善。いずれも今日の復旧には不要だった。

### 1. ギャラリー・RSSが同日2件目の保存先を参照しない

- **問題**: 手動で本番を再実行した日は、保存先が`bot/YYYY-MM-DD-2`〜`-9`になる（`findAvailableR2Id()`）。ギャラリー（`/meta/bot/YYYY-MM-DD`×14日分）とRSSは基本の保存先しか参照しないため、朝の古い絵が出る可能性がある。投稿のリンクは`-2`を指すので、リンク先は正しい。実際のUI表示は未確認
- **案**: 各日について`-2`〜`-9`のうち存在する最も番号の大きい保存先を採用する（R2読み取りが日数×最大8回に増えるため、`/meta`のサブリクエスト・CPUへの影響を先に見積もる）。または、再実行時に基本の保存先を上書きする（朝の絵が消えるため、SUZURI登録済みの場合の扱いに注意）
- **判断材料**: 発生頻度は低い（手動の再生成の日のみ）。14日で自動削除されるまでの表示の問題で、データ損失はない

### 2. `dryRun`パラメーターを大文字小文字に依らず受け付ける

- **問題**: `?dryRun=false`と完全一致しないと本番投稿にならない（`False`・`dryrun`はテスト実行のまま）。iPhoneの自動大文字・自動修正で入力ミスが起きうる。2026-10-21に「本番のつもりがテストのまま」になる事象があった（原因は特定できていない）
- **案**: パラメーター名・値を小文字に正規化して比較する。ただし**安全側（テスト実行）をデフォルトにする方針は維持する**（誤って本番投稿しないため）。`false`・`0`・`no`等を本番とみなす拡張は、誤爆のリスクを考えて慎重に決める
- **判断材料**: 小さな変更。`/bot/manual-run`のパラメーター解釈のテスト（`scripts/test-bot.mjs`）を先に更新する

### 3. 5xxのときに「投稿済みか確認してから1回だけリトライ」する自動復旧

- **背景**: 再投稿モード（手動）は実装済み。Bot Cron実行中に自動で復旧する案（案B）は、Cronの実行時間・サブリクエスト予算が逼迫している（Bug#32・Bug#41）ため見送った
- **案**: `runBot()`で投稿が5xx・タイムアウトのときだけ、`repostBot()`の確認処理（`listRecords`・`statuses`）で投稿済みかを調べ、未投稿と確認できたときだけ1回リトライする
- **判断材料**: 再投稿モードを実運用で何回か使って、確認処理の信頼性とコストを見てから判断する
- **2026-10-29追記**: Mastodonの投稿作成は、同じ`Idempotency-Key`で5xxを最大3試行リトライする形で実装済み（Bug#50）。この案（投稿済みを確認してから1回リトライ）が残るのは、冪等性キーのないBlueskyのみ

### 3b. 画像生成が両方失敗したときの自動再試行（2026-10-26・様子見）

- **背景**: 2026-10-26 7:00 JSTのBot Cronで、GeminiのタイムアウトとPollinations全モデルの失敗が同時に起き、その日の投稿が止まった（Bug#47）。手動で再実行したら成功した（一時的な障害）
- **案**: `runBot()`で`handleGenerate()`が失敗したとき、数十秒おいて1回だけ`handleGenerate()`をやり直す。投稿前の失敗なので二重投稿にならない
- **見送った理由**: 初回の障害で頻度が分からない。再試行すると、Cronの実行時間と外部通信（Gemini 1本＋Pollinations 4本）が約2倍になり、Bug#32・Bug#41で問題になった予算に影響しうる。まずPollinationsの失敗理由ログ（今回追加）で、原因と頻度を観察する
- **判断材料**: 失敗が月に複数回起きるようなら実装する。Cronに分岐を足さず、`runBot()`内で完結させる（新しいCronは増やさない。`git-workflow.md`のCron上限の注意参照）

### 4. 猫のポーズの追加（虫・猫草）

[Issue #211](https://github.com/hiroshikuze/anniversary-cat-worker/issues/211)に記録した。題材（屋内・食事・季節）との相性を、コードでどこまで絞れるかが論点。

### 5. リサーチプールの有効エントリが3件未満になる根本原因

季節の花補充が連日起きる一因（Bug#45）。`sourceUrlKind: "none"`の多発等を、プール生成のDiscord通知（`📊 生成 N/10件 → none除外 ...`）と`query-worker-logs.mjs`で調べる。直近テーマの除外は対症療法で、補充が必要な日の発生自体は減らさない。

## 購買導線のスマホ確認（2026-11-03・Playwright 375×667・改善案は未承認）

### 背景

個人開発者の記事（X: igarashi_dev「作ったWebアプリが伸び悩んでいる人へ。原因はたぶんこの5つのどれかです」。2026-08にnoteで公開された記事の転載）を読んだ。伸びない原因は「魅力不足」より「詰まり」が多い、という主張で、確認の順番は次の5つ。

1. 人が来る場所があるか
2. 来た人を逃していないか
3. 登録する理由があるか
4. 最初の一歩で詰まっていないか（スマホ実機で、次に押すボタンがスクロールなしで見えるか）
5. 決済の直前で落ちていないか（スマホで最後まで買ってみる）

当サービスに近いのは4と5。登録・決済は当サービスにはなく、決済はSUZURI（外部）で触れない点は記事の5と同じ。記事の数字は筆者のサービスのもので、当サービスの数字ではない。

### 確認方法

Playwright（Chromium）で、375×667・倍率2・モバイル端末・タッチ有効の設定にした。ローカルでフロントを配信し、Workerとの通信（`/sale-info`・`/meta`・`/image`・`/thumb`）を`page.route()`で差し替えて、共有URL（`?id=bot/...`）の結果画面を再現し、`getBoundingClientRect()`で位置を計測した。

- 商品の画像は仮画像で、本番のものではない。登録中の状態（Tシャツ・ステッカーが「準備中…」）とセール中の状態も再現した
- 確認用のスクリプトは、そのセッションの一時フォルダにあり、リポジトリには保存していない。必要なら`scripts/`に保存する
- この環境にはWebKitが入っておらず、iPhone Safariは再現できない

### 結果

- **初回訪問**（`localStorage`の`whatsNewSeen`が`APP_VERSION`（2026-05-24）と違う状態）では、「アップデート情報」のモーダルが自動で開き、絵の上に重なる。「閉じる」を押すまで絵が見えない。内容は2026-05の変更履歴。SNSのリンクから来る人の大半は初回訪問のはずで、記事の4にあたる。Safariはしばらく訪問がないと保存データを消すことがあり、再訪問者にも出る可能性がある（未確認）
- **SUZURIの導線が最初の画面の外にある**: ヘッダー・ロゴ・日付バッジで約320px、絵が320〜613px、キャプションが665pxで終わる。「グッズを買う（SUZURI）」は782px、最初の商品の行は806〜972px。最初の行を全部見るには約305pxのスクロールが必要。セール中はバナー（約50px）で商品がさらに約58px下がる。667pxはiPhone SE相当の画面全体の高さで、実際のSafariはアドレスバー等で見える範囲がより狭い。グッズがあることを示す手がかりが最初の画面にない
- **その日の最初の訪問者は、Tシャツとステッカーが「準備中…」**（押せず、タップするとトーストが出る）。ボットの絵のSUZURI登録は最初の訪問者のブラウザが行うため、登録が終わる約25〜60秒の間、4商品のうち2つが買えない
- 問題なし: 横スクロールなし、商品のタイルは143×167pxでタップしやすい、コンソールのエラーなし、セールバナーは2行に折り返すが崩れない

### 改善案（未承認）

1. 共有URL（`?id=...`）の訪問では、「アップデート情報」を自動で開かない（鐘のバッジだけにする）。変更が小さい
2. グッズの存在を最初の画面で分かるようにする（例: キャプションの近くに「🛍️ グッズを見る」の目印）。見た目に関わるため、CLAUDE.mdの手順どおり、実装前に模式図で方向性の合意を得る
3. 「準備中…」の見せ方の改善

### 未確認・次の一手

- 記事の2にあたる数字: Umamiの`suzuri-click`件数と共有ページの閲覧数（ユーザーに尋ねる。Claude CodeからUmamiにはログインできない）
- 本番Workerの実データでの再計測
- iPhone実機での確認


## 成長ループからの提案: SUZURIへの導線の計測漏れ（2026-11-25・未承認）

成長ループの初回サイクル（`.claude/growth/progress.md`の2026-11-25）で、ファネル3「グッズ興味」の指標`suzuri-click`が、直近30日で1件だった（訪問者347人。Issue #225の2026-11-23の集計）。コードを読んで分かった計測の漏れを記録する。成長ループはアプリのコードを変更しないため、提案にとどめる。

### 分かったこと

- `suzuri-click`は、結果画面の商品カード（`showGoods()`）のリンクにだけ付いている（`frontend/index.html`の`data-umami-event="suzuri-click"`）
- 同じ結果画面のセールバナー（`#g-sale-banner`の`https://suzuri.jp/nyanmusu`へのリンク）には、Umamiのイベントが付いていない。2026-11のブラックフライデーのように、セール中はこのバナーが商品より上に出るため、そこからSUZURIへ行った人は数えられていない
- Bot投稿・プロフィールからSUZURIへ直接行く人は、サイトを通らないためUmamiでは数えられない（これは仕組み上の限界で、直す対象ではない）

### 提案

1. セールバナーのリンクに`data-umami-event="suzuri-click"`と`data-umami-event-slug="sale-banner"`を付ける（slugで商品カードと区別できる）。変更は小さいが、`frontend/index.html`の変更のため、CLAUDE.mdの手順（Plan→Docs→Tests→Code）で行う
2. 30日で1件という値が、本当に興味の低さなのか計測の漏れなのかを分けるため、1の実施後に2〜3週分の`suzuri-click`を見比べる
3. 関連: 前の節の「SUZURIの導線が最初の画面の外にある」（改善案2）も、この段階の数字に効く可能性がある

## 成長ループからの提案: 週次の集計とループの実行時刻の順番（2026-12-07・未承認）

成長ループの定期実行（毎週月曜9:46 JST）が、その週の集計（`growth-metrics.yml`。設定は毎週月曜05:17 JST）より先に動き、前の週の集計を読んでいる。2026-11-30・2026-12-07の2回続けて起きた。

### 分かったこと

- Actionsの実行履歴では、定期実行は2026-11-23 09:54 JST・2026-11-30 10:56 JSTに動いた。設定の05:17 JSTより約4.6〜5.7時間遅い（GitHubの定期実行は混雑時に遅れる）
- そのため、ループは毎回7日前の集計を使う。鮮度（8日）の範囲内なので記録はできるが、実験の途中経過が1週ずつ遅れる

### 提案

1. `growth-metrics.yml`の定期実行を日曜の昼など、より早い時刻にする（ワークフローの変更のため、成長ループでは行わない）
2. または、スケジュールタスク「にゃんバーサリー成長ループ」の実行時刻を月曜の午後（例: 13時台）に遅らせる（アカウント側の設定。オーナーが変更する）

追記（2026-12-14）: 3回目も同じだった。2026-12-07の集計は10:52 JSTに書かれ（設定より約5.6時間遅い）、2026-12-14のループ（9:46 JST）の時点では今週分の集計はまだ無かった。
