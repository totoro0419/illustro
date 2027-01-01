# 参照資料と製品判断

以前の [画像処理・表示の比較](../phase3/engine-research.md) と [設計の比較](../phase3/design-research.md) を継承。各分野から原典へ移れるようにした。比較したのは公開仕様や制作工程。各社の内部実装を推定して同じ性能が出たとみなしていない。

|制作の問題|調べた方式と採否|
|---|---|
|震えを消しながら角を残す|[ペン入力の研究と数値](stroke-quality.md)。入力間隔を含めて計算し、方向の揃った手前の動きを検出する。予測点をそのまま確定せず、旧作品の係数も保持。|
|紙目、境界、絵具が切れる瞬間|[水彩と混色の比較](brush-quality.md)。Krita、Fresco、Rebelle、Procreate、顔料研究等を比較。太い筆の疎な数点の採色を改善。物理流体の常時更新と全色の顔料変換は、既存の色・結果・負荷を一度に変えるため見送った。|
|領域と線端|[塗り比較](fill-quality.md)。ibisPaint、CLIP STUDIO、Kritaと線画接続の研究。形と接線で閉じる場合と開ける場合を分け、通常の塗りで利用者に判断の切替を迫らない。|
|細い選択と編集後の画質|[編集と合成](editing.md)。選択の境界でだけ必要になる計算と、単純な移動で省ける計算を分けた。|
|色と層を行き来する|[プロの着彩](https://tips.clip-studio.com/en-us/articles/915)、[衣服](https://tips.clip-studio.com/en-us/articles/1232)、[色履歴](https://help.clip-studio.com/en-us/manual_en/300_color/Color_History_palette.htm)、[ibisPaint のカラーウィンドウ](https://ibispaint.com/lecture/index.jsp?lang=ja&no=11)。色を探す操作を現在の描画先から絞る案を採用。[判断](innovations.md)。|
|明るい画面と色判断|[Affinity の背景グレーと UI ガンマ](https://s3-eu-west-1.amazonaws.com/affinity-docs/help/designer/English.lproj/pages/Workspace/uiAppearance.html)、[DaVinci Resolve の UI とビューワーの背景](https://documents.blackmagicdesign.com/UserManuals/DaVinci_Resolve_20_Reference_Manual.pdf#page=111)、[Lightroom Classic の減光](https://helpx.adobe.com/lightroom-classic/desktop/workspace/workspace-basics.html)。絵のすぐ外の無彩色と操作面の明るさを別々に評価。暗くするだけの案は不採用。|
|学び直しを避ける|[Figma UI3 の変更判断](https://www.figma.com/blog/our-approach-to-designing-ui3/)、[Photoshop の環境設定](https://helpx.adobe.com/photoshop/desktop/get-started/settings-and-preferences/adjust-preferences.html)、[Procreate の表示と操作](https://help.procreate.com/procreate/handbook/interface-gestures/interface)。操作の位置と指の使い方を維持。強調の面積と明度差を変えた。[配色比較](interaction.md)。|
|裏の仕事を途中で打ち切れるか|[WebGL の推奨事項](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices)、[完了を調べる fenceSync](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/fenceSync)、[Krita のメモリと履歴](https://docs.krita.org/en/reference_manual/preferences/performance_settings.html)。補助画像だけ中断できるようにし、正式な画素と履歴を維持。[表示と計測](engine-performance.md)・[作品保護](reliability.md)。|

WebGPU の一律強制、全描画の WASM 移行、ベクトル全体の再構成は見送った。入力と同時の停止を一つの計算だけには帰せず、端末の対応範囲・既存の復元経路まで変えて得られる効果は未立証。既存ソフトの素材や実装は流用していない。上記以外の製品を含む総合順位と実機での速度差は未評価。
