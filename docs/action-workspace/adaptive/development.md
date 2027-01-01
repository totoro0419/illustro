# 制作版の開発地図
## 2027-01-01　手ブレ補正と強い補正時の追従

- 新しい自由描画は freehand-v4。低速時は以前の時間方向の補正も併用する。brushSurface.ts と ui/brushCatalogView.ts で選び、水彩などの入力も createStrokeInput から同じ SplinePath を通す。保存済みの freehand-v3 とそれ以前の線は旧計算を維持。定規の adaptive-v2 は変更しない。
- packages/brush-rt/src/freehand.mjs では指とペンで補正量を変え、65～80％で近くの代表点を使う3次Bスプラインへ徐々に移行する。強い補正では、直線で進行方向に約30ms分までの遅れを許す。直近32点分までの中点だけを保持し、既に描いた部分は動かさない。離したときの終点、角への追従、筆圧だけの更新は通常ブラシと水彩で共通。
- ブラシ生成後に node --test packages/brush-rt/test/freehand*.test.mjs で試験。補正による位置の遅れは実機の画面表示までの待ち時間とは別。Androidのタッチ操作の感触は実機で確認が必要。

## 2027-01-01　設定の開閉と作業位置の維持

- ui/disclosureReveal.ts は操作した欄の内側にある項目が見切れる時に、最も近いスクロール領域だけを動かす。設定では、同時に閉じる欄と残りのスクロール範囲も計算に入れる。次の操作が優先。検索から開く項目の余白計算は ui/commandPalette.ts と共用する。
- 設定は各項目の保存元で標準値との差を数える。ui/settingsOverview.ts が見出しと「変更のみ」を更新する。見やすさ・通知は項目単位で標準に戻せる。制作画面との往復では同じ操作部品を移す。作業パネルの位置はページ・道具ごとに保持し、ブラシとレイヤーは選択した行が隠れた場合だけ一覧内を移動する。
- ui/sheetArtwork.ts はスマホやタブレットでパネルが選択範囲や変形のつまみに重なり、余白込みで全体を見せられるときに表示位置を一時調整する。ユーザーがキャンバスを触ったり倍率などを変えたりした場合は戻さない。作品の座標、履歴、保存用の表示位置を一時移動のために書き換えない。
- ui/canvasShortcuts.ts は消しゴムへの短押し切り替えを維持し、280ms の長押しでは離した時に元のブラシに戻す。ui/precisionRange.ts は横移動の差だけを加算し、上下の距離や Shift で微調整する。ui/drawingMarks.ts はサイズと不透明度等の数値をブラシ・混色道具別に各3件まで端末に保存する。
- effects/comparisonHold.ts は押している間だけ変更前を表示し、離した時、中断時、画面を離れた時に比較を終了する。効果の再調整は選択レイヤーの元の画素と手順が有効な時だけ表示する。別の描画が加わった後は再適用しない。
- 配布用ビルドに対し scripts/adaptive-workspace/ の guided-ux.mjs、panel-ux.mjs、precision-ux.mjs、effects-ux.mjs を実行する。既存の disclosure-motion.mjs、accent-motion.mjs、gesture-integrity.mjs で展開位置、色の切り替え、他の指操作との競合も検査する。試験には空のブラウザ環境を使う。

## 2027-01-01　折りたたみ欄の開閉位置

- 通常の折りたたみ欄は ui/disclosureMotion.css で中身の高さを変える。先頭・末尾の余白は開閉を通して同じ値にし、flow-root で高さの内側に含める。同じ名前の欄は開く時間と閉じる時間をそろえる。標準の見出し、キーボード操作、同時に開ける数は維持する。
- 新規作成のダイアログはホームの外へ移される。制作画面では高さを補間する欄に後続行の移動演出を重ねない。ブラシの見出し位置は隣の欄が閉じた後で判定し、次の入力が来たら予約したスクロールを取り消す。
- scripts/adaptive-workspace/disclosure-motion.mjs に配布用ビルドの URL を渡す。スマホ幅と PC 幅の言語欄、設定内の各項目、新規作成、制作画面の設定、ブラシで開閉を検査する。各フレームで全体の高さから中身の高さを引き、最初と最後だけ余白が外に出る現象も検出する。

## 2027-01-01　テーマ色の切り替えと押下の連続性

- ui/motion.ts の settle は開始と終了の速度をゼロにし、画面の各部と CSS で共有する。押下と解放は同じ CSS の動きで往復させ、クリック時に固定の縮小率へ飛ばさない。別の場所にある色見本や操作固有の反応は pulseMark で元の姿勢に重ねる。連打しても操作は即時に反映し、進行中の動きは打ち切らない。
- テーマ色は選択枠とホーム・制作画面の目印だけを徐々に変える。カスタムの調整中は色をすぐに反映する。カスタム欄はスライダーの位置を固定して開閉し、開き終わってから必要な分だけスクロールする。高さの自動補間が使えない環境では即時に表示する。
- 配布用ビルドの URL を scripts/adaptive-workspace/accent-motion.mjs に渡して、短押し、長押し、同じ色の再選択、途中で指を外す操作、切り替え途中の再操作と動きの軽減を確認する。accent.mjs は作品の画素と描画色の維持、control-motion.mjs は共通ボタンとスライダーの位置も検査する。

## 2026-12-31　ドラッグの往復と中断

