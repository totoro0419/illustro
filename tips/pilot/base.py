import subprocess,atexit,time
srv=subprocess.Popen(["python","-m","http.server","8875","-b","127.0.0.1","-d","studio/apps/editor/dist"],stderr=subprocess.DEVNULL);atexit.register(srv.terminate)
from playwright.sync_api import sync_playwright
import os,base64,math
pw=sync_playwright().start()
b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),args=['--no-proxy-server','--no-sandbox','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
def page(scale=1):
 p=b.new_page(device_scale_factor=scale,viewport={'width':1400,'height':930},service_workers="block",has_touch=True,locale="ja-JP")
 p.set_default_timeout(18000)
 p.on('pageerror',lambda e:print('error',str(e)[:180]))
 p.goto('http://127.0.0.1:8875')
 p.click('#ihStart')
 if not p.is_visible('#ihNewWidth'):p.click('#ihCanvasSetup > summary')
 for dim in ['Width','Height']:p.fill('#ihNew'+dim,'600')
 p.click('#ihNewCreate')
 p.wait_for_function("!document.querySelector('#app').inert && !document.querySelector('#save').disabled")
 p.wait_for_function('getTip().surface && !getTip().surface.busy && !getTip().surface.inputBarrier')
 p.wait_for_timeout(750)
 return p
