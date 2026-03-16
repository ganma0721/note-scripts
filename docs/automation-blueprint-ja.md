# note / WordPress 自動運用の推奨構成

## 結論

`note-scripts` は Playwright の headed モード前提です。  
そのため、`note.com` への自動投稿と画像挿入は GitHub Actions の標準ランナーではなく、**手元のMacまたはGUI付きのself-hosted runner** で動かすのが現実的です。

一方で、以下は GitHub Actions か GAS で自動化できます。

- WordPress 記事取得
- GSC 分析
- AI リライト
- 画像生成
- WordPress への下書き投稿
- スプレッドシートの進捗更新

## 推奨アーキテクチャ

### 1. スプレッドシートをマスターにする

シートは既存の `記事一覧` を拡張して、最低限この状態管理を持たせます。

| 用途 | 推奨列 |
|---|---|
| 元記事 | `wp_post_id`, `category`, `source_url`, `source_title`, `source_body` |
| AI成果物 | `rewritten_title`, `rewritten_markdown`, `eyecatch_prompt`, `eyecatch_url`, `section_image_url` |
| 投稿管理 | `wp_draft_id`, `wp_draft_url`, `note_url`, `note_status`, `publish_target` |
| 運用管理 | `run_status`, `approved`, `scheduled_at`, `last_error`, `updated_at` |

`run_status` は次のように分けると詰まりません。

- `queued`
- `rewritten`
- `images_ready`
- `wp_drafted`
- `note_drafted`
- `published`
- `error`

### 2. GAS の役割

GAS は今のメニュー運用を活かして、次だけ持たせるのが安全です。

- WordPress から記事取得
- GSC データ分析
- スプレッドシート上のチェック行を `queued` にする
- GitHub Actions を `repository_dispatch` で起動する
- 実行結果をシートに反映する

GAS に AI 全処理を寄せすぎると、実行時間制限と保守性が厳しくなります。  
既存GASは UI と進捗管理に寄せて、重い処理は外に逃がす構成が安定します。

### 3. GitHub Actions の役割

GitHub Actions には次を載せます。

- 対象行の取得
- Gemini / OpenAI によるリライト
- アイキャッチ画像生成
- WordPress REST API への下書き投稿
- 結果をスプレッドシートへ書き戻し

ただし `note-scripts` をそのまま GitHub-hosted runner で動かすのは非推奨です。  
理由は、`note.com` 側の操作が headed ブラウザ依存だからです。

### 4. note 投稿の役割

`note-scripts` は次専用に切り出すのがよいです。

- note 下書き作成
- note 記事編集
- note 画像挿入
- note カバー画像設定
- note 公開

この処理は次のどちらかで動かします。

1. 手元のMacで cron / launchd 実行
2. GUIログイン可能な self-hosted GitHub Actions runner

## 実行フロー

1. GAS で WordPress 記事取得
2. シートで対象行をチェック
3. GAS から GitHub Actions を起動
4. Actions がリライト、画像生成、WordPress 下書き化
5. シートの `run_status` を `wp_drafted` まで更新
6. 手元Macの `note-scripts` 実行ジョブが `wp_drafted` 行を取得
7. note 下書き作成、画像挿入、必要なら公開
8. `note_url` と `run_status` をシートへ返却

## 実装優先順位

最初はこの順で進めると安全です。

1. `note-scripts` をローカルMacで安定稼働させる
2. 既存GASから WordPress 記事取得と AI リライトまでを維持
3. WordPress 下書き投稿を Node 側に寄せる
4. スプレッドシートの状態列を整備する
5. 最後に note 投稿を自動接続する

## なぜこの分け方か

- GAS は UI とシート管理に強い
- GitHub Actions は重いAPI処理に向く
- `note-scripts` は GUI 必須なのでローカル実行が向く

全部を GAS に詰め込むより、**シートを司令塔にして実行系を分離**した方が壊れにくいです。

## このリポジトリで次にやること

- `NOTE_EMAIL` / `NOTE_PASSWORD` を設定
- `node scripts/note-edit.js --action=login` で note にログイン
- スプレッドシートの行を受け取る小さな Node ラッパーを追加
- そのラッパーから `note-edit.js` を呼び出して `note_url` を返す