- 色の数値欄は横移動で元の値に戻したときも studio-scrub-revert で仮変更を終える。スライダーは実際の値の入力から編集を開始する。HSLの白と黒では直前の彩度を保ち、色相環の回転への切り替えで加えた補正は出発角度でゼロに戻す。
- パレットの並べ替えは一度移動したらクリックを無効にし、指を離した位置で移動先を再判定する。スマホのパネルも往復後のクリックで高さを変えない。色タブは押したタブで最初から指やペンを追跡する。
- ui/pointDrag.ts は筆圧、トーンカーブ、グラデーションマップで最初に触れた指と点を追跡する。中断・追跡の喪失・ウィンドウのフォーカス喪失ではその操作を取り消す。各編集画面が操作直前の値と選択位置を持ち、既存の調整は残す。簡易色選択と一筆の色も中断で直前の色へ戻す。
- 配布用ビルドのURLを引数に scripts/adaptive-workspace/gesture-integrity.mjs を実行する。空のブラウザ環境で往復、中断、複数指、通常の確定を検査する。通常の動きを含む確認は color-motion.mjs と studio-motion.mjs を併用する。

## 2026-12-31　色選択と画面の動き

- 色相環は楕円の輪郭を固定し、同じ円すい状のグラデーションを回して表示する。手前の厚みには横位置に合わせて色を付ける。移動中は画面更新ごとに最新の入力を反映し、指を離した座標はその場で確定する。タップの許容幅は指4px、ペンとマウス2px。一度超えたらタップに戻さない。
- color/pageSlide.ts が色相環とパレット、HSV・RGB・HSL の横移動を担当。移動中だけ隣を表示し、入力は選択中の側に限る。途中でつかむと画面上の位置から再開する。color.css の表示例外はこの移動中の操作不能な隣の面だけに限定する。
- scripts/adaptive-workspace/color-motion.mjs に配布用ビルドのURLを渡す。タップ・短い移動・取消・両画面の境界・再操作・動きの軽減を確認する。実機の滑らかさは別途確認が必要。


## 2026-12-31　描画準備と最初の二筆

- ホームと作品一覧で、描画装置の準備と並行して線の計算と表示の処理を起動する。作品を選ぶまではキャンバスや保存先を渡さない。使わない処理は破棄する。
- 新規の白紙は最初の画面の受け取りと、線の計算側の応答を確認してから入力可能にする。WebGL の一体表示で未反映の処理がない場合は命令を送った時点で先に進める。復元時は画像の反映を確認した後の重複した待ちを省く。別々に表示する場合、WebGPU、未反映の描画がある場合は完了を待つ。
- 確認済みの画像だけで再開できる作品では、合成用の領域を描かれている位置に合わせて確保する。広い合成範囲が必要な場合は全体を使う。保存形式は変えない。
- resumeReader.ts は先読み中に履歴の検証を小分けに進める。選択後に一覧を再取得し、変更や削除があれば破棄する。先読みしない作品の復元も同じ検証を途中で区切る。検証途中の作品を編集や保存に使わない。
- 使い捨ての Chromium で creation-time.cjs の通常実行と BURST=1 を使い分ける。前者は入力可能になる時間、一筆目を離してから確定する時間、二筆目の確定までの合計を分けて比較する。後者は描画確定を待たずに二筆入力し、再読み込み、取り消し、やり直し時の画素と履歴を確認する。ソフトウェア描画では一筆目を離した後にも初期処理が残る。実機の所要時間は別途確認が必要。

## 2026-12-31　「続きを描く」と復元コピー

- ホームでは最後の作品を1件だけ、別の処理で先読みする。resumeReader.ts は作品変更、非表示、20秒の期限で破棄する。先読みする履歴、画素、表示画像に個別の上限を設けた。選択時に作品の保存位置と名前、やり直し先を照合する。初回の復元一覧の調査は開く処理を待たせない。
- 通常の再開では journalLink.ts が以前の保存記録のうち確認済みの範囲を記録する。元データと各回の記録は残し、空の再開は読み込み範囲を増やさない。再開ごとに書き込み先を分離し、表示準備と保存先の準備を並行する。一覧の切り替え時にも元の保存位置を照合する。以前の保存先は新しい作品の一部なので、古いという理由だけで削除しない。復元コピーと持ち出し用ファイルは単独で開ける形にする。
- 確認できた表示画像がある場合、最初にその画像と以降の変更を反映する。照合済みの第4版の画像に含まれる線は、取り消しなどで再描画が必要になった時に必要な範囲だけ再計算する。画像がなければ保存記録から再描画する。履歴と画素の読み込み、整合性の確認は通常の再開でも行う。
- recoveryStatus.ts では、元の記録と一覧に採用済みの範囲を照合する。未反映の線や取り消しがある場合は、保存済みの作品と復元コピーの両方を選べる。読み込める範囲だけ救出する時は最初の破損箇所で止める。
- 検査は npm run adaptive:check と、使い捨て環境で scripts/adaptive-workspace の resume.mjs、recovery.mjs、work-transition.mjs、work-previews.mjs、rescue.mjs（--tabs と --quota も実行）。保存中断の試験は空のブラウザー環境のテスト作品だけを対象とする。

## 2026-12-31　マイ作品のプレビュー

