"""End-to-end check in real Chrome. Test-only doubles: a steerable canvas camera and a
stand-in AI provider. Run `npm run build` first, then `python3 e2e/run.py`."""
import json, os, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright

box = lambda cx, cy, w, h: dict(x=cx - w / 2, y=cy - h / 2, width=w, height=h)

class Provider(BaseHTTPRequestHandler):
    def do_POST(self):
        prompt = self.rfile.read(int(self.headers['content-length'])).decode()
        if 'reviewing a photo' in prompt:
            reply = {"headline": "Test feedback from the stand-in provider.", "tips": ["Try a closer composition."]}
        else:
            s = box(.5, .5, .248, .156)
            reply = {"scene_description": "Test scene", "selected": 0, "subjects": [
                {"label": "Painted box", "bbox": s, "target_bbox": box(.66, .40, .31, .195), "photography_tip": "Leave space on the left", "zoom_recommendation": 1, "composition": "thirds", "confidence": .9},
                {"label": "Red disc", "bbox": box(.2, .26, .2, .09), "target_bbox": box(.35, .35, .2, .09), "photography_tip": "", "zoom_recommendation": 1, "composition": "thirds", "confidence": .5}]}
        body = json.dumps({"choices": [{"message": {"content": json.dumps(reply)}}]}).encode()
        self.send_response(200); self.send_header('content-type', 'application/json'); self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass

FAKE_CAMERA = """
window.cam = { x: 0, y: 0, z: 1, hide: false };
const c = document.createElement('canvas'); c.width = 1440; c.height = 1920;
const g = c.getContext('2d');
let s = 11; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
const bg = Array.from({length: 500}, () => [r()*3000-800, r()*3600-900, 30+r()*130, 40+r()*60]);
const dots = Array.from({length: 70}, () => [r()*200-100, r()*280-140, 8+r()*28, r()*360]);
function draw() {
  const k = window.cam;
  g.setTransform(1,0,0,1,0,0); g.fillStyle = '#4a4f55'; g.fillRect(0,0,1440,1920);
  g.translate(720, 960); g.scale(k.z, k.z); g.translate(-k.x, -k.y);
  for (const [x,y,d,l] of bg) { g.fillStyle = `hsl(210 8% ${l/2}%)`; g.fillRect(x-720, y-960, d, d*0.6); }
  g.fillStyle = '#b92f2f'; g.beginPath(); g.arc(-266, -461, 80, 0, 7); g.fill(); g.fillStyle = '#f4d0c0'; g.fillRect(-300, -480, 60, 30);
  if (!k.hide) { g.fillStyle = '#e9d8a6'; g.fillRect(-110,-150,220,300);
    for (const [x,y,d,h] of dots) { g.fillStyle = `hsl(${h} 70% 35%)`; g.fillRect(Math.max(-110,x-d/2), Math.max(-150,y-d/2), d, d); } }
  requestAnimationFrame(draw);
}
draw();
navigator.mediaDevices.getUserMedia = async () => c.captureStream(30);
"""

def main():
    server = ThreadingHTTPServer(('127.0.0.1', 4567), Provider)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    env = dict(os.environ, AI_PROVIDER='openai', AI_API_KEY='test-only', AI_MODEL='stand-in', AI_BASE_URL='http://127.0.0.1:4567', NO_PROXY='127.0.0.1,localhost')
    for k in ('HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy'): env.pop(k, None)
    app = subprocess.Popen(['node_modules/.bin/next', 'start', '-p', '3100'], env=env, stdout=open('/tmp/next.log', 'w'), stderr=subprocess.STDOUT)
    os.makedirs('e2e/shots', exist_ok=True)
    errors = []
    try:
        time.sleep(3)
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
            ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, accept_downloads=True)
            ctx.add_init_script(FAKE_CAMERA)
            page = ctx.new_page()
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.goto('http://localhost:3100'); page.wait_for_timeout(3800)
            page.screenshot(path='e2e/shots/1-home.png')
            page.get_by_role('button', name='Start shooting').click()
            magic = page.get_by_role('button', name='Magic: analyse the scene'); magic.wait_for(); page.wait_for_timeout(800)
            page.screenshot(path='e2e/shots/2-camera.png')
            magic.click()
            page.get_by_role('button', name='Coach me').wait_for(); page.screenshot(path='e2e/shots/3-analysis.png')
            page.get_by_role('button', name='Coach me').click()
            ins = page.get_by_test_id('instruction'); ins.wait_for(); page.wait_for_timeout(600)
            page.screenshot(path='e2e/shots/4-coach.png')
            print('first instruction:', ins.inner_text())
            page.evaluate('window.cam.hide = true'); page.wait_for_timeout(1500)
            print('subject hidden ->', ins.inner_text())
            page.evaluate('window.cam.hide = false'); page.wait_for_timeout(1500)
            print('subject back   ->', ins.inner_text())
            seen, locked = [], False
            for i in range(160):
                move = ins.get_attribute('data-move', timeout=2000)
                if not seen or seen[-1] != move: seen.append(move)
                if move == 'perfect' and ins.inner_text() == 'Perfect framing': locked = True; break
                page.evaluate("""m => { const k = window.cam, d = 9; if (m==='left') k.x -= d; if (m==='right') k.x += d;
                  if (m==='up') k.y -= d*1.6; if (m==='down') k.y += d*1.6; if (m==='closer') k.z *= 1.018; if (m==='back') k.z /= 1.018; }""", move)
                page.wait_for_timeout(170)
            print('moves:', seen, 'locked:', locked, 'steps:', i, 'camera:', page.evaluate('window.cam'))
            page.screenshot(path='e2e/shots/5-locked.png' if locked else 'e2e/shots/5-not-locked.png')
            assert locked, 'following the instructions never reached a lock'
            page.get_by_role('button', name='Take photo').click()
            page.get_by_text('AI feedback').wait_for(); page.screenshot(path='e2e/shots/6-result.png')
            page.get_by_role('button', name='Edit photo').click()
            page.get_by_role('button', name='Harbor 400').click()
            page.get_by_text('Date stamp').click(); page.wait_for_timeout(1200)
            page.screenshot(path='e2e/shots/7-editor.png')
            page.get_by_role('button', name='Done').click()
            page.get_by_role('button', name='Showing edit').wait_for()
            with page.expect_download() as d: page.get_by_role('button', name='Save', exact=True).click()
            path = d.value.path(); 
            from PIL import Image
            print('download:', d.value.suggested_filename, Image.open(path).size)
            page.get_by_role('button', name='Back to camera').click(); magic.wait_for()
            page.get_by_role('button', name='Open gallery').click(); page.wait_for_timeout(500)
            page.screenshot(path='e2e/shots/8-gallery.png')
            page.reload(); page.get_by_role('button', name='See all').wait_for()
            print('persisted after reload: yes')
            page.set_viewport_size({'width': 844, 'height': 390}); page.get_by_role('button', name='Start shooting').click(); magic.wait_for(); page.wait_for_timeout(600)
            page.screenshot(path='e2e/shots/9-landscape.png')
            browser.close()
    finally:
        app.terminate(); server.shutdown()
    print('page errors:', errors)
    sys.exit(1 if errors else 0)

if __name__ == '__main__':
    main()
