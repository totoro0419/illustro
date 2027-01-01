# Illustro 引き継ぎ基盤

## 2027-01-01 正式版の移行

- 開発本体と公開元は `main`。制作版 `design/adaptive-workspace` の [4ce89ae](https://github.com/totoro0419/illustro/commit/4ce89ae38ceb66f7b6c7e06ac99cf1399774dbbf) を採用。両方の履歴を保持し、旧 main の [5f82e68](https://github.com/totoro0419/illustro/commit/5f82e680a317a4ce23cd21ae191766b8f2ff68f8) は `archive/main-before-adaptive-20270101` に保管。
- [公開先](https://totoro0419.github.io/illustro/adaptive-workspace/) と作品の保存領域 `illustro-adaptive-workspace` は維持。旧検査・配布設定は `.github/archived-workflows/` に保管。
- [開発地図と現行検査](../action-workspace/adaptive/development.md) を参照。以下は移行前の履歴。

## 旧資料

2026-12-17 整備。最初の入口は main の [AGENTS.md](../../AGENTS.md)。ここは新しいAI・環境から必要な正本に到達するための索引で、既存の詳細仕様を置き換えない。

## 読む順序
1. [開発原則](../../AGENTS.md) — 必須の優先順位、禁止事項、変更管理。
2. [現在地・次の作業](STATUS.md) — ブランチ・PR・公開・未確認事項。
3. 作業対象に応じて必要なものだけ読む。
   - [仕様・設計判断](SPECIFICATIONS.md) — 製品理念、正式仕様、操作、廃止・変更理由。
   - [技術構成](ARCHITECTURE.md) — ソースの入口、描画、履歴、保存、高速化。
   - [第1〜8段階の経緯](HISTORY.md) — 2026年12月の制作画面再設計と本体接続。
   - [検証・ビルド・公開](VERIFICATION.md) — コマンド、検査範囲、独立公開。
   - [全ブランチ・PR台帳](BRANCHES.md) — 調査時点のスナップショット。履歴調査時のみ。
   
## 読み違いを防ぐ
- main は最新実装の統合先として確認されたものではない。main READMEの旧段階説明は歴史的記録。作業ブランチは STATUS から選ぶ。
- リンクは確認したコミットに固定する。最新作業時は対応ブランチの先端と最新資料を確認し、固定版との差分を読む。別ブランチの資料は GitHub リンクまたは git show <SHA>:<path> で参照可能。
- ラベル: **確定** = ユーザー指示または明示承認記録、**設計** = 正式設計・試作上の要件（本体未確認を含む）、**実装** = コード/コミットの記録、**検証** = 条件付き証拠、**保留** = 未確認・未実装・未承認。公開成功は正式統合や受入と同義ではない。
- 既存正本の権威は [docs/DESIGN_AUTHORITY.md](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/DESIGN_AUTHORITY.md) に記載。新しいユーザー指示と第8段階の変更を優先し、衝突は隠さない。

今回の根拠: 2026-12-17のユーザー依頼、GitHub APIで取得した枝・PR・コミット比較・tree・既存文書・Actions状態・gh-pages release.json。過去プロジェクト会話本文は取得できていない。Libraryの旧静的入力損失報告は資料一覧の照合補助に限った。詳細な未確認範囲は STATUS に記録する。