- 制作中は確定した編集の後に少し間を置き、入力が止まった時に画像を用意する。workThumbnail.ts は表示範囲によらない確定済みの区画を再利用する。大きな作品では縮小済みの画像を1枚だけ保持し、差し替わった区画と同じキャンバスに再描画された区画を更新する。合成条件が一致しない場合は各レイヤーを元の解像度で合成してから縮小する。
- 一覧の画像は最大512px。必要に応じて先に見せる小さい画像（最大128px）と拡大用（最大1024px）も使う。小さい作品は拡大保存しない。追加画像は従来の作品一覧と別の settings に置き、本体の保存形式は維持。workLibrary.ts で編集位置と画像の更新を照合してからまとめて入れ替える。保存容量が足りなければ一覧用だけを試し、古い画像を先に消さない。
- ui/galleryImages.ts は前の画像を保持したまま新しい画像を読み込み、表示できることを確認する。失敗・旧版・未生成・未更新の画像は persistence/previewRepairs.ts が表示中の作品を優先して修復する。previewChannel.ts は保存処理と独立し、応答停止時に専用の処理だけを終了する。復元用の記録を変更しない。
- 再生成は最新の保存画像から行い、不足時は制限内で描画履歴を再生する。特殊な合成やマスクがある作品、旧作では合成情報も確認する。記録が大きすぎる場合や一部が読めない場合は、元作品を古い状態に戻さず「再生成」を出す。作品の「…」に「プレビューを再生成」、マイ作品に「プレビューを一括更新」がある。再生成できないときは元作品を開き、一覧に戻って確定画像からの更新を試す。元の絵そのものが壊れた場合は「復元・救出」を使う。
- npm run adaptive:check と、使い捨てのローカル配信環境で scripts/adaptive-workspace/work-previews.mjs にURLを渡す。通常と --large の両方で検査する。テスト専用の画像を壊し、旧版、未生成、古い画像の保持、再試行、手動更新、作品の保存位置の維持を確認する。関連検査は gallery.mjs、work-transition.mjs、home-flow.mjs、recovery.mjs。実機の速度・OSによる終了・既存の個別作品の状態はこの検査だけでは断定できない。

## 2026-12-31　第2次モーション改修

[操作別の監査表、実装方針、検証と残件](motion2.md)。ホームとTipsは homeMotion / homeGestures、ブラシとレイヤーは listMotion、道具と設定は studioFlow / flowMotion、指を離した後の速度計算は motionPath を参照。追加した検査は scripts/adaptive-workspace の home-flow、studio-flow、list-flow、control-flow。

## 2026-12-30　Illustroの動きの設計

入力にはその場で反応し、選択の移動は一本の線でつなぐ。手前の面は操作した場所から開き、戻るときは短く引く。絵、ペン先、スライダーの実際の値には遅れを足さない。

| 何が変わるか | 動きと時間 | 実装の入口 |
| --- | --- | --- |
| 押下と確定 | 押した印を90msで縮め、離すと少し大きくして戻す。矢印は操作方向、目・鍵・反転は形で変化を伝える | ui/controlMotion.ts と同名のCSS |
| 選択と移動 | 下線は進行方向にわずかに伸び、280msで次の幅に収まる。押し直すと表示中の位置と長さから進む | ui/motion.ts の glideMark、ui/homeMotion.ts、ui/studioMotion.ts |
| 画面と一覧 | 見出しから内容へ24msずつ、最大48ms遅らせる。作品は下12pxから50msずつ、先頭16枚まで、遅れの上限200ms。列数や並びの変更は残るカードの位置をつなぐ | ui/homeShell.ts、ui/homeMotion.ts、ui/workTransition.ts |
| ダイアログとメニュー | 95%から280msで拡大しながら表示、200msで縮小して消える。閉じた瞬間に入力を返す。一時的な要素の破棄だけを遅らせる | ui/surfaceMotion.ts と同名のCSS、ui/appDialogs.ts |
| 制作パネル | パネルは左右の配置や下端から出入りし、開いたままの切替は中身を220msで送る。スマホの高さ切替は上端の位置から再開する | ui/panelMotion.ts、ui/shellBehavior.ts、ui/adaptive.ts |
| 部分更新 | レイヤーの増減は画面内の行だけ、選択や補正・効果は内容が変わるときだけ動かす。色のスワイプは指を離した後だけ補間 | layers/activity.ts、ui/actionBar.ts、effects/、color/panel.ts |

### 追加時の判断と検査

- 共通の時間、加減速、途中の差し替えは ui/motion.ts に集約。CSS変数も同じ値を使う。継続中の別の操作を止めないよう、要素と動きの種類を組み合わせて中断する。
- 端末かアプリのどちらかが動きの軽減を指定した場合、移動や拡縮を止める。使い方の見本は本人が再生できる。閉じる途中の重ね表示に対応しないブラウザでは通常の閉じ方に戻る。
- 配布用ビルドを新しいブラウザ環境で開き、scripts/adaptive-workspace/ の home-motion.mjs、studio-motion.mjs、control-motion.mjs、surface-motion.mjs で途中位置、連打、終了後の寸法、操作の受付、軽減設定を確認する。panel-motion.mjs と work-transition.mjs で元に戻す操作と作品の往復も確認する。
- Chromiumのウィンドウ幅変更とタッチ入力で確認。実機のAndroid・Chromebookでの負荷と、Safari・Firefoxでの見え方は未確認。

## 2026-12-30　操作の先行表示と中断

- マイ作品の整理は ui/workEdits.ts で作品ごとに順番を管理し、ui/workFeedback.ts で未確定の表示、取消、失敗分だけの再実行を扱う。保存済み一覧は persistence/workGallery.ts が管理。書込完了時に変更を織り込み、古い読込結果で戻らないようにする。作品とその復旧記録はゴミ箱から完全削除を確認するまで残す。保存形式は変更しない。
- ui/workTransition.ts は表示済みで保存版の一致する縮小画像だけを使用。編集や読込を待たせない。画像の差替え、向き・表示位置の不一致、回転、割込では省略・中止する。main.ts の openWork は中止した作品が保存処理を手放した時点で、同じ画面の最後の選択だけを引き継ぐ。
- ui/panelMotion.ts は動きの途中から切り替える。アプリと端末の動きを減らす設定を尊重する。ui/reorderGesture.ts で行の移動中断と誤タップを処理する。layers/activity.ts は実在する対象行に作業状態を付ける。処理前の仮レイヤーを選択したり履歴に追加したりしない。
- 検査は npm run adaptive:check に加え、配布用ビルドで scripts/adaptive-workspace/ の catalog-response.mjs、catalog-feedback.mjs、work-transition.mjs、panel-motion.mjs、brush-motion.mjs、gallery.mjs、brush-list.mjs、accent.mjs を実行。各ファイルにURLを渡し、空のプロファイルを使用する。
- 手元のChromiumで、保存を止めたまま次のフレームに作品の星を表示。通常の登録で一覧を取得する回数は旧版の2回から0回。処理速度の保証値ではない。作品切替の読込中断と保存先切替の中断で、次の作品を開けることを確認した。実機の表示速度や複数端末の同時操作は未確認。


