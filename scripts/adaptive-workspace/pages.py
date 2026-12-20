"""Check page isolation on an empty browser profile. Pass a built preview URL."""
import sys
from playwright.sync_api import sync_playwright, expect


def check(page, url):
    page.goto(url)
    page.click('#ihStart')
    if not page.is_visible('#ihNewWidth'):
        page.click('#ihCanvasSetup > summary')
    for dim in ['Width', 'Height']:
        page.fill('#ihNew' + dim, '1000')
    page.click('#ihNewCreate')
    page.wait_for_function("!document.querySelector('#app').inert && !document.querySelector('#save').disabled")
    stack = page.locator('#boxStack')
    boxes = stack.locator(':scope > .workspace-box:visible')
    page.click('#studioColor')
    expect(boxes).to_have_count(1)
    expect(boxes).to_have_attribute('data-box-id', 'right.color')
    top = stack.evaluate('e=>{e.scrollTop=e.scrollHeight;return e.scrollTop}')
    assert top > 0
    page.click('#studioBrush')
    expect(boxes).to_have_attribute('data-box-id', 'right.brush')
    assert stack.evaluate('e=>e.scrollTop') == 0
    page.click('#studioColor')
    page.wait_for_function("top=>Math.abs(document.querySelector('#boxStack').scrollTop-top)<2", arg=top)
    page.click('#studioBrush')
    page.click('.brush-catalog button[aria-pressed=true]')
    tabs = page.locator('.brushSections button')
    expect(tabs).to_have_count(9)
    for i in range(9):
        tabs.nth(i).click()
        expect(tabs.nth(i)).to_have_attribute('aria-pressed', 'true')
        assert page.locator('.workspace-details-body:visible input:visible,.workspace-details-body:visible button:visible').count() > 9
    page.click('.workspace-details-pane:visible .workspace-detail-back')
    expect(tabs.first).to_be_hidden()
    page.click('#studioLayerTarget')
    page.click('#addLayerPage')
    page.click('[data-layer-command=duplicateLayer]')
    expect(page.locator('#layerPageList .layer-row')).to_have_count(3)
    page.click('#sheetClose')
    expect(page.locator('#rightDock.open')).to_have_count(0)
    page.set_viewport_size(dict(width=1280, height=800))
    dock = page.locator('#rightDock')
    for i in range(12):
        page.click('#morePages')
        page.locator('#pageIndex button').nth(i).click()
        expect(boxes).to_have_count(0 if i == 0 else 1)
        if i == 0:
            expect(page.locator('#layerPage')).to_be_visible()
        else:
            expect(boxes.locator('.box-body').first).to_be_visible()
            assert boxes.get_attribute('data-box-id') == dock.get_attribute('data-box')
    page.click('#workspaceLayers')
    page.click('#transform')
    expect(dock).to_have_attribute('data-panel', 'documentBox')
    page.click('#paint')
    expect(dock).to_have_attribute('data-panel', 'layers')
    page.click('#transform')
    page.click('#colorPage')
    page.click('#paint')
    expect(dock).to_have_attribute('data-panel', 'colorBox')


if __name__ == '__main__':
    with sync_playwright() as driver:
        browser = driver.chromium.launch()
        check(browser.new_page(viewport=dict(width=390, height=844), has_touch=True, is_mobile=True, locale='ja-JP'), sys.argv[1])
        browser.close()
