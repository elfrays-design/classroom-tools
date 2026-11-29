
(function(){
let dialog,frame,ready=false,pending=null,sequence=0;
function send(m){frame.contentWindow.postMessage({channel:'school-local-ai-v1',...m},location.origin)}
function flush(){if(ready&&pending)send({type:'job',id:pending.id,title:pending.title,prompt:pending.prompt})}
function closeJob(){if(ready)send({type:'close'});pending=null}
function init(){if(dialog)return;dialog=document.createElement('dialog');dialog.style.cssText='width:min(900px,95vw);max-height:92vh;border:1px solid #b6c9c7;border-radius:12px;padding:8px;background:#fff;';let top=document.createElement('div');top.style.cssText='display:flex;justify-content:space-between;align-items:center;padding:8px 12px;gap:12px';let title=document.createElement('strong');title.textContent='공통 로컬 AI · 검토용 초안';let close=document.createElement('button');close.className='btn';close.textContent='닫기';close.onclick=()=>dialog.close();top.append(title,close);frame=document.createElement('iframe');frame.title='공통 로컬 AI 실행 화면';frame.style.cssText='border:0;width:100%;height:76vh;display:block';frame.src='./ai.html?v=20261129a';dialog.append(top,frame);document.body.append(dialog);dialog.addEventListener('close',closeJob)}
window.addEventListener('message',e=>{if(!frame||e.origin!==location.origin||e.source!==frame.contentWindow||e.data?.channel!=='school-local-ai-v1')return;if(e.data.type==='ready'){ready=true;flush()}if(e.data.type==='apply'&&pending&&e.data.id===pending.id&&typeof e.data.text==='string'){let p=pending;try{p.apply?.(e.data.text.slice(0,15000));dialog.close()}catch(err){alert(err.message||'반영 실패')}}});
window.SchoolAI={open({title,prompt,apply}){if(typeof prompt!=='string'||prompt.length>6500){alert('AI 입력이 너무 깁니다. 내용을 줄여 주세요.');return}if(!confirm('AI에 전달할 내용을 확인하는 화면을 엽니다. 개인정보·비공개 자료는 입력하지 마세요.'))return;init();pending={id:String(++sequence),title,prompt,apply};if(!dialog.open)dialog.showModal();flush()}};
})();
