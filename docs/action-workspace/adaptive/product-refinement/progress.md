# 製品調整の再開点

2026-12-26、`design/adaptive-workspace`。開始時は未保存差分なし、リモート・配信とも197acf1。起点の公開処理51918627839の成功を確認。保存領域 `illustro-adaptive-workspace` と既存の作品形式を維持。

| 実装 | 変更点 |
|---|---|
| 122264f / 90e8ee4 | 起動とパネル遷移、保存準備失敗からの順序付き再試行 |
| 17f1729 / 7fe3a61 / bf02e11 | 制作再開、作品一覧、作業色、筆の一覧と詳細の再利用 |
| 4cbe32d / 7cc6550 | 左右の役割と選択状態、レイヤー、スマホ、計測・実制作 |
| be97132 / 9fbccad / 0cc7190 | 水彩差分、複数層の仮表示、静止時の白線改善 |
| 827d8c2 | 最新の実装。開始値に戻す時のスライダー幅維持、反復編集と消しゴムの検査 |

- [参考資料](research.md)・[画面設計](design-system.md)・[操作と整理](interaction.md)
- [速度と測定条件](performance.md)・[機能検査と実制作](verification.md)
- 優先残件は大作品の初筆、軽い履歴操作の時間差、回転と高倍率での境界、物理端末の連続使用。無制限の履歴、常時1フレーム応答、全機能の個別検査は保証しない。
- 公開対象は本記録を含むコミット。配信確認は [Actions](https://github.com/totoro0419/illustro/actions/workflows/adaptive-workspace.yml) の成功と [release.json](https://totoro0419.github.io/illustro/adaptive-workspace/release.json) の sourceCommit を照合する。`git log -1 --format=%H -- docs/action-workspace/adaptive/product-refinement/progress.md` で本記録の版を取得できる。実装と公開確認は区別する。
