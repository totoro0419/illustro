# 制作中に視線を戻す場所を減らす

2026-12-26。参照した公開教材と製品資料から、繰り返し操作、画面占有、復帰の三点で比較した。競合の内部処理や実機速度については推定しない。

## 視覚設計の根拠

- [Practical UI 公開版 pp.10, 13, 19](https://www.practical-ui.com/practical-ui-preview.pdf#page=10) は同じ領域・近接・連続性を比較する。作品単位は見本と揃った左端、設定のまとまりは項目間隔の差で伝える。背景の面や境界は入力欄、作業領域の切替など、別物と示す必要がある位置に残す。
- [Refactoring UI 公開章](https://refactoringui.com/previews/labels-are-a-last-resort/) は単位や並びで意味が決まる表示値の重複ラベルを省く。作品の寸法表記で採用できる。新規作成の幅・高さなど、入力の意味を間違えうる項目の名前は保つ。
- [WWDC25 のデザイン実演](https://developer.apple.com/videos/play/wwdc2025/359/) と [Apple の基本原則](https://developer.apple.com/design/human-interface-guidelines/design-principles/) を参考に、縮小して眺めた際に作品と次の操作が先に目に入るかを確認する。初回は作成、継続時は既存の作品を優先。機能を小さなメニューに一律に隠すと発見が難しい。
- [Figma UI3 の設計経緯](https://www.figma.com/blog/behind-our-redesign-ui3/) では表示・非表示が自動で切り替わる案は不安定で、座標と寸法の順番変更も習慣を崩した。繰り返す操作は位置を保ち、低頻度の詳細だけを利用者の操作で開く。マウスを重ねるだけでしか出ない機能を作らない。
- [Carbon](https://www.carbondesignsystem.com/building-blocks/foundations/icons/guidelines) と [Fluent 2](https://fluent2.microsoft.design/iconography/) のように隣の文字に合わせて記号を整え、選択に形・太さの差を使う。英字用の寸法をそのまま日本語に当てず、線の密度や実際の字面で確認する。
- [Android の可変レイアウト](https://developer.android.com/develop/adaptive-apps/guides/support-different-display-sizes) は、利用可能な幅による一覧と詳細の切替の参考。狭いときには一列にし、横長でも高さが足りなければ補助領域を縮める。[WCAG 2.2 の操作対象サイズ](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum) の24 CSS pxは例外のある最低基準。頻繁に触る場所は記号自体を大きくしすぎず、その周囲で押せる範囲を確保する。

## 制作中の往復を減らす

以下は公式の公開操作に対する設計判断。競合の処理時間・内部構造は比較していない。

- [Procreate](https://help.procreate.com/procreate/handbook/5.2/brushes/brush-library) の選択済みの筆を再度押して編集、[Concepts](https://concepts.app/en/manual/brushes-and-tools) の見本上で試筆（iOS）は Illustro でも維持。長押しや再タップに気づかなくても設定を開けるボタンを残す。試筆は詳細内の見本置換に限定し、一覧に試筆専用欄を足さない。
- [Fresco](https://helpx.adobe.com/fresco/desktop/draw-paint-animate-and-share/brushes.html) の最近・お気に入り固定、[Infinite Painter](https://docs.infinitestudio.art/painter/brushes/controls/?lang=en) の原本と独立した参照、[ibisPaint](https://ibispaint.com/lecture/index.jsp?lang=ja&no=08) のペンと消しゴムの往復。選択・登録・実際に描いた履歴は目的が違う。星を押しても選択と視点を移さず、実際に使った筆への直帰も残す。[Photoshop](https://helpx.adobe.com/sg/photoshop/desktop/apply-painting-techniques/brushes-presets/create-a-new-preset-brush.html) の保存対象の区別も踏まえ、設定中の値で元の筆は上書きしない。
- [Sketchbook](https://help.sketchbook.com/docs/color-puck) は端末で常設と呼出を分け、[CLIP STUDIO PAINT](https://help.clip-studio.com/ja-jp/manual_jp/090_tablet/シンプルモードとスタジオモード.htm) は表示する機能の段階を選べる。[MediBang](https://medibangpaint.com/use/2015/11/brush-iphone/) の太さ・不透明度、[Affinity](https://www.affinity.studio/help/painting-raster-painting/) の道具別操作など、頻繁な設定を一覧の深い場所へ押し込まない。画面幅に応じて一部を呼び出す。別モードによる機能差は増やさない。
- [Krita](https://docs.krita.org/en/reference_manual/popup-palette.html) のカーソル位置のパレットは移動距離を短くできるが作品を隠す。[Artstudio Pro](https://www.luckyclan.com/artstudiopro/artstudio_pro_manual.pdf#page=16) の自由配置も初期設定に負担がある。[HiPaint](https://www.aige-hipaint.com/support/question/en-us) の手の接触による誤作動の注意も踏まえ、既存の複数指操作に新しい必須操作を重ねない。
- [Figma](https://help.figma.com/hc/en-us/articles/360039832014-Design-prototype-and-explore-layer-properties-in-the-right-sidebar) と [Shapr3D](https://support.shapr3d.com/hc/en-us/articles/7873882619548-Adaptive-user-interface) の選択に合わせた操作、[Blender](https://docs.blender.org/manual/en/5.0/interface/tool_system.html) の道具の記憶、[Resolve](https://www.blackmagicdesign.com/hk/products/davinciresolve/cut/) の全体と詳細の併置を参考に、選択や設定変更で一覧と作品の文脈を失わないことを優先。[Lightroom](https://helpx.adobe.com/lightroom/mobile/share-save-and-export/copy-and-paste-edits-to-photos.html) の選択的な設定コピーのように、他の対象まで意図せず変えない。

- [Krita の色履歴](https://docs.krita.org/en/reference_manual/popup-palette.html) を作画に利用した色に限る発想と、Figma の配置変更で学習した操作が崩れる事例を合わせた。Illustro はレイヤー整理中にも使える上端に直前色を固定する。履歴の順序を変えるのは実際に塗ったとき。狭い端末で指が届きにくい上端への依存は避け、色パネルの履歴を残す。

## 入力、表示、保存

### 描画処理と入力

- [MDN の入力点の取得](https://developer.mozilla.org/ja/docs/Web/API/PointerEvent/getCoalescedEvents) と [web.dev の OffscreenCanvas](https://web.dev/articles/offscreen-canvas) を参照。短時間の動きが一つの通知になるので、対応端末で元の点を取り出し、入力と描画計算を別に進める。表示用の古い要求をまとめても、筆圧や確定に必要な点は捨てない。
- [MDN の WebGL 実装指針](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices) と [Chrome の WebGPU 移行解説](https://developer.chrome.com/docs/web-platform/webgpu/from-webgl-to-webgpu) を参照。GPU からの同期読み出しは未完了の処理を待たせる。画像は可能な限りその場で使い、必要な範囲だけ渡す。確定画素や履歴に必要な読み出しは省けない。新しい描画方式への移行だけでこの制約は解消しない。
- [MDN の画像転送](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas/transferToImageBitmap) を参照。転送元は空になる。継続利用する面と引き渡す画像を区別し、描画済みや古くなった転送画像は最後の利用後に明示的に解放する。
- [web.dev の長い処理の分割](https://web.dev/articles/optimize-long-tasks) と [Chrome の低遅延描画](https://developer.chrome.com/blog/desynchronized) を参照。画面更新までに必要な処理を優先し、まとまった低優先処理は分割できる。微小な単位での待機はかえって割高。画面合成を省く指定は端末や重ね合わせ方によって効果が異なり、途中の空白も露出しうる。全画面での一律適用は避ける。
- [MDN の Canvas 最適化](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas) と [web.dev の反応時間の分解](https://web.dev/articles/optimize-inp/) を参照。変わらない背景と頻繁に変わる筆跡の更新を分ける。操作受付の遅れ、処理自体、画面反映の待ちを分けて扱い、ペンの移動は画面更新間隔と確定待ちも別途確認する。
- 実装への反映は二か所。① WebGL2 が複数レイヤーの筆跡や消しゴムを先に合成して見せるとき、以前は受け取った大きな画像を入力側で区画ごとに何度も描き直していた。区画を直接受け渡す既存の仕組みを再利用し、隣の未確定線まで隠さないよう仮表示では128pxごとに切り出す。② 透明水彩の縁を重ねた表示用の画像を筆先の近くで再利用し、新しく描き換わった範囲だけを更新。顔料の計算、取り消し、保存にはこの画像を流用しない。
