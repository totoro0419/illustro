# 制作版の開発地図

2026-12-26、対象は `design/adaptive-workspace`。下表の起点は `apps/editor/src/`。対象の関数を検索し、必要な接続だけ main.ts で確認する。過去の UX 経緯は ux-implementation-progress.md、描画の経緯は progress.md、今回の検証は refactoring-progress.md。main の handover は別ブランチの履歴を含む。

## 目的別の入口と検査

| 目的 | 最初に見る場所・責任 | 変更時の確認 |
|---|---|---|
| 初回の白紙・初筆 | documentSetup.ts の newBlankDocument、primeDrawing.ts、main.ts の beginBlankWarmup / activateOpened | documentSetup、blank-start.mjs、first-wet.mjs |
| 描画・筆圧・補正 | brushInput.ts の nativeBrushSensors → brushSurface.ts の sample / finishStroke → strokeHandoff.ts。線の計算は packages/brush-rt/src、湿式は wet/pressure.ts と wet/paint.ts | brushInput、strokeHandoff、wet、independent-ink.mjs |
| ブラシ設定を追加 | brushEditorModel.ts、brushPresets.ts、workBrushSettings.ts の workBrushSession。標準は brushStarterPresets.ts と wet/presets.ts。UI は ui/brushCatalogView.ts | brushDefaults、brushPresets、workBrushSettings、catalogCompatibility |
| 選択解除・複製 | ui/actionBar.ts → main.ts の studioCommand の clear / pasteArtwork → selection/panel.ts の installSelectionWorkbench、selection/clipboard.ts | selection、拡張ブラウザ検査で複製後のUndo |
| 変形の追従 | transform/panel.ts、dragPreview.ts、previewReplacement.ts、sessionValidity.ts。確定時は main.ts の installTransformPanel の接続先も確認 | selectedMove、sessionValidity、previewReplacement、directTouch |
| 塗り・定規 | fill/panel.ts の directQueue と fill/pixels.ts、artwork/rulerGeometry.ts と brushSurface.ts の beginRuler / cancelRulerDrag | fill、rulerGeometry、ruler.py |
| 履歴を戻せない | main.ts の performHistory / applyHistoryBatch、historyNavigation.ts、controller.ts。比較画面は ui/artworkHistoryPanel.ts、画像は artworkHistoryView.ts | historyNavigation、partialHistoryRestore、first-wet.mjs |
| レイヤーと合成 | main.ts の changeLayer / renderLayers、ui/layerListSignature.ts、layerReorder.ts。選択先は controller.selectedLayerId | layerSelection、layerStackRoundTrip、ui/layerCommands |
| 保存エラー・旧形式 | main.ts の queueLatestCommit / prepareWorkSwitch / saveWork、persistence/coordinator.ts、persistence.worker.ts、portable.ts。比較は ui/workComparison.ts | persistence、再読込、旧形式、容量不足時の未保存表示 |
| ホーム・復元画像 | persistence/workGallery.ts が一覧・サムネイル、projectionSchedule.ts が復元の高速化用画像、canvasViews.ts が表示位置。画面は ui/homeShell.ts | workGallery、canvasViews、projectionSchedule、ブラウザ検査 |
| パネルと色 | ui/adaptive.ts、actionBar.ts と同名 CSS、color/model.ts の ForegroundColor。操作の開始・離脱は main.ts の selectCanvasTool / leaveCanvasTool | 画面比較とブラウザのボタン操作 |
| 効果・この一筆 | effects/rasterSettings.ts が保存順、rasterPanel.ts が編集。main.ts の renderStrokeDraft / clearStrokeDraft / applyStrokeEdit が一筆の仮表示・取消・反映 | rasterFilters、catalogCompatibility、直前の筆跡の再編集と取消 |

## 守る境界と寿命

