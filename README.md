# senirenol-server

音楽ゲーム「Senirenol Bloom」のスコアサーバーです。
ゲームから送られたプレイ結果を保存し、譜面ごとのランキングを API と Web ページで見せます。

| スマホ | PC |
| --- | --- |
| <img src="docs/ranking-mobile.png" alt="スマホの幅で見た自分の記録。順位と、次に順位が上がるまでの点差が並ぶ" width="260"> | <img src="docs/ranking-desktop.png" alt="PCの幅で見たランキング。左に自分の記録、右に譜面のランキングが並ぶ" width="560"> |

画面の名前とスコアは見本のデータです。

## ランキングのページ

サーバーの `/` を開くと使えます。

- 名前を1回選ぶと、次からは自分の順位が最初に出ます (選んだ人はブラウザに保存します)。
- 1つ上の順位までの点差が小さい譜面を、上から3つ出します。
- 前に見たときから順位やスコアが変わった譜面を出します。
- 記録を共有できます。リンクを開いた人には、その人の順位が見えます。

ゲームからは、次の URL で開くと名前を選ぶ手間がなくなります。

```text
https://<サーバー>/#user=<user_id>
```

`#` より後ろはサーバーに送られず、ページは読み取った後に URL から消します。譜面も指定するときは `#user=<user_id>&c=<beatmap_id>` とします。

順位は、同じ点数なら同じ順位です (1位、2位、2位、4位)。

## 動かす

[Docker](https://www.docker.com/) が必要です。

```sh
docker compose up --build
```

| URL | 内容 |
| --- | --- |
| <http://localhost:8080/> | ランキングのページ |
| <http://localhost:8080/swagger/index.html> | API の説明と試し打ち |
| <http://localhost:8081/> | DB の管理画面 (Adminer) |

最初はデータが空です。次のコマンドで、見本を1件入れられます。

```sh
API=http://localhost:8080/api/v1
JSON='Content-Type: application/json'
ID=$(curl -s -X POST $API/users | sed 's/.*"id":"\([^"]*\)".*/\1/')
curl -H "$JSON" $API/charts -d '{"beatmap_id":"song1_future","song_name":"Song 1","difficulty":2}'
curl -H "$JSON" $API/scores -d "{\"user_id\":\"$ID\",\"beatmap_id\":\"song1_future\",\"score\":990000}"
echo "http://localhost:8080/#user=$ID"
```

ソースを変えたら自動で作り直すには、`docker compose watch` を使います (Docker Compose 2.22 以上)。

## API

すべて `/api/v1` の下にあります。項目の詳しい説明は Swagger UI か [docs/swagger.yaml](docs/swagger.yaml) を見てください。

| メソッド | パス | 内容 |
| --- | --- | --- |
| GET | `/ping` | 動いているかの確認 |
| POST | `/users` | ユーザーを作り、`user_id` を返す。名前は `Player-XXXXXX` になる |
| POST | `/users/update` | 名前を変える |
| GET | `/users/{userID}` | 名前を返す |
| GET | `/users/{userID}/stats` | プレイ回数、遊んだ譜面の数、最高と平均のスコア |
| POST | `/charts` | 譜面を登録、更新する |
| GET | `/charts/ranking` | 譜面ごとの自己ベストのランキング。`beatmap_id` で1譜面に絞り、`limit` で人数を決める (既定は10) |
| GET | `/songs/playcount` | 曲ごとのプレイ回数 |
| POST | `/scores` | プレイ結果を登録する。ユーザーと譜面は先に登録しておく |

- `difficulty`: 0=Past、1=Present、2=Future、3=Lycoris、4=Parallel
- `input`: 0=キーボード、1=ボタン

ランキングの API は曲名と難易度を返しません。ページでは `beatmap_id` を `曲_難易度` の形 (例: `song1_future`) として読み、曲名の一覧と照らして表示します。この形でない譜面は `beatmap_id` をそのまま出します。

> [!WARNING]
> API に認証はありません。`user_id` を知っていれば、その人の名前の変更とスコアの登録ができます。`user_id` はランキングの API の結果にも含まれます。

## 設定

環境変数で変えられます。

| 変数 | 既定値 | 内容 |
| --- | --- | --- |
| `APP_ADDR` | `:8080` | 待ち受けるアドレス |
| `DB_HOST` / `DB_PORT` | `localhost` / `3306` | MySQL または MariaDB の場所 |
| `DB_USER` / `DB_PASS` | `root` / `pass` | DB のユーザーとパスワード |
| `DB_NAME` | `app` | DB の名前 |

NeoShowcase で MariaDB を有効にした場合は、`NS_MARIADB_*` が優先されます。テーブルは起動時に自動で作られます。

## 構成

```text
main.go              起動
core/router.go       URL と処理の対応
core/internal/
  handler/           リクエストの確認とレスポンス
  repository/        DB の読み書き
core/database/       DB の接続とテーブル定義 (goose)
frontend/app-ui/     ランキングのページ (Vite + TypeScript)
docs/                自動で作る API の説明と、画面の画像
integration_tests/   API のテスト
```

ページはビルドした物を Go のバイナリに埋め込んで配ります。Docker を使わずに動かすときは、先に Build-UI を実行してください。

## Tasks

[xc](https://xcfile.dev) を入れると、`xc <名前>` で実行できます。

### Build-UI

ランキングのページをビルドします。

directory: ./frontend/app-ui

```sh
npm install
npm run build
```

### Build

サーバーをビルドします。

requires: Build-UI

```sh
CMD=server
go mod download
go build -o ./bin/${CMD} ./main.go
```

### Generate-Swagger

API の説明を作り直します。`handler` のコメントを変えたときに実行します。

```sh
go run github.com/swaggo/swag/cmd/swag@v1.16.4 init
```

### Dev

ソースの変更を見て作り直す開発環境を起動します。

```sh
docker compose watch
```

### Test-UI

順位や点差の計算をテストします。Node.js 22 以上が必要です。

directory: ./frontend/app-ui

```sh
npm test
```

### Test-Unit

```sh
go test -v -cover -race -shuffle=on ./core/...
```

### Test-Integration

API をテストします。DB を Docker で起動します。

```sh
[ ! -e ./go.work ] && go work init . ./integration_tests
go test -v -cover -race -shuffle=on ./integration_tests/...
```

### Lint

```sh
golangci-lint run --timeout=5m --fix ./...
```

## ライセンス

[MIT](LICENSE)。[ras0q/go-backend-template](https://github.com/ras0q/go-backend-template) を元にしています。
