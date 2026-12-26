# 2026-12-26 内部整理（design/adaptive-workspace）

- 復帰点 f290d68892af184ef2c02453126bd917356adb3d。開始時に未保存変更なし。main の AGENTS・handover は旧時点の横断案内。対象枝の progress と ux-implementation-progress の履歴を維持。
- 調査時 main.ts は 7,755 行（481,016 文字）、BrushSurface 198,207 バイト。優先対象は保存補助・ホームの予約処理と作品別設定。描画本体と履歴の並列経路は既存の検査を活用。型検査の未使用候補 35 件は一括削除しない。
- 変更前の公開用ビルド、代表 12 ファイル 49 テスト、実画面からの描画→Undo→Redo と画素照合。カタログの互換性検査を追加。ブラウザ比較は起点を別 worktree に固定して継続。