## 2026-12-28 操作画面のアクセントカラー

- ホームの設定と制作画面の歯車は同じ色見本を共有する。標準はローズ。保存済みの選択は維持し、未設定時と「標準に戻す」でローズを使う。単色6種、従来のオーロラ、カスタムから選ぶ。標準に戻しても最後のカスタム色は保持する。端末ごとの設定は ui/accent.ts が `illustro.ui-accent.v1` に保存し、作品や描画色には書き込まない。
- ui/aurora.css の選択線とスライダーに反映。端末の明暗に合わせ、ui/accentContrast.ts で単色の明度だけを補正する。色見本・入力した値は元のまま。警告、透明度の目盛り、描画用の色相や作品のプレビューは独立。オーロラは元の配色を使用する。
- `npm run adaptive:check` と、配布用ビルドに対する `node scripts/adaptive-workspace/accent.mjs <URL>` で確認する。実機の発色とペンの操作感は別途確認。
- [従来の配色と描画準備](product-refinement/phase5/aurora-start.md)に計測条件、残件を記載。

第5次製品改修の[統合記録](product-refinement/phase5/progress.md)、[機能の照合](product-refinement/phase5/feature-audit.md)、[検査と残件](product-refinement/phase5/verification.md)。

第4次製品改修の[制作画面と統合検証](product-refinement/phase4/progress.md)と[実測と残件](product-refinement/phase4/measurements.md)を参照。[第3次](product-refinement/phase3/progress.md)は旧版の記録。製品調整の判断と検証は [product-refinement](product-refinement/progress.md)。画面の共通規則、操作、再測定方法を先に確認する。

2027-01-01以降、対象は `main`。下表の起点は `apps/editor/src/`。対象の関数を検索し、必要な接続だけ main.ts で確認する。過去の UX 経緯は ux-implementation-progress.md、描画の経緯は progress.md、今回の検証は refactoring-progress.md。main の handover は別ブランチの履歴を含む。

## 2026-12-27 移動中の表示と変形の終了

- 元のレイヤーを非表示にする処理と手前の絵の表示が前後し、元の位置にも絵が残る、または両方が消えるコマがあった。変形中は `transform/previewStage.ts` で下の絵・操作中の絵・上の絵を一緒に表示し、元の表示状態を変えない。周囲の絵は開始時に描画済み区画から作り、確定用の画素には使わない。2D 描画でも復元した絵を画面に出すまで待ってから仮表示を外す。
- 台形変形は押した位置からの差分を使い、交差する直前までつかんだ角だけを動かす。移動・引き伸ばしへ戻るときは動かした形を確定してから、その形を次の操作の基準にする。方式を選んだだけでは履歴を増やさない。
- 道具の変更や選択解除で変形を確定する。変形中の重複した「適用」欄を外し、詳細の確定・破棄は残す。描画中は選択がある場合だけ解除ボタンを残す。範囲外の一筆や何も消さなかった操作では通知を出さず、確定失敗は通知する。
- 配布用ビルドで `node scripts/adaptive-workspace/transform-frames.mjs <URL>` を実行。タッチの中断と往復移動を画面の連続画像で調べ、四隅・ブラシへの復帰・選択解除も確認する。Chromium の検査では修正前に28コマ中7コマで二重表示、2コマで欠落。修正後の22コマではともに0。実機 Android での挙動は未確認。マスクや特殊な合成、操作対象にクリッピングした絵の正確な重なりは手を離した後に反映する。

## 2026-12-27 制作中の選択肢と詳細設定

- 効果は開いた時点で一覧を表示する。見本は表示範囲だけを共通の小さな絵で計算する。違いの分かる見本用の値は作品に使わない。効果の破棄は見本に戻し、合成・範囲マスクは精密設定、適用済みの再編集や固定は「…」で扱う。タブレットで調整中は同じ幅の列を使う。
- 塗り方と選択方法は元の値を共有する。選択作成後に演算と保存、塗りの解析後に境界の修正、確定後に色指示を表示する。変形方法と一筆の形状補正は図を添えて選ぶ。スマホの下端7枠は変更しない。
- 定規は使用中の1本、図形は適用した形をそれぞれ保存できる。複数定規や複雑な図形の配置は詳細画面に残す。定規の登録などへ明示的に移るときは前の道具の終了通知で新しい画面を閉じない。
- ブラシの分類と入り抜き、先端の図、色見本、タグ、ロック、画像再編集、整列と均等配置を対象の近くに置く。書体・部分書式・線種・配色・対称描画も確認する。マイ作品・Tips・検索・参考資料・素材・書き出しは現在の絞り込みや対象を表示する。Tipsの手順は ui/homeTips.ts と ui/tipIndex.json を同時に更新する。
- 検査は npm run adaptive:check と、独立した配布用ビルドに対する scripts/adaptive-workspace/local-choices.mjs および context-choices.mjs。後者は描画後の形状補正、効果プレビューの破棄、定規の保存と取消、狭い画面での選択保存と変形を確認する。画面幅の検査は Chromium 上で行い、Android 実機のペン入力や指の感触は別途確認する。

