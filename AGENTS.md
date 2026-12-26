# Illustro 開発入口

- 現行の制作版は `design/adaptive-workspace`。[公開先](https://totoro0419.github.io/illustro/adaptive-workspace/) と保存領域 `illustro-adaptive-workspace` を維持。main は横断資料と旧開発の基点。無断統合や別の公開先への配布は禁止。
- 最初にブランチ・HEAD・未保存差分と最新の依頼を確認。目的別の入口と検査は [開発地図](docs/action-workspace/adaptive/development.md)。過去の progress は履歴。横断判断が必要なときは main の AGENTS.md と docs/handover/ を参照。
- 直感的な操作、応答の速さ、多機能性の順。作品保護を前提に、既存のID・筆圧・合成結果・保存形式・旧作復元・ジェスチャー・PWAを維持する。入力経路を画像完成や自動保存の待ち行列に直結しない。
- Node 24。初回は `npm ci --ignore-scripts --no-audit --no-fund`、軽量検査は `npm run adaptive:check`。公開用の build.sh はソースを書き換えるので使い捨て checkout だけで実行。テスト用作品は空のブラウザ環境に作る。
- 状態の持ち主と取消方法を先に確認。変更に対応する検査を選び、設計判断と残件は近くの資料に残す。変更、GitHub 保存、公開処理、実配信、実機確認を区別する。
