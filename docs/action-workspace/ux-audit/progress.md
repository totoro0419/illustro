# 操作体験監査の記録

2026-12-25 JST。調査専用 audit/ux-20261225。design/adaptive-workspace の a44d32e24a83b0efd0d090244ee81c6a1841298e から分岐。開始時に変更なし。[公開版](https://totoro0419.github.io/illustro/adaptive-workspace/) の release.json の sourceCommit と一致。保存領域 illustro-adaptive-workspace。対象のコード変更、公開、統合はしない。

## 着手時照合

main の AGENTS.md と handover の README・STATUS、対象の [直近の進捗](../adaptive/progress.md)、[従来の設計判断](../stage8-ui/progress.md)、features.csv・effects.csv、stage5 の経路表を参照。過去の件数・不具合判定は継承しない。公開条件は .github/workflows/adaptive-workspace.yml を確認。現行の phone 判定は幅679px以下または高さ500px以下（ui/adaptive.ts）。以下は調査の記録。

## 操作と棚卸し

隔離クラウド上の Chromium 158.0.8127.0。公開URLを直接開いた。タッチ対応で320×640、390×844、844×390、820×1100、1366×768。指相当のタップ・多点入力、擬似ペン（主に圧0.62）、マウス・Esc。PC幅もタッチ有効の同一環境。実機やWindows Edgeの測定ではない。[再現手順](observations.md)と evidence に代表画面。公開環境の機能・保存処理の置き換えなし。

[画面ごとの要素](screen-controls.csv) は202回の採取。幅・高さと採取内容の等しいものはまとめた。シーン名は観察時の記号。例として guide は定規を狙った際に実際に開いた移動、search は調整の確認で止まった状態。シーン名だけで機能の成功を判定しない。画面中心判定は要素の中央にある最前面要素が自身か子か。0は覆い・スクロール・装飾を含み不具合とは限らない。文字は親の計算値、子の文字や描画ピクセルとは異なる場合がある。ラベル候補は読み上げ名の検査ではない。

[elements.csv](elements.csv) は1366幅での一時点の画面構造。非表示・同機能の別入口・内部の選択欄を含む1885要素。共通の出し方を検討するための索引。DOM（画面を構成する要素）にあるだけでは利用可としない。全てを個別手動検査した数ではない。動的生成・絵の上の操作点は別途観察。[効果設定](effect-fields.csv) は effects/rasterSettings.ts の3群の定義を展開。46種類のうち45種類に計190の引数。FX-115 LUTは数値引数なしで別途素材を使う。旧表155行との違いを記録。36種類とする過去資料をそのまま上限にしない。引数には真偽・色も含む。
