import { parseCSV, readxlsx } from './sheets.mjs';
import { normalize } from './core.mjs';

export const historyLabels = { id: '문서번호', title: '제목', date: '접수일자', sender: '발송기관', senderDepartment: '발송부서',
  department: '배부부서', role: '업무ID', name: '담당자', personId: '담당자ID', card: '과제카드' };
export const roleLabels = { id: '업무ID', duty: '업무명', department: '부서명', name: '담당자', personId: '담당자ID',
  description: '업무내용', keywords: '키워드', exclude: '제외키워드', card: '과제카드', cardId: '과제카드ID',
  alternateCards: '추가과제카드ID', collaboration: '협조업무ID', start: '시작일', end: '종료일', active: '활성', personActive: '재직', cardActive: '카드유효' };
const required = { history: ['id', 'title', 'role'], roles: ['id', 'duty', 'department', 'name', 'personId', 'card', 'cardId'] };
const booleanKeys = ['active', 'personActive', 'cardActive'];
export const active = value => !/^(0|false|아니오|비활성|퇴직)$/i.test(String(value).trim());
export const validDate = value => {
  if (!value) return true;
  const timestamp = Date.parse(value);
  return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
};
export function roleError(row) {
  if (required.roles.some(key => !row[key])) return '필수값 누락';
  if (!validDate(row.start) || !validDate(row.end) || (row.start && row.end && row.start > row.end)) return '업무 적용기간 확인';
  return '';
}

export async function sheets(file) {
  if (file.size > 20 * 1024 * 1024) throw Error('파일 크기는 20 MB까지 지원합니다.');
  if (/\.xlsx$/i.test(file.name)) return readxlsx(await file.arrayBuffer());
  if (!/\.csv$/i.test(file.name)) throw Error('XLSX 또는 UTF-8 CSV를 선택하세요.');
  return [{ name: 'CSV', rows: parseCSV(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())), warn: [] }];
}

export function validateRows(type, rows, mapping, data, institution, replace) {
  const history = type === 'history';
  if (required[type].some(key => !mapping.has(key))) throw Error('필수 열을 모두 지정하세요.');
  if (new Set(mapping.values()).size !== mapping.size) throw Error('같은 열을 여러 항목에 지정했습니다.');
  const existing = new Set(replace ? [] : data[type].map(row => normalize(row.id)));
  const roles = new Map(data.roles.map(role => [role.id, role]));
  const output = [];
  const errors = [];
  const unknown = new Set();
  let duplicates = 0;
  rows.forEach((cells, i) => {
    if (!cells?.some(value => String(value ?? '').trim())) return;
    const row = Object.fromEntries([...mapping].map(([key, index]) => [key, String(cells[index] ?? '').trim()]));
    if (required[type].some(key => !row[key])) {
      errors.push([i + 2, '필수값 누락']);
      return;
    }
    const id = normalize(row.id);
    if (existing.has(id)) {
      duplicates++;
      errors.push([i + 2, 'ID 중복']);
      return;
    }
    existing.add(id);
    if (history) {
      const role = roles.get(row.role);
      if (!role || !validDate(row.date)) {
        errors.push([i + 2, role ? '접수일자 확인' : '미등록 업무 ID']);
        return;
      }
      const people = [{ name: role.name, personId: role.personId }, ...(role.changes || []),
        ...(role.legacyName ? [{ name: role.legacyName, personId: '' }] : [])];
      if ((row.name || row.personId) && !people.some(person =>
        (!row.name || person.name === row.name) && (!row.personId || person.personId === row.personId))) {
        unknown.add(row.name || row.personId);
        errors.push([i + 2, '미등록 또는 업무 불일치 담당자']);
        return;
      }
    } else {
      const error = roleError(row);
      if (error) {
        errors.push([i + 2, error]);
        return;
      }
      for (const key of booleanKeys) row[key] = active(row[key] ?? '');
      row.institution = institution;
    }
    output.push(row);
  });
  return { output, errors, duplicates, unknown };
}

export function csv(rows) {
  return '\uFEFF' + rows.map(row => row.map(value => {
    let safe = String(value ?? '');
    if (/^[\s\u0000-\u001f]*[=+\-@]|^[\t\r\n]/.test(safe)) safe = "'" + safe;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(',')).join('\r\n');
}
