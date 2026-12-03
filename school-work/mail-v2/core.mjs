export const weights = { lexical: 30, semantic: 35, history: 20, duty: 15 };
export const fields = { title: 4, sender: 1, body: 2, duty: 2 };
export const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().trim();
const words = value => normalize(value).split(/[;,|]/).map(s => s.trim()).filter(Boolean);
const bounded = value => Math.max(0, Math.min(1, value || 0));
export const dateToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });

function grams(text) {
  const input = normalize(text).replace(/[^\p{L}\p{N}]/gu, '');
  const counts = new Map();
  for (const n of [2, 3]) {
    for (let i = 0; i <= input.length - n; i++) {
      const gram = input.slice(i, i + n);
      counts.set(gram, (counts.get(gram) || 0) + 1);
    }
  }
  return counts;
}

export function roleProfile(role) {
  return [role.duty, role.description, role.keywords, role.department, role.card].filter(Boolean).join(' ');
}

export function recordText(record) {
  return [record.title, record.sender, record.senderDepartment, record.department, record.card].filter(Boolean).join(' ');
}

export function queryText(doc) {
  return [recordText(doc), doc.body?.slice(0, 3000)].filter(Boolean).join(' ');
}

export function buildIndex(roles, history) {
  const entries = [
    ...roles.map(role => ({ role: role.id, text: roleProfile(role) })),
    ...history.filter(row => !row.excluded).map(row => ({ role: row.role, text: recordText(row), row }))
  ];
  const postings = new Map();
  const df = new Map();
  let totalLength = 0;
  for (const entry of entries) {
    const counts = grams(entry.text);
    entry.length = 0;
    entry.norm = 0;
    for (const [key, count] of counts) {
      entry.length += count;
      if (!postings.has(key)) postings.set(key, []);
      postings.get(key).push([entry, count]);
      df.set(key, (df.get(key) || 0) + 1);
    }
    totalLength += entry.length;
  }
  const idf = new Map([...df].map(([key, count]) => [key, 1 + Math.log((entries.length + 1) / (count + 1))]));
  for (const [key, list] of postings) {
    for (const [entry, count] of list) entry.norm += ((1 + Math.log(count)) * idf.get(key)) ** 2;
  }
  for (const entry of entries) entry.norm = Math.sqrt(entry.norm) || 1;
  return { entries, postings, df, idf, avg: totalLength / entries.length || 1 };
}

function search(index, doc, fieldWeights) {
  const query = new Map();
  for (const [text, weight] of [[doc.title, fieldWeights.title],
    [[doc.sender, doc.senderDepartment].join(' '), fieldWeights.sender],
    [doc.body?.slice(0, 3000), fieldWeights.body]]) {
    if (!weight) continue;
    for (const [key, count] of grams(text)) query.set(key, (query.get(key) || 0) + weight * (1 + Math.log(count)));
  }
  const scores = new Map();
  let norm = 0;
  let maxBM = 0;
  for (const [key, count] of query) {
    const tfidf = index.idf.get(key) || 1;
    const df = index.df.get(key) || 0;
    const bm = Math.log1p((index.entries.length - df + .5) / (df + .5));
    norm += (count * tfidf) ** 2;
    maxBM += count * bm * 2.2;
    for (const [entry, freq] of index.postings.get(key) || []) {
      if (!scores.has(entry)) scores.set(entry, { tfidf: 0, bm25: 0 });
      const score = scores.get(entry);
      score.tfidf += count * (1 + Math.log(freq)) * tfidf ** 2;
      score.bm25 += count * bm * freq * 2.2 / (freq + 1.2 * (.25 + .75 * entry.length / index.avg));
    }
  }
  for (const [entry, score] of scores) {
    score.tfidf = bounded(score.tfidf / (Math.sqrt(norm) * entry.norm));
    score.bm25 = bounded(score.bm25 / maxBM);
    score.combined = .75 * score.tfidf + .25 * score.bm25;
  }
  return scores;
}

export function assignment(role, day = dateToday()) {
  const changes = (role.changes || []).filter(change => change.date <= day);
  const current = [...changes].sort((a, b) => b.date.localeCompare(a.date))[0];
  return current ? { name: current.name, personId: current.personId, personActive: current.personActive !== false }
    : { name: role.name, personId: role.personId, personActive: role.personActive !== false };
}

