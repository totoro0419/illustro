# ブランチ・PR台帳（2026-12-17）

## 2027-01-01 正式版の移行

- 開発本体と公開元は `main`。制作版 `design/adaptive-workspace` の [4ce89ae](https://github.com/totoro0419/illustro/commit/4ce89ae38ceb66f7b6c7e06ac99cf1399774dbbf) を採用。両方の履歴を保持し、旧 main の [5f82e68](https://github.com/totoro0419/illustro/commit/5f82e680a317a4ce23cd21ae191766b8f2ff68f8) は `archive/main-before-adaptive-20270101` に保管。
- [公開先](https://totoro0419.github.io/illustro/adaptive-workspace/) と作品の保存領域 `illustro-adaptive-workspace` は維持。旧検査・配布設定は `.github/archived-workflows/` に保管。
- [開発地図と現行検査](../action-workspace/adaptive/development.md) を参照。以下は移行前の履歴。

## 旧資料

GitHub APIで取得した 157 枝と 116 PR。HEADは整備前。分類は枝名・主要PR・確認済み資料からの探索用で、全枝の実装・受入を保証しない。PRの merged_at はそのPRの状態であり、別のmerge/cherry-pickによる統合を判定しない。主要枝の祖先関係は [STATUS.md](STATUS.md)。最新は git fetch / GitHub branches・pulls を確認する。

## ブランチ
| 名前 | HEAD | 役割 | headが一致する名前のPR（状態） |
|---|---|---|---|
| archive/M10-failed-rebuild-2026-10-24 | [2469d7a](https://github.com/totoro0419/illustro/commit/2469d7aeae904e7c4aa52ba0c768388e7e873e3b) | 失敗・旧方式の保存 | 取得PRなし |
| audit/c01-c10-completion-2026-11-22 | [16b75fe](https://github.com/totoro0419/illustro/commit/16b75fea2a7e8c32647051fee661ccb00061c030) | 監査 | [#107](https://github.com/totoro0419/illustro/pull/107) open draft |
| brush/comparison-candidate-2026-10-02 | [55c80ef](https://github.com/totoro0419/illustro/commit/55c80efe109d77fcd09b4f88ac7a9cbfb72a54fd) | 筆の試作・基盤改善 | 取得PRなし |
| brush/foundation-2026-10-03 | [95f13a0](https://github.com/totoro0419/illustro/commit/95f13a0d70194b86f201bd90635a2fc18a9ec4d9) | 筆の試作・基盤改善 | [#10](https://github.com/totoro0419/illustro/pull/10) open draft |
| brush/production-engine-2026-10-02 | [dc1f1ff](https://github.com/totoro0419/illustro/commit/dc1f1ffead0c7601b9d23e81ba1eb8dcb643b279) | 筆の試作・基盤改善 | [#8](https://github.com/totoro0419/illustro/pull/8) open draft |
| brush/quality-fix-2026-10-04 | [cf25b3e](https://github.com/totoro0419/illustro/commit/cf25b3ed46a3d0532ba0a5144f06bb70fdd2f20c) | 筆の試作・基盤改善 | 取得PRなし |
| brush/realtime-redesign-2026-10-03 | [5aaf99d](https://github.com/totoro0419/illustro/commit/5aaf99d74cf4eb58088a0770ce9ceabb237b2220) | 筆の試作・基盤改善 | [#9](https://github.com/totoro0419/illustro/pull/9) open draft |
| checkpoint/stage8-fill-restart | [7f650c3](https://github.com/totoro0419/illustro/commit/7f650c38f21d25e2d612fb90bd70f2f82c2d6b20) | 第8段階塗り再開点 | 取得PRなし |
| chore/cleanup-duplicate-evidence-2026-11-15 | [63336ad](https://github.com/totoro0419/illustro/commit/63336ad95a25696b48efd0f462725e232e87bd60) | 保守 | [#72](https://github.com/totoro0419/illustro/pull/72) merged |
| codex/raster-region-lab-20261001 | [dcd09c8](https://github.com/totoro0419/illustro/commit/dcd09c8bbb5929a0b13a24a58f0b8bc63d109298) | 実験 | [#7](https://github.com/totoro0419/illustro/pull/7) open draft |
| core/vslice-001 | [e6fc4d2](https://github.com/totoro0419/illustro/commit/e6fc4d24116fcfdfb67fdef344cd05e6e1aaf270) | Coreスライス | [#1](https://github.com/totoro0419/illustro/pull/1) merged |
| core/vslice-002 | [7222537](https://github.com/totoro0419/illustro/commit/7222537fe847096558ef6134a3e0a2b8e578bf69) | Coreスライス | 取得PRなし |
| design/M10-brush-settings-from-rebuild-2026-10-22 | [2aa6829](https://github.com/totoro0419/illustro/commit/2aa6829155c81c1396d4d1f576cd46b9da8a12cc) | 設計・試作 | 取得PRなし |
| design/action-workspace-20261213 | [b40c102](https://github.com/totoro0419/illustro/commit/b40c1021878ca5c8b52992b02e1d80bd6e432716) | 設計・試作 | [#123](https://github.com/totoro0419/illustro/pull/123) open draft |
| design/action-workspace-stage5 | [1a0d035](https://github.com/totoro0419/illustro/commit/1a0d035e704fc8854df9bd8520bd3166f7f0f7fa) | 設計・試作 | [#126](https://github.com/totoro0419/illustro/pull/126) open draft |
| design/completion-audit-2026-09-28 | [3ce3b55](https://github.com/totoro0419/illustro/commit/3ce3b55d4d249b9a618f24da4954b6ff7099c486) | 設計・試作 | [#2](https://github.com/totoro0419/illustro/pull/2) closed |
| design/feature-integration-2026-10-04 | [bfc7e62](https://github.com/totoro0419/illustro/commit/bfc7e627e862e31b10720125ffafb2504f8da92c) | 設計・試作 | [#11](https://github.com/totoro0419/illustro/pull/11) open draft |
| design/home-tips-catalog-20261214 | [7f07096](https://github.com/totoro0419/illustro/commit/7f070966a12c1e000cdc88da14cadec5c13c1c7a) | 設計・試作 | 取得PRなし |
| design/ui-gate-e-2026-09-29 | [134123f](https://github.com/totoro0419/illustro/commit/134123f1020430b1da3a0606bd237182d62004c0) | 設計・試作 | [#6](https://github.com/totoro0419/illustro/pull/6) open draft |
| design/ui-lab-13-groups-2026-11-24 | [f188a77](https://github.com/totoro0419/illustro/commit/f188a770920a984de9d0a0d986be2353b425621b) | 設計・試作 | 取得PRなし |
| docs/quality-audit-c03-c10-2026-11-16 | [b463bb1](https://github.com/totoro0419/illustro/commit/b463bb156bfb28cd49f41d403990966e5a7c304e) | 資料・監査 | [#73](https://github.com/totoro0419/illustro/pull/73) open draft |
| docs/r2-windows-device-manual-audit-2026-11-23 | [e3dab6a](https://github.com/totoro0419/illustro/commit/e3dab6aa6aef8486cefdba580cee67f1127a02ab) | 資料・監査 | 取得PRなし |
| experiment/M10-input-ablation-2026-10-25 | [1c68431](https://github.com/totoro0419/illustro/commit/1c684317d1aa276b257a49f96aebbbaee1b7e320) | 比較実験 | [#62](https://github.com/totoro0419/illustro/pull/62) open draft |
| experiment/M10-zero-wait-isolation-2026-10-23 | [08f68b5](https://github.com/totoro0419/illustro/commit/08f68b5dc350276b7cd90cc397e4cd0f75159e31) | 比較実験 | [#45](https://github.com/totoro0419/illustro/pull/45) open draft |
| feature/M10-brush-settings-2026-10-22 | [2d383bf](https://github.com/totoro0419/illustro/commit/2d383bf19b18eb72a19816f2d340f33c4a6c596c) | 機能作業 | [#41](https://github.com/totoro0419/illustro/pull/41) open draft |
| feature/M10-explicit-standby-draw-navigate-2026-10-25 | [12a72e5](https://github.com/totoro0419/illustro/commit/12a72e5ab81bedf6012c544825c3dfa0299abf73) | 機能作業 | [#52](https://github.com/totoro0419/illustro/pull/52) open draft |
| feature/M10-standby-retained-picture-2026-10-25 | [7b6de51](https://github.com/totoro0419/illustro/commit/7b6de51911fee5ec628bf98cd379978d29a7bb92) | 機能作業 | [#53](https://github.com/totoro0419/illustro/pull/53) open draft |
| feature/c01-c02-completion-2026-11-12 | [9b65c3f](https://github.com/totoro0419/illustro/commit/9b65c3f8f687e29e664a7e042f6d1128a782ebfd) | 機能作業 | [#71](https://github.com/totoro0419/illustro/pull/71) merged |
| feature/home-my-works-foundation-2026-10-12 | [ad5271c](https://github.com/totoro0419/illustro/commit/ad5271c686dc00b2b42b10687ca0758f12bd3f09) | 機能作業 | [#22](https://github.com/totoro0419/illustro/pull/22) open draft |
| fix/M10-gesture-gpu-preemption-2026-10-25 | [26580d3](https://github.com/totoro0419/illustro/commit/26580d3ba42258d61e918e8c4b0e5b3e044733be) | 修正 | [#51](https://github.com/totoro0419/illustro/pull/51) open draft |
| fix/M10-live-touch-during-pending-2026-10-25 | [902d746](https://github.com/totoro0419/illustro/commit/902d746465db1531f92b1fbe71befb5956d111a3) | 修正 | [#63](https://github.com/totoro0419/illustro/pull/63) open draft |
| fix/M10-pending-stroke-navigation-2026-10-24 | [798dd97](https://github.com/totoro0419/illustro/commit/798dd97b82553e4e3cc88a9b8c2f86dba63c6a23) | 修正 | [#50](https://github.com/totoro0419/illustro/pull/50) open draft |
| fix/M10-preview-black-rectangle-2026-10-24 | [980eab5](https://github.com/totoro0419/illustro/commit/980eab54f7f2957b809ccaf6f8a0e1d0df1ae9a3) | 修正 | [#49](https://github.com/totoro0419/illustro/pull/49) open draft |
| fix/M10-touch-counter-isolated-frame-2026-10-25 | [ec31752](https://github.com/totoro0419/illustro/commit/ec31752568596f574408f5193add0126dd1f6e14) | 修正 | [#58](https://github.com/totoro0419/illustro/pull/58) open draft |
| fix/M10-touch-input-yield-display-work-2026-10-25 | [7d0c8f5](https://github.com/totoro0419/illustro/commit/7d0c8f5dcc731b142de8c6474dc7447de0481801) | 修正 | [#59](https://github.com/totoro0419/illustro/pull/59) open draft |
| fix/M10-touch-navigation-input-2026-10-25 | [09b6caf](https://github.com/totoro0419/illustro/commit/09b6caf62c6bea6ca3a110c7035cc34a36ca9271) | 修正 | [#54](https://github.com/totoro0419/illustro/pull/54) open draft |
| fix/M10-touch-press-no-jump-2026-10-25 | [f07fc53](https://github.com/totoro0419/illustro/commit/f07fc534eb6b3c5050631e33c7e0acfcee49c483) | 修正 | [#55](https://github.com/totoro0419/illustro/pull/55) open draft |
| fix/M10-worker-supplied-standby-2026-10-25 | [d761a96](https://github.com/totoro0419/illustro/commit/d761a965e95249657251b9796d860c94ef404816) | 修正 | 取得PRなし |
| fix/M10-yield-stroke-commit-input-2026-10-25 | [6586b3f](https://github.com/totoro0419/illustro/commit/6586b3f8c9d76e7d09d6b263b9680ed9a40b2404) | 修正 | [#60](https://github.com/totoro0419/illustro/pull/60) open draft |
| fix/action-workspace-stage7 | [e4bcc37](https://github.com/totoro0419/illustro/commit/e4bcc375adb7e4cc87b8e2455f61ec333f8bc430) | 第7段階共通起点 | [#128](https://github.com/totoro0419/illustro/pull/128) open draft |
| fix/action-workspace-stage8-engine | [8d58c4f](https://github.com/totoro0419/illustro/commit/8d58c4ffb858989b1d687d76508b5e963b556a55) | 第8段階Work独立 | [#129](https://github.com/totoro0419/illustro/pull/129) open draft |
| fix/action-workspace-stage8-ui | [8f4b35d](https://github.com/totoro0419/illustro/commit/8f4b35d3e93ae2d7c34f4e3d64790ede87a67364) | 第8段階UI独立 | 取得PRなし |
| fix/brush-details-empty-20261122 | [37d69cd](https://github.com/totoro0419/illustro/commit/37d69cd0e2e4d8a44def82ed18b018206ab04132) | 修正 | [#111](https://github.com/totoro0419/illustro/pull/111) merged |
| fix/canvas-fade-layer-2026-10-17 | [cb6a1e0](https://github.com/totoro0419/illustro/commit/cb6a1e03de0af81560ee5bc7689f1ee1a150a698) | 修正 | [#33](https://github.com/totoro0419/illustro/pull/33) open draft |
| fix/canvas-ghost-submit-sync-2026-10-17 | [104a002](https://github.com/totoro0419/illustro/commit/104a002db3bfcd7ae136fb78788bcc93e27838ef) | 修正 | 取得PRなし |
| fix/immediate-pending-undo-2026-10-18 | [dbe053d](https://github.com/totoro0419/illustro/commit/dbe053d32b4f172c84eb3b632b292e2ad4a20b57) | 修正 | [#37](https://github.com/totoro0419/illustro/pull/37) open |
| fix/pending-stroke-undo-2026-10-18 | [2d438ae](https://github.com/totoro0419/illustro/commit/2d438ae424abdb4d1742f86347caf10886cad864) | 修正 | [#36](https://github.com/totoro0419/illustro/pull/36) open |
| fix/preview-drawing-workspace | [eca9fcf](https://github.com/totoro0419/illustro/commit/eca9fcfb89d99e8ae2c2224ecd7562bc450b488d) | 修正 | [#100](https://github.com/totoro0419/illustro/pull/100) open draft |
| fix/r2-audit-round1-2026-11-23 | [54f43f0](https://github.com/totoro0419/illustro/commit/54f43f0116c0fcf2818ba83215223280bd8a22af) | 修正 | [#114](https://github.com/totoro0419/illustro/pull/114) open draft |
| fix/r2-audit-round2-2026-11-25 | [3988d62](https://github.com/totoro0419/illustro/commit/3988d627306c887766f062cbde36daaf6a53bf2b) | 修正 | [#115](https://github.com/totoro0419/illustro/pull/115) open draft |
| fix/r2-audit-round3-2026-11-25 | [5428c9d](https://github.com/totoro0419/illustro/commit/5428c9d1c4074ea929981d25baa4b73507918191) | 修正 | [#116](https://github.com/totoro0419/illustro/pull/116) open draft |
| fix/r2-audit-round4-2026-11-26 | [0c3854a](https://github.com/totoro0419/illustro/commit/0c3854a47ce610a09e9febbdf9a525b9bcb22019) | 修正 | [#118](https://github.com/totoro0419/illustro/pull/118) open draft |
| fix/r2-audit-round5-2026-11-27 | [e14a176](https://github.com/totoro0419/illustro/commit/e14a176bdafe6110851cd409e5a59418ddc88406) | 修正 | [#120](https://github.com/totoro0419/illustro/pull/120) open draft |
| fix/stroke-stabilization | [3787acc](https://github.com/totoro0419/illustro/commit/3787acc1d48f252ab5c77697cb36cddf968090b4) | 修正 | [#104](https://github.com/totoro0419/illustro/pull/104) open draft |
| fix/ui-detail-panel-consistency-20261122 | [2eaccdb](https://github.com/totoro0419/illustro/commit/2eaccdb5b6cf6d3d62e598b2a6e76e575826eee3) | 修正 | [#112](https://github.com/totoro0419/illustro/pull/112) merged |
| fix/ui-first-827-audit | [45c2e94](https://github.com/totoro0419/illustro/commit/45c2e94bd1d3f2538005000c1988f4b86d67d53d) | 修正 | [#102](https://github.com/totoro0419/illustro/pull/102) open draft |
| fix/undo-repeat-2026-10-17 | [24993df](https://github.com/totoro0419/illustro/commit/24993dff35835ec4bd6da12763b0fa328e20b5ca) | 修正 | [#34](https://github.com/totoro0419/illustro/pull/34) open |
| fix/workspace-slider-number-input | [fdecc88](https://github.com/totoro0419/illustro/commit/fdecc88b871d30c19ebbaa146a3a92eb29aac6b3) | 修正 | [#106](https://github.com/totoro0419/illustro/pull/106) open draft |
| gh-pages | [efb26d3](https://github.com/totoro0419/illustro/commit/efb26d38f32d45ba26d67403bc0652fc4e14051d) | 公開成果物 | 取得PRなし |
| implementation/action-workspace-stage6 | [1d874f8](https://github.com/totoro0419/illustro/commit/1d874f8ac96edabb06ff6c6b307e8f2890763107) | 実装 | [#127](https://github.com/totoro0419/illustro/pull/127) open draft |
| implementation/r2-chat-vector-width-point-20261122 | [d244127](https://github.com/totoro0419/illustro/commit/d244127b57d9cee074578e52d338914411eb2cb0) | 実装 | 取得PRなし |
| implementation/r2-ui-overhaul | [b6170f6](https://github.com/totoro0419/illustro/commit/b6170f6137749b57550c1ca0cf190a7bcefe57e3) | 実装 | [#122](https://github.com/totoro0419/illustro/pull/122) open draft |
| implementation/round2-seven-groups | [f4e8e79](https://github.com/totoro0419/illustro/commit/f4e8e796e0c179ae734ac046ac9121dbeb67c767) | 実装 | [#110](https://github.com/totoro0419/illustro/pull/110) open draft |
| implementation/unified-engine | [8ceb99c](https://github.com/totoro0419/illustro/commit/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a) | 第8段階engine後続 | [#130](https://github.com/totoro0419/illustro/pull/130) open draft |
| integration/production-prep-2026-10-05 | [f0b2a2e](https://github.com/totoro0419/illustro/commit/f0b2a2e10cfd2ecfedd344e611da8869b72f12f8) | 統合準備 | [#69](https://github.com/totoro0419/illustro/pull/69) merged、[#12](https://github.com/totoro0419/illustro/pull/12) open draft |
| investigate/M10-input-loss-evidence-2026-10-26 | [13ed650](https://github.com/totoro0419/illustro/commit/13ed650a3abc74c9a90f36d7c02fa93ce1759546) | 調査 | 取得PRなし |
| investigate/M10-real-device-event-stall-2026-10-25 | [884285a](https://github.com/totoro0419/illustro/commit/884285a3364184bde3f0893f260e966a310fb67f) | 調査 | [#64](https://github.com/totoro0419/illustro/pull/64) open draft |
| investigate/M10-static-input-loss-2026-10-26 | [c2f62ef](https://github.com/totoro0419/illustro/commit/c2f62ef20aad8ae12618940f9866674e7b9791e4) | 調査 | [#66](https://github.com/totoro0419/illustro/pull/66) merged |
| investigate/M10-touch-main-thread-2026-10-25 | [83b7c7f](https://github.com/totoro0419/illustro/commit/83b7c7f538164d8e21a76e55172372b9cb8d3bf0) | 調査 | [#61](https://github.com/totoro0419/illustro/pull/61) open draft |
| investigation/M10-zero-wait-measurements-2026-10-23 | [68c6c4b](https://github.com/totoro0419/illustro/commit/68c6c4bfac3e69c368d82a4916880e22c4774195) | 調査 | 取得PRなし |
| main | [bdc7135](https://github.com/totoro0419/illustro/commit/bdc7135b51033982d90ea5dad104bb04fc107df2) | 初期設計/Core・引き継ぎ入口 | 取得PRなし |
| management/c01-c17-transition-2026-11-12 | [164ba44](https://github.com/totoro0419/illustro/commit/164ba440f78777c6681f84cddb214284b980fcac) | 進捗管理 | [#70](https://github.com/totoro0419/illustro/pull/70) merged |
| migration/archive-design-canonical-2026-11-12 | [bcc43da](https://github.com/totoro0419/illustro/commit/bcc43dacb1700e3260fa113c31c584f59f7e1983) | 資料移行 | [#68](https://github.com/totoro0419/illustro/pull/68) merged |
| milestone/C01-C02-accepted-2026-11-15 | [7944d9d](https://github.com/totoro0419/illustro/commit/7944d9d9229d6df95349bbebf99a8805d74ff52e) | 旧マイルストーン | 取得PRなし |
| milestone/M01-stroke-commit | [c4fa55d](https://github.com/totoro0419/illustro/commit/c4fa55d0f8377b65c7229b2a5fd79c0891d0e077) | 旧マイルストーン | [#13](https://github.com/totoro0419/illustro/pull/13) merged |
| milestone/M02-layer-add-select | [e7bf30b](https://github.com/totoro0419/illustro/commit/e7bf30b86db77288a1b7ee961b152cde07cc2421) | 旧マイルストーン | [#14](https://github.com/totoro0419/illustro/pull/14) merged |
| milestone/M03-undo-redo | [5af86f4](https://github.com/totoro0419/illustro/commit/5af86f4c49764a3e5d8ae89c4fb77976b14c4b40) | 旧マイルストーン | [#15](https://github.com/totoro0419/illustro/pull/15) merged |
| milestone/M04-eraser-integration | [f794f56](https://github.com/totoro0419/illustro/commit/f794f56be3f9c517a706670afd9da3d6436e731d) | 旧マイルストーン | [#16](https://github.com/totoro0419/illustro/pull/16) merged |
| milestone/M05-save-foundation | [9eee145](https://github.com/totoro0419/illustro/commit/9eee145014015c9bdd5cce8dff13c985e43365e2) | 旧マイルストーン | [#17](https://github.com/totoro0419/illustro/pull/17) merged |
| milestone/M06-basic-export | [f63395b](https://github.com/totoro0419/illustro/commit/f63395b8130d3685c361ddb55eb43124d6168003) | 旧マイルストーン | [#18](https://github.com/totoro0419/illustro/pull/18) merged |
| milestone/M07-pc-tablet-ui-shell | [46286b8](https://github.com/totoro0419/illustro/commit/46286b813181c09e47ed452471c742001e4b7d1d) | 旧マイルストーン | [#20](https://github.com/totoro0419/illustro/pull/20) merged、[#19](https://github.com/totoro0419/illustro/pull/19) merged |
| milestone/M08-canvas-operations-quality | [1a12935](https://github.com/totoro0419/illustro/commit/1a12935e68ee46f2948ab4eb0ca501aa6a6c650c) | 旧マイルストーン | [#21](https://github.com/totoro0419/illustro/pull/21) merged |
| milestone/M09-color-basics | [e04d3e2](https://github.com/totoro0419/illustro/commit/e04d3e29ab162d487d0c774524323bf49c684a4d) | 旧マイルストーン | [#23](https://github.com/totoro0419/illustro/pull/23) merged draft |
| milestone/M10-accepted-2026-11-12 | [c2f62ef](https://github.com/totoro0419/illustro/commit/c2f62ef20aad8ae12618940f9866674e7b9791e4) | 旧マイルストーン | 取得PRなし |
| milestone/M10-brush-quality | [34a2472](https://github.com/totoro0419/illustro/commit/34a24724499c69b3867338e5a37fca36c9f117a8) | 旧マイルストーン | [#39](https://github.com/totoro0419/illustro/pull/39) open draft |
| milestone/M11-layer-completion-2026-11-12 | [33c6229](https://github.com/totoro0419/illustro/commit/33c6229565e8eef83a60f2d667c600e77c6acc50) | 旧マイルストーン | [#67](https://github.com/totoro0419/illustro/pull/67) open draft |
| perf/canvas-presentation-2026-10-14 | [4535742](https://github.com/totoro0419/illustro/commit/45357428592c0366a90aa4ecac97a1ba72937fc8) | 性能改善 | [#25](https://github.com/totoro0419/illustro/pull/25) open draft |
| perf/instant-canvas-2026-10-16 | [d9f5239](https://github.com/totoro0419/illustro/commit/d9f52391bb2eeed4750e571262c8a089171d011e) | 性能改善 | [#30](https://github.com/totoro0419/illustro/pull/30) open draft |
| perf/mobile-4000-2026-10-15 | [efaf437](https://github.com/totoro0419/illustro/commit/efaf43766aa96befa18984f34d8853543c7d7eed) | 性能改善 | [#28](https://github.com/totoro0419/illustro/pull/28) open draft |
| perf/my-works-open-thumbnails-2026-10-18 | [e510ea1](https://github.com/totoro0419/illustro/commit/e510ea18b447a5e6d74721bd23b07acab15c391d) | 性能改善 | [#38](https://github.com/totoro0419/illustro/pull/38) open |
| perf/r2-workspace-20261213 | [dfbb1fe](https://github.com/totoro0419/illustro/commit/dfbb1fe4603ba76c808471dd4c84dd090bb4f802) | 性能改善 | [#124](https://github.com/totoro0419/illustro/pull/124) open draft |
| perf/stroke-handoff-2026-10-14 | [3310f23](https://github.com/totoro0419/illustro/commit/3310f236f432ccfba20bcf964a6c10b12492e8d4) | 性能改善 | [#26](https://github.com/totoro0419/illustro/pull/26) open draft |
| perf/stroke-handoff-latency-2026-10-17 | [45d9302](https://github.com/totoro0419/illustro/commit/45d93027eabdd3d17fd74db185146c2533994f51) | 性能改善 | [#32](https://github.com/totoro0419/illustro/pull/32) open draft |
| perf/stroke-overlay-2026-10-16 | [1828947](https://github.com/totoro0419/illustro/commit/1828947625dea1a16ec7532fd5275c4e0ccaec53) | 性能改善 | [#31](https://github.com/totoro0419/illustro/pull/31) open draft |
| perf/thin-stroke-4000-2026-10-15 | [aac68dc](https://github.com/totoro0419/illustro/commit/aac68dc3afdd018ebed48d77af8fa160bb2cd05e) | 性能改善 | [#29](https://github.com/totoro0419/illustro/pull/29) open draft |
| perf/tile-history-2026-10-18 | [bcbf255](https://github.com/totoro0419/illustro/commit/bcbf255eefe2a21d83f6342893b97a1d4bf874fd) | 性能改善 | [#35](https://github.com/totoro0419/illustro/pull/35) open |
| perf/undo-navigation-2026-10-15 | [163f128](https://github.com/totoro0419/illustro/commit/163f128838d22da4303a61e2f98e26862016740a) | 性能改善 | [#27](https://github.com/totoro0419/illustro/pull/27) open draft |
| perf/view-transform-present-only-2026-10-13 | [d59b829](https://github.com/totoro0419/illustro/commit/d59b8299dad64d7ac603d261e2b795004d543ae4) | 性能改善 | [#24](https://github.com/totoro0419/illustro/pull/24) open draft |
| planning/c01-c17-feature-reallocation-2026-11-22 | [c3a46b2](https://github.com/totoro0419/illustro/commit/c3a46b21821666671128cb2f3154f95a9fa52509) | 計画 | [#108](https://github.com/totoro0419/illustro/pull/108) open draft |
| planning/c01-c17-progress-map-2026-11-12 | [effae18](https://github.com/totoro0419/illustro/commit/effae18f5ad7d81f3bc2b7e970fa02df2ca1ad09) | 計画 | 取得PRなし |
| planning/round2-seven-groups-2026-11-22 | [90d63c3](https://github.com/totoro0419/illustro/commit/90d63c35cd091a680d0fddd463d4c38652182757) | 計画 | [#109](https://github.com/totoro0419/illustro/pull/109) open draft |
| preview/illustro-c03-c10-20261117 | [ff40087](https://github.com/totoro0419/illustro/commit/ff4008779084156d471e1af80f6c435933dba522) | 公開候補 | 取得PRなし |
| prototype/C03-C10-completion | [dc28d2d](https://github.com/totoro0419/illustro/commit/dc28d2d0380352b8d07bcff570def7be8a3db2d4) | 試作 | 取得PRなし |
| prototype/C03-C17 | [dc28d2d](https://github.com/totoro0419/illustro/commit/dc28d2d0380352b8d07bcff570def7be8a3db2d4) | 試作 | 取得PRなし |
| prototype/C03 | [4a4ee28](https://github.com/totoro0419/illustro/commit/4a4ee28b61a3197c87f9c49eb988be6eae42c984) | 試作 | 取得PRなし |
| prototype/C04 | [e4893a0](https://github.com/totoro0419/illustro/commit/e4893a001c6d7f76bcd914102b2ddb9a2ad16b85) | 試作 | 取得PRなし |
| prototype/C05 | [f3f8f9d](https://github.com/totoro0419/illustro/commit/f3f8f9dfa4e8d25b60f46f1f11de0e0e8168ff74) | 試作 | 取得PRなし |
| prototype/C06 | [f0e7f00](https://github.com/totoro0419/illustro/commit/f0e7f00f5ba18d88e0ee3da83397b4b79c159392) | 試作 | 取得PRなし |
| prototype/C07 | [1e5c97a](https://github.com/totoro0419/illustro/commit/1e5c97accf6080bc87784c5babc825b6447509ed) | 試作 | 取得PRなし |
| prototype/C08 | [433226f](https://github.com/totoro0419/illustro/commit/433226fac0b5eafb26e176239653b0b81f9df69a) | 試作 | 取得PRなし |
| prototype/C09 | [98a57ca](https://github.com/totoro0419/illustro/commit/98a57ca63935d319a2e19ea98f9b56a09ffd7d2b) | 試作 | 取得PRなし |
| prototype/C10 | [569c92e](https://github.com/totoro0419/illustro/commit/569c92e7da78b9ae62b86b6c73e65ccf1e721898) | 試作 | 取得PRなし |
| prototype/v2-brush-region-validation-2026-09-28 | [bdc7135](https://github.com/totoro0419/illustro/commit/bdc7135b51033982d90ea5dad104bb04fc107df2) | 試作 | [#3](https://github.com/totoro0419/illustro/pull/3) closed |
| qa/M10-direct-touch-capture-2026-10-25 | [a8804cd](https://github.com/totoro0419/illustro/commit/a8804cd7d31534eebae666e49db3331022dca28a) | 検証 | [#57](https://github.com/totoro0419/illustro/pull/57) open draft |
| qa/M10-passive-touch-detection-only-2026-10-25 | [9d92ba2](https://github.com/totoro0419/illustro/commit/9d92ba2fcf9700d899d2cac32e2996f0f10fccd6) | 検証 | [#56](https://github.com/totoro0419/illustro/pull/56) open draft |
| qa/M10-zero-wait-preview-2026-10-23 | [9641c53](https://github.com/totoro0419/illustro/commit/9641c53e41ba9353389136eb148c675ce3c7225f) | 検証 | 取得PRなし |
| qa/action-workspace-capability-audit | [a783d06](https://github.com/totoro0419/illustro/commit/a783d06dd5a38827e64a72df26d022e037634280) | 検証 | [#125](https://github.com/totoro0419/illustro/pull/125) open draft |
| qa/operability-2026-11-19 | [5ad140e](https://github.com/totoro0419/illustro/commit/5ad140eef16d1710a7532de89f354a96c781ab62) | 検証 | 取得PRなし |
| qa/r2-automated-audit-prep | [b37cfb3](https://github.com/totoro0419/illustro/commit/b37cfb3d83f683d6ba79f6feee0316d8238ff2f0) | 検証 | [#117](https://github.com/totoro0419/illustro/pull/117) open draft |
| qa/r2-chat-audit-remaining17-2026-11-26 | [c0f72a2](https://github.com/totoro0419/illustro/commit/c0f72a2115c4994a3c0b822e562e116dd0c41f1b) | 検証 | [#119](https://github.com/totoro0419/illustro/pull/119) open draft |
| qa/r2-device-audit-prep-2026-11-23 | [8d34840](https://github.com/totoro0419/illustro/commit/8d34840a60c38ae10145eaad8a244fde45cc1514) | 検証 | [#113](https://github.com/totoro0419/illustro/pull/113) open draft |
| qa/r2-local-audit-remaining26-2026-11-26 | [7940398](https://github.com/totoro0419/illustro/commit/7940398515aed6580fa82316afeb919f7ce76cfe) | 検証 | 取得PRなし |
| qa/r2-ui-quality-audit | [3ed38c9](https://github.com/totoro0419/illustro/commit/3ed38c963a8c39afed430b3345ef1b807f3f5b3f) | 検証 | [#121](https://github.com/totoro0419/illustro/pull/121) open draft |
| qa/undo-browser-runtime-2026-10-18 | [b528cd0](https://github.com/totoro0419/illustro/commit/b528cd0c78933778f04b850666c42c628caae5f2) | 検証 | 取得PRなし |
| qa/verify-published-pr105-20261121 | [fcdd364](https://github.com/totoro0419/illustro/commit/fcdd3642f497492700acf7a03a9dcafa4ee2c058) | 検証 | 取得PRなし |
| quality/C03-C10-integration | [49474fd](https://github.com/totoro0419/illustro/commit/49474fd56b36d91425e5df81f9c135c0424aecb4) | 品質改善 | [#75](https://github.com/totoro0419/illustro/pull/75) open draft |
| quality/C03-C10-shared-rendering-12 | [9b0a048](https://github.com/totoro0419/illustro/commit/9b0a048c3dd273d796e5cded960381e170de4212) | 品質改善 | [#80](https://github.com/totoro0419/illustro/pull/80) merged |
| quality/C03-layer-history-save-2026-11-16 | [16bb0b0](https://github.com/totoro0419/illustro/commit/16bb0b0982eb29766ef9ae73d6f69eaf7617b41d) | 品質改善 | [#76](https://github.com/totoro0419/illustro/pull/76) merged |
| quality/C04-color-picker-fixes-2026-11-16 | [565871e](https://github.com/totoro0419/illustro/commit/565871e756e1155b6ddb2cd9cb2c2975633797ea) | 品質改善 | [#83](https://github.com/totoro0419/illustro/pull/83) merged |
| quality/C04-operation-ui-2026-11-16 | [f02aebc](https://github.com/totoro0419/illustro/commit/f02aebcbcc2a561adc06621c22b3360aaaf4aaa7) | 品質改善 | [#97](https://github.com/totoro0419/illustro/pull/97) merged |
| quality/C05-assets-2026-11-16 | [319f1cd](https://github.com/totoro0419/illustro/commit/319f1cd804ba63a4ce6e6c2dcaf6e0b9d7fb5b74) | 品質改善 | [#77](https://github.com/totoro0419/illustro/pull/77) merged |
| quality/C05-reference-works-2026-11-16 | [c1a8a21](https://github.com/totoro0419/illustro/commit/c1a8a21a9f218bca083dc2b62fcf65ff87d19861) | 品質改善 | [#82](https://github.com/totoro0419/illustro/pull/82) merged |
| quality/C06-selection-edit-2026-11-16 | [d762bec](https://github.com/totoro0419/illustro/commit/d762bec28a093bc2029091db4d4bb8a0acebd52c) | 品質改善 | [#90](https://github.com/totoro0419/illustro/pull/90) merged |
| quality/C07-transform-nondestructive-fixes | [c6025f5](https://github.com/totoro0419/illustro/commit/c6025f52b3f9d98e6125f0517782415836325e58) | 品質改善 | [#86](https://github.com/totoro0419/illustro/pull/86) merged |
| quality/C08-fill-line-regions-2026-11-16 | [2ad34b5](https://github.com/totoro0419/illustro/commit/2ad34b563b9ad1e8cc7d27798cefee0066c2c314) | 品質改善 | [#81](https://github.com/totoro0419/illustro/pull/81) merged |
| quality/C09-ruler-shape-gradient-2026-11-16 | [9786b2b](https://github.com/totoro0419/illustro/commit/9786b2ba88799ed6014801d4f984631cf78772c9) | 品質改善 | [#89](https://github.com/totoro0419/illustro/pull/89) merged |
| quality/C10-text-font-2026-11-16 | [c57d600](https://github.com/totoro0419/illustro/commit/c57d6007b65a7ddc05162c155ac6756ae061ab1b) | 品質改善 | [#84](https://github.com/totoro0419/illustro/pull/84) merged |
| quality/C10-vector-2026-11-16 | [9369159](https://github.com/totoro0419/illustro/commit/93691591dd684b41932dce66e53f7a8c0aefee03) | 品質改善 | [#88](https://github.com/totoro0419/illustro/pull/88) merged |
| quality/brush-response-and-layer-previews | [d25fa86](https://github.com/totoro0419/illustro/commit/d25fa8680dd01dc742c76fba6632c84ff7ae5efd) | 品質改善 | [#103](https://github.com/totoro0419/illustro/pull/103) open draft |
| quality/painting-workspace-ux | [ce89843](https://github.com/totoro0419/illustro/commit/ce898433186b1888ab99df3f888b2f7cc7236dcd) | 品質改善 | [#101](https://github.com/totoro0419/illustro/pull/101) merged |
| rebuild/M10-delete-legacy-navigation-2026-10-22 | [73f9465](https://github.com/totoro0419/illustro/commit/73f9465b022cb29b1e3f9462b3d51aca3756ba6d) | 再構築 | [#42](https://github.com/totoro0419/illustro/pull/42) open draft |
| rebuild/M10-independent-canvas-2026-10-22 | [8adb37a](https://github.com/totoro0419/illustro/commit/8adb37a7dff65f9bed4f3d6ccd1a4fde552dd011) | 再構築 | [#43](https://github.com/totoro0419/illustro/pull/43) open draft |
| rebuild/M10-independent-canvas-2026-10-24 | [2d383bf](https://github.com/totoro0419/illustro/commit/2d383bf19b18eb72a19816f2d340f33c4a6c596c) | 再構築 | [#47](https://github.com/totoro0419/illustro/pull/47) closed draft |
| rebuild/M10-presentation-correctness-2026-10-21 | [74202fd](https://github.com/totoro0419/illustro/commit/74202fdd5c915c928b7f98deab033fed21397f37) | 再構築 | [#40](https://github.com/totoro0419/illustro/pull/40) open draft |
| rebuild/M10-remove-presentation-only-2026-10-23 | [6e02c1d](https://github.com/totoro0419/illustro/commit/6e02c1dd24757b44734601f7f1d91b8443f4af5e) | 再構築 | [#46](https://github.com/totoro0419/illustro/pull/46) open draft |
| rebuild/M10-zero-tick-from-PR42-2026-10-22 | [73f9465](https://github.com/totoro0419/illustro/commit/73f9465b022cb29b1e3f9462b3d51aca3756ba6d) | 再構築 | 取得PRなし |
| rebuild/M10-zero-tick-v2-2026-10-22 | [6fcd227](https://github.com/totoro0419/illustro/commit/6fcd227ad39147087144efb35e278b78c44d1936) | 再構築 | [#44](https://github.com/totoro0419/illustro/pull/44) open draft |
| rebuild/illustro-v3-2026-10-27 | [8951dda](https://github.com/totoro0419/illustro/commit/8951ddafef843efccc4bde47686a019b2838f4d2) | 再構築 | 取得PRなし |
| region/v3-evidence-redesign-2026-09-29 | [d71afd6](https://github.com/totoro0419/illustro/commit/d71afd6291711ca522048e4525c86e239ee1ab48) | 領域処理 | [#5](https://github.com/totoro0419/illustro/pull/5) open draft |
| restore/M10-pre-deletion-2026-10-24 | [2d383bf](https://github.com/totoro0419/illustro/commit/2d383bf19b18eb72a19816f2d340f33c4a6c596c) | 復元 | 取得PRなし |
| revival/old-with-new-lessons-2026-11-10 | [4722710](https://github.com/totoro0419/illustro/commit/4722710c623d8ed31722bc9d50cd645110f5716e) | 旧版再活用 | [#65](https://github.com/totoro0419/illustro/pull/65) merged |
| snapshot/M10-worker-comparison-2026-10-21 | [34a2472](https://github.com/totoro0419/illustro/commit/34a24724499c69b3867338e5a37fca36c9f117a8) | 保存点 | 取得PRなし |
| snapshot/pre-canvas-navigation-2026-10-19 | [4617cda](https://github.com/totoro0419/illustro/commit/4617cdaef94a135752c0fa122741f11c2d7aff55) | 保存点 | 取得PRなし |
| snapshot/pre-drawing-worker-2026-10-20 | [8fa3857](https://github.com/totoro0419/illustro/commit/8fa3857b5ce8deb4dadacce45f06e121a16e8d85) | 保存点 | 取得PRなし |
| ui/action-workspace-user-refinement | [8ca2996](https://github.com/totoro0419/illustro/commit/8ca2996cda29efa99cbf9a304f62a6ec519d5593) | 第6段階由来の独立公開 | 取得PRなし |
| ux/tablet-ui-overhaul | [b854d08](https://github.com/totoro0419/illustro/commit/b854d083f0a1a7cd6ab8c3bf700b319ce97b0c3b) | UI改善 | [#105](https://github.com/totoro0419/illustro/pull/105) merged |
| validation/gate-bc-final-2026-09-29 | [bdc7135](https://github.com/totoro0419/illustro/commit/bdc7135b51033982d90ea5dad104bb04fc107df2) | 検証 | [#4](https://github.com/totoro0419/illustro/pull/4) closed |

## PR一覧
| PR | タイトル | head → base | 状態 |
|---|---|---|---|
| [#130](https://github.com/totoro0419/illustro/pull/130) | Illustro Unified Engine \| 描画・履歴・画像処理の統合と独立比較 | implementation/unified-engine → fix/action-workspace-stage8-engine | open draft |
| [#129](https://github.com/totoro0419/illustro/pull/129) | 第8段階｜描画・画像効果・領域処理の改善（Work専用） | fix/action-workspace-stage8-engine → fix/action-workspace-stage7 | open draft |
| [#128](https://github.com/totoro0419/illustro/pull/128) | 第7段階｜実操作検査に基づく入力・制作・履歴の修正 | fix/action-workspace-stage7 → implementation/action-workspace-stage6 | open draft |
| [#127](https://github.com/totoro0419/illustro/pull/127) | 第6段階｜一枚絵の制作画面と共通操作部品を本体に接続 | implementation/action-workspace-stage6 → perf/r2-workspace-20261213 | open draft |
| [#126](https://github.com/totoro0419/illustro/pull/126) | 第5段階｜絵から操作する統合設計と主要パネルの試作 | design/action-workspace-stage5 → design/action-workspace-20261213 | open draft |
| [#125](https://github.com/totoro0419/illustro/pull/125) | 第4段階：個別能力欠落・差分検査（判定整理済・監査のみ） | qa/action-workspace-capability-audit → design/action-workspace-20261213 | open draft |
| [#124](https://github.com/totoro0419/illustro/pull/124) | R2｜作品一覧・キャンバス初期化・保存処理の軽量化 | perf/r2-workspace-20261213 → implementation/r2-ui-overhaul | open draft |
| [#123](https://github.com/totoro0419/illustro/pull/123) | Illustro｜第3段階　制作・作品管理・保存をつなぐ操作設計と統合試作 | design/action-workspace-20261213 → implementation/r2-ui-overhaul | open draft |
| [#122](https://github.com/totoro0419/illustro/pull/122) | Illustro R2の作業画面と編集UIを改善 | implementation/r2-ui-overhaul → fix/r2-audit-round5-2026-11-27 | open draft |
| [#121](https://github.com/totoro0419/illustro/pull/121) | Draft: R2 UI quality audit — 37 findings, sixth-run evidence | qa/r2-ui-quality-audit → fix/r2-audit-round5-2026-11-27 | open draft |
| [#120](https://github.com/totoro0419/illustro/pull/120) | Draft: R2 round 5 repair and remaining chat audit | fix/r2-audit-round5-2026-11-27 → qa/r2-chat-audit-remaining17-2026-11-26 | open draft |
| [#119](https://github.com/totoro0419/illustro/pull/119) | Draft: R2 remaining 17 chat-mode operation audit | qa/r2-chat-audit-remaining17-2026-11-26 → fix/r2-audit-round4-2026-11-26 | open draft |
| [#118](https://github.com/totoro0419/illustro/pull/118) | Draft: R2 round 4 audit fixes (SEL-001, BRU-011, LIN-006) | fix/r2-audit-round4-2026-11-26 → fix/r2-audit-round3-2026-11-25 | open draft |
| [#117](https://github.com/totoro0419/illustro/pull/117) | R2 automated audit preparation (26 features; incomplete coverage) | qa/r2-automated-audit-prep → fix/r2-audit-round3-2026-11-25 | open draft |
| [#116](https://github.com/totoro0419/illustro/pull/116) | R2 Round 3: D-022–D-029 public browser checks passed | fix/r2-audit-round3-2026-11-25 → fix/r2-audit-round2-2026-11-25 | open draft |
| [#115](https://github.com/totoro0419/illustro/pull/115) | Draft: R2 audit Round 2 — D-016 through D-021 | fix/r2-audit-round2-2026-11-25 → fix/r2-audit-round1-2026-11-23 | open draft |
| [#114](https://github.com/totoro0419/illustro/pull/114) | Draft: R2実機検査Round 1・13件の修正と独立検証 | fix/r2-audit-round1-2026-11-23 → implementation/round2-seven-groups | open draft |
| [#113](https://github.com/totoro0419/illustro/pull/113) | docs: R2 234-feature Windows PC Work-local audit preparation | qa/r2-device-audit-prep-2026-11-23 → implementation/round2-seven-groups | open draft |
| [#112](https://github.com/totoro0419/illustro/pull/112) | 右側パネル全体の表示分離と設定配置を修正 | fix/ui-detail-panel-consistency-20261122 → implementation/round2-seven-groups | merged 2026-11-22 |
| [#111](https://github.com/totoro0419/illustro/pull/111) | ブラシ詳細設定が空になる問題を修正 | fix/brush-details-empty-20261122 → implementation/round2-seven-groups | merged 2026-11-22 |
| [#110](https://github.com/totoro0419/illustro/pull/110) | Illustro 第二ラウンド7群の実装 | implementation/round2-seven-groups → quality/C03-C10-integration | open draft |
| [#109](https://github.com/totoro0419/illustro/pull/109) | docs: R2の145件を管理・143件実装（軽量水彩、2件除外） | planning/round2-seven-groups-2026-11-22 → quality/C03-C10-integration | open draft |
| [#108](https://github.com/totoro0419/illustro/pull/108) | docs: 正式247機能の細目をC01〜C17へ再割当（完成判定は別） | planning/c01-c17-feature-reallocation-2026-11-22 → quality/C03-C10-integration | open draft |
| [#107](https://github.com/totoro0419/illustro/pull/107) | docs: C01〜C10全155機能の完成状況台帳・実装計画（STEP 1/2） | audit/c01-c10-completion-2026-11-22 → quality/C03-C10-integration | open draft |
| [#106](https://github.com/totoro0419/illustro/pull/106) | スライダーの表示と数値入力を統一 | fix/workspace-slider-number-input → quality/C03-C10-integration | open draft |
| [#105](https://github.com/totoro0419/illustro/pull/105) | タブレット向け作画UIを全面改修 | ux/tablet-ui-overhaul → quality/C03-C10-integration | merged 2026-11-21 |
| [#104](https://github.com/totoro0419/illustro/pull/104) | 手ぶれ補正を再設計し、高速描画の曲線を滑らかにする | fix/stroke-stabilization → quality/C03-C10-integration | open draft |
| [#103](https://github.com/totoro0419/illustro/pull/103) | 描画の追従性・ブラシの太さ操作・レイヤー画面を改善 | quality/brush-response-and-layer-previews → quality/C03-C10-integration | open draft |
| [#102](https://github.com/totoro0419/illustro/pull/102) | 827操作検査で見つかったIllustroの不具合を修正 | fix/ui-first-827-audit → quality/C03-C10-integration | open draft |
| [#101](https://github.com/totoro0419/illustro/pull/101) | 作画画面を再設計し、ブラシ・色・レイヤーをすぐ使えるようにする | quality/painting-workspace-ux → quality/C03-C10-integration | merged 2026-11-20 |
| [#100](https://github.com/totoro0419/illustro/pull/100) | 公開プレビューの描画開始と編集画面を改善 | fix/preview-drawing-workspace → quality/C03-C10-integration | open draft |
| [#97](https://github.com/totoro0419/illustro/pull/97) | fix(C04): Quick操作・設定保存・マクロ実行・集中表示の品質改善 | quality/C04-operation-ui-2026-11-16 → quality/C03-C10-integration | merged 2026-11-16 |
| [#90](https://github.com/totoro0419/illustro/pull/90) | [C06] Selection/clipboard safety and precision improvements (Draft) | quality/C06-selection-edit-2026-11-16 → quality/C03-C10-integration | merged 2026-11-16 |
| [#89](https://github.com/totoro0419/illustro/pull/89) | [C09] 定規・図形・グラデーション品質改善（統合待ち） | quality/C09-ruler-shape-gradient-2026-11-16 → quality/C03-C10-integration | merged 2026-11-16 |
| [#88](https://github.com/totoro0419/illustro/pull/88) | [C10 Vector] ベクター線編集・図形演算の品質改善（C10-001/002/005-008/013/015） | quality/C10-vector-2026-11-16 → quality/C03-C10-integration | merged 2026-11-16 |
| [#86](https://github.com/totoro0419/illustro/pull/86) | [C07] 変形・非破壊編集の安全性と操作改善（統合用） | quality/C07-transform-nondestructive-fixes → quality/C03-C10-integration | merged 2026-11-16 |
| [#84](https://github.com/totoro0419/illustro/pull/84) | [C10担当11] 文字・フォント品質改善（輪郭化の重複防止／フォント形式診断／プレビュー） | quality/C10-text-font-2026-11-16 → quality/C03-C10-integration | merged 2026-11-16 |
| [#83](https://github.com/totoro0419/illustro/pull/83) | [C04 色選択] 採色元の明確化・パレット更新軽量化・色覚表示の分離 | quality/C04-color-picker-fixes-2026-11-16 → quality/C03-C10-integration | merged 2026-11-16 |
| [#82](https://github.com/totoro0419/illustro/pull/82) | draft(C05): 参考資料の消失防止・保存復元・作品一括操作・採色改善 | quality/C05-reference-works-2026-11-16 → quality/C03-C10-integration | merged 2026-11-16 |
| [#81](https://github.com/totoro0419/illustro/pull/81) | [C08][Draft] 塗り結果・線画認識の正確性改善と回帰テスト | quality/C08-fill-line-regions-2026-11-16 → quality/C03-C10-integration | merged 2026-11-16 |
| [#80](https://github.com/totoro0419/illustro/pull/80) | [12・Draft] 共通描画のWorker再利用・画素コピー削減・仮表示更新軽量化 | quality/C03-C10-shared-rendering-12 → quality/C03-C10-integration | merged 2026-11-16 |
| [#77](https://github.com/totoro0419/illustro/pull/77) | fix(C05): 素材版管理・検索・素材パック復旧と一覧性能の改善 | quality/C05-assets-2026-11-16 → quality/C03-C10-integration | merged 2026-11-16 |
| [#76](https://github.com/totoro0419/illustro/pull/76) | fix(C03): transformed layer copy, history brush, save/recovery safety [C03-001–013] | quality/C03-layer-history-save-2026-11-16 → quality/C03-C10-integration | merged 2026-11-16 |
| [#75](https://github.com/totoro0419/illustro/pull/75) | [統合管理・Draft] C03〜C10品質改善12担当の受入と回帰検査（main非対象） | quality/C03-C10-integration → prototype/C03-C10-completion | open draft |
| [#73](https://github.com/totoro0419/illustro/pull/73) | docs: C03–C10品質調査129件を一元管理（記録のみ・修正なし） | docs/quality-audit-c03-c10-2026-11-16 → prototype/C03-C10-completion | open draft |
| [#72](https://github.com/totoro0419/illustro/pull/72) | chore: remove verified duplicate historical evidence | chore/cleanup-duplicate-evidence-2026-11-15 → prototype/C03 | merged 2026-11-15 |
| [#71](https://github.com/totoro0419/illustro/pull/71) | C01・C02 完了／製品オーナー受入済み（計35機能） | feature/c01-c02-completion-2026-11-12 → integration/production-prep-2026-10-05 | merged 2026-11-15 |
| [#70](https://github.com/totoro0419/illustro/pull/70) | docs(manager): C01/C02受入記録・35機能管理台帳・C03引継ぎ | management/c01-c17-transition-2026-11-12 → integration/production-prep-2026-10-05 | merged 2026-11-15 |
| [#69](https://github.com/totoro0419/illustro/pull/69) | Sync archived canonical design into M11 preparation branch | integration/production-prep-2026-10-05 → milestone/M11-layer-completion-2026-11-12 | merged 2026-11-12 |
| [#68](https://github.com/totoro0419/illustro/pull/68) | docs: アーカイブ版を正式設計へ移行・17チャンクに進捗を反映 | migration/archive-design-canonical-2026-11-12 → integration/production-prep-2026-10-05 | merged 2026-11-12 |
| [#67](https://github.com/totoro0419/illustro/pull/67) | M11 Layer completion — implementation preparation and canonical handoff | milestone/M11-layer-completion-2026-11-12 → integration/production-prep-2026-10-05 | open draft |
| [#66](https://github.com/totoro0419/illustro/pull/66) | Integration: accept M10 revival and preserve M01–M10 accepted stack | investigate/M10-static-input-loss-2026-10-26 → integration/production-prep-2026-10-05 | merged 2026-11-11 |
| [#65](https://github.com/totoro0419/illustro/pull/65) | M10: 旧Illustro開発再開・ブラシ詳細設定と線品質の検証継続 | revival/old-with-new-lessons-2026-11-10 → investigate/M10-static-input-loss-2026-10-26 | merged 2026-11-11 |
| [#64](https://github.com/totoro0419/illustro/pull/64) | M10: 仮線→本線の間に指入力が届かない原因を実機で記録 | investigate/M10-real-device-event-stall-2026-10-25 → fix/M10-live-touch-during-pending-2026-10-25 | open draft |
| [#63](https://github.com/totoro0419/illustro/pull/63) | M10: 仮線から本線確定までの指操作を受理し続ける修正 | fix/M10-live-touch-during-pending-2026-10-25 → fix/M10-yield-stroke-commit-input-2026-10-25 | open draft |
| [#62](https://github.com/totoro0419/illustro/pull/62) | [実機不合格・旧版起点・統合禁止] M10 4条件タッチ停止切り分け | experiment/M10-input-ablation-2026-10-25 → fix/M10-preview-black-rectangle-2026-10-24 | open draft |
| [#61](https://github.com/totoro0419/illustro/pull/61) | M10: 指の入力が線の確定まで止まる原因を実測調査 | investigate/M10-touch-main-thread-2026-10-25 → fix/M10-preview-black-rectangle-2026-10-24 | open draft |
| [#60](https://github.com/totoro0419/illustro/pull/60) | M10: 太い・長い線の正式登録計算を分割し、確定前の指入力を待たせない | fix/M10-yield-stroke-commit-input-2026-10-25 → fix/M10-touch-input-yield-display-work-2026-10-25 | open draft |
| [#59](https://github.com/totoro0419/illustro/pull/59) | M10: 線の確定前にタッチ数が止まる問題へ、画面反映の処理分割で対応 | fix/M10-touch-input-yield-display-work-2026-10-25 → fix/M10-touch-counter-isolated-frame-2026-10-25 | open draft |
| [#58](https://github.com/totoro0419/illustro/pull/58) | M10: GPU確定待ちでも指の数が変わる独立iframe判定面へ変更 | fix/M10-touch-counter-isolated-frame-2026-10-25 → qa/M10-direct-touch-capture-2026-10-25 | open draft |
| [#57](https://github.com/totoro0419/illustro/pull/57) | M10: 指の1本・2本を確実に数える独立タッチ判定面を追加 | qa/M10-direct-touch-capture-2026-10-25 → qa/M10-passive-touch-detection-only-2026-10-25 | open draft |
| [#56](https://github.com/totoro0419/illustro/pull/56) | M10: PR #49へ戻し、キャンバス無変更のタッチ判定のみ追加 | qa/M10-passive-touch-detection-only-2026-10-25 → fix/M10-preview-black-rectangle-2026-10-24 | open draft |
| [#55](https://github.com/totoro0419/illustro/pull/55) | M10: 正式反映前の2本指無反応と、指を置いた瞬間のキャンバスずれを修正 | fix/M10-touch-press-no-jump-2026-10-25 → fix/M10-touch-navigation-input-2026-10-25 | open draft |
| [#54](https://github.com/totoro0419/illustro/pull/54) | M10: 次の線は描けるのにキャンバス移動だけ効かない入力経路を修正・検証 | fix/M10-touch-navigation-input-2026-10-25 → feature/M10-standby-retained-picture-2026-10-25 | open draft |
| [#53](https://github.com/totoro0419/illustro/pull/53) | M10: 待機専用の保持画像と仮線用表示を実際に分離する | feature/M10-standby-retained-picture-2026-10-25 → feature/M10-explicit-standby-draw-navigate-2026-10-25 | open draft |
| [#52](https://github.com/totoro0419/illustro/pull/52) | M10: 待機・描画・キャンバス操作を排他的な3モードに分離 | feature/M10-explicit-standby-draw-navigate-2026-10-25 → fix/M10-gesture-gpu-preemption-2026-10-25 | open draft |
| [#51](https://github.com/totoro0419/illustro/pull/51) | M10: 正式描画のGPU処理が進行中でもキャンバス操作を優先する | fix/M10-gesture-gpu-preemption-2026-10-25 → fix/M10-pending-stroke-navigation-2026-10-24 | open draft |
| [#50](https://github.com/totoro0419/illustro/pull/50) | M10: 仮線・正式確定待ちでも2本指操作を優先する | fix/M10-pending-stroke-navigation-2026-10-24 → fix/M10-preview-black-rectangle-2026-10-24 | open draft |
| [#49](https://github.com/totoro0419/illustro/pull/49) | M10: 仮線の黒い長方形を防ぐ透明表示修正（実機確認待ち） | fix/M10-preview-black-rectangle-2026-10-24 → feature/M10-brush-settings-2026-10-22 | open draft |
| [#47](https://github.com/totoro0419/illustro/pull/47) | [実機不合格・操作性悪化] M10 キャンバス再構築（採用禁止・比較用） | rebuild/M10-independent-canvas-2026-10-24 → rebuild/M10-remove-presentation-only-2026-10-23 | closed draft |
| [#46](https://github.com/totoro0419/illustro/pull/46) | [再構築開始用・表示未実装] M10 旧表示の実行経路を切り離した土台 | rebuild/M10-remove-presentation-only-2026-10-23 → rebuild/M10-delete-legacy-navigation-2026-10-22 | open draft |
| [#45](https://github.com/totoro0419/illustro/pull/45) | [実験・未合格] M10 仮線表示と正式画像更新の待機分離／GPU負荷比較 | experiment/M10-zero-wait-isolation-2026-10-23 → rebuild/M10-zero-tick-v2-2026-10-22 | open draft |
| [#44](https://github.com/totoro0419/illustro/pull/44) | M10 ゼロティック操作の再構築 — 原因実測・表示の独立化（実機未確認） | rebuild/M10-zero-tick-v2-2026-10-22 → rebuild/M10-delete-legacy-navigation-2026-10-22 | open draft |
| [#43](https://github.com/totoro0419/illustro/pull/43) | M10: 描画待ちから独立したキャンバス表示とジェスチャー（検証中） | rebuild/M10-independent-canvas-2026-10-22 → rebuild/M10-delete-legacy-navigation-2026-10-22 | open draft |
| [#42](https://github.com/totoro0419/illustro/pull/42) | M10: 旧キャンバス操作・表示連携の撤去（削除フェーズ専用） | rebuild/M10-delete-legacy-navigation-2026-10-22 → feature/M10-brush-settings-2026-10-22 | open draft |
| [#41](https://github.com/totoro0419/illustro/pull/41) | M10: ブラシ詳細設定（自動検査済み・実機確認待ち） | feature/M10-brush-settings-2026-10-22 → rebuild/M10-presentation-correctness-2026-10-21 | open draft |
| [#40](https://github.com/totoro0419/illustro/pull/40) | M10: キャンバス操作を止めない表示の再設計・正確性の復旧 | rebuild/M10-presentation-correctness-2026-10-21 → snapshot/pre-drawing-worker-2026-10-20 | open draft |
| [#39](https://github.com/totoro0419/illustro/pull/39) | M10: 仮線・正式描画とキャンバス操作を分離 | milestone/M10-brush-quality → perf/my-works-open-thumbnails-2026-10-18 | open draft |
| [#38](https://github.com/totoro0419/illustro/pull/38) | perf: マイ作品の画像読み込み・プレビュー再試行を改善 | perf/my-works-open-thumbnails-2026-10-18 → fix/immediate-pending-undo-2026-10-18 | open |
| [#37](https://github.com/totoro0419/illustro/pull/37) | fix: 確定前Undoを正式登録から分離し、タップ時に線の表示を取り消す | fix/immediate-pending-undo-2026-10-18 → fix/pending-stroke-undo-2026-10-18 | open |
| [#36](https://github.com/totoro0419/illustro/pull/36) | fix: 長い線の確定前Undoで未実行のGPU描画を中止する | fix/pending-stroke-undo-2026-10-18 → perf/tile-history-2026-10-18 | open |
| [#35](https://github.com/totoro0419/illustro/pull/35) | perf: 128px共有画像とGPU・メモリ・OPFSによるUndo/Redo再設計 | perf/tile-history-2026-10-18 → fix/undo-repeat-2026-10-17 | open |
| [#34](https://github.com/totoro0419/illustro/pull/34) | 連続Undoの中間描画・キャッシュ不足時の合成待ちを削減 | fix/undo-repeat-2026-10-17 → fix/canvas-fade-layer-2026-10-17 | open |
| [#33](https://github.com/totoro0419/illustro/pull/33) | perf: faster canvas navigation, consistent taper and atomic layer handoff | fix/canvas-fade-layer-2026-10-17 → perf/stroke-handoff-latency-2026-10-17 | open draft |
| [#32](https://github.com/totoro0419/illustro/pull/32) | perf: prioritize next stroke across CPU previews and bounded GPU feedback | perf/stroke-handoff-latency-2026-10-17 → perf/stroke-overlay-2026-10-16 | open draft |
| [#31](https://github.com/totoro0419/illustro/pull/31) | perf: 一筆限定プレビューと全体表示画質の改善 | perf/stroke-overlay-2026-10-16 → perf/instant-canvas-2026-10-16 | open draft |
| [#30](https://github.com/totoro0419/illustro/pull/30) | perf: 表示面積に応じた独立低解像度プレビューを導入 | perf/instant-canvas-2026-10-16 → perf/thin-stroke-4000-2026-10-15 | open draft |
| [#29](https://github.com/totoro0419/illustro/pull/29) | perf: 4000px細線の画面更新とGPU一時画像の負担を減らす | perf/thin-stroke-4000-2026-10-15 → perf/mobile-4000-2026-10-15 | open draft |
| [#28](https://github.com/totoro0419/illustro/pull/28) | perf: 4000px描画の中間コピーと太い線の重複GPU処理を減らす | perf/mobile-4000-2026-10-15 → perf/undo-navigation-2026-10-15 | open draft |
| [#27](https://github.com/totoro0419/illustro/pull/27) | perf: Undo連打を取りこぼさず順序付きで反映し、履歴キャッシュとGPU待機を改善する | perf/undo-navigation-2026-10-15 → perf/stroke-handoff-2026-10-14 | open draft |
| [#26](https://github.com/totoro0419/illustro/pull/26) | perf: 大キャンバスの次の一筆をGPU確定待ちから分離する | perf/stroke-handoff-2026-10-14 → perf/canvas-presentation-2026-10-14 | open draft |
| [#25](https://github.com/totoro0419/illustro/pull/25) | perf: retain canvas artwork and align Orbit color input with the visible wheel | perf/canvas-presentation-2026-10-14 → milestone/M09-color-basics | open draft |
| [#24](https://github.com/totoro0419/illustro/pull/24) | perf: reuse existing canvas composite during pan / zoom / rotate | perf/view-transform-present-only-2026-10-13 → milestone/M09-color-basics | open draft |
| [#23](https://github.com/totoro0419/illustro/pull/23) | M09 Color基本機能 — Color Picker / Values / Eyedropper / Palette（検証中） | milestone/M09-color-basics → integration/production-prep-2026-10-05 | merged 2026-11-11 draft |
| [#22](https://github.com/totoro0419/illustro/pull/22) | Home: durable multi-work library, editing resume and standard M08 canvas viewport | feature/home-my-works-foundation-2026-10-12 → milestone/M08-canvas-operations-quality | open draft |
| [#21](https://github.com/totoro0419/illustro/pull/21) | M08: Canvas operations and high-DPI presentation (work in progress) | milestone/M08-canvas-operations-quality → integration/production-prep-2026-10-05 | merged 2026-10-12 |
| [#20](https://github.com/totoro0419/illustro/pull/20) | M07: 公式Auroraロゴを統合版にも反映 | milestone/M07-pc-tablet-ui-shell → integration/production-prep-2026-10-05 | merged 2026-10-11 |
| [#19](https://github.com/totoro0419/illustro/pull/19) | [M07] PC/Tablet Aurora UI — user review fixes and Box header interaction redesign | milestone/M07-pc-tablet-ui-shell → integration/production-prep-2026-10-05 | merged 2026-10-11 |
| [#18](https://github.com/totoro0419/illustro/pull/18) | M06 Basic Export — user accepted, verified PNG/JPEG/WebP | milestone/M06-basic-export → integration/production-prep-2026-10-05 | merged 2026-10-09 |
| [#17](https://github.com/totoro0419/illustro/pull/17) | M05: Save foundation | milestone/M05-save-foundation → integration/production-prep-2026-10-05 | merged 2026-10-09 |
| [#16](https://github.com/totoro0419/illustro/pull/16) | M04: Eraser formal integration | milestone/M04-eraser-integration → integration/production-prep-2026-10-05 | merged 2026-10-07 |
| [#15](https://github.com/totoro0419/illustro/pull/15) | M03: Document History Undo / Redo | milestone/M03-undo-redo → integration/production-prep-2026-10-05 | merged 2026-10-07 |
| [#14](https://github.com/totoro0419/illustro/pull/14) | M02: Layer追加・選択 | milestone/M02-layer-add-select → integration/production-prep-2026-10-05 | merged 2026-10-06 |
| [#13](https://github.com/totoro0419/illustro/pull/13) | M01: Commit completed strokes into the selected Raster Layer | milestone/M01-stroke-commit → integration/production-prep-2026-10-05 | merged 2026-10-05 |
| [#12](https://github.com/totoro0419/illustro/pull/12) | Prepare clean production baseline and frozen-brush editor skeleton | integration/production-prep-2026-10-05 → main | open draft |
| [#11](https://github.com/totoro0419/illustro/pull/11) | Integrate feature families 1–12 with canonical Illustro UI | design/feature-integration-2026-10-04 → design/ui-gate-e-2026-09-29 | open draft |
| [#10](https://github.com/totoro0419/illustro/pull/10) | Brush Foundation: shared brush contracts, deterministic replay and accepted tracking | brush/foundation-2026-10-03 → brush/realtime-redesign-2026-10-03 | open draft |
| [#9](https://github.com/totoro0419/illustro/pull/9) | Realtime brush candidate: preserve continuous feedback and gate invisible transitions | brush/realtime-redesign-2026-10-03 → brush/production-engine-2026-10-02 | open draft |
| [#8](https://github.com/totoro0419/illustro/pull/8) | Brush: separate latest-tip display from exact stroke commits | brush/production-engine-2026-10-02 → main | open draft |
| [#7](https://github.com/totoro0419/illustro/pull/7) | Raster線画の領域分けアルゴリズムと自由描画検査HTMLを追加 | codex/raster-region-lab-20261001 → main | open draft |
| [#6](https://github.com/totoro0419/illustro/pull/6) | UI Gate E: complete PC/tablet left and right UI design | design/ui-gate-e-2026-09-29 → design/completion-audit-2026-09-28 | open draft |
| [#5](https://github.com/totoro0419/illustro/pull/5) | Stroke connectivity: endpoint/interior resolver and quick human review | region/v3-evidence-redesign-2026-09-29 → validation/gate-bc-final-2026-09-29 | open draft |
| [#4](https://github.com/totoro0419/illustro/pull/4) | [OBSOLETE] Gate B/C final validation: device Brush harness and real-art Region corpus | validation/gate-bc-final-2026-09-29 → prototype/v2-brush-region-validation-2026-09-28 | closed |
| [#3](https://github.com/totoro0419/illustro/pull/3) | [OBSOLETE] V2 validation: Brush and Region reference benchmarks | prototype/v2-brush-region-validation-2026-09-28 → design/completion-audit-2026-09-28 | closed |
| [#2](https://github.com/totoro0419/illustro/pull/2) | [OBSOLETE] Architecture V2: complete pre-implementation design gates | design/completion-audit-2026-09-28 → main | closed |
| [#1](https://github.com/totoro0419/illustro/pull/1) | Core Vertical Slice 001: Document / Raster / History | core/vslice-001 → main | merged 2026-09-28 |
