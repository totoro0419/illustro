# Illustro Tips 試作 6本
960×600 / H.264 / 30fps / 無音。公開用アプリの変更なし。ループ時は同名の WebP を表紙に使用。

|動画|内容|
|---|---|
|[002](TIP-002.mp4)|指描画をオフにし、長押しした部分の候補から描画先を選択|
|[003](TIP-003.mp4)|「この一筆」で色と濃さを変え、確定後に分離|
|[006](TIP-006.mp4)|タップ・横切り・囲いで花びらを塗り分ける|
|[059](TIP-059.mp4)|同じ色・濃さ・範囲で乗算、加算（発光）、オーバーレイを比較|
|[110](TIP-110.mp4)|ぼかしと縁取りの順序、ぼかしの強さと部分マスクの効果|
|[123](TIP-123.mp4)|奥行き画像を使わないレンズぼかし。上下位置で焦点を変え、絞りの形も比較|

## 素材の再生成
撮影には adaptive-workspace の作業コピーを使用。動画は操作結果を編集したもの。指、軌跡、比較の切り替え、焦点枠などは説明用。パネルは必要箇所を切り出し再配置した。後半3本は本体の合成・効果関数に直接入力して生成。実機の処理速度を表す映像ではない。

このディレクトリで作業する。Python 3 + Playwright、Chromium、Pillow、FFmpeg (libx264)、Noto Sans CJK が必要。studio/ に開発版の使い捨てコピーを用意し依存関係を導入する。元の作業ツリーには撮影フックを加えない。
1. mkdir -p art
2. cat hook >> studio/apps/editor/src/main.ts （一度だけ）
3. (cd studio && node prototypes/brush-rt/build.mjs && cd apps/editor && ../../node_modules/.bin/vite build)
4. python capture.py && python fill.py && python fx.py
5. python render.py

開発版のUI配置やフォントが変わった場合は切り出し位置を調整する。撮影用のフックを加えたビルドは配信しない。
