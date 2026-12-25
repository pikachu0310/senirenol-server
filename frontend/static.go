package frontend

import (
	"embed"
	"io/fs"
	"log"
)

// NOTE: go:embed でフロントエンドをGoのバイナリに埋め込んで配信している

//go:embed placeholder
var placeholder embed.FS

// ビルド前は .gitkeep だけが入っている
//
//go:embed all:app-ui/dist
var appUI embed.FS

// UI は配信する画面。app-ui がビルド済みならそれを、まだなら placeholder を使う
var UI = selectUI()

func selectUI() fs.FS {
	// fs.Sub は中身が無くてもエラーにならないので、index.html の有無で判断する
	if _, err := fs.Stat(appUI, "app-ui/dist/index.html"); err == nil {
		return mustSub(appUI, "app-ui/dist")
	}

	return mustSub(placeholder, "placeholder")
}

func mustSub(f fs.FS, dir string) fs.FS {
	sub, err := fs.Sub(f, dir)
	if err != nil {
		log.Fatalf("frontend: %s: %v", dir, err)
	}

	return sub
}
