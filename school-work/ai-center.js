
import * as ai from './ai-engine.js?v=20261129a';
const $=id=>document.getElementById(id), origin=location.origin, embedded=window.parent!==window;
let job=null,jobNumber=0,cancelled=false,generated=false,prepareNumber=0;
if(embedded)document.body.classList.add('embedded');
function status(t){$('state').textContent=t}
function sync(){let s=ai.state();$('load').disabled=s.active||s.loading;$('directLoad').disabled=s.active||s.loading;$('model').disabled=s.active||s.loading;$('generate').disabled=s.active||s.loading||!s.loaded;$('prompt').disabled=s.active;$('cancel').disabled=!s.active;$('cache').disabled=s.active||s.loading;$('delete').disabled=s.active||s.loading;$('apply').hidden=!embedded||!job||!generated;$('apply').disabled=s.active||s.loading}
function send(type,extra={}){if(embedded)parent.postMessage({channel:'school-local-ai-v1',type,...extra},origin)}
function newJob(){jobNumber++;cancelled=true;generated=false;$('output').value='';$('runstatus').textContent='';ai.interrupt();sync()}
window.addEventListener('message',e=>{if(e.origin!==origin||e.source!==parent||!embedded||e.data?.channel!=='school-local-ai-v1')return;let m=e.data;if(m.type==='job'&&typeof m.prompt==='string'&&typeof m.id==='string'){newJob();job=m.id;$('task').textContent=String(m.title||'AI 문서 초안').slice(0,100);$('prompt').value=m.prompt.slice(0,6500);sync()}if(m.type==='close'){newJob();job=null;$('prompt').value='';$('output').value='';sync()}});
async function prepareAI(mode){let direct=mode==='direct';if(!confirm(direct?'작업자 없이 이 브라우저 화면에서 로컬 AI를 실행합니다. 화면이 느려질 수 있고 대용량 모델 다운로드가 필요할 수 있습니다. 계속할까요?':'외부 모델 저장소에서 대용량 파일을 다운로드할 수 있습니다. 계속할까요?'))return;let n=++prepareNumber;try{$('progress').value=0;let task=ai.prepare($('model').value,p=>{if(n!==prepareNumber)return;$('progress').value=Math.max(0,Math.min(1,p.progress||0));status(p.text||'모델 준비 중…')},mode);sync();await task;if(n===prepareNumber){$('progress').value=1;status('AI 준비 완료 · '+$('model').selectedOptions[0].textContent+' · '+(direct?'브라우저 직접 실행':'Web Worker'))}}catch(e){if(n===prepareNumber){status('AI 준비 실패: '+e.message+' · 기존 기능은 계속 사용할 수 있습니다.');if(!direct)$('troubleshoot').open=true}}finally{sync()}}
$('load').onclick=()=>prepareAI('worker');
$('directLoad').onclick=()=>prepareAI('direct');
$('stop').onclick=async()=>{prepareNumber++;newJob();await ai.release();$('progress').value=0;status('실행 메모리 해제 · 모델 캐시는 유지');sync()};
$('model').onchange=async()=>{prepareNumber++;newJob();await ai.release();$('progress').value=0;status('모델 변경 · AI 준비하기를 선택하세요.');sync()};
$('generate').onclick=async()=>{let p=$('prompt').value.trim();if(!p)return;let n=++jobNumber;cancelled=false;generated=false;$('output').value='';$('runstatus').textContent='로컬 AI 생성 중…';try{let t=ai.generate(p,x=>{if(n===jobNumber&&!cancelled)$('output').value=x});sync();await t;if(n===jobNumber&&!cancelled){generated=true;$('runstatus').textContent='AI 초안 생성 완료 · 사실과 제안을 확인하세요.'}}catch(e){if(n===jobNumber)$('runstatus').textContent='AI 생성 실패: '+e.message}finally{sync()}};
$('cancel').onclick=()=>{cancelled=true;generated=false;ai.interrupt();$('runstatus').textContent='중단 요청 · 부분 결과는 복사 가능하나 자동 반영하지 않습니다.';sync()};
$('clear').onclick=()=>{newJob();$('prompt').value='';sync()};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('output').value);$('runstatus').textContent='복사 완료'}catch{$('output').focus();$('output').select();$('runstatus').textContent='Ctrl+C로 복사하세요.'}};
$('apply').onclick=()=>{if(!job||!generated||!$('output').value.trim())return;if(confirm('AI 초안을 검토했으며 현재 도구에 제안으로 반영할까요?'))send('apply',{id:job,text:$('output').value.slice(0,15000)})};
$('cache').onclick=async()=>{try{status(await ai.cacheStatus($('model').value)?'선택 모델 캐시가 있습니다.':'선택 모델 캐시가 없습니다.')}catch(e){status('캐시 확인 실패: '+e.message)}};
$('delete').onclick=async()=>{if(!confirm('선택 모델 캐시를 삭제할까요? 다음에 다시 다운로드해야 할 수 있습니다.'))return;try{await ai.deleteCache($('model').value);status('캐시 삭제 요청 완료');$('progress').value=0}catch(e){status('삭제 실패: '+e.message)}finally{sync()}};
$('prompt').oninput=()=>{generated=false;sync()};window.addEventListener('securitypolicyviolation',e=>{console.warn('SchoolAI CSP 차단:',e.effectiveDirective,e.blockedURI);if(ai.state().loading) $('diagnostic').textContent='보안정책 차단: '+e.effectiveDirective+' / '+String(e.blockedURI||'').slice(0,180)});sync();send('ready');ai.supported().then(ok=>{if(!ok&&!ai.state().loading&&!ai.state().loaded)status('이 브라우저에서 WebGPU를 확인하지 못했습니다. 기존 기능을 이용하거나 브라우저 설정을 확인하세요.')});
