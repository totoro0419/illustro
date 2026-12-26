import {describe,expect,it} from 'vitest';
import {compositeArtworkRegion} from './basicExport';

describe('live artwork region',()=>{
  it('uses visible layers, absolute mask coordinates and cached clip sources',async()=>{
    const data=new Map([
      ['hidden',Uint8Array.of(9,9,9,255,9,9,9,255)],
      ['base',Uint8Array.of(255,0,0,255,255,0,0,0)],
      ['top',Uint8Array.of(0,0,255,255,0,0,255,255)]
    ]);
    const reads:string[]=[];
    const result=await compositeArtworkRegion([
      {surfaceId:'white',visible:true,opacity:1,baseColor:'white'},
      {surfaceId:'hidden',visible:false,opacity:1},
      {surfaceId:'base',visible:true,opacity:1},
      {surfaceId:'top',visible:true,opacity:.5,clipSurfaceId:'base'}
    ],{x:127,y:40,width:2,height:1},async id=>{reads.push(id);return data.get(id)??null;});
    expect(Array.from(result!)).toEqual([128,0,128,255,255,255,255,255]);
    expect(reads).toEqual(['base','top']);
  });

  it('propagates cancellation and refuses missing pixels',async()=>{
    const stack=[{surfaceId:'a',visible:true,opacity:1}],area={x:0,y:0,width:1,height:1};
    const cancelled=new AbortController();cancelled.abort(new Error('cancelled'));
    await expect(compositeArtworkRegion(stack,area,async()=>null,cancelled.signal)).rejects.toThrow('cancelled');
    await expect(compositeArtworkRegion(stack,area,async()=>null)).resolves.toBeNull();
  });
});

it('does not reuse the previous row’s adjustment mask at the 128th tile column',async()=>{
  // Deliberately beyond the ordinary 8192px editor export limit. This lower
  // level region compositor also supports sparse documents wider than that.
  const width=128*128+1;
  const mask={enabled:true,inverted:false,density:1,shape:'rectangle' as const,x:width-1,y:0,width:128,height:128};
  const stops=[0,1].map(at=>({at,color:'#ff0000',midpoint:.5,opacity:1}));
  const blend={mode:'normal' as const,space:'encoded' as const,seed:0,gradientMap:{stops,levels:2,dither:false}};
  const result=await compositeArtworkRegion([
    {surfaceId:'paper',visible:true,opacity:1,baseColor:'white'},
    {surfaceId:'map',visible:true,opacity:1,mask,blend}
  ],{x:0,y:127,width,height:2},async()=>null);
  expect([...result!.slice(width*4-4,width*4+4)]).toEqual([255,0,0,255,255,255,255,255]);
});

it('combines adjustment opacity, pixel mask and clipped alpha across a document tile boundary',async()=>{
  const mask={enabled:true,inverted:false,density:1,shape:'pixels' as const,x:0,y:0,scaleX:1,scaleY:1,tiles:{'1,0':'00','2,0':'80'}};
  const stops=[0,1].map(at=>({at,color:'#ffffff',midpoint:.5,opacity:1}));
  const blend={mode:'normal' as const,space:'encoded' as const,seed:0};
  const cube=btoa(String.fromCharCode(255).repeat(16**3*3));
  const decisions=[
    {...blend,gradientMap:{stops,levels:2,dither:false}},
    {...blend,adjustment:{kind:'brightness' as const,values:[100],cube}},
  ];
  for(const style of decisions){
    const result=await compositeArtworkRegion([
      {surfaceId:'base',visible:true,opacity:1},
      {surfaceId:'lookup',visible:true,opacity:.5,mask,blend:style,clipSurfaceId:'base'}
    ],{x:127,y:3,width:4,height:1},async()=>Uint8Array.of(0,0,0,255, 0,0,0,255, 0,0,0,128, 230,69,200,0));
    expect([...result!]).toEqual([0,0,0,255, 64,64,64,255, 32,32,32,128, 0,0,0,0]);
  }
});
