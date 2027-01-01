# 現在地と次の作業

## 2027-01-01 正式版の移行

- 開発本体と公開元は `main`。制作版 `design/adaptive-workspace` の [4ce89ae](https://github.com/totoro0419/illustro/commit/4ce89ae38ceb66f7b6c7e06ac99cf1399774dbbf) を採用。両方の履歴を保持し、旧 main の [5f82e68](https://github.com/totoro0419/illustro/commit/5f82e680a317a4ce23cd21ae191766b8f2ff68f8) は `archive/main-before-adaptive-20270101` に保管。
- [公開先](https://totoro0419.github.io/illustro/adaptive-workspace/) と作品の保存領域 `illustro-adaptive-workspace` は維持。旧検査・配布設定は `.github/archived-workflows/` に保管。
- [開発地図と現行検査](../action-workspace/adaptive/development.md) を参照。以下は移行前の履歴。

## 旧資料

調査日: 2026-12-17 JST。以下はドキュメント整備前のスナップショット。全枝は [BRANCHES.md](BRANCHES.md)。PRは状態と実際の祖先関係を分ける。

## 主要ブランチ
| ブランチ | 調査時HEAD | 状態 |
|---|---|---|
| main | bdc7135 | 初期設計/Core。最新アプリ未統合。今回の資料入口。 |
| implementation/r2-ui-overhaul | b6170f6 | [#122](https://github.com/totoro0419/illustro/pull/122) open。R2改善49件、個別受入残りあり。 |
| design/action-workspace-20261213 | b40c102 | [#123](https://github.com/totoro0419/illustro/pull/123) open。第1〜3段階の設計・試作。 |
| perf/r2-workspace-20261213 | dfbb1fe | [#124](https://github.com/totoro0419/illustro/pull/124) open。R2軽量化・第6段階基点。 |
| qa/action-workspace-capability-audit | a783d06 | [#125](https://github.com/totoro0419/illustro/pull/125) open。第4段階監査。 |
| design/action-workspace-stage5 | 1a0d035 | [#126](https://github.com/totoro0419/illustro/pull/126) open。第5段階設計。 |
| implementation/action-workspace-stage6 | 1d874f8 | [#127](https://github.com/totoro0419/illustro/pull/127) open。本体接続・検証記録。 |
| ui/action-workspace-user-refinement | 8ca2996 | 第6段階から1コミット、独立公開設定。第8段階UIの最新版ではない。 |
| fix/action-workspace-stage7 | e4bcc37 | [#128](https://github.com/totoro0419/illustro/pull/128) open。第8段階2系統の共通基点。 |
| fix/action-workspace-stage8-ui | 8f4b35d | UI7グループ実装・独立公開。実機と残承認、統合未実施。 |
| fix/action-workspace-stage8-engine | 8d58c4f | [#129](https://github.com/totoro0419/illustro/pull/129) open。Workエンジン、Unified起点。 |
| implementation/unified-engine | 8ceb99c | [#130](https://github.com/totoro0419/illustro/pull/130) open。後続高速化・独立公開。 |
| gh-pages | efb26d3 | 公開成果物。編集の起点にしない。 |

GitHub compareで、stage7→Unifiedは41 ahead/0 behind、stage7→UIは65/0。Unifiedをbase、UIをheadにすると65 ahead/41 behind、共通祖先は e4bcc375adb7e4cc87b8e2455f61ec333f8bc430。main→Unifiedは2676 ahead/0 behind（整備前）。すなわちUIとエンジンは相互未統合。PR #123〜130は取得時すべてopen・merged_at=null（UI枝自体はPR対応を別途台帳確認）。設計・監査枝が本体に全部mergeされているとはみなさない。

## 公開版と証拠
[検証・公開](VERIFICATION.md) の release.json 表を参照。PR本文の古いSHAより gh-pages の実態を優先し、検証対象・ソース・記録のみのHEADを分ける。
- 第6段階の旧Actions 49179547575は失敗（オフライン検査手順）。修正後の記録では102f406で検査・公開成功。第7段階は [Actions 49264212302](https://github.com/totoro0419/illustro/actions/runs/49264212302) 成功をAPIで確認。
- 第8段階UIは12-17の4c7f169で既存16条件のCI・独立公開成功（[Actions 49790454694](https://github.com/totoro0419/illustro/actions/runs/49790454694) の conclusion=success を取得）。関連189件・選択内描画などは進捗記録。グループ1〜3承認記録、それ以降は検証/実装状態。
- Unifiedの7e377febは [Actions 49720657088](https://github.com/totoro0419/illustro/actions/runs/49720657088) 成功をAPIで確認。測定の大半は別の比較SHAのため、全数値を最終版の実測と扱わない。

## 次に行うべき作業（提案、今回実施しない）
1. ユーザーに対象を確認し、第8段階UIとUnifiedの独立受入を行う。7グループの未承認項目、実ペン/タッチ・大きい作品の直接操作を優先する。
2. 統合を指示された場合のみ、両先端の共通祖先・変更ファイル・仕様・保存形式・テストを照合し、専用統合枝を用意。入力・選択/塗り・変形・履歴・表示・保存の競合を検証。UIの仕様を保ち、独立公開先を上書きしない。どちらかの枝を無条件に正本と決めない。
3. 性能の未達/保留（タップ遅延、長い線の確定、レイヤー表示、保存競合、効果設定100ms、変形60fps、端末GPU/メモリ）を再現・独立計測し、画素と回帰を確認。詳細は [docs/action-workspace/unified-engine/progress.md](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/action-workspace/unified-engine/progress.md)。
4. 924能力/82問題の個別残件・全出力・旧作品・長時間/低容量・実機受入を対象ごとに確認し、台帳を更新。検索結果だけで合格にしない。

## 情報不足と未確認事項
- 過去プロジェクト会話・Workの未コミット領域・元の第1〜8段階指示全文はこの環境で取得できず、チャットだけにある指示の網羅保証なし。今回の明示原則は AGENTS に保存。後から判明した指示は出所・日付・承認範囲を明記して追加する。
- Libraryで2026-10-26の Illustro_static_input_loss_report.md の索引断片を確認したが全文の独立照合は未実施。個人の資料全文を公開リポジトリへ転記していない。
- 全歴史コミットの内容、全ブランチの相互祖先関係、全PRコメント、全924能力の実装、全Actions成果物・公開URLの今回の実機/ブラウザ再実行は未監査。台帳はAPIの枝名/HEAD・PRメタデータであり、分類は探索用。古い試行の不採用理由すべては未確認。
- mainの過去説明、設計資料内の時点表現、PR本文の公開SHAと後続記録の差を残し、現在地は本資料で区別した。未解決の仕様衝突は対象・根拠を追記する。
- この作業は資料のみ。アプリ変更・統合・再公開・アプリ検査の新規実行は対象外。
