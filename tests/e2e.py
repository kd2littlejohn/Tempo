"""End-to-end browser tests for Tempo 2 against the real Code.gs (tests/server.js).
Needs: static server for Tempo 2 on :8000, Tempo 1 on :8001, fake backend on :8787."""
import json, os, sys, time, base64, urllib.request
from playwright.sync_api import sync_playwright, expect

OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/tempo-shots'
os.makedirs(OUT, exist_ok=True)
EXEC = 'https://script.google.com/macros/s/FAKE/exec'
CID = 'test123.apps.googleusercontent.com'
APP = 'http://localhost:8000/'
PHONE = {'width': 390, 'height': 844}
DESK = {'width': 1280, 'height': 860}
results = []

def admin(q=None):
    r = urllib.request.Request('http://localhost:8787/__admin', data=json.dumps(q or {}).encode(), method='POST')
    return json.loads(urllib.request.urlopen(r).read())

def check(name, cond, detail=''):
    results.append((name, bool(cond), detail))
    print(('PASS ' if cond else 'FAIL ') + name + (' — ' + detail if detail and not cond else ''))

# Stand-in for Google's sign-in button: makes a test ID token with the nonce Tempo set.
GIS = """
window.__testUser = window.__testUser || null;
window.google = { accounts: { id: {
  initialize(c){ window.__gis = c; },
  renderButton(el){ const b = document.createElement('button'); b.textContent = 'Continue with Google (test)'; b.id = 'gis-test';
    b.onclick = () => { const u = JSON.parse(localStorage.getItem('__testUser')); const e = s => btoa(unescape(encodeURIComponent(s))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
      const claims = { aud: window.__gis.client_id, iss: 'https://accounts.google.com', exp: Math.floor(Date.now()/1000)+600, email_verified: true, sub: u.sub, email: u.email, name: u.name, nonce: window.__gis.nonce };
      window.__gis.callback({ credential: e('{"alg":"RS256"}') + '.' + e(JSON.stringify(claims)) + '.valid' }); };
    el.appendChild(b); } } } };
"""
SHAN = {'sub': '109876543210987654321', 'email': 'shan@example.com', 'name': 'Shan'}
TASH = {'sub': '100000000000000000002', 'email': 'tashana@example.com', 'name': 'Tashana'}

OFFLINE = set()
def route_backend(ctx):
    def handle(route):
        req = route.request
        if id(ctx) in OFFLINE: return route.abort('internetdisconnected')
        if req.url.startswith(EXEC):
            resp = route.fetch(url='http://localhost:8787/' + req.url[len(EXEC):], headers={'content-type': req.headers.get('content-type', 'text/plain')})
            route.fulfill(response=resp)
        else:
            route.continue_()
    ctx.route('https://script.google.com/**', handle)
    ctx.route('https://fonts.googleapis.com/**', lambda r: r.abort())
    ctx.route('https://fonts.gstatic.com/**', lambda r: r.abort())

def new_ctx(browser, vp, user=None):
    ctx = browser.new_context(viewport=vp, accept_downloads=True, service_workers='block')
    ctx.add_init_script(GIS)
    if user: ctx.add_init_script('localStorage.setItem("__testUser", %s)' % json.dumps(json.dumps(user)))
    route_backend(ctx)
    return ctx

def watch(page, tag):
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'fonts.' not in m.text and 'ERR_FAILED' not in m.text and 'ERR_INTERNET_DISCONNECTED' not in m.text else None)
    page._errs = errs
    return errs

def no_overflow(page, name):
    w = page.evaluate('document.documentElement.scrollWidth'); vw = page.evaluate('innerWidth')
    check(name + ': no sideways scrolling', w <= vw, f'{w} > {vw}')

def shot(page, name, full=True):
    page.screenshot(path=os.path.join(OUT, name + '.png'), full_page=full)

def wait_status(page, want, timeout=8000, negate=False):
    end = time.time() + timeout / 1000
    while time.time() < end:
        t = page.inner_text('#status')
        if (want not in t) if negate else (want in t): return True
        page.wait_for_timeout(150)
    return False