- CoreDocument の現在版とレイヤーが作品の正本。編集は controller と Core の取引を通す。表示用タイル、画面の属性、サムネイルから履歴や描画先を復元しない。ブラシ下書きは作品別、色は ForegroundColor、開閉はシェル、選択マスクは選択パネル、変形案は変形パネルが所有。
- 筆跡は入力時点で対象を予約し、受付順に確定。仮表示と正式処理を並行させる。確定前の Undo は保留筆跡、確定後は履歴の移動を扱う。先に版が変わるので検査では historyBusy と画素の両方を見る。失敗時に履歴を初期化せず、復旧処理と保存待ちへの失敗通知を保つ。
- 仮表示は対象作品・描画面・レイヤー・選択または要求番号を処理後にも照合。中断時は予約を止め、古い結果は捨てる。確定記録と保存は捨てない。描画面は BrushSurface.destroy、未取得の描画 Worker は primeDrawing が管理。比較画像 URL はダイアログの close で破棄。
- 作品切替は prepareWorkSwitch で入力・履歴・保存を確認し barrier を待つ。失敗時は元の作品を保持。表示位置を flush し、切替後は projections.reset。復元補助は古い読み出しや書込中の再作成要求を区別する。画像作成の完了を入力条件にしない。作品一覧の初期化では gallery.reset で古い要求と待機を無効にする。
- パッケージからアプリ、保存モジュールから UI、本体モジュールから main.ts の逆参照を禁止。エディタからパッケージは公開入口を使う。Worker の URL は別の実行単位。共通ボタンは ui/toolConfirmation.ts、詳細設定は ui/toolDetails.ts、既存のダイアログは ui/appDialogs.ts を先に確認。

## 最小の検査と配布

1. Node 24。ルートで初回のみ `npm ci --ignore-scripts --no-audit --no-fund`。通常は `npm run adaptive:check`。構造、ブラシの生成、描画基盤テスト、型・未使用、特に重要な操作・保存を検査。特定領域のみならブラシ生成後に apps/editor から `../../node_modules/.bin/vitest run --maxWorkers=2 src/transform` 等。カタログの期待値は旧作品で互換性を確認してから意図的に変更し、自動更新で失敗を隠さない。
2. `npm run -s adaptive:map > /tmp/illustro-map.json` で静的な実行時依存・規模を再生成。型のみ、動的 import、URL 経由の起動先は循環判定外。動的利用・保存ID・代替経路は削除前に別途検索。巨大化は警告のみ。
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
ADAPTIVE_EXTENDED=1 npm run adaptive:browser -- "$url" test-results/after test-results/before
node scripts/adaptive-workspace/independent-ink.mjs "$url"
node scripts/adaptive-workspace/first-wet.mjs "$url"
```

拡張は複製・変形・履歴画面とオフライン復元、診断を追加。定規は Python Playwright の `CHROMIUM=実行ファイル python scripts/adaptive-workspace/ruler.py "$url"`。画面差は各色の差が16を超える画素が0.5%以上なら要確認。意図した変更は新旧PNGを見てから比較元を更新する。所要時間は自動操作・待ち時間込みで2倍超かつ150ms超の増加を警告。実機の入力遅延ではない。重い検査は手動。

5. 対象枝への apps、packages、公開用 build.sh または対象 workflow の変更で adaptive-workspace.yml が起動。検査失敗時は配布前に停止する。資料や検査スクリプトだけの変更は自動配布されない。対象ディレクトリのみに配布し、Actions の結論と公開 release.json の sourceCommit・storageNamespace、HTML・主要配布ファイルの照合結果を確認する。

## 原因を調べるとき

制作版を `?diagnostics=1#home` で起動し、開発者コンソールで `window.__illustroDiagnostics.report()`、必要な場合だけ `await window.__illustroDiagnostics.copy()`。後者が false ならクリップボードを使用できない。通常起動時には追加しない。診断はその時点の集計と最大16件の異常分類。画像、名前、筆跡、例外本文は出力せず、送信もしない。canonicalBytes は作品の保持データの一部で端末メモリ総量ではない。履歴の操作回数は戻せる段数とは異なる。詳細な開発用 `?perf=1` は空の検査環境専用とし、内部データをそのまま共有しない。
