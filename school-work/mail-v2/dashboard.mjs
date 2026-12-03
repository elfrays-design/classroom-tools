import { assignment, buildIndex, dateToday, eligibility, fields, normalize, weights } from './core.mjs';
import { analyze, embeddingIndex, embeddingVersion, llmVersion } from './models.mjs';
import { connectDatabase, read, write } from './storage.mjs';
import { SimulatedInbox, UnconfiguredEdufine, notice, status } from './adapter.mjs';
import { active, csv, historyLabels, roleError, roleLabels, sheets, validateRows, validDate } from './imports.mjs';
import { demoDocument, demoId, demoRoles, fixtureHistory } from './sample.mjs';
import { loopback } from './assets.mjs';

const $ = id => document.getElementById(id);
const demo = !loopback;
const formatTime = time => time ? new Date(time).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '기록 없음';
const percent = value => Math.round((value || 0) * 100) + '점';
const modes = { light: '경량', standard: '표준', precise: '정밀', auto: '자동' };
const pages = [...$('nav').querySelectorAll('button')];
const selected = new Set();
const bodies = new Map();
const transientResults = new Map();
let institution = demo ? demoId : localStorage.getItem('mail-v2-institution') || 'local-school';
let db, data, timer, controller, openId, editRole, index, indexedRoles, indexedHistory;
let checking = false;
let watchEpoch = 0;
let activeDoc;
let lastMode;
let toastTimer;
let currentPage;

