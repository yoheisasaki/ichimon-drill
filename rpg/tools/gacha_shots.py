# ガチャ演出の撮影・検査（headless）。python rpg/tools/gacha_shots.py [port]
# 環境変数: OUT（撮影先）, ENGINES=chromium,webkit, VPS=390x844,768x1004
# ・R/SR/SSR/UR の演出を 0ms／昇格途中／開封直前／結果 で撮る ・まとめてひく3コマ ・結果が演出前に DOM に出ないこと ・演出の実測時間 ・コンソールエラー
import sys, json, os, threading, http.server, socketserver, functools
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 18561
OUT = os.environ.get('OUT') or os.path.join(ROOT, 'rpg', 'shots', 'gacha'); os.makedirs(OUT, exist_ok=True)
ENGINES = os.environ.get('ENGINES', 'chromium,webkit').split(',')
VPS = [tuple(map(int, v.split('x'))) for v in os.environ.get('VPS', '390x844,768x1004').split(',')]
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
class TS(socketserver.ThreadingMixIn, http.server.HTTPServer): daemon_threads = True; allow_reuse_address = True
srv = TS(('127.0.0.1', PORT), functools.partial(Q, directory=ROOT)); threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{PORT}/index.html?nosend=1'
SAVE0 = open(os.path.join(ROOT, 'rpg', 'tests', 'saves', 'ch1end.json'), encoding='utf-8').read()
R = {'console': [], 'timing': {}, 'dom': {}, 'checks': {}, 'files': []}
def blk(r): r.abort()
PATCH = "s.job='warrior'; s.firstDone=true; s.active=null; s.daily.used={};"
def chk(k, c, v=None): R['checks'][k] = bool(c) if v is None else {'ok': bool(c), 'v': v}
def make(b, w, h, rm=False):
    ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1, is_mobile=True, has_touch=True, reduced_motion='reduce' if rm else 'no-preference')
    pg = ctx.new_page(); pg.set_default_timeout(30000)
    pg.on('console', lambda m: R['console'].append(f'{m.type}:{m.text}') if m.type in ('error', 'warning') and 'willReadFrequently' not in m.text else None)
    pg.on('pageerror', lambda e: R['console'].append(f'pageerror:{e}')); pg.route('**/script.google.com/**', blk)
    pg.goto(BASE); pg.wait_for_selector('#go', state='attached')
    pg.evaluate("([t, js]) => { const s = JSON.parse(t); (new Function('s', js))(s); localStorage.setItem('ichimon.rpg.v1', JSON.stringify(s)); }", [SAVE0, PATCH])
    pg.reload(); pg.wait_for_selector('#go', state='attached')
    pg.wait_for_function("() => Object.keys(RPGSprites.IMGS).length >= 700 && !!window.RPG && RPG.ok", timeout=90000); pg.wait_for_timeout(600)
    pg.evaluate("() => { window.__rangeOpen = false; home(); }"); pg.wait_for_timeout(300)
    return ctx, pg
def setup(pg, tiers, tickets, fake=0):
    pg.evaluate("([t, n, f]) => { const s = RPG.save; s.gacha.tickets = n; s.gacha.pity = 7; RPG.persist(); RPG.gachaForce = t.slice(); RPG.boost.gachaLog.length = 0; RPG.boost.fakeRate = f; RPG.boost.hotRate = (window.__hot || 0); RPG.go('gacha', {}); }" if False else
                "([t, n, f]) => { const s = RPG.save; s.gacha.tickets = n; s.gacha.pity = 7; RPG.persist(); RPG.gachaForce = t.slice(); RPG.boost.gachaLog = []; RPG.boost.fakeRate = f; RPG.boost.hotRate = (window.__hot || 0); RPG.go('gacha', {}); }", [tiers, tickets, fake])
    pg.wait_for_selector('#gcOne'); pg.wait_for_timeout(400)
def shot(pg, name):
    f = os.path.join(OUT, name + '.png'); pg.screenshot(path=f); R['files'].append(name + '.png')
