# 過去のバグ履歴

## 一覧（2026-10追加）

Bug#1〜30の本文は[`archive/bugs-history_01-30.md`](archive/bugs-history_01-30.md)へ移動した。番号で探すときはこの表で収録ファイルを確認する。

| Bug# | 題名 | 収録ファイル |
| --- | --- | --- |
| 1 | Gemini画像生成が404になる（2026-03） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 2 | sourceUrlがvertexaisearchリダイレクトURLになり404（2026-03） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 3 | BotがHTTP自己呼び出しでURL設定ミスにより動作しない（2026-03） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 4 | Cron曜日指定がずれていた（2026-03） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 5 | Bluesky画像アップロードがサイズ超過で失敗（2026-03） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 6 | 記念日の根拠リンクが表示されない（2026-03） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 7 | SUZURI在庫切れ商品の購入リンクが有効になっていた（2026-03） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 8 | SUZURIの全商品が在庫切れ表示になる（2026-03） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 9 | SUZURIに著作権表示なし画像がアップロードされていた（2026-03） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 10 | fal.ai AuraSRのCDN画像をbase64変換してWorkers CPU時間超過（2026-04） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 11 | fal.ai CDN URLをSUZURIに直接渡すと0バイトエラー（2026-04） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 12 | AuraSR 4xがSUZURI 20MB上限を常に超過し実質アップスケールなしに（2026-04） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 13 | fal.ai運用イベントのDiscord通知（2026-04） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 14 | Pollinationsが常に先着し、Gemini画像が使われない（2026-04） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 15 | Geminiプロンプトの「holding or surrounded」制約がvisualHintと競合（2026-04） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 16 | ボット経由のTシャツが1024px低解像度のままSUZURI登録されていた（2026-04） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 17 | ギャラリーとloadSharedImageの同時実行によるSUZURI重複登録（2026-04） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 18 | ボット画像のSUZURI登録でkanjiCharが失われ🐾になる（2026-04） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 19 | Gemini API 502平文レスポンスでSyntaxErrorが伝播しBotがクラッシュ（2026-04） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 20 | runBot()がR2リサーチプールを参照せずhandleResearch()を直接呼んでいた（2026-04） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 21 | かなモードでruby HTMLがテキストとして表示される（2026-05） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 22 | startGenerate()が画像生成後の結果表示でkana/en変種を無視していた（2026-05） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 23 | エラーメッセージのkana対応漏れ（getRateLimitMessage・err.message）（2026-05） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 24 | SUZURIマテリアルが画像1件につき2つ作成され、片方がクリーンアップから漏れて孤立する（2026-06） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 25 | 季節補充フォールバックのvisualHintが花以外の季節要素にも「花びら」を指示し季節と矛盾する画像になる（2026-06） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 26 | Gemini生成画像が季節と無関係に桜の花びらを描き込む（2026-06） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 27 | Gemini生成画像が丸皿（陶器プレート）風にレンダリングされる（2026-07・原因未確定） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 28 | 外部通信リトライ監査で4つのギャップを発見・修正（2026-07） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 29 | 共有URL閲覧中のエラー再試行が元の画像ではなく新規生成に置き換わる（2026-07・Issue#149） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 30 | Geminiがtheme等のプレーンテキストフィールドにruby HTMLを混入させBluesky投稿が失敗（2026-07） | [archive/bugs-history_01-30.md](archive/bugs-history_01-30.md) |
| 31 | 季節補充フォールバックにthemeKana/descriptionKana/themeEn/descriptionEnが欠落しかなモード・英語モードで日本語にフォールバックする（2026-07） | このファイル |
| 32 | Cron Trigger実行がWorkers Free プランのCPU時間上限（10ms）を恒常的に超過し投稿が途中で止まる（2026-08） | このファイル |
| 33 | visualHintの主役名詞がテーマを猫に擬人化し画像内に2匹目の猫顔が出現（2026-09） | このファイル |
| 34 | updateMetaInR2()の非アトミックread-modify-writeによるロストアップデートでSUZURI商品が多重登録（2026-09） | このファイル |
| 35 | 新規Cron Trigger追加がCloudflareアカウント全体の上限（Workers Free 5本）超過でデプロイ失敗（2026-09） | このファイル |
| 36 | resvg.wasmをR2から実行時fetchしてコンパイルする設計がCloudflare Workersの動的コード生成禁止に抵触しカレンダー合成が常に失敗（2026-09） | このファイル |
| 37 | 月替わり壁紙の月名バッジに月番号が欠落・カレンダーなし版の被写体が上寄りで下に不自然な余白（2026-09） | このファイル |
| 38 | 月替わり壁紙のオーバーレイ（月名バッジ・カレンダー帯・署名）がスマートフォン実機で画面端に見切れる（2026-09） | このファイル |
| 39 | 月替わり壁紙の署名（© nyanmusu）が両バージョンとも判読不能（2026-09） | このファイル |
| 40 | ダッシュボードの手動Scheduled送信が監査ログ・Cronイベントログいずれにも残らず、想定外の本番投稿が発生し実行者を特定できなかった（2026-09） | このファイル |
| 41 | 期限切れエントリのクリーンアップとBot投稿generate()が同一Cron・同一サブリクエスト予算を共有し、GeminiとPollinations両方が同時タイムアウトして投稿失敗（2026-09） | このファイル |
| 42 | Tシャツ背面画像のSUZURIマテリアルが14日後の自動削除から漏れ、142件蓄積していた（2026-10） | このファイル |
| 43 | short形式のBot投稿URLがpageUrl（個別作品URL）を無視しSITE_URL（トップページ）固定になっていた（2026-10） | このファイル |
| 44 | Discovery応答が地域制限等でエラーになると候補0件となり、固定の旧モデル（gemini-2.5-flash）に落ちて生成が400で失敗、sale-checkの構造化抽出が2日連続で止まった（2026-10） | このファイル |
| 45 | Bluesky APIの502で片方だけ投稿に失敗し、復旧手段がなかった。同日にテーマ・構図が2日続けて酷似した（2026-10） | このファイル |
| 46 | `npm test`がセール期間の実日付に依存し、セール期間中はrunBot系3件が失敗してCI（Health Check）が落ちる（2026-10） | このファイル |
| 47 | Bot投稿でGeminiがタイムアウトしPollinations全モデルも失敗し、画像生成に失敗して当日の投稿が止まった（2026-10） | このファイル |
| 48 | Gemini APIの前払いクレジットが枯渇し、画像生成が止まっても原因がDiscordに出なかった（2026-10） | このファイル |
| 49 | SUZURI登録が同じ作品に重複して走り、マテリアルとfal.aiジョブが増えた（2026-10） | このファイル |
| 50 | 再投稿モードのMastodon投稿済み確認が403で`unknown`になり、再投稿できなかった（2026-10） | このファイル |
| 51 | SUZURIセール検知Cronがブラックフライデーを検知できず、Discord通知が出なかった（2026-11） | このファイル |
| 52 | Bot投稿の画像が色紙風になり、外周に細い茶色の枠線が描かれた（2026-12） | このファイル |
| 53 | Bot投稿の画像で猫の前足が3本になり、テーブルに頼んでいない苔玉のような物が載った（2026-12） | このファイル |
| 54 | Blueskyの月替わり壁紙投稿で`#壁紙`がリンクにならず、`#猫壁紙`は`#猫`までしかリンクにならなかった（2026-12） | このファイル |
| 55 | Bot投稿の画像の背景がクリーム色で、余白の自動トリミングが何も切らず、四辺に大きな余白が残った（2027-01） | このファイル |

## 過去に修正した問題（再発防止）

### 31. 季節補充フォールバックにthemeKana/descriptionKana/themeEn/descriptionEnが欠落しかなモード・英語モードで日本語にフォールバックする（2026-07）

- **症状**: ユーザー報告「かなモード設定中のスクリーンショットで、桔梗の季節（7/16〜7/31・季節補充フォールバック発動日）にふりがなが付かなかった」
- **原因**: `generateResearchPool()`の季節補充ブロック（当日のリサーチプールが3件未満のときに発動。`worker/index.js` 373〜389行目）が生成するフォールバックエントリのオブジェクトリテラルは、Geminiを一切呼ばず`theme`/`description`のみを直接組み立てており、`themeKana`/`descriptionKana`（かなモード用ruby HTML）と`themeEn`/`descriptionEn`（英語モード用）が最初から存在しなかった。通常のGemini生成エントリはこれら6フィールドすべてを含むため、季節補充フォールバックの日だけ`themeKana`等が`undefined`になり、フロントエンドの「既存データにthemeKanaがない場合は日本語にフォールバック」という既存の後方互換ロジックが働いて、ふりがな・英語表示なしの日本語表示になっていた
- **影響範囲**: かなモード（`?lang=kana`）と英語モード（`?lang=en`）の両方。季節補充フォールバックは通常10%の確率でのみ選ばれる低頻度の分岐だが、リサーチプールが3件未満になる日（Gemini検索結果が乏しい日）には必ず発動する
- **修正**: `SEASONAL_FLOWERS`配列の既存24エントリ（`visual`/`style`と同じ人手管理パターン）に、花の名前のふりがな用`kana`フィールド（ruby HTML、例: 桔梗→`<ruby>桔梗<rt>ききょう</rt></ruby>`）と英語名`en`フィールド（例: `Balloon Flower`）を追加。新規`getSeasonalFlowerKana(dateStr)`/`getSeasonalFlowerEn(dateStr)`を`getSeasonalFlowerVisual()`と同じパターンで新設し、`generateResearchPool()`の季節補充フォールバックで`theme`/`description`の固定テンプレート部分（「の季節」「今の季節を彩る」）のふりがなと組み合わせて`themeKana`/`descriptionKana`/`themeEn`/`descriptionEn`を組み立てる。GeminiのAPI呼び出しは追加しない（実行時コストゼロ・24種類の固定パターンのため事前に人手で用意可能）
- **テスト**: `scripts/test-bot.mjs`に`getSeasonalFlowerKana()`/`getSeasonalFlowerEn()`の全24エントリ検証（kanaはruby HTML形式・enはASCIIのみ）を追加。`generateResearchPool()`自体は非exportのため既存の`getSeasonalFlowerVisual()`等と同じ方針でgetter関数単位のテストに留める
- **場所**: `worker/index.js` `SEASONAL_FLOWERS` `getSeasonalFlowerKana()`（新設）`getSeasonalFlowerEn()`（新設）`generateResearchPool()`
- **教訓**: 通常経路（Gemini API呼び出し）とフォールバック経路（固定値の直接組み立て）が同じデータ構造（`theme`/`description`等のフィールド一式）を返す設計では、通常経路にフィールドを追加した際にフォールバック経路が追随しているか確認する。今回はかなモード追加（`themeKana`/`descriptionKana`）・英語モード追加（`themeEn`/`descriptionEn`）のどちらの実装時にも季節補充フォールバックへの反映が漏れていた

### 32. Cron Trigger実行がWorkers Free プランのCPU時間上限（10ms）を恒常的に超過し投稿が途中で止まる（2026-08）

