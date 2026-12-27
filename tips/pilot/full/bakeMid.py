"""Bake only the 400 px blend swatches for Tips 60–66, not the animation.

From tips/pilot, run the engine build in full/README.md, then
    CHROMIUM=/path/to/chromium python full/bakeMid.py
The app checkout may be supplied with APP. Production never imports the engine.
"""
from base64 import b64decode, b64encode
import subprocess
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
app = Path(os.environ.get('APP', root.parents[2] / 'app'))
dest = app / 'apps/editor/src/ui/tips/plates/mid'

# Reuse the pilot's compositing inputs, colors and blend settings exactly.
# The private swatch cache is exposed only on the empty recording page.
pilot = (root / 'full/mid.js').read_text()
cache = 'const samples=new Map();'
assert pilot.count(cache) == 1
pilot = pilot.replace(cache, 'const samples=window.bakeSamples=new Map();')

def bake(page, number):
    raw = page.evaluate("""id => {
      const stage = document.createElement('canvas');
      stage.width = 960; stage.height = 600;
      bakeSamples.clear();
      demoMid(stage.getContext('2d'), id, 5, () => {});
      const n = bakeSamples.size;
      if (n !== ([62,64,65].includes(id) ? 5 : 4)) throw Error('unexpected samples');
      const sheet = document.createElement('canvas');
      sheet.width = n * 400; sheet.height = 400;
      const ctx = sheet.getContext('2d', {willReadFrequently:true});
      for (let i=0; i<n; i++) {
        const artwork = bakeSamples.get(id + ':' + (i-1));
        ctx.drawImage(artwork, 400*i, 0);
      }
      window.referenceSheet = ctx;
      return sheet.toDataURL('image/png').split(',')[1];
    }""", number)
    data = subprocess.check_output([
        'ffmpeg','-v','error','-i','pipe:0','-c:v','libwebp','-lossless','1',
        '-compression_level','6','-pix_fmt','bgra','-f','webp','pipe:1'
    ], input=b64decode(raw))
    page.evaluate("""async data => {
      const ctx = referenceSheet;
      const sheet = ctx.canvas;
      const url = 'data:image/webp;base64,' + data;
      const decoded = new Image();
      decoded.src = url;
      await decoded.decode();
      const pixels = () => ctx.getImageData(0,0,sheet.width,400).data;
      const original = pixels();
      ctx.clearRect(0,0,sheet.width,400);
      ctx.drawImage(decoded,0,0);
      if (pixels().some((v,j)=>v!==original[j])) throw Error('not lossless');
      delete window.referenceSheet;
    }""", b64encode(data).decode('ascii'))
    return data

if __name__ == '__main__':
    dest.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
            args=['--no-sandbox', '--disable-gpu', '--no-proxy-server'])
        page = browser.new_page()
        page.add_script_tag(path=str(root / 'art/full/engine.js'))
        page.add_script_tag(content=pilot)
        for number in range(60,67):
            data = bake(page, number)
            (dest / f'{number}.webp').write_bytes(data)
            print(number, len(data), flush=True)
        browser.close()