## 2026-12-27 描画中の表示・定規・変形

- 境目・明滅の再修正。拡大中だけ切り出す方式を廃止。保存と履歴は引き続き128px単位。画面では document-presentation.mjs が確定画像と消しゴムの仮表示をそれぞれ一枚に結合し、その後に拡大・回転する。変更部分だけを更新し、移動・回転中も同じ面を維持。描き足しで既存の線の明度が揺れないように、通常の用紙は初めて画素を受け取った時点から表示用の大きさを固定。
- 連続した表示面は1枚あたり最大64MiB。大作品は画面付近を原寸で保持し、表示範囲が上限を超えるときは全体を縦横半分で表示。表示面が失われた場合は保持している区画を表示し、次の更新で再構築する。drawing-host.mjs は未確定の線も一枚に結合し、大きな仮線だけ表示用に縮小。CPU用は cpuTilePresentation.ts で余白を含む隣の画素を結合し、画面の整数座標で分割。いずれも保存画素には使わない。
- Chromium で scripts/adaptive-workspace/display-seams.cjs に制作版URLを渡し、同じ模様の分割あり／なしを同じ画面位置で比較。確定画像と消しゴムの仮画像で各5条件、RGB各成分の差が2を超える画素は修正後0。independent-ink.mjs で確定待ち・半透明・消去・長い対角線も検査。4000px角で最初の線から離れた4筆を追加、Undo、Redoし、最初の線の表示領域320×320で変化した画素は0。実機の合成やメモリ上限は未確認。
- PNG 読み込み後に保存エラーが繰り返された。取り込み結果を保存の起点にして初回の編集番号を1から始める。保存形式は共通のまま。
- 格子・等角・二点／三点透視はペンを置いた点と現在のペン先で方向を選ぶ。境界の2画面px以内は直前の方向を優先し、離すときに最寄りを採用。方向を変えたときだけ同じ一筆の仮描画を作り直す。strokeGuide.test と、方向変更後の1回のUndoで確認。
- 移動・変形の「引き伸ばし」は辺の中央を動かし、反対側を固定。「台形変形」は指を置いた位置からの移動量で、つかんだ角だけを縦横に動かす。ほかの3点は固定し、角が交差する手前で止める。枠、仮表示、確定に同じ座標を使う。quickGeometry.test で4点の連続操作・反転時の遠近変形・交差防止を検査。

## 目的別の入口と検査

| 目的 | 最初に見る場所・責任 | 変更時の確認 |
|---|---|---|
| 初回の白紙・初筆 | documentSetup.ts の newBlankDocument、primeDrawing.ts、main.ts の beginBlankWarmup / activateOpened | documentSetup、blank-start.mjs、first-wet.mjs |
| ペン入力・補正 | brushInput.ts の nativeBrushSensors、brushSurface.ts の sample / lockStrokeGuide / finishStroke。計算は packages/brush-rt/src、湿式は wet/pressure.ts と wet/paint.ts | brushInput、strokeHandoff、strokeGuide、independent-ink.mjs |
| 入力の停止・中断 | 受け渡し前の点は deferredInk.ts、正式な筆跡は strokeHandoff.ts。採色は color/canvasSampler.ts、Alt・E・履歴キーは ui/canvasShortcuts.ts、カーソルとグリッドは ui/canvasViewport.ts | deferredInk、brushSurfaceLifecycle、canvasSampler、canvasShortcuts、first-wet.mjs |
| ブラシや設定を追加 | 標準の構成は studioBrushes.ts、brushStarterPresets.ts、wet/presets.ts。設定は brushEditorModel.ts、brushPresets.ts、workBrushSettings.ts、表示は ui/brushCatalogView.ts | 既存IDを維持。brushDefaults、brushPresets、workBrushSettings、catalogCompatibility |
| 解除後に操作が残る | main.ts の studioCommand の clear → selection/panel.ts の clear / publish / releaseGesture。処理中は selection/jobs.ts、塗り後は selection/editor.ts の paintedAreaActions | selection/jobs、selection/editor、移動→解除→通常描画を反復 |
| 選択の保存・複製 | selection/named.ts が保存範囲、selection/clipboardActions.ts の pasteArtwork が貼り付けと変形への移行。画素は selection/clipboard.ts | selection、拡張検査の複製→移動→Undo |
| 変形の確定・追従 | transform/panel.ts が操作と取消、editor.ts の captureTransform / apply が対象と確定、sources.ts が元画像、history.ts が途中の姿勢の復元。同じディレクトリの layoutEditor.ts は複数層 | selectedMove、sessionValidity、sources、previewReplacement、directTouch、連続確定→Undo |
| 塗り・定規 | fill/panel.ts の directQueue / releaseDocument、fill/pixels.ts。定規の操作点は artwork/canvasRuler.ts の begin / cancel、拘束は artwork/rulerGeometry.ts | fill、canvasRuler、rulerGeometry、ruler.py |
| 履歴を戻せない | main.ts の performHistory / applyHistoryBatch、historyNavigation.ts、controller.ts。比較画面は ui/artworkHistoryPanel.ts、画像は artworkHistoryView.ts | historyNavigation、partialHistoryRestore、first-wet.mjs |
| レイヤーの並べ替え | layers/rows.ts の bindGrip → ui/layerReorder.ts。表示行と複数選択は layers/listState.ts、実際の描画先は controller.selectedLayerId | layers/listState、layerListSignature、逆順・グループ境界・選択先 |
| レイヤー属性・合成 | layers/panel.ts の bindCommands、properties.ts の applyLayerBlend、groups.ts の editGroupStructure。main.ts の changeLayer が履歴と画面を更新 | layerSelection、layerStackRoundTrip、layerThumbnailList、ui/layerCommands |
| 保存エラー・旧形式 | main.ts の queueLatestCommit / prepareWorkSwitch / saveWork、persistence/coordinator.ts、persistence.worker.ts、portable.ts。比較は ui/workComparison.ts | persistence、再読込、旧形式、容量不足時の未保存表示 |
| ホーム・復元画像 | persistence/workGallery.ts が一覧・サムネイル、projectionSchedule.ts が復元の高速化用画像、canvasViews.ts が表示位置。ui/homeShell.ts の refreshResume が再開・復元候補を更新。ui/homeStart.ts で「制作を始める」の下に置き、Tips は常に別枠で表示 | workGallery、canvasViews、projectionSchedule、gallery.mjs で Tips 切替後の作品再開 |
| Tips の動画と表紙 | ui/adaptive.ts の COMPACT_EDITOR_QUERY を描画画面と ui/homeShell.ts で共有。ui/homeVideos.ts が public/tips/ の縦版と -wide 付きの横版を選ぶ。制作元は content/tips-pilot-20261222 の tips/pilot/ | ホームと使い方で幅 679・680、高さ 500・501 の切り替え、停止の維持、絵からレイヤーを選ぶ手順、作品再開 |
| パネルと色 | ui/adaptive.ts、actionBar.ts と同名 CSS、color/model.ts の ForegroundColor。操作の開始・離脱は main.ts の selectCanvasTool / leaveCanvasTool | 画面比較とブラウザのボタン操作 |
| 効果の仮表示 | effects/rasterPanel.ts の invalidate / compute / effectRenderer。対象の取得は main.ts の installRasterEffects、設定順は effects/rasterSettings.ts | rasterFilters、imageEffectResources、同じ効果を再度表示・破棄 |
| この一筆 | ui/strokePanel.ts が表示と取消、interaction/strokeEdit.ts が previewStroke / editStudioStroke と再描画対象の判定。線の計算は interaction/lastResult.ts | strokeSelection、320角で連続変更→反映→Undo |

