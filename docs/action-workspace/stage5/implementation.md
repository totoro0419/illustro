# 本体実装の開始点

本資料は[既存の接続設計](../implementation.md)の差分と実装順の確定版。型の詳細、各制作場面の入力、既存の履歴契約は同資料・[機能表](../features.csv)を参照。以下のソースの相対パスは apps/editor/src 基準。packages/ はリポジトリ直下。

## 0　性能改善を最初に固定する

1. 本体側の作業枝は [#124 の先頭](https://github.com/totoro0419/illustro/commit/dfbb1fe4603ba76c808471dd4c84dd090bb4f802) を起点にする。R2 b6170f6 との差分のうちアプリは7ファイル。先に新UIを main.ts に書いてから性能版を上書きしない。この設計枝からは stage5 と参照資料を使う。prototypes の描画、保存、DOM、試作用DB名を本体に移さない。
2. [既存の測定手順・生データ](https://github.com/totoro0419/illustro/tree/dfbb1fe4603ba76c808471dd4c84dd090bb4f802/scripts/r2-speed)を基準に、同じビルド・端末・作品条件で実装前後の差を見る。テストは使い捨てプロファイルと複製データに限定。旧UIでの成功を基準として記録する。
3. 新UIの入口は開発時の起動設定で切り替える。同じ文書に旧新2組の入力・保存・購読を同時に付けない。戻す場合は保護完了を待って旧画面を再起動する。書き込みに失敗したら編集中の画面と退避経路を維持する。

|#124 の実ファイル|維持する境界|再発を検知する条件|
|---|---|---|
|main.ts、ui/homeShell.ts|ホーム以外の不要な準備を抑止。寸法変更の110ms後に最終条件を準備し、条件不一致時は通常生成。作成時の筆同期の重複と見えない層のスクロール読取りを復活させない|createDocument の初期化、作品の紐付けと保存先準備が終わる前に描画可能と表示しない。再生時の筆同期は残す。openWork と openWorkFile も切替前の保護を待つ|
|persistence/workLibrary.ts、ui/homeShell.ts、ui/home.css|listWorks は64件ずつ読取。カードは先頭16件、以後64件単位。IDと版を照合、同じ一覧と画像の再取得を抑え、画面外を遅延|再訪・再読込を別測定。絞込変更と作品削除の直後に古い画像や追加行が混ざらない。画像失敗でも題名から開ける|
|persistence/coordinator.ts、persistence/persistence.worker.ts、persistence/chunkFingerprint.ts|初期化と保存先照会を並行化。既存の縮小画像を再使用。4 MiB領域は参照し、照合終了前に元バッファを変更・移譲しない|SHA-256、外部版検査、書込後の再読込を維持。古い完了通知で新しい編集を保存済みにしない。外部更新、書込拒否、閉じる直前のUndoでも元作品を失わない|

## 1　最初の実装単位

新設する場所は interaction/state.ts、interaction/route.ts、interaction/lastResult.ts、ui/actionBar.ts、ui/objectInspector.ts、ui/settingBindings.ts。以下の型は**追加契約**。既存の EditorController と同じ状態を別に保存しない。値の変更と命令の確定を分け、押し直しや非表示の旧ボタンへの疑似クリックを廃止する。

```ts
type Binding<T> = {
  id: string
  scope: 'device' | 'work' | 'brush' | 'session'
  read(): T
  reason(): string | null
  begin(): void
  preview(value: T): void
  commit(value: T): Promise<'applied' | 'unchanged' | 'stale'>
  cancel(): void
  subscribe(render: (value: T) => void): () => void
}
```

- state は設定元・現在の層・選択・入力中の所有者を読む。保存の正本は既存の文書、筆、色、端末設定。数値欄・取っ手・検索先は同一の Binding。内部値は元の単位・精度を維持し、表示丸め値を別の設定変更時に書き戻さない。0、無効、未指定、混在を区別。表示しない項目も元の値を保持。
- route は旧機能ID・操作名・入口・対象・必要条件を CommandDefinition に結び、availability と invokeCommandAsync を共有。例えば層の下部から合成と不透明度を扱う。機能IDで画面を開き、NDE-001 の CAP-0059 なら加算（発光）、LAY-002 の CAP-0803 なら不透明度欄に絞る。CAPは設計追跡用で既存の保存IDを変えない。GAP-009の廃止2項目は検索・復元から除外する。
- 一時操作を離す、pointercancel、フォーカス喪失、候補の中止では未確定分を破棄。作品ID・版・層IDと版・選択・寸法・参照元・候補番号を開始時、完了時、確定直前に照合。異なれば適用を止めて再指定へ。再試行は新しい番号。確定中の二重押下を無視し、成功通知後にだけ履歴・操作セットを更新。未変更なら履歴なし。
- 一筆の入力列は既存の brushSurface と brushInput に直接流し、パネルへの通知は表示フレーム単位にまとめる。パネルの交換時に購読・監視・ポインタ捕捉を解放。別の色面を取り付けても層の一覧と描画面を作り直さない。
- 最初の縦断確認は「新規 → 鉛筆 → オービットで色 → 一筆 → Undo/Redo → 保存・再開」。ここでUIの値・実際の画素・保存版の3点を照合してから次へ。

## 2　依存順と切替条件

[問題表](issues.csv)で各行の受入条件と個別の処理先を引く。番号はGAPの末尾。段内は同じ命令に接続できる部品から置換し、変えた経路だけ比較する。

|段・前提|担当番号|接続と完了条件|
|---|---|---|
|A　0の後に保護と入力|11・30・33〜37・45・46・50・75・76・78|ui/shell.ts と shellBehavior.ts に上の契約を実装。新規は resolveDocumentDimensions、開く時は main.ts の openWork / openWorkFile。履歴は createHistorySettings と historyNavigation.ts。文字変換、ボタン解除、拡大、端末差、破損作品を確認|
|B　Aの一筆と層|1〜7・9・10・40・41・51・52・57・63・77・79・81|selectPreset → applyBrushChange → rememberWorkBrush。色は ForegroundColor、層は pickLayerOnCanvas → changeLayer / changeLayerBatch / editLayerBlend。描画可能な対象を確定し、直前の一筆を strokeHandoff.ts と strokeCommit.ts の確定結果に結ぶ。通常一筆と分離のUndo、合成の画素検査を通す|
|C　Bの対象と選択|13〜16・25・43・48・49・54〜56・58・59・64・72・82|armFill の接触記録を FillCapture に渡し fill/run.ts と liveExactPreview.ts を利用。collectFillMask から選択・変形へ。selection/panel.ts と transform/sessionValidity.ts で無効化を統一。貼付・枠だけ移動・解釈変更・穴補修・反転を確認|
|D　BとCの確定契約|8・17〜24・38・39・44・47・60〜62・65・66・73・80|artwork/run.ts、wet/run.ts、effects/rasterPanel.ts を対象別に接続。openSharedBrushTestPad の同じ線を再利用。startHistoryBrush / applyHistoryBrush と履歴の部分取り出しを区別。書体・点・色点・定規を開き直して再編集し、マスク付き効果を確認|
|E　A〜Dの登録済み命令|12・26〜29・31・32・42・53・67〜71・74|作品一覧・書出し・素材・記録・配置の既存画面を同じ命令群から開く。旧設定、クイック6枠、履歴資産を復元。サイズ変更と集中解除で配置復帰。回帰条件を満たした経路から旧入口を外す|

### 保存と作品切替

- 作成は正の寸法、px整数、mmは換算後に丸め各辺1〜8192px、DPIは整数1〜2400。4000×4000を含めて検証。試作の総1250万画素・12層・層合計6400万画素を判定に使わない。確保不能なら現在版を維持し、画質を勝手に下げない。ファイル検証用の層数上限は動作保証枚数ではない。
- 自動保護は PersistenceState.protectionPending / protectedThrough、明示保存は saving / savedRevision、現在の編集は currentRevision と dirty、失敗は storageError を参照。保護とファイル保存は別の通知。前の保存の完了で現在の未保存印を消さない。切替は候補の適用・取消 → 保護と NavigationBarrier.waitUntilIdle() の両方 → 版と保存結果の再確認 → 次の作品を検証・初期化 → 表示交換。待機解除だけを成功扱いにしない。ExternalFileConflict は再上書きせず別名と退避へ。
- persistence/format.ts・portable.ts・editorState.ts と packages/core/src/persistence.ts の既存経路を通す。旧 .illustro を複製で開き、選択・保持履歴・Redo・名前付き時点・定規・作品色・埋込資料・リンク切れの警告・書体・効果原本を比較。制限は全保持／50／100／200／500／1000、名前付きは別。端末にしかない素材、筆、配置は端末設定として別に往復。旧版移行失敗で原本を更新しない。
- 色は color/panel.ts から classicPicker と方式選択の生成・参照・イベントを一緒に外す。installOrbitPicker に begin / onPreview / commit / cancel を接続し、非表示から復帰時に reflect と request、破棄時に destroy。既存の方式設定キーを無視し、パレットやプロファイルを消さない。筆の太さは ui/brushSizeControl.ts の sizeRange / syncBrushSize / sliderSize を使う。数値上限4096px、下限は各プリセットに従いGペンは0.75px。他の筆に一律の上限・下限を設けない。

## 3　差の出た処理に対する固定試験

- **GAP-077・081**　[第4段階の入力](https://github.com/totoro0419/illustro/blob/a783d06dd5a38827e64a72df26d022e037634280/docs/action-workspace/capability-audit/closing/compare.py)を再利用。packages/brush-rt/src/layer-blending.mjs の blendArtworkPixel をCPU基準、makeLayerBlendShader をGPU側の生成元とする。元RGBはアルファを掛ける前の値、入力不透明度は層・画素・マスクを各一回だけ反映。発光の色寄与と透明度計算を分け、合成後αは a + b(1−a)（aは手前、bは背面）。Canvasの lighter へ翻訳しない。5種×108のRGBAを表示前バッファ、プレビュー、書出しで照合。最大差63の例と通常12、乗算・スクリーン・オーバーレイ各8の差を残さない。その他20種もIDと透明端・色空間・選択保存を確認。ディザでは乱数種と座標を固定。
- **GAP-080**　main.ts の installRasterEffects に既存の capture(edit, explicitMasks) がある。source、mask、alphaLocked、steps、valid、apply を分割しない。選択全体のマスクと各段の固定範囲を二重に掛けず、effects/raster.worker.ts → applyRasterEffects の最終引数までロックを渡す。元の透明画素を保護し半透明部は元αを保持した状態で色を計算。後からαだけ戻さない。確定は同じ入力から一度だけ replaceLayerRaster。元版にアクセスできない、後から描いた場合は既存の再編集拒否理由を表示し、元版の取り出し・複製を案内。既存[独立比較](https://github.com/totoro0419/illustro/blob/a783d06dd5a38827e64a72df26d022e037634280/docs/action-workspace/capability-audit/remaining/effect-differential.py)の通常527条件（双方拒否4含む）とロック36条件。FX-119・120・126・128・129・130・132・133・134 は同じ画像で各々全成分を照合。
- **GAP-082**　selection/mask.ts の invertSelection が返す 255−α を変更しない。selection/panel.ts の publish に空を含む結果を送り、通常の投げ縄失敗と区別。boundsOfSelection が空なら選択表示を消す。R2の空マスクと明示解除の null は別に保ち、空のままの操作で全画面に誤適用しない。全選択→反転、部分・半透明、選択だけのUndo/Redo、解除後の再選択と再開を確認。試作は反転結果が空なら選択を解除する簡易表示まで。

## 4　実装の終了条件

同じPCで #124 と統合版を交互に測定する。512×384・一覧36件と2048×1536・一覧300件を最低3周、追加7層、一覧再訪、再読込、実作品を開く、手動保存の再読込照合までを分離。中央値と最遅値を記録。#124の同条件で大サイズの制作可能中央値1533ms、一覧再訪317ms、保存検証186ms。別端末の固定合格値にはしない。小サイズの描画可能時刻、再読込後の全カード、大サイズ保存の最遅値、100ms以内の初動は改善未確定。入力から初画素、実GPU準備、素材取得と実作品多数も別に測る。悪化なら該当経路の準備・配置・描画を分けて再測定し、継続する悪化を未解消のまま切り替えない。

既存ビルドに加え、段ごとに[機能表](../features.csv)の関連場面と問題表の受入条件を実行。最終段で筆圧・傾き・消しボタン、実指の二指割込、マウスとキー、読み上げ、拡大、長い翻訳、明暗、低容量、競合・再開を確認。単なるメニュー存在や試作成功を実装合格に換算しない。対象外・保留は既存台帳に従い、水彩と紙質は限定範囲を超えて保証しない。
