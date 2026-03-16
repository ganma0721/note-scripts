# Drive Queue 方式

## これは何か

GAS は Google のサーバー上で動くので、あなたの Mac の `127.0.0.1` には直接アクセスできません。  
そこで、**Google Drive の同期フォルダを受け渡し箱にする**のが Drive Queue 方式です。

流れはこれです。

1. GAS が Google Drive の `inbox` フォルダに JSON を作る
2. Mac の Google Drive アプリがその JSON をローカルへ同期する
3. Mac 上の `note:queue` がその JSON を処理する
4. 処理結果 JSON を `results` フォルダに出す
5. GAS が `results` を読んで `note_url` と `run_status` をシートへ反映する

## なぜトンネルが必要と言ったのか

ローカル API 方式では、GAS からあなたの Mac 上の `note bridge` へ HTTP リクエストを送ります。  
ただし GAS から見えるのはインターネット上の URL だけで、`127.0.0.1:8787` は見えません。

そのため API 方式では次のどれかが必要です。

- Cloudflare Tunnel
- ngrok
- Tailscale Funnel
- 固定 IP を持つサーバーや self-hosted runner

この「ローカルだけのアドレスを外から届く HTTPS URL に変える」のがトンネルです。

## 先におすすめする方式

最初は API 方式ではなく、Drive Queue 方式をおすすめします。

理由:

- 外部公開が不要
- 認証や公開設定で詰まりにくい
- GAS 側は Drive ファイルを作るだけでよい
- ローカル実行の状態を追いやすい

## Google Drive 側で必要なフォルダ

最低2つ作ります。

- `note-queue/inbox`
- `note-queue/results`

必要なら `done` や `archive` を Drive 側で分けても構いませんが、最初はこの2つで十分です。

## GAS 側でやること

サンプルは [note_drive_queue.gs](/Users/takaiwama/Documents/Code/note-scripts/examples/gas/note_drive_queue.gs#L1) です。

やることは2つです。

1. `enqueueSelectedArticleToNoteQueue()`
2. `syncNoteQueueResults()`

`enqueueSelectedArticleToNoteQueue()` は選択行からジョブ JSON を作って Drive に置きます。  
`syncNoteQueueResults()` は Mac 側の処理結果 JSON を読んで、`note_url` と `note_status` を更新します。

## Mac 側でやること

Google Drive アプリで、上の Drive フォルダをローカル同期させます。  
その上で `inbox` を worker に読ませます。

例:

```bash
cd /Users/takaiwama/Documents/Code/note-scripts
npm run note:queue -- --watch --queue-dir="/Users/takaiwama/Google Drive/マイドライブ/note-queue"
```

このとき、ローカル上では次の構成に合わせてください。

- `.../note-queue/inbox`
- `.../note-queue/results`
- `.../note-queue/done`
- `.../note-queue/failed`

worker は `inbox/results/done/failed` を前提にしているので、Drive 側も同じ名前に揃えるのが安全です。

## 迷いやすい点

### GAS から Mac に直接通信できない

これがトンネルの話です。  
Drive Queue 方式では、通信ではなくファイル同期でつなぐので回避できます。

### 画像 URL はそのまま渡してよいか

`note-job-runner` は画像 URL を受けると、まずローカルにダウンロードしてから `note-scripts` に渡します。  
Google Drive の共有 URL も、一般的な形式ならダウンロード URL に変換して取得します。

### どの列を使うか

今のサンプルは次を想定しています。

- `G`: リライトタイトル
- `I`: LP追加後本文
- `J`: アイキャッチ画像
- `K`: 見出し画像
- `V`: note_url
- `W`: note_status

列が違うなら GAS の列番号だけ直せば動きます。