function element(tag, text, attributes = {}) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}
function button(text, action, className = 'outline') {
  const b = element('button', text, { type: 'button', class: className });
  b.addEventListener('click', safe(action));
  return b;
}
function display(id, text) { $(id).textContent = text; }
function message(text, error = false) {
  const node = $('message');
  node.hidden = false;
  node.classList.toggle('error', error);
  node.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.hidden = true; }, error ? 12000 : 5500);
}
function safe(handler) {
  return async event => {
    try { await handler(event); } catch (error) { message(error?.message || String(error), true); }
  };
}
function submit(id, handler) {
  $(id).addEventListener('submit', safe(event => {
    event.preventDefault();
    return handler(Object.fromEntries(new FormData(event.currentTarget)));
  }));
}
function replace(id, nodes, empty = '표시할 자료가 없습니다.') {
  $(id).replaceChildren(...(nodes.length ? nodes : [element('p', empty, { class: 'empty' })]));
}
function row(text, action) {
  const item = element('div', undefined, { class: 'row' });
  item.append(element('span', text));
  if (action) item.append(' ', action);
  return item;
}
function options(select, list, placeholder) {
  const old = select.value;
  select.replaceChildren(...(placeholder ? [new Option(placeholder, '')] : []),
    ...list.map(([value, label]) => new Option(label, value)));
  if ([...select.options].some(option => option.value === old)) select.value = old;
}
function table(headers, rows, empty) {
  if (!rows.length) return element('p', empty || '표시할 자료가 없습니다.', { class: 'empty' });
  const t = element('table');
  const header = t.createTHead().insertRow();
  for (const title of headers) header.append(element('th', title, { scope: 'col' }));
  const body = t.createTBody();
  for (const cells of rows) {
    const tr = body.insertRow();
    for (const cell of cells) tr.insertCell().append(cell instanceof Node ? cell : String(cell ?? ''));
  }
  return t;
}
function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = element('a', undefined, { download: name, href: url });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function progress(text) { display('modelState', text); message(text); }
function initial() {
  return {
    revision: 0, institution, name: demo ? '가상 한빛초등학교' : '학교 업무공간',
    roles: demo ? structuredClone(demoRoles) : [], history: demo ? fixtureHistory() : [],
    docs: [], incomingIds: demo ? [0, 1, 2] : [],
    changes: [], errors: [], minutes: 5, updated: '', notifications: false,
    settings: { mode: 'light', institution, weights: { ...weights }, fields: { ...fields } }
  };
}
let saves = Promise.resolve();
function save(updater) {
  const task = saves.then(async () => {
    const snapshot = data;
    const updated = updater(snapshot);
    const revision = snapshot.revision || 0;
    const next = { ...snapshot, ...updated, revision: revision + 1 };
    await write(db, 'institutions', institution, next, revision);
    data = next;
  });
  saves = task.catch(() => {});
  return task;
}
function getIndex() {
  if (indexedRoles !== data.roles || indexedHistory !== data.history) {
    index = buildIndex(data.roles, data.history);
    indexedRoles = data.roles;
    indexedHistory = data.history;
  }
  return index;
}
function guardWork() {
  if (controller || checking) throw Error('진행 중인 분석 또는 감시를 완료한 뒤 다시 시도하세요.');
}
function logError(text) {
  return save(state => ({ errors: [{ time: new Date().toISOString(), text }, ...state.errors].slice(0, 50) }));
}
function updateDoc(id, updater) {
  return save(state => ({ docs: state.docs.map(doc => doc.id === id ? updater(doc) : doc) }));
}
function go(page) {
  currentPage = page;
  for (const tab of pages) {
    const target = tab.dataset.page;
    $(target).hidden = target !== page;
    if (target === page) {
      tab.setAttribute('aria-current', 'page');
      display('pageTitle', tab.textContent);
    } else tab.removeAttribute('aria-current');
  }
  if (page === 'analysis') renderAnalysis();
  render();
}
function guidance() {
  return (timer ? '감시 중' : '감시 중지') + ' · 마지막 감시 ' + formatTime(data.lastCheck);
}
function renderOverview() {
  const stats = [
    ['오늘 접수 공문', data.docs.filter(doc => doc.date === dateToday()).length],
    ['미분석 공문', data.docs.filter(doc => doc.status === 'pending').length],
    ['AI 추천 완료', data.docs.filter(doc => doc.status === 'recommended').length],
    ['검토 필요', data.docs.filter(doc => doc.status === 'review').length],
    ['실제 배부 완료', data.docs.filter(doc => doc.status === 'dispatched').length],
    ['전체 학습 문서', data.history.length],
    ['현재 AI 실행모드', lastMode || modes[data.settings.mode]]
  ];
  replace('metrics', stats.map(([label, count]) => {
    const card = element('div', label, { class: 'metric' });
    card.append(element('strong', String(count)));
    return card;
  }));
  replace('recent', data.docs.slice().reverse().slice(0, 5).map(doc =>
    row(`${doc.title} · ${status[visibleStatus(doc)]}`, button('상세', () => viewDoc(doc.id)))));
  display('watchSummary', guidance());
  const counts = new Map();
  for (const doc of data.docs.filter(doc => doc.final)) {
    const duty = doc.final.duty;
    counts.set(duty, (counts.get(duty) || 0) + 1);
  }
  replace('workCounts', [...counts].map(([duty, n]) => row(duty + ' · ' + n + '건')), '확정 이력이 없습니다.');
  replace('errors', data.errors.slice(0, 5).map(error => row(formatTime(error.time) + ' · ' + error.text)), '기록된 오류가 없습니다.');
}
const docById = id => data.docs.find(doc => doc.id === id);
const visibleStatus = doc => activeDoc === doc.id ? 'running' : doc.status;
function filteredInbox() {
  const query = normalize($('inboxSearch').value);
  const filter = $('inboxStatus').value;
  const order = $('sort').value;
  return data.docs.filter(doc => (!filter || filter === visibleStatus(doc)) &&
    normalize([doc.id, doc.title, doc.sender].join(' ')).includes(query)).slice().reverse().sort((a, b) =>
      order === 'score' ? (b.result?.all[0]?.score || 0) - (a.result?.all[0]?.score || 0)
        : order === 'oldest' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date));
}
function selectionState() {
  const visible = filteredInbox();
  const count = visible.filter(doc => selected.has(doc.id)).length;
  $('allDocs').checked = visible.length > 0 && count === visible.length;
  $('allDocs').indeterminate = count > 0 && count < visible.length;
  display('selectedCount', selected.size + '건 선택');
  $('batch').disabled = !selected.size || !!controller;
}
function renderInbox() {
  const rows = filteredInbox().map(doc => {
    const result = doc.result?.level === '분류 불가' ? undefined : doc.result?.all[0];
    const selectedBox = element('input', undefined, { type: 'checkbox', 'aria-label': doc.title + ' 선택' });
    selectedBox.checked = selected.has(doc.id);
    selectedBox.addEventListener('change', () => {
      if (selectedBox.checked) selected.add(doc.id);
      else selected.delete(doc.id);
      selectionState();
    });
    const tr = element('tr');
    const title = element('div', doc.title);
    title.append(element('small', doc.id));
    for (const value of [selectedBox, doc.date, doc.sender, title, doc.final ? doc.final.name + ' / ' + doc.final.duty
      : result ? result.name + ' / ' + result.duty : '—', result ? percent(result.score) : '—',
    element('span', status[visibleStatus(doc)], { class: 'badge' }), button('상세', () => viewDoc(doc.id))]) {
      tr.insertCell().append(value);
    }
    return tr;
  });
  const placeholder = element('tr');
  placeholder.append(element('td', '조건에 맞는 공문이 없습니다.', { colspan: '8', class: 'empty' }));
  $('inboxRows').replaceChildren(...(rows.length ? rows : [placeholder]));
  selectionState();
}
function analysisForm(doc) {
  const form = $('documentForm');
  for (const key of ['id', 'title', 'sender', 'senderDepartment', 'date', 'body']) {
    form.elements.namedItem(key).value = key === 'date' ? doc?.date || dateToday() : doc?.[key] || '';
  }
  for (const key of ['id', 'title', 'sender', 'senderDepartment', 'date']) {
    form.elements.namedItem(key).readOnly = !!doc;
  }
}
async function viewDoc(id) {
  const doc = docById(id);
  openId = id;
  if (doc.virtual && !bodies.has(id)) {
    const full = await new SimulatedInbox(data.incomingIds.map(demoDocument)).detail(id);
    bodies.set(id, full.body);
  }
  analysisForm({ ...doc, body: bodies.get(id) });
  go('analysis');
}
function targetOptions(form, preferred) {
  const roles = data.roles.filter(role => !eligibility(role, institution));
  options(form.elements.role, roles.map(role => [role.id, `${role.duty} · ${assignment(role).name} (${assignment(role).personId})`]), '업무 선택');
  form.elements.role.value = preferred && roles.some(role => role.id === preferred) ? preferred : '';
  cardOptions(form);
}
function availableCards(role) {
  const ids = (role.alternateCards || '').split(/[;,|]/).map(id => id.trim());
  const cards = new Map([[role.cardId, role.card]]);
  for (const entry of data.roles) {
    if (ids.includes(entry.cardId) && entry.institution === institution && entry.active && entry.cardActive !== false &&
        (!entry.start || entry.start <= dateToday()) && (!entry.end || entry.end >= dateToday())) cards.set(entry.cardId, entry.card);
  }
  return cards;
}
function cardOptions(form) {
  const role = data.roles.find(item => item.id === form.elements.role.value);
  options(form.elements.card, role ? [...availableCards(role)] : [], role ? undefined : '업무 선택 후 표시');
}
function renderAnalysis() {
  const doc = docById(openId);
  const result = transientResults.get(doc?.id) || doc?.result;
  const nodes = [];
  if (activeDoc === openId && activeDoc) nodes.push(element('p', '공문 분석 중…'));
  if (doc) nodes.push(element('p', `${doc.id} · ${status[visibleStatus(doc)]}`, { class: 'badge' }));
  if (result) {
    nodes.push(element('p', `${result.level} · ${result.mode} 모드 · ${result.elapsed} ms`));
    if (!result.bodyAnalyzed) nodes.push(element('p', '본문이 없어 제목과 발송 정보로 분석했습니다.', { class: 'muted' }));
    if (result.errors.length) nodes.push(element('p', result.errors.join(' / '), { class: 'notice' }));
    const info = result.analysis;
    if (info.summary) nodes.push(row('핵심내용 · ' + info.summary));
    if (info.excerpt) nodes.push(row('본문 관련 문구 · ' + info.excerpt));
    if (info.reason) nodes.push(row('WebLLM 추천 근거 · ' + info.reason));
    if (info.deadline) nodes.push(row('제출기한 관련 정보 · ' + info.deadline));
    if (info.request) nodes.push(row('요청사항 · ' + info.request));
    for (const [i, role] of result.all.entries()) {
      const item = element('div', undefined, { class: 'candidate' });
      const label = result.level === '분류 불가' ? '참고 후보 ' + (i + 1) : (i + 1) + '순위';
      item.append(element('strong', `${label}  ${role.name} · ${role.duty}`),
        element('p', `${role.card} · ${percent(role.score)} (참고 점수)`),
        element('p', '일치 키워드 · ' + (role.keywordsMatched.join(', ') || '없음'), { class: 'muted' }));
      const detail = element('details');
      const evidence = role.evidence.map(match =>
        `${match.row.title} (${match.row.id})${match.similarity ? ' · 의미 유사도 ' + match.similarity.toFixed(3) : ''}`);
      const collaboration = [...new Set([...(role.collaboration || '').split(/[;,|]/).map(id => id.trim()),
        ...(i === 0 ? info.collaboration : [])])].map(id => data.roles.find(candidate => candidate.id === id))
        .filter(candidate => candidate && !eligibility(candidate, institution)).map(candidate => candidate.duty);
      detail.append(element('summary', '분류 근거 보기'),
        element('p', `TF-IDF ${percent(role.tfidf)} · BM25 ${percent(role.bm25)} · 임베딩 ${result.mode === '경량' ? '미실행' : percent(role.parts.semantic)} · 과거 배부 ${percent(role.parts.history)} · 업무 규칙 ${percent(role.parts.duty)}`),
        element('p', '업무·담당자·과제카드 규칙 · ' + (eligibility(data.roles.find(current => current.id === role.id) || { active: false }, institution) || '현재 업무 유효')),
        element('p', '협조 업무 · ' + (collaboration.join(', ') || '등록된 협조 업무 없음')),
        ...evidence.map(text => row(text)));
      item.append(detail);
      nodes.push(item);
    }
  }
  if (doc?.final) nodes.push(row(`담당 확정 · ${doc.final.name} · ${doc.final.duty} · ${doc.final.card}`,
    button('담당자 복사', async () => { await navigator.clipboard.writeText(doc.final.name); message('담당자 이름을 복사했습니다.'); })));
  if (doc?.receipt) nodes.push(row('가상 배부 확인번호 · ' + doc.receipt.receipt));
  if (doc?.error) nodes.push(row('처리 실패 · ' + doc.error));
  replace('result', nodes, '분석 결과가 여기에 표시됩니다.');
  display('bodyNote', '본문 원문은 탭 메모리에만 둡니다.');
  const form = $('confirmForm');
  form.hidden = !doc || !result || !!doc.final || !!controller;
  if (!form.hidden) targetOptions(form, result.level !== '분류 불가' ? result.all[0]?.id : '');
  $('dispatch').hidden = !(doc?.virtual && doc.status === 'confirmed');
  $('documentForm').querySelector('button').disabled = !!controller || !!doc?.final;
}
function renderHistory() {
  const counts = new Map();
  for (const item of data.history) {
    if (!item.excluded) counts.set(item.role, (counts.get(item.role) || 0) + 1);
  }
  const valid = [...counts.values()].reduce((sum, count) => sum + count, 0);
  display('historyStats', `전체 ${data.history.length}건 · 유효 ${valid}건 · 갱신 ${formatTime(data.updated)}`);
  replace('historyCounts', [...counts].map(([id, count]) => row(`${id} · ${count}건`)));
  const query = normalize($('historySearch').value);
  const found = data.history.filter(item => normalize(item.title + ' ' + item.id).includes(query)).slice(0, 30);
  replace('historyRows', found.map(item => {
    const input = element('input', undefined, { 'aria-label': item.id + ' 학습 제목', maxlength: '500' });
    input.value = item.title;
    const node = row(`${item.id} · ${item.role} · ${item.excluded ? '제외됨' : '학습 사용'}`,
      button(item.excluded ? '다시 포함' : '색인에서 제외', async () => {
        guardWork();
        await editHistory(item.id, { excluded: !item.excluded });
      }));
    node.append(input, button('제목 저장', async () => {
      if (!input.value.trim()) throw Error('제목을 입력하세요.');
      guardWork();
      await editHistory(item.id, { title: input.value.trim() });
    }));
    return node;
  }), '검색된 학습자료가 없습니다.');
}
async function editHistory(id, patch) {
  await save(state => ({ history: state.history.map(item => item.id === id ? { ...item, ...patch } : item), updated: new Date().toISOString() }));
  render();
}
function roleEditor(role) {
  editRole = role?.id;
  for (const key of Object.keys(roleLabels)) {
    const field = $('roleForm').elements.namedItem(key);
    field.value = ['active', 'personActive', 'cardActive'].includes(key) ? String(role?.[key] !== false) : role?.[key] || '';
    if (key === 'id') field.readOnly = !!role;
  }
}
function renderRoles() {
  $('roleList').replaceChildren(table(['업무 ID', '부서', '업무', '현재 담당자', '과제카드', '상태', '수정'],
    data.roles.map(role => [role.id, role.department, role.duty, assignment(role).name, role.card,
      eligibility(role, institution) || '유효', button('수정', () => roleEditor(role))])));
  for (const formId of ['handoverForm', 'remapForm']) {
    options($(formId).querySelector('select'), data.roles.map(role => [role.id, role.id + ' · ' + role.duty]), '업무 선택');
  }
}
function renderHandover() {
  const role = data.roles.find(item => item.id === $('handoverForm').elements.role.value);
  display('currentPerson', role ? '현재 담당자 · ' + assignment(role).name + ' (' + assignment(role).personId + ')' : '인계할 업무를 선택하세요.');
  replace('handoverRows', [...data.changes].reverse().map(change => row(
    `${change.date} · ${change.role} · ${change.previous || '—'} → ${change.name} (${change.personId})`)));
}
function logData() {
  const sender = normalize($('logSender').value);
  const person = normalize($('logPerson').value);
  const role = normalize($('logRole').value);
  const date = $('logDate').value;
  const state = $('logStatus').value;
  return data.docs.slice().reverse().filter(doc => normalize(doc.sender).includes(sender) &&
    normalize(doc.final?.name).includes(person) && normalize([doc.final?.duty, doc.final?.role].join(' ')).includes(role) &&
    (!date || (doc.final?.time && new Date(doc.final.time).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }) === date)) &&
    (!state || visibleStatus(doc) === state));
}
function renderLog() {
  $('logRows').replaceChildren(table(['문서번호', '제목', '발송기관', '업무 및 담당자', '과제카드', '확정 시간', '처리상태'],
    logData().map(doc => [doc.id, doc.title, doc.sender, [doc.final?.duty, doc.final?.name].filter(Boolean).join(' / '),
      doc.final?.card, doc.final ? formatTime(doc.final.time) : '', status[visibleStatus(doc)]])));
}
function busyState() {
  $('stopAll').disabled = !controller && !timer && !checking;
  $('cancel').disabled = !controller;
  $('vectorIndex').disabled = !!controller;
  $('documentForm').querySelector('button').disabled = !!controller || !!docById(openId)?.final;
}
function render() {
  display('institutionName', data.name);
  display('machine', (lastMode || modes[data.settings.mode]) + ' 모드');
  display('watchDetail', guidance());
  busyState();
  if (currentPage === 'overview') renderOverview();
  if (currentPage === 'inbox') renderInbox();
  if (currentPage === 'history') renderHistory();
  if (currentPage === 'roles' || currentPage === 'handover') renderRoles();
  if (currentPage === 'handover') renderHandover();
  if (currentPage === 'log') renderLog();
}
async function checkInbox() {
  if (!demo || checking) return;
  checking = true;
  const epoch = watchEpoch;
  busyState();
  try {
    const adapter = new SimulatedInbox(data.incomingIds.map(demoDocument));
    const incoming = await adapter.list();
    if (epoch !== watchEpoch) return;
    let added = 0;
    await save(state => {
      if (epoch !== watchEpoch) return {};
      const ids = new Set(state.docs.map(doc => normalize(doc.id)));
      const next = incoming.filter(doc => !ids.has(normalize(doc.id))).map(doc => ({ ...doc, virtual: true, status: 'pending' }));
      added = next.length;
      return { docs: [...state.docs, ...next], lastCheck: new Date().toISOString() };
    });
    if (added) emit('가상 신규 공문 ' + added + '건을 분석 대기열에 등록했습니다.');
    render();
  } catch (error) {
    await logError('감시 · ' + error.message).catch(() => {});
    stopWatch();
    throw error;
  } finally {
    checking = false;
    busyState();
  }
}
function emit(text) {
  message(text);
  try { notice(text, data.notifications); } catch { /* Browser UI is still notified. */ }
}
function stopWatch() { watchEpoch++; clearInterval(timer); timer = undefined; if (data) render(); }
async function runDocuments(ids) {
  if (controller) throw Error('이미 분석 중입니다.');
  const cancel = new AbortController();
  controller = cancel;
  busyState();
  let processed = 0;
  try {
    const corpus = getIndex();
    for (const id of ids) {
      if (cancel.signal.aborted) break;
      const doc = docById(id);
      if (!doc || doc.final) continue;
      activeDoc = id;
      render();
      renderAnalysis();
      try {
        if (doc.virtual && !bodies.has(id)) {
          const full = await new SimulatedInbox(data.incomingIds.map(demoDocument)).detail(id);
          bodies.set(id, full.body);
        }
        const result = await analyze({ ...doc, body: bodies.get(id) }, db, data.roles, corpus, data.settings, cancel.signal, progress);
        cancel.signal.throwIfAborted();
        lastMode = result.mode;
        const state = result.level === '우선 추천' ? 'recommended' : 'review';
        const stored = { ...result, analysis: { review: result.analysis.review, collaboration: result.analysis.collaboration,
          summary: '', reason: '', request: '', deadline: '' } };
        await updateDoc(id, previous => ({ ...previous, result: stored, status: state, error: undefined }));
        transientResults.set(id, result);
        for (const error of result.errors) await logError(error);
        processed++;
        selected.delete(id);
        if (state === 'review') emit('검토가 필요한 공문이 있습니다.');
      } catch (error) {
        if (cancel.signal.aborted) break;
        await updateDoc(id, previous => ({ ...previous, status: 'failed', error: error.message }));
        await logError('분석 · ' + error.message);
      }
      activeDoc = undefined;
      render();
      renderAnalysis();
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    emit(cancel.signal.aborted ? '분석을 중단했습니다.' : `분석 완료 ${processed}건`);
  } finally {
    activeDoc = undefined;
    controller = undefined;
    render();
    renderAnalysis();
  }
}
function cancel() { controller?.abort(Error('사용자가 중단했습니다.')); }
function getTarget(roleId, cardId) {
  const role = data.roles.find(item => item.id === roleId);
  if (!role || eligibility(role, institution) || !availableCards(role).has(cardId)) throw Error('업무·담당자·과제카드 유효성을 확인하세요.');
  return role;
}
async function confirmDoc(fields) {
  guardWork();
  const doc = docById(openId);
  if (!doc?.result || doc.final) throw Error('먼저 분석을 마치세요.');
  const role = getTarget(fields.role, fields.card);
  const person = assignment(role);
  const top = doc.result.all[0];
  const changed = doc.result.level === '분류 불가' || top?.id !== role.id || top?.personId !== person.personId || top?.cardId !== fields.card;
  if (changed && !fields.reason.trim()) throw Error('추천과 다른 결과를 확정할 때는 수정 사유를 입력하세요.');
  const time = new Date().toISOString();
  const final = { ...person, role: role.id, duty: role.duty, card: availableCards(role).get(fields.card), cardId: fields.card, time,
    previous: doc.result.level === '분류 불가' ? '' : top?.id, reason: fields.reason.trim(),
    score: top?.score, rosterVersion: data.rosterVersion || 0, modelVersion: doc.result.version, learned: !!fields.learn };
  await save(state => {
    if (state.docs.find(item => item.id === doc.id)?.final) throw Error('이미 담당자가 확정되었습니다.');
    const existing = state.history.find(item => normalize(item.id) === normalize(doc.id));
    if (fields.learn && existing && !existing.feedback) throw Error('문서번호가 등록대장에 이미 있습니다. 학습 선택을 해제하거나 등록대장을 확인하세요.');
    const history = fields.learn ? [...state.history.filter(item => normalize(item.id) !== normalize(doc.id)),
      { id: doc.id, title: doc.title, sender: doc.sender, senderDepartment: doc.senderDepartment, date: doc.date,
        role: role.id, department: role.department, name: person.name, personId: person.personId, card: final.card, feedback: final }] : state.history;
    return { docs: state.docs.map(item => item.id === doc.id ? { ...item, final, status: 'confirmed' } : item),
      history, updated: fields.learn ? time : state.updated };
  });
  $('confirmForm').reset();
  renderAnalysis();
  render();
  message('담당자를 확정했습니다.');
}

function setupImporter(id, type, labels) {
  const host = $(id);
  const file = element('input', undefined, { type: 'file', accept: '.xlsx,.csv', 'aria-label': 'XLSX 또는 CSV 불러오기' });
  const workbench = element('div');
  const sheet = element('select', undefined, { 'aria-label': '시트' });
  const mode = element('select', undefined, { 'aria-label': '가져오기 방식' });
  options(mode, [['add', '기존 자료에 추가'], ['replace', '전체 교체']]);
  const grid = element('div', undefined, { class: 'fields' });
  const preview = element('div');
  let loaded;
  let records;
  const selectors = new Map();
  const runPreview = () => {
    const mapping = new Map([...selectors].filter(([, input]) => input.value !== '').map(([key, input]) => [key, +input.value]));
    return validateRows(type, records.rows.slice(1), mapping, data, institution, mode.value === 'replace');
  };
  const updatePreview = () => {
    preview.replaceChildren();
    try {
      const { output, errors, duplicates, unknown } = runPreview();
      preview.append(element('p', `전체 ${output.length + errors.length}건 · 유효 ${output.length}건 · 중복 ${duplicates}건 · 오류 ${errors.length}건 · 미매핑 담당자 ${[...unknown].slice(0, 12).join(', ') || '없음'}`));
      if (records.warn.length) preview.append(element('p', records.warn.slice(0, 5).join(' · ')));
      const previewTable = element('div', undefined, { class: 'table-shell' });
      previewTable.append(table(Object.values(labels), output.slice(0, 5).map(row => Object.keys(labels).map(key => row[key]))),
        ...errors.slice(0, 8).map(([line, problem]) => element('p', `${line}행 · ${problem}`, { class: 'muted' })));
      preview.append(previewTable);
      persist.disabled = !output.length || (mode.value === 'replace' && errors.length > 0);
    } catch (error) {
      preview.append(element('p', error.message));
      persist.disabled = true;
    }
  };
  const persist = button('검증 자료 저장', async () => {
    guardWork();
    const { output, errors } = runPreview();
    const replaceAll = mode.value === 'replace';
    if (!output.length || (replaceAll && errors.length)) throw Error('가져오기 자료를 검증하세요.');
    if (replaceAll && !window.confirm('이 기관의 해당 자료 전체를 교체합니다. 계속할까요?')) return;
    await save(state => {
      let rows = replaceAll ? output : [...state[type], ...output];
      if (type === 'roles') {
        rows = rows.map(role => ({ ...role, changes: state.roles.find(current => current.id === role.id)?.changes || role.changes }));
        const ids = new Set(rows.map(role => role.id));
        if (state.history.some(record => !ids.has(record.role))) throw Error('학습자료가 참조하는 업무 ID가 빠졌습니다. 업무 재매핑 후 다시 시도하세요.');
      }
      return { [type]: rows, updated: type === 'history' ? new Date().toISOString() : state.updated,
        rosterVersion: (state.rosterVersion || 0) + Number(type === 'roles') };
    });
    workbench.hidden = true;
    file.value = '';
    render();
    message(`${output.length}건을 가져왔습니다.`);
  }, '');
  const showSheet = () => {
    records = loaded[+sheet.value];
    selectors.clear();
    grid.replaceChildren();
    const headers = Array.from(records.rows[0] || [], (value, i) => [String(i), `${i + 1}열 · ${value || '(빈 제목)'}`]);
    for (const [key, label] of Object.entries(labels)) {
      const wrap = element('label', label);
      const select = element('select');
      options(select, headers, '지정 안 함');
      const found = records.rows[0]?.findIndex(value => normalize(value).replace(/\s+/g, '') === normalize(label).replace(/\s+/g, ''));
      if (found >= 0) select.value = String(found);
      selectors.set(key, select);
      select.addEventListener('change', updatePreview);
      wrap.append(select);
      grid.append(wrap);
    }
    updatePreview();
  };
  const labeled = (name, node) => { const wrap = element('label', name); wrap.append(node); return wrap; };
  host.append(labeled('학습용 파일 선택', file), workbench);
  workbench.append(labeled('시트 선택', sheet), grid, labeled('저장 방식', mode), preview, persist);
  workbench.hidden = true;
  sheet.addEventListener('change', showSheet);
  mode.addEventListener('change', updatePreview);
  file.addEventListener('change', safe(async () => {
    workbench.hidden = true;
    if (!file.files[0]) return;
    loaded = await sheets(file.files[0]);
    options(sheet, loaded.map((item, i) => [String(i), item.name]));
    sheet.value = '0';
    showSheet();
    workbench.hidden = false;
  }));
  return () => { workbench.hidden = true; file.value = ''; };
}

function validateBackup(value) {
  const keys = ['roles', 'history', 'docs', 'incomingIds', 'changes', 'errors'];
  if (!value || value.schema !== 2 || value.data?.institution !== institution ||
      keys.some(key => !Array.isArray(value.data[key]))) throw Error('현재 기관과 일치하는 2.0 백업을 선택하세요.');
  const restored = value.data;
  if (typeof restored.name !== 'string' || !Object.hasOwn(modes, restored.settings?.mode) ||
      !Number.isInteger(restored.minutes) || restored.minutes < 1 || restored.minutes > 60 ||
      Object.keys(weights).some(key => !Number.isFinite(restored.settings.weights?.[key]) || restored.settings.weights[key] < 0) ||
      Object.keys(fields).some(key => !Number.isFinite(restored.settings.fields?.[key]) || restored.settings.fields[key] < 0)) {
    throw Error('백업 설정 형식을 확인하세요.');
  }
  const ids = new Set(restored.roles.map(role => role?.id));
  if (ids.size !== restored.roles.length || restored.roles.some(role => !role || role.institution !== institution || (!role.legacyName && roleError(role))) ||
      restored.history.some(item => !item?.id || !item.title || !ids.has(item.role)) ||
      restored.docs.some(doc => !doc?.id || !doc.title || !Object.hasOwn(status, doc.status)) ||
      restored.incomingIds.some(id => !Number.isSafeInteger(id) || id < 0)) throw Error('백업 자료 관계를 확인하세요.');
  return { ...restored, settings: { ...restored.settings, institution }, docs: restored.docs.map(doc => {
    const { body, ...metadata } = doc;
    return metadata;
  }) };
}
function modelForm() {
  const form = $('modelForm');
  form.elements.mode.value = data.settings.mode;
  for (const group of ['weights', 'fields']) {
    for (const key of Object.keys(data.settings[group])) form.elements.namedItem(group + '.' + key).value = data.settings[group][key];
  }
  $('watchForm').elements.minutes.value = data.minutes;
  $('institutionForm').elements.institution.value = institution;
  $('institutionForm').elements.name.value = data.name;
}

async function init() {
  db = await connectDatabase(demo);
  data = await read(db, 'institutions', institution) || initial();
  display('environment', demo ? '공개 체험판 · 가상 자료' : '기관 로컬 실행판');
  display('boundary', demo ? '공개 체험판 · 실제 공문, 개인정보 및 비공개 업무자료를 입력하지 마세요.'
    : '기관 승인 로컬 환경 · 에듀파인에서 실제 담당자 지정은 수동으로 진행하세요.');
  display('adapterNotice', demo ? '가상 어댑터 사용 중. 가상 배부 결과는 실제 배부 건수에 포함되지 않습니다.'
    : '운영 연계 미설정. 기관 승인 규격 확보 전에는 자동 감시·승인형 지정·자동 지정이 비활성화됩니다.');
  $('simulateIncoming').hidden = !demo;
  $('checkNow').hidden = !demo;
  $('watchForm').querySelector('button').disabled = !demo;
  $('institutionForm').hidden = demo;
  $('migrate').hidden = demo;
  const closed = new UnconfiguredEdufine();
  $('watchForm').hidden = !demo;
  $('stopWatch').disabled = !demo;
  const allStatuses = Object.entries(status);
  options($('inboxStatus'), allStatuses, '전체 상태');
  options($('logStatus'), allStatuses, '전체 상태');
  pages.forEach(tab => tab.addEventListener('click', () => go(tab.dataset.page)));
  document.querySelectorAll('[data-go]').forEach(item => item.addEventListener('click', () => go(item.dataset.go)));
  for (const key of ['inboxSearch', 'inboxStatus', 'sort']) $(key).addEventListener('input', renderInbox);
  for (const key of ['logSender', 'logDate', 'logRole', 'logPerson', 'logStatus']) $(key).addEventListener('input', renderLog);
  $('historySearch').addEventListener('input', renderHistory);
  $('allDocs').addEventListener('change', () => {
    for (const doc of filteredInbox()) {
      if ($('allDocs').checked) selected.add(doc.id);
      else selected.delete(doc.id);
    }
    renderInbox();
  });
  const clearHistoryImport = setupImporter('historyImport', 'history', historyLabels);
  const clearRoleImport = setupImporter('roleImport', 'roles', roleLabels);
  $('checkNow').addEventListener('click', safe(checkInbox));
  $('simulateIncoming').addEventListener('click', safe(async () => {
    await save(state => ({ incomingIds: [...state.incomingIds, (state.incomingIds.at(-1) ?? -1) + 1] }));
    message('가상 접수함에 공문을 넣었습니다. 다음 감시에서 확인합니다.');
  }));
  submit('watchForm', async ({ minutes }) => {
    if (!demo) return closed.list();
    await save(() => ({ minutes: +minutes }));
    stopWatch();
    timer = setInterval(safe(checkInbox), data.minutes * 60000);
    await checkInbox();
    render();
  });
  $('stopWatch').addEventListener('click', stopWatch);
  $('stopAll').addEventListener('click', () => { cancel(); stopWatch(); message('감시를 중단했습니다. 진행 중인 분석에 취소를 요청했습니다.'); });
  $('notifications').addEventListener('click', safe(async () => {
    if (!globalThis.Notification) throw Error('이 브라우저에서 알림을 지원하지 않습니다.');
    if (await Notification.requestPermission() !== 'granted') throw Error('브라우저에서 알림 권한을 허용하세요.');
    await save(() => ({ notifications: true }));
    message('브라우저 알림을 사용합니다.');
  }));
  $('newDoc').addEventListener('click', () => { openId = undefined; analysisForm(); renderAnalysis(); });
  $('bodyFile').addEventListener('change', safe(async () => {
    const file = $('bodyFile').files[0];
    if (!file) return;
    if (file.size > 100000 || !/\.txt$/i.test(file.name)) throw Error('100 KB 이하의 UTF-8 TXT 파일을 선택하세요.');
    const content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    if (content.includes('\0') || content.length > 15000 || !content.trim()) throw Error('빈 파일이거나 본문 입력 범위를 초과했습니다.');
    $('documentForm').elements.body.value = content;
  }));
  submit('documentForm', async values => {
    if (controller) throw Error('이미 분석 중입니다.');
    const { body, ...metadata } = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]));
    if (!metadata.id || !metadata.title || !validDate(metadata.date)) throw Error('문서번호, 제목, 접수일을 확인하세요.');
    if (demo && !openId && /^sim-/i.test(metadata.id)) throw Error('SIM- 문서번호는 가상 접수함에서 사용합니다.');
    if (!openId) {
      await save(state => {
        if (state.docs.some(doc => normalize(doc.id) === normalize(metadata.id))) throw Error('이미 접수된 문서번호입니다.');
        return { docs: [...state.docs, { ...metadata, virtual: false, status: 'pending' }] };
      });
      openId = metadata.id;
      analysisForm({ ...metadata, body });
    } else if (docById(openId)?.final) throw Error('확정한 문서는 다시 분석할 수 없습니다.');
    bodies.set(openId, body);
    await runDocuments([openId]);
  });
  $('batch').addEventListener('click', safe(() => runDocuments([...selected])));
  $('cancel').addEventListener('click', cancel);
  $('confirmForm').elements.role.addEventListener('change', () => cardOptions($('confirmForm')));
  submit('confirmForm', confirmDoc);
  $('dispatch').addEventListener('click', safe(async () => {
    guardWork();
    const doc = docById(openId);
    if (!demo || !doc?.virtual || doc.status !== 'confirmed' || doc.receipt) throw Error('가상 배부 대상 상태를 확인하세요.');
    const role = getTarget(doc.final.role, doc.final.cardId);
    if (assignment(role).personId !== doc.final.personId) throw Error('현재 담당자가 달라졌습니다. 기관 업무분장을 확인하세요.');
    const receipt = await new SimulatedInbox([]).dispatch(doc, doc.final);
    await updateDoc(doc.id, previous => {
      if (previous.receipt) throw Error('이미 가상 배부된 문서입니다.');
      return { ...previous, receipt, status: 'simulated' };
    });
    renderAnalysis();
    render();
    emit('가상 배부 완료');
  }));
  for (const [key, label] of Object.entries(roleLabels)) {
    const wrap = element('label', label);
    const input = ['active', 'personActive', 'cardActive'].includes(key) ? element('select', undefined, { name: key })
      : element('input', undefined, { name: key, type: ['start', 'end'].includes(key) ? 'date' : 'text', maxlength: '500' });
    if (input.tagName === 'SELECT') options(input, [['true', '예'], ['false', '아니오']]);
    wrap.append(input);
    $('roleFields').append(wrap);
  }
  roleEditor();
  $('newRole').addEventListener('click', () => roleEditor());
  submit('roleForm', async values => {
    guardWork();
    const role = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]));
    const error = roleError(role);
    if (error) throw Error(error);
    for (const key of ['active', 'personActive', 'cardActive']) role[key] = active(role[key]);
    role.institution = institution;
    await save(state => {
      const existing = state.roles.find(item => normalize(item.id) === normalize(role.id));
      if (existing && editRole !== existing.id) throw Error('이미 등록된 업무 ID입니다.');
      return { roles: existing ? state.roles.map(item => item.id === existing.id ? { ...existing, ...role } : item) : [...state.roles, role],
        rosterVersion: (state.rosterVersion || 0) + 1 };
    });
    roleEditor(data.roles.find(item => item.id === role.id));
    render();
    message('업무분장을 저장했습니다.');
  });
  $('handoverForm').elements.role.addEventListener('change', renderHandover);
  submit('handoverForm', async ({ role: id, personId, name, date }) => {
    guardWork();
    if (!personId.trim() || !name.trim() || !date || !validDate(date)) throw Error('후임자와 적용일을 확인하세요.');
    await save(state => {
      const role = state.roles.find(item => item.id === id);
      if (!role || role.changes?.some(item => item.date === date)) throw Error('업무를 선택하고 기존 인계일과 중복되는지 확인하세요.');
      const previous = assignment(role, date);
      const change = { role: id, personId: personId.trim(), name: name.trim(), date, previous: previous.name, previousId: previous.personId };
      return {
        roles: state.roles.map(item => item.id === id ? { ...item, changes: [...(item.changes || []), change] } : item),
        changes: [...state.changes, change], rosterVersion: (state.rosterVersion || 0) + 1
      };
    });
    render();
    message('담당자 인계를 저장했습니다.');
  });
  submit('remapForm', async ({ source, target, documents }) => {
    guardWork();
    if (!target || source.trim() === target || !data.roles.some(role => role.id === target)) throw Error('기존 업무와 새 업무를 확인하세요.');
    const ids = new Set(documents.split(',').map(normalize).filter(Boolean));
    if (!window.confirm('선택한 학습자료의 업무 ID를 이동할까요?')) return;
    let count = 0;
    await save(state => ({ history: state.history.map(item => {
      if (item.role !== source.trim() || (ids.size && !ids.has(normalize(item.id)))) return item;
      count++;
      return { ...item, role: target };
    }), updated: new Date().toISOString() }));
    render();
    message(`${count}건의 업무 ID를 이동했습니다.`);
  });
  $('exportLog').addEventListener('click', () => download('공문-배부-이력.csv', csv([
    ['문서번호', '제목', '발송기관', '접수일', '업무 ID', '업무', '담당자 ID', '담당자', '과제카드 ID', '과제카드', '상태', '확정일시', '배부 확인번호'],
    ...logData().map(doc => [doc.id, doc.title, doc.sender, doc.date, doc.final?.role, doc.final?.duty, doc.final?.personId,
      doc.final?.name, doc.final?.cardId, doc.final?.card, status[visibleStatus(doc)], doc.final?.time, doc.receipt?.receipt])
  ]), 'text/csv;charset=utf-8'));
  const modelLabels = { weights: { lexical: 'TF-IDF/BM25', semantic: '임베딩', history: '과거 배부 이력', duty: '업무분장·키워드' },
    fields: { title: '제목 반영', sender: '발송기관·부서 반영', body: '본문 반영', duty: '업무 프로필 반영' } };
  for (const [group, labels] of Object.entries(modelLabels)) {
    for (const [key, label] of Object.entries(labels)) {
      const wrap = element('label', label);
      wrap.append(element('input', undefined, { name: group + '.' + key, type: 'number', min: '0', max: '100', step: '0.1', required: '' }));
      $('modelFields').append(wrap);
    }
  }
  submit('modelForm', async values => {
    guardWork();
    const settings = { mode: values.mode, institution };
    for (const [group, labels] of Object.entries(modelLabels)) {
      settings[group] = Object.fromEntries(Object.keys(labels).map(key => [key, Number(values[group + '.' + key])]));
    }
    if (!(settings.weights.lexical + settings.weights.history + settings.weights.duty) ||
        !(settings.fields.title + settings.fields.sender + settings.fields.body)) throw Error('경량 분류 가중치 및 입력 비중을 설정하세요.');
    await save(() => ({ settings }));
    lastMode = undefined;
    render();
    message('AI 모델 설정을 저장했습니다.');
  });
  $('vectorIndex').addEventListener('click', safe(async () => {
    guardWork();
    controller = new AbortController();
    busyState();
    try {
      const start = performance.now();
      const vectors = await embeddingIndex(db, institution, getIndex(), controller.signal, progress);
      progress(`임베딩 색인 준비 완료 · ${vectors.size}건 · ${Math.round(performance.now() - start)} ms`);
    } catch (error) {
      display('modelState', error.message);
      throw error;
    } finally {
      controller = undefined;
      busyState();
    }
  }));
  const setInstitution = () => {
    selected.clear();
    bodies.clear();
    transientResults.clear();
    openId = undefined;
    lastMode = undefined;
    clearHistoryImport();
    clearRoleImport();
    modelForm();
    roleEditor();
    analysisForm();
  };
  submit('institutionForm', async values => {
    guardWork();
    if (demo) throw Error('기관 변경은 로컬 실행판에서 지원합니다.');
    await saves;
    const next = await read(db, 'institutions', values.institution);
    institution = values.institution;
    data = next || { ...initial(), name: values.name.trim() };
    if (!next) await save(() => ({}));
    localStorage.setItem('mail-v2-institution', institution);
    setInstitution();
    render();
    message('기관 업무공간을 열었습니다.');
  });
  $('backup').addEventListener('click', () => download('공문비서-기관-백업.json', JSON.stringify({ schema: 2, data }, null, 2), 'application/json'));
  $('restore').addEventListener('change', safe(async () => {
    guardWork();
    const file = $('restore').files[0];
    $('restore').value = '';
    if (!file) return;
    if (file.size > 40 * 1024 * 1024) throw Error('백업 파일 크기 제한을 초과했습니다.');
    const restored = validateBackup(JSON.parse(await file.text()));
    if (!window.confirm('현재 기관의 저장 자료를 백업 내용으로 교체할까요?')) return;
    stopWatch();
    await save(() => restored);
    setInstitution();
    render();
    message('기관 백업을 복원했습니다.');
  }));
  $('migrate').addEventListener('click', safe(async () => {
    guardWork();
    if (demo) return;
    const original = JSON.parse(localStorage.getItem('cb-mail-v1') || 'null');
    if (!original || original.demo) throw Error('이 브라우저 주소에서 이전할 운영 데이터가 없습니다.');
    if (data.roles.length || data.history.length || data.docs.length) throw Error('기존 기록을 보존하려면 빈 기관에서 이전하세요.');
    if (!window.confirm('1.0 업무분장, 학습자료 및 확정 기록을 복사할까요?')) return;
    const roles = original.roles.map(role => ({ ...role, institution, active: false, legacyName: role.name }));
    const ids = new Set(roles.map(role => role.id));
    const history = original.history.filter(item => ids.has(item.role)).map((item, i) => {
      const id = 'V1-HISTORY-' + (i + 1);
      return { ...item, id };
    });
    const docs = original.logs.map((item, i) => ({
      id: 'V1-LOG-' + (i + 1), title: item.title, sender: item.sender || '', date: '', status: 'confirmed',
      final: { name: item.name, duty: item.duty, role: item.role, time: Number.isFinite(Date.parse(item.time)) ? new Date(item.time).toISOString() : undefined }
    }));
    await save(() => ({ roles, history, docs, updated: new Date().toISOString() }));
    render();
    message('1.0 자료를 복사했습니다. 업무에 부서·담당자 ID·카드 정보를 추가하고 활성화하세요.');
  }));
  analysisForm();
  modelForm();
  go('overview');
  const memory = navigator.deviceMemory;
  display('capability', `WebGPU ${navigator.gpu ? '브라우저 지원 · 모델 준비 시 장치 확인' : '미지원'} · ${memory ? '브라우저 메모리 등급 ' + memory + ' GB · ' : ''}임베딩 ${embeddingVersion} · WebLLM ${llmVersion}`);
  if (demo && !data.lastCheck) await checkInbox();
}
window.addEventListener('pagehide', () => { cancel(); clearInterval(timer); });
void init().catch(error => message('로컬 데이터 초기화 실패 · ' + error.message, true));
