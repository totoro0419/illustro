export function numericUnit(label:string){
 const explicit=label.match(/[（(](px|%|°|倍|個|本|回|秒|ms|dpi|mm|cm|段|点)[）)]/i);
 if(explicit)return explicit[1]!;
 if(/^(線幅|太さ|高さ|幅|文字サイズ|角丸半径|半径)$/.test(label))return 'px';
 if(/倍率/.test(label))return '倍';
 if(/毛束の本数|毛数/.test(label))return '本';
 if(/角度|色相/.test(label))return '°';
 return '';
}
