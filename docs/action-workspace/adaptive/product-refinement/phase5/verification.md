# 統合確認

空のクラウド Chromium 143 で実施。実作品と個人のPCは使っていない。確認は改修中の比較試作、統合版、配布用ビルドに分けた。公開版の確認先は末尾。以下の試験名は scripts/adaptive-workspace/ 以下。

## 制作

portrait.mjs の SVG は位置を求めるためだけに使用。実際の線と塗りは画面の道具と入力イベント、PNG は通常の書き出しを使用。いずれも640角。人が手で描いた感触は測れない。

- [Signal と Dusk](studies/Work.webp)。Signal はラフ、人物、髪、色面、線、複数レイヤー、修正など5層65編集。移動の取消、保存後の再開でPNG一致。旧版でも同じ試験を実施。旧版と新版で別々に描いた結果は409600画素中996画素に差があり、透明度の差はなし。入力の時刻と線の補正が異なる。画面の色の比較には同一の画像を使った。
- COAST_STUDY=1 で Dusk。3層42編集。水彩154px、混色84px、油彩36px、細部9px、毛束20px。暗い下地に夕日の反射、山と帆を描き、書き出しと再開後のPNGが一致。
- COMPASS_STUDY=1 で [Meridian](studies/Meridian.webp)。2層29編集。8方向の区切り、内円、背景を11点照合。最初の試作は中心を線でふさいでいたため、半径22までで放射線を止めて内円を独立させた。全選択から回転18度と横倍率0.94を数値で指定。変形で出力が変わり、Undoで元のPNG、Redoと再開で変形後のPNGに一致。先端のごく小さい白抜けまでは11点の試験で保証しない。

## 検査の範囲

- 公開用 build.sh を隔離した作業コピーで実行。構造、型、コア10、描画60、エディタ239の検査、配布ビルド成功。型検査の対象と、この309件はリポジトリの全検査とは異なる。Vite のチャンクサイズ等の警告あり。保存領域は illustro-adaptive-workspace。
- 同ビルドで ADAPTIVE_EXTENDED=1 ADAPTIVE_EDITING=1 regression.mjs。新規・描画・塗り・取消・やり直し・選択・複製・変形・画面幅・作品切替・履歴・オフライン再開・一時道具・一筆の修正・層・効果・水彩・油彩・毛束を確認。local-choices.mjs は1440×900、820×1180、390×844、844×390、320×568。layer-pigments.mjs と brush-settings.mjs も再確認。
- 同ビルドで INK_TRACE=1 stress-ink.mjs。4000角13層。8連筆、長い入力、3種の湿式入力、取消とやり直し。入力拒否0、履歴件数の増分一致、終了時の描画・保存待ち0、失敗0。補助画像の作成中に終了。8連筆の離筆後123ms、長い1筆837ms、3種762/134/100ms。各操作中の最大フレーム間隔はそれぞれ100/33/83/83/17ms。プログラムで入力をまとめて送る負荷試験。first-wet.mjs ではGPU準備を止めた状態で水彩を確定し準備前後で取消とやり直しを確認。
- 個別に independent-ink、rotated-ink、pen-gestures、status-strip、return-tools、gallery、fill-burst、selection-input、rescue と repeated-edit を確認。結果と条件は各分野の記録へ。初回の水彩復元試験で復元済み画像の再利用により障害注入まで届かない場合があり、再利用経路と再準備の経路を分け、エラー理由も照合した。
- 独立評価で離筆時の筆圧、指先の複数区画、塗りの背景判定、明るさの境界、選択マスク、無応答の保存と救出の再試行、設定から描画へ戻る流れを再確認・修正。全工程の同一担当による自己判定だけにはしていない。

## 数値と残件

[線](studies/Stroke.webp)、[絵具](studies/Media.webp)、[塗り](studies/Fill.webp) は比較用の軽量画像。定量値は圧縮前の処理結果を使用。[入出力タイミング](engine-performance.md) と [保存・耐久](reliability.md) を参照。一部の遅い回、GPU準備、油彩、短い角・T字、仮表示との差は残る。端末の強制終了、実ペン、手の遮り、実機120Hz、WebGPUとメモリ圧迫時の全組合せは未確認。競合と同じ端末・絵・操作の所要時間や官能評価の優位性は立証していない。

公開後は [Actions](https://github.com/totoro0419/illustro/actions/workflows/adaptive-workspace.yml) の対象 push、[配信情報](https://totoro0419.github.io/illustro/adaptive-workspace/release.json) の sourceCommit と storageNamespace、公開URLでの拡張試験を照合する。
