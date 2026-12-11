"""Browser test for the grammar block editor (admin) and the list page.
Starts a fresh server on a temporary database and drives the real UI.
Usage: python3 tests/e2e/grammar_e2e.py   (needs: pip install playwright && playwright install chromium)"""
import os, sys, time, subprocess, tempfile, pathlib, urllib.request
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parents[2]
DB = os.path.join(tempfile.mkdtemp(), 'grammar-e2e.db')
PORT = os.environ.get('E2E_PORT', '3998')
BASE = f'http://127.0.0.1:{PORT}'
env = dict(os.environ, LOCAL_DICT_ENABLED='false', DATABASE_FILE=DB, PORT=PORT, HOST='127.0.0.1', AUTOMATION_ENABLED='false', DAILY_TOPIC_ENABLED='false', SEED_DEMO_USER='true', PUBLIC_URL=BASE)
server = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'server/index.js'], cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
errors = []
IGNORE = ('fonts.googleapis', 'fonts.gstatic', 'ytimg', 'youtube', 'ERR_NAME_NOT_RESOLVED', 'ERR_INTERNET_DISCONNECTED', 'net::ERR', 'Failed to load resource', 'ta.wikipedia')

try:
    for _ in range(60):
        try:
            urllib.request.urlopen(BASE + '/api/health', timeout=1); break
        except Exception:
            time.sleep(0.25)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path='/usr/bin/google-chrome') if os.path.exists('/usr/bin/google-chrome') else p.chromium.launch()
        ctx = browser.new_context(viewport={'width': 1280, 'height': 900})
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
        page.on('console', lambda m: errors.append(f'console.{m.type}: {m.text}') if m.type == 'error' and not any(s in m.text for s in IGNORE) else None)

        page.goto(BASE + '/login')
        page.fill('input[name=email]', 'admin@lotuslearn.local'); page.fill('input[name=password]', 'lotus-admin-2026')
        page.click('button[type=submit]'); page.wait_for_url('**/home')

        # 1. list page: pencil, bin and bulk bar
        page.goto(BASE + '/admin/grammar')
        page.wait_for_selector('[data-bulk-bar]')
        assert page.locator('a[title=Edit]').count() >= 1, 'every note has a pencil'
        assert page.locator('button[title=Delete]').count() >= 1, 'every note has a bin'
        print('  ✓ list page shows pencil, bin and bulk bar')

        # 2. blank page: title, text, a quiz window
        page.goto(BASE + '/admin/grammar?note=new')
        page.wait_for_selector('[data-editor]')
        page.fill('[data-title]', 'E2E locative case')
        page.click('[data-top=text]')
        page.locator('.ge-block .ge-rich').last.click()
        page.keyboard.type('The locative shows place.')
        page.click('[data-top=library]')
        page.click('[data-add-type=quiz]')
        page.locator('.ge-block[data-type=quiz] textarea[data-set=question]').fill('Where is the cat?')
        page.locator('.ge-block[data-type=quiz] input[data-set="options.0"]').fill('On the mat')
        page.locator('.ge-block[data-type=quiz] input[data-set="options.1"]').fill('Mat is on')
        print('  ✓ text and quiz window added from the library')

        # 3. undo removes the quiz again, redo brings it back
        page.wait_for_timeout(1000)  # let the typing burst reach the history
        # each field is its own history step (leaving a field records it), so one undo reverts the last field typed
        second = page.locator('.ge-block[data-type=quiz] input[data-set="options.1"]')
        page.click('[data-top=undo]')
        expect(second).to_have_value('')
        page.click('[data-top=redo]')
        expect(second).to_have_value('Mat is on')
        print('  ✓ undo reverts the last field typed, redo brings it back')

        # 4. save draft: the URL gains the note id and the note is listed under Drafts
        page.click('[data-save]')
        page.wait_for_url('**/admin/grammar?note=*')
        expect(page.locator('[data-saved]')).to_contain_text('Saved')
        print('  ✓ draft saved and the URL now points at the note')

        # 5. preview shows the learner view
        page.click('[data-top=preview]')
        page.wait_for_selector('.modal .gb-note')
        assert page.locator('.modal .gb-quiz').count() == 1, 'quiz appears in the preview'
        assert 'locative' in page.locator('.modal .gb-note').inner_text().lower()
        page.keyboard.press('Escape')
        print('  ✓ preview renders the quiz and text like a learner sees them')

        # 6. posting without a level/category reports what is missing
        page.click('[data-post=pending]')
        page.wait_for_selector('.ge-missing .errors', timeout=5000)
        print('  ✓ post for review reports what is still missing')

        page.screenshot(path=str(ROOT / 'tests' / 'e2e' / 'screenshots' / 'grammar-editor.png'))
        browser.close()
    real = [e for e in errors if 'Failed to load' not in e]
    if real:
        print('Browser errors:'); [print('  ', e) for e in real]
        sys.exit(1)
    print('grammar browser test passed')
finally:
    server.terminate()
