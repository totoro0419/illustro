# 第1〜8段階の開発経緯

> 2026-12-17 時点の記録です。現在の開発本体は [main](../../README.md) です。検査と公開は [開発地図](../action-workspace/adaptive/development.md) を参照してください。

2026-12月の action-workspace 工程。10〜11月の全面再制作4段階、M01〜M11、C01〜C17、R2監査ラウンドとは別の番号体系。過去チャット全文は未取得。

| 段階 | 根拠・成果 | 限界 |
|---|---|---|
| 1 | [257c8d9](https://github.com/totoro0419/illustro/commit/257c8d94406012a9ba57283ba3fbc2d0dfdca1e3) 一筆・塗り面・範囲の継承を試作。 | 元指示・独立した第1段階受入記録は未確認。 |
| 2 | [cb9c6d7](https://github.com/totoro0419/illustro/commit/cb9c6d7bcb9f08330f20a14bd9aba4ac7d15f901) 絵の対象と制作場面を接続、R2明暗/Auroraを継承。 | 試作と本体の区別。 |
| 3 | [#123](https://github.com/totoro0419/illustro/pull/123) [統合試作](https://github.com/totoro0419/illustro/blob/b40c1021878ca5c8b52992b02e1d80bd6e432716/docs/action-workspace/stage3.md) ホーム・新規・作品管理・保護・復元・効果・出力。247検索、114関連操作、133仕様参照。並行 [#124](https://github.com/totoro0419/illustro/pull/124) R2速度改善。 | 試用JSON・本体保存別、実機・全能力接続未確認。 |
| 4 | [#125](https://github.com/totoro0419/illustro/pull/125) [能力欠落監査](https://github.com/totoro0419/illustro/blob/a783d06dd5a38827e64a72df26d022e037634280/docs/action-workspace/capability-audit/01-SUMMARY.md) 924分類・82問題、未分類0。 | 454欠落候補のうち453は記載未特定候補。全1474標本の意味比較・完全等価性は未証明。 |
| 5 | [#126](https://github.com/totoro0419/illustro/pull/126) [統合設計・試作](https://github.com/totoro0419/illustro/blob/1a0d035e704fc8854df9bd8520bd3166f7f0f7fa/docs/action-workspace/stage5/progress.md) 922利用経路・2承認廃止、82問題の割当。 | 本体画素・保存・実機・速度は接続後。 |
| 6 | [#127](https://github.com/totoro0419/illustro/pull/127) [本体接続](https://github.com/totoro0419/illustro/blob/1d874f8ac96edabb06ff6c6b307e8f2890763107/docs/action-workspace/stage6/progress.md) #124基点。制作操作、共通入力、検索・一筆・塗り・陰影・配色・保護。本体公開102f406。 | 82問題の旧未確認20を5確認/9部分/5実装照合/1実ペンへ分類。全能力保証ではない。 |
| 7 | [#128](https://github.com/totoro0419/illustro/pull/128) [実操作修正・検証](https://github.com/totoro0419/illustro/blob/e4bcc375adb7e4cc87b8e2455f61ec333f8bc430/docs/action-workspace/stage7/progress.md) 入力、履歴、制作操作。公開133d469。916 Core/editor検査と回帰、4000px13層変形Undo 1306.7→460.7ms、Redo760→213.5ms（当時条件）。 | 実機、元指示全文との照合、性能目標未達。 |
| 8 UI | [7グループ21項目](https://github.com/totoro0419/illustro/blob/8f4b35d3e93ae2d7c34f4e3d64790ede87a67364/docs/action-workspace/stage8-ui/progress.md) 第7段階から独立。12-17追加修正公開4c7f169。 | 1〜3承認記録、残りのユーザー受入・実機・統合は未確認。 |
| 8 engine | [#129](https://github.com/totoro0419/illustro/pull/129) [塗り再設計](https://github.com/totoro0419/illustro/blob/8d58c4ffb858989b1d687d76508b5e963b556a55/docs/action-workspace/stage8-engine/fill-results.md) 描画・効果・領域・差分履歴。 | Work側独立。100ms全条件未達。 |
| 8後続 | [#130](https://github.com/totoro0419/illustro/pull/130) [Unified Engine](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/action-workspace/unified-engine/progress.md) WebGL2共有、区画履歴、効果/変形/保存の重複軽減、独立比較。 | UI未統合、全処理統合・実機・性能達成は保留。 |

以前の流れは [docs/DESIGN_AUTHORITY.md](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/DESIGN_AUTHORITY.md)、[M01〜M10の受入履歴](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/IMPLEMENTATION_CHECKLIST.md)、[docs/roadmap/C01_C17_ROADMAP.md](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/roadmap/C01_C17_ROADMAP.md)、[R2のPR一覧](BRANCHES.md) に従う。古い試行・失敗・復元ブランチを削除しない。
