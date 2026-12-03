import json
import os
from playwright.sync_api import sync_playwright

MODE = os.getenv('MAIL_TEST_MODE', 'standard')
COUNT = int(os.getenv('MAIL_TEST_COUNT', '120'))
PORT = os.getenv('MAIL_LOCAL_PORT', '8765')
URL = f'http://127.0.0.1:{PORT}'

with sync_playwright() as playwright:
    flags = ['--no-sandbox', '--no-proxy-server']
    if MODE == 'precise':
        flags += ['--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    browser = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM', '/usr/bin/chromium'), args=flags)
    page = browser.new_page()
    requests = []
    page.on('request', lambda request: requests.append((request.method, request.url)))
    debug = bool(os.getenv('MAIL_TEST_DEBUG'))
    if debug:
        page.expose_function('showProgress', lambda text: print(text, flush=True))
        page.on('console', lambda message: print(message.type, message.text[:500], flush=True))
        page.on('response', lambda response: print(response.status, response.url, flush=True))
    page.goto(URL + '/school-work/ai-mail.html')
    print(json.dumps(page.evaluate("""async ({mode, count, debug}) => {
      const { analyze, embeddingIndex } = await import('./mail-v2/models.mjs');
      const { connectDatabase } = await import('./mail-v2/storage.mjs');
      const { buildIndex, weights, fields } = await import('./mail-v2/core.mjs');
      const { demoRoles, evaluation, fixtureHistory, demoId } = await import('./mail-v2/sample.mjs');
      const db = await connectDatabase(false);
      const corpus = buildIndex(demoRoles, fixtureHistory());
      const signal = AbortSignal.timeout(1_800_000);
      const initStart = performance.now();
      if (mode !== 'light') await embeddingIndex(db, demoId, corpus, signal, () => {});
      const initMs = performance.now() - initStart;
      const measurements = { mode, initMs, count, first: 0, top3: 0, review: 0, falsePriority: 0, elapsed: 0, modes: {}, errors: {}, progress: [] };
      const begin = performance.now();
      for (const doc of evaluation.slice(0, count)) {
        const result = await analyze(doc, db, demoRoles, corpus, { weights, fields, institution: demoId, mode }, signal, text => {
          if (measurements.progress.length < 100) measurements.progress.push(text);
          if (debug) void window.showProgress(text);
        });
        const top = result.level !== '분류 불가' && result.all[0]?.id === doc.role;
        measurements.first += +top;
        measurements.top3 += +(result.level !== '분류 불가' && result.all.some(candidate => candidate.id === doc.role));
        measurements.review += +(result.level !== '우선 추천');
        measurements.falsePriority += +(result.level === '우선 추천' && !top);
        measurements.modes[result.mode] = (measurements.modes[result.mode] || 0) + 1;
        for (const error of result.errors) measurements.errors[error] = (measurements.errors[error] || 0) + 1;
        if (debug) void window.showProgress(JSON.stringify({ mode: result.mode, errors: result.errors }));
      }
      if (mode !== 'precise') delete measurements.progress;
      measurements.meanMs = (performance.now() - begin) / count;
      measurements.jsHeapMiB = performance.memory?.usedJSHeapSize / 1048576;
      measurements.webgpuExposed = !!navigator.gpu;
      return measurements;
    }""", {'mode': MODE, 'count': COUNT, 'debug': debug}), ensure_ascii=False, indent=2), flush=True)
    external = [item for item in requests if not item[1].startswith((URL + '/', 'blob:'))]
    print(json.dumps({'requests': len(requests), 'external': external}, indent=2))
    assert not external and all(method == 'GET' for method, _ in requests)
