export type Scene = {poster:number; duration:number; render(seconds:number):void};
export type Layout = 'phone'|'side'|'wide';
export function createScene(canvas:HTMLCanvasElement,id:number,layout:Layout,signal:AbortSignal):Promise<Scene>;
