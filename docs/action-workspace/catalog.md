# 制作目的から引く全機能の対応表

本体への組込先を決めるための設計表。左列の名称と対象区分は既存台帳を維持。右端から[場面別の使い方](flows.md)へ移動できる。中央に従来の明示経路も残す。実機で使えることを示す判定表ではない。設定、前提、結果、処理の接続先は [詳細CSV](features.csv) で ID を検索。

範囲内 234、限定 2、保留 10、対象外 1。保留は既存処理が存在する範囲だけ維持し、未提供の処理を表示しない。

## 作品・表示 〔CAN〕

接続を調べる主な実装　[documentSetup.ts](../../apps/editor/src/documentSetup.ts)、[canvasNavigation.ts](../../apps/editor/src/canvasNavigation.ts)、[canvasView.ts](../../apps/editor/src/canvasView.ts)、[cropRetention.ts](../../apps/editor/src/cropRetention.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| CAN-001 | 新規作品 | 作品名→新規→用紙を選び寸法を上書き→描き始める | [F01 絵を広げるか、紙を広げるか](flows.md#f01) |
| CAN-002 | 表示移動・拡縮・回転 | 表示倍率→手で移動／二指で拡縮・回転→角度欄で固定 | [F02 全体を見ながら細部を詰める](flows.md#f02) |
| CAN-003 | Fit・100%・表示反転 | 倍率を押して全体／長辺横の表示→等倍・上下左右反転 | [F02 全体を見ながら細部を詰める](flows.md#f02) |
| CAN-004 | 高倍率・ピクセル確認 | 表示→画素を確認→格子・実画素倍率を切り替える | [F02 全体を見ながら細部を詰める](flows.md#f02) |
| CAN-005 | トリミング・キャンバス拡張 | 作品名→紙の端を変える→四辺を引く→外側の扱いを確認 | [F01 絵を広げるか、紙を広げるか](flows.md#f01) |
| CAN-006 | 画像サイズ変更 | 作品名→絵ごと拡縮→比率と補間を見て適用 | [F01 絵を広げるか、紙を広げるか](flows.md#f01) |
| CAN-007 | 複数作品・文書切替 | 作品名→開いている作品→保護状態を見て移る | [F04 似た作品から続きを選ぶ](flows.md#f04) |
| CAN-008 | シームレス反復描画 | 表示→つながりを確認→隣の面にまたいで描く | [F03 模様の端を合わせる、画素を崩さない](flows.md#f03) |
| CAN-009 | 文書属性・テンプレート | 作品名→用紙情報→今の条件をひな型に保存 | [F01 絵を広げるか、紙を広げるか](flows.md#f01) |
| CAN-010 | キャンバス外の内容保持 | 紙の端を変える→外側を残す／残した縁を復元 | [F01 絵を広げるか、紙を広げるか](flows.md#f01) |

## 設定→入力 〔INP〕

接続を調べる主な実装　[brushInput.ts](../../apps/editor/src/brushInput.ts)、[brushSurface.ts](../../apps/editor/src/brushSurface.ts)、[ui/inputDeviceProfiles.ts](../../apps/editor/src/ui/inputDeviceProfiles.ts)、[stylusButtons.ts](../../apps/editor/src/stylusButtons.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| INP-001 | 入力役割の切替 | ペン・指・マウスの絵を押し描く手と動かす手を分ける | [F34 いつもの手で描く](flows.md#f34) |
| INP-002 | 筆圧・傾き・方位・回転 | 実際に一本引いて、届いた筆圧・傾き・方位・回転を確認 | [F06 線の入りや抜きが思うようにならない](flows.md#f06) |
| INP-003 | ペンボタン・後端消しゴム | 押したボタンに一時消去や採色を割り当てて試す | [F05 線の太さと筆を決める](flows.md#f05) |
| INP-004 | 手のひら・誤接触対策 | 手を置いた状態で指の描画だけを止める | [F34 いつもの手で描く](flows.md#f34) |
| INP-005 | 割込み・接続喪失 | 割込通知→最後に確定した線を表示→復帰後に描き直す | [F34 いつもの手で描く](flows.md#f34) |
| INP-006 | カーソル・接地点表示 | 筆先→輪郭・中心・接地点を実寸の線で比べる | [F06 線の入りや抜きが思うようにならない](flows.md#f06) |
| INP-007 | 高頻度入力の忠実性 | 診断→取れた点と筆跡を重ね、欠落と補正を区別 | [F06 線の入りや抜きが思うようにならない](flows.md#f06) |
| INP-008 | キーボードとIMEの調停 | 文字入力中はキーを文字へ、変換終了後に操作へ返す | [F10 絵の中に文字を置く](flows.md#f10) |

## 描く・消す 〔BRU〕

接続を調べる主な実装　[brushSurface.ts](../../apps/editor/src/brushSurface.ts)、[brushCatalog.ts](../../apps/editor/src/brushCatalog.ts)、[brushAdvancedEditor.ts](../../apps/editor/src/brushAdvancedEditor.ts)、[brushDynamicsEditor.ts](../../apps/editor/src/brushDynamicsEditor.ts)、[strokeCommit.ts](../../apps/editor/src/strokeCommit.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| BRU-001 | 基本ブラシと消しゴム | 描く／消す→筆跡を選び引く。消し側の独立設定も記憶 | [F05 線の太さと筆を決める](flows.md#f05) |
| BRU-002 | サイズ・不透明度・流量 | 下帯で太さと濃さを引く→数値を押して直接入力。流量も固定可 | [F05 線の太さと筆を決める](flows.md#f05) |
| BRU-003 | 筆圧・速度・位置補正 | 試線に沿って補正前後を比較し、筆圧・速度応答を調整 | [F06 線の入りや抜きが思うようにならない](flows.md#f06) |
| BRU-004 | プリセット検索・履歴・お気に入り | 筆跡→検索・直近・星から選び同じ位置の試線で比べる | [F05 線の太さと筆を決める](flows.md#f05) |
| BRU-005 | ブラシ編集・試し描き | 試し紙に描く→調整→元に戻すか別の筆として残す | [F05 線の太さと筆を決める](flows.md#f05) |
| BRU-006 | 入力からの変調 | 太さ等の出力を押す→入力を足し曲線と上下限を動かす | [F06 線の入りや抜きが思うようにならない](flows.md#f06) |
| BRU-007 | テクスチャ・紙質ブラシ | 筆跡→先端と紙を重ね、素材をその枠へ渡す | [F07 にじみと紙目を合わせる](flows.md#f07) |
| BRU-008 | 強制入り抜き | 試線の両端を引いて入り抜きの長さと最低幅を指定 | [F06 線の入りや抜きが思うようにならない](flows.md#f06) |
| BRU-009 | 連続描画・重ね塗り・合成 | 筆跡→重なる部分を拡大し、間隔・流量・合成を比較 | [F07 にじみと紙目を合わせる](flows.md#f07) |
| BRU-010 | 定規・選択との併用 | 定規や範囲を置いたまま引く→帯で拘束を個別解除 | [F08 同じ傾き、中心、奥行きを使う](flows.md#f08) |
| BRU-011 | ブラシ版と結果の再現 | 筆跡の版→保存済みと編集状態を比較し版を複製・復元 | [F05 線の太さと筆を決める](flows.md#f05) |
| BRU-012 | 一時消しゴム・前ツール復帰 | 消すを保持する間だけ消去→離すと元の筆・太さへ | [F05 線の太さと筆を決める](flows.md#f05) |

## 描く→絵の具 〔WET〕

接続を調べる主な実装　[wet/panel.ts](../../apps/editor/src/wet/panel.ts)、[wet/paint.ts](../../apps/editor/src/wet/paint.ts)、[wet/run.ts](../../apps/editor/src/wet/run.ts)、[wet/pad.ts](../../apps/editor/src/wet/pad.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| WET-001 | ぼかし・引きずり・混色 | 筆の作用をぼかす・引く・混ぜるにして境界をなでる | [F07 にじみと紙目を合わせる](flows.md#f07) |
| WET-002 | 水彩・顔料・にじみ | 〔限定〕水彩風を選び試し紙で水量・顔料・にじみを比較 | [F07 にじみと紙目を合わせる](flows.md#f07) |
| WET-003 | 濡れの可視化・加水・乾燥 | 〔保留〕濡れの表示面で加水・乾燥を選ぶ | [F07 にじみと紙目を合わせる](flows.md#f07) |
| WET-004 | 拡散の停止・再開 | 〔保留〕拡散の進行表示を止める／再開する | [F07 にじみと紙目を合わせる](flows.md#f07) |
| WET-005 | 紙・吸収・質感編集 | 〔限定〕紙見本を替え、目の大きさと吸収を動かす | [F07 にじみと紙目を合わせる](flows.md#f07) |
| WET-006 | 混色・試し描きパッド | 試し紙で混ぜた色を取り、そのまま作品に戻す | [F07 にじみと紙目を合わせる](flows.md#f07) |
| WET-007 | 厚塗り・油彩・乾式媒体 | 厚塗り風・パステル風の試線を選び盛り上がりを動かす | [F07 にじみと紙目を合わせる](flows.md#f07) |

## 色・校正 〔COL〕

接続を調べる主な実装　[color/panel.ts](../../apps/editor/src/color/panel.ts)、[color/eyedropperSettings.ts](../../apps/editor/src/color/eyedropperSettings.ts)、[color/gamutPicker.ts](../../apps/editor/src/color/gamutPicker.ts)、[color/harmony.ts](../../apps/editor/src/color/harmony.ts)、[export/icc.ts](../../apps/editor/src/export/icc.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| COL-001 | 色相環・HSV・RGB・HSL | 色面を指す→色値を押しHSV・RGB・HSLで追い込む | [F11 絵や資料の色の並びを使う](flows.md#f11) |
| COL-002 | 色履歴・前色・背景色 | 色見本の前色と入替／履歴から拾い背景色に渡す | [F11 絵や資料の色の並びを使う](flows.md#f11) |
| COL-003 | 作品・資料スポイト | 採色を押して絵か資料に触れる→元の動作へ。径と参照先を指定 | [F11 絵や資料の色の並びを使う](flows.md#f11) |
| COL-004 | パレット編集・交換 | 色を作品パレットへ追加し並べ替え、組ごと交換 | [F11 絵や資料の色の並びを使う](flows.md#f11) |
| COL-005 | 調和・明度・色覚支援 | 選択色の隣に調和色を出す→白黒・色の見え方で比較 | [F11 絵や資料の色の並びを使う](flows.md#f11) |
| COL-006 | ICC保持・色変換 | 作品名→色の扱い→プロファイルの維持・変換を選ぶ | [F15 画面で見ている色を出力先で確かめる](flows.md#f15) |
| COL-007 | 広色域・高精度・HDR | 表示→色の確認→入力精度と表示先の対応範囲を確認 | [F15 画面で見ている色を出力先で確かめる](flows.md#f15) |
| COL-008 | Soft Proof・色域警告 | 書き出す→仕上がり確認→出力先と色域外の箇所を重ねる | [F15 画面で見ている色を出力先で確かめる](flows.md#f15) |
| COL-009 | 色温度・全体色調 | 整える→色温度→中立にしたい部分を見ながら調整 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| COL-010 | CMYK編集と出力 | 〔保留〕印刷色の作業空間を選ぶ。既存の出力変換と別に扱う | [F15 画面で見ている色を出力先で確かめる](flows.md#f15) |
| COL-011 | 知覚的な色選択・色域マスク | 色面→明るさを保って色を動かす→使える色域だけ囲む | [F11 絵や資料の色の並びを使う](flows.md#f11) |

## 塗る 〔FIL〕

接続を調べる主な実装　[fill/panel.ts](../../apps/editor/src/fill/panel.ts)、[fill/run.ts](../../apps/editor/src/fill/run.ts)、[fill/pixels.ts](../../apps/editor/src/fill/pixels.ts)、[fill/liveRegionPreview.ts](../../apps/editor/src/fill/liveRegionPreview.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| FIL-001 | 通常塗りつぶし | 面をタップ→安全な一面は離した時に確定 | [F12 空いた面をまとめて埋める](flows.md#f12) |
| FIL-002 | 隙間補完・塗り残し修正 | 漏れた縁を指す→隙間と拡張幅を変え拡大比較 | [F13 塗り漏れの原因をその場で直す](flows.md#f13) |
| FIL-003 | 参照元・塗り先の明示 | 帯の「見る絵→塗る層」を押し参照・除外・出力先を固定 | [F12 空いた面をまとめて埋める](flows.md#f12) |
| FIL-004 | 連続・ドラッグ塗り | 面を横切る→通過面だけを列挙し外側を外して一括 | [F12 空いた面をまとめて埋める](flows.md#f12) |
| FIL-005 | 囲って塗る・消す | 終点を始点に戻す→囲み全体か閉じた面、消去を選び適用 | [F12 空いた面をまとめて埋める](flows.md#f12) |
| FIL-006 | なぞって領域指定 | なぞり幅を変えて線で横切った領域だけを指定 | [F12 空いた面をまとめて埋める](flows.md#f12) |
| FIL-007 | 線画領域基準の塗り・再配色 | 保存した線画領域に色を置く→同じ面を押して再配色 | [F13 塗り漏れの原因をその場で直す](flows.md#f13) |
| FIL-008 | 色指示による面の補助 | 面に短い色指示を置く→点を動かす／透明を指示→候補確認 | [F13 塗り漏れの原因をその場で直す](flows.md#f13) |
| FIL-009 | 塗り結果のその場修正 | 直後の「色を直す」→対象面を足す・外す、条件を変更 | [F12 空いた面をまとめて埋める](flows.md#f12) |
| FIL-010 | 透明塗り・下地・自動彩色レイヤー | 塗る先→透明のみ・特定の元色、下地・色別の新規層を選ぶ | [F12 空いた面をまとめて埋める](flows.md#f12) |

## 塗る→境界を直す 〔LIN〕

接続を調べる主な実装　[fill/panel.ts](../../apps/editor/src/fill/panel.ts)、[fill/incrementalBoundary.ts](../../apps/editor/src/fill/incrementalBoundary.ts)、[fill/detailPreview.ts](../../apps/editor/src/fill/detailPreview.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| LIN-001 | ラスター線画から領域用レイヤー生成 | 線の層を参照に指定→境界を解析し作品に保存 | [F13 塗り漏れの原因をその場で直す](flows.md#f13) |
| LIN-002 | 境界・接続・閉領域・穴の表示 | 線・壁・外側・穴の表示を同じ倍率で見比べる | [F13 塗り漏れの原因をその場で直す](flows.md#f13) |
| LIN-003 | 手動の接続・分割・統合 | 隙間を線で渡す／壁を切る→隣の面を結合・分割 | [F13 塗り漏れの原因をその場で直す](flows.md#f13) |
| LIN-004 | 塗り・選択の共通参照 | 解析面を触れ、色を入れるか範囲として渡す | [F13 塗り漏れの原因をその場で直す](flows.md#f13) |
| LIN-005 | 元線画変更後の比較更新 | 参照変更の印から新旧を比較→手修正を残して再解析 | [F13 塗り漏れの原因をその場で直す](flows.md#f13) |
| LIN-006 | 隙間候補・毛先・顎の補助 | 途切れを押し拡大窓で補完を採用・除外 | [F13 塗り漏れの原因をその場で直す](flows.md#f13) |
| LIN-007 | 未解決・低信頼・無効の扱い | 未解決の印を順にたどり、曖昧な場所を保留して再計算 | [F13 塗り漏れの原因をその場で直す](flows.md#f13) |
| LIN-008 | ベクター線画の領域利用 | 参照にベクターの経路または描かれた見た目を選ぶ | [F13 塗り漏れの原因をその場で直す](flows.md#f13) |

## レイヤー 〔LAY〕

接続を調べる主な実装　[main.ts](../../apps/editor/src/main.ts)、[ui/layerReorder.ts](../../apps/editor/src/ui/layerReorder.ts)、[layerMaskEditing.ts](../../apps/editor/src/layerMaskEditing.ts)、[ui/layerBlendDialog.ts](../../apps/editor/src/ui/layerBlendDialog.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| LAY-001 | 追加・選択・描画対象固定 | 行を選ぶ／その上に追加→描き先名で固定 | [F16 重なったところの下だけ変える](flows.md#f16) |
| LAY-002 | 表示・不透明度・合成 | 目で表示、濃さを引き、合成を絵で比較 | [F17 服にだけ影や光を加える](flows.md#f17) |
| LAY-003 | グループ・並替・複数選択 | 行をまとめて選ぶ→束にする。挿入線へ移すか上下キー | [F18 構図の別案を壊さず比べる](flows.md#f18) |
| LAY-004 | クリッピング・不透明度ロック | 行の重なり印から下の形に収める／透明を保護 | [F17 服にだけ影や光を加える](flows.md#f17) |
| LAY-005 | ピクセル・ベクターマスク | 絵とマスクの縮小画を選び分け、結合・反転・形の編集 | [F17 服にだけ影や光を加える](flows.md#f17) |
| LAY-006 | 複製・結合・統合コピー | 行→複製／指定層を結合／見える絵だけコピー | [F18 構図の別案を壊さず比べる](flows.md#f18) |
| LAY-007 | 名前・タグ・検索・フィルター | 名前を押して変更、タグを付け絞り込む | [F18 構図の別案を壊さず比べる](flows.md#f18) |
| LAY-008 | 位置・内容・全体ロック | 行の鍵→位置・絵・全体を選ぶ | [F16 重なったところの下だけ変える](flows.md#f16) |
| LAY-009 | Solo・一時表示検査 | 目を保持または行→単独確認→元の表示組を復元 | [F18 構図の別案を壊さず比べる](flows.md#f18) |
| LAY-010 | キャンバスから層選択 | 描き先名→絵を指す→重なり候補から選び戻る | [F16 重なったところの下だけ変える](flows.md#f16) |
| LAY-011 | レイヤーカンプ | 表示案を保存→表示・濃さ・合成の取込範囲を選び比較 | [F18 構図の別案を壊さず比べる](flows.md#f18) |
| LAY-012 | 空・非描画対象での開始 | 空の層や非描画層を押す→上に描ける層を作る | [F16 重なったところの下だけ変える](flows.md#f16) |

## 囲む 〔SEL〕

接続を調べる主な実装　[selection/panel.ts](../../apps/editor/src/selection/panel.ts)、[selection/mask.ts](../../apps/editor/src/selection/mask.ts)、[selection/autoSelect.ts](../../apps/editor/src/selection/autoSelect.ts)、[selection/magnetic.ts](../../apps/editor/src/selection/magnetic.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| SEL-001 | 矩形・楕円・投げ縄・多角形 | 自由に囲む／形を選ぶ→四角・楕円・点列・数値で確定 | [F19 この辺だけを選び直す](flows.md#f19) |
| SEL-002 | 色域・明度・自動選択 | 面や色を指す→明度・許容幅・参照を調整 | [F19 この辺だけを選び直す](flows.md#f19) |
| SEL-003 | 拡張・縮小・ぼかし・境界 | 縁を引いて広げる／ぼかす。筆で追加・除去 | [F19 この辺だけを選び直す](flows.md#f19) |
| SEL-004 | 全選択・解除・再選択・反転 | 範囲帯から全体・解除・再選択・反転 | [F19 この辺だけを選び直す](flows.md#f19) |
| SEL-005 | 線画領域・層内容から選択 | 塗った面・線画領域・レイヤーの絵から範囲にする | [F16 重なったところの下だけ変える](flows.md#f16) |
| SEL-006 | 保存選択・選択マスク | 範囲を名前で保存、読み戻すかマスクへ渡す | [F19 この辺だけを選び直す](flows.md#f19) |
| SEL-007 | 境界移動と内容移動 | 枠を動かすか絵ごと動かすかを帯で明示して引く | [F20 向き、大きさ、形を合わせる](flows.md#f20) |
| SEL-008 | 選択の表示・抑制 | 点線のみ隠す→帯の範囲印から再表示 | [F19 この辺だけを選び直す](flows.md#f19) |

## 囲む→動かす 〔TRN〕

接続を調べる主な実装　[transform/panel.ts](../../apps/editor/src/transform/panel.ts)、[transform/run.ts](../../apps/editor/src/transform/run.ts)、[transform/sessionValidity.ts](../../apps/editor/src/transform/sessionValidity.ts)、[transform/layoutPanel.ts](../../apps/editor/src/transform/layoutPanel.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| TRN-001 | 移動・拡縮・回転・反転 | 内側を引く、角で拡縮、外周で回す。反転と数値は帯 | [F20 向き、大きさ、形を合わせる](flows.md#f20) |
| TRN-002 | 自由・パース・傾斜 | 四隅を独立に動かし遠近・傾斜を指定 | [F20 向き、大きさ、形を合わせる](flows.md#f20) |
| TRN-003 | メッシュ・ケージ・ワープ | 網や囲いを置く→動かさない点を留めて引く | [F20 向き、大きさ、形を合わせる](flows.md#f20) |
| TRN-004 | ゆがみ・液状化 | ゆがみ筆を選び半径と作用を変えて押す | [F20 向き、大きさ、形を合わせる](flows.md#f20) |
| TRN-005 | スナップ・整列・分布 | 複数対象を選ぶ→整列の基準に触れて間隔をそろえる | [F20 向き、大きさ、形を合わせる](flows.md#f20) |
| TRN-006 | 補間・連続調整 | 拡大窓で補間を比べ、連続調整後に一度だけ再計算 | [F20 向き、大きさ、形を合わせる](flows.md#f20) |
| TRN-007 | セッション内Undoと全体Undo | 枠の「一手戻る」で候補を戻し、適用後は作品履歴へ | [F20 向き、大きさ、形を合わせる](flows.md#f20) |
| TRN-008 | 非破壊変形と描画 | 変形を残す→原画と処理後を比べて描画位置を選ぶ | [F20 向き、大きさ、形を合わせる](flows.md#f20) |

## 形を作る 〔VEC〕

接続を調べる主な実装　[artwork/vectorPanel.ts](../../apps/editor/src/artwork/vectorPanel.ts)、[artwork/textPanel.ts](../../apps/editor/src/artwork/textPanel.ts)、[artwork/fonts.ts](../../apps/editor/src/artwork/fonts.ts)、[artwork/pathOperations.ts](../../apps/editor/src/artwork/pathOperations.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| VEC-001 | 自由描線・パス・図形 | 線を引くか始終点を指定→点を残す形として作る | [F09 描いた輪郭をあとから直す](flows.md#f09) |
| VEC-002 | オブジェクト・点・ハンドル編集 | 形に触れ点・方向線をつかむ／値を入力 | [F09 描いた輪郭をあとから直す](flows.md#f09) |
| VEC-003 | 線幅・筆風・ベクター消去 | 線をなぞり幅と筆を変更、交点まで消す | [F09 描いた輪郭をあとから直す](flows.md#f09) |
| VEC-004 | 簡略化・平滑化・ブーリアン | 形を複数選び結合結果を比較、点を整理する | [F09 描いた輪郭をあとから直す](flows.md#f09) |
| VEC-005 | 文字・縦横書き・IME | 文字を置き本文を編集→部分選択で書式・縦横を指定 | [F10 絵の中に文字を置く](flows.md#f10) |
| VEC-006 | フォント取込・不足解決 | 不足マークからフォントを読み込むか置換見本を選ぶ | [F10 絵の中に文字を置く](flows.md#f10) |
| VEC-007 | 文字のパス化・Raster化 | 文字を複製し線や画素に変換、再編集可否を表示 | [F10 絵の中に文字を置く](flows.md#f10) |
| VEC-008 | パス上文字・高度組版 | 〔保留〕文字を経路に載せて組み方向を指定 | [F10 絵の中に文字を置く](flows.md#f10) |

## 描く→定規 〔GUI〕

接続を調べる主な実装　[artwork/ruler.ts](../../apps/editor/src/artwork/ruler.ts)、[artwork/symmetryPanel.ts](../../apps/editor/src/artwork/symmetryPanel.ts)、[artwork/strokeCorrection.ts](../../apps/editor/src/artwork/strokeCorrection.ts)、[artwork/presets.ts](../../apps/editor/src/artwork/presets.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| GUI-001 | 直線・平行・円・楕円定規 | 絵の上で軸と半径を置き直線・平行・円・楕円を切替 | [F08 同じ傾き、中心、奥行きを使う](flows.md#f08) |
| GUI-002 | 2D・等角・透視ガイド | 消失点・格子の間隔を絵の上で合わせる | [F08 同じ傾き、中心、奥行きを使う](flows.md#f08) |
| GUI-003 | 対称・放射・万華鏡 | 軸を引き写し先と本数を確認して描く | [F08 同じ傾き、中心、奥行きを使う](flows.md#f08) |
| GUI-004 | 図形・ベジェ・折線 | 形を作る→始終点、折点、曲線の方向線を置く | [F09 描いた輪郭をあとから直す](flows.md#f09) |
| GUI-005 | 描いた後の形状補正 | 直前の一筆→補正量を変え、元線と比較して残す | [F08 同じ傾き、中心、奥行きを使う](flows.md#f08) |
| GUI-006 | 吸着表示・一時解除・範囲 | 吸着中の線を強調→帯から一時解除・距離を変更 | [F08 同じ傾き、中心、奥行きを使う](flows.md#f08) |
| GUI-007 | ガイド・図形プリセット | 今の軸と形を見本に登録、別の絵で呼び出す | [F08 同じ傾き、中心、奥行きを使う](flows.md#f08) |

## 塗る→色の流れ 〔GRA〕

接続を調べる主な実装　[artwork/shapeGradient.ts](../../apps/editor/src/artwork/shapeGradient.ts)、[artwork/gradientMap.ts](../../apps/editor/src/artwork/gradientMap.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| GRA-001 | 線形・放射・反射・角度 | 始点から引いて向きと長さ、放射などの広がりを選ぶ | [F14 形に沿って色を流す](flows.md#f14) |
| GRA-002 | 停止点・透明度・中間点 | 線上に色を置き、点と中間点を動かし透明度を変える | [F14 形に沿って色を流す](flows.md#f14) |
| GRA-003 | 再編集・マスク・形状追従 | 形や範囲に沿わせ、あとから線を押して開き直す | [F14 形に沿って色を流す](flows.md#f14) |
| GRA-004 | グラデーションマップ・階調 | 整える→階調の各点に色を割当て白黒で比較 | [F14 形に沿って色を流す](flows.md#f14) |

## 整える 〔FX〕

接続を調べる主な実装　[effects/rasterPanel.ts](../../apps/editor/src/effects/rasterPanel.ts)、[effects/adjustmentPanel.ts](../../apps/editor/src/effects/adjustmentPanel.ts)、[effects/rasterSettings.ts](../../apps/editor/src/effects/rasterSettings.ts)、[effects/rasterFilters.ts](../../apps/editor/src/effects/rasterFilters.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| FX-001 | 色調整レイヤー | 調整を上に重ねる→対象とマスクを指定 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-002 | 高度色調整 | 色の各成分をグラフの点で調整 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-003 | ぼかし | 焦点の外や筆で示した境界をぼかす | [F24 視線を誘導する](flows.md#f24) |
| FX-004 | 鮮鋭化・ノイズ・掃除 | 拡大窓で細部と粒を見て鮮明さ・ノイズを調整 | [F25 小さな汚れや質感を直す](flows.md#f25) |
| FX-005 | 変位・オフセット・モザイク | 絵の上でずれの向きや区画幅を指定 | [F26 模様の大きさやずれを合わせる](flows.md#f26) |
| FX-006 | 網点・線画抽出・縁・発光 | 縁を指し内外の光・線・模様を比較 | [F27 線を抜く、縁や光を足す](flows.md#f27) |
| FX-007 | 修復・パッチ・クローン | 描く→直す→採取点を置いて修復先をなぞる | [F25 小さな汚れや質感を直す](flows.md#f25) |
| FX-008 | フィルター順序・マスク・強度 | 効果の順番を入替え目で比較、マスクと強さを調整 | [F28 複数の仕上げを重ねる](flows.md#f28) |
| FX-009 | 明示的な焼込み | 絵に固定→戻せる版を確認し対象名を明示して適用 | [F28 複数の仕上げを重ねる](flows.md#f28) |
| FX-101 | 明るさ・コントラスト | 光と色→明るさ・コントラスト→明るさから調整、元と比較して適用 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-102 | レベル | 光と色→レベル→入力 黒から調整、元と比較して適用 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-103 | トーンカーブ | 光と色→トーンカーブ→成分（0: RGB、1: 赤、2: 緑、3: 青）から調整、元と比較して適用 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-104 | 露出 | 光と色→露出→露出（EV）から調整、元と比較して適用 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-105 | 色相・彩度・明度 | 光と色→色相・彩度・明度→色相（°）から調整、元と比較して適用 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-106 | 自然な彩度 | 光と色→自然な彩度→自然な彩度から調整、元と比較して適用 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-107 | カラーバランス | 光と色→カラーバランス→暗部（1）・中間（2）・明部（3）から調整、元と比較して適用 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-108 | 色温度・Tint | 光と色→色温度・色かぶり→冷たい ↔ 暖かいから調整、元と比較して適用 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-109 | 白黒 | 光と色→白黒→赤の明るさから調整、元と比較して適用 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-110 | チャンネルミキサー | 光と色→チャンネルミキサー→出力赤 ← 赤から調整、元と比較して適用 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-111 | 選択色補正 | 光と色→選択色補正→対象色（1〜6: 赤・黄・緑・シアン・青・マゼンタ、7〜9: 中立・白・黒）から調整、元と比較して適用 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-112 | 反転 | 光と色→色を反転→明るさだけを反転から調整、元と比較して適用 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-113 | 階調化 | 光と色→階調を減らす→段階数から調整、元と比較して適用 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-114 | 二値化 | 光と色→二値化→しきい値から調整、元と比較して適用 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-115 | LUT | 光と色→LUT（色変換表）→元と比較して適用 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| FX-116 | ガウスぼかし | ぼかし→ガウスぼかし→半径（px）から調整、元と比較して適用 | [F24 視線を誘導する](flows.md#f24) |
| FX-117 | ボックスぼかし | ぼかし→ボックスぼかし→横半径（px）から調整、元と比較して適用 | [F24 視線を誘導する](flows.md#f24) |
| FX-118 | 移動ぼかし | ぼかし→移動ぼかし→距離（px）から調整、元と比較して適用 | [F24 視線を誘導する](flows.md#f24) |
| FX-119 | 放射ぼかし | ぼかし→放射ぼかし→量から調整、元と比較して適用 | [F24 視線を誘導する](flows.md#f24) |
| FX-120 | レンズ・深度ぼかし | ぼかし→レンズぼかし→最大半径（px）から調整、元と比較して適用 | [F24 視線を誘導する](flows.md#f24) |
| FX-121 | シャープ | 細部・粒→シャープ→強さ（%）から調整、元と比較して適用 | [F25 小さな汚れや質感を直す](flows.md#f25) |
| FX-122 | アンシャープマスク | 細部・粒→アンシャープマスク→強さ（%）から調整、元と比較して適用 | [F25 小さな汚れや質感を直す](flows.md#f25) |
| FX-123 | High Pass | 細部・粒→細部を抽出（High Pass）→半径（px）から調整、元と比較して適用 | [F25 小さな汚れや質感を直す](flows.md#f25) |
| FX-124 | ノイズ | 細部・粒→ノイズ→量から調整、元と比較して適用 | [F25 小さな汚れや質感を直す](flows.md#f25) |
| FX-125 | Median・ごみ取り | 細部・粒→メディアン・ごみ取り→ごみの半径（px）から調整、元と比較して適用 | [F25 小さな汚れや質感を直す](flows.md#f25) |
| FX-126 | モザイク | ずれ・区画→モザイク→ブロックの幅（px）から調整、元と比較して適用 | [F26 模様の大きさやずれを合わせる](flows.md#f26) |
| FX-127 | オフセット | ずれ・区画→オフセット→横に移動（px）から調整、元と比較して適用 | [F26 模様の大きさやずれを合わせる](flows.md#f26) |
| FX-128 | 変位 | ずれ・区画→画像で位置をずらす→赤で横にずらす（px）から調整、元と比較して適用 | [F26 模様の大きさやずれを合わせる](flows.md#f26) |
| FX-129 | 網点・スクリーントーン | 線と質感→網点・スクリーントーン→点の間隔（px）から調整、元と比較して適用 | [F27 線を抜く、縁や光を足す](flows.md#f27) |
| FX-130 | 輪郭検出・線画抽出 | 線と質感→輪郭検出・線画抽出→検出しきい値から調整、元と比較して適用 | [F27 線を抜く、縁や光を足す](flows.md#f27) |
| FX-131 | 線画色変更 | 線と質感→線画の色を変える→線の色から調整、元と比較して適用 | [F27 線を抜く、縁や光を足す](flows.md#f27) |
| FX-132 | 内外の縁取 | 線と質感→縁取り→幅（px）から調整、元と比較して適用 | [F27 線を抜く、縁や光を足す](flows.md#f27) |
| FX-133 | 内外の影 | 線と質感→影→横のずれ（px）から調整、元と比較して適用 | [F27 線を抜く、縁や光を足す](flows.md#f27) |
| FX-134 | 内外光彩 | 線と質感→光彩→半径（px）から調整、元と比較して適用 | [F27 線を抜く、縁や光を足す](flows.md#f27) |
| FX-135 | 色・グラデ・模様Overlay | 線と質感→色・グラデーション・模様を重ねる→模様（0: 単色、1: グラデーション、2: 縞）から調整、元と比較して適用 | [F14 形に沿って色を流す](flows.md#f14) |
| FX-136 | ベベル・エンボス | 線と質感→エンボス→光の角度（°）から調整、元と比較して適用 | [F27 線を抜く、縁や光を足す](flows.md#f27) |

## レイヤー→見た目 〔NDE〕

接続を調べる主な実装　[ui/layerBlendDialog.ts](../../apps/editor/src/ui/layerBlendDialog.ts)、[transform/imageLinkPanel.ts](../../apps/editor/src/transform/imageLinkPanel.ts)、[effects/rasterPanel.ts](../../apps/editor/src/effects/rasterPanel.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| NDE-001 | 合成モードと比較 | 合成候補を送り仮表示→選んだものだけ残す | [F17 服にだけ影や光を加える](flows.md#f17) |
| NDE-002 | 階調依存合成 | 階調バーでどの明るさに効かせるか指定 | [F17 服にだけ影や光を加える](flows.md#f17) |
| NDE-003 | 編集可能な効果・変形 | 行の効果・変形印から元の条件を再編集 | [F20 向き、大きさ、形を合わせる](flows.md#f20) |
| NDE-004 | リンク・埋込・インスタンス | 画像の出所から参照更新・埋込・同じ元の複製 | [F21 ほかの絵から部品を持ってくる](flows.md#f21) |
| NDE-005 | 安全な構造変換 | 構造の変換先を選び失う編集能力を確認、元を複製 | [F18 構図の別案を壊さず比べる](flows.md#f18) |

## 資料 〔REF〕

接続を調べる主な実装　[assets/referenceBoard.ts](../../apps/editor/src/assets/referenceBoard.ts)、[assets/referenceDirectSample.ts](../../apps/editor/src/assets/referenceDirectSample.ts)、[assets/referenceBoardStore.ts](../../apps/editor/src/assets/referenceBoardStore.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| REF-001 | 複数資料・グループ | 画像を資料へ置く→複数枚を組で切り替える | [F22 資料を見ながら試し、絵に採用する](flows.md#f22) |
| REF-002 | 移動・拡縮・回転・ピン | 枠を引くか数値指定、倍率・回転を固定 | [F22 資料を見ながら試し、絵に採用する](flows.md#f22) |
| REF-003 | 反転・グレー・一時非表示 | 資料枠の反転・白黒・一時非表示を操作 | [F22 資料を見ながら試し、絵に採用する](flows.md#f22) |
| REF-004 | 資料採色と色の出典 | 資料上の色を押す→履歴に出典を伴って元の筆へ | [F11 絵や資料の色の並びを使う](flows.md#f11) |
| REF-005 | Navigator・全体/細部別ビュー | 全体像の枠を動かして細部へ移動 | [F02 全体を見ながら細部を詰める](flows.md#f02) |
| REF-006 | 資料保存・不足・権利メモ | 資料の情報で同梱方法と出典を指定、不足時は再指定 | [F22 資料を見ながら試し、絵に採用する](flows.md#f22) |

## 履歴 〔HIS〕

接続を調べる主な実装　[historyNavigation.ts](../../apps/editor/src/historyNavigation.ts)、[historyBrush.ts](../../apps/editor/src/historyBrush.ts)、[ui/artworkHistoryView.ts](../../apps/editor/src/ui/artworkHistoryView.ts)、[ui/artworkComparison.ts](../../apps/editor/src/ui/artworkComparison.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| HIS-001 | Undo・Redo | 戻す・進むの対象名を見て一手ずつ移動 | [F29 以前の目だけ戻す](flows.md#f29) |
| HIS-002 | 履歴一覧・比較 | 縮小画をたどり現在と指定時点を比べる | [F29 以前の目だけ戻す](flows.md#f29) |
| HIS-003 | 名前付きSnapshot | 今の状態に名前を付けて残す | [F29 以前の目だけ戻す](flows.md#f29) |
| HIS-004 | 分岐・比較・復帰 | 戻る前に現在を残す→別案を比較し復帰 | [F29 以前の目だけ戻す](flows.md#f29) |
| HIS-005 | 部分復元・履歴ブラシ | 見本にする時点を決め、戻したい部分だけ筆でなぞる | [F29 以前の目だけ戻す](flows.md#f29) |
| HIS-006 | 履歴の容量・保持範囲 | 履歴の末尾で残せる範囲と容量を確認 | [F29 以前の目だけ戻す](flows.md#f29) |

## 作品名 〔SAV〕

接続を調べる主な実装　[ui/homeShell.ts](../../apps/editor/src/ui/homeShell.ts)、[persistence/coordinator.ts](../../apps/editor/src/persistence/coordinator.ts)、[persistence/workLibrary.ts](../../apps/editor/src/persistence/workLibrary.ts)、[persistence/portable.ts](../../apps/editor/src/persistence/portable.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| SAV-001 | 作品一覧・検索・整理 | 作品一覧→名前・タグ・フォルダーで探す | [F04 似た作品から続きを選ぶ](flows.md#f04) |
| SAV-002 | 複製・削除・ゴミ箱 | 作品の行から複製・ごみ箱へ移動・復元 | [F04 似た作品から続きを選ぶ](flows.md#f04) |
| SAV-003 | ネイティブ保存・Save As | レイヤー付きで保存／別名で複製→完了先を表示 | [F32 中断と再開で絵を失わない](flows.md#f32) |
| SAV-004 | 自動保護・保存状態 | 保護の印から未保護・端末保護・ファイル保存の時点を確認 | [F32 中断と再開で絵を失わない](flows.md#f32) |
| SAV-005 | クラッシュ・背景終了復元 | 再起動時の候補を縮小画で見比べ別の作品として復元 | [F32 中断と再開で絵を失わない](flows.md#f32) |
| SAV-006 | 容量不足・外部変更・複数起動 | 保存警告→再試行・別名救出。外部版と手元を選び分ける | [F32 中断と再開で絵を失わない](flows.md#f32) |
| SAV-007 | Offline・ログイン不要制作 | 接続不要の作品を開き、端末だけで作業を継続 | [F32 中断と再開で絵を失わない](flows.md#f32) |
| SAV-008 | バックアップ・版移行・旧形式 | ファイルから旧版を読み、元を保持して新形式に保存 | [F32 中断と再開で絵を失わない](flows.md#f32) |

## 書き出す・開く 〔IO〕

接続を調べる主な実装　[export/basicExport.ts](../../apps/editor/src/export/basicExport.ts)、[export/exchangePanel.ts](../../apps/editor/src/export/exchangePanel.ts)、[export/exchange.ts](../../apps/editor/src/export/exchange.ts)、[export/batchExport.ts](../../apps/editor/src/export/batchExport.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| IO-001 | 画像を開く・配置する | 画像を置く→新作・今の層の上・資料の行先を選ぶ | [F21 ほかの絵から部品を持ってくる](flows.md#f21) |
| IO-002 | PNG・JPEG・WebP | 共有用画像→形式・画質・背景を比較して保存 | [F33 必要な絵だけ渡す](flows.md#f33) |
| IO-003 | PSD・PSB互換 | 層を渡す→PSD・PSBの対応差と変換項目を確認 | [F33 必要な絵だけ渡す](flows.md#f33) |
| IO-004 | ORA・TIFF | 他アプリへ→ORA・TIFFの形式別条件を比較 | [F33 必要な絵だけ渡す](flows.md#f33) |
| IO-005 | SVG | 形を渡す→SVGの対象を確認、読込時は形をプレビュー | [F33 必要な絵だけ渡す](flows.md#f33) |
| IO-006 | EXR・AVIF・HEIF | 高精度・圧縮→端末で扱える形式と精度だけ有効化 | [F33 必要な絵だけ渡す](flows.md#f33) |
| IO-007 | 出力色・メタデータ | ファイル情報→プロファイル・著者・位置情報の引継ぎを選ぶ | [F15 画面で見ている色を出力先で確かめる](flows.md#f15) |
| IO-008 | レイヤー・選択範囲・一括出力 | 出力する対象を層・範囲・複数作品から選び命名を確認 | [F33 必要な絵だけ渡す](flows.md#f33) |
| IO-009 | 印刷向け確認 | 印刷確認→寸法・解像度・色の違いを比較 | [F15 画面で見ている色を出力先で確かめる](flows.md#f15) |

## 資料→素材 〔AST〕

接続を調べる主な実装　[assets/assetPanel.ts](../../apps/editor/src/assets/assetPanel.ts)、[assets/library.ts](../../apps/editor/src/assets/library.ts)、[assets/packs.ts](../../apps/editor/src/assets/packs.ts)、[assets/materialUseRouting.ts](../../apps/editor/src/assets/materialUseRouting.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| AST-001 | 素材種別の管理 | 素材を筆先・紙・絵など使う場所へ渡す | [F22 資料を見ながら試し、絵に採用する](flows.md#f22) |
| AST-002 | 検索・タグ・お気に入り | 用途と星で絞り、行からタグや名前を直す | [F22 資料を見ながら試し、絵に採用する](flows.md#f22) |
| AST-003 | 取込・書出・束ね | 素材を読み込む→追加分に移動し組で書き出す | [F22 資料を見ながら試し、絵に採用する](flows.md#f22) |
| AST-004 | 同名・上書き・削除・版 | 同名時は差を比較→別名・置換・削除を選ぶ | [F22 資料を見ながら試し、絵に採用する](flows.md#f22) |
| AST-005 | ローカル素材と任意の配布 | 端末内で使う→配布するものだけ選びファイル化 | [F22 資料を見ながら試し、絵に採用する](flows.md#f22) |

## 履歴→操作セット 〔AUT〕

接続を調べる主な実装　[ui/simpleMacros.ts](../../apps/editor/src/ui/simpleMacros.ts)、[ui/macroArtwork.ts](../../apps/editor/src/ui/macroArtwork.ts)、[export/batchExport.ts](../../apps/editor/src/export/batchExport.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| AUT-001 | 記録・編集・再生 | 繰り返す手順を記録し順番と有効状態を編集 | [F30 前の仕上げをほかの絵にも使う](flows.md#f30) |
| AUT-002 | 実行時パラメータ・対象指定 | 対象と毎回変える値を実行直前に指定 | [F30 前の仕上げをほかの絵にも使う](flows.md#f30) |
| AUT-003 | 実行比較・失敗・取消 | 結果比較→失敗した段階を示し未確定分を中止 | [F30 前の仕上げをほかの絵にも使う](flows.md#f30) |
| AUT-004 | バッチ出力 | 複数作品を選び出力条件を共有、失敗分のみ再試行 | [F30 前の仕上げをほかの絵にも使う](flows.md#f30) |
| AUT-005 | 高速入口・共有 | よく使う枠に固定／手順をファイルで渡す | [F30 前の仕上げをほかの絵にも使う](flows.md#f30) |
| AUT-006 | スクリプトと外部アクセス | 〔保留〕外部処理の権限を確認してから実行 | [F37 絵をどこまで渡すか決める](flows.md#f37) |

## 設定→作業画面 〔UI〕

接続を調べる主な実装　[ui/workspaceProfiles.ts](../../apps/editor/src/ui/workspaceProfiles.ts)、[ui/focusMode.ts](../../apps/editor/src/ui/focusMode.ts)、[ui/commandPalette.ts](../../apps/editor/src/ui/commandPalette.ts)、[ui/floatingPanels.ts](../../apps/editor/src/ui/floatingPanels.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| UI-001 | 明色Auroraの制作画面 | 明るい配色を選ぶ→絵とは独立して外観を変更 | [F35 必要なものだけ手元に残す](flows.md#f35) |
| UI-002 | パネルの折畳・並替・持出 | 資料・色・層の見出しを持ち出す、左右を替える | [F35 必要なものだけ手元に残す](flows.md#f35) |
| UI-003 | コンテキスト操作・対象帯 | 対象の名前を押して範囲・参照・描き先を確認 | [F35 必要なものだけ手元に残す](flows.md#f35) |
| UI-004 | Quick Controller | 手元の6枠を使う→よく使う操作を固定 | [F35 必要なものだけ手元に残す](flows.md#f35) |
| UI-005 | 横断コマンド検索 | 操作を探す→目的語や別名を入れ、対象の位置へ移る | [F35 必要なものだけ手元に残す](flows.md#f35) |
| UI-006 | Workspace保存・復元・左右反転 | 道具の配置を名前で保存・反転・復元 | [F35 必要なものだけ手元に残す](flows.md#f35) |
| UI-007 | Focus・全画面・一時UI | 全体表示の隣で集中表示→同じ位置で戻る | [F02 全体を見ながら細部を詰める](flows.md#f02) |
| UI-008 | ホーム・情報・ヘルプ | 作品一覧→使い方→該当する操作を開く | [F04 似た作品から続きを選ぶ](flows.md#f04) |

## 設定→入力 〔GST〕

接続を調べる主な実装　[ui/gestureShortcuts.ts](../../apps/editor/src/ui/gestureShortcuts.ts)、[ui/shortcutSettings.ts](../../apps/editor/src/ui/shortcutSettings.ts)、[ui/inputDeviceProfiles.ts](../../apps/editor/src/ui/inputDeviceProfiles.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| GST-001 | 既定ジェスチャーと代替 | 指の操作を試す→同じ働きのボタンを横に表示 | [F34 いつもの手で描く](flows.md#f34) |
| GST-002 | 実キー登録・衝突検知 | 使いたいキーを押して衝突を解消し適用 | [F34 いつもの手で描く](flows.md#f34) |
| GST-003 | 指・ペン・マウス割当 | 入力機器ごとの役割と押すボタンを割当てる | [F34 いつもの手で描く](flows.md#f34) |
| GST-004 | 一時ツールと戻り先 | 押している間だけ動作を借り、解除で直前へ戻る | [F34 いつもの手で描く](flows.md#f34) |
| GST-005 | 登録設定の移行 | 設定を読み込み対応しない割当てを確認して残す | [F34 いつもの手で描く](flows.md#f34) |

## 設定→端末 〔DEV〕

接続を調べる主な実装　[ui/deviceCapabilities.ts](../../apps/editor/src/ui/deviceCapabilities.ts)、[ui/displayPerformance.ts](../../apps/editor/src/ui/displayPerformance.ts)、[ui/shellBehavior.ts](../../apps/editor/src/ui/shellBehavior.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| DEV-001 | PC操作 | 広い画面は絵と色・層を並べ、キーやマウスで直接調整 | [F34 いつもの手で描く](flows.md#f34) |
| DEV-002 | タブレット操作 | 片手で色や太さ、もう一方で描く。左右入替 | [F34 いつもの手で描く](flows.md#f34) |
| DEV-003 | スマートフォン操作 | 小画面では下の帯と一時パネルで対象を確認 | [F34 いつもの手で描く](flows.md#f34) |
| DEV-004 | 回転・リサイズ・キーボード | 回転やキーボード表示時に作業位置を保ち再配置 | [F34 いつもの手で描く](flows.md#f34) |
| DEV-005 | 能力差・低負荷・端末間移送 | 処理時間と端末能力を確認→軽量表示／持ち運び保存 | [F35 必要なものだけ手元に残す](flows.md#f35) |

## 作品名→制作記録 〔REC〕

接続を調べる主な実装　[recording/timeline.ts](../../apps/editor/src/recording/timeline.ts)、[recording/timing.ts](../../apps/editor/src/recording/timing.ts)、[recording/workTime.ts](../../apps/editor/src/recording/workTime.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| REC-001 | Timelapse記録と再生 | 記録状態を明示して開始、再生位置を動かす | [F31 制作の過程を見せる](flows.md#f31) |
| REC-002 | 動画の範囲・速度・解像度 | 残す区間と速度・寸法を決めて出力 | [F31 制作の過程を見せる](flows.md#f31) |
| REC-003 | 記録の除外・機密資料 | 資料と不要なコマを除外、含める範囲を見直す | [F31 制作の過程を見せる](flows.md#f31) |
| REC-004 | 実作業時間 | 作品情報で作業時間を確認し補正履歴を残す | [F31 制作の過程を見せる](flows.md#f31) |

## 設定→見やすさ 〔A11〕

接続を調べる主な実装　[ui/accessibility.ts](../../apps/editor/src/ui/accessibility.ts)、[ui/language.ts](../../apps/editor/src/ui/language.ts)、[ui/shortcutSettings.ts](../../apps/editor/src/ui/shortcutSettings.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| A11-001 | 文字・UI・コントラスト拡大 | 文字や部品の大きさ・コントラストをプレビュー | [F36 無理なく届く操作にする](flows.md#f36) |
| A11-002 | 単指・非ドラッグ代替 | 始点と終点を別々に押す、数値と上下ボタンで代替 | [F36 無理なく届く操作にする](flows.md#f36) |
| A11-003 | キーボード・支援技術 | キーで順に移り、対象名と結果を読み上げへ渡す | [F36 無理なく届く操作にする](flows.md#f36) |
| A11-004 | 色説明・グレー・補正 | 色→白黒・色名・明度の差で確認 | [F36 無理なく届く操作にする](flows.md#f36) |
| A11-005 | 動き・音・振動 | 動き・音・振動を選び通知を試す | [F36 無理なく届く操作にする](flows.md#f36) |
| A11-006 | 日本語・翻訳・単位 | 言語や寸法の単位を変更して表示量を確認 | [F36 無理なく届く操作にする](flows.md#f36) |

## 整える→候補 〔AI〕

接続を調べる主な実装　[assist/panel.ts](../../apps/editor/src/assist/panel.ts)、[assist/analyze.ts](../../apps/editor/src/assist/analyze.ts)、[assist/worker.ts](../../apps/editor/src/assist/worker.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| AI-001 | 選択・領域の補助 | 選択例を置き似た範囲を比較・修正する | [F19 この辺だけを選び直す](flows.md#f19) |
| AI-002 | 色・陰影の候補 | 資料から配色や陰影の候補を取り込み比較 | [F23 明暗や色の印象を合わせる](flows.md#f23) |
| AI-003 | 整理・修復の候補 | 小さなごみを拡大し残す箇所を外して適用 | [F25 小さな汚れや質感を直す](flows.md#f25) |
| AI-004 | 送信・費用・生成の境界 | 実行前に処理場所・送信の有無を表示。未提供の送信は行わない | [F37 絵をどこまで渡すか決める](flows.md#f37) |

## 拡張の予約 〔EXT〕

接続を調べる主な実装　将来枠。実装済みとは扱わない。

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| EXT-001 | 拡張機能 | 〔保留〕追加機能の利用範囲を個別に確認 | [F37 絵をどこまで渡すか決める](flows.md#f37) |
| EXT-002 | 共同描画・絵チャ | 〔保留〕作品を共有する相手と権限を指定 | [F37 絵をどこまで渡すか決める](flows.md#f37) |
| EXT-003 | 3D資料・ポーズ・照明 | 〔保留〕資料として向きと光を調整 | [F37 絵をどこまで渡すか決める](flows.md#f37) |
| EXT-004 | アニメ・漫画・DTP一式 | 〔対象外〕別製品相当の制作環境は導線を設けない | [F37 絵をどこまで渡すか決める](flows.md#f37) |
| EXT-005 | 自由キャンバスと遠隔操作 | 〔保留〕表示範囲を離れた端末と共有 | [F37 絵をどこまで渡すか決める](flows.md#f37) |

## 囲む→渡す 〔CLP〕

接続を調べる主な実装　[selection/clipboardPanel.ts](../../apps/editor/src/selection/clipboardPanel.ts)、[selection/clipboard.ts](../../apps/editor/src/selection/clipboard.ts)、[selection/dropImport.ts](../../apps/editor/src/selection/dropImport.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| CLP-001 | コピー・切取・貼付 | 範囲をコピー・切取→貼る場所を確認して確定 | [F21 ほかの絵から部品を持ってくる](flows.md#f21) |
| CLP-002 | 統合コピー・同位置貼付 | 見た目でまとめてコピー→同じ位置へ貼る | [F21 ほかの絵から部品を持ってくる](flows.md#f21) |
| CLP-003 | 文書間の編集データ移送 | 作品を替えた先で保持内容を確認し配置 | [F21 ほかの絵から部品を持ってくる](flows.md#f21) |
| CLP-004 | システム共有・ドロップ | ファイルを落とす／選ぶ→取込先を選び、失敗時は再試行 | [F21 ほかの絵から部品を持ってくる](flows.md#f21) |

## 描く→画素 〔PIX〕

接続を調べる主な実装　[pixelStroke.ts](../../apps/editor/src/pixelStroke.ts)、[pixelGridVisibility.ts](../../apps/editor/src/pixelGridVisibility.ts)、[transform/interpolationAdvice.ts](../../apps/editor/src/transform/interpolationAdvice.ts)

| ID | 元の能力 | 個別に指定する場合 | 制作場面 |
|---|---|---|---|
| PIX-001 | 1px・整数・アンチエイリアスOFF | 1画素の筆で格子に合わせ、縁の補間を止める | [F03 模様の端を合わせる、画素を崩さない](flows.md#f03) |
| PIX-002 | 画素を守る変形と出力 | 囲む→整数移動と最近傍を選び、整数倍で書き出す | [F03 模様の端を合わせる、画素を崩さない](flows.md#f03) |
| PIX-003 | 固定パレット・Indexed候補 | 〔保留〕作品のパレットを固定し番号で色を指定 | [F03 模様の端を合わせる、画素を崩さない](flows.md#f03) |
