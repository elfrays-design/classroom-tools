'use strict';
const DocMaker=(()=>{
const presets={
award:['상장','{{수상명}}','성명: {{성명}}\n소속: {{학년}}학년 {{반}}반','위 학생에게 {{수상명}}을 수여합니다.'],
completion:['수료증','{{행사명}}','성명: {{성명}}','위 학생은 해당 교육활동을 수료하였음을 확인합니다.'],
appointment:['임명장','{{직책}}','성명: {{성명}}','위 사람을 {{직책}}으로 임명합니다.'],
commission:['위촉장','{{직책}}','성명: {{성명}}','위 사람을 {{직책}}으로 위촉합니다.'],
badge:['명찰','{{성명}}','{{소속}}\n{{직책}}','{{행사명}}'],
name:['이름표','{{성명}}','{{학년}}학년 {{반}}반 {{번호}}번',''],
notice:['개별 안내문','{{행사명}} 안내','대상: {{성명}}','안녕하십니까. 다음 사항을 안내드립니다.\n{{안내내용}}'],
activity:['활동 확인서','{{행사명}}','성명: {{성명}}','활동 내용: {{활동내용}}\n위 활동 내용을 확인합니다.'],
seat:['좌석 배치표','{{좌석}}','{{성명}}\n{{소속}}','{{행사명}}'],
address:['우편 주소라벨','받는 분: {{성명}}','{{우편번호}}\n{{주소}}',''],
result:['개별 결과통지서','{{행사명}} 결과 안내','대상: {{성명}}','결과: {{결과}}\n{{안내내용}}'],
custom:['사용자 지정 문서','{{행사명}}','{{성명}}','{{안내내용}}']};
const aliases={성명:['이름','학생명','학생이름','성명','대상자','수상자'],학년:['학년'],반:['반','학급'],번호:['번호','출석번호','학번'],수상명:['수상명','상명','상종류','상장명','수상종류'],학교명:['학교명','학교','기관명'],소속:['소속','기관','학교명','학교'],직책:['직책','직위','역할'],행사명:['행사명','행사','활동명','프로그램명','사업명'],수여일:['수여일','날짜','발급일','일자'],주소:['주소','배송지'],우편번호:['우편번호','우편'],좌석:['좌석','좌석번호','자리'],결과:['결과','평가결과','점수'],안내내용:['안내내용','안내','비고'],활동내용:['활동내용','활동','내용']};
const str=v=>String(v??'').trim(),norm=v=>str(v).normalize('NFKC').replace(/[\s_\-()]/g,'').toLowerCase();
function fields(parts){return [...new Set(parts.flatMap(x=>[...String(x).matchAll(/\{\{([^{}]+)\}\}/g)].map(m=>m[1].trim())))];}
function source(rows,head){let r=rows[head];if(!r||!r.some(x=>str(x)))throw Error('제목 행을 확인하세요.');let width=Math.max(r.length,...rows.slice(head+1,head+501).filter(Boolean).map(x=>x.length));if(width>512)throw Error('열 제한 초과');let headers=Array.from({length:width},(_,i)=>str(r[i])||'열 '+(i+1));let data=[];for(let i=head+1;i<rows.length;i++){let x=rows[i];if(x&&x.some(v=>str(v)))data.push({row:i+1,values:x});if(data.length>500)throw Error('한 번에 최대 500명까지 제작할 수 있습니다. 파일을 나누어 주세요.')}if(!data.length)throw Error('제작할 데이터 행이 없습니다.');return {headers,data};}
function auto(keys,headers){let m={};for(let k of keys){let candidates=new Set([k,...(aliases[k]||[])].map(norm));let found=headers.map((v,i)=>candidates.has(norm(v))?i:-1).filter(i=>i>=0);m[k]=found.length===1?String(found[0]):''}return m;}
function render(parts,row,mapping,common){let vals={},missing=[];for(let k of fields(parts)){let col=mapping[k];let v=col!==undefined&&col!==''?str(row.values[Number(col)]):'';if(!v)v=str(common[k]);vals[k]=v;if(!v)missing.push(k)}let texts=parts.map(p=>String(p).replace(/\{\{([^{}]+)\}\}/g,(_,k)=>vals[k.trim()]||'〔미입력: '+k.trim()+'〕'));return {row:row.row,vals,missing,texts};}
function safe(v){return str(v).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/^[. ]+|[. ]+$/g,'').slice(0,65)||'문서';}
function build(parts,data,mapping,common){let records=data.map(r=>render(parts,r,mapping,common)),seen=new Set(),duplicates=0;for(let r of records){let k=JSON.stringify(r.texts);r.duplicate=seen.has(k);if(r.duplicate)duplicates++;seen.add(k);r.filename=String(r.row).padStart(4,'0')+'_'+safe(r.vals.성명||r.vals.수상명||'문서')+'_'+safe(r.texts[0]);}return {records,duplicates,missing:records.filter(r=>r.missing.length).length};}
function preset(id){let p=presets[id]||presets.custom;return [p[0],p[1],p[2],p[3],id==='badge'||id==='name'||id==='seat'||id==='address'?'':'{{수여일}}\n{{학교명}}'];}
function validParts(p){if(!Array.isArray(p)||p.length!==5||p.some(x=>typeof x!=='string'||x.length>4000))throw Error('서식 형식 또는 길이를 확인하세요.');if(!p[0].trim())throw Error('문서 제목을 입력하세요.');if(p.join('').replace(/\{\{[^{}]+\}\}/g,'').match(/[{}]/))throw Error('치환값 괄호를 확인하세요.');return p;}
function aiPrompt(id,style){let p=presets[id]||presets.custom;return '학교에서 사용할 '+p[0]+'의 공통 본문 문구를 한국어로 작성하세요. 문체: '+style+'. 개인 이름, 학교명, 날짜, 숫자, 구체적 실적을 만들어내지 마세요. 개별 데이터는 프로그램에서 결합합니다. 확인서·상장은 담당자가 사실을 확인한 뒤 사용합니다. JSON·코드·제목 없이 본문 문장만 300자 이내로 작성하세요.'}
return {presets,fields,source,auto,render,build,preset,validParts,aiPrompt};
})();