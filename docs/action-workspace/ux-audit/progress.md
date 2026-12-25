# 操作体験監査の記録

2026-12-25 JST。調査専用 audit/ux-20261225。design/adaptive-workspace の a44d32e24a83b0efd0d090244ee81c6a1841298e から分岐。開始時に変更なし。[公開版](https://totoro0419.github.io/illustro/adaptive-workspace/) の release.json の sourceCommit と一致。保存領域 illustro-adaptive-workspace。対象のコード変更、公開、統合はしない。

## 着手時照合

main の AGENTS.md と handover の README・STATUS、対象の [直近の進捗](../adaptive/progress.md)、[従来の設計判断](../stage8-ui/progress.md)、features.csv・effects.csv、stage5 の経路表を参照。過去の件数・不具合判定は継承しない。公開条件は .github/workflows/adaptive-workspace.yml を確認。現行の phone 判定は幅679px以下または高さ500px以下（ui/adaptive.ts）。操作確認、一覧化、比較、設計、整合性検査は後続で記録。