def tap(pg, w, h): pg.mouse.click(w // 2, h // 2 - 40)
OVER = "() => (document.querySelector('.bst') || {}).innerHTML || ''"
def leak(pg, label, name):
    # 演出の途中（開ける前）に、結果の名前・レア度の文字・結果カード・結果の絵が DOM にないこと
    d = pg.evaluate(r"""(nm) => { const o = document.querySelector('.bst'); const h = o ? o.innerHTML : ''; const all = document.body.innerHTML;
      return { nameInOverlay: h.includes(nm), nameInPage: all.includes(nm), card: !!document.querySelector('.bst .gcard'), tier: !!document.querySelector('.bst .gtier'), itemImg: [...document.querySelectorAll('.bst img')].filter(i => /icon_|items\//.test(i.getAttribute('src') || '') && !/ticket/.test(i.getAttribute('src'))).length,
        dataTier: !!document.querySelector('.bst [data-tier]'), hint: /\bs[0-4]\b|glight|gLight|\bhot\b|shk\d|gpuff|grays on|gglow on/.test(o ? o.outerHTML : ''), lightStyle: /--lc|--gc|--rc/.test(o ? o.outerHTML : ''), resPanel: !!document.querySelector('#app .gc-card') }; }""", pg.evaluate("() => (RPG.boost.gachaLog.slice(-1)[0] || {r: {name: '??'}}).r.name"))
    R['dom'][label + ':' + name] = d; chk('noleak:' + label + ':' + name, not (d['nameInOverlay'] or d['nameInPage'] or d['card'] or d['tier'] or d['itemImg'] or d['dataTier'] or d['resPanel'] or d['hint'] or d['lightStyle']), d)
def one(pg, w, h, tag, tier):
    lab = f'{tag}_{tier}'
    setup(pg, [tier], 5, 0)
    leak(pg, lab, 'before_pull'); pg.click('#gcOne'); pg.wait_for_selector('#gLever'); pg.wait_for_timeout(250); shot(pg, f'{lab}_0_lever')
    pg.click('#gLever'); pg.wait_for_timeout(300); shot(pg, f'{lab}_1_machine'); leak(pg, lab, 'machine')
    pg.wait_for_timeout(500); shot(pg, f'{lab}_2_capsule_out'); leak(pg, lab, 'out')
    pg.wait_for_function("() => document.querySelector('#gCap') && /\\brdy\\b/.test(document.querySelector('#gCap').className)", timeout=9000); pg.wait_for_timeout(200)
    shot(pg, f'{lab}_3_ready'); leak(pg, lab, 'ready')
    R['timing'][lab + '_cls'] = pg.evaluate("() => document.querySelector('#gCap').className + '|' + document.querySelector('#gMach').className")
    tap(pg, w, h); pg.wait_for_timeout(380); shot(pg, f'{lab}_4_open_light')
    pg.wait_for_function("() => document.querySelector('#gTop') && document.querySelector('#gTop').firstChild", timeout=9000); pg.wait_for_timeout(120); shot(pg, f'{lab}_5_tier_text')
    pg.wait_for_function("() => document.querySelector('#gBtns') && !document.querySelector('#gBtns').hidden", timeout=9000); pg.wait_for_timeout(300); shot(pg, f'{lab}_6_result')
    lg = pg.evaluate("() => { const x = RPG.boost.gachaLog.slice(-1)[0]; return { tier: x.tier, ready: x.tReady, open_at: x.tOpen, tier_text_after_open: x.tTier - x.tOpen, fake: x.fake, name: x.r.name, from: x.r.from, to: x.r.to }; }")
    R['timing'][lab] = lg; chk('tier_matches:' + lab, lg['tier'] == tier)
    pg.click('#gOK'); pg.wait_for_timeout(500)
    chk('result_in_page_after_close:' + lab, pg.evaluate("() => !!document.querySelector('#app .gc-card')"))
    return lg
def bulk(pg, w, h, tag):
    lab = f'{tag}_bulk'; setup(pg, ['R', 'R', 'SR', 'R', 'R', 'SSR'], 6, 0)
    pg.click('#gcAll'); pg.wait_for_selector('#gLever'); pg.click('#gLever'); pg.wait_for_timeout(1000); shot(pg, f'{lab}_1_dropped'); leak(pg, lab, 'dropped')
    tap(pg, w, h); pg.wait_for_function("() => document.querySelector('#gCap') && /\\brdy\\b/.test(document.querySelector('#gCap').className)"); tap(pg, w, h); pg.wait_for_function("() => document.querySelector('#gBtns') && !document.querySelector('#gBtns').hidden"); pg.wait_for_timeout(400); shot(pg, f'{lab}_2_first_opened')
    pg.click('.gall') if pg.query_selector('.gall') else None; pg.wait_for_selector('.gsum'); pg.wait_for_timeout(900); shot(pg, f'{lab}_3_summary')
    order = pg.evaluate("() => RPG.boost.gachaLog.map(x => x.tier)"); R['timing'][lab] = {'order_played': order}
    pg.click('#gOK2'); pg.wait_for_timeout(400)
def skipflow(pg, w, h, tag):
    lab = f'{tag}_skip'; setup(pg, ['UR'], 3, 0); pg.click('#gcOne'); pg.click('#gLever'); pg.wait_for_timeout(300)
    tap(pg, w, h); pg.wait_for_timeout(100); tap(pg, w, h); pg.wait_for_timeout(120)   # 機械・落下の途中のタップ → 早送りで「開ける前」へ
    chk('skip_goes_ready:' + lab, pg.evaluate("() => /\\brdy\\b/.test(document.querySelector('#gCap').className)"))
    leak(pg, lab, 'ready_after_skip'); tap(pg, w, h); pg.wait_for_timeout(150)
    chk('skip_opens:' + lab, pg.evaluate("() => /\\bopen\\b/.test(document.querySelector('#gCap').className)"))
    tap(pg, w, h); pg.wait_for_timeout(200)
    chk('skip_shows_buttons:' + lab, pg.evaluate("() => !document.querySelector('#gBtns').hidden"))
    pg.click('#gOK'); pg.wait_for_timeout(300)
with sync_playwright() as p:
    for engine in ENGINES:
        b = getattr(p, engine).launch(headless=True)
        for (w, h) in VPS:
            tag = f'{engine}_{w}x{h}'
            ctx, pg = make(b, w, h)
            try:
                for t in ('R', 'SR', 'SSR', 'UR'): one(pg, w, h, tag, t)
                bulk(pg, w, h, tag); skipflow(pg, w, h, tag)
                if (w, h) == VPS[0]:   # 「止まったと見せて、もう1段」あり／なしの時間（SR・UR）
                    for tier in ('SR', 'UR'):
                        setup(pg, [tier], 3, 1); pg.click('#gcOne'); pg.click('#gLever'); pg.wait_for_function("() => document.querySelector('#gCap') && /\\brdy\\b/.test(document.querySelector('#gCap').className)", timeout=9000)
                        tap(pg, w, h); pg.wait_for_function("() => RPG.boost.gachaLog.slice(-1)[0].tTier", timeout=9000); R['timing'][f'{tag}_{tier}_fakeout'] = pg.evaluate("() => { const x = RPG.boost.gachaLog.slice(-1)[0]; return { open_to_tier: x.tTier - x.tOpen, fake: x.fake }; }"); tap(pg, w, h); pg.wait_for_timeout(300); pg.click('#gOK'); pg.wait_for_timeout(300)
                    # 2回目以降のR（短縮）
                    setup(pg, ['R', 'R'], 3, 0); pg.click('#gcOne'); pg.click('#gLever'); pg.wait_for_function("() => /\\brdy\\b/.test(document.querySelector('#gCap').className)"); tap(pg, w, h); pg.wait_for_function("() => !document.querySelector('#gBtns').hidden"); pg.click('#gAgain'); pg.click('#gLever'); pg.wait_for_function("() => /\\brdy\\b/.test(document.querySelector('#gCap').className)")
                    R['timing'][f'{tag}_R_again_ready'] = pg.evaluate("() => RPG.boost.gachaLog.map(x => x.tReady)"); tap(pg, w, h); pg.wait_for_function("() => RPG.boost.gachaLog.slice(-1)[0].tTier"); R['timing'][f'{tag}_R_again_open_to_tier'] = pg.evaluate("() => { const x = RPG.boost.gachaLog.slice(-1)[0]; return x.tTier - x.tOpen; }"); tap(pg, w, h); pg.wait_for_timeout(300); tap(pg, w, h); pg.wait_for_timeout(300); pg.click('#gOK'); pg.wait_for_timeout(300)
            finally:
                ctx.close()
            cl = {R['timing'][f'{tag}_{t}_cls'] for t in ('R', 'SR', 'SSR', 'UR')}; chk('same_look_before_open:' + tag, len(cl) == 1, list(cl)); rd = [R['timing'][f'{tag}_{t}']['ready'] for t in ('R', 'SR', 'SSR', 'UR')]; chk('same_ready_time:' + tag, max(rd) - min(rd) < 150, rd)
            if (w, h) == VPS[0]:   # reduced-motion：点滅・ふるえなしで色の変化だけ
                ctx, pg = make(b, w, h, rm=True)
                try:
                    setup(pg, ['UR'], 3, 0); pg.click('#gcOne'); pg.click('#gLever')
                    pg.wait_for_function("() => document.querySelector('#gCap') && /rdy|here/.test(document.querySelector('#gCap').className)", timeout=9000); pg.wait_for_timeout(300); tap(pg, w, h); pg.wait_for_timeout(250)
                    chk(f'{engine}:reduced_no_shake_no_flash', pg.evaluate("() => !document.querySelector('.bst .flash') && !document.querySelector('.bst .gpuff') && !/shk/.test(document.querySelector('#gCap').className)"))
                    pg.wait_for_function("() => document.querySelector('#gBtns') && !document.querySelector('#gBtns').hidden", timeout=9000)
                    shot(pg, f'{engine}_reduced_UR_ready')
                finally:
                    ctx.close()
        b.close()
R['ok'] = all((v if isinstance(v, bool) else v['ok']) for v in R['checks'].values())
json.dump(R, open(os.path.join(OUT, 'result.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps({'ok': R['ok'], 'fail': [k for k, v in R['checks'].items() if not (v if isinstance(v, bool) else v['ok'])], 'console': R['console'][:10], 'timing': R['timing']}, ensure_ascii=False, indent=1))
