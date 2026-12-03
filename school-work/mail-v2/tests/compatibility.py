import os
from playwright.sync_api import sync_playwright, expect

ROOT = f'http://127.0.0.1:{os.getenv("MAIL_PORT", "3000")}/school-work'

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'), args=['--no-sandbox'])
    page = browser.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(ROOT + '/index.html')
    expect(page.get_by_role('link', name='AI 공문비서 2.0', exact=True)).to_have_attribute('href', './ai-mail.html')
    expect(page.locator('#merge h2')).to_contain_text('엑셀 자료취합')
    for path, title in [('survey.html', '설문'), ('document-maker.html', '문서 원클릭 제작'), ('ai.html', '공통 로컬 AI')]:
        page.goto(ROOT + '/' + path)
        assert title in page.title()
        expect(page.locator('h1').first).to_be_visible()
    page.goto(ROOT + '/index.html#trip')
    assert page.locator('#trip').count()
    assert not errors, errors
    print('기존 도구 진입점 브라우저 확인 통과')
