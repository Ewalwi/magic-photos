"""No API key: on-device analysis, zoom during coaching, landscape, camera refused."""
import os, subprocess, sys, time
from playwright.sync_api import sync_playwright
from run import FAKE_CAMERA

env = {k: v for k, v in os.environ.items() if not k.startswith('AI_') and k.lower() not in ('http_proxy', 'https_proxy')}
app = subprocess.Popen(['node_modules/.bin/next', 'start', '-p', '3101'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
errors = []
try:
    time.sleep(3)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
        def open_page(script, size):
            c = b.new_context(viewport=size, has_touch=True); c.add_init_script(script)
            page = c.new_page(); page.on('pageerror', lambda e: errors.append(str(e))); page.goto('http://localhost:3101')
            page.get_by_role('button', name='Start shooting').click(); return page
        for name, size in (('portrait', {'width': 390, 'height': 844}), ('landscape', {'width': 844, 'height': 390})):
            page = open_page(FAKE_CAMERA, size)
            page.get_by_role('button', name='Magic: analyse the scene').click()
            page.get_by_role('button', name='Coach me').wait_for(timeout=15000)
            print(name, 'device subjects:', page.locator('[aria-label^="Choose "]').count())
            page.screenshot(path=f'e2e/shots/10-{name}-choose.png')
            page.get_by_role('button', name='Coach me').click()
            zoom = page.locator('video').evaluate("(v) => Math.abs(new DOMMatrix(getComputedStyle(v).transform).a)")
            assert 1 <= zoom <= 2 and (name != 'portrait' or zoom > 1.02), f'{name}: automatic zoom was not appropriate ({zoom})'
            print(name, 'automatic zoom:', round(zoom, 2))
            ins = page.get_by_test_id('instruction'); ins.wait_for(); page.wait_for_timeout(1200)
            print(name, 'instruction:', ins.inner_text())
            page.screenshot(path=f'e2e/shots/11-{name}-coach.png')
            frame = page.get_by_test_id('subject-frame')
            if frame.count():
                before = frame.bounding_box()
                page.get_by_role('button', name='1.5×').click(); page.wait_for_timeout(1200)
                if frame.count():
                    print(name, 'zoom 1.5 width ratio:', round(frame.bounding_box()['width'] / before['width'], 2), '|', ins.inner_text())
                else: print(name, 'after zoom:', ins.inner_text())
            page.get_by_role('button', name='Take photo').click()
            page.get_by_text('done on your phone').wait_for()
            print(name, 'offline advice: ok')
            page.get_by_role('button', name='Edit photo').click()
            page.get_by_role('button', name='Auto enhance').click()
            assert float(page.locator('input[type="range"]').input_value()) > 0, f'{name}: dark photo was not brightened locally'
            print(name, 'local auto enhance: ok')
        denied = open_page("navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); };", {'width': 390, 'height': 844})
        denied.get_by_text('Camera access is off').wait_for(); print('denied state: ok')
        b.close()
finally:
    app.terminate()
print('page errors:', errors); sys.exit(1 if errors else 0)