def tab(page, label):
    page.locator('nav button', has_text=label).click(); page.wait_for_timeout(150)

with sync_playwright() as p:
    browser = p.chromium.launch()

    # ---------- 1. Make a real Tempo 1 backup with the original app ----------
    c1 = browser.new_context(viewport=PHONE, accept_downloads=True, service_workers='block')
    c1.route('https://fonts.googleapis.com/**', lambda r: r.abort()); c1.route('https://fonts.gstatic.com/**', lambda r: r.abort())
    v1 = c1.new_page(); v1.goto('http://localhost:8001/index.html'); v1.wait_for_timeout(500)
    v1.fill('#welcomeForm input[name=name]', 'Shan'); v1.click('#welcomeForm button[type=submit]')
    v1.locator('nav button', has_text='My day').click(); v1.click('[data-act=sample]'); v1.wait_for_timeout(700)
    v1.locator('nav button', has_text='Plan').click(); v1.click('[data-sub=week]'); v1.wait_for_timeout(400)
    v1.fill('[data-pl$=".dinners.0.n"]', 'Shrimp tacos'); v1.fill('[data-pl$=".dinners.0.ing"]', 'shrimp, tortillas, lime'); v1.locator('[data-pl$=".dinners.0.ing"]').blur()
    v1.click('[data-act=toGro][data-i="0"]'); v1.wait_for_timeout(700)
    v1.click('[data-sub=mp]'); v1.fill('#addMP input', 'Girls trip to Savannah'); v1.click('#addMP button'); v1.wait_for_timeout(300)
    v1.click('[data-sub=track]'); v1.wait_for_timeout(300); v1.click('[data-act=hardon]'); v1.wait_for_timeout(300)
    v1.fill('#addCycle input[name=start]', '2026-11-10'); v1.click('#addCycle button'); v1.wait_for_timeout(900)
    v1.locator('nav button', has_text='More').click(); v1.wait_for_timeout(300)
    with v1.expect_download() as dl: v1.click('[data-act=backup]')
    v1path = os.path.join(OUT, 'tempo1-backup.json'); dl.value.save_as(v1path)
    v1data = json.load(open(v1path))
    check('Tempo 1 made a backup file', v1data.get('tempo') == 1 and 'tempo-settings' in v1data['data'], str(list(v1data.get('data', {}).keys())))
    check('Tempo 1 backup has old-style meals inside plan', 'meals' in json.loads(v1data['data']['tempo-plan']))
    c1.close()

    # ---------- 2. Tempo 2 as a guest on a phone ----------
    ca = new_ctx(browser, PHONE, SHAN); a = ca.new_page(); errs_a = watch(a, 'A')
    t0 = time.time(); a.goto(APP); a.wait_for_selector('#welcomeForm'); load_ms = (time.time() - t0) * 1000
    check('Tempo 2 opens fast (local-first)', load_ms < 2500, f'{load_ms:.0f} ms')
    shot(a, '01-welcome-phone', False)
    a.fill('#welcomeForm input[name=name]', 'Shan'); a.click('#welcomeForm button[type=submit]')
    expect(a.locator('.hello h1')).to_contain_text('Shan')
    check('Status says saved on this device', 'Saved on this device' in a.inner_text('#status'))
    tab(a, 'More'); a.set_input_files('#restore', v1path); a.wait_for_selector('[data-act=impmerge]'); shot(a, '02-import-dialog', False)
    a.click('[data-act=impmerge]'); a.wait_for_timeout(300)
    tab(a, 'My day')
    tl = a.inner_text('.tl')
    check('Imported sample day appears in timeline', 'Studio session' in tl and 'Record vocal take' in tl, tl[:200])
    tab(a, 'Plan'); a.click('[data-sub=week]'); a.wait_for_timeout(300)
    check('Tempo 1 meals moved into the week', a.input_value('[data-ml="dinners.0.n"]') == 'Shrimp tacos')
    check('Grocery list came across', 'lime' in a.inner_html('main'))
    a.click('[data-sub=mp]'); check('Make a Plan came across', 'Girls trip to Savannah' in a.inner_text('main'))
    a.click('[data-sub=track]'); a.wait_for_timeout(200)
    check('75 Hard came across', 'of 75' in a.inner_text('main') or 'Starts' in a.inner_text('main'))
    check('Cycle log came across', 'Nov 10' in a.inner_text('main'))
    keys = a.evaluate('Object.keys(localStorage)')
    check('Meals are split into a weekly document', any(k.startswith('tempo-meals-') for k in keys), str(keys))
    check('Plan no longer holds every week of meals', 'meals' not in json.loads(a.evaluate('localStorage.getItem("tempo-plan")')))
    # every tab on a phone
    for i, (lbl, nm) in enumerate([('Today', 'today'), ('My day', 'myday'), ('Plan', 'plan'), ('Check-in', 'checkin'), ('More', 'more')]):
        tab(a, lbl); no_overflow(a, 'Phone ' + lbl); shot(a, f'1{i}-phone-{nm}')

    # morning routine fixes: blocks can be added, total updates, timer uses all tracks
    tab(a, 'More'); a.click('[data-act=blkadd]'); a.wait_for_timeout(100)
    a.fill('[data-s="blocks.4.name"]', 'Stretch'); a.fill('[data-s="blocks.4.min"]', '5'); a.locator('[data-s="blocks.4.min"]').blur(); a.wait_for_timeout(100)
    tab(a, 'Today'); a.click('#routine summary') if not a.evaluate('document.getElementById("routine").open') else None
    check('Routine shows its real total (65 min)', '65 min' in a.inner_text('#routine summary'), a.inner_text('#routine summary'))
    check('Routine has 5 tracks', a.locator('.tracks button').count() == 5)
    a.locator('.tracks button').nth(4).click(); check('Fifth track opens', 'track 5 of 5' in a.inner_text('#routine'))
    a.click('[data-act=go]'); a.wait_for_timeout(1300)
    check('Timer runs', 'Playing' in a.inner_text('#routine summary'))
    a.click('[data-act=go]')
    # Clear this day now asks first
    tab(a, 'More'); a.click('[data-act=clear]'); check('Clear this day asks to confirm', a.locator('[data-act=dlgok]').count() == 1)
    a.click('#dlg [data-act=dlgclose]')
    # Add-to-calendar dialog from a journal line
    tab(a, 'Today'); a.evaluate('document.getElementById("routine").open = true'); a.locator('.tracks button').nth(0).click()
    a.click('[data-act=look][data-i="0"]'); a.fill('#dlgform input[name=date]', '2026-12-05'); a.click('#dlgform button[value=add]')
    check('Look-forward item added to the calendar', 'Added to Tempo' in a.inner_text('#dlg'))
    a.click('#dlg [data-act=dlgclose]')
    # Paste appointments
    tab(a, 'My day'); a.fill('#bulk', '2:30 pm Rehearsal 90\n9 Coffee with Mia 30'); a.click('[data-act=bulk]'); a.wait_for_timeout(100)
    check('Pasted appointments added', 'Rehearsal' in a.inner_text('.tl') and 'Coffee with Mia' in a.inner_text('.tl'))
    # Reschedule a priority to tomorrow
    a.locator('[data-test=unf]').first.locator('[data-act=pick]').click(); a.click('[data-act=movego]'); a.wait_for_timeout(100)
    check('Moved item shows in What changed', 'What changed' in a.inner_text('main'))

    # ---------- 3. Connect and sign in (moving the guest entries) ----------
    tab(a, 'More'); a.fill('#cfgurl', EXEC); a.fill('#cfgcid', CID); a.click('[data-act=cfgsave]'); a.wait_for_selector('#gis-test')
    shot(a, '20-more-signin', False)
    a.click('#gis-test'); a.wait_for_selector('[data-act=movey]'); shot(a, '21-move-dialog', False)
    a.click('[data-act=movey]'); wait_status(a, 'Synced')
    check('Signed in and synced', 'Synced' in a.inner_text('#status'), a.inner_text('#status'))
    sheets = admin()['sheets']
    docs = sheets['Docs'][1:]
    keys_srv = sorted({r[1] for r in docs})
    check('Entries uploaded to Shan’s account', 'settings' in keys_srv and any(k.startswith('day-') for k in keys_srv), str(keys_srv))
    check('Cycle log never uploaded', not any(r[1] == 'cycle' for r in docs) and '2026-11-10' not in json.dumps(sheets))
    keys = a.evaluate('Object.keys(localStorage)')
    check('Guest copies moved into the account space', not any(k == 'tempo-settings' for k in keys) and any(k.startswith('tempo:g:') for k in keys))
    check('Cycle log kept on the device', any(k.startswith('tempo:cycle:g:') for k in keys))
    tab(a, 'Plan'); a.click('[data-sub=track]'); check('Cycle log still shows after sign-in', 'Nov 10' in a.inner_text('main'))
    tab(a, 'More'); shot(a, '22-more-signed-in')

    # ---------- 4. A second device (desktop) via the setup link ----------
    a.evaluate('navigator.clipboard && 0')
    link = a.evaluate("(() => { const c = JSON.parse(localStorage.getItem('tempo-google')); return location.origin + location.pathname + '?tsetup=' + btoa(JSON.stringify(c)).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,''); })()")
    cb = new_ctx(browser, DESK, SHAN); b = cb.new_page(); errs_b = watch(b, 'B')
    b.goto(link); b.wait_for_timeout(400)
    check('Setup link connects the device', b.locator('#gis-test').count() == 1 or 'connected' in b.inner_text('body'))
    check('Setup link skips the welcome screen', b.locator('#welcomeForm').count() == 0)
    tab(b, 'More'); b.wait_for_selector('#gis-test'); b.click('#gis-test')
    wait_status(b, 'Synced')
    tab(b, 'Today'); b.wait_for_timeout(300)
    check('Second device shows Shan’s name from the account', 'Shan' in b.inner_text('.hello h1'), b.inner_text('.hello h1'))
    check('Second device shows Shan’s goal', 'song demo' in b.input_value('#goal'))
    check('Desktop uses the side rail', b.evaluate("getComputedStyle(document.querySelector('nav')).width") == '96px')
    check('Desktop uses two columns', b.evaluate("getComputedStyle(document.querySelector('.cols')).display") == 'grid')
    for lbl, nm in [('Today', 'today'), ('My day', 'myday'), ('Plan', 'plan'), ('More', 'more')]:
        tab(b, lbl); no_overflow(b, 'Desktop ' + lbl); shot(b, '3x-desktop-' + nm)
    # Edit on desktop, see it on the phone
    tab(b, 'Today'); b.fill('#goal', 'Edited on the computer'); b.wait_for_timeout(2600)
    wait_status(b, 'Saving', negate=True)
    tab(a, 'More'); a.click('[data-act=syncnow]'); a.wait_for_timeout(1200); tab(a, 'Today')
    check('Edit syncs from computer to phone', a.input_value('#goal') == 'Edited on the computer', a.input_value('#goal'))
    cw = new_ctx(browser, PHONE, SHAN); w = cw.new_page(); w.goto(APP); w.wait_for_selector('#welcomeForm')
    w.click('[data-act=welcomesignin]'); w.wait_for_timeout(200)
    check('Welcome screen offers Sign in instead', w.locator('#welcomeForm').count() == 0 and w.locator('#cfgurl').count() == 1)
    cw.close()
    # ---------- 5. Offline on the phone ----------
    ca.set_offline(True); OFFLINE.add(id(ca))
    a.fill('#goal', 'Written offline'); a.wait_for_timeout(2600)
    check('Offline state is shown', 'Offline' in a.inner_text('#status') or 'waiting' in a.inner_text('#status'), a.inner_text('#status'))
    shot(a, '40-offline', False)
    ca.set_offline(False); OFFLINE.discard(id(ca)); a.evaluate("dispatchEvent(new Event('online'))"); a.wait_for_timeout(2500)
    srv_goal = [json.loads(r[6]).get('goal') for r in admin()['sheets']['Docs'][1:] if r[1].startswith('day-') and r[6] and 'goal' in r[6]]
    check('Offline edit reaches the account after reconnecting', 'Written offline' in srv_goal, str(srv_goal))
    # ---------- 6. Both devices edit the same day: newer wins, nothing lost ----------
    tab(b, 'More'); b.click('[data-act=syncnow]'); b.wait_for_timeout(800); tab(b, 'Today')
    ca.set_offline(True); OFFLINE.add(id(ca)); a.fill('#goal', 'Phone version (older)'); a.wait_for_timeout(600)
    b.fill('#goal', 'Computer version (newer)'); b.wait_for_timeout(2600)
    ca.set_offline(False); OFFLINE.discard(id(ca)); a.evaluate("dispatchEvent(new Event('online'))"); a.wait_for_timeout(2500); tab(a, 'Today')
    check('Conflict: the newer edit wins on both devices', a.input_value('#goal') == 'Computer version (newer)', a.input_value('#goal'))
    confl = admin()['sheets']['Conflicts'][1:]
    check('Conflict: the other copy is kept on the server', any('Phone version (older)' in str(r[4]) for r in confl))

    # ---------- 7. Owner adds Tashana; her data is separate ----------
    tab(a, 'More'); a.wait_for_selector('#addPerson'); a.fill('#addPerson input', 'tashana@example.com'); a.click('#addPerson button'); a.wait_for_timeout(500)
    check('Owner can add people', 'tashana@example.com' in a.inner_text('main'))
    cc = new_ctx(browser, PHONE, TASH); c = cc.new_page(); errs_c = watch(c, 'C')
    c.goto(APP); c.wait_for_selector('#welcomeForm')
    c.fill('#welcomeForm input[name=name]', 'Tashana'); c.click('#welcomeForm button[type=submit]')
    c.goto(link); c.wait_for_timeout(300)
    tab(c, 'More'); c.wait_for_selector('#gis-test'); c.click('#gis-test')
    c.wait_for_selector('[data-act=movey]'); c.click('[data-act=movey]')
    wait_status(c, 'Synced')
    tab(c, 'Today')
    check('Tashana does not see Shan’s goal', 'Computer version' not in c.input_value('#goal') and 'song demo' not in c.input_value('#goal'))
    check('Tashana has no People card (not owner)', c.locator('#addPerson').count() == 0)
    c.fill('#goal', 'Tashana private goal'); c.wait_for_timeout(2600)
    tab(a, 'More'); a.click('[data-act=syncnow]'); a.wait_for_timeout(1000); tab(a, 'Today')
    check('Shan does not see Tashana’s goal', a.input_value('#goal') != 'Tashana private goal')
    check('Tashana sees no Square section', 'Square' not in (tab(c, 'My day') or c.inner_text('main')))

    # ---------- 8. Google Calendar and Square ----------
    today = a.evaluate("(()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})()")
    off = a.evaluate("(()=>{const o=-new Date().getTimezoneOffset();const s=o>=0?'+':'-';const a=Math.abs(o);return s+String(Math.floor(a/60)).padStart(2,'0')+':'+String(a%60).padStart(2,'0')})()")
    admin({'gcalEvents': [{'id': 'e1', 'status': 'confirmed', 'summary': 'Dentist', 'start': {'dateTime': today + 'T16:00:00' + off}, 'end': {'dateTime': today + 'T16:30:00' + off}}],
           'squareBookings': [{'id': 'b1', 'status': 'ACCEPTED', 'start_at': today + 'T19:00:00' + off, 'appointment_segments': [{'duration_minutes': 45}]}]})
    def oauth_hop(page, code):
        # Stand in for Google/Square's consent screen: send the browser straight back to the web app with a code.
        def h(route):
            q = route.request.url.split('?', 1)[1]; st = dict(x.split('=', 1) for x in q.split('&'))['state']
            # Google/Square would redirect to the web app; fetch that page directly (same server code path).
            route.fulfill(response=route.fetch(url='http://localhost:8787/?state=' + st + '&code=' + code, method='GET'))
        page.context.route('https://accounts.google.com/o/oauth2/**', h)
        page.context.route('https://connect.squareup.com/oauth2/authorize**', h)
    tab(a, 'My day'); a.wait_for_timeout(500)
    oauth_hop(a, 'good-gcode'); a.click('[data-act=calconnect][data-w=g]'); a.wait_for_load_state()
    check('Calendar callback page says connected', a.wait_for_selector('text=Google Calendar connected', timeout=5000) is not None)
    shot(a, '50-calendar-connected', False)
    a.wait_for_timeout(300); a.goto(APP, wait_until='load'); a.wait_for_timeout(1200); tab(a, 'My day'); a.wait_for_timeout(600)
    check('Google Calendar appointment in the timeline', 'Dentist' in a.inner_text('.tl'), a.inner_text('.tl')[:300])
    oauth_hop(a, 'good-scode'); a.click('[data-act=calconnect][data-w=sq]'); a.wait_for_load_state()
    check('Square callback page says connected', a.wait_for_selector('text=Square connected', timeout=5000) is not None)
    a.wait_for_timeout(300); a.goto(APP, wait_until='load'); a.wait_for_timeout(1200); tab(a, 'My day'); a.wait_for_timeout(600)
    check('Square booking in the timeline (no customer details)', 'Square appointment' in a.inner_text('.tl'))
    shot(a, '51-myday-with-calendars')
    tab(a, 'Plan'); a.click('[data-sub=week]'); a.wait_for_timeout(800)
    check('Week view includes Google Calendar', 'Dentist' in a.inner_text('main'))

    # ---------- 9. Session ended elsewhere ----------
    admin({'revokeAll': True}); tab(a, 'More'); a.click('[data-act=syncnow]'); a.wait_for_timeout(800)
    check('Signed-out banner appears', 'Signed out on this device' in a.inner_text('#top'), a.inner_text('#top'))
    check('Status shows signed out', 'Signed out' in a.inner_text('#status'), a.inner_text('#status'))
    tab(a, 'Today'); check('Entries still on the device after being signed out', a.input_value('#goal') != '')
    shot(a, '60-expired', False)
    tab(a, 'More'); a.wait_for_selector('#gis-test'); a.click('#gis-test'); a.wait_for_timeout(1500)
    check('Signing in again resumes syncing', 'Synced' in a.inner_text('#status'), a.inner_text('#status'))

    # ---------- 10. Sign out & remove from this device ----------
    tab(b, 'More'); b.wait_for_timeout(200)
    if 'Signed out' in b.inner_text('#status'): b.wait_for_selector('#gis-test'); b.click('#gis-test'); b.wait_for_timeout(1500)
    b.click('[data-act=signoutwipe]'); b.click('[data-act=signoutwipe]'); b.wait_for_timeout(1500)
    keys_b = b.evaluate('Object.keys(localStorage)')
    check('Sign out & remove clears the account from the device', not any(k.startswith('tempo:g:') for k in keys_b), str(keys_b))

    for nm, errs in [('phone', errs_a), ('desktop', errs_b), ('tashana', errs_c)]:
        check(f'No script errors ({nm})', not errs, '; '.join(errs[:3]))
    browser.close()

fails = [r for r in results if not r[1]]
print(f'\n{len(results) - len(fails)} passed, {len(fails)} failed')
json.dump([{'test': n, 'ok': ok, 'detail': d} for n, ok, d in results], open(os.path.join(OUT, 'results.json'), 'w'), indent=1)
sys.exit(1 if fails else 0)
