# 性能改善PR124 差分確認

旧R2 `b6170f6137749b57550c1ca0cf190a7bcefe57e3` → `dfbb1fe4603ba76c808471dd4c84dd090bb4f802`。変更7アプリファイルを静的確認。

- main.ts：初期化、ブラシ同期、スクロール、処理状態。
- persistence/chunkFingerprint.ts：コピー削減。
- persistence/coordinator.ts：保存状態・初期化の並行処理。
- persistence/persistence.worker.ts：既存サムネイルBlob利用。
- persistence/workLibrary.ts：64件ごとの読み出し。
- ui/home.css：読み込み表示、動き抑制、カード描画。
- ui/homeShell.ts：分割表示、要求世代、カード再利用、下書き先読み。

明示的な機能削除は差分に見当たらない。作品切替、保存、復元、ハッシュ、サムネイル、全作品取得、フィルタ、古い応答の無効化の回帰動作は未検証。
