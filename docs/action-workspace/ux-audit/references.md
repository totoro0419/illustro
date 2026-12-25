# 同じ目的を他のアプリではどう扱うか

2026-12-25 閲覧。公式マニュアルの操作記述に限る。他社製品の実機評価・所要時間の比較はしていない。「利点・難点」は本監査での設計判断。

|出典と確認した操作|利点と限界|Illustroへの決定|
|---|---|---|
|[ibisPaint 直線定規](https://ibispaint.com/lecture/index.jsp?lang=ja&no=43) は角度と位置を別の点で動かす。[描画ツールの直線](https://ibispaint.com/lecture/index.jsp?lang=ja&no=51)は別入口でオフを選ぶ|絵の上で方向を合わせられる。一回線を引くつもりで継続する補助を選ぶと次の線にも影響する|R01–02。調整点は残し、直線定規は一つの状態に集約。単発線は図形内の両端点付き線分。オフ専用の階層を増やさない|
|[Procreate Handbook 5.1 QuickMenu](https://help.procreate.com/procreate/handbook/5.1/interface-gestures/quickmenu) は呼出操作と放射状の6枠を設定できる|位置を覚えれば選びやすい。指描きと同じ単指タップを使うと誤発動し得る|T01・T04。位置を学習できることを採用。既存の5個の隅操作を活かし（6枠の別メニューは停止中）、スマホの描画面に新しい円形メニューを重ねない|
|[CLIP STUDIO PAINT PRO/EX クイックアクセス](https://help.clip-studio.com/ja-jp/manual_jp/690_interface/%E3%82%AF%E3%82%A4%E3%83%83%E3%82%AF%E3%82%A2%E3%82%AF%E3%82%BB%E3%82%B9%E3%83%91%E3%83%AC%E3%83%83%E3%83%88%E3%80%90PRO__47_EX%E3%80%91.htm) は道具・命令・色などをセットに登録できる|複数のパネルを往復しなくて済む。セットが自動で変わると同じ位置の結果を保証できない|T04・H04。登録済みの行き先を保持。編集時に実際に表示される配置を先に見せる。制作状況だけで登録を並べ替えない|
|[Krita Pop-up Palette](https://docs.krita.org/en/reference_manual/popup-palette.html) はタグのブラシと使用色の履歴を同じ場所に出す|筆と色を交互に使うときに探し直さずに済む。小画面では円周に多数の候補を置くと狭い|C02・B01。色パネルの上側に直近色、隣の既存ブラシ入口に最近の筆を残す。共通の大パネルへの統合は見送る|
|[Adobe Fresco Touch Shortcut](https://helpx.adobe.com/fresco/desktop/introduction/getting-started-with-user-interface.html) は押している間の動作とダブルタップでの固定を分け、固定中は中央の色を変える|一時利用後の戻し忘れを防げる。両手を使えない状況や固定の見落としが弱点|B05・G01。既存の切替ボタンで一時消去を選べるようにし、押し続けなくてもタップ切替が使える。固定と一時を形でも区別。ダブルタップを必須にしない|

判断の根拠は各製品の採用数ではなく、[実際に生じた操作のずれ](observations.md)を、今の縦列・下部7操作・右パネルのまま減らせるかどうか。第三者の画像や作品は転載しない。
