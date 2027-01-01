"""Focused browser scenarios on the built editor. Each invocation uses a fresh profile.
python production-flow.py URL SHA drawing
python production-flow.py URL SHA empty
python production-flow.py URL SHA assets DIRECTORY_FROM_r2-round4-line-fixture.py
"""
import os, sys
from playwright.sync_api import sync_playwright, expect
from PIL import Image
from pathlib import Path
url, expected, scenario = sys.argv[1:4]
assert len(expected) == 40 and scenario in ('drawing', 'assets', 'empty')
errors = []
with sync_playwright() as w:
    b = w.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'])
    p = b.new_page(viewport={'width': 1440, 'height': 900}, locale='ja-JP')
    p.set_default_timeout(30000)
    p.on('pageerror', lambda e: errors.append(str(e)))
    c = p.click
    l = p.locator
    btn = lambda s: p.get_by_role('button', name=s, exact=True)

    def drag(x, y, dx, dy):
        p.mouse.move(x, y)
        p.mouse.down()
        p.mouse.move(x + dx, y + dy, steps=10)
        p.mouse.up()

    def png():
        c('#studioExport')
        with p.expect_download() as d:
            c('#exportRun')
        with Image.open(d.value.path()) as im:
            return im.convert('RGBA')
    try:
        p.goto(url, wait_until='domcontentloaded')
        c('#ihStart', timeout=60000)
        if not l('#ihNewWidth').is_visible():
            c('#ihCanvasSetup > summary')
        p.fill('#ihNewWidth', '720')
        p.fill('#ihNewHeight', '640')
        if scenario == 'empty':
            l('#ihNewEmptyLayers').check()
        c('#ihNewCreate')
        p.wait_for_function("!document.querySelector('#app').inert&&!document.querySelector('#save').disabled", timeout=60000)
        expect(l('#canvas')).to_have_attribute('data-commit', expected)
        if scenario == 'assets':
            c('#commandSearchOpen')
            p.fill('#commandSearchDialog input[type=search]', 'CAP-0608')
            c('.c04-command-run')
            root = l('.c05-asset-panel')
            imp = root.locator('select[aria-label="取り込む素材の種類"]')

            def choose(q, value):
                if q.input_value() == value:
                    return
                name = q.locator('option[value="' + value + '"]').text_content()
                trigger = q.locator('+ .workspace-choice')
                trigger.click()
                l('.workspace-options:popover-open').get_by_role('option', name=name, exact=True).click()
            choose(imp, 'reference')
            root.locator('input[type=file][multiple]').set_input_files([dict(name=f'{n}.png', mimeType='image/png', buffer=(Path(sys.argv[4]) / 'line-art.png').read_bytes()) for n in (1, 2)])
            stars = root.locator('.c05-favorite')
            expect(stars).to_have_count(2)
            for n in range(2):
                stars.nth(n).click()
                expect(stars.nth(n)).to_have_attribute('aria-pressed', 'true')
            filt = root.locator('select[aria-label="素材の絞り込み"]')
            choose(filt, 'favorites')
            stars.first.press('Space')
            expect(stars).to_have_count(1)
            expect(stars.first).to_be_focused()
            stars.first.press('Enter')
            expect(stars).to_have_count(0)
            expect(filt.locator('+ .workspace-choice')).to_be_focused()
            p.keyboard.press('Home')
            p.keyboard.press('Enter')
            expect(stars).to_have_count(2)
            print('PASS asset favorite + keyboard focus')
            root.locator('[data-asset-card]').first.click()
            root.get_by_role('button', name='参考資料として開く').first.click()
            expect(l('.c05-reference-frame')).to_be_visible()
            print('PASS reference', l('.c05-reference-frame').inner_text())
        elif scenario == 'empty':
            expect(l('#studioLayerTarget')).to_contain_text('一筆目で層を作成')
            blank = l('#layersBoxSummary').text_content()
            print('empty', blank, l('#studioLayerTarget').inner_text())
            assert '最初の一筆' in blank
            c('[data-action-id=paint]')
            drag(390, 375, 112, 71)
            expect(l('#canvas')).to_have_attribute('data-committed-strokes', '1')
            assert l('#layersBoxSummary').text_content() != blank
            c('#undo')
            expect(l('#layersBoxSummary')).to_have_text(blank)
            c('#redo')
            expect(l('#canvas')).to_have_attribute('data-committed-strokes', '1')
            print('PASS empty document stroke Undo/Redo')
            first = png()
            c('[data-action-id=smartFill]')
            c('[data-command=repair]')
            p.mouse.click(419, 401)
            expect(l('[data-tool-panel=smartFill]')).to_have_attribute('aria-busy', 'false')
            p.mouse.click(440, 400)
            c('[data-action-id=paint]')
            assert first.tobytes() == png().tobytes()
            print('PASS repair clicks do not paint')
            c('[data-command=test]')
            pad = l('#sharedBrushTestPad canvas')
            pad.scroll_into_view_if_needed()
            rect = pad.bounding_box()
            snap = lambda: pad.evaluate('el=>el.toDataURL()')
            empty = snap()
            drag(rect['x'] + 20, rect['y'] + 22, 90, 41)
            drawn = snap()
            assert empty != drawn
            btn('パッドを消す').click()
            assert snap() == empty
            btn('パッドだけ戻す').click()
            assert snap() == drawn
            assert first.tobytes() == png().tobytes()
            print('PASS independent test pad')
            c('#commandSearchOpen')
            p.fill('#commandSearchDialog input[type=search]', 'CAP-0629')
            c('.c04-command-run')
            toggle = p.get_by_label('画面の描画を軽くする', exact=False)
            toggle.check()
            assert first.tobytes() == png().tobytes()
            toggle.uncheck()
            assert first.tobytes() == png().tobytes()
            print('PASS low load toggle and output unchanged')
        else:
            c('#studioBrush')
            c('[data-brush-id=foundation-pencil]')
            c('[data-action-id=paint]')
            drag(360, 350, 220, 90)
            expect(l('#studioStroke')).to_be_visible()
            original = png()
            c('#studioStroke')
            btn('別レイヤーへ分離').click()
            expect(l('#canvas')).to_have_attribute('data-selected-layer-name', '取り出した一筆')
            assert original.tobytes() == png().tobytes()
            print('PASS separated stroke PNG identical')
            c('[data-action-id=adjust]')
            c('[data-command=transform]')
            move = l('[data-tool-panel=transform]')
            dx = move.get_by_label('横の移動（px）', exact=True)
            dx.fill('24')
            dx.press('Tab')
            move.get_by_role('button', name='変形を適用', exact=True).click()
            expect(move).to_contain_text('変形を適用しました。')
            shifted = png()
            from PIL import ImageChops
            assert ImageChops.offset(original, 24, 0).tobytes() == shifted.tobytes()
            print('PASS exact 24px translation')
            c('#undo')
            expect(l('#redo')).to_be_enabled()
            assert png().tobytes() == original.tobytes()
            c('[data-action-id=adjust]')
            c('[data-command=filters]')
            l('#effectsBoxBody').get_by_label('元の透明度を保つ', exact=True).uncheck()
            btn('レイヤーに適用').click()
            p.get_by_text('レイヤーに反映しました。取り消しや設定の再編集ができます。', exact=True).wait_for()
            assert png().tobytes() != original.tobytes()
            c('#undo')
            expect(l('#redo')).to_be_enabled()
            assert png().tobytes() == original.tobytes()
            print('PASS Gaussian filter + Undo exact')
            c('[data-action-id=shapes]')
            c('[data-command=gradient]')
            point = l('.surface > svg > circle:visible').first
            point.wait_for()
            area = point.bounding_box()
            x = area['x'] + 6
            y = area['y'] + 6
            drag(x, y, 68, -22)
            assert abs(point.bounding_box()['x'] - area['x'] - 68) < 3
            l('[data-tool-panel=shapes]').get_by_role('button', name='適用', exact=True).click()
            expect(l('#canvas')).to_have_attribute('data-selected-layer-name', 'グラデーション')
            image = png()
            assert image.tobytes() != original.tobytes() and image.getpixel((100, 300)) != image.getpixel((620, 300))
            print('PASS gradient dragged and rendered')
            c('[data-action-id=paint]')
            c('[data-command=trail]')
            drag(310, 470, 475, -40)
            strip = l('#studioTrail')
            strip.wait_for()
            colors = strip.locator('button[style]').evaluate_all('els=>els.map(e=>e.title)')
            assert len(set(colors)) > 1, colors
            print('PASS color trail', colors)
            strip.get_by_role('button', name='配色を保存').click()
            expect(l('#status')).to_contain_text('パレットに追加しました')
            strip.get_by_role('button', name='閉じる').click()
            c('[data-action-id=paint]')
            p.mouse.click(430, 440)
            add = btn('上に描画レイヤーを追加')
            add.wait_for()
            p.keyboard.press('Escape')
            expect(l('#canvas')).to_have_attribute('data-selected-layer-name', 'グラデーション')
            p.mouse.click(430, 440)
            add.click()
            expect(l('#canvas')).not_to_have_attribute('data-selected-layer-name', 'グラデーション')
            assert png().tobytes() == image.tobytes()
            print('PASS cancel and safe drawing layer')
        assert not errors, errors
    finally:
        b.close()