- **症状**: 2026-08-04 22:00 UTC以降、両方のCron Trigger（`0 15 * * *`・`0 22 * * 1-5`）がCloudflareダッシュボードの実行履歴に1件も記録されなくなった。`wrangler.toml`へのコメントのみの変更で再デプロイしCron Trigger登録をリフレッシュしたところ実行自体は復旧したが、その後ダッシュボードから手動でScheduledイベントを送信した際、R2への画像保存（`bot/YYYY-MM-DD`）は成功したにもかかわらずBluesky/Mastodon投稿・Discord完了通知が一切行われなかった
- **原因調査**: Cloudflare公式ドキュメント（[Workers Limits](https://developers.cloudflare.com/workers/platform/limits/)）で、Workers Freeプランの「CPU time per Cron Trigger」上限が**10ms**であることを確認。一方、過去の正常時のCronイベントログのCPU時間は**243〜297ms**（上限の約20〜30倍）で恒常的に推移していた。公式ドキュメントには「isolateには不定期の超過を許容する内部的な猶予があるが、恒常的に超過し続ける場合は実行が終了させられる」と明記されており、これまで動作していたのはこの非公式な猶予に依存していたためと考えられる。2026-08-04以降この猶予が尽きた（または打ち切られた）結果、Cron実行自体が記録されなくなり、再デプロイ後もCPU時間予算切れで`runBot()`の後半（Bluesky/Mastodon投稿・Discord通知）まで到達できないケースが発生したと推定される
- **恒久対応（未実施・検討中）**: Workers Paidプランへのアップグレード（月$5〜）でCPU時間上限が30秒（1時間未満間隔のCron Trigger）に緩和される。ただし2026-08時点でSUZURI等による収益がまだ発生していないため、まずは無料枠内でCPU時間を削減する最適化を試み、それでも不安定な場合に移行を検討する方針とした
- **暫定対応（実施済み）**: `runBot()`実行パス内でCPU時間を消費している不要な重複処理を洗い出し、以下を解消した
  - `worker/bot.js`: 同一base64画像データが`saveToR2()`・`shrinkImageIfNeeded()`のサイズ判定・Bluesky投稿用バイト列変換の3箇所で毎回デコードし直されていた。1回のデコード結果を使い回すよう変更
  - `worker/bot.js`: `graphemeLength()`/`truncateToGraphemes()`が`Intl.Segmenter`を毎回新規生成し、上限を超えない場合でも常に全文を書記素分割していた（`Bug#30`で追加した安全網）。JS文字列の`.length`（UTF-16コード単位数）は書記素数の上界であることを利用し、`text.length <= max`の場合はSegmenterを呼ばずに済むfast pathを追加。`Intl.Segmenter`インスタンスはモジュールスコープで1つを使い回す
  - `worker/index.js`: `handleGenerate()`が`getSeasonalStyleTone()`用のJST日付を`toJSTDateStringWorker(new Date())`で独自に再計算していたが、`runBot()`側で同じ日付をすでに計算済みだった。`body.jstDateISO`として渡せる場合はそれを再利用するよう変更（後方互換: 未指定時は従来通り自前で計算）
  - `worker/bot.js`: Discord通知の裏面漢字表示行が、`handleResearch()`側で`normalizeKanjiChar()`によりすでに正規化済みの値に対して同じ正規表現で再判定していた。単純な値比較（`_k && _k !== "😺"`）に置き換えて正規表現を削除。季節補充フォールバック由来の`kanjiChar: null`（`normalizeKanjiChar()`を通らない）も正しく「なし→🐾」表示になることを確認した上で修正（サブエージェントの初期提案`_k === "😺" ? ... : ...`はこの`null`ケースを見落としており`"null（採用）"`と表示するバグを持っていたため採用せず修正）
  - `worker/bot.js`: `buildHashtagFacets()`/`buildUrlFacets()`がそれぞれ独自に`new TextEncoder()`を生成していた（`createPost()`1回あたり最大3インスタンス）。モジュールスコープの単一インスタンスを共有するよう変更
  - `worker/bot.js`: `research.description ?? ""`を`runBot()`内4箇所で毎回再評価していたのを、`desc`変数に1回だけ代入して使い回すよう変更
- **見送った項目**: `buildThemeTag()`の3重計算（`runBot()`・`buildPostText()`・`buildMastodonText()`各々で再計算）とヘッダー文字列の2重組み立ては、`buildPostText()`/`buildMastodonText()`のシグネチャ変更が必要で`scripts/test-bot.mjs`内の既存テスト呼び出し箇所への影響範囲が広い一方、正規表現・テンプレートリテラルの計算コスト自体は`Intl.Segmenter`や`Date`系ほど高くないため、今回は見送った
- **観測性の追加（実施済み・上記の暫定対応を実測で検証するため）**:
  - `wrangler.toml`に`[observability.traces]`を有効化（ベータ期間中無料）
  - Cron・HTTPエンドポイント問わず「重そうな処理」の前後に`performance.now()`計測を追加。`worker/index.js`の`recordCpuCheckpoint(step, ms, kv = null)`に共通化し、`console.log`（`[cpu] {step}: {ms}ms`形式）と、既存のレート制限で呼び出し回数が有界な経路（`research`・`generate`・`suzuriCreate-backTextureDecode`・`shrinkImage`・Cron）のみ`incrementCpuTimeKv()`によるKV日次集計（キー`cpu-time:YYYY-MM-DD`）を行う。`/usage`と同じ`GET /cpu-usage`エンドポイントで直近30日分を取得できる
  - `research`/`generate`の計測は`handleResearch()`/`handleGenerate()`内部（`fetchWithRetry()`のネットワーク待ちを含まない同期処理区間のみ）に実装し、Cron・`/research`・`/generate`・`generateResearchPool()`の10並列呼び出しすべてを1箇所でカバーする
  - `/image/:id`（`getImageFromR2()`）はレート制限がなく高頻度に呼ばれるため、Workers KV Freeプランの書き込み上限（1,000回/日）を圧迫しないよう`console.log`のみに留め、`recordCpuCheckpoint()`は使わない（循環import回避のため`r2-storage.js`は`worker/index.js`をimportしない設計上の理由もある）
  - `scripts/health-check.js`に`/cpu-usage`を呼びCIログにステップ別サマリーを出力するチェック（`[W4]`）を追加。これによりCloudflareダッシュボードを都度確認せずとも、Claude CodeセッションがGitHub Actionsログから実測CPU時間を確認できるようになった
- **テスト**: 既存の`scripts/test-bot.mjs`（657件+26件）で全項目が動作変更なしであることを回帰確認。fast path追加箇所・`incrementCpuTimeKv()`・`recordCpuCheckpoint()`には正常系/累積/境界値のテストを追加
- **場所**: `worker/bot.js`（`shrinkImageIfNeeded()` `graphemeLength()` `truncateToGraphemes()` `runBot()` `buildHashtagFacets()` `buildUrlFacets()`）・`worker/index.js`（`handleResearch()` `handleGenerate()` `incrementCpuTimeKv()`（新設）`recordCpuCheckpoint()`（新設）`/cpu-usage`（新設）`/suzuri-create`ハンドラー）・`worker/r2-storage.js`（`getImageFromR2()`）・`wrangler.toml`・`scripts/health-check.js`
- **教訓**: Cloudflare WorkersのCPU時間制限は「たまたま動いている」状態が長く続くことがあり、実際に制限を超過している事実に気づきにくい。定期的にダッシュボードのCronイベントログでCPU時間の実測値を確認し、プランの公式上限と比較する習慣が必要。またLLMエージェントが提案する「一見安全な簡略化」も、分岐の全パターン（今回は`null`という第3の値）を网羅しているか必ず自分で検証してから適用する。さらに、コード削減の最適化だけでなく「効果を実測で検証できる仕組み」自体を併せて整備しないと、修正が本当に効いたのか確認する手段がなくなる（`/usage`と同じKV集計＋API公開パターンをそのまま流用できた）
- **追加調査・対応（2026-08、`/cpu-usage`稼働後の実測データ取得後）**: 上記の観測性追加後、初回の実測データ（`generateResearchPool()`の0:00 JST Cron分）で`research`ステップが`maxMs=94ms`（10ms上限の約9倍）という懸念のある値を示した。掘り下げたところ、`handleResearch()`/`handleGenerate()`の計測区間（`tCpuStart`〜`recordCpuCheckpoint()`呼び出し）に、本来除外すべき`incrementUsageKv()`の`await`（KV `get`→`put`の2回のネットワークラウンドトリップ）が含まれており、実際のCPUバウンドな同期処理（JSON.parse・正規表現・`stripHtmlTags()`等、通常1ms未満）ではなくこのKV往復が計測値を水増ししていたことが判明した。
  - **是正**: `performance.now() - tCpuStart`の計算を`incrementUsageKv()`呼び出しより前に移動し、KV往復を計測区間から除外した
  - **副次対応**: `handleResearch()`/`handleGenerate()`・`generateResearchPool()`・`runBot()`・`scheduled()`・`fetch()`の`/research`・`/generate`ハンドラーに`ctx`（Workers `ExecutionContext`）を新たに通し、`incrementUsageKv()`・`recordCpuCheckpoint()`の呼び出しを`ctx.waitUntil()`で背景化した（`ctx`未指定時は従来通り`await`する後方互換設計）。これによりKV書き込みの完了を待たずに`handleResearch()`/`handleGenerate()`が結果を返せるようになり、HTTPエンドポイントの応答速度・Cron全体の壁時計時間の両方が改善する。`/suzuri-create`のfal.aiキュー処理ですでに使われている`ctx.waitUntil()`パターンを踏襲した
  - **検討したが採用しなかった案**: Cloudflare Workersは1 invocationにつき単一のV8アイソレート（真のマルチスレッド不可）のため、KV書き込みの「マルチスレッド化」自体は選択肢にならない。またCPU時間課金・上限はinvocation全体（`waitUntil()`の背景処理を含む）に対して適用されるため、`ctx.waitUntil()`はCPU時間予算そのものを増やすものではなく、あくまでI/O待ちをクリティカルパスから外すための手段である点に注意
  - **教訓（追加）**:「ネットワーク待ちを含まない同期処理のみを計測する」という設計意図があっても、計測区間の途中に見落としたawait（今回は使用量集計のKV書き込み）が紛れ込むと計測値が大きく歪む。計測ポイントを追加・変更する際は、区間内のコードを1行ずつ「これはCPUバウンドか、I/Oバウンドか」を確認する
  - **横展開（同日追加）**: `/suzuri-create`ハンドラー内の`suzuriCreate-backTextureDecode`計測（`incrementUsageKv()`とのペアはなく`recordCpuCheckpoint()`単体だが、同じく`await`でクリティカルパスをブロックしていた）にも同じ「計測確定→ctxがあればwaitUntil・なければawait」パターンを適用した。この箇所は`fetch()`ハンドラー内にインラインで書かれておりexportされた関数がなかったため、`_recordBackTextureDecodeCpu(cpuMs, env, ctx)`としてテスト可能な形に切り出した（`_pollFalAndGetTexture()`等の既存の「依存関数を引数で受け取る」切り出しパターンを踏襲）
  - **見落とし・追加是正（同日）**: `worker/bot.js` `runBot()`内の`shrinkImage`計測（`recordCpuCheckpoint("shrinkImage", ..., env.RATE_KV)`）にも同じブロッキングパターンが残っていた。`runBot()`はすでに`ctx`を受け取るようになっていたにもかかわらず、この呼び出しだけ`ctx`を使わずawaitしたままだった（実装時の見落とし）。「ctxがあればwaitUntil・なければawait」パターンが4箇所目の重複になったため、共通ヘルパー`_deferOrAwait(promise, ctx)`に抽出し、`handleResearch()`・`handleGenerate()`・`_recordBackTextureDecodeCpu()`・`runBot()`のshrinkImage計測の4箇所すべてで使うようリファクターした
  - **教訓（同種パターンの見落とし対策）**: 同じ設計変更を複数箇所に適用する際、grep等で`recordCpuCheckpoint(`・`incrementUsageKv(`の全呼び出し箇所を機械的に洗い出してから着手しないと、一部の呼び出し（今回は`env.RATE_KV`を渡している箇所のみが対象で、`kv`省略の呼び出しは対象外という判断が必要だった）を見落とす。修正対象の判定基準（第3引数にKVを渡しているかどうか）を明文化してから横展開すると漏れを防ぎやすい
  - **本番実測での確認（同日）**: 上記デプロイ後、フロントエンドの生成ボタンで実際に`/research`・`/generate`を呼び出し`/cpu-usage`を確認した。`generate`のcalls/totalMsは増加し`ctx.waitUntil()`背景化が機能していることを確認できた一方、`research`のcallsは変化しなかった。これは不具合ではなく、`/research`が当日のリサーチプール（`research-pool/YYYY-MM-DD.json`）にヒットする限り`handleResearch()`自体が呼ばれずCPU計測も発生しないという既存の設計（プール優先方式）通りの挙動である
  - **`generate`の残存する高い計測値の切り分け（同日）**: KV往復除去後も`generate`ステップは`maxMs=666ms`と依然として高い値を示した。原因を推測で済ませず実測で切り分けるため、`generate`ステップの計測区間のうち`JSON.parse(resText)`単体の所要時間だけを`generate-jsonParse`という別ステップとして追加計測することにした（Gemini画像生成レスポンスはbase64画像データを含む大きめのJSONのため、`JSON.parse()`自体が支配的コストである可能性が高いという仮説を検証する目的）
  - **CPU時間とネットワークI/O待ちの関係（公式ドキュメントで確認・同日）**: [Cloudflare Workers Limits](https://developers.cloudflare.com/workers/platform/limits/)で「Waiting on network requests (such as fetch() calls, KV reads, or database queries) does not count toward CPU time」と明記されていることを確認した。CPU時間は実際にコードを実行している時間のみを測定し、fetch・KV等のI/O待ちは「Duration」（壁時計時間）には含まれるがCPU時間には計上されない。これは`ctx.waitUntil()`によるI/O待ちの背景化がCPU時間予算そのものを増やすものではなく、あくまでクリティカルパス（応答速度）を改善する手段であるという既存の理解と整合する
  - **自己招入したレースコンディション・テストで検出（同日）**: `generate-jsonParse`追加実装時、`recordCpuCheckpoint("generate", ...)`と`recordCpuCheckpoint("generate-jsonParse", ...)`の2つのPromiseを先に生成してから並行して`_deferOrAwait()`に渡す設計にしたところ、両者が同じKVキー（`cpu-time:YYYY-MM-DD`）へ並行してGET→PUTする形になり、read-modify-writeが競合して一方の更新が失われるバグを自ら作り込んでいた。事前に追加していたテスト（`ctxなし: 応答が返るまでにcpu-time KVへ書き込まれている`）がこれを即座に検出した。修正は、同じKVキーに書き込む2つのチェックポイントを1つの非同期関数にまとめて内部で直列に`await`し、`ctx.waitUntil()`/`_deferOrAwait()`には単一のPromiseとして渡す形にした（`usagePromise`は別キー`usage:YYYY-MM-DD`のため引き続き並行実行してよい）
  - **教訓（同じKVキーへの並行書き込み）**:「Promiseを先に生成してから並行実行する」という最適化パターン（`usagePromise`/`cpuPromise`を先に作ってから`_deferOrAwait()`に渡す設計）は、書き込み先のKVキーが異なる場合にのみ安全。同じ日次ドキュメント（`usage:YYYY-MM-DD`・`cpu-time:YYYY-MM-DD`等）に対して複数のステップを記録する箇所を追加する際は、既存の書き込みと同じキーを共有していないか必ず確認し、共有する場合は直列化する

### 33. visualHintの主役名詞がテーマを猫に擬人化し画像内に2匹目の猫顔が出現（2026-09）

- **症状**:「草の日」テーマの生成画像で、メインの猫（白いラグドール）とは別に、草むらの中に猫の顔がもう1つ描かれているとユーザーから報告。生成に使われた実際のプロンプトも合わせて共有された
- **原因**: `handleResearch()`のvisualHint生成指示「主役となる名詞（動物・物・人物）を1〜2語で先頭に抽出」に従い、Geminiが「草」というテーマ自体を擬人化して`cute green cat`という主役名詞を選んでいた。`_buildGeminiPrompt()`のSetting行にそのまま挿入されるため、画像生成モデルが「猫を含むシーンに、さらにもう1匹の緑の猫」を描画してしまう。2026-07に未対応のまま残っていたバグ（食材が主役名詞になり猫に合成される＝半夏生でタコの足が生えた件・`.claude/rules/architecture.md`参照）と同じ原因の類型で、対象が食材から植物に広がったケース
- **修正**: Bug#27（丸皿画像）と同じ「原因が確定していても対症療法を主策・原因対処を補助策とする」方針で両方実施
  1. **主策**: `_buildGeminiPrompt()`の末尾ネガティブ指示群に`Only the cat(s) described above should have a face, eyes, or expression. Do not depict grass, plants, flowers, food, or any other scenery element with a face, eyes, or anthropomorphized expression.`を常時追加。従来`eatingAction`が真のときのみ付与していた食べ物専用の同種指示はこれに統合・廃止した（重複防止）。`_buildPollinationsPrompt()`にも同趣旨のキーワード`only the cat has a face, no faces on other objects`を追加
  2. **補助策**: `handleResearch()`のvisualHint生成指示に「主役名詞はテーマそのものの実際の姿で表現し、テーマを猫や他の動物に擬人化しない」制約を追加
- **副次的な確認事項**: ユーザーが同時に指摘した「Discord通知のプロンプト表示が途中で途切れる」件は、`notifyDiscord()`の2,000文字上限による表示上の切り詰め（既存仕様どおり）であり、実際にGemini APIへ送信されるプロンプト自体は途切れていないことを確認した
- **テスト**: `scripts/test-bot.mjs`の`_buildGeminiPrompt`テスト群に、常時ネガティブ指示（猫以外への顔禁止）が`eatingAction`の有無にかかわらず含まれることの回帰テストを追加。`_buildPollinationsPrompt`にも同趣旨のキーワードが含まれることを確認するテストを追加
- **場所**: `worker/index.js` `_buildGeminiPrompt()` `_buildPollinationsPrompt()` `handleResearch()`（visualHint生成プロンプト文言）
- **教訓**: 2026-07に「設計の影響範囲が広いため別セッションで判断」として先送りしたバグは、症状の対象（食材→植物）を変えて再発した。visualHintの主役名詞抽出という設計そのものが「テーマを動物・人物として表現する」ことを許容している限り、対象を変えた再発は今後も起こりうる。先送りしたバグはドキュメントに記録するだけでなく、根本にある設計判断（主役名詞に動物・人物も許可する）自体が抱えるリスクとして次回発生時にすぐ参照できる形にしておく

### 34. updateMetaInR2()の非アトミックread-modify-writeによるロストアップデートでSUZURI商品が多重登録（2026-09）

- **症状**: ユーザー報告「09-08『国際識字デー』の缶バッジ・アクリルキーホルダーが多重登録されている」。Workers Logsと本番R2メタを照合し、07:02 JST（中央グループ=can-badge+acrylic-keychain）と08:33 JST（別訪問者アクセス集中）に同一グループが2回登録され、SUZURI上に同titleのマテリアルが3件（正常時は右グループ・中央グループ各1件＝2件）存在することを確認した
- **原因**: `worker/r2-storage.js` `updateMetaInR2()`が`get→JSでマージ→put`の非アトミックな実装だった。中央グループ（同期・07:02:41完了）の書き込み直後に、右グループ（`ctx.waitUntil()`内でfal.ai処理後・07:02:58完了）が古い状態を元に上書きし、`materialId=20867579`がR2メタの`materialIds`から消失（lost update）。R2側が「中央グループ未登録」という誤情報を持ち続けたため、`/suzuri-create`の重複防止チェックが機能せず08:33 JSTに再登録された。2026-06のBug#24（materialIdがR2に保存されず孤立）の直接の続編で、当時は配列化という対症療法のみで根本の非アトミック性は放置されていた
- **手動復旧**: 孤立した`materialId=20867579`をユーザーがSUZURI APIから手動削除。過去3日（Logs保持上限）・14日（R2保持期間）を棚卸ししたが他に実害は見つからなかった
- **修正**: `updateMetaInR2()`をR2条件付きPUT（`onlyIf: { etagMatches: obj.etag }`。**当初`obj.httpEtag`と実装し2026-09-09に`obj.etag`へ訂正**、詳細は下記追記参照）による楽観的並行性制御+有界リトライ（`maxRetries=5`）に書き換え。競合時（`put()`が`null`）は再取得してマージし直しリトライ。リトライ枯渇時はthrowし、SUZURIマテリアル作成済み（課金対象商品がすでに存在）の呼び出し箇所（右/中央グループ・`/resume-hires`）ではDiscord通知を追加
  - **`httpEtag`と決めた根拠（誤り・2026-09追記で訂正）**: 公式ドキュメント（`developers.cloudflare.com/r2/api/workers/workers-api-reference/`を直接fetch）に実例はなかった。`wrangler dev --local`でのMiniflare実地検証はサンドボックスのネットワーク制約（`put()`単体で`Network connection lost`）により不可だったため、グローバルインストール済みwranglerが依存するMiniflareソース（`.../miniflare/dist/src/workers/r2/bucket.worker.js`）を直接読み、`etagMatches`が`// "If-Match"`とコメントされ（RFC 9110のIf-Matchはクォート付き必須）ていることから`httpEtag`と判断した。**実行検証はできておらず参照実装ソースの読解による判断**（誤っていても`onlyIf`が競合を検出できないだけで新規不具合は生まない設計のつもりだった）
  - **ユーザー環境での追加検証も不可（2026-09追記）**: ユーザーに依頼し（1）WSL bash（workerdバイナリがGLIBC_2.32以降を要求しUbuntuでは起動不可）（2）PowerShellでの`--local`（`put()`単体で`Network connection lost`）（3）実際にCloudflareアカウントへログインし使い捨てR2バケット`etag-verify-test`を新規作成のうえ`--remote`（ローカルエミュレーション非経由・実R2 API使用）の3パターンで試行したが、（3）も含めすべて`put()`単体呼び出しの時点で同一エラーとなった。バケット作成（管理API）は成功しているためランタイムのR2バインディング呼び出し（データプレーン）側のみに問題があると推定されるが特定には至らず、本バグ修正自体とは独立した環境・ツール側の問題と判断し追跡を打ち切った
  - **本番デプロイ後に実際に発覚（2026-09-09追記）**: デプロイ翌日、`/suzuri-create`のcenter/rightグループが`Discord通知「SUZURIマテリアル作成済みだがR2メタ書き込みに失敗」`＋エラーメッセージ`Conditional ETag should not be wrapped in quotes ("e8466577...")`で複数回失敗しているとユーザーから報告があった。`developers.cloudflare.com/r2/api/workers/workers-api-reference/`を改めて直接fetchし、「`httpEtag`はHTTPレスポンスヘッダー用のクォート付き文字列、`etag`は生のハッシュ値で`onlyIf.etagMatches`/`etagDoesNotMatch`にはクォートなしの`etag`を使う」と明記されているのを確認した。**「実行検証はできておらず」と自己申告していた推測が外れていたケース**。`onlyIf: { etagMatches: obj.httpEtag }`を`onlyIf: { etagMatches: obj.etag }`に修正した
  - **見落としの理由**: 上記の`httpEtag`判断はMiniflare参照実装のコメント（`// "If-Match"`）という間接証拠のみに基づいていた。今回`developers.cloudflare.com/r2/api/workers/workers-api-reference/`を同じセッション内で改めて直接fetchしたところ、`etag`と`httpEtag`の使い分けが明記されたセクションが実際には存在しており、当時のfetchで見落としていたか、参照した範囲が不十分だった可能性が高い
  - **テストが検知できなかった理由**: `scripts/test-bot.mjs`の`makeMockBucket()`は`onlyIf.etagMatches`の値を「常にクォート付き文字列同士で比較する」実装だったため、本番コードが誤って`httpEtag`（クォート付き）を渡していても、モック側もクォート付きを期待する実装のまま平仄が合ってしまい、テストは正常系として通過していた。モックが本物のworkerd R2 API（クォート付き`etagMatches`自体を`JSG_REQUIRE`で拒否する）の制約を再現していなかったため、実装のバグとモックのバグが噛み合って隠れた典型例
- **テスト**: `makeMockBucket()`をetag挙動（書込毎に更新・`onlyIf`不一致で`put()`が`null`）を再現するよう拡張し、2者/3者同時書き込みの回帰テスト・リトライ回数のpin・リトライ枯渇時のthrowを追加
- **見送った項目**: `incrementUsageKv()`/`incrementCpuTimeKv()`/`sale-check.js`のKV書き込みにも同型の問題があるが、KVには条件付き書き込みがなく移植不可・実害も軽微なため対象外
- **場所**: `worker/r2-storage.js` `updateMetaInR2()`・`worker/index.js`（Discord通知追加）・`scripts/test-bot.mjs`
- **教訓**: 複数呼び出し元が同一キーへ非同期タイミングで書き込む設計の`get→merge→put`は必ずロストアップデートを起こしうる。対症療法（Bug#24の配列化）は症状を隠すだけで、根本原因から形を変えて再発する。外部APIの未確認挙動は実行検証できない場合、参照実装ソースという次善の一次情報を探し「実行検証していない」旨を明記して判断する
- **教訓（2026-09-09追記）**:「実行検証できないので公式ドキュメント＋参照実装ソースで判断し、その旨を明記する」という誠実な進め方をしても、参照した一次情報自体を読み違える・見落とすリスクは残る。**未検証の判断はデプロイ後に実際のログ・エラーで裏を取るまで「暫定」として扱い**、本番投入後に想定通り動いているかの確認を怠らないことが重要。また、モックはテスト対象コードの誤りに合わせて書くと「実装のバグとモックのバグが噛み合って隠れる」（本件の`httpEtag`同士比較モック）ため、**外部APIの制約（今回なら「クォート付きetagMatchesはAPI側が拒否する」）はモック側にも明示的に再現し、テストで実際に拒否されることを検証する**べきだった
- **`httpEtag`誤用の実害・削除ロールバック追加（2026-09-09追記）**: `obj.etag`修正版のデプロイ前、約12.6時間（2026-09-08 15:07 UTC〜2026-09-09 03:44 UTC）バグが本番に存在し続けたため、この間の`updateMetaInR2()`呼び出しは条件が常に真（`meta.json`は`/generate`成功時に必ず作成済みのため`onlyIf`のクォート付きetagは毎回例外を投げる）となり**発生確率100%**だった。この間ユーザーが同じボット画像の共有ページを複数回訪問し、そのたびに「R2側は未登録」と誤認されて再登録が走ったため、`bot/2026-09-09`の絵1件に対し**孤立マテリアルが8件（center/rightペア×4組）**発生した。ユーザーからの指摘（「今後のロールバック」提案依頼）を受け、`updateMetaInR2()`が最終的に失敗（リトライ枯渇）した場合に`deleteSuzuriMaterial()`で直前作成分を削除する補償処理`_updateMetaOrRollback()`を追加した（詳細は`.claude/rules/architecture.md`の「`updateMetaInR2()`最終失敗時のSUZURIマテリアル削除ロールバック」参照）。これにより将来同種の障害（etag以外の原因でR2書き込みが最終失敗するケースを含む）でも孤立マテリアルの累積を防げる
- **教訓（2026-09-09再追記）**: Discord通知だけの安全網は「検知はできるが実害（孤立の累積）は防げない」。実害を及ぼす失敗パスには通知に加えて**可能な限り補償（ロールバック）を実装し、実害そのものを消す**方が根本対応になる。今回は「通知して人間の手動削除に委ねる」設計を一段進め、削除まで自動化することで、同種の障害が起きても孤立が積み上がらないようにした
- **手動復旧（2026-09-11追記）**: `_updateMetaOrRollback()`導入（2026-09-09 10:01 UTC）より前に発生した8件の孤立マテリアル（`bot/2026-09-09`「重陽の節句」・ロールバック機構がまだ無かったため自動削除されず残存）を、別セッションが`query-worker-logs.mjs`で`POST /materials 完了`ログを時系列相関させて特定した。center/rightペア×4組=8件（`20875043`/`20875044`/`20875276`/`20875280`/`20876425`/`20876426`/`20876430`/`20876431`）に加え、httpEtag修正直後（03:57 UTC）に2訪問者が競合して余剰生成された2件（`20876620`/`20876622`。R2の`materialIds`には記録されているため14日後には自動削除されるが、即時性を優先し前倒しで削除）の計10件をユーザーがSUZURI APIから手動削除した。現在の`products`は`20876621`（缶バッジ/アクキー）・`20876624`（Tシャツ/ステッカー）のみを正しく指しており、他の直近日（09-10以降）への影響はないことも確認済み

### 35. 新規Cron Trigger追加がCloudflareアカウント全体の上限（Workers Free 5本）超過でデプロイ失敗（2026-09）

- **症状**: 月替わり壁紙機能（PR #179）マージ後、`Deploy Worker to Cloudflare`ワークフローがCloudflare APIエラーで失敗した。`npx wrangler deploy`のログ: `A request to the Cloudflare API (/accounts/***/workers/scripts/anniversary-cat-worker/schedules) failed. This account has reached the Workers Free limit of 5 cron triggers per account. [code: 10072]`。Workerスクリプト本体のアップロード自体は成功していた（`Uploaded anniversary-cat-worker`のログあり）が、Cronスケジュール同期のAPIコールのみが失敗した
- **原因**: Cron Triggerの上限はCloudflare **アカウント単位**（Workers Freeは5本/アカウント、Paidは250本）であり、**Worker単位ではない**。月替わり壁紙機能の実装時、`wrangler.toml`の`crons`配列を3本→4本（`"0 3 * * *"`追加）に増やす設計にしたが、これはこのWorker単体の本数のみを見た判断だった。実際にはこのアカウントに他プロジェクト（`yobiko`・`yobiko-staging`）もデプロイされており、それぞれ1本ずつCron Triggerを使用していたため、アカウント全体では「本Worker3本＋他2本＝5本（すでに上限ちょうど）」の状態で、そこへ本Workerの4本目を足したことで6本になり拒否された
- **気づいた経緯**: ユーザーに「マージしたので監視して下さい」と依頼され、GitHub Actionsのワークフロー実行結果を確認したところ`Deploy Worker to Cloudflare`が失敗（`conclusion: failure`）していることに気づいた。失敗ジョブのログを取得し上記エラーメッセージを特定。ユーザーに「Cronが5つとは何を指すか」と問われた際、このWorker単体のダッシュボード画面（スクリーンショット）を見せてもらったところ登録済みCronは3本のみ（4本目`"0 3 * * *"`は登録失敗のため反映されていない）であることが確認でき、「アカウント全体」という説明の根拠が視覚的にも裏付けられた
- **修正**: `yobiko-staging`はステージング環境として本番と同一のCron挙動を維持する必要があるとの理由で削減を見送り、代わりに独立Cron`"0 3 * * *"`の新設自体を取りやめ、月末チェックロジックを既存の`"0 15 * * *"`（リサーチプール生成用の毎日Cron）の`scheduled()`分岐内に`ctx.waitUntil()`で相乗りさせる設計に変更した（`wrangler.toml`の`crons`は3本に戻る）。これに伴い月替わり壁紙の生成時刻はユーザー当初希望の12:00 JST頃から0:00 JSTに変更となった
- **場所**: `wrangler.toml`・`worker/index.js` `scheduled()`・`worker/bot.js` `resolveTargetYearMonth()`のドキュメントコメント
- **教訓**: 新しいCron Triggerを追加する変更をレビュー・実装する際は、対象Worker単体の`crons`配列の本数だけでなく、**同一Cloudflareアカウントにデプロイされている他のWorker/プロジェクトが使用中の本数**も考慮する必要がある。この情報はコードベース内には存在せず（アカウント全体の状態は他プロジェクトのリポジトリ・Cloudflareダッシュボードにしかない）、事前にユーザーへ確認するか、Cloudflareダッシュボードで実際の使用状況を確認しない限り、ローカルの`wrangler deploy --dry-run`では検知できない（ビルドは通り、実際のCronスケジュール同期APIコールでのみ失敗するため）。新規Cron追加時は「このアカウントに他にいくつWorkerがあり、Cronを何本使っているか」を実装前にユーザーに確認する習慣が有効。可能な限り新規Cronを追加せず、既存Cronの分岐内に処理を相乗りさせる設計を優先する

### 36. resvg.wasmをR2から実行時fetchしてコンパイルする設計がCloudflare Workersの動的コード生成禁止に抵触しカレンダー合成が常に失敗（2026-09）

- **症状**: 月替わり壁紙機能（PR #179/#180）デプロイ後、ユーザーが`POST /monthly-wallpaper/regenerate`を手動実行したところ、Bluesky/Mastodonへの投稿自体は成功した（`bskyOk: true, mastoOk: true`）が、レスポンスに`composited: false`が含まれていた。`query-worker-logs.mjs`で実ログを確認したところ、`compositeMonthlyWallpaper失敗、未加工画像にフォールバック: WebAssembly.instantiate(): Wasm code generation disallowed by embedder`という警告が出ており、カレンダー格子・月名バッジ・祝日色分けのオーバーレイ合成が毎回失敗し未加工画像にフォールバックしていた
- **原因**: `worker/svg-render.js`の`ensureResvg(bucket)`が、R2（`IMAGE_BUCKET`）から`fetch()`（実体は`bucket.get()`＋`arrayBuffer()`）で取得した生のWASMバイト列を、実行時に`mod.initWasm(wasmBytes)`（内部で`WebAssembly.instantiate(bytes, imports)`を呼ぶ）でコンパイルしようとしていた。Cloudflare Workersはセキュリティ上（JITスプレー対策）、リクエスト処理中の動的WASMコード生成（生バイト列からの`compile`/`instantiate`）を禁止している。この制約はWorkers公式ドキュメントで一般に知られているが、実装時（このセッションの前半）は「バンドルサイズ節約のためR2に置いて実行時fetchする」という設計だけを検討し、Workers側のこの実行時制約自体を検証していなかった
- **気づいた経緯**: `resvg.wasm`のR2アップロード（`wrangler r2 object put`、当初は誤ってローカルR2エミュレーションに書き込んでおり`--remote`フラグ不足で二重に手間取った）完了後、ユーザーに実際の`POST /monthly-wallpaper/regenerate`実行を依頼。返ってきたJSONレスポンスの`composited: false`フィールドに違和感を覚え、`worker/bot.js`のコードを確認して「合成失敗時のフォールバックを示すフィールドだ」と特定。GitHub Actionsの`query-worker-logs`ワークフローをMCP経由で手動発火し、実際のCloudflare Workers Logsから`console.warn`に出力されたエラーメッセージ本文を取得して原因を確定した
- **修正**: Photon（`worker/image-utils.js`・`import wasm from "@silvia-odwyer/photon/photon_rs_bg.wasm"`）が実際に本番で正常動作している「WASMをビルド時にESM静的importしてプリコンパイルする」パターンに統一した。`ensureResvg()`を`const { default: resvgWasm } = await import("@resvg/resvg-wasm/index_bg.wasm"); await mod.initWasm(resvgWasm);`に変更（`bucket`引数・R2取得ロジックを削除）。`@resvg/resvg-wasm`の`initWasm()`実装（`node_modules/@resvg/resvg-wasm/index.mjs`）を確認し、引数が`Response`でない場合は`WebAssembly.instantiate(module, imports)`（コンパイル済み`WebAssembly.Module`のインスタンス化のみ）を呼ぶ経路に入ることを確認済み。静的importされたWorkers上の`.wasm`はビルド時に`WebAssembly.Module`としてプリコンパイルされるため、この経路は動的コード生成の禁止に抵触しない。修正後`wrangler deploy --dry-run`でビルド成功・gzip後約2.05MB（Workers Free 3MB上限内）を確認し、当初懸念していたバンドルサイズ超過も実測では発生しなかった
- **場所**: `worker/svg-render.js` `ensureResvg()`・`worker/image-utils.js` `compositeMonthlyWallpaper()`（`bucket`依存の除去）・`worker/bot.js` `runMonthlyWallpaperPost()`（`compositeMonthlyWallpaperFn`へ渡す`deps`から`bucket`除去）
- **教訓**:「WASMをバンドルせずランタイムで外部ストレージから取得してコンパイルする」という設計は、Cloudflare Workersでは**原理的に動作しない**（V8分離環境のセキュリティ制約）。WASMをWorkersで使う場合は常にビルド時のESM静的import（`import x from "*.wasm"`）でプリコンパイルする一択であり、バンドルサイズが懸念される場合でも「実行時fetch」は解決策にならない。この制約は`wrangler deploy --dry-run`では検知できない（ビルド自体は通り、実際のリクエスト処理時にのみ失敗するため）。新しい外部WASMライブラリを追加する際は、既存のPhoton実装パターン（静的import一択）を機械的に踏襲し、「サイズが気になるから実行時fetchにする」という設計を最初から選択肢から外す。CLAUDE.mdの「変えてはいけない設計判断」に一度記録した内容でも、実機検証前の設計判断は誤りうる（今回のように後で覆すこと自体は問題ないが、覆す際は必ずCLAUDE.mdの当該行も更新する）

**追記（2026-09・同日中に発覚した第2の障害）**: 上記修正をデプロイし、ユーザーに再度`POST /monthly-wallpaper/regenerate`を実行してもらったところ、依然として`composited: false`のままだった。`query-worker-logs.mjs`で再確認したところ、今度は別のエラー`Already initialized. The `initWasm()` function can be used only once.`が出ていた。

- **原因**: `compositeMonthlyWallpaper()`はカレンダー版・署名版の2つのオーバーレイを`Promise.all([applyOverlay(calendarElement), applyOverlay(signatureElement)])`で**並行**生成しており、それぞれが`renderElementToPng()`経由で`ensureResvg()`を呼ぶ。`ensureResvg()`は`if (_resvgReady) return;`という真偽値チェックだけで二重初期化を防いでいたが、これは非同期処理の競合に対して安全ではない（古典的なdouble-checked lockingの欠陥）。2つの並行呼び出しが両方とも`_resvgReady === false`を見てから初期化処理に入り、片方の`mod.initWasm()`が完了する前にもう片方も`initWasm()`を呼んでしまい、`@resvg/resvg-wasm`側の「一度きり」制約に抵触していた。この競合はR2実行時fetch版のコードにも同じ構造で存在していたが、最初のエラー（動的コード生成禁止）がその手前で毎回先に発生していたため露見していなかった
- **気づいた経緯**: 1つ目の修正をデプロイ後、ユーザーに`POST /monthly-wallpaper/regenerate`の再実行を依頼したところ、応答は`composited: false`のまま変化なし。再度`query-worker-logs`ワークフローを手動発火し、実ログから新しいエラーメッセージを特定した
- **修正**: `ensureResvg()`を進行中の初期化`Promise`を共有する「シングルフライト」パターンに変更し、並行呼び出しがあっても実際の初期化処理（`initWasm()`呼び出し）が1回に限定されるようにした（`_resvgInitPromise`変数を追加）。あわせて、WASMロード処理自体を`_loadResvg()`として切り出し`ensureResvg(deps = {})`が`deps.loadResvgFn`で注入可能にすることで、一度きりのロード関数を模した依存注入でこのレースコンディション自体を`scripts/test-bot.mjs`でユニットテスト可能にした（実際の`@resvg/resvg-wasm`のWASM読み込みはNode.jsテスト環境では動作しないため、Photonと同じく依存注入によるロジック検証にとどめている）
- **場所**: `worker/svg-render.js` `ensureResvg()`・`_loadResvg()`
- **教訓**:「真偽値フラグ＋`if (flag) return;`」による非同期処理の重複実行防止は、**並行呼び出しに対しては安全ではない**（両方が古い値を読んでから処理に入る競合が起きる）。一度きりの初期化APIを扱う場合は、フラグではなく「進行中のPromiseを共有するシングルフライトパターン」を使う。今回は1つ目のバグ（動的コード生成禁止）の陰に隠れて2つ目のバグ（並行呼び出しの競合）が発覚しなかった。1つの修正で本番検証が通らなかった場合、「まだ同じ問題か」と決めつけず、修正後に改めて実ログを取得して**エラーメッセージ自体が変わっていないか**を必ず確認する（今回は`query-worker-logs`の再実行でメッセージが変わっていたことに気づき、別問題だと判断できた）

### 37. 月替わり壁紙の月名バッジに月番号が欠落・カレンダーなし版の被写体が上寄りで下に不自然な余白（2026-09）

- **症状**: Bug#36修正のデプロイ後、Bluesky実投稿を目視確認したところ2点の見た目の問題が見つかった。(1) 左上の月名バッジが「October」「2026」のみで、事前生成バッジPNG時代の元デザインにあった大きな月番号「10」が表示されていない。(2) カレンダーなし版（署名のみ）の画像で、被写体（猫）が画面上部に寄っており、下部に不自然な空白が残っていた。ユーザーから両方とも指摘を受けて発覚した
- **原因**:
  - (1) Satori/resvgへの書き換え（`worker/image-utils.js` `_buildCalendarOverlayElement()`の`monthBadge`）で、元のバッジPNGデザイン仕様（「October」＋大きな「10」）のうち月番号の要素を実装し忘れていた
  - (2) `compositeMonthlyWallpaper()`はカレンダーあり版・なし版とも同一のcover-crop画像（`baseImg`/`baseBytes`）を共有していた。`reserveCalendarSpace`のプロンプト指示（`_buildGeminiPrompt()`/`_buildPollinationsPrompt()`）が画像下部に余白（実測30〜46%）を空けさせるため、カレンダーあり版はその余白をカレンダー帯（半透明パネル）で覆えるが、カレンダーなし版は覆うものがなく被写体の位置がそのまま見えてしまっていた
- **気づいた経緯**: ユーザーがBluesky投稿のスクリーンショットを共有し、「カレンダー無し版について画像を中央にするという話ではありませんでしたか？またOctober 2026について10の文字がなくなっていませんか？」と指摘。(2)については「被写体を上下中央に配置してください、下を開けるのも不自然です」と追加で意図を確認した
- **修正**:
  - (1) `monthBadge`を横並び（`flexDirection: "row"`）に変更し、大きな月番号（`String(month)`）を左に、月名＋年を縦積みブロックにして右に配置
  - (2) 既存の`_detectCropBox()`（`/generate`の自動トリミング機能・`autoCropImage()`と共通のWASM非依存ロジック）を再利用し、カレンダーなし版限定で被写体のバウンディングボックスを検出→検出領域を切り出して同じcover-fitアルゴリズムで1080×1920に再フィット（ズームイン＋再センタリング）する処理を追加した。`maxMarginRatio`は`/generate`用デフォルトの`0.2`ではなく`0.5`を指定（実測30〜46%の余白量を正しく検出するため）。検出できない・失敗時は元のクロップにフォールバックし、カレンダーあり版の生成には影響させない
- **場所**: `worker/image-utils.js` `_buildCalendarOverlayElement()`・`compositeMonthlyWallpaper()`
- **教訓**: 事前に作成した設計仕様（元のバッジPNGデザイン案の「October」＋「10」の2要素構成）が、その後の実装方式の転換（ビットマップ→Satoriベクター）の過程で一部要素が抜け落ちても、ユニットテストが「3要素を持つ」のような粗い構造チェックしかしていないと検知できない（既存テストは`el.props.children.length === 3`のみで、バッジ内部に月番号が含まれるかは検証していなかった）。**視覚的な完成度に関わる要素は、実際に生成された画像をユーザーが目視確認するまで検知できない場合がある**ことを前提に、レイアウト変更を伴う実装ではモックのユニットテストに加えて実機での目視確認を早い段階で依頼する。また、カレンダーあり版専用に設計された要素（プロンプトの余白確保指示等）を「カレンダーなし版」にもそのまま流用する際は、その要素がなし版でも意味を持つか（この場合は「余白を隠すもの」がなし版には存在しない）を個別に検討する必要がある

**追記（2026-09・同日中に発覚した第3の障害）**: 上記(2)の修正（検出領域を切り出して`coverCrop()`で1080×1920へズームイン再フィットする方式）をデプロイし、ユーザーに`POST /monthly-wallpaper/regenerate`の再実行を依頼したところ、`error 1102`が返りDiscord通知も届かなかった。

- **症状**: `error 1102`（Cloudflareの公式エラーコード。Workerがリクエスト処理中にCPU時間またはメモリの上限を超過し、基盤側に強制終了されたことを示す）がcurlの応答として返り、`POST /monthly-wallpaper/regenerate`のレスポンス自体（JSON）が得られなかった。Discord通知（1通目・2通目とも）も一切送信されなかった
- **原因**: `query-worker-logs.mjs`で実ログを確認すると、`[monthly-wallpaper] ... generate 完了 source=gemini`ログの直後に`[error]`（リクエストログ行のエラーマーキングのみで具体的なエラーメッセージなし）が記録され、それ以降のログ（`カレンダー合成失敗`警告や`R2保存完了`等）が一切出力されていなかった。これはJS例外（`try/catch`で捕捉されコンソールにメッセージが出る）ではなく、Cloudflareプラットフォーム自体がリクエストを強制終了した際の典型的なログパターンである。原因は、Satori×2レンダリング＋resvgラスタライズ×2＋Photon合成×2という元々CPU負荷の高い処理に、直前の修正（(2)のズームイン方式）が**フル解像度の追加Lanczos3リサイズ**を丸ごと1回上乗せしたため、CPU予算（Workers Freeの公式上限10msだが、Bug#32で確認された非公式な猶予〔243〜297ms実績〕を含めても）を超過したためと判断した
- **気づいた経緯**: ユーザーから「curlコマンド実行後このエラーが出てDiscordも更新されません」と報告を受け、`query-worker-logs`ワークフローを再度手動発火して実ログを確認した
- **修正**: ズームイン方式（検出領域の切り出し＋`coverCrop()`での再フィット＝追加のLanczos3リサイズを伴う）を廃止し、**リサイズを伴わない「同一スケール内でのシフトのみ」**の軽量な再センタリングに変更した。`baseImg`を作る手前のスケール済み画像（`scaledImg`）を解放せず保持しておき、検出した被写体の垂直中心に応じて`scaledImg`内のクロップ開始位置（`y1`）をずらして`crop()`し直すだけにする（`resize()`の追加呼び出しをゼロにした）。`scaledImg`に十分な垂直方向の余剰がない場合は効果が限定的というトレードオフがあるが、CPU予算超過でリクエストごと失敗する（Discord通知すら届かない）よりは実害が小さいと判断した
- **場所**: `worker/image-utils.js` `compositeMonthlyWallpaper()`
- **教訓**: Cloudflare Workersの`error 1102`はCPU/メモリ上限超過による強制終了を示す公式エラーコードであり、ログが特定の処理ステップの直後で不自然に途切れる（後続の`try/catch`のログすら出ない）ことがこの障害の典型的な兆候である。画像処理（とくにWASMベースのSatori/resvg・Photonの高品質リサイズ）を追加する際は、「機能として正しく動くか」だけでなく「既存の重い処理に対してどれだけCPUコストを上乗せするか」を常に意識する必要がある。とくに`resize()`（とくにLanczos3等の高品質フィルター）は`crop()`単体より大幅にコストが高いと想定されるため、同じ視覚的目的を達成できるなら追加のリサイズを避け、既に計算済みのスケール済み画像を再利用する（クロップ窓をずらすだけ）方式を優先する。CPU予算がすでに逼迫している処理パス（Satori/resvgを含む月替わり壁紙等）に機能追加する際は、`wrangler deploy --dry-run`のビルド確認だけでは不十分で、**実機での実行時間・CPU超過リスクも設計段階で検討する**

**追記（2026-09・シフト方式への軽量化後も1102が断続的に再発）**: シフト方式（`resize()`追加なし）への修正をデプロイし、ユーザーが`POST /monthly-wallpaper/regenerate`を2回連続で手動実行したところ、**1回目は`error 1102`が再発、2回目は`composited: true`で完走**した。

- **症状**: 同一条件下での連続実行で成否が分かれる、不安定な`error 1102`
- **原因**: `query-worker-logs.mjs`で1回目の失敗ログを確認すると、`再センタリング判定完了`の直後・`オーバーレイ描画完了`の手前で途切れていた。シフト方式への変更は「ベースクロップ＋再センタリング」区間の追加コストを削減したが、**真のCPUボトルネックは元から手を付けていなかった`Promise.all([applyOverlay(カレンダー版), applyOverlay(カレンダーなし版)])`区間**（Satori×2＋resvgラスタライズ×2＋Photon合成×2）にあり、生成される画像の内容によって処理時間がばらつき、CPU予算の境界線上で成否が分かれる状態が続いていた
- **気づいた経緯**: ユーザーに2回連続実行を依頼したところ「1回目は従来と同じエラーでした」と報告を受け、ログを相関させて1回目の失敗地点を特定した
- **修正**: カレンダー版は日付ごとの色分け（日曜/祝日=赤・土曜=青）とカスタムフォントが必須のためSatori/resvgを維持する一方、**カレンダーなし版（署名のみ）はSatoriの表現力を必要としないため、Satori/resvg呼び出しを完全に廃止**し、既存のPhoton `draw_text_with_border()`（縁取り文字描画、Robotoフォント固定だがカレンダーなし版はテキスト1行のみのため十分）に置き換えた。Satori render・resvgラスタライズ・オーバーレイ用のPhoton合成を1セット分（全体の約半分）削減した。詳細は`.claude/rules/architecture.md`の「カレンダーなし版のSatori/resvg排除」参照
- **副次的に発覚した別の実装ミス**: 上記の調査中、`_buildSignatureOnlyElement()`の署名テキストに半透明黒背景パネル（`backgroundColor: "rgba(0,0,0,0.35)"`）が描画されていることにユーザーから「署名テキストは黒背景にしなくて良いと伝えていたはず」と指摘を受けた。この黒背景は本来不要という指定を実装時に見落としていたと判明し、背景パネルを削除した（カレンダー版に埋め込まれる署名にも影響するため、カレンダー版・カレンダーなし版の両方で背景なしになる）
- **場所**: `worker/image-utils.js` `_buildSignatureOnlyElement()`・`compositeMonthlyWallpaper()`・`ensurePhoton()`（`draw_text_with_border`を`_photonFns`に追加）
- **教訓**: CPU予算超過の障害は「どこが重いか」を推測だけで判断せず、失敗ログの**途切れた位置**から特定範囲を絞り込む必要がある（今回は2段階の絞り込みで真因＝オーバーレイ描画区間にたどり着いた）。また、断続的にしか再現しない障害（今回は2回に1回）は、1回の成功だけで「直った」と判断せず、複数回の再現テストを依頼する価値がある。ユーザー指摘（黒背景の件）のように、過去の仕様指定が実装に正しく反映されているかは、コードレビューや別の議論の過程で偶然発覚することがあるため、ドキュメント化されていない口頭の仕様変更・指定は都度`.claude/rules/architecture.md`等に明文化しておくことが望ましい

### 38. 月替わり壁紙のオーバーレイ（月名バッジ・カレンダー帯・署名）がスマートフォン実機で画面端に見切れる（2026-09）

- **症状**: 実際に投稿された壁紙画像をユーザーがiPhone 17 Proの待受に設定したところ、左上の月名バッジ・下部のカレンダー帯・その下の署名（© nyanmusu）が、画面の曲面（ディスプレイ端の湾曲）やシステムUI（時計・ホームインジケーター等）に隠れて見切れていた
- **原因**: `worker/image-utils.js`のオーバーレイ配置（`monthBadge`の`top: 56`・`calendarPanel`の`left/right: 40, bottom: 64`・署名の`left: 32, bottom: 32`）は固定px値で決め打ちされており、Cloudflare Workers上での画像合成としては正しく動作するものの、実際のスマートフォン端末の画面形状（画面端の曲面・システムUIによる隠れ）を考慮していなかった。ローカル環境・ユニットテストでは検知できない、実機の物理的な表示条件に起因する問題
- **気づいた経緯**: ユーザーが実際に生成済みの壁紙をiPhoneの待受に設定して目視確認し、「10 Octoberのブロックは160x260ぐらいに配置した方がよさそう」「(c) nyanmusuのx座標を25の下に合わせたほうがよさそう」とフィードバックした。数値の意味（サイズかレイアウト位置か）が曖昧だったため`AskUserQuestion`で確認を試みたが、ユーザーは両方とも回答せず一旦保留。後日「カレンダーパネルの左端に合わせるです、こちらもiPhone 17 Proの曲線部分に隠れていました」と署名位置の意図を明確化し、続けてGeminiとの壁打ちを経た数値仕様（上下セーフエリア・カレンダー帯の横幅と左右マージン）を提示した
- **修正**: `worker/image-utils.js`に`SAFE_AREA_RATIO`（全高の約9%・上下セーフエリア）・`CALENDAR_MARGIN_RATIO`（全幅の約12.25%・カレンダー帯の左右マージン、横幅約75.5%に相当）を導入し、`monthBadge`・`calendarPanel`・署名（Satori版・Photon版の両方）の位置をこれらの比率から算出するよう変更した。3要素が同じ比率定数を参照するため、月名バッジ・署名の左端はカレンダー帯の左端と自動的に揃う。詳細は`.claude/rules/architecture.md`の「スマートフォン実機でのセーフエリア調整」参照
- **場所**: `worker/image-utils.js` `_buildSignatureOnlyElement()`・`_buildCalendarOverlayElement()`・`compositeMonthlyWallpaper()`の`drawSignature()`
- **教訓**: `wrangler deploy --dry-run`やCloudflare上での合成成功（`composited: true`）は「画像処理として正しく動いたか」しか検証できず、「実際のスマートフォン画面でどう見えるか」（画面端の曲面・OSのシステムUIによる隠れ）は実機での目視確認でしか発見できない。オーバーレイ配置をpx固定値で決め打ちする設計は、キャンバスサイズが同じでも実機の表示条件次第で見切れうるため、安全マージンは比率（画面サイズに対する割合）で管理し、根拠となる比率をコード内・ドキュメントの両方に明記しておくとよい。また、ユーザーからの数値フィードバックが曖昧なときに`AskUserQuestion`で確認し、ユーザーが選択肢に回答せず保留した場合は、それを「一旦停止・次の指示を待つ」シグナルとして扱い、憶測で実装を進めない（後日ユーザーが別の言い回しで意図を明確化した）

**追記（2026-09・Bug#38対応PR後、error 1102が別の形で再発→解消）**: Bug#38のデプロイ後、`POST /monthly-wallpaper/regenerate`を実行すると`error 1102`（CPU/メモリ上限超過）が発生した。

- **1回目の対策とその失敗**: resvg/Photonの処理コストがピクセル数に比例するという仮説に基づき、「合成パイプライン全体を縮小解像度（540×960）で行い、最後にPhoton `resize()`（Lanczos3）で目標解像度（1080×1920）へ拡大する」方式を実装・デプロイしたが、実機で3回実行し**3回とも`error 1102`**という結果になった。過去の記録（本ファイルBug#37追記の「追加のLanczos3リサイズを1回上乗せしただけでCPU予算を超過させた」）と同じパターンを、検証を怠って繰り返してしまっていた。具体的には、カレンダーあり版・なし版それぞれに1回ずつ計2回、目標解像度へのLanczos3拡大呼び出しを新規追加しており、これが縮小解像度化で浮いた分を相殺・悪化させた可能性が高い
- **2回目の対策（成功）**: 最終拡大（Lanczos3）ステップ自体を撤回し、`compositeMonthlyWallpaper()`の出力解像度そのものを540×960（デフォルト値の変更）にして、拡大処理を一切挟まない単一解像度パイプラインに戻した。実機で3回実行し**3回とも成功**（`error 1102`の再現なし）を確認した
- **教訓**:「過去に一度否定された設計パターン（追加のresize呼び出し）を、文脈が変わった（今回は縮小解像度化とセットだった）からといって再検討なしに採用してしまった」。CLAUDE.mdの「変えてはいけない設計判断」やbugs-historyに記録済みの教訓は、実装前に該当箇所を検索・参照するプロセスを徹底する必要がある。今回は幸い1回のデプロイサイクルの無駄で気づけたが、記録を活かせていれば最初から回避できた変更だった

### 39. 月替わり壁紙の署名（© nyanmusu）が両バージョンとも判読不能（2026-09）

- **症状**: 実際に投稿された壁紙画像（カレンダー版）をユーザーが確認したところ、署名テキストが見当たらなかった。カレンダーなし版でも確認したところ、署名の位置に文字ではなく黒い塊が表示されていた
- **原因（2つの独立した問題が重なっていた）**:
  1. **カレンダー版（Satori描画）**: Bug#37「署名の黒背景パネルは削除」で半透明黒背景パネルを削除した際、白文字のみ（縁取り・影なし）が残った。明るい背景色（このアプリの猫イラストは`Style: ... white background ...`というプロンプト指示があり白背景が基本）に白文字が重なり、完全に溶けて見えなくなっていた
  2. **カレンダーなし版（Photon `draw_text_with_border()`）**: 本セッションでPhotonの実際のWASM（`@silvia-odwyer/photon`）をNode.js上でローカルに動かし、実際の描画結果を画像として確認する調査を行った。その結果、`draw_text_with_border()`の「縁取り」は文字の輪郭に沿ったストロークではなく、**文字から少しずれた位置に描かれる黒い塗りつぶし矩形**という実装上の癖（バグに近い挙動）だと判明した。Bug#38対応でフォントサイズを13px相当まで縮小していたため、この矩形が文字を覆い尽くし、黒い塊にしか見えなくなっていた。「©」記号のグリフ欠落によるtofu表示という仮説も検証したが、「©」を除いても症状が再現したため否定した
- **気づいた経緯**: ユーザーが実際の投稿画像のスクリーンショットを共有し、「copyright nyanmusuの文字を入れていますか？」「カレンダー無し版も文字が認識できません」と指摘。フォントサイズと縁取り太さの相関を疑ったが、確証を得るためPhotonのWASMを直接ローカルで動かして複数のフォントサイズ・テキストパターンで実際の出力画像を生成・目視確認する実験を行い、上記の縁取り矩形の癖を特定した
- **修正**: Photonの文字描画API（`draw_text()`＝色固定（白）で縁取りなし、`draw_text_with_border()`＝縁取りに上記の癖あり）はどちらも見た目を自由に制御できないという構造的な制約に直面した。「© nyanmusu」は内容が変化しない固定テキストであり、カレンダー本体（日付・月名）をSatori動的描画にした理由（内容が変わるものを事前生成PNGにすると柔軟性を失う）は当てはまらないと判断し、**署名だけを事前生成の透過PNGアセット（`worker/assets/signature.png`）として1回だけデザインし、実行時は既存の`watermark()`で貼り付けるだけにする**方式に変更した。デザイン（単色→縁取り→ドロップシャドウ）はユーザーとPython/PILでのシミュレーションを繰り返して決定した（最終的に柔らかいドロップシャドウを採用）。詳細は`.claude/rules/architecture.md`の「署名を事前生成PNGアセット化」参照
- **場所**: `worker/image-utils.js`（`_buildSignatureOnlyElement()`廃止・`_buildCalendarOverlayElement()`・`compositeMonthlyWallpaper()`）、`worker/assets/signature.png`（新規）、`wrangler.toml`（`.png`のData型ルール追加）
- **教訓**: サードパーティ・依存ライブラリ（今回はPhoton）の挙動について「ドキュメントに書かれている通りだろう」「名前から推測される動作のはずだ」と仮定して議論を進めるのではなく、**実際にその環境（今回はNode.js＋実WASM）で動かして生成物を目視確認する**ことで、ドキュメントだけでは分からない実装上の癖・バグを短時間で特定できた。とくに「文字を画像に焼き込む」系のAPIは色・縁取り・フォントの制御可否がライブラリごとに大きく異なるため、見た目に関する要求（読みやすさ等）が出た時点で、まず対象APIの実際の出力を確認するのが近道である。また、内容が固定（変化しない）テキストに対しては、内容が変化するもの向けに選んだ技術的制約（動的レンダリング）を無条件に引き継ぐ必要はなく、事前生成という選択肢を都度検討する価値がある

**追記（2026-09・デプロイ後の実機検証でさらに別のクラッシュを検知・修正済み）**: 上記修正（PR #189）デプロイ後、ユーザーが`POST /monthly-wallpaper/regenerate`を実行したところ、カレンダー版・カレンダーなし版とも**署名だけでなくカレンダー帯・月名バッジまで一切合成されず、生成イラストのみ**が返ってきた（`composited: false`へのフォールバック）。

- **調査**: `query-worker-logs.mjs`（`--grep monthly-wallpaper --since 6h`）で実ログを確認したところ、`再センタリング判定完了`の直後で`[monthly-wallpaper] カレンダー合成失敗、未加工画像で継続` → `compositeMonthlyWallpaper失敗、未加工画像にフォールバック: unreachable`というログが出ていた。`unreachable`はJS例外ではなくWASM側のtrap（RustパニックがwasmでUNREACHABLE命令にコンパイルされたもの）であることを示すエラーメッセージで、`try/catch`で拾えてはいるがWASM内部が不正な状態で停止したことを意味する
- **原因**: `ensureSignatureAsset()`が`import("./assets/signature.png")`（wrangler.tomlの`.png` Dataモジュールルール）で取得したデフォルトエクスポートは**ArrayBuffer**だった。これをそのまま`_signatureAsset`に保持し、`compositeMonthlyWallpaper()`側で`PhotonImage.new_from_byteslice(signatureBytes)`に渡していたが、**Photon（`@silvia-odwyer/photon`のwasm-bindgenグルーコード）の`new_from_byteslice()`はUint8Arrayを要求しており、ArrayBufferを直接渡すとメモリ参照がずれて不正なバイト列としてPNGデコードを試み、WASM内部で`unreachable`トラップに落ちる**。生成画像本体（`base64ToBytes()`が返すUint8Array）・Satoriのオーバーレイ出力（`renderElementToPngFn()`が返すUint8Array）はいずれも元からUint8Arrayだったため今回はじめて顕在化した型の不一致だった
- **修正**: `ensureSignatureAsset()`内で`new Uint8Array(signaturePng)`に変換してから`_signatureAsset`に保持するよう修正（`worker/image-utils.js`）。ユニットテストの`_setSignatureAssetForTest()`はモックとしてUint8Arrayを直接渡していたため、この型不一致はローカルテストでは検出できなかった
- **場所**: `worker/image-utils.js` `ensureSignatureAsset()`
- **教訓**: Cloudflare WorkersのData モジュールimport（`.ttf`・`.png`等、`wrangler.toml`の`[[rules]] type = "Data"`）は**ArrayBuffer**を返す。Satoriの`options.fonts[].data`はArrayBufferをそのまま受け付けるためBug#39本体では問題が起きなかったが、Photonの`new_from_byteslice()`は明示的にUint8Arrayを要求する。同じ「Dataモジュールから読み込んだバイト列」でも渡し先のAPIによって期待される型が異なるため、新しいバイナリアセットをWASMライブラリに渡す際は毎回そのAPIが要求する具体的な型（ArrayBuffer / Uint8Array / Buffer等）を確認する。今回はローカルユニットテストがモック経由で実際の型不一致を再現できておらず、実機（デプロイ後の本番Worker）ではじめて検知された。この種の「ビルドツール固有のimport挙動」はNode.jsのユニットテストでは検証しきれない領域であり、`wrangler deploy --dry-run`はビルド成功を確認できても実行時の型不一致までは検出できない点に注意

### 40. ダッシュボードの手動Scheduled送信が監査ログ・Cronイベントログいずれにも残らず、想定外の本番投稿が発生し実行者を特定できなかった（2026-09）

- **症状**: ユーザーから「身に覚えのないタイミングでcronが動いていた」と報告。Discord通知には9/24 20:41 JST（11:41 UTC）にBluesky/Mastodonへの投稿完了が記録されていたが、その時刻に発火する設定のCronは存在しなかった
- **調査**: `query-worker-logs.mjs`で実ログを確認したところ、9/24には2回`runBot()`が実行されていた。1回目（22:00 UTC・7:00 JST）は正規のCron（`0 22 * * 1-5`）による正常な実行。2回目（11:41 UTC）は`bot/2026-09-24-2`という2番目のR2スロットに保存されており、既存のCronパターン（すべて「毎時0分」固定）のいずれにも一致しない時刻だった。GitHub Actions・git履歴からも、直近のデプロイ（27時間以上前）や関連する操作が原因でないことを確認した
  - Cloudflareダッシュボードの「Cronイベント」ログ（過去1週間の実行履歴）を確認したところ、9/24分は`0 15 * * *`・`0 16 * * *`の2件のみで、11:41 UTCのエントリは一切存在しなかった。Cronスケジューラーが実際に発火させたイベントは必ずこのログに記録されるため、その不在は「Cronスケジューラーを経由していない」ことの直接証拠となった
  - Cloudflareの監査ログ（Audit Log）API（`/accounts/{account_id}/audit_logs`）を降順50件取得しても9/24のエントリは1件もなく、最新の記録は前日08:22 UTC（デプロイ操作）だった。ログインイベントも含まれていなかったが、これはセッショントークン継続中は再ログインが発生せず記録されないため、と考えられる
- **原因**: `worker/index.js`の`scheduled()`が、`event.cron === "0 15 * * *"`・`"0 16 * * *"`のいずれにも一致しない`event.cron`をすべて無条件でBot Cron分岐（実投稿）に流す設計（`if`によるガードなしの実質`else`）だった。Cloudflareダッシュボードのコード編集画面「HTTP」→「Scheduled」→「送信」は`scheduled()`を直接呼び出す一回限りのテスト機能で、Cronスケジューラーを経由しないためCronイベントログに記録されず、かつ状態変更を伴わない実行のためWorkers操作としても監査ログに記録されない（＝完全に無記名で本番投稿を発火できる）。ユーザー自身に心当たりがなく、実行者・実行経路（ダッシュボードの誤操作か、共有アクセス権を持つ第三者か）は最終的に特定できなかった
- **修正**: 2点の再発防止を実施
  1. `scheduled()`のBot Cron分岐に`event.cron === "0 22 * * 1-5"`の明示一致チェックを追加。一致しない値では投稿せず`console.warn`のみ出力する（多層防御。ダッシュボードで正しい値を明示選択された場合までは防げない）
  2. ダッシュボードの手動Scheduled送信という運用そのものを廃止し、`BYPASS_TOKEN`で保護された`POST /bot/manual-run`エンドポイントに統一した。`runBot()`に`deps.dryRun`（デフォルト`false`・エンドポイント経由時のみクエリパラメーターでデフォルト`true`＝安全側）を追加し、`true`時はGemini生成は行うがBluesky/Mastodon投稿・R2保存をスキップしてDiscordにプレビューのみ送信する。この方式なら少なくともWorkers Logsに記録が残り、`BYPASS_TOKEN`を知らない第三者は実行できない
- **場所**: `worker/index.js`（`scheduled()`・`POST /bot/manual-run`新設）、`worker/bot.js`（`runBot()`の`deps.dryRun`対応）、`.claude/rules/testing.md`（「Botの手動テスト」手順の全面差し替え）
- **教訓**: Cloudflareダッシュボードの「Scheduledテスト送信」のような、本番相当の副作用を持つが記録が残らない操作をドキュメント化された正規の運用手順として使い続けると、事故発生時に原因追跡が不可能になる。副作用のある手動操作は、状態を持つ永続フラグではなく「シークレットで保護されたHTTPエンドポイント＋呼び出しごとに渡すパラメーター」の形にし、かつデフォルトを安全側（投稿しない）にしておくことで、誤操作の実害と事後追跡不能の両方を同時に防げる
- **実機検証の結果（2026-09・PR #193マージ・デプロイ後）**: ユーザーが`POST /bot/manual-run`（`X-Bypass-Token`ヘッダー付き・`dryRun`省略）を実行。レスポンスは`{"dryRun":true,"bskyOk":false,"mastoOk":false,"theme":"女性ドライバーの日"}`で、Bluesky/Mastodonへの実投稿・R2保存が行われていないことを確認。Discord通知（2通）にも`🧪 テスト実行（投稿は行われていません）`・`⏭️ テスト実行のため投稿スキップ`が表示され、2通目に転載用プレビューテキスト（Bluesky/Mastodon分）が正しく含まれていた。想定通りの安全側動作を実機で確認でき、**本Bugはクローズ**

### 41. 期限切れエントリのクリーンアップとBot投稿generate()が同一Cron・同一サブリクエスト予算を共有し、GeminiとPollinations両方が同時タイムアウトして投稿失敗（2026-09）

- **症状**: Discordに`❌ にゃんバーサリーBot [bot] 2026年9月28日 エラー: 画像生成に失敗しました（The operation was aborted due to timeout / All promises were rejected）`が届いた。その日のBluesky/Mastodon投稿が1回スキップされた
- **調査**: `query-worker-logs.mjs`で該当reqIdの全ログを相関させたところ、`generate 開始`の直前に`[cleanup] 141件削除完了`（期限切れR2/SUZURIエントリの一括削除）が完了しており、その直後に開始した`handleGenerate()`の2フェーズ方式（Gemini1本+Pollinations4本の計5本を同時fetch）がGemini・Pollinations**両方とも**タイムアウトで失敗していた。個別のHTTPステータス（404/429等）は一切記録されておらず、純粋なタイムアウトだった。無関係な2つの外部サービスが偶然同時にタイムアウトしたとは考えにくく、共通原因を疑った
- **原因**: Cloudflare Workersの公式ドキュメント（[Limits](https://developers.cloudflare.com/workers/platform/limits/)）で確認したところ、「サブリクエスト」は`fetch()`だけでなくR2/KV/D1等のバインディング呼び出しも含めてカウントされる。cleanupは期限切れ1件につき「R2メタ取得(1)→SUZURI API DELETE(materialId数分)→R2オブジェクト削除(1)」を逐次実行しており、141件処理時は最低でも282件以上のサブリクエストが発生する計算になる。この処理が`worker/index.js`の`scheduled()`で`runBot()`と同一の`ctx.waitUntil()`内に直列で書かれており、同一Cron実行（同一event）・同一サブリクエスト予算をBot投稿の`generate()`と共有していた
- **検討して却下した修正案**: cleanupと`runBot()`を同一Cron内で別々の`ctx.waitUntil()`に分離する案 → サブリクエスト予算はevent単位で共有されるため根本解決にならず、並行実行にすると「cleanup 1本+generate() 5本＝同時6本」でCloudflareの同時接続数上限（6）に新たに抵触するリスクを生むため却下
- **修正**: cleanupループを`cleanupExpiredEntries(env, deps)`として独立関数化し、Bot Cron（`"0 22 * * 1-5"`）から完全に削除。`"0 16 * * *"`（SUZURIセール検知Cron。`checkForNewSale()`が大半の日はKV比較のみで即returnする軽量設計のため安全に同居できる）へ移設した。月末に`runMonthlyWallpaperPost()`（Satori/resvg/PhotonでCPU予算が極めて逼迫し`error 1102`を繰り返した実績あり・Bug#36〜39参照）が同居する`"0 15 * * *"`は移設先の候補から明確に除外した。新規Cron Triggerの追加はなし（既存`crons`配列は変更なし・Bug#35の教訓を踏まえ確認済み）
- **副次効果**: 従来cleanupはBot Cronの一部だったため平日のみの実行だったが、`"0 16 * * *"`は毎日発火するため週末に期限切れになったエントリも即日処理されるようになった
- **場所**: `worker/index.js`（`cleanupExpiredEntries()`新設・`scheduled()`の`"0 16 * * *"`/`"0 22 * * 1-5"`分岐）、`wrangler.toml`（`[triggers]`コメント更新）、`.claude/rules/architecture.md`（「期限切れR2/SUZURIエントリのクリーンアップ」節新設）
- **教訓**: 同一Cron実行（同一`scheduled()`呼び出し）の中で複数の重い処理を直列に並べると、前段の処理がサブリクエスト予算・実行時間を消費し、後段の処理（とくに複数の外部APIを同時fetchする処理）が原因不明のタイムアウトを起こすことがある。「無関係な2つの外部サービスが偶然同時に失敗した」ように見える場合、まず疑うべきは外部サービス側ではなく、同一Worker実行内で共有されているリソース（サブリクエスト予算・同時接続数上限）である
- **実機検証の結果（2026-09・クローズ）**: PR #197マージ・デプロイ後、9/27分は`POST /bot/manual-run?dryRun=false`による手動リカバリーが成功。翌9/28朝は通常のBot Cron（`0 22 * * 1-5`）が正常に投稿を完了し、cleanup移設後にGemini/Pollinations同時タイムアウトが再発しないことを実機で確認できた。**本Bugはクローズ**

### 42. Tシャツ背面画像のSUZURIマテリアルが14日後の自動削除から漏れ、142件蓄積していた（2026-10）

- **症状**: SUZURI MCPで素材一覧を棚卸ししたところ、タイトルなし・非公開・2000×2000の素材が2026-04-19以降ほぼ毎日1件ずつ残り続けていた（142件）。あわせて、説明文なしの旧形式の公開素材（2026-03-29〜04-17・33件）と、R2メタに記録されなかった期限切れ素材（Bug#34の時期・5件）も残っていた
- **原因**: Tシャツの背面印刷（`sub_materials`）にテクスチャを渡すと、SUZURI側で別のマテリアルが自動作成される（豆腐の日のTシャツ商品の背面画像URLが、メイン素材`21066961`とは別の素材`21066962`を参照していることをMCPの`get_product`で確認）。`createSuzuriProducts()`はメインの`data.material.id`しか返さず、R2メタの`materialIds`にも記録されないため、`cleanupExpiredEntries()`の削除対象に入っていなかった。説明文がないため`scripts/audit-suzuri-materials.mjs`でも「判定不可」扱いで削除されなかった
- **対応**: 既存の残存分180件はSUZURI MCPの`delete_material`で手動削除（販売中のTシャツが参照する9/21以降の背面素材11件は除外）。再発防止として`cleanupOrphanBackTextureMaterials()`を新設し、`cleanupExpiredEntries()`の末尾で「自アカウント・タイトルなし・非公開・15日以上経過」の素材を毎日削除する。棚卸しスクリプトも同じ判定（`isOrphanBackTextureMaterial()`）で削除対象に含める。詳細は`.claude/rules/architecture.md`の「Tシャツ背面画像マテリアルの一括削除」参照
- **場所**: `worker/suzuri.js`（`listSuzuriMaterials()`・`isOrphanBackTextureMaterial()`新設）、`worker/index.js`（`cleanupOrphanBackTextureMaterials()`新設）、`scripts/audit-suzuri-materials.mjs`
- **教訓**: 外部APIに「付属データ」（今回は`sub_materials`）を渡す機能を追加した際、それが外部サービス側で独立したリソースとして作られるかどうかを確認しないと、削除・課金・上限の管理から漏れる。作成系APIを使う機能を追加したら、実際に作られたリソースをSUZURI MCP等で一覧確認する

### 43. short形式のBot投稿URLがpageUrl（個別作品URL）を無視しSITE_URL（トップページ）固定になっていた（2026-10）

- **症状**: 実機投稿（例: `https://bsky.app/profile/nyanmusu.bsky.social/post/3mxfhkfe7rf26`）のリンクが`https://hiroshikuze.github.io/anniversary-cat-worker/`（トップページ）のままで、`?id=bot/YYYY-MM-DD`（その日の記念日・画像が直接表示される個別作品URL）になっていなかった。ユーザーが何の日の投稿か確認するのに手間がかかる状態だった
- **原因**: `buildPostText()`・`buildMastodonText()`はどちらも`pageUrl`引数（R2保存成功時は`?id=bot/YYYY-MM-DD`付きURL、失敗時はSITE_URLにフォールバック）を受け取る設計で、full形式では`📸 ${pageUrl}`として正しく使っていた。しかしshort形式の分岐（PR #205で新設）だけは`pageUrl`を使わず`SITE_URL`を直書きしていた。`runBot()`側は`pageUrl`を正しく渡しており、呼び出し元ではなく`buildPostText()`/`buildMastodonText()`内部のshort分岐のみの実装漏れだった
- **対応**: short形式の該当3箇所（Bluesky用1箇所・Mastodon用の日本語/英語URL各1箇所）で`SITE_URL`を`pageUrl`に置き換えた。`pageUrl`はR2保存失敗時はSITE_URLと同値にフォールバックするため後方互換は保たれる。Mastodon英語URL行は`pageUrl`がすでに`?id=...`を持つため、full形式の`enArtworkLine`と同じく区切り文字を`&lang=en`にする必要があり、単純な文字列置換ではなく`pageUrl !== SITE_URL`かどうかで`&lang=en`/`?lang=en`を切り替える条件分岐にした。再発防止として、`pageUrl`にSITE_URLと異なる値（`?id=...`付き）を渡した状態でshort形式のURLが正しく反映されることを確認するテストを追加した（既存テストはすべて`pageUrl`省略＝SITE_URLと同値のケースのみで、このバグを検出できなかった）
- **場所**: `worker/bot.js` `buildPostText()` `buildMastodonText()`
- **教訓**: 新しい分岐（full/short等）を追加する際、既存分岐がすでに使っている引数（ここでは`pageUrl`）を新分岐でも確実に使っているか確認する。テストを書く際も「デフォルト値のまま」のケースだけでなく、デフォルト値と異なる値を明示的に渡すケースを用意しないと、引数の配線漏れが検出できない

### 44. Discovery応答が空・エラーのとき固定の旧モデルに落ち、地域制限で生成が失敗した（2026-10）

- **症状**: SUZURIセール自動検知Cronの構造化抽出が、2026-10-16 16:00 UTCと10-17 16:00 UTCの2日連続で`400 User location is not supported for the API use.`で失敗し、Discordに「構造化抽出に失敗しました」通知が届いた。同じ日の15:00 UTC（リサーチプール生成）は成功していた
- **原因**: `selectBestModel()`はDiscovery API（`GET /models`）の応答に`models`がない（エラーJSON）場合、候補0件として`_selectFromCandidates([])`を呼び、固定の`FALLBACK_TEXT_MODEL`（`gemini-2.5-flash`）を返していた。`[model-select] selected: gemini-2.5-flash | top candidates:`（候補一覧が空）のログがその証拠。そのモデルへの生成リクエストが地域制限で失敗した
- **調査の経緯**: 当初は「主流モデルの一時的な地域ルーティングの揺らぎ」と判断したが、連日の再発で誤りと分かった。候補一覧が空のログを見て初めて、固定値への落ち方が原因と特定できた
- **対応**: Discovery応答が`ok`でない・generateContent対応の候補が0件のときは失敗として扱い、フォールバックをKVの直前有効モデル（`text-model:active`）→メモリキャッシュ→固定値の順にした。失敗時はエラー本文を`console.warn`に出す
- **テスト**: `scripts/test-bot.mjs`に、Discovery 400応答・models空・正常時の記憶・キャッシュ期限切れ後の失敗、の各ケースを追加。改修前のコードで回帰テストが失敗することを確認
- **場所**: `worker/index.js` `selectBestModel()` `_lastKnownTextModel()`（新設）
- **教訓**: 外部APIの応答が想定外の形（エラーJSON）になったとき、「候補が0件」を正常系の延長として固定値で埋めると、その固定値自体が障害の原因になりうる。フォールバック先は「最後に確実に動いた値」を優先し、固定値は最後の手段にする

### 45. Bluesky APIの502で片方だけ投稿に失敗し、復旧手段がなかった。同日にテーマ・構図が2日続けて酷似した（2026-10）

- **症状**: 2026-10-21 7:00 JSTのBot投稿で、BlueskyのcreateRecordが平文`error code: 502`を返して失敗し（Discordに`Bluesky投稿：レスポンスのJSON解析失敗`）、Mastodonだけ成功した。さらに10-20・10-21がどちらも「金木犀の季節」で、絵も酷似していた（オレンジ茶トラ・右前足を挙げて花の枝に触れる構図。画像のバイト列は別物）。ユーザーが酷似に気づき、Mastodonの投稿を手動削除した
- **原因（3つ）**:
  1. **Bluesky 502**: Bluesky側の一時的な障害。Bluesky/Mastodon投稿は二重投稿を避けるため意図的にリトライしない設計で、失敗した側だけを後から投稿し直す手段がなかった。502・タイムアウトは「サーバー側では作成済み」の場合もあるため、再投稿の前に投稿済みかの確認が必要（今回は公開APIで未投稿と確認できた）
  2. **同じテーマの連続**: 前日までのテーマを避ける処理がなく、リサーチプールの有効なエントリが3件未満の日は、季節の花の補充フォールバックが連日使われる（同じ花の窓は最大16日続く）。当日のプールの中身は未確認で、これは推定
  3. **構図の酷似**: ランダム要素が毛柄・性格・感情だけで、ポーズ・画角が入っていなかった。Gemini画像生成には`seed`等の乱数指定もない。前日からのキャッシュ・状態の引き継ぎは、コードを確認した範囲では存在しない
- **調査の経緯**: Bluesky投稿の有無を公開API（`listRecords`・認証不要）で確認し、10-21の投稿が存在しないこと、R2の`bot/2026-10-21`は保存済みであることを確認した。2枚の画像を見比べ、構図の酷似を確認した
- **対応（PR #212）**: (1) 再投稿モード（`POST /bot/manual-run?mode=repost`）: 投稿済みかを確認したうえで未投稿のSNSにだけ投稿する。確認が失敗したときは投稿しない。(2) 猫のポーズ軸（`CAT_POSES`・`pickPose()`）。(3) 直近テーマの除外（`getRecentThemes()`・`pickFromPool()`の除外・季節の花の隣の窓への切替）。詳細は`.claude/docs/architecture/bot-posting.md`・`.claude/rules/architecture.md`・`.claude/docs/architecture/gemini.md`参照
- **復旧（実機）**: 当日のプールは0:00 JSTに生成済みで、テーマは「金木犀の季節」のままだったが、Bluesky・Mastodonとも今日は未投稿だったため、iPhoneのショートカットから`POST /bot/manual-run`を確認のみ（dryRun）→`?dryRun=false`の順に実行し、新しい画像（`bot/2026-10-21-2`）を両方に投稿し直した。結果は`bskyOk: true`・`mastoOk: true`で、公開APIでも両方の投稿を確認した。構図は昨日と明らかに変わった（正面向き・笑顔・前足を胸の前に上げたポーズ）
- **実機確認（2026-10-22）**: 翌朝のBot Cron（新コードで0:00 JSTに生成したプール）で、季節補充が「金木犀の季節」（直近3日が同テーマ）ではなく隣の窓の「秋桜の季節」に切り替わり、7:00 JSTにBluesky投稿された（公開APIで確認）。直近テーマ除外のうち季節補充の切替は実機で動作した。ポーズの反映・プール選択側の除外（通常エントリ同士）は、この日は確認できていない
- **実機で分かった点**: 本番実行のつもりがテスト実行のままになることが1回あった。サーバー側は`?dryRun=false`を正しく解釈する（ローカルで確認）が、`dryRun`は大文字小文字を区別するため`False`・`dryrun`等はテスト実行になる。原因は特定できていない（URLの入力違いの可能性）。再実行で解消した
- **テスト**: `scripts/test-bot.mjs`に、`repostBot()`（投稿済み判定・片方のみ投稿・確認失敗時は投稿しない・日付/platform不正）、`pickPose()`・プロンプト反映、`getRecentThemes()`・`pickFromPool()`の除外・`pickSeasonalFlowerEntry()`、`/bot/manual-run`のパラメーター解釈、Discord通知のポーズ行を追加
- **場所**: `worker/bot.js`（`repostBot()`・`containsPostMarker()`）、`worker/index.js`（`CAT_POSES`・`pickPose()`・`pickSeasonalFlowerEntry()`・`pickFromPool()`・`generateResearchPool()`）、`worker/r2-storage.js`（`getRecentThemes()`）
- **教訓**: 片方のSNSだけ失敗する場合の復旧経路を、事故が起きる前に用意しておく。5xxは「失敗」と「成功したが応答が届かなかった」を区別できないため、再実行の前に必ず結果（投稿の有無）を確認する。「同じ見た目が続く」問題は、入力（テーマ・ランダム要素）が同じだとモデルの出力が収束しやすいことを前提に、ランダム要素を増やして対処する

### 46. `npm test`がセール期間の実日付に依存し、セール期間中はrunBot系のテストが失敗してCI（Health Check）が落ちる（2026-10）

- **症状**: 2026-10-23（ニンニンSALE開催中）、作業ブランチへのpushでHealth Checkが`1137件中1134件成功、3件失敗`で失敗した（run #650）。失敗は「short選択時: Bluesky投稿本文にthemeHookが含まれる」「…R2保存後のpageUrl（?id=）が含まれる」（Bluesky・Mastodon）の3件。ローカルでも、セール期間中は同じ3件が再現する
- **原因**: `worker/sale.js`の`_currentSale`（実際のセール期間）が有効な間、`runBot()`は本体投稿のあとにセール告知リプライを`createRecord`で投稿する。該当テストは`createRecord`の本文を**最後の1件**で上書きして保持しているため、リプライの本文（セール告知）を「投稿本文」と取り違えて失敗した。テストが実日付（セール期間かどうか）に依存していて、`_setSaleForTest()`で固定していなかった。投稿フォーマット（short/full）が重み付きランダムのため、short選択時は2〜3件、full選択時は別の1件が失敗する（件数がセールの有無・乱数で変わる）。Bug#45の変更とは無関係で、セール期間中にだけ顕在化した
- **影響**: `main`・作業ブランチへのpushでHealth Checkのテストの工程が失敗する（セール期間の間）。本番の動作には影響しない（Worker・Bot投稿のコードは正しく動作している。失敗はテストの取り違えのみ）
- **対応**: `scripts/test-bot.mjs`の冒頭（import直後）で`_setSaleForTest(null)`を呼び、セールなしを既定にした。セール関連のテスト（`_setSaleForTest(SALE)`を呼ぶもの）は従来どおり自分で設定する。セール期間中の実時計（今回のスクリプト実行時が該当）で全件成功することを確認した
- **場所**: `scripts/test-bot.mjs`
- **教訓**: テストは、現在日時に依存する状態（セール期間・季節の花・`new Date()`）を冒頭で固定する。実日付のままだと、特定の期間にだけCIが落ちる時限的な不具合になり、原因（日付）が見えにくい。Bot投稿のテストは「最後の1件」ではなく、本文の種類（本体・リプライ）を区別して取得するほうが堅い

### 47. Bot投稿でGeminiがタイムアウトしPollinations全モデルも失敗し、画像生成に失敗して当日の投稿が止まった（2026-10）

- **症状**: 2026-10-26 7:00 JSTのBot Cronで、Discordに`❌ にゃんバーサリーBot [bot] 2026年10月26日 エラー: 画像生成に失敗しました（The operation was aborted due to timeout / All promises were rejected）`が届き、その日のBluesky・Mastodon投稿がなかった（R2への保存もなし）
- **調査**: `query-worker-logs.yml`（Claude Codeから`workflow_dispatch`で起動）で該当の実行のログを取得した。`research プール取得 theme="柿の日"`（成功）→ `generate 開始`（22:00:17.218 UTC）→ Pollinations 4モデル開始 → `phase1 timeout → phase2`（約12秒後）→ `ALL SOURCES FAILED`（約18.7秒後）の順。同じ実行に期限切れ削除（cleanup）等の処理はなく、**Bug#41の再発ではない**（Bug#41は、cleanupが同じCron実行のサブリクエスト予算を使い切った事象）
- **原因（確認できた範囲と未確認の範囲）**: 確認できたのは、(1) Gemini側が`The operation was aborted due to timeout`（コード上は15秒のタイムアウト。通常は平均約8.4秒・最大約10.2秒）で失敗したこと、(2) Pollinationsの4モデルがすべて失敗（`All promises were rejected`）したこと。**Pollinations側の失敗理由は、当時のログに出ておらず未確認**（コードが理由を記録していなかった）。調査時（約5分後）にClaude Codeの環境からPollinationsを試したところ、モデルによって断続的にHTTP 402（Payment Required）が返った（`turbo`と`flux-anime`が別々の回に1回ずつ。他は約6秒で成功）。無料枠が不安定な可能性はあるが、今朝の失敗が402だったとは断定できない
- **復旧**: ユーザーがiPhoneのショートカットから`POST /bot/manual-run?dryRun=false`を実行し、8:21 JSTに両方へ投稿成功（`bskyOk`・`mastoOk`とも`true`）。再実行で成功したため、一時的な障害だったと考えられる。失敗が投稿前だったため、二重投稿の心配はなかった
- **対応（今回）**: (1) `handleGenerate()`のPollinations呼び出しで、モデルごとの失敗理由（HTTPステータス・通信例外）を`console.warn`で記録するようにした。次に同じ失敗が起きたとき、原因（402かタイムアウトか）を確認できる。(2) 副次的に気づいた、直近テーマの除外が月曜の朝は金曜の1件分しか効かない問題を修正した（`getRecentThemes()`を、カレンダー日数ではなく直近の投稿3件で数える。`.claude/docs/architecture/gemini.md`の「直近テーマの除外」参照）
- **見送った対応**: 画像生成が両方失敗したときの自動再試行（Cronの実行時間と、再試行で重なる外部通信の予算を確認する必要がある。まず今回のログで頻度と原因を観察し、必要になったら実装する。`.claude/future-ideas.md`の「運用改善（2026-10-21の事象から・未着手）」に記録）
- **テスト**: `scripts/test-bot.mjs`に、Pollinationsの失敗理由ログ（HTTPステータス・通信例外・成功時はログなし）と、`getRecentThemes()`の新仕様（直近3件・週末を飛ばす・最大7日・早期終了）、5日前の投稿テーマがプール選択で避けられる統合テストを追加した
- **場所**: `worker/index.js`（`handleGenerate()`のPollinations呼び出し）、`worker/r2-storage.js`（`getRecentThemes()`）
- **教訓**: 外部サービスへの並列呼び出しが「すべて失敗」した場合、失敗理由が記録されていないと原因（レート制限か、タイムアウトか、障害か）を後から確認できない。複数の経路を並列に試す設計では、各経路の失敗理由を個別にログへ残す。また、「直近N日」のように期間で数える仕組みは、運用がカレンダーと一致しない（平日のみ投稿）場合に効果が薄れる。数える単位は、運用の単位（投稿数）に合わせる

### 48. Gemini APIの前払いクレジットが枯渇し、画像生成が止まっても原因がDiscordに出なかった（2026-10）

- **症状**: 2026-10-28、health-check（Actions run 40605886001の`[W2] Worker /generate`）と手動の`/generate`が`画像生成に失敗しました（Your prepayment credits are depleted. Please go to AI Studio … billing / All promises were rejected）`で失敗。`/usage`の最新が10/26のままで、10/27以降のGemini画像生成が成功していない可能性がある（未確認）
- **原因**: Workerに登録したGemini APIキーのプロジェクトの前払いクレジット残高が0になった。同じCIのチェック[2b]（CI側のキー）は成功しており、枯渇しているのはWorker側のキーとみられる。10/26の失敗（Bug#47）も同じ原因だった可能性があるが、当時のGemini側エラーはログに残っておらず未確認
- **問題点**: エラー文は「画像生成に失敗しました」としかBotのDiscord通知に出ず、課金残高が原因だと気づくまでログ調査が必要だった
- **対応**: 枯渇メッセージを検知する`isGeminiCreditDepleted()`と、専用Discord通知`notifyGeminiCreditDepleted()`を追加（1時間に1回まで・`RATE_KV`で重複抑制）。仕様は`.claude/docs/architecture/gemini.md`の「前払いクレジット枯渇の専用通知」参照
- **テスト**: `scripts/test-bot.mjs`に判定関数（正常・境界・エラー）と通知・重複抑制のテストを追加
- **場所**: `worker/index.js`（`tryGemini()`）
- **教訓**: 外部APIの課金・クォータ枯渇は、コードのバグではなく運用の事象のため、エラー文の中から原因を見分けて専用の通知にする。汎用の失敗通知だけだと、復旧に必要な操作（チャージ）が伝わらない

### 49. SUZURI登録が同じ作品に重複して走り、マテリアルとfal.aiジョブが増えた（2026-10）

- **症状**: 2026-10-28 8:51〜8:52 JSTの約20秒間に、`bot/2026-10-28`のSUZURI登録が右グループ（Tシャツ・ステッカー）3回・中央グループ（缶バッジ・アクキー）2回走り、R2メタの`materialIds`が5件になった（`products`はスラッグで上書きされるため4件）。fal.aiジョブが3件（`01a17fc6…`・`01a17fc7-0136…`・`01a17fc7-1fbd…`）起動し、いずれも未完了のまま2048pxのbase64に切り替わり、Discordの`fal.ai アップスケール未完了`が2回届いた
- **調査**: `query-worker-logs`（`suzuri-create`）でrequestIdを相関。`/suzuri-create`への呼び出しが約20秒に3組（OPTIONSが3組）あり、中央グループの3回目だけが`重複スキップ`で弾かれた
- **原因**: 重複チェック（`/suzuri-create`冒頭）は、R2メタに登録済み商品が記録されて初めて効く。右グループは`ctx.waitUntil()`で約25秒かけて登録するため、その間は「未登録」に見え、次の呼び出しで再登録が走る。ブラウザ側にも二重起動を防ぐ仕組みがなかった。3回の発生源（別タブ・再読み込み・言語切替）はサーバー側から特定できないが、`setLang()`が毎回`loadGallery()`を呼び未完了の日を再登録する経路があることはコードで確認した
- **実害**: 使われないSUZURIマテリアルが増える（14日後のクリーンアップで`materialIds`全件が削除されるため孤立はしない）、fal.aiの課金が重複する、Discordに誤解を招く通知が重なる
- **対応（案A）**: `frontend/index.html`に登録中のr2Idを覚える`suzuriInFlight`を追加し、`createSuzuriFromImage()`の入口で開始から90秒未満なら何もせず戻る。通信失敗時は即座に解除する。仕様は`.claude/rules/architecture.md`の「ページ内の二重起動防止」参照
- **防げないもの**: 別タブ・別端末・別の訪問者による重複（案B。下の未対応項目参照）
- **テスト**: `scripts/test-bot.mjs`に判定関数（入れる・弾く・期限切れ・nullのr2Id）のテストを追加。ブラウザ上の実際の動作はローカルで確認できず、デプロイ後に言語ボタンを素早く連打して`suzuri-create`のログが増えないことを確認する（[Issue #219](https://github.com/hiroshikuze/anniversary-cat-worker/issues/219)で追跡）
- **場所**: `frontend/index.html`（`createSuzuriFromImage()`・`_shouldStartSuzuriRegistration()`）
- **教訓**: 「重複チェックは結果が記録されてから効く」設計は、記録までに時間がかかる非同期処理（`ctx.waitUntil()`）では隙間ができる。処理中であること自体を、記録される前から呼び出し側で覚えておく

### 50. 再投稿モードのMastodon投稿済み確認が403で`unknown`になり、再投稿できなかった（2026-10）

- **症状**: 2026-10-29 7:00 JSTのBot投稿でMastodonだけ503（`/api/v1/statuses`がHTMLのエラーページを返した。Cloudflareのログで7:00:21 JSTに失敗・約2.3秒）。復旧のため`POST /bot/manual-run?mode=repost&date=2026-10-29&platform=mastodon`（確認のみ）を実行したところ、`{"mastodon":{"status":"unknown","error":"Mastodon投稿一覧取得 エラー: status=403 message=This action is outside the authorized scopes"}}`が返った
- **原因**: `findExistingMastodonPost()`が、Botの投稿用トークン（`write:statuses`＋`write:media`）を付けたまま`GET /api/v1/accounts/{id}/statuses`を呼んでいた。このエンドポイントに認証付きで呼ぶと`read:statuses`が必要になり、スコープ不足で403になる。再投稿モードは2026-10に実装したが、実機のトークンでの確認が未実施だった（ユニットテストのモックは認証ヘッダーを検証していなかった）。確認が失敗すると「投稿しない」に倒れる設計のため、二重投稿などの被害はなく、復旧できないだけだった
- **対応**: 投稿一覧の取得から`Authorization`ヘッダーを外した（公開投稿は認証なしで取得できる）。アカウントIDの取得（`verify_credentials`）は従来どおり認証あり。トークンに`read:statuses`を足す案は、漏えい時の影響が大きくなるため採らない。仕様は`.claude/docs/architecture/bot-posting.md`の「投稿済みの判定」参照
- **テスト**: `scripts/test-bot.mjs`の再投稿テストのモックを、投稿一覧に`Authorization`が付いていると403を返すよう変更（実機のスコープ不足を再現）。投稿一覧取得が認証なしで呼ばれること、アカウント確認は認証ありで呼ばれることを追加で検証
- **場所**: `worker/bot.js`（`findExistingMastodonPost()`）
- **教訓**: 外部APIを認証付きで呼ぶ処理は、モックが認証ヘッダーとスコープを検証しないと、実機でだけ起きる権限不足を見逃す。最小権限のトークンで動く前提で、モックにも権限の制約を持たせる。また、復旧用の機能は、障害が起きる前に実機で一度確認しておく（今回は障害の当日にはじめて実機で動かした）
- **同時に判明した件（503）とその対応**: Mastodon本体の一時的な障害とみられる（7:00:21 JSTに失敗・約2.3秒・HTMLのエラーページ）。`postStatusToMastodon()`は`Idempotency-Key`を付けていたがリトライしていなかったため、`fetchWithRetry()`で5xxとネットワーク例外を同じキーのまま最大3試行にした（2026-10-29・ユーザー承認済み）。タイムアウトと4xx/429はリトライしない。Blueskyは冪等性キーがなく対象外。仕様は`.claude/docs/architecture/bot-posting.md`の「Mastodon投稿作成のリトライ」参照。リトライの効果は、次に実際に5xxが起きるまで実機では未確認

### 51. SUZURIセール検知Cronがブラックフライデーを検知できず、Discord通知が出なかった（2026-11）

- **症状**: 2026-11-20公開の「SUZURIのブラックフライデー」（2026-11-27〜12-08）について、Discordに「🏷️ SUZURIセール候補を検知しました」が届かなかった。11/21〜11/23のCron（`0 16 * * *`）のログは3回とも`[sale-check] セール関連記事が見つかりませんでした（通常運用）`だった。ユーザーが記事のURLを直接共有したことで発覚し、`_currentSale`は旧セール（ニンニンSALE・10/27終了）のままだった
- **原因**: (1)取得元の`category/news/`に、ブラックフライデーも10月のニンニンSALEも載っていなかった（セール記事はセール専用の`category/sale/`に載る。8〜9月に`news/`で検知できていた理由は未確認）。(2)スラッグに`sale`を含む記事だけを拾う判定だったため、`journal_black_friday_202611`は仮に一覧にあっても拾えなかった。(3)一覧のリンクが相対パス（`/media/journal_…`）で、絶対URLだけを前提にした抽出と形が違った（サンドボックスでの取得結果。Workerからの取得結果は未確認）
- **対応**: 取得元を`category/sale/`に変更し、キーワード判定をやめて、未処理の記事を上位3件までGeminiの`isSale`で判定する形にした。既読管理は処理済みURLの配列（最大20件）に変え、旧キー`sale-check:last-notified`も既読扱いにした。仕様は`.claude/docs/architecture/sale-check-and-cleanup.md`の「処理フロー」「検知漏れ（2026-11）」参照。あわせて、`_currentSale`へブラックフライデーを反映した。その際、「ステッカーを除く」が文言にハードコードされていた（今回はステッカーも対象）ため、`stickerExcluded`で出し分ける形にした（`.claude/rules/architecture.md`の「SUZURIセール情報の一元管理」参照）。セール候補のDiscord通知にも、`stickerExcluded`・`discountYen`に入れる値の案内を追加した
- **テスト**: `scripts/test-bot.mjs`で、2026-11-23に取得した`category/sale/`の実データ（相対パス・同じ記事への複数リンク）からの抽出、先頭が非セール記事でも下のセール記事を拾うこと、4件目は取得しないこと、旧キーの移行、部分失敗、2回目の実行で何もしないことを検証。`scripts/test-sale.mjs`で本番設定の期間境界を検証
- **場所**: `worker/sale-check.js`（`extractRecentArticleUrls()`・`checkForNewSale()`・`buildSaleCandidateMessage()`）、`worker/sale.js`、`worker/bot.js`、`worker/index.js`（`/sale-info`）、`frontend/index.html`（`renderSaleBanner()`）
- **教訓**: 検知条件を「過去の記事名の特徴」で書くと、命名や掲載先が変わった時点で黙って無効になり、「通知が来ない＝セールがない」と区別できない。取得元は、サイト自身の分類（専用カテゴリ）を使う。また、文言に過去のセールの事実（「ステッカーを除く」）を書き込むと、次のセールで誤った表示になる。セールごとに変わる事実は、一次情報源（`_currentSale`）の値として持つ
- **実機で未確認**: Workerからの`category/sale/`の取得結果（リンク形式・掲載順）。2026-11-24 1:00 JSTのCronで確認する

### 52. Bot投稿の画像が色紙風になり、外周に細い茶色の枠線が描かれた（2026-12）

- **症状**: 2026-12-14のBot投稿（討ち入りの日・三毛猫）で、絵が白い台紙に載り、その外周に細い茶色の線が引かれた。グッズ化（缶バッジ・アクキー・Tシャツ・ステッカー）で枠が残るとユーザーから報告。背景を描くこと自体は問題ないとの確認済み。当日の画像は作り直さない
- **原因（見立て・未確定）**: Composition行の「周りに小さく均等な余白を残す」と、Style行の「白背景・日本のイラスト風」が重なり、色紙・カードを連想させたとみている。Bug#27の禁止文は「丸い枠」に限っているとも読めた。12月前半の季節の色調が茶色系で、線の色と一致する
- **対応**: 指示を重ねないよう、新しい文は足さず、Composition行と、Bug#27の禁止文を書き換えた。Pollinationsには`borderless`を足した。文言は`.claude/docs/architecture/gemini.md`の「枠・台紙の禁止」参照
- **事前の確認**: ユーザーが無料版Geminiで書き換え後の全文を3回試し、枠なしを確認した（2026-12-14）
- **テスト**: `scripts/test-bot.mjs`（四角い枠・色紙の禁止、余白に線を描かない指示、`borderless`、旧文言の消滅）と`scripts/test-compare-image-models.mjs`（変種Bでも枠の禁止が残ること）
- **場所**: `worker/index.js` `_buildGeminiPrompt()` `_buildPollinationsPrompt()`、`scripts/compare-image-models.mjs`
- **未確認**: 本番の画像に効くか。デプロイ後の数日分の投稿で確かめる
- **教訓**: 過去に足した構図の指示（余白を残す）が、別の副作用（台紙と枠）を呼ぶことがある。対策を重ねると指示どうしが食い違いやすいので、まず既存の文を書き換えて直せないかを検討する。書き換え前に全文をユーザーに見せ、手元のGeminiで試してもらうと、デプロイ前に効果を確かめられる

### 53. Bot投稿の画像で猫の前足が3本になり、テーブルに頼んでいない苔玉のような物が載った（2026-12）

- **症状**: 2026-12-29のBot投稿（シャンソンの日・タキシード猫）で、マイクを持つ前足のほかに前足が2本とも床にあった。舞台の周りの丸テーブルすべてに、緑の皿と苔玉のような物が載った。ユーザーから報告。当日の画像は作り直さない
- **原因（見立て・未確定）**: 季節の色調`deep red and glossy green tones, winter garden accent`（千両）を物として描き、物の指定がないテーブルに置いた。性格の「座る」と視覚ヒントの文の「物を持ってもよい」が重なり、体のつくりの指定がないため足が増えた
- **対応**: 視覚ヒントの文を「持つときは前足1本で」に、Style行の季節の色調を「色と雰囲気だけ」に、Bug#26の禁止文を「上に書いていない物（植物・苔・食べ物・皿など）を足さず、面は空に」に書き換えた。新しい文は体のつくり（猫は足4本、物を持つときは他方の前足だけが地面、ゲストは自然な数）の1文だけ。Pollinationsには`anatomically correct cat with four legs`を足した。文言は`.claude/docs/architecture/gemini.md`の「体のつくり・頼んでいない物の禁止」参照
- **テスト**: `scripts/test-bot.mjs`（新しい文と書き換え後の文が入ること、旧文言の消滅、ゲストがいるときだけゲストの足の文が入ること、文の順番、Pollinationsのキーワード）
- **場所**: `worker/index.js` `_buildGeminiPrompt()` `_buildPollinationsPrompt()`
- **未確認**: 本番の画像に効くか。デプロイ後の数日分の投稿で確かめる。足の数の崩れは画像モデルの限界でもあり、プロンプトだけで止まる保証はない
- **教訓**: 色の指定のつもりで書いた語（`garden`・`accent`）も、画像モデルは描く物として読むことがある。禁止文が対象を「季節の飾り」のように狭く書いていると、苔・皿のような周辺の物はすり抜ける。禁止は「上に書いていない物」のように、何が許されるかを基準に書く

### 54. Blueskyの月替わり壁紙投稿で`#壁紙`がリンクにならず、`#猫壁紙`は`#猫`までしかリンクにならなかった（2026-12）

- **症状**: 2026-12-31 0:01 JSTの「1月の壁紙プレゼント」（Bluesky）の最終行`#壁紙 #猫壁紙 #AIart #cat #にゃんバーサリー`で、`#壁紙`はリンクにならず、`#猫壁紙`は`#猫`の部分だけがリンクになった。ユーザーがアプリの画面で気づいた。Mastodon側は問題なし
- **原因**: `buildHashtagFacets()`が、本文からタグを読み取らず、固定のタグ一覧（`HASHTAG_LIST`: `#AIart #cat #kitten #ほのぼの #猫 #にゃんバーサリー`）と呼び出し元が渡すタグだけを`indexOf`で探していた。月替わり壁紙は追加のタグを渡していなかった（`buildHashtagFacets(text, [])`）ため、一覧にない`#壁紙`は対象外になり、一覧の`#猫`が`#猫壁紙`の先頭に一致した。コードで同じ本文を組み立てると、画面と同じ結果になる。投稿の記録そのもの（Blueskyの公開API）は、作業環境から取得できず確認していない
- **日次Botへの影響**: 一覧にないタグは呼び出し元が渡していたため、リンクにならないことはなかった。ただし、テーマタグが`#猫の日`のように一覧のタグで始まる日は、`#猫`のfacetが`#猫の日`のfacetと重なっていた（Blueskyの仕様ではfacetは重ならない前提）
- **対応**: `buildHashtagFacets(text)`を、本文中のハッシュタグをすべて拾う方式に変えた（行頭か空白の直後の`#`から、次の空白まで。末尾の句読点は除き、数字だけのタグは除く）。固定の一覧・追加タグの引数は使わなくなったため外した。判定の詳細は`.claude/docs/architecture/bot-posting.md`の「ハッシュタグのリンク」参照
- **テスト**: `scripts/test-bot.mjs`（月替わり壁紙の5つのタグ全部のバイト位置、`#猫壁紙`が`#猫`で切れないこと、絵文字・日本語・URLの後ろのタグ、テーマタグ`#猫の日`と重ならないこと、末尾の句読点・数字だけのタグ）
- **場所**: `worker/bot.js` `buildHashtagFacets()` `createPost()` `createMonthlyWallpaperPost()`、`scripts/health-check.js`（同じ判定の写し）
- **既存の投稿**: 2026-12-31の投稿は作り直していない（再投稿するかはユーザーの判断）
- **教訓**: 本文と別に「リンクにするタグの一覧」を持つと、本文の書き換え（新しいタグの追加）に一覧が追いつかず、黙ってリンクが切れる。リンク化は本文そのものから読み取る

### 55. Bot投稿の画像の背景がクリーム色で、余白の自動トリミングが何も切らず、四辺に大きな余白が残った（2027-01）

- **症状**: 2027-01-01のBot投稿（元日・ベンガル・ゲストの白猫）で、被写体が中央に小さく収まり、四辺に大きな余白が残った。ユーザーから報告（手足の数は問題なし）
- **原因（確認済み）**: 背景が紙のような質感のクリーム色（四隅で約`(250,249,241)`）だった。`_detectCropBox()`は「R・G・Bがすべて245以上」だけを背景とみなすため、どの行・列も背景と判定されず、`autoCropImage()`は何も切らなかった。本番ログで、モデルは通常の`gemini-2.5-flash-image`、トリミングは例外なしと確認。切ったかどうかはログに出ない作りだった
- **プロンプト側**: 「画面を埋める」指示（2026-08）は残っており、今回は効かなかった。直前のBug#53（書いていない物を足さない）が絵を小さくしたかは、1枚では判断できない（2026-12-29の絵は画面いっぱいだった）。プロンプトは変えず、以降の投稿で見る
- **対応**: 背景色を縮小画像の四辺の明るいピクセルの中央値から推定し、その色から各成分18以内を背景とみなす方式に変えた。明るい外周が25%未満なら切らない。切った範囲と背景色をログに出すようにした。詳細は`.claude/docs/architecture/gemini.md`の「背景色の判定を四辺の色から読む方式に変更」
- **テスト**: `scripts/test-bot.mjs`（クリーム色の背景・紙の質感のむら・純白の回帰・暗い背景や四辺まで描かれた絵は切らない・`bgColor`指定・`autoCropImage()`の戻り値の`bgColor`と`box`）
- **場所**: `worker/image-utils.js` `_estimateBackgroundColor()`（新設）`_detectCropBox()` `autoCropImage()`、`worker/bot.js` `runBot()`、`worker/index.js`の`/generate`
- **未確認**: 本番の画像に効くか。デプロイ後の投稿のログ（`cropped`）と画像で確かめる
- **教訓**: 2026-11の比較で「クリーム色で効かない回がある」と分かっていたが、モデル切替のときに検討するとして先送りしていた。いまのモデルでも同じ背景は出る。処理の結果（切ったかどうか）をログに残さないと、効かなかったことに気づくのが利用者の目視だけになる

### 未対応バグ・改善項目（次回実装時にまとめて対応）

- **`gemini-2.5-flash-image`が2027-03-15にシャットダウン予定（後継への切替が必要）**（2026-11-24）: 先頭の画像生成モデルで、後続の候補（`gemini-2.0-flash-exp`など）も使えない可能性が高い。止まると`🚨 画像生成モデル全滅`の通知のあと、Pollinationsだけで稼働する。後継候補は`gemini-3.1-flash-lite-image`（縦横比1:1の指定と、白背景のスポットイラストを指示する3.1専用プロンプトが必要。実測の詳細は`.claude/docs/architecture/gemini.md`の「画像モデルの見直し（2026-11-24）」）。目安: 廃止の2か月前（2027-01-15ごろ）までに、試行回数を増やした再比較（`scripts/compare-image-models.mjs`）、`KNOWN_IMAGE_CANDIDATES`への追加、プロンプトの出し分け、余白トリミングの閾値（クリーム色の背景で効かない回がある→2027-01にBug#55で判定方式を変更済み）を検討する。`worker/index.js`の`KNOWN_IMAGE_CANDIDATES`のコメント（「2026-03現在のstable」）は古い

- **Researchの応答をJSONとして読めないことがある（原因未確定）**（2026-11-23・調査中）: Health Checkの`[3] Research`が「JSON パース」で1回失敗した（9/29以降の99回で初。直後の3回は成功）。ログは先頭100文字で切れており、応答のどこが壊れていたかは不明。ヘルスチェックとWorker本体の`handleResearch()`（`worker/index.js`）は、どちらも応答の`parts[0]`だけを見て、最初の`}`までを取り出す（`/\{[\s\S]*?\}/`）。Google検索を併用した応答は本文が複数のpartに分かれることがあるため、それが原因なら本番でも起こり得る。本番ではエラーにならず、テーマ「記念日」・説明文が応答の先頭50文字のまま黙って続行する（Botと通常利用は主にリサーチプールを使い、この経路はプールがないときの代替）。**対応**: まず失敗時の表示を、part数・各partの長さ・`finishReason`・応答全文・「全partを結合すれば読めるか」が見える形にした（`scripts/health-check.js` `checkResearch()`）。次に失敗したらその出力で原因を確定し、本体の読み取り方を直すか判断する

- **SUZURI登録の重複のうち、別タブ・別端末・別の訪問者によるもの**（2026-10-28・Bug#49の案B・未着手）: Workerで右グループ開始時にR2メタへ「登録中」マーカー（時刻つき）をCASで書き、90秒以内の再登録を弾く案。失敗時のマーカー解除が必要。ページ内の重複は案AでBug#49として対応済み。案Aの実機確認後も別経路の重複が続く場合に検討する

- **リサーチプールの有効エントリが3件未満になる根本原因が未調査**（2026-10-21）: 季節の花補充が連日起きる一因。`sourceUrlKind: "none"`の多発等を調べる。今回の直近テーマ除外・隣の窓への切替は対症療法で、補充が必要な日の発生自体は減らさない
- **ギャラリー・RSSが同日2件目の保存先（`bot/YYYY-MM-DD-2`〜`-9`）を参照しない**（2026-10-21）: 手動で再生成した日は、サイトのギャラリー・RSSに朝の古い絵が出る可能性がある（投稿のリンクは`-2`を指すため、リンク先は正しい）。実際のUI表示は未確認。詳細は`.claude/future-ideas.md`の「運用改善（2026-10-21の事象から）」参照
