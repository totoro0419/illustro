# Stage 7 — 再開時点の検証記録

2026-12-14 JST。アプリ本体の公開対象: `133d469e0e0b04f3e63ee067b519585017217870`。

## 確認済み

- PR #128 は第6段階 `1d874f8` から分岐。再開時の差分は37ファイル。
- `gh-pages` の `3f547efa9284f2f30a716e74782b92c10060cd66` に独立公開済み。直前の公開コミットとの差分51ファイルはすべて `action-workspace-stage7/` 配下。従来のプレビューに変更なし。
- 公開ブランチの release.json は対象ソース SHA と独立ストレージ名前空間 `illustro-action-workspace-stage7` を記録。
- Pages build and deployment: https://github.com/totoro0419/illustro/actions/runs/49261415610 — success。
- [独立公開先](https://totoro0419.github.io/illustro/action-workspace-stage7/)
- 既存 [history.jsonl](history.jsonl) の4000px・13レイヤー・3回測定中央値（ms）：レイヤー Undo 45.0→27.0、Redo 47.2→31.7、変形 Undo 1306.7→460.7、Redo 760.0→213.5。再測定は省略。

## 今回追加した検証

- CI: `.github/workflows/action-workspace-stage7-ci.yml`、コミット `e42139495697257b1e8e3b915aa7d27ce45d6305`。
- [実行 49264212302](https://github.com/totoro0419/illustro/actions/runs/49264212302)。型検査、コア・ブラシ・エディターの回帰テスト、公開版のSHA/名前空間/アセット確認、既存 flow.py・input.py・smoke.py による実操作検査を実施するよう設定。ログは Actions の成果物に保存する。
- この記録作成時点で実行中。成功・失敗は実行結果を参照し、未完了の検査は合格扱いしない。
- 本体コードと公開済みデータには今回変更を加えていない。元の実装結果を維持する。

## 未確認・完了条件

- 中断したWorkの未コミット作業領域はこの環境から読み取れない。元の個別修正指示全文も取得できていないため、全指示との完全な照合は未完了。
- 公開URLへの直接アクセスは現在の閲覧環境で失敗したため、上記CIの公開版検査を確認する。Pagesのデプロイ成功は確認済みだが、利用者端末での実操作確認とは区別する。
- CIの失敗があればログを元に原因を確定、必要な本体修正・再検証・独立再公開を行う。すべての必要条件が揃うまで第7段階を完了としない。
