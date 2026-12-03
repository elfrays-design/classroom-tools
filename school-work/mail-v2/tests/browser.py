import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

PORT = os.environ.get('MAIL_PORT', '3000')
FIXTURES = Path(__file__).resolve().parents[1] / 'fixtures'
DEMO = f'http://mail.test:{PORT}/school-work/ai-mail.html'
LOCAL = f'http://127.0.0.1:{PORT}/school-work/ai-mail.html'

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'),
        args=['--no-sandbox', '--host-resolver-rules=MAP mail.test 127.0.0.1', '--no-proxy-server'])
    context = browser.new_context()
    page = context.new_page()
    errors, remote = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('request', lambda request: remote.append(request.url) if not request.url.startswith((DEMO.rsplit('/', 2)[0], LOCAL.rsplit('/', 2)[0], 'blob:')) else None)
    page.goto(DEMO)
    expect(page.get_by_text('가상 한빛초등학교')).to_be_visible()
    page.get_by_role('button', name='신규 공문함', exact=True).click()
    expect(page.locator('#inboxRows tr')).to_have_count(3)
    page.get_by_role('button', name='가상 공문 유입').click()
    page.get_by_role('button', name='지금 감시').click()
    expect(page.locator('#inboxRows tr')).to_have_count(4)
    page.get_by_role('button', name='지금 감시').click()
    expect(page.locator('#inboxRows tr')).to_have_count(4)
    page.locator('#allDocs').check()
    page.get_by_role('button', name='선택 공문 분석').click()
    expect(page.locator('#selectedCount')).to_have_text('0건 선택')
    page.locator('#inboxRows tr').first.get_by_role('button', name='상세').click()
    expect(page.locator('#result')).to_contain_text('경량 모드')
    page.locator('#confirmForm input[name=learn]').check()
    page.get_by_role('button', name='담당자 확정', exact=True).click()
    expect(page.locator('#result')).to_contain_text('담당 확정')
    page.get_by_role('button', name='가상 배부 처리').click()
    expect(page.locator('#result')).to_contain_text('가상 배부 완료')
    expect(page.locator('#dispatch')).to_be_hidden()
    page.get_by_role('button', name='배부 이력', exact=True).click()
    expect(page.locator('#logRows')).to_contain_text('가상 배부 완료')
    with page.expect_download() as export:
        page.get_by_role('button', name='CSV 내보내기').click()
    assert '가상 배부 완료' in Path(export.value.path()).read_text()
    page.get_by_role('button', name='문서등록대장 학습', exact=True).click()
    expect(page.locator('#historyStats')).to_contain_text('전체 61건')
    page.locator('#historyImport input[type=file]').set_input_files(FIXTURES / 'synthetic-training-10000.xlsx')
    expect(page.locator('#historyImport')).to_contain_text('중복 60건', timeout=20000)
    page.locator('#historyImport').get_by_label('가져오기 방식').select_option('replace')
    expect(page.locator('#historyImport')).to_contain_text('유효 10000건')
    page.on('dialog', lambda dialog: dialog.accept())
    page.get_by_role('button', name='검증 자료 저장').click()
    expect(page.locator('#historyStats')).to_contain_text('전체 10000건')
    page.reload()
    expect(page.get_by_text('10000', exact=True)).to_be_visible()
    page.goto(LOCAL)
    expect(page.get_by_text('기관 로컬 실행판')).to_be_visible()
    page.get_by_role('button', name='신규 공문함', exact=True).click()
    expect(page.get_by_role('button', name='가상 공문 유입')).to_be_hidden()
    page.get_by_role('button', name='학교 업무분장', exact=True).click()
    page.locator('#roleImport input[type=file]').set_input_files(FIXTURES / 'duty-roster.xlsx')
    expect(page.locator('#roleImport')).to_contain_text('유효 15건')
    page.get_by_role('button', name='검증 자료 저장').click()
    expect(page.locator('#roleList tbody tr')).to_have_count(15)
    page.get_by_role('button', name='AI 공문 분석', exact=True).click()
    page.locator('input[name=id]').filter(visible=True).fill('LOCAL-1')
    page.locator('input[name=title]').fill('디지털 교과서 및 무선망 정보화기기 조사')
    page.locator('textarea[name=body]').fill('LOCAL-ONLY-본문 검증 텍스트')
    page.get_by_role('button', name='저장 및 분석').click()
    expect(page.locator('#result')).to_contain_text('가상 담당 1')
    stored = page.evaluate("""async () => {
      const db = await new Promise(resolve => {
        const r = indexedDB.open('school-mail-local-v2'); r.onsuccess = () => resolve(r.result);
      });
      return await new Promise(resolve => {
        const r = db.transaction('institutions').objectStore('institutions').get('local-school');
        r.onsuccess = () => resolve(JSON.stringify(r.result));
      });
    }""")
    assert 'LOCAL-ONLY' not in stored and '"body":"LOCAL' not in stored
    assert not errors, errors
    assert not remote, remote
    print(json.dumps({'workflow': 'passed', 'externalRequests': remote, 'pageErrors': errors,
                      'userAgent': page.evaluate('navigator.userAgent')}, ensure_ascii=False, indent=2))
    browser.close()
