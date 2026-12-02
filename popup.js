const DEFAULTS = {enabled:true,mode:'full',email:true,phone:true,ip:true,residentId:true,googleLocation:true,hideGoogleNav:true,hideGoogleAds:true,hideGooglePlaces:true,hideGoogleAiOverview:true,maskGoogleRegion:true,maskGeneralLocations:true,maskKoreanLocalSuffix:false,maskOfficialKoreanRegions:true,hideNaverPlaces:true,hideNaverAiTab:true,hideNaverMapTab:true,hideNaverRealEstate:true,hideNaverMaps:true,address:false,excludedSites:[]};
// Keep storage keys unchanged for compatibility with pre-1.0.0 versions.
// Only the UI is regrouped; all the independent toggles remain available.
const GROUPS = [
 {title:'공통 개인정보',description:'모든 웹사이트의 표시 텍스트',items:[
  ['email','이메일'],['phone','전화번호'],['ip','IPv4 주소'],['residentId','주민등록번호'],
  ['address','한국 주소 형식','실험적 · 지명 목록과 별개']
 ]},
 {title:'지역명 마스킹',description:'Google · 네이버 검색 결과의 텍스트',items:[
  ['maskOfficialKoreanRegions','전국 법정동 지명','공식 자료 10,899개 내장 · 추가 파일 불필요'],
  ['maskGeneralLocations','국가명 · 주요 한국 도시명','일반 지명도 함께 가려 위치 추정을 어렵게 함'],
  ['maskKoreanLocalSuffix','동·읍·면 정규식 패턴','비권장 · 일반 단어가 잘못 가려질 수 있음']
 ]},
 {title:'Google 검색',description:'검색 결과 화면에서만 적용',items:[
  ['googleLocation','위치 안내 · 지도 숨김'],
  ['maskGoogleRegion','위치 안내에 표시된 내 지역명 마스킹'],
  ['hideGoogleAiOverview','AI 개요 숨김'],
  ['hideGoogleNav','AI 모드 · 지도 탭 숨김'],
  ['hideGoogleAds','검색 광고 · 장소 광고 숨김'],
  ['hideGooglePlaces','장소 카드 전체 숨김']
 ]},
 {title:'네이버 검색',description:'검색 탭 및 특수 결과 블록',items:[
  ['hideNaverPlaces','플레이스 블록 숨김'],
  ['hideNaverAiTab','AI 탭 숨김'],
  ['hideNaverMapTab','지도 탭 숨김'],
  ['hideNaverRealEstate','부동산 탭 · 블록 숨김'],
  ['hideNaverMaps','검색 결과 내 지도 숨김']
 ]}
];
let currentHost = null;
const status = document.getElementById('status');
function set(k,v) {
 chrome.storage.sync.set({[k]:v},()=> {
  status.textContent = chrome.runtime.lastError?.message || '설정이 저장되었습니다.';
 });
}
chrome.tabs.query({active:true,currentWindow:true},tabs=>{
 try {const u=new URL(tabs[0].url);if(['https:','http:'].includes(u.protocol))currentHost=u.hostname;} catch{}
 const site=document.getElementById('site');site.disabled=!currentHost;
 chrome.storage.sync.get(DEFAULTS,d=>{
  for(const id of ['enabled','mode']) {
   const el=document.getElementById(id),isMode=id==='mode';
   el[isMode?'value':'checked']=d[id];
   el.addEventListener('change',()=>set(id,el[isMode?'value':'checked']));
  }
  site.checked=!!currentHost && (d.excludedSites||[]).includes(currentHost);
  site.addEventListener('change',()=>{
   const sites=d.excludedSites||[];
   const next=site.checked?[...new Set([...sites,currentHost])]:sites.filter(s=>s!==currentHost);
   d.excludedSites=next;set('excludedSites',next);
  });
  const mount=document.getElementById('groups');
  for(const group of GROUPS) {
   const section=document.createElement('section');section.className='settings-group';
   const h=document.createElement('h2');h.textContent=group.title;
   const desc=document.createElement('p');desc.className='group-note';desc.textContent=group.description;
   section.append(h,desc);
   for(const [key,title,help] of group.items) {
    const row=document.createElement('label');row.className='line';
    const body=document.createElement('span');body.className='setting-text';
    const text=document.createElement('span');text.textContent=title;body.append(text);
    if(help){const small=document.createElement('small');small.textContent=help;body.append(small);}
    const check=document.createElement('input');check.type='checkbox';check.checked=!!d[key];
    check.addEventListener('change',()=>set(key,check.checked));
    row.append(body,check);section.append(row);
   }
   mount.append(section);
  }
 });
});
document.getElementById('options').addEventListener('click',()=>chrome.runtime.openOptionsPage());
