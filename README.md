# Slack Multilingual Translator Bot

Slackのメッセージを自動的に日本語、英語、繁体中国語に翻訳するBotです。

## 機能

- 日本語、英語、繁体中国語への自動翻訳
- スレッド投稿とインライン投稿の両方に対応
- ループ防止ガード（Bot自身のメッセージを除外）
- 冪等性制御（重複イベントの処理を防止）
- 既翻訳済みメッセージの検知と再翻訳の抑制

## セットアップ

### 1. 依存関係のインストール

```bash
npm install
```

### 2. 環境変数の設定

```bash
cp .env.example .env
```

`.env`ファイルを編集して、以下の値を設定してください：

- `SLACK_BOT_TOKEN`: Slack Bot User OAuth Token
- `SLACK_SIGNING_SECRET`: Slack App Signing Secret
- `OPENAI_API_KEY`: OpenAI API Key

### 3. 開発環境での実行

```bash
npm run dev
```

### 4. 本番環境での実行

```bash
npm run build
npm start
```

## Dockerでの実行

### 1. Dockerイメージのビルド

```bash
docker build -t slack-translator .
```

### 2. Docker Composeでの起動

```bash
docker-compose up -d
```

### 3. 個別のDockerコンテナでの起動

```bash
docker run --env-file .env -p 3000:3000 slack-translator
```

## Slack側の設定

1. **Slack App 作成** → Basic Information で App Credentials を取得
2. **OAuth & Permissions**
   - Bot Token Scopes: `app_mentions:read`, `channels:history`, `chat:write`, `im:history`, `mpim:history`, `groups:history`
   - インストールして Bot User OAuth Token (xoxb-) を発行
3. **Event Subscriptions**
   - Enable Events: ON
   - Request URL: `https://<your-host>/slack/events`
   - Subscribe to bot events: `message.channels`, `message.im`, `message.groups`, `message.mpim`
4. **Slash Commands（任意）**
   - `/translate-ping` → Request URL: 同上
5. Bot を対象チャンネルに `/invite`

## 環境変数

| 変数名 | 説明 | デフォルト |
|--------|------|------------|
| `SLACK_BOT_TOKEN` | Slack Bot User OAuth Token | - |
| `SLACK_SIGNING_SECRET` | Slack App Signing Secret | - |
| `OPENAI_API_KEY` | OpenAI API Key | - |
| `TRANSLATE_CHANNEL_IDS` | 翻訳対象チャンネルID（カンマ区切り、空なら全チャンネル） | - |
| `POST_MODE` | 投稿モード（thread \| inline） | thread |
| `SKIP_BOT_MESSAGES` | Bot自身のメッセージ翻訳を抑止 | true |
| `SKIP_IF_FORMAT_PRESENT` | 既翻訳済み形式の再翻訳を抑止 | true |
| `IDEMPOTENCY_TTL_SEC` | 冪等性制御のTTL秒数 | 3600 |
| `PRESERVE_CODEBLOCKS_AND_URLS` | コードブロックやURL保護 | true |

## スクリプト

- `npm run dev`: 開発モードで実行（tsx使用）
- `npm run build`: TypeScriptをビルド
- `npm start`: ビルドされたJavaScriptを実行

## セキュリティ

- 機密情報が含まれるチャンネルは `TRANSLATE_CHANNEL_IDS` で限定
- OpenAI 送信前に PIIマスク（メール/電話/社員番号等）を追加推奨

## トラブルシューティング

### よくある問題

1. **Botが応答しない**
   - Slack Appの設定を確認
   - 環境変数が正しく設定されているか確認

2. **翻訳が重複する**
   - `SKIP_BOT_MESSAGES`と`SKIP_IF_FORMAT_PRESENT`の設定を確認

3. **Dockerで起動できない**
   - `.env`ファイルが存在するか確認
   - ポート3000が使用可能か確認

## ライセンス

MIT License
