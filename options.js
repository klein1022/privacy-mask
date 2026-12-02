const defaults={enabled:true,mode:'full',email:true,phone:true,ip:true,residentId:true,googleLocation:true,hideGoogleNav:true,hideGoogleAds:true,hideGooglePlaces:true,hideGoogleAiOverview:true,maskGoogleRegion:true,maskGeneralLocations:true,maskKoreanLocalSuffix:false,maskOfficialKoreanRegions:true,hideNaverPlaces:true,hideNaverAiTab:true,hideNaverMapTab:true,hideNaverRealEstate:true,hideNaverMaps:true,address:false,excludedSites:[]};
const textarea=document.getElementById('sites');const status=document.getElementById('status');
chrome.storage.sync.get(defaults,d=>textarea.value=(d.excludedSites||[]).join('\n'));
document.getElementById('save').addEventListener('click',()=>{
 const sites=[...new Set(textarea.value.split(/\r?\n/).map(s=>s.trim().toLowerCase()).filter(Boolean))];
 if(sites.some(s=>!/^(?:[a-z0-9-]+\.)*[a-z0-9-]+$/.test(s))){status.textContent='올바른 도메인만 입력하세요 (https:// 없이).';return;}
 chrome.storage.sync.set({excludedSites:sites},()=>status.textContent=chrome.runtime.lastError?.message||'저장했습니다.');
});
document.getElementById('reset').addEventListener('click',()=>chrome.storage.sync.set(defaults,()=>{textarea.value='';status.textContent='기본값으로 복원했습니다.';}));

// Parse a government legal-dong code table (CSV/TSV or whitespace TXT).
// A typical row is: 1111010100\t서울특별시 종로구 청운동\t존재.
function parseRegionNames(raw) {
 const names=new Set();
 let valid=0;
 for(let line of raw.replace(/^\uFEFF/,'').split(/\r?\n/)) {
   line=line.trim();if(!line || /법정동코드|법정동명|지역코드/.test(line)&&!/^\d{10}/.test(line))continue;
   const cells=line.split(/[\t,]/).map(s=>s.trim().replace(/^"|"$/g,''));
   let value='';
   const codeIdx=cells.findIndex(c=>/^\d{10}$/.test(c));
   if(codeIdx>=0) value=cells[codeIdx+1]||'';
   else if(cells.length>=2 && /^[0-9]{8,12}$/.test(cells[0])) value=cells[1];
   if(!value || !/[가-힣]/.test(value))continue;
   // Abolished rows are excluded when the status column is present.
   if(cells.some(c=>/^(?:폐지|말소)$/.test(c)))continue;
   const parts=value.split(/\s+/).filter(x=>/^[가-힣·0-9-]{2,32}$/.test(x));
   for(const part of parts) if(/(?:시|군|구|읍|면|동|리|도)$/.test(part))names.add(part);
   // Full legal address is useful for avoiding fragment-based leaks.
   if(parts.length>=2)names.add(parts.join(' '));
   valid++;
 }
 return {terms:[...names],rows:valid};
}
const regStatus=document.getElementById('region-status');
chrome.storage.local.get({pmOfficialRegions:[]},d=>regStatus.textContent=`내장 지명: 10899개 / 추가로 가져온 지명: ${d.pmOfficialRegions.length.toLocaleString()}개`);
document.getElementById('import-regions').addEventListener('click',async()=>{
 const f=document.getElementById('regions-file').files[0];if(!f){regStatus.textContent='공식 코드 파일을 먼저 선택하세요.';return;}
 try{
 const data=parseRegionNames(await f.text());
 if(data.rows<10 || data.terms.length<10){regStatus.textContent='코드/명칭 열을 인식하지 못했습니다. 10자리 법정동 코드와 법정동명이 있는 TXT/CSV 파일을 선택하세요.';return;}
 chrome.storage.local.set({pmOfficialRegions:data.terms},()=>regStatus.textContent=chrome.runtime.lastError?.message||`가져오기 완료: ${data.rows.toLocaleString()}개 행, ${data.terms.length.toLocaleString()}개 지명`);
 }catch(err){regStatus.textContent='파일 읽기 실패: '+err.message;}
});
document.getElementById('clear-regions').addEventListener('click',()=>chrome.storage.local.remove('pmOfficialRegions',()=>regStatus.textContent='추가로 가져온 목록을 제거했습니다. 내장된 공식 지명 목록은 유지됩니다.'));
