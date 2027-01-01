# 検証・開発環境・公開手順

> 2026-12-17 時点の記録です。現在の開発本体は [main](../../README.md) です。検査と公開は [開発地図](../action-workspace/adaptive/development.md) を参照してください。

## 開発環境
対象枝を先に選ぶ。mainのP0と現行editorは別。Node 24、Ubuntu 24.04、Python 3.12/Playwright Chromiumは現行の独立公開・操作検査で使用。現行の lockfile と workflow を優先。クリーンな使い捨て checkout で行う。

```sh
git fetch origin
git switch --detach origin/implementation/unified-engine  # 例。実装する場合は指示された枝を作る
npm ci --no-audit --no-fund --ignore-scripts
npm run brush:build
npm run core:check
npm run brush:regression
npm --workspace @illustro/editor exec -- tsc --noEmit
npm run editor:dev
# ビルドは npm run editor:build。独立公開用には枝専用スクリプトを使用。
```

[Unified専用ビルド](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/scripts/unified-engine/build.sh) はクリーンcheckoutで prepare-preview を実行し、VITE_COMMIT_SHA、base=/illustro/unified-engine/、専用SWキャッシュとrelease.jsonを設定する。通常開発のソースをビルド用置換で汚さない。
- [Unified CIと公開](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/.github/workflows/unified-engine.yml) / [同一条件比較](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/.github/workflows/unified-engine-comparison.yml)
- [UI専用検査・公開](https://github.com/totoro0419/illustro/blob/8f4b35d3e93ae2d7c34f4e3d64790ede87a67364/.github/workflows/action-workspace-stage8-ui.yml) / [UI公開確認](https://github.com/totoro0419/illustro/blob/8f4b35d3e93ae2d7c34f4e3d64790ede87a67364/.github/workflows/action-workspace-stage8-ui-live.yml)
- [第7段階CI](https://github.com/totoro0419/illustro/blob/e4bcc375adb7e4cc87b8e2455f61ec333f8bc430/.github/workflows/action-workspace-stage7-ci.yml) / [第6段階CI](https://github.com/totoro0419/illustro/blob/1d874f8ac96edabb06ff6c6b307e8f2890763107/.github/workflows/action-workspace-stage6-ci.yml) / [本体操作検査](https://github.com/totoro0419/illustro/tree/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/scripts/action-workspace-editor)
- [mainのP0公開workflow](../../.github/workflows/p0-pages.yml) は main の prototypes/p0-architecture/** 等の変更または手動実行、Node22.22.0。現行editorをこの経路で公開しない。

## 検証方針
- 型・ビルド・単体/回帰・実操作・画素比較・保存往復・公開バイト照合を目的別に。全体検査成功でもスキップ/失敗/実機未確認を残す。旧版と新版を同じ条件で比較。
- 端末別（PC/タブレット/スマホ、明暗、マウス/指/ペン）と中断、競合、保存失敗、Undo/Redo、旧作品互換、オフライン、長時間、低容量・GPU障害を影響に応じて確認。元作品でなく複製を用いる。
- 性能の目標は塗り/履歴100ms、ペン1フレーム、効果設定100ms、変形60fps等（既存Unified進捗記録）。全環境達成とは扱わない。4000×4000・13層を含む代表負荷で先行表示/正式反映/操作可能時刻を区別し、中央値と最大・個別試行・環境・画素一致を記録。全層高密度Coreと一部描画のブラウザ試験を分ける。
- 同一GitHubランナーで交互3回の比較（19537b8 vs 8d58c4f）では塗り正式反映中央値タップ81.9、横切り92.9、囲い89.0ms、Undo表示21.7、Redo21.6ms。タップは旧68.4msより悪化。ソフトウェア描画では100ms超。最終7e377febのWorker単体比較はガウス3106→1658、回転1276→527、拡縮1956→610ms（全画素一致、画面/履歴含まず）。根拠: [docs/action-workspace/unified-engine/progress.md](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/action-workspace/unified-engine/progress.md)。比較SHA、CPU/GPU、試行数、対象範囲を混同しない。

## 公開
GitHub Pagesの枝ごとの独立パス。2026-12-17に gh-pages の各 release.json を取得して確認したソースSHA（短縮）と保存名前空間。実際の公開サイト再取得は今回行っていない。最新の公開確認は各枝のworkflow/進捗を参照。

| 公開先 | sourceCommit | storageNamespace |
|---|---|---|
| [R2 UI](https://totoro0419.github.io/illustro/r2-ui-overhaul/) | b6170f6 | illustro-r2-ui-overhaul |
| [R2 speed](https://totoro0419.github.io/illustro/r2-speed/) | 57f5370 | illustro-r2-speed-20261213 |
| [第3段階試作](https://totoro0419.github.io/illustro/action-workspace/) | 0469a0f（設計記録） | 試作用・本体と分離 |
| [第5段階試作](https://totoro0419.github.io/illustro/action-workspace-stage5/) | PR #126参照（今回release未取得） | 試作 |
| [第6段階](https://totoro0419.github.io/illustro/action-workspace-editor/) | 102f406 | illustro-action-workspace-editor |
| [第7段階](https://totoro0419.github.io/illustro/action-workspace-stage7/) | 133d469 | illustro-action-workspace-stage7 |
| [第8段階 UI](https://totoro0419.github.io/illustro/action-workspace-stage8-ui/) | 4c7f169 | illustro-action-workspace-stage8-ui |
| [第8段階 engine](https://totoro0419.github.io/illustro/action-workspace-stage8-engine/) | 4e95705 | illustro-action-workspace-stage8-engine |
| [Unified Engine](https://totoro0419.github.io/illustro/unified-engine/) | 7e377feb | illustro-unified-engine |
| [User refinement](https://totoro0419.github.io/illustro/user-refinement/) | 8ca2996 | illustro-user-refinement |

公開手順は対象枝のworkflowを使い、検証した同一ビルドを専用ディレクトリだけへ反映。gh-pagesの差分が対象ディレクトリ内のみ、release.jsonのsourceCommitとstorageNamespace、SWキャッシュ、HTML/JS/CSSの配信バイト一致、起動・主要操作を確認する。競合時は安全に再取得し、force pushや別公開先の上書きをしない。公開先のURL、ソースSHA、gh-pages SHA、Actions URL・結果、検証限界を進捗に保存。正式版切替・マージは明示指示時のみ。
