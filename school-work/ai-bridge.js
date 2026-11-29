(function(){
const origin=location.origin,channel='school-local-ai-v1';
let popup=null,pending=null,sequence=0,ready=false;
function send(m){if(popup&&!popup.closed)popup.postMessage({channel,...m},origin)}
function flush(){if(ready&&pending&&!pending.sent){pending.sent=true;send({type:'job',id:pending.id,title:pending.title,prompt:pending.prompt,format:pending.format,displayPrompt:pending.displayPrompt,displayLabel:pending.displayLabel,reviewKind:pending.reviewKind})}}
window.addEventListener('message',e=>{
 if(!popup||e.origin!==origin||e.source!==popup||e.data?.channel!==channel)return;
 let m=e.data;
 if(m.type==='ready'){ready=true;flush();return}
 if(m.type==='apply'&&pending&&m.id===pending.id&&typeof m.text==='string'&&m.text.length<=15000){
  let p=pending;
  try{p.apply?.(m.text);pending=null;send({type:'applied',id:p.id});window.focus();popup.close();popup=null;ready=false}
  catch(err){send({type:'apply-error',id:p.id,message:err instanceof SyntaxError?'AI 답변 형식이 맞지 않습니다. 다시 생성하거나 내용을 수정하세요.':String(err?.message||'반영 실패').slice(0,500)})}
 }
});
window.addEventListener('pagehide',()=>{if(popup&&!popup.closed){send({type:'close'});popup.close()}pending=null;ready=false;popup=null});
window.SchoolAI={open({title,prompt,apply,format='text',displayPrompt,displayLabel,reviewKind}){
 if(typeof prompt!=='string'||!prompt.trim()||prompt.length>6500){alert('AI 입력을 1~6500자로 작성하세요.');return}
 if(displayPrompt!==undefined&&(typeof displayPrompt!=='string'||!displayPrompt.trim()||displayPrompt.length>6500)){alert('표시할 행사 설명을 확인하세요.');return}
 if(!confirm('공통 AI를 독립 실행창으로 엽니다. 개인정보·비공개 자료는 입력하지 마세요. 다른 AI 창에서 모델을 실행 중이면 먼저 메모리를 해제하세요.'))return;
 if(popup&&!popup.closed){send({type:'close'});popup.close()}
 ready=false;pending=null;
 popup=window.open('./ai.html?v=20261129f&linked=1','_blank','popup,width=940,height=850');
 if(!popup){alert('AI 실행창이 차단되었습니다. 사이트의 팝업 허용 여부를 확인하세요. 기존 기능은 계속 사용할 수 있습니다.');return}
 pending={id:String(++sequence),title:String(title||'AI 문서 초안').slice(0,100),prompt,apply,format:format==='json'?'json':'text',displayPrompt,displayLabel:typeof displayLabel==='string'?displayLabel.slice(0,60):undefined,reviewKind:reviewKind==='event-extract'?'event-extract':undefined,sent:false};
 popup.focus();
 }};
})();