FROM node:20-alpine

WORKDIR /app

# パッケージファイルをコピー
COPY package*.json ./

# 依存関係をインストール（開発依存関係も含む）
RUN npm install

# ソースコードをコピー
COPY . .

# TypeScriptをビルド
RUN npm run build

# 開発依存関係を削除
RUN npm prune --omit=dev

# ポート3000を公開
EXPOSE 3000

# アプリケーションを起動
CMD ["node", "dist/index.js"]
