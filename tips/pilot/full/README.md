# 全154セットの映像制作

制作対象は docs/action-workspace/tips/curated-catalog.md の採用行のみ。旧候補の欠番を再採番しない。2,3,6,59,110,123 は親ディレクトリの試作を継続使用。残りの148件の操作経路、補足手順、実演を early（4–49）、mid（51–96）、fx（97–133と189–191）、late（134–185）に記録した。各JSONの順番は見出し、手順、横画面経路、縦画面経路（同一なら省略）。? は検索語、@draw は一筆描く操作。

## 進捗と再開

撮影起点は design/adaptive-workspace 58f689e。148件の縦横296経路を空のブラウザーで撮影。対象が画面に出ていて、無効表示でなく、中央に別の要素が重ならないことを report.py で確認。各経路は最後の操作位置までを収録し、後半はポインターと図形による解説。後半は実画面の録画ではない。合成では本体の blendArtworkPixel、効果と絵の具の比較では本体の演算を使用。操作時間・色再現・機器固有の入力は保証しない。

機能の変更に合わせて、158は現在の5つのボタン、159は作業場の配置、189–191は色指定選択、階調配色、メディアンでの変更確認に合わせた。スマホの142・147・148は設定を開いてから検索する。既存の公開版では初期状態でこれらの検索結果が無効。再生画面では判定を描画画面と共有する。

## 生成

親のREADMEの撮影ビルドを作り、tips/pilot で実行。Python 3、Playwright、Pillow、NumPy、FFmpeg、Noto Sans CJK JP、Node、esbuild。CHROMIUM に実行ファイルの絶対パスを指定できる。撮影用ビルド、作業画像、結合したエンジンは配布しない。

```sh
mkdir -p art/full
esbuild full/engine.js --bundle --outfile=art/full/engine.js
python full/capture.py early mid fx late
python full/report.py early mid fx late
python full/movie.py early mid fx late
```

art/full に撮影経路ごとの画像と座標がある場合は再利用。アプリのUIが変わったら別の作業ディレクトリで撮影し直す。report.py が missing や blocked を表示したら経路を直して再撮影する。movie.py は書き出し済みのMP4を飛ばし、中断したファイルだけを再開する。再制作には ONLY=109 のように対象番号を指定（試作は親のrender.pyを使用）、REBUILD=1 で上書き。PROOF=1 は実演部分の静止画のみ。生成先は art/videos。完成したMP4とWebPはアプリ側の apps/editor/public/tips に保存する。

## アプリに反映する

1. 使い捨ての studio と別に、制作ブランチの隣へ design/adaptive-workspace の作業コピー app を置く。
2. python full/index.py > ../../../app/apps/editor/src/ui/tipIndex.json で日本語の手順とホームの重みを更新。検索と操作説明の表示はアプリ側の homeShell.ts と homeVideos.ts が担当する。ID・採用数は採用台帳から確認する。
3. python full/verify.py は各版の表紙、H.264、寸法、時間、フレーム数、全編の復号を検査し、検査した動画と表紙を app 側にコピーする。FOLLOW=1 は制作中の動画を待って検査を続行。検査済み動画は内容のハッシュが同じ場合だけ復号を再利用。app の場所が別なら PUBLIC で公開用 tips ディレクトリを指定する。
4. アプリ側の配信番号を更新し、ホームと詳細で縦横の再生、検索、詳細手順、手動停止、動きの抑制を確認。撮影用フックや一時データはアプリ側に混ぜない。

動く図解は元の機能の理解を助けるための例。端末の設定によって必要な手順が変わる操作や、旧台帳と異なる機能は現行の説明と撮影データを優先する。特にパネル位置、検索語、メニュー構成を変えた場合は、対象の経路と動画を更新する。
