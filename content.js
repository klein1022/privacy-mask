(() => {
  'use strict';
  const DEFAULTS = {enabled:true,mode:'full',email:true,phone:true,ip:true,residentId:true,googleLocation:true,hideGoogleNav:true,hideGoogleAds:true,hideGooglePlaces:true,hideGoogleAiOverview:true,maskGoogleRegion:true,maskGeneralLocations:true,maskKoreanLocalSuffix:false,maskOfficialKoreanRegions:true,hideNaverPlaces:true,hideNaverAiTab:true,hideNaverMapTab:true,hideNaverRealEstate:true,hideNaverMaps:true,address:false,excludedSites:[]};
  const EXCLUDE = 'script,style,noscript,svg,canvas,template,[data-privacy-mask-ignore]';
  const ATTRS = ['aria-label','title','alt','placeholder','data-tooltip','data-original-title'];
  const PATTERNS = {
    residentId: /(?<!\d)\d{6}[-\s]?[1-8]\d{6}(?!\d)/g,
    email: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
    phone: /(?<!\d)(?:\+82[-\s]?(?:0)?|0)(?:1[016789]|2|[3-6][1-5])[-\s]?\d{3,4}[-\s]?\d{4}(?!\d)/g,
    ip: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g,
    address: /(?:서울(?:특별시)?|부산(?:광역시)?|대구(?:광역시)?|인천(?:광역시)?|광주(?:광역시)?|대전(?:광역시)?|울산(?:광역시)?|세종(?:특별자치시)?|경기도?|강원(?:특별자치도)?|충청[남북]도?|전라[남북]도?|경상[남북]도?|제주(?:특별자치도)?)\s+[^\s,<>]{1,15}(?:시|군|구)\s+[^\s,<>]{1,20}(?:동|읍|면|로|길)(?:\s+\d+(?:-\d+)?)?/g
  };
  let settings = {...DEFAULTS};
  let regionSource = "";
  let regionTerms = [];
  let officialRegionTerms = [];
  let officialRegionPattern = null;
  let officialShortRegionPattern = null;
  const bundledRegionTerms = Array.isArray(globalThis.__PM_BUNDLED_OFFICIAL_REGIONS) ? globalThis.__PM_BUNDLED_OFFICIAL_REGIONS : [];
  delete globalThis.__PM_BUNDLED_OFFICIAL_REGIONS;
  const originals = new Map();
  const observers = new Map();
  let pending = false, processing = false;
  const googleSearch = () => /(^|\.)google\.[a-z.]+$/i.test(location.hostname) && location.pathname === '/search';
  const naverSearch = () => location.hostname === 'search.naver.com' && /^(?:\/search\.naver|\/search)$/i.test(location.pathname);
  const searchSite = () => googleSearch() || naverSearch();

  const enabled = () => settings.enabled && !(settings.excludedSites || []).some(h => location.hostname === h || location.hostname.endsWith('.'+h));
  const replace = (kind, value) => {
    if (settings.mode === 'full') return '[개인 정보]';
    if (kind === 'email') { const [left, domain] = value.split('@'); return left.slice(0,1) + '***@' + domain; }
    if (kind === 'phone') return value.replace(/(\d{2,3})[-\s]?(\d{3,4})[-\s]?(\d{4})$/, '$1-****-$3');
    if (kind === 'ip') return value.split('.').slice(0,2).join('.') + '.***.***';
    if (kind === 'residentId') return value.slice(0,6) + '-*******';
    if (kind === 'address') return '[주소 숨김]';
    return '[개인 정보]';
  };
  // Use the user's own Google Search location notice as the source of truth.
  // No geolocation API or outside lookup is performed.  Keep terms scoped to
  // this search page, and don't infer a region from ordinary search results.
  function captureGoogleRegion() {
    if (!googleSearch()) { regionSource=''; regionTerms=[]; return; }
    const locations = document.querySelectorAll('#taw [role="heading"] .BBwThe, #oFNiHe [role="heading"] .BBwThe, #rcnt #oFNiHe .BBwThe');
    let source='';
    for (const label of locations) {
      // Read the unmasked DOM text when available, not our prior replacement.
      const parts=[];
      const walker=document.createTreeWalker(label,NodeFilter.SHOW_TEXT);
      while(walker.nextNode()) {
        const n=walker.currentNode;
        parts.push(originals.get(n)?.original ?? n.nodeValue);
      }
      const value=parts.join('').trim().replace(/\s+/g,' ');
      if (value && !value.includes('[개인 정보]') && !value.includes('[개인정보]')) { source=value; break; }
    }
    if (!source || source===regionSource) return;
    regionSource=source;
    const terms=new Set([source]);
    for(const term of source.split(/\s+/)) if(term.length >= 2) terms.add(term);
    // Google labels may say 도쿄도 while answers say 도쿄.
    for(const term of [...terms]) {
      if (/(?:특별시|광역시|특별자치시|특별자치도)$/.test(term)) {
        const short=term.replace(/(?:특별시|광역시|특별자치시|특별자치도)$/,'');
        if (short.length >= 2) terms.add(short);
      } else if (/^(?:도쿄도|東京都)$/.test(term)) terms.add(term==='도쿄도'?'도쿄':'東京');
    }
    regionTerms=[...terms].filter(t=>t.length>=2).sort((a,b)=>b.length-a.length);
  }
  // Deliberate cover terms: when enabled, also mask ordinary place names so
  // a replacement does not itself reveal which place was inferred as the user's.
  // Country names and Korean city/province names are intentionally not treated
  // as evidence of the user's location.
  const COVER_COUNTRIES = `한국 대한민국 북한 일본 중국 대만 홍콩 마카오 몽골 미국 캐나다 멕시코 브라질 아르헨티나 칠레 페루 콜롬비아 영국 잉글랜드 스코틀랜드 프랑스 독일 이탈리아 스페인 포르투갈 네덜란드 벨기에 스위스 오스트리아 폴란드 체코 헝가리 슬로바키아 루마니아 불가리아 그리스 튀르키예 터키 러시아 우크라이나 벨라루스 스웨덴 노르웨이 핀란드 덴마크 아이슬란드 아일랜드 에스토니아 라트비아 리투아니아 크로아티아 세르비아 슬로베니아 보스니아 알바니아 코소보 조지아 아르메니아 아제르바이잔 카자흐스탄 우즈베키스탄 키르기스스탄 인도 파키스탄 방글라데시 네팔 부탄 스리랑카 몰디브 태국 베트남 라오스 캄보디아 미얀마 말레이시아 싱가포르 인도네시아 필리핀 브루나이 동티모르 호주 오스트레일리아 뉴질랜드 피지 파푸아뉴기니 이집트 모로코 알제리 튀니지 리비아 수단 에티오피아 케냐 탄자니아 우간다 나이지리아 가나 세네갈 남아프리카공화국 남아공 짐바브웨 잠비아 콩고 카메룬 이스라엘 팔레스타인 사우디아라비아 아랍에미리트 UAE 카타르 쿠웨이트 바레인 오만 예멘 요르단 레바논 시리아 이라크 이란 아프가니스탄`.split(/\s+/);
  const COVER_KOREAN_PLACES = `서울 서울특별시 부산 부산광역시 대구 대구광역시 인천 인천광역시 광주 광주광역시 대전 대전광역시 울산 울산광역시 세종 세종특별자치시 제주 제주시 서귀포 서귀포시 제주특별자치도 경기 경기도 강원 강원도 강원특별자치도 충북 충청북도 충남 충청남도 전북 전라북도 전북특별자치도 전남 전라남도 경북 경상북도 경남 경상남도 수원 수원시 성남 성남시 용인 용인시 고양 고양시 화성 화성시 부천 부천시 안산 안산시 안양 안양시 평택 평택시 시흥 시흥시 파주 파주시 김포 김포시 의정부 의정부시 광명 광명시 군포 군포시 하남 하남시 오산 오산시 이천 이천시 안성 안성시 구리 구리시 남양주 남양주시 양주 양주시 포천 포천시 동두천 동두천시 과천 과천시 의왕 의왕시 광주광역시 광주시 여주 여주시 춘천 춘천시 원주 원주시 강릉 강릉시 동해 동해시 속초 속초시 삼척 삼척시 태백 태백시 청주 청주시 충주 충주시 제천 제천시 천안 천안시 아산 아산시 공주 공주시 보령 보령시 서산 서산시 논산 논산시 계룡 계룡시 당진 당진시 전주 전주시 군산 군산시 익산 익산시 정읍 정읍시 남원 남원시 김제 김제시 목포 목포시 여수 여수시 순천 순천시 나주 나주시 광양 광양시 포항 포항시 경주 경주시 김천 김천시 안동 안동시 구미 구미시 영주 영주시 영천 영천시 상주 상주시 문경 문경시 경산 경산시 창원 창원시 진주 진주시 통영 통영시 사천 사천시 김해 김해시 밀양 밀양시 거제 거제시 양산 양산시`.split(/\s+/);
  const coverTerms=[...new Set([...COVER_COUNTRIES,...COVER_KOREAN_PLACES])].filter(t=>t.length>=2).sort((a,b)=>b.length-a.length);
  const coverPattern=new RegExp(coverTerms.map(t=>t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|'),'g');
  function maskCoverLocations(s) {
    if (!(enabled() && searchSite() && settings.maskGeneralLocations)) return s;
    return s.replace(coverPattern, '[개인 정보]');
  }
  function maskRegion(s) {
    if (!(enabled() && googleSearch() && settings.maskGoogleRegion) || !regionTerms.length) return s;
    const escaped=regionTerms.map(t=>t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
    return s.replace(new RegExp(escaped.join('|'),'g'),'[개인 정보]');
  }
  // Optional broad heuristic, deliberately OFF by default.  This can also
  // catch ordinary Korean words ending in 동/읍/면, so the UI marks it 비권장.
  // Only mask Korean Search result text, not inputs or submitted queries.
  const localSuffixPattern = /(?<![가-힣])(?:[가-힣]{1,12})(?:동|읍|면)(?![가-힣])/g;
  function maskLocalSuffixes(s) {
    if (!(enabled() && searchSite() && settings.maskKoreanLocalSuffix)) return s;
    return s.replace(localSuffixPattern, '[개인 정보]');
  }
  // Built-in legal-dong names supplied by the user. Imported names supplement
  // the built-in dataset; the user does not need to import any file.
  // Two-character names such as 관리/논리 may also be ordinary Korean words:
  // require non-Hangul boundaries for those, while 3+ character names match
  // even within compounds. This reduces, but does not eliminate, false positives.
  function maskOfficialRegions(s) {
    if (!(enabled() && searchSite() && settings.maskOfficialKoreanRegions)) return s;
    if (officialRegionPattern) s=s.replace(officialRegionPattern, '[개인 정보]');
    if (officialShortRegionPattern) s=s.replace(officialShortRegionPattern,(match,left,name,right)=>left+'[개인 정보]'+right);
    return s;
  }
  function rebuildOfficialRegions(imported=[]) {
    if (!searchSite()) return;
    officialRegionTerms=[...new Set([...bundledRegionTerms,...imported.filter(x=>typeof x==='string' && x.length>=2 && x.length<=32)])].sort((a,b)=>b.length-a.length);
    const quote=t=>t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const long=officialRegionTerms.filter(t=>t.length>=3 && !t.includes(' '));
    const short=officialRegionTerms.filter(t=>t.length===2);
    officialRegionPattern=long.length?new RegExp(long.map(quote).join('|'),'g'):null;
    officialShortRegionPattern=short.length?new RegExp('(^|[^가-힣])('+short.map(quote).join('|')+')(?=$|[^가-힣])','g'):null;
  }
  function loadOfficialRegions() {
    if(!searchSite())return;
    chrome.storage.local.get({pmOfficialRegions:[]},data=>{
      const imported=Array.isArray(data.pmOfficialRegions)?data.pmOfficialRegions:[];
      rebuildOfficialRegions(imported);
      run();
    });
  }
  function mask(s) {
    let result = maskLocalSuffixes(maskOfficialRegions(maskCoverLocations(maskRegion(s))));
    for (const kind of ['residentId','email','phone','ip','address']) {
      if (settings[kind]) result = result.replace(PATTERNS[kind], m => replace(kind,m));
    }
    return result;
  }
  function remember(key, entry) { if (!originals.has(key)) originals.set(key,entry); }
  function processText(n) {
    if (!n.nodeValue || !n.nodeValue.trim() || !n.parentElement || n.parentElement.closest(EXCLUDE)) return;
    // Editable content is left untouched to avoid changing submitted user data.
    if (n.parentElement.closest('[contenteditable],input,textarea,select,[role="textbox"]')) return;
    let e = originals.get(n);
    if (!e) { e = {type:'text', original:n.nodeValue}; }
    else if (n.nodeValue !== e.lastOutput && n.nodeValue !== e.original && n.nodeValue !== mask(e.original)) e.original = n.nodeValue;
    const target = mask(e.original);
    e.lastOutput = target;
    if (target !== e.original) { remember(n,e); if (n.nodeValue !== target) n.nodeValue = target; }
    else { if (n.nodeValue !== e.original) n.nodeValue=e.original; originals.delete(n); }
  }
  function processAttr(el,name) {
    if (!el.hasAttribute(name)) return;
    const key = `${name}`;
    let store = el.__privacyMaskAttrs;
    if (!store) { store = new Map(); Object.defineProperty(el,'__privacyMaskAttrs',{value:store,configurable:true}); }
    const current = el.getAttribute(name);
    let original = store.has(key) ? store.get(key) : current;
    if (store.has(key) && current !== store.get(key+":last") && current !== mask(original) && current !== original) original = current;
    const output = mask(original);
    if (output !== original) { store.set(key,original); store.set(key+":last",output); remember(el,{type:'attrs'}); if (current!==output) el.setAttribute(name,output); }
    else { if (store.has(key)) { el.setAttribute(name,original); store.delete(key); store.delete(key+":last"); } }
  }
  function processElement(el) {
    if (el.matches(EXCLUDE)) return;
    for (const a of ATTRS) processAttr(el,a);
    // Read-only form values can be rendered text; never change editable inputs.
    if (el instanceof HTMLInputElement && (el.readOnly || el.disabled) && el.type !== 'password') {
      const curr = el.value;
      const original = el.__privacyMaskValueOriginal ?? curr;
      const source = (el.__privacyMaskValueOriginal !== undefined && curr !== mask(original) && curr!==original) ? curr : original;
      const output = mask(source);
      if (output !== source) { el.__privacyMaskValueOriginal=source; remember(el,{type:'attrs'}); if(el.value!==output)el.value=output; }
      else if(el.__privacyMaskValueOriginal!==undefined){el.value=source;delete el.__privacyMaskValueOriginal;}
    }
    if (el.shadowRoot) observeRoot(el.shadowRoot);
  }
  function scan(root) {
    if (!root) return;
    if (root.nodeType===Node.TEXT_NODE) {processText(root);return;}
    if (root.nodeType===Node.ELEMENT_NODE) processElement(root);
    const walker = document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT);
    while(walker.nextNode()){
      const n=walker.currentNode;
      if(n.nodeType===Node.TEXT_NODE)processText(n);
      else processElement(n);
    }
  }
  function navigationTabs() {
    // Restrict targeting to Google's search navigation, not results or other links.
    const nav = document.querySelector('.beZ0tf[role="list"]');
    if (!nav) return;
    const hide = enabled() && settings.hideGoogleNav && googleSearch();
    for (const item of nav.querySelectorAll('[role="listitem"]')) {
      const link = item.querySelector('a');
      if (!link) continue;
      let isAi = false, isMaps = false;
      try {
        const url = new URL(link.href, location.href);
        isAi = url.searchParams.get('udm') === '50';
        isMaps = /(^|\.)maps\.google\./i.test(url.hostname) ||
          (url.hostname === location.hostname && url.pathname.startsWith('/maps'));
      } catch (_) { /* ignore invalid links */ }
      const label = (link.innerText || link.textContent || '').trim().toLowerCase();
      isAi ||= label === 'ai mode' || label === 'ai 모드';
      isMaps ||= label === 'maps' || label === '지도';
      item.toggleAttribute('data-pm-hide-nav', hide && (isAi || isMaps));
    }
  }
  function searchCards() {
    // Only touch the Google Search local-place module and sponsored entries.
    // Do not hide generic web result containers or the entire search region.
    const hidePlaces = enabled() && googleSearch() && settings.hideGooglePlaces;
    const hideAds = enabled() && googleSearch() && settings.hideGoogleAds;
    // Google serves ordinary text ads in #tads and #tadsb (especially on later pages).
    // Keep them separate from local-place sponsored cards, but use the same toggle.
    document.documentElement.toggleAttribute('data-pm-hide-search-ads', hideAds);
    for (const card of document.querySelectorAll('.ixix9e')) {
      const heading = card.querySelector('[role="heading"],h2,h3');
      if (heading && /^(?:장소|Places)$/i.test((heading.textContent||'').trim())) {
        card.toggleAttribute('data-pm-hide-places', hidePlaces);
      } else card.removeAttribute('data-pm-hide-places');
    }
    // New Google local-place layout: the exact heading "장소" lives in .Qq3Lb.
    // Hide that dedicated module only; never its .A6K0A/.MjjYud ancestors,
    // which may also contain ordinary web search results.
    const placeModules = new Set();
    for (const heading of document.querySelectorAll('#rcnt .Qq3Lb [role="heading"], #rcnt .Qq3Lb h2, #rcnt .Qq3Lb h3')) {
      if (!/^(?:장소|Places)$/i.test((heading.textContent || '').trim())) continue;
      const module = heading.closest('.Qq3Lb');
      if (module) placeModules.add(module);
    }
    for (const module of document.querySelectorAll('#rcnt .Qq3Lb[data-pm-hide-places]')) {
      if (!placeModules.has(module)) module.removeAttribute('data-pm-hide-places');
    }
    for (const module of placeModules) module.toggleAttribute('data-pm-hide-places', hidePlaces);
    for (const adLabel of document.querySelectorAll('.rllt__details .gghBu')) {
      if ((adLabel.textContent||'').trim() !== '광고') continue;
      const sponsoredCard = adLabel.closest('.uMdZh.rllt__borderless');
      if (sponsoredCard) sponsoredCard.toggleAttribute('data-pm-hide-ads', hideAds);
    }
    if (!hideAds) for(const el of document.querySelectorAll('[data-pm-hide-ads]'))el.removeAttribute('data-pm-hide-ads');
  }
  function naverCards() {
    const active = enabled() && naverSearch();
    const html = document.documentElement;
    html.toggleAttribute('data-pm-naver-hide-places', active && settings.hideNaverPlaces);
    html.toggleAttribute('data-pm-naver-hide-maps', active && settings.hideNaverMaps);
    const hideTabs = new Set();
    if (settings.hideNaverAiTab) hideTabs.add('ai');
    if (settings.hideNaverMapTab) hideTabs.add('map');
    if (settings.hideNaverRealEstate) hideTabs.add('realestate');
    for (const tab of document.querySelectorAll('#lnb .tab_menu')) {
      const link=tab.querySelector('a[role="tab"],a.tab');
      if (!link) continue;
      const name=(link.textContent||'').replace(/\s+/g,'').toLowerCase();
      const href=link.getAttribute('href')||'';
      const isAi = name.startsWith('ai') || /tab\.ait\./i.test(href);
      const isMap = name.startsWith('지도') || /map\.naver\.com/i.test(href);
      const isRealEstate = name.includes('부동산') || /land\.naver\.com|new\.land\.naver\.com/i.test(href);
      tab.toggleAttribute('data-pm-hide-naver-tab', active && ((isAi && hideTabs.has('ai')) || (isMap && hideTabs.has('map')) || (isRealEstate && hideTabs.has('realestate'))));
    }
    // On some queries these appear as content collections rather than tabs.
    for(const block of document.querySelectorAll('#main_pack > div, #main_pack [data-collection], #main_pack .sc_new')) {
      if(block.id==='place-app-root') continue; // CSS owns both independent roots
      const title=block.querySelector(':scope > h2, :scope > h3, :scope > .api_title_area h2, :scope > .title_area h2');
      const text=(title?.textContent||'').replace(/\s+/g,'').trim();
      const isRealEstate=/^(?:부동산|네이버부동산)(?:정보|매물)?$/.test(text);
      block.toggleAttribute('data-pm-hide-naver-realestate',active && settings.hideNaverRealEstate && isRealEstate);
    }
  }
  // Apply AI Overview hiding to the actual card, not just its currently
  // rendered descendants. Google replaces the loader contents asynchronously.
  const aiCardDisplays = new Map();
  function aiOverviewCards() {
    const hide = enabled() && googleSearch() && settings.hideGoogleAiOverview;
    const found = new Set();
    if (hide) {
      // Structural identifiers from the provided Google Search DOM dumps.
      // An AI card is identified by its folsrch loader, AI subtree, or data-aim.
      // Never hide generic #rso, #rcnt, or every .A6K0A result.
      const signatures = document.querySelectorAll(
        '#eKIzJc:has([data-async-type="folsrch"]), ' +
        '#eKIzJc:has([data-aim="1"]), ' +
        '#eKIzJc:has([data-subtree="aimc"]), ' +
        '#rso .A6K0A:has([data-async-type="folsrch"]), ' +
        '#rso .A6K0A:has([data-aim="1"]), ' +
        '#rso .A6K0A:has([data-subtree="aimc"])'
      );
      for (const card of signatures) found.add(card);
      // If the card ID changes, climb only to the dedicated AI module wrapper.
      for (const loader of document.querySelectorAll(
        '#rcnt [data-async-type="folsrch"], #rcnt [data-aim="1"]'
      )) {
        const card = loader.closest('.Wm5I1e.SePcAf, #rso .A6K0A');
        if (card && card.closest('#rcnt')) found.add(card);
      }
    }
    for (const card of found) {
      if (!aiCardDisplays.has(card)) {
        aiCardDisplays.set(card, {
          display: card.style.getPropertyValue('display'),
          priority: card.style.getPropertyPriority('display')
        });
      }
      if (!card.hasAttribute('data-pm-hide-ai-card')) card.setAttribute('data-pm-hide-ai-card', '');
      if (card.style.getPropertyValue('display') !== 'none' ||
          card.style.getPropertyPriority('display') !== 'important') {
        card.style.setProperty('display','none','important');
      }
    }
    for (const [card, original] of aiCardDisplays) {
      if (found.has(card) && hide && card.isConnected) continue;
      card.removeAttribute('data-pm-hide-ai-card');
      if (card.isConnected && card.style.getPropertyValue('display') === 'none' &&
          card.style.getPropertyPriority('display') === 'important') {
        if (original.display) card.style.setProperty('display',original.display,original.priority);
        else card.style.removeProperty('display');
      }
      aiCardDisplays.delete(card);
    }
  }
  function locationCards() {
    const html=document.documentElement;
    if (!html || !googleSearch())return;
    html.toggleAttribute('data-pm-google-location', enabled() && settings.googleLocation);
    // Hide maps in every Google search, regardless of search terms.
    html.toggleAttribute('data-pm-hide-all-maps', enabled() && settings.googleLocation);
    html.removeAttribute('data-pm-self-location');
    // Google AI Overview answer card: independent of the AI Mode navigation tab.
    html.toggleAttribute('data-pm-hide-ai-overview', enabled() && settings.hideGoogleAiOverview);
  }
  const css = document.createElement('style');
  css.textContent = `[data-pm-hide-nav],[data-pm-hide-places],[data-pm-hide-ads],html[data-pm-hide-ai-overview] [data-pm-hide-ai-card]{display:none!important;}
    /* Hide AI Overview as soon as its async loading placeholder is inserted.
       #eKIzJc occurs under #rso OR #Odp5De in the supplied pages.
       Restrict detection to Google's dedicated folsrch AI loader; never hide #rso. */
    html[data-pm-hide-ai-overview] #rcnt #eKIzJc:has([data-async-type="folsrch"]),
    html[data-pm-hide-ai-overview] #rso .A6K0A:has([data-async-type="folsrch"]),
    /* Fallbacks for already-rendered AI answers / changed async containers. */
    html[data-pm-hide-ai-overview] #rcnt #eKIzJc:has([data-aim="1"]),
    html[data-pm-hide-ai-overview] #rcnt #eKIzJc:has(.YzCcne [data-subtree="aimc"]),
    html[data-pm-hide-ai-overview] #rso .A6K0A:has([data-aim="1"]),
    html[data-pm-hide-search-ads] #tads,
    html[data-pm-hide-search-ads] #tadsb,
    html[data-pm-hide-search-ads] #bottomads,
    html[data-pm-hide-search-ads] #tvcap > #tads {display:none!important;}
    /* Google occasionally places its current-region banner in #taw,
       without #oFNiHe. Hide only the dedicated location notice, not #taw. */
    html[data-pm-google-location] #taw .O4T6Pe:has([role="heading"] .BBwThe):has(update-location),
    html[data-pm-google-location] #oFNiHe,
    html[data-pm-hide-all-maps] #rcnt .vk_c:has(#lu_map),
    html[data-pm-hide-all-maps] #rcnt .vk_c:has(.lu_map_section),
    html[data-pm-hide-all-maps] #rcnt .vk_c:has(img[alt*=" 지도"]),
    html[data-pm-google-location] #rcnt #oFNiHe,
    html[data-pm-google-location] #CE62Bb,
    html[data-pm-google-location] #fbar .b0KoTc > .Q8LRLc,
    html[data-pm-hide-all-maps] #rcnt .ixix9e > .av9nEd .o8ebK,
    html[data-pm-hide-all-maps] #rcnt .o8ebK:has(img[data-bsrc*="/maps/vt"]),
    html[data-pm-hide-all-maps] #rcnt .o8ebK:has(img[src*="/maps/vt"]),
    html[data-pm-hide-all-maps] #rcnt .lu_map_section,
    html[data-pm-hide-all-maps] #rcnt #lu_map,
    html[data-pm-hide-all-maps] #rhs .lu_map_section,
    html[data-pm-hide-all-maps] #rhs #lu_map,
    html[data-pm-hide-all-maps] #rhs iframe[src*="/maps/embed"],
    html[data-pm-hide-all-maps] #rcnt iframe[src*="/maps/embed"],
    html[data-pm-hide-all-maps] #rcnt img[src*="/maps/vt"],
    html[data-pm-hide-all-maps] #rcnt img[data-bsrc*="/maps/vt"] {display:none!important;}`;
  css.textContent += `
    [data-pm-hide-naver-tab],[data-pm-hide-naver-realestate]{display:none!important;}
    html[data-pm-naver-hide-places] #place-app-root,
    html[data-pm-naver-hide-places] .place-app-root,
    html[data-pm-naver-hide-maps] #main_pack iframe[src*="map.naver.com"],
    html[data-pm-naver-hide-maps] #main_pack iframe[src*="maps.naver.com"],
    html[data-pm-naver-hide-maps] #main_pack [data-nlog-area^="map_"],
    html[data-pm-naver-hide-maps] #main_pack [data-collection^="map_"]{display:none!important;}`;
  (document.documentElement||document).appendChild(css);
  function restore() {
    for (const [node,entry] of originals) {
      if (entry.type==='text' && node.isConnected) {if(node.nodeValue===entry.lastOutput || node.nodeValue===mask(entry.original))node.nodeValue=entry.original;}
      if (entry.type==='attrs' && node.isConnected) {
        for (const [a,original] of (node.__privacyMaskAttrs||[])) if(ATTRS.includes(a) && (node.getAttribute(a)===mask(original) || node.getAttribute(a)===node.__privacyMaskAttrs.get(a+":last"))) node.setAttribute(a,original);
        if(node.__privacyMaskAttrs)node.__privacyMaskAttrs.clear();
        if(node.__privacyMaskValueOriginal!==undefined) {if(node.value===mask(node.__privacyMaskValueOriginal))node.value=node.__privacyMaskValueOriginal;delete node.__privacyMaskValueOriginal;}
      }
    }
    originals.clear();
    regionSource=""; regionTerms=[];
    for (const item of document.querySelectorAll('[data-pm-hide-nav]')) item.removeAttribute('data-pm-hide-nav');
    document.documentElement?.removeAttribute('data-pm-self-location');
    document.documentElement?.removeAttribute('data-pm-hide-all-maps');
    document.documentElement?.removeAttribute('data-pm-google-location');
    document.documentElement?.removeAttribute('data-pm-hide-search-ads');
    document.documentElement?.removeAttribute('data-pm-hide-ai-overview');
    document.documentElement?.removeAttribute('data-pm-naver-hide-places');
    document.documentElement?.removeAttribute('data-pm-naver-hide-maps');
    for(const el of document.querySelectorAll('[data-pm-hide-naver-tab],[data-pm-hide-naver-realestate]')) {el.removeAttribute('data-pm-hide-naver-tab');el.removeAttribute('data-pm-hide-naver-realestate');}
    for (const el of document.querySelectorAll('[data-pm-hide-places],[data-pm-hide-ads]')) {el.removeAttribute('data-pm-hide-places');el.removeAttribute('data-pm-hide-ads');}
  }
  function run() {
    if(processing)return;
    processing=true;
    for(const obs of observers.values())obs.disconnect();
    try {
      // The Search page may replace its head/style node during navigation.
      if (!css.isConnected) (document.documentElement || document).appendChild(css);
      if (!enabled()) restore();
      else {captureGoogleRegion();locationCards();aiOverviewCards();navigationTabs();searchCards();naverCards();scan(document.documentElement);}
    }
    finally {processing=false;for(const [root,obs] of observers)obs.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:ATTRS.concat(['value','style'])});}
  }
  function schedule(){if(pending||processing)return;pending=true;setTimeout(()=>{pending=false;run();},45);}
  function observeRoot(root) {
    if(observers.has(root))return;
    const obs=new MutationObserver(schedule);
    observers.set(root,obs);
    obs.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:ATTRS.concat(['value','style'])});
  }
  observeRoot(document);
  chrome.storage.sync.get({...DEFAULTS, pmPlacesDefaultMigratedV148:false}, data=>{
    settings={...DEFAULTS,...data};
    // One-time migration: versions <=1.4.7 defaulted Places to OFF.
    // Set the new requested default to ON once for existing installations.
    // After migration, user toggles remain fully independent and persistent.
    if (!data.pmPlacesDefaultMigratedV148) {
      settings.hideGooglePlaces=true;
      chrome.storage.sync.set({hideGooglePlaces:true,pmPlacesDefaultMigratedV148:true},run);
    } else run();
  });
  rebuildOfficialRegions();
  loadOfficialRegions();
  chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'){if(changes.pmOfficialRegions)loadOfficialRegions();return;}if(area!=='sync')return;for(const [key,item] of Object.entries(changes))settings[key]=item.newValue===undefined?DEFAULTS[key]:item.newValue;run();});
})();
