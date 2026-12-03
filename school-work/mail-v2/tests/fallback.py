import os
from playwright.sync_api import sync_playwright

URL = f'http://127.0.0.1:{os.getenv("MAIL_LOCAL_PORT", "8765")}/school-work/ai-mail.html'
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'),
                                        args=['--no-sandbox', '--disable-gpu'])
    page = browser.new_page()
    page.add_init_script("Object.defineProperty(navigator, 'gpu', { value: undefined });")
    page.goto(URL)
    scenarios = """
        async (mode) => {
          const { analyze } = await import('./mail-v2/models.mjs');
          const { connectDatabase } = await import('./mail-v2/storage.mjs');
          const { buildIndex, fields, weights } = await import('./mail-v2/core.mjs');
          const { demoRoles, demoId, demoDocument } = await import('./mail-v2/sample.mjs');
          const db = await connectDatabase(false);
          const doc = demoDocument(0);
          delete doc.body;
          return analyze(doc, db, demoRoles, buildIndex(demoRoles, []),
            { mode, institution: demoId, fields, weights }, AbortSignal.timeout(240000), () => {});
        }
    """
    result = page.evaluate(scenarios, 'precise')
    assert result['mode'] == '표준' and not result['bodyAnalyzed'] and 'WebGPU 미지원' in result['errors'][0], result
    context = browser.new_context()
    page = context.new_page()
    page.route('**/assets/transformers/transformers.min.js', lambda route: route.abort())
    page.goto(URL)
    result = page.evaluate(scenarios, 'standard')
    assert result['mode'] == '경량' and result['all'][0]['id'] == 'W01' and result['errors'][0].startswith('임베딩'), result
    print('WebGPU 미지원, 모델 받기 실패 및 본문 미제공 대체 동작 통과')
