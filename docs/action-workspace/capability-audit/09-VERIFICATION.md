# 検証記録

- 2026-12-13、監査コミット `96c976b087df0470f08aedd34a54ed418eb2bc39`。
- [Actions run 49089329078](https://github.com/totoro0419/illustro/actions/runs/49089329078) success、job 151002017661。[4ログの証跡](https://github.com/totoro0419/illustro/actions/runs/49089329078/artifacts/16666106230)。
- 実ログ：`{"structural_checks":"passed","feature_ids":247,"capability_rows":834,"finding_rows":72,"source_files":52,"source_sites":567,"control_samples":1474,"semantic_parity":"not established","physical_input":"not exercised"}`。
- Chromium試作22検査群：明暗、試し描き、重なり、採色、グラデーション、変形、平行ガイド、隙間、Undo/Redo、描線分離、資料、選択、塗り、履歴、PNG、保存往復、キー、模擬タッチ/ペン、二指操作、14画面サイズ×4状態。
- 作品管理10検査群：検索・寸法、並行編集、ZIP出力、保存失敗と再試行、効果、JPEG・試作ファイル往復、前版と素材、二重操作と中断、別タブ競合、5サイズ表示。
- 最新台帳915件、74問題のID・相互参照・対象236IDは保存直前の独立集計で確認。上記runの件数と区別。試作コードは不変。新旧の全能力同等性・実機入力の証明ではない。

## 追加の独立効果比較

[Run 49091970613](https://github.com/totoro0419/illustro/actions/runs/49091970613): 36効果・通常条件527件（523画素一致、4同じ不正入力拒否）。別の不透明度ロック36条件で9効果に差。GAP-080として記録。先行562条件とは別試験。

## 最終ブラウザー実行
[Run 49093012636](https://github.com/totoro0419/illustro/actions/runs/49093012636) success、artifact 16667088094。{"blend":{"normal":{"cases":108,"exact":65,"max":12,"opaqueMax":2,"example":{"a":[0,0,0,0],"z":[40,220,120,64],"opacity":25,"old":[40,219,120,16],"trial":[32,207,112,16]}},"multiply":{"cases":108,"exact":53,"max":8,"opaqueMax":1,"example":{"a":[0,0,0,0],"z":[40,220,120,64],"opacity":25,"old":[40,219,120,16],"trial":[48,223,128,16]}},"screen":{"cases":108,"exact":75,"max":8,"opaqueMax":0,"example":{"a":[0,0,0,0],"z":[40,220,120,64],"opacity":25,"old":[40,219,120,16],"trial":[48,223,128,16]}},"overlay":{"cases":108,"exact":62,"max":8,"opaqueMax":1,"example":{"a":[0,0,0,0],"z":[40,220,120,64],"opacity":25,"old":[40,219,120,16],"trial":[48,223,128,16]}},"linear-dodge":{"cases":108,"exact":71,"max":63,"opaqueMax":1,"example":{"a":[220,140,80,128],"z":[20,100,180,255],"opacity":50,"old":[160,159,173,192],"trial":[120,120,130,255]}}},"catalog":{"total":247,"found":247,"jump":114,"mismatches":[]},"selection_all_invert":{"before_nonempty":true,"after_nonempty":true}}
