# 仕様・設計判断索引

> 2026-12-17 時点の記録です。現在の開発本体は [main](../../README.md) です。検査と公開は [開発地図](../action-workspace/adaptive/development.md) を参照してください。

原則は [AGENTS.md](../../AGENTS.md) を正とする。ここでは既存詳細への参照と、旧新の境界を整理する。

## 正式仕様・理念
2026-11-12の [docs/DESIGN_AUTHORITY.md](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/DESIGN_AUTHORITY.md) は旧設計からアーカイブ版最終設計へ権威を移したと記録。移植したのは設計資料でありアーカイブのアプリコードではない。旧M01〜M10受入履歴・既存保存形式を守る。同文書内の「現在は第4段階」は当時の別工程。
- [製品理念（10-27のユーザー指示記録）](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/PRODUCT_VISION.md) / [開発順序（要求→軽量化→設計→実装）](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/DEVELOPMENT_PROCESS.md)
- [最終範囲](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/product-planning/FINAL_PRODUCT_SCOPE.json) / [製品仕様](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/product-planning/FINAL_PRODUCT_SPEC.md) / [機能台帳](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/product-planning/features.json) / [個別機能仕様](https://github.com/totoro0419/illustro/tree/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/product-planning/features) / [要求対応](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/product-planning/REQUIREMENT_TRACEABILITY.md)
- [画面・操作の全体構造](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/product-architecture/PRODUCT_ARCHITECTURE.md) / [機能間契約](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/detailed-design/SYSTEM_CONTRACTS.md) / [数値契約](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/detailed-design/NUMERIC_CONTRACTS_V1.json) / [最終設計監査](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/detailed-design/FINAL_DESIGN_AUDIT.md) / [旧ロードマップ](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/roadmap/C01_C17_ROADMAP.md)
- [旧正本・試作・履歴の索引](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/CANONICAL_INDEX.md)。main の PRODUCT_SPEC、FEATURE_SPEC、旧Architectureは歴史的実装検証資料として利用。

## 制作画面の変更・操作
**設計**（第1〜3段階の試作）: [操作と試作の入口](https://github.com/totoro0419/illustro/blob/b40c1021878ca5c8b52992b02e1d80bd6e432716/docs/action-workspace/README.md)、[入力優先・直接操作・例外](https://github.com/totoro0419/illustro/blob/b40c1021878ca5c8b52992b02e1d80bd6e432716/docs/action-workspace/interaction.md)、[37場面](https://github.com/totoro0419/illustro/blob/b40c1021878ca5c8b52992b02e1d80bd6e432716/docs/action-workspace/flows.md)、[247機能対応](https://github.com/totoro0419/illustro/blob/b40c1021878ca5c8b52992b02e1d80bd6e432716/docs/action-workspace/catalog.md)、[本体移行計画](https://github.com/totoro0419/illustro/blob/b40c1021878ca5c8b52992b02e1d80bd6e432716/docs/action-workspace/implementation.md)、[作品管理・保護・復元・出力](https://github.com/totoro0419/illustro/blob/b40c1021878ca5c8b52992b02e1d80bd6e432716/docs/action-workspace/stage3.md)。数値の試作用初期値を本体契約と混同しない。
- 工程を選ばず絵から操作する。一筆、塗った面、範囲、色列、線の軸、過去の版を次の操作へ渡す。描き手が指定した対象に適用可能な操作を出し、通常描画に確認や待ちを追加しない。
- 視点・試し紙・資料・過去比較は作品を変更しない。曖昧な対象や広い破壊的変更は必要な比較・確認を残す。入力の競合では最初に所有した操作を完了/中断まで維持。筆優先・取消・古い応答の失効を守る。
- タップ、横切り、囲いの塗りの解釈を区別し、塗りの面を選択・移動・影光へ継承。外部につながる面や隙間は事故防止を優先。第8段階の新しい処理は下記資料が優先。
- 保護済みは実際の書込完了後。古い保存応答で新しい編集を保護済みにしない。競合・容量不足・取消・再試行・退避を扱う。試作用JSONを本体 .illustro に置換しない。ダウンロードへの引渡しと保存完了を区別。

**設計と実装追跡**: [第5段階統合設計](https://github.com/totoro0419/illustro/blob/1a0d035e704fc8854df9bd8520bd3166f7f0f7fa/docs/action-workspace/stage5/README.md) / [本体計画](https://github.com/totoro0419/illustro/blob/1a0d035e704fc8854df9bd8520bd3166f7f0f7fa/docs/action-workspace/stage5/implementation.md) / [第6段階の能力台帳924件](https://github.com/totoro0419/illustro/blob/1d874f8ac96edabb06ff6c6b307e8f2890763107/docs/action-workspace/stage5/routes.csv) / [82問題と個別受入条件](https://github.com/totoro0419/illustro/blob/1d874f8ac96edabb06ff6c6b307e8f2890763107/docs/action-workspace/stage5/issues.csv)。247機能IDと924能力を混同しない。対象234・限定2・保留10・対象外1。922利用経路と承認済み廃止2。検索到達・計算一致・画面完遂・実機受入は別。
- **確定（承認記録あり）**: オービットを残し、クラシックと切替を廃止（第5段階、ID 117/119は第6段階で検索0件）。理由・詳細は第5段階の設計と台帳。無断で復活・他能力削除をしない。
- **実装・検証**: [第8段階 UI 7グループ・21項目と承認記録](https://github.com/totoro0419/illustro/blob/8f4b35d3e93ae2d7c34f4e3d64790ede87a67364/docs/action-workspace/stage8-ui/progress.md)。グループ1〜3の表はユーザー承認済み（9項目）、4以降は検証記録があっても承認とみなさない。詳細・最新差分は同資料末尾。
  - 上部常時1段、左バー常設、右下5枠（Undo、Redo、左右反転、上下反転、筆/消しゴムが初期。全枠変更可）。狭いスマホ下部2段。設定は共通ページに集約。強制レイヤー一覧と重複する調整・表示ボタンを廃止し入口を維持。
  - 固有数字キー、共通アイコン、詳細で右UI幅を増やさない。色・パレットの指追従、三点取っ手で持出・吸着・再接続（26px/44pxの実装記録）。通常パネルは縦一覧、レイヤー専用一覧は独立。
  - レイヤー行ドラッグ、名前編集は選択済みで、クリッピング関係、25合成見本。定規は6種・同時1個、調整点・吸着・旧形式読込。
  - 指描画設定と選択、5演算の仮表示、点線初期・外暗転、複製/貼付けから変形、最初の指で対象固定、別レイヤー選択中も一筆再編集。12-17版では選択解除/操作を維持し、選択・変形・一筆専用右画面。変形中は軽い仮表示、確定は元品質。実機未確認。

## 重要な採用・廃止判断
| 判断 | 理由・適用範囲・状態 |
|---|---|
| 正式設計の移行 | 上記 DESIGN_AUTHORITY。過去の設計は履歴。正常機能と互換性を保つ。 |
| 試作・性能・UI・エンジンの独立公開 | 既存公開版・端末保存領域を汚さず比較し、統合前に回帰を確認する。[#123](https://github.com/totoro0419/illustro/pull/123) [#124](https://github.com/totoro0419/illustro/pull/124) [#129](https://github.com/totoro0419/illustro/pull/129) [#130](https://github.com/totoro0419/illustro/pull/130) |
| 絵から操作するが自動で道具や描き先を変更しない | 直感性と意図しない編集の防止を両立。第2段階 interaction。 |
| 一律の追加確定や一律の省略は採らない | 通常描画の即時性と、広範囲・破壊的・複数解釈時の安全を両立。 |
| 線画の中心線だけの永続化を見送った | 消去後の実画素と相違。境界・領域番号を画像単位で再利用し旧作に追加データ不要。[第8段階エンジン記録](https://github.com/totoro0419/illustro/blob/8d58c4ffb858989b1d687d76508b5e963b556a55/docs/action-workspace/stage8-engine/progress.md) |
| 近似ぼかし・GPUへの一律移植・補間変更を見送った | 全画素一致と計測で有効な並列CPU経路を選択。[Unified Engine記録](https://github.com/totoro0419/illustro/blob/8ceb99c8ec9281df5fa7f35cb9bc88f2d1dbaa8a/docs/action-workspace/unified-engine/progress.md) |
| 自動保護の順序変更を見送った | 復旧への影響を避ける。保存形式・全体照合維持。同上。 |

過去に不採用だった方式の全リストやユーザーの元発言は未収集。新しい判断は元資料の追記またはADRで管理し、この索引に必要な参照だけを加える。