## 操作の持ち主と取消

- 作品を変更する処理は artworkAccess.ts の run（main.ts の withClipboardAccess）や既存の changeLayer を使う。run は編集対象の固定、履歴と保存への受け渡し、画面の反映と finally での入力復帰を担当。プレビューや通常の筆跡はこの順番待ちに追加しない。
- 選択形状は同じ操作の中で順番に処理。別の操作や解除で SelectionJobs の所有権を失った計算は、結果の反映も新しい入力制限の解除もしない。変形は現在の作品・版・対象・選択を再確認して確定。コピー内容は作品をまたぐが貼り付け位置と変形元画像は作品ごと。
- 描画面を交換するときは releaseSurface で長押し・カーソル・パネルの予約と一筆の仮表示を解放。作品そのものが変わる場合は releaseWorkPreviews で変形・整列・塗り・効果の一時データも解放。履歴や再利用中の GPU の共有画像は個別に破棄しない。
- 層の表示用選択は LayerListState から読み、描画先は controller を通して変更。同作品の縮小画像は一時非表示でも再利用し、旧作品の読取完了は無視する。表示順と内部順が逆である点に注意。
- 分離した状態を main.ts に再定義しない。UI から描画面の内部への実行時 import は禁止。必要な情報だけを型と操作で渡す。レイヤー合成の見本も共通部品を使うため、制作画面・ブラシ一覧・数値欄の CSS は main.ts に記載の順で取り込む。

## 作品保護と共通の境界

- CoreDocument の現在版とレイヤーが作品の正本。編集は controller と Core の取引を通す。表示用タイル、画面の属性、サムネイルから履歴や描画先を復元しない。ブラシ下書きは作品別、色は ForegroundColor、開閉はシェル、選択マスクは選択パネル、変形案は変形パネルが所有。
- 筆跡は入力時点で対象を予約し、受付順に確定。仮表示と正式処理を並行させる。確定前の Undo は保留筆跡、確定後は履歴の移動を扱う。先に版が変わるので検査では historyBusy と画素の両方を見る。失敗時に履歴を初期化せず、復旧処理と保存待ちへの失敗通知を保つ。
- 仮表示は対象作品・描画面・レイヤー・選択または要求番号を処理後にも照合。中断時は予約を止め、古い結果は捨てる。確定記録と保存は捨てない。描画面は BrushSurface.destroy、未取得の描画 Worker は primeDrawing が管理。比較画像 URL はダイアログの close で破棄。
- 作品切替は prepareWorkSwitch で入力・履歴・保存を確認し barrier を待つ。失敗時は元の作品を保持。表示位置を flush し、切替後は projections.reset。復元補助は古い読み出しや書込中の再作成要求を区別する。画像作成の完了を入力条件にしない。作品一覧の初期化では gallery.reset で古い要求と待機を無効にする。
- パッケージからアプリ、保存モジュールから UI、本体モジュールから main.ts の逆参照を禁止。エディタからパッケージは公開入口を使う。Worker の URL は別の実行単位。共通ボタンは ui/toolConfirmation.ts、詳細設定は ui/toolDetails.ts、既存のダイアログは ui/appDialogs.ts を先に確認。

## 最小の検査と配布

