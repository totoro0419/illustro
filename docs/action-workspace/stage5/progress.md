# 第5段階の引き継ぎ　2026-12-13

[Draft PR #126](https://github.com/totoro0419/illustro/pull/126) ／ [独立試作](https://totoro0419.github.io/illustro/action-workspace-stage5/) ／ [設計と表の読み方](README.md) ／ [本体実装の開始点](implementation.md)

## 保存した単位

|GitHub上のコミット|内容|
|---|---|
|b9f0f1b|924能力・82問題の割当と照合|
|c883772|オービット、筆の選択、設定検索、試作用保存先の隔離、全選択反転の修正|
|7c2c10c|統合設計、絵からの合成比較と効果の重ね順、操作テスト|
|d9f2168|R2の曲線処理を用いた試し線と圧力調整、検索から各画面へ移動|
|5e42156|実装順、処理との接続、個別の経路確定と照合強化|
|[3047657](https://github.com/totoro0419/illustro/commit/304765763c7efdef6a99a6cde32d0883f20509ce)|gh-pages の独立フォルダー。公開前865e3e7からの差分は新規6ファイルだけ。[公開実行](https://github.com/totoro0419/illustro/actions/runs/49101193117)|

## 確認範囲

- 第4段階原本 a783d06 に対し trace.py で924行と判定・機能ID・参照元ファイル・155効果設定の順序を照合。問題付き693行・独立231行。全82問題について能力との逆引きと実装段への一意な割当を確認。承認廃止2件を除く922行を試作の検索データと照合。247件の検索索引には保留と対象外も含む。
- Chromium 158系・Playwrightの使い捨て環境で既存の verify.py の22群、verify-library.py の10群を関連変更時に実行。14画面寸法×4動作の横あふれ、入力割込、線の分離、塗りの解釈変更とやり直し、保存途中の編集、衝突、失敗と再試行、復元、試作ファイルの往復を含む。既存群を変更のたびに全再実行していない。
- verify-stage5.py の6群で、色相環のドラッグ・キーと数値、筆11本・星・圧力曲線と復帰・4096px・採用取消、全選択反転とUndo、猫からの層指定と25種の一覧・代表見本、効果の順序入替時の画像変化・固定範囲・無効化・再編集とUndo、暗色・タッチ模擬・リサイズを確認。明暗と狭幅は実際の画面も確認。最後の経路データ更新後にオービット・筆先硬さ・加算（発光）・選択反転から該当の設定に届くこと、クラシック検索結果0件を再確認。
- 公開URLがHTTP 200で開くこと、更新後の6ファイルを各々取得しリポジトリとバイト単位で一致することを確認。操作検査は同じ試作のローカル版で実施。端末保護と設定・テーマのキーは旧試作と分離。

## 再現

検査原本は指定コミットを git fetch で先に取得。リポジトリ直下から以下を実行。生成物も収録しているので、表示だけならビルド不要。実行にはNode 24、Python、PlaywrightとChromiumを使う。必要に応じて CHROMIUM に実行ファイルを指定する。

```sh
git fetch origin qa/action-workspace-capability-audit
python docs/action-workspace/stage5/trace.py
node prototypes/action-workspace/build-stage5.mjs
python prototypes/action-workspace/build-routes.py
git diff --exit-code -- prototypes/action-workspace
python prototypes/action-workspace/verify-stage5.py
```

## 実装へ残すこと

設計上の未割当は0。試作の描画は第3段階の簡易方式。筆11本は選択と試し線の比較、合成25種はR2での縮小見本で、キャンバス反映は簡易5種。重ね順の試作は9効果で、元層を隠して複製に反映。再編集は同じ画面・結果が変わるまでで、保存対象は結果画像。既存の単体効果とは区別する。全機能に示す本体の数値・設定は設計上の案内を含む。

本体の処理・作品形式は変更していない。次は #124 から[計画の0・1](implementation.md)を実施。既知の画素差、旧作品と各種設定の往復、大作品の動作・速度、実機の筆圧とタッチ、読み上げは本体接続後の検証対象。未抽出機能の完全性、1474標本ごとの等価性、すべての入力・効果の同等性は未確認。
