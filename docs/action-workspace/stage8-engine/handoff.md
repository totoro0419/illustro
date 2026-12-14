# 第8段階 Work版の引き継ぎ

[公開版](https://totoro0419.github.io/illustro/action-workspace-stage8-engine/) · [配信元の記録](https://totoro0419.github.io/illustro/action-workspace-stage8-engine/release.json) · [Draft PR #129 と最新履歴](https://github.com/totoro0419/illustro/pull/129/commits)

公開本体 04807be6373d97acf52c57a4fbcba369ff42274a。以降の検査・文書だけの変更は再配信対象外。公開URLから取得した index.html、release.json、版別HTMLとJSON、main、gradient.worker、raster.worker の7ファイルを gh-pages 上の成果物とバイト比較し一致。操作検査は同じソースのローカルビルドで実施。全体は未完了。16項目は [progress.md](progress.md) に集約。

## 性能

[全測定値](performance.jsonl) の reduction_pct は中央値の短縮率。負は悪化。幅4000の単体計算は第7段階と第8段階途中の各3回、画像の検査値一致。ガウスぼかし 13711→1189ms、平均ぼかし 3418→2214ms、不透明合成454→229ms、投げ縄6164→90ms、タップ領域516→177ms。実行の一部は並行で負荷の影響あり。画像取得、履歴、画面表示は別。

Chromium のソフトウェア描画、4000角13層。履歴を旧→新の順で単独実行した各3回中央値はレイヤーUndo 46.7→30.3、Redo 48.3→35、変形Undo 388.7→398.1、Redo 262.1→231.4ms。別の負荷あり試行では遅くなる例もあり。最終版の効果2試行は1層に線画、12層空。ガウスのプレビュー2049〜2143ms、追加の確定787〜918ms、グラデーション操作部表示134〜157ms、開始から色追加確認368〜491ms。旧実機の5秒との比較不可。

clean4 は1試行でタップ2359、横切り12534、囲い35041ms。各直後のUndoは992、22510、38814ms、Redoは415、7814、7041ms。自動操作とドラッグを含み、作品の更新と処理中表示の終了を待った。画面に出た瞬間の測定ではない。100ms未達。小さい画像でも遅い。まず領域取得から履歴の復元まで区間別に測り、変更面積が大きい時の再構築と保存の重複を調べる。起動・一覧・保存の個別高速化、全効果の全設定、連続操作60fps、メモリの最大値と長時間の安定性は未確認。途中版では高負荷時に画像取得待ちで90秒を超えた例あり。

## 検査と再開

- core 73、editor 848、brush 279 が通過。第7段階 flow.py も通過。input.py は新旧とも輪郭描画後のタップ塗りで5秒以内に更新されず停止。前半の疑似タッチなどは通過。後半の背景も塗る期待はNo.17と異なるため、新旧の操作条件を分けて再検査する。
- scripts/action-workspace-stage8-engine/browser.py に公開用ビルドのURLと幅を渡す。MODE=fill / selection / effects / reedit / rotate を別々に実行。768で塗り3方式の透明度と履歴画像、楕円保持、表示切替、ぼかし再編集、24度から0度の復元を確認。4000は塗りの処理終了と効果を確認し、大画像の全画素照合は未実施。履歴は SIZES=4000 で scripts/action-workspace-stage7/history.py を使用。単体計算は measure.ts の先頭参照。
- 本人の確認候補は、複数層に描いた作品のコピーでぼかしを繰り返すこと、細い隙間と離れた領域を横切る塗り、遅いペン運びでの線の遅れ、[鉛筆の紙目](pencil.png)、回転中の追従。実機クラッシュの原因と解消は未確定。

## 統合

fix/action-workspace-stage8-engine から fix/action-workspace-stage7 への未統合PR。UI版は取り込んでいない。main.ts の画素取得、brushSurface.ts の入力補正、fill・selection・transform の panel.ts の入力タイミングと終了処理、gradientMap.ts の待機解除をUI側のイベント変更と照合する。renderer.mjs の変更領域と合成再利用、選択マスク処理は残す。公開用の保存領域名は独立のまま。作品形式に中心線データを追加していない。
