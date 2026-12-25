# frontend

- `app-ui/`: ランキングのページ (Vite + TypeScript)
  - `src/rank.ts`: 順位、点差、譜面名の計算。`npm test` でテストします
  - `src/main.ts`: 表示と操作
- `placeholder/`: `app-ui` をビルドしていないときに出すページ
- `static.go`: ビルドした物を Go のバイナリに埋め込みます

画面だけを直すときは、サーバーを `localhost:8080` で動かしたまま次を実行します。API へのリクエストはサーバーに渡されます。

```sh
cd app-ui
npm install
npm run dev
```