export function eligibility(role, institution, day = dateToday()) {
  const person = assignment(role, day);
  if (!role.active || !role.department || role.institution !== institution) return '업무 또는 소속 확인';
  if ((role.start && role.start > day) || (role.end && role.end < day)) return '업무 적용기간 확인';
  if (!person.name || !person.personId || !person.personActive) return '담당자 유효성 확인';
  if (!role.card || !role.cardId || role.cardActive === false) return '과제카드 유효성 확인';
  return '';
}

export function ranking(doc, roles, index, settings, semantic = null) {
  const scores = search(index, doc, settings.fields);
  const matches = new Map();
  const profiles = new Map();
  const semanticRoles = new Map();
  for (const [entry, score] of scores) {
    if (!entry.row) profiles.set(entry.role, score);
    else if (score.combined >= .04) {
      if (!matches.has(entry.role)) matches.set(entry.role, []);
      matches.get(entry.role).push({ row: entry.row, ...score });
    }
  }
  for (const [entry, similarity] of semantic || []) {
    const previous = semanticRoles.get(entry.role) || 0;
    semanticRoles.set(entry.role, Math.max(previous, bounded((similarity - .70) / .25)));
    if (!entry.row || similarity < .78) continue;
    if (!matches.has(entry.role)) matches.set(entry.role, []);
    const list = matches.get(entry.role);
    const existing = list.find(match => match.row === entry.row);
    if (existing) existing.similarity = similarity;
    else list.push({ row: entry.row, combined: 0, similarity });
  }
  const text = normalize(queryText(doc));
  const all = roles.filter(role => !eligibility(role, settings.institution))
    .filter(role => !words(role.exclude).some(word => text.includes(word)))
    .map(role => {
      const keywords = words(role.keywords).filter(word => text.includes(word));
      const evidence = (matches.get(role.id) || []).sort((a, b) =>
        Math.max(b.combined, (b.similarity || 0) - .55) - Math.max(a.combined, (a.similarity || 0) - .55)).slice(0, 3);
      const { tfidf = 0, bm25 = 0, combined = 0 } = profiles.get(role.id) || {};
      const historical = evidence.reduce((best, match) => Math.max(best, match.combined), 0);
      const parts = {
        lexical: bounded(combined * settings.fields.duty / 2),
        history: historical,
        duty: bounded(keywords.length / 2),
        semantic: semanticRoles.get(role.id) || 0
      };
      const enabled = Object.keys(parts).filter(key => key !== 'semantic' || semantic);
      const denominator = enabled.reduce((sum, key) => sum + settings.weights[key], 0);
      const score = enabled.reduce((sum, key) => sum + settings.weights[key] * parts[key], 0) / (denominator || 1);
      return { ...role, ...assignment(role), score, parts, tfidf, bm25, keywordsMatched: keywords, evidence };
    }).sort((a, b) => b.score - a.score);
  const [top, second] = all;
  const margin = top ? top.score - (second?.score || 0) : 0;
  const level = !top || top.score < .08 ? '분류 불가'
    : second?.score > .19 && margin < .04 ? '복합 업무'
    : top.score < .24 || margin < .055 || !top.evidence.length ? '검토 필요' : '우선 추천';
  return { all: all.slice(0, 3), margin, level };
}

export function validateLLM(raw, candidates) {
  const result = JSON.parse(raw);
  if (!result || typeof result.review !== 'boolean' || !Array.isArray(result.collaboration)) throw Error('JSON 스키마 불일치');
  for (const key of ['summary', 'reason', 'deadline', 'request']) {
    if (typeof result[key] !== 'string' || result[key].length > 1000) throw Error('JSON 텍스트 필드 오류');
  }
  for (const id of result.collaboration) {
    if (!candidates.some(role => role.id === id)) throw Error('협조 업무 후보 ID 불일치');
  }
  if (result.roleId === null && result.personId === null && result.cardId === null) return result;
  if (!candidates.some(role => role.id === result.roleId && role.personId === result.personId && role.cardId === result.cardId)) {
    throw Error('업무·담당자·과제카드 후보 ID 불일치');
  }
  return result;
}
