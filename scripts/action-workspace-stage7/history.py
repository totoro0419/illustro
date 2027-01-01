"""Compare two local production builds using the same browser and artwork."""
from playwright.sync_api import sync_playwright,expect
import sys,os,json
def run(browser,url,size):
    p=browser.new_page(viewport={'width':1440,'height':900},locale='ja-JP')
    p.set_default_timeout(30000)
    p.on('pageerror',lambda e:print(e,file=sys.stderr))
    c=p.click
    p.goto(url)
    c('#ihStart')
    if not p.is_visible('#ihNewWidth'): c('#ihCanvasSetup > summary')
    for dim in ['Width','Height']:p.fill('#ihNew'+dim,str(size))
    c('#ihNewCreate')
    p.wait_for_function("!document.querySelector('#app').inert&&!document.querySelector('#save').disabled")
    c('#studioLayerTarget')
    for i in range(12):
        c('#addLayerPage')
        expect(p.locator('#layerPageList [data-layer-drop]')).to_have_count(i+2)
    def sample():
        return p.evaluate("""async()=>{const result={};for(const id of ['undo','redo']){
            const button=document.getElementById(id),start=performance.now();
            if(button.disabled)throw Error('disabled '+id);
            button.click();
            if(button.ariaBusy!=='true')throw Error('not admitted');
            do {await new Promise(requestAnimationFrame);
            if(performance.now()-start>60000)throw Error('timeout');
            }while(button.ariaBusy==='true');
            if(!document.getElementById('status').textContent.includes(id==='undo'?'戻しました':'やり直しました'))throw Error(document.getElementById('status').textContent);
            result[id]=Math.round((performance.now()-start)*10)/10;
        }return result;}""")
    results={'px':size,'layers':13,'layer':[sample() for _ in range(3)]}
    p.mouse.move(370,380);p.mouse.down();p.mouse.move(620,530,steps=14);p.mouse.up()
    expect(p.locator('#studioStroke')).to_be_visible()
    p.wait_for_timeout(1400)
    c('[data-action-id=adjust]');c('#studioContext [data-command=transform]')
    panel=p.locator('[data-tool-panel=transform]')
    dx=panel.get_by_label('横の移動（px）',exact=True)
    p.wait_for_timeout(1500);print(size,url,p.locator('#status').text_content(),panel.locator('output').first.text_content(),file=sys.stderr)
    if not dx.is_visible():panel.get_by_role('button',name='変形を始める',exact=True).click(timeout=5000)
    dx.fill('24');dx.press('Tab')
    if url.rstrip('/').endswith('before'):
        panel.get_by_role('button',name='変形を適用',exact=True).click()
        expect(panel).to_contain_text('変形を適用しました。',timeout=120000)
        c('[data-action-id=paint]')
    else:
        c('[data-action-id=paint]')
        expect(panel).to_contain_text('変形を適用しました。',timeout=120000)
        expect(panel).not_to_have_attribute('open','',timeout=120000)
    results['transform']=[sample() for _ in range(3)]
    p.context.close()
    return results
if __name__=='__main__':
    with sync_playwright() as w:
        b=w.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
        for size in map(int,os.getenv('SIZES','768,4000').split(',')):
            for url in sys.argv[1:]:
                print(json.dumps({'build':url.rstrip('/').split('/')[-1],**run(b,url,size)}),flush=True)
