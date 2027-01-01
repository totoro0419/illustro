import {it,expect} from 'vitest';
import {feedback} from './feedback';
import {numericUnit} from './numericEditing';

it('keeps actionable results while silencing visible edits',()=>{
  for(const message of ['線を作品に反映しました。','Layer 1を追加して選択しました。','前の状態に戻しました。','合成モードを加算に変更しました。'])
    expect(feedback(message)).toBe('quiet');
  for(const message of ['内容はロック中です。','保存に失敗しました。','内容を確認してください。','レイヤーを変更できませんでした。','作品を保存しました。','PNGを書き出しました。','クリップボードにコピーしました。'])
    expect(feedback(message)).not.toBe('quiet');
  expect(feedback('作品を保存しています。')).toBe('pending');
  expect(feedback('画像を書き出しています。描画は続けられます。')).toBe('pending');
  expect(feedback('変形を計算しています。')).toBe('pending');
});
it('keeps explicit units and leaves unlabelled scale values alone',()=>{
  expect(['横（px）','色相','強さ（%）','横の倍率','明るさ','段階（段）'].map(numericUnit)).toEqual(['px','°','%','倍','','段']);
});
