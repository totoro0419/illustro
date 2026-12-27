"""Generate static comparison plates from Illustro's real image effect engine.

Run from tips/pilot with the matching studio checkout and a sibling app checkout:
    esbuild full/engine.js --bundle --outfile=art/full/engine.js
    CHROMIUM=/path/to/chrome python full/bakeFx.py
Requires Playwright and ImageMagick built with WebP. The JS front end does not
import the recording engine. Set TIPS_FX_OUT to override the destination ui/tips.
"""
import base64
import json
import os
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent
dest = Path(os.getenv("TIPS_FX_OUT", root.parents[3]/"app/apps/editor/src/ui/tips"))
plates = dest/"plates/fx"
plates.mkdir(exist_ok=True, parents=True)
entry = dest/"fx.js"
source = (root/"fx.js").read_text()
marker = 'window.demoFx='
assert marker in source
driver = source.split(marker)[0] + (root/"bakeFx.js").read_text() + '\n})()'
ids = sorted(map(int,json.loads((root/"fx.json").read_text())))
pure = {97,98,100,101,102,189}
assert len(ids) == 37 and set(ids).issuperset(pure)
manifest = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/usr/bin/chromium'),
                                args=['--no-sandbox','--disable-gpu','--no-proxy-server'])
    page = browser.new_page()
    page.add_script_tag(path=root.parent/"art/full/engine.js")
    page.add_script_tag(content=driver)
    for i in ids:
        if i in pure: continue
        raw = page.evaluate("id=>bakeEffectPlate(id)",i)
        manifest.append('  %d: %s,' % (i, json.dumps(raw['meta'],ensure_ascii=False,separators=(',',':'))))
        # Keep hard edges, masks and tiny differences exact. On grain/noise
        # samples only, select high-quality compression for photographic detail.
        options = ['-quality','94'] if i in (106,107,125) else ['-define','webp:lossless=true']
        path = plates / f"{i}.webp"
        subprocess.run(['magick','png:-','-strip',*options,'-define','webp:method=4',str(path)],
                       input=base64.b64decode(raw["png"]),check=True)
        print(i,path.stat().st_size,flush=True)
    browser.close()
head, pre = entry.read_text().split('// BEGIN GENERATED PLATES\n')
_, tail = pre.split('// END GENERATED PLATES')
entry.write_text(head+'// BEGIN GENERATED PLATES\n'+'\n'.join(manifest)+'\n// END GENERATED PLATES'+tail)
