# 第3次製品改修　2026-12-26

対象は `design/adaptive-workspace`。開始時にリモート、作業ツリー、公開版の `release.json` を照合。起点は `db99fafa12ddf95479bd5b4b157d0707a74ad9dc`、未保存差分なし。保存名は `illustro-adaptive-workspace` を維持する。[第2次の記録](../phase2/progress.md)は条件が違うため、直接比較にはこの起点を別途ビルドした。

- [描画研究](engine-research.md)と[処理の流れ](engine-architecture.md)に4方式と、変更時だけ確保する画像、仮表示、合成、履歴の条件を記載。GPUの全面移行は見送り。
- [塗りの比較](algorithm-decisions.md)に処理を分けた計測、線情報の再利用、均一色の一括処理と例外を記載。保存される画素・作品形式は変更しない。
- [画面試作](design-research.md)は同じ人物画とブラシで3配置を比較。[共通の規則](design-system.md)と[操作](interaction.md)は制作中の切替、タッチ操作、色、前回の大きさ、回転と表示位置を扱う。
- [統合計測](performance.md)を描画だけの試作値より優先。[検査記録](verification.md)に対象、再現方法、実機に残る確認をまとめる。

公開は全変更の集約後に一度だけブランチを進める。公開元の正確な版は [release.json](https://totoro0419.github.io/illustro/adaptive-workspace/release.json) の sourceCommit と Adaptive workspace isolated preview の対象コミットを照合する。記録だけを公開の後に追加すると両者がずれるため、この文書に未来の公開結果は書き込まない。
