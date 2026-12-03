export const status = {
  pending: '미분석', running: '분석 중', recommended: '추천 완료', review: '사용자 검토 필요',
  confirmed: '담당자 확정', simulated: '가상 배부 완료', dispatched: '실제 배부 완료', failed: '처리 실패'
};

export class SimulatedInbox {
  constructor(incoming) {
    this.incoming = incoming;
  }
  async list() {
    return this.incoming.map(({ body, ...metadata }) => metadata);
  }
  async detail(id) {
    const doc = this.incoming.find(item => item.id === id);
    if (!doc) throw Error('가상 접수함에서 문서를 찾을 수 없습니다.');
    return doc;
  }
  async assignments(roles) {
    return roles;
  }
  async dispatch(doc, target) {
    if (doc.status !== 'confirmed' || !target?.personId || !target?.cardId) throw Error('확정 대상으로만 가상 배부할 수 있습니다.');
    return { kind: 'simulation', receipt: 'SIM-' + doc.id, timestamp: new Date().toISOString() };
  }
}

export class UnconfiguredEdufine {
  async list() { throw Error('기관 승인 연계 규격이 등록되어 있지 않습니다.'); }
  async detail() { return this.list(); }
  async assignments() { return this.list(); }
  async dispatch() { return this.list(); }
}

export function notice(text, enabled) {
  if (enabled && globalThis.Notification?.permission === 'granted') new Notification('AI 공문비서 2.0', { body: text });
}