1. Node 24。ルートで初回のみ `npm ci --ignore-scripts --no-audit --no-fund`。通常は `npm run adaptive:check`。構造、ブラシの生成、描画基盤テスト、型・未使用、特に重要な操作・保存を検査。特定領域のみならブラシ生成後に apps/editor から `../../node_modules/.bin/vitest run --maxWorkers=2 src/transform` 等。カタログの期待値は旧作品で互換性を確認してから意図的に変更し、自動更新で失敗を隠さない。
2. `npm run -s adaptive:map > /tmp/illustro-map.json` で静的な実行時依存・規模を再生成。型のみ、動的 import、URL 経由の起動先は循環判定外。動的利用・保存ID・代替経路は削除前に別途検索。巨大化は警告のみ。文字列で指定した動的 import は禁止方向を検査。配布用 bootstrap だけが main.ts を遅延起動する。
   - 例として `npm run -s adaptive:map -- --focus=layers/rows.ts#bindGrip` で関数・呼出元候補・代入・依存先を抽出。`#` 以降を省けばファイル内全関数。`--functions` は100行以上の関数を一覧に追加。名前を使った構文解析なので別名や同名の変数はコードで確かめる。
3. 本番相当の確認は、コミット済みの版を別の作業場所へ取り出す。下記はリポジトリのルートから実行。配布時の一時置換を普段の作業場所で行わない。

```bash
tmp=$(mktemp -d)
git worktree add --detach "$tmp/src" HEAD
(cd "$tmp/src" && bash scripts/adaptive-workspace/build.sh)
mkdir -p "$tmp/web/illustro"
ln -s "$tmp/src/apps/editor/dist" "$tmp/web/illustro/adaptive-workspace"
python -m http.server 8181 --bind 127.0.0.1 -d "$tmp/web"
```

4. 別のシェルで Playwright と Chromium を利用。必要なら RT_PLAYWRIGHT_PATH に Playwright パッケージの絶対パス、HANDOFF_CHROMIUM に実行ファイルを指定。変更前を同じ環境で記録してから、サーバーの対象を変更後の dist に切り替える。比較先に個人の作品を使わない。

```bash
url=http://127.0.0.1:8181/illustro/adaptive-workspace/
npm run adaptive:browser -- "$url" test-results/before
# 変更後の配布物に切替後
ADAPTIVE_EXTENDED=1 ADAPTIVE_EDITING=1 npm run adaptive:browser -- "$url" test-results/after test-results/before
node scripts/adaptive-workspace/independent-ink.mjs "$url"
node scripts/adaptive-workspace/first-wet.mjs "$url"
```

EXTENDED は複製・連続変形・履歴画面・オフライン復元・診断。EDITING は一時ツール、キー操作、一筆の再編集、レイヤー操作、効果の破棄、水彩・油彩・毛束。各指定は独立。定規は Python Playwright の `CHROMIUM=実行ファイル python scripts/adaptive-workspace/ruler.py "$url"`。画面差は各色の差が16を超える画素が0.5%以上なら要確認。小さな差でも座標が出たら該当部分を確認。意図した変更は新旧PNGを見てから比較元を更新する。所要時間は自動操作・待ち時間込みで2倍超かつ150ms超の増加を警告。実機の入力遅延ではない。重い検査は手動。

5. main へのアプリ・パッケージ・配布関連ファイルの変更（対象は .github/workflows/adaptive-workspace.yml の paths を参照）で adaptive-workspace.yml が起動。検査失敗時は配布前に停止する。資料や検査スクリプトだけの変更は自動配布されない。対象ディレクトリのみに配布し、Actions の結論と公開 release.json の sourceCommit・storageNamespace、HTML・主要配布ファイルの照合結果を確認する。

## 原因を調べるとき

制作版を `?diagnostics=1#home` で起動し、開発者コンソールで `window.__illustroDiagnostics.report()`、必要な場合だけ `await window.__illustroDiagnostics.copy()`。後者が false ならクリップボードを使用できない。通常起動時には追加しない。診断はその時点の集計と最大16件の異常分類。画像、名前、筆跡、例外本文は出力せず、送信もしない。canonicalBytes は作品の保持データの一部で端末メモリ総量ではない。履歴の操作回数は戻せる段数とは異なる。詳細な開発用 `?perf=1` は空の検査環境専用とし、内部データをそのまま共有しない。


### Tips の全154件の専用プレイヤー（2026-12-27）

- 対象は content/tips-pilot-20261222 の docs/action-workspace/tips/curated-catalog.md で採用した154件。アプリの起点は d9916e0。生成手順と更新単位は制作側 95f788f の tips/pilot/full/README.md を参照。旧動画308本と表紙308枚は過去のコミットに残る。
- apps/editor/src/ui/homeTips.ts と tipIndex.json が一覧と検索を担当。以前の canvas / taper / layers / eraser / save リンクを維持。ホームは優先98件の重み2、他56件は1、端末に保存できる場合は直近20件を除外する。
- ui/tips/player.ts はホームと詳細で一つの再生時計と表示先を共有。非表示時と一時停止中は次フレームを要求しない。端末の動き抑制を尊重する。幅や道具列の配置が変わると最初の操作から再構成する。詳細には再生・停止、先頭、位置変更、対応ブラウザーの全画面表示がある。
- scene.js は選択中の例と画面の種類に必要なコードを読み、時刻からその場面を直接描く。workspace.js がアプリのボタン位置・アイコンを読み、スマホの道具一覧は本体と同じ CSS グリッドで空の枠を測る。編集画面を操作せず、作品や履歴は読まない。通常・スマホ縦・スマホ横の経路は機能ごとのキーで定義。開くまで存在しないパネル等では制作時に測った小さな部品とその中の対象範囲を使う。導線やメニュー内容を変えたら該当経路を再生成する。
- pilots / early / mid / fx / late が個別の実演。塗りつぶしは既知の図形の色を変え、合成・画像処理の結果は制作時に計算する。連続変化には見本間の補間を含む。実演は図解であり処理時間・画素値の基準には使わない。再生側は描画エンジンを呼ばない。個別の表紙ファイルはなく、先頭場面を表紙にも使う。
- 旧配布素材118,162,530バイト。新しい専用コード・手順・素材は ui/tips 全体で約5.4 MB。旧動画は閲覧時取得だったが、今回の小さな素材はビルドのオフライン一覧にも含む。初回オフライン保存には追加の転送がある。
- 検証は npm run adaptive:check と、ビルド後に一時配信先で python scripts/adaptive-workspace/tips.py URL --all --offline --artwork。サービスワーカーの準備後に通信を切り、再読み込みして全経路の各ステップと実演を確認する。URL は末尾に / を付ける。公開先の代表例はオプションなし。CHROMIUM で実行ファイルを指定可能。これは表示・経路・再生の検査で、全端末での画面の一致を保証しない。

