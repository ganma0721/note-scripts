# note bridge 使い方

## できること

追加したスクリプトで次の3通りの運用ができます。

1. 1行分の JSON / CSV をその場で note に送る
2. JSON ファイルを `queue/inbox` に置いてローカルで順次処理する
3. ローカル HTTP API を起動して外部からジョブを受ける

## 1. 単発実行

JSON ファイル 1 件を処理する例です。

```bash
cd /Users/takaiwama/Documents/Code/note-scripts

cat <<'EOF' > /tmp/note-job.json
{
  "job_id": "demo-1",
  "title": "自動投稿テスト",
  "final_content": "# 自動投稿テスト\n\n本文です。",
  "eyecatch_url": "/absolute/path/to/cover.png",
  "section_image_url": "/absolute/path/to/inline.png",
  "publish": false
}
EOF

npm run note:job -- --job-file=/tmp/note-job.json
```

CSV の 1 行を読む場合は、1 行目をヘッダーにして `--row` で行番号を指定します。

```bash
npm run note:job -- --csv-file=/path/to/export.csv --row=2
```

## 2. JSON キュー連携

ローカルだけで閉じたい場合は、`queue/inbox` に JSON ファイルを置き、ワーカーで順番に処理します。

```bash
cd /Users/takaiwama/Documents/Code/note-scripts
mkdir -p queue/inbox
cp /tmp/note-job.json queue/inbox/demo-1.json
npm run note:queue -- --watch --interval=15000
```

処理後のファイルは次へ移動します。

- `queue/done`
- `queue/failed`
- `queue/results`

この方式なら、GAS 側は Google Drive に JSON を作成し、Desktop Sync でローカルの `queue/inbox` に同期させる運用にできます。

## 3. ローカル HTTP API

ローカル API を起動する例です。

```bash
cd /Users/takaiwama/Documents/Code/note-scripts
export NOTE_BRIDGE_TOKEN="change-me"
npm run note:bridge
```

疎通確認:

```bash
curl http://127.0.0.1:8787/health
```

ジョブ送信:

```bash
curl -X POST http://127.0.0.1:8787/jobs \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer change-me' \
  -d @/tmp/note-job.json
```

## GAS 連携の注意

Apps Script は Google のクラウド上で動くため、`http://127.0.0.1:8787` のような **手元 Mac のローカルアドレスには直接アクセスできません**。

GAS から API 連携したい場合は、次のどちらかが必要です。

- Cloudflare Tunnel / ngrok / Tailscale Funnel などでローカル API を公開する
- self-hosted runner や VPS に bridge を置く

公開したくない場合は、API ではなく **Google Drive 同期フォルダ経由の JSON 連携** の方が安全です。

## ジョブ JSON の主な項目

| 項目 | 役割 |
|---|---|
| `job_id` | 任意のジョブ識別子 |
| `sheet_row` | 元のシート行番号 |
| `title` | note のタイトル |
| `final_content` | note に入れる Markdown 本文 |
| `note_url` | 既存 note URL。あれば編集扱い |
| `eyecatch_url` | カバー画像のローカルパスまたは画像 URL |
| `section_image_url` | 本文内へ追加する画像のローカルパスまたは画像 URL |
| `publish` | `true` なら作成後に公開 |

既存シートに合わせて、次の別名も受けられます。

- `rewritten_title`
- `rewritten_markdown`
- `body`
- `content`
- `J`
- `K`
- `note_url`

