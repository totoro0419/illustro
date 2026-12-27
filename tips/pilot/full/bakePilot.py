"""Build the five seascapes and five effect examples from the pilot drawings.

From tips/pilot, build art/full/engine.js as in full/README.md and run
  APP=/path/to/app CHROMIUM=/path/to/chromium python full/bakePilot.py
The player decodes only the selected example. No engine or pixel buffers run
in the player. This script also checks the nine colours used in TIP-059.
"""

import os
from base64 import b64decode
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
app = Path(os.environ.get('APP', root.parents[2] / 'app'))
dest = app / 'apps/editor/src/ui/tips/plates/pilot'
examples = {
    'star': 'icon',
    'blur-first': 'fx(false)',
    'edge-first': 'fx(true)',
    'half': 'partial(100,true)',
    'soft': 'partial(30,false)',
    'sea': 'sea',
    'flowers': 'lens(84)',
    'boat': 'lens(60)',
    'beacon': 'lens(18)',
    'iris': 'lens(60,3)',
}


def check_palette(page):
    # The same diagonal band as in blocks.js crosses three flat colours.
    palette = page.evaluate("""() => ['multiply','linear-dodge','overlay'].map(mode=>
      ['ef7851','343866','259d9b'].map(hex=>{
        const dst=new Uint8ClampedArray(hex.match(/../g).map(c=>parseInt(c,16)).concat(255))
        mixTip(dst,0,[255,173,74,255],.72,{mode,space:'encoded',seed:1},0,0)
        return '#'+[...dst.slice(0,3)].map(v=>v.toString(16).padStart(2,'0')).join('')
      }))""")
    source = (dest.parents[1] / 'pilots.js').read_text()
    if any(str(row).replace(' ', '') not in source.replace(' ', '') for row in palette):
        raise ValueError(f'Update compare() in pilots.js with the new palette {palette}')


if __name__ == '__main__':
    dest.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'),
            args=['--disable-gpu', '--no-sandbox', '--no-proxy-server'])
        page = browser.new_page()
        for src in ['art/full/engine.js', 'art.js', 'fx.js']:
            page.add_script_tag(path=str(root / src))
        check_palette(page)
        for label, formula in examples.items():
            raw = page.evaluate('(' + formula + ').toDataURL("image/webp",.93).split(",")[1]')
            data = b64decode(raw)
            if data[8:12] != b'WEBP':
                raise ValueError(f'Failed to encode {label}')
            (dest / (label + '.webp')).write_bytes(data)
            print(label, len(data), flush=True)
        browser.close()