#### キャンバス内の作例の分離（起点 0985dab）

- 冒頭の作例に実演の初期フレームを使うと、比較図やボタンの絵が混入する。各モジュールの artwork(id, paint) は独立した作品のキャンバスを返す。見本や図形を実演と共有しても、キャンバスにはツール・見出し・説明・比較パネルを描かない。作品に文字を使う 098 と 100 は例外。
- workspace.js は作例の縦横比を保ち、拡大表示をミニ画面の外に置く。ペンを動かす 003・004・005 は、最初の線の軌跡を trace(u) でポインターと共有する。004 と 005 は radius(u) で太さを渡す。動きを抑える環境で線がまだ見えないときは、描き終えた場面を表紙にする。
- 効果一覧、階調配色、塗り方と設定、投げ縄・楕円の経路を現行の表示に合わせて更新した。制作側の full/paths.py と full/refresh.py を参照。再生成後は使わない部品シートを残さない。
- 154件の元絵に空白や説明文がないか、ペン位置が作品内かを --artwork で検査する。実装時は通常・スマホ縦・スマホ横の計462経路について全手順と実演への切替をビルドしたコードで確認した。画質と操作のつながりは各機能の代表例で別に確認する。

### 制作中によく使う操作の入口（2026-12-28）

- レイヤー上部にマスクと複数選択、下部に画像配置と下へ結合を置く。ui/shellBehavior.ts から既存操作を呼び、選択中や使用不可の状態は元のボタンに合わせる。複数選択中の下部は従来の一括操作に切り替わる。
- ui/actionBar.ts の選択バーは「自動」を維持し、多角形・磁石・色選択を直接選べる。選択後はコピー・切り取り・貼り付け・範囲調整を表示。狭い画面では解除を右端に固定し、横に続くときだけ端をぼかす。スマホの基本操作列は変更しない。
- selection/rangeAdjustment.ts では、つまみを動かしても開始時の範囲から計算する。実行中は次の計算を最後の入力だけに絞る。空になる縮小は適用できない。取消や選択の変更時は古い結果を捨て、適用したときだけ selection/panel.ts の履歴に残す。
- ブラシ使用時の「形状補正」は artwork/strokeCorrection.ts の候補を開く。手ブレ補正や描画処理とは独立。確認時は開いたまま次の線を引き、候補が入れ替わること、補正を切っても手描き線が残ることを確認する。
- 確認手順は多角形の点を戻して閉じる → 範囲調整で数値入力・取消 → 再度調整して適用 → 「選択だけ元に戻す」1回で元の寸法に戻ること。スマホ幅では横スクロール後の解除、数字入力と範囲調整を個別に閉じられることも見る。Android 実機のスタイラス操作は別途確認する。

## 2026-12-31　長時間制作した作品の再開と救出

- マイ作品の「…」から「復元・救出」を開く。読込中にブラウザが終了したときは次の同じ作品の読込時にも案内する。印は中断の可能性だけを示す。手動での再読込や別タブの操作でも案内が出る場合がある。
- 通常の再開は選択した保存の全履歴を検証し、読めないときに古い内容を元作品へ書き戻さない。大きな作品の描画と保存準備は順番に行う。保存先を切り替えるときは読込前の保存先、編集位置、保存件数が現在の一覧と一致するか同じ取引内で確認する。切替失敗時は前の書込先の一致を確かめて戻す。
- 軽量モードは表示用データを省いて標準描画で履歴を再生する。見え方に差が出ることがある。記録が途中で壊れた場合は連続して読めた範囲まで、または前の保存を復元する。いずれも別作品になる。「開かずに作品ファイルに救出」は描画とアプリ内への新規書込を省く。ファイルの作成には履歴が必要。
- 画像からのコピーは履歴や作品本体の読込を行わない。表示用画像の第4版があり、寸法と各レイヤーの対応が確認できる場合の救出手段。選んだ画像の版を固定し、各区画の検査値を確認する。通常の画素、順序、表示状態と不透明度を引き継ぐ。別の時点の画像は明記し、合成、マスク、元の履歴等が残るとは限らない。
- 読込は16記録ずつ、保存準備は16ブロックずつ。新規のアプリ内保存では画素にも検査値を持たせる。旧版の検査値がない画素の同一サイズ破損は検出できない場合がある。大きい保存の起点は records-v1 で共通区画を再利用し、分割して検査後に目次を公開する。旧版の一括・分割保存は読み込み可能。作品ファイルの形式は維持。古いアプリで新しい内部形式を開かないこと。
- 検査は npm run adaptive:check、空のブラウザでの scripts/adaptive-workspace/recovery.mjs、rescue.mjs の通常・--tabs・--quota。recovery.mjs はローカル配信先と使い捨てのブラウザ環境に限定し、末尾の保存記録を壊して元作品の識別子、保存位置と復元結果を検査する。実機の強制終了原因や特定作品の復元可否は別途確認が必要。
