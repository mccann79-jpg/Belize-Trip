// ===== TRIP DATA (single source of truth for Calendar + Map) =====
// Each colour is one of the country's flag colours; the 8 trip countries are kept distinct.
// `tz` is the country's IANA zone, used by the map's local clock to read the time in whichever
// city the "you are here" marker is standing in. Most of Europe shares CET/CEST, but the UK,
// Ireland, Portugal and Greece don't, so each country carries its own zone rather than one
// trip-wide guess.
const COUNTRIES = {
  nl:{name:'Netherlands',     color:'#E8740C', tz:'Europe/Amsterdam'},  // Dutch orange
  be:{name:'Belgium',         color:'#BE8A00', tz:'Europe/Brussels'},   // flag gold
  de:{name:'Germany',         color:'#2C2A28', tz:'Europe/Berlin'},     // flag black
  at:{name:'Austria',         color:'#C8102E', tz:'Europe/Vienna'},     // flag red
  cz:{name:'Czech Republic',  color:'#2E6CB5', tz:'Europe/Prague'},     // flag blue (light)
  uk:{name:'United Kingdom',  color:'#13294B', tz:'Europe/London'},     // Union Jack navy
  fr:{name:'France',          color:'#0044A0', tz:'Europe/Paris'},      // French blue
  ch:{name:'Switzerland',     color:'#D8232A', tz:'Europe/Zurich'},     // Swiss red
  it:{name:'Italy',           color:'#149A4B', tz:'Europe/Rome'},       // flag green
  es:{name:'Spain',           color:'#E0A500', tz:'Europe/Madrid'},     // flag yellow
  pt:{name:'Portugal',        color:'#1F7A4D', tz:'Europe/Lisbon'},     // flag green
  gr:{name:'Greece',          color:'#1565B0', tz:'Europe/Athens'},     // flag blue
  hu:{name:'Hungary',         color:'#5C7A4A', tz:'Europe/Budapest'},   // flag green
  pl:{name:'Poland',          color:'#C61F36', tz:'Europe/Warsaw'},     // flag red
  hr:{name:'Croatia',         color:'#27408B', tz:'Europe/Zagreb'},     // flag blue
  bz:{name:'Belize',          color:'#003F87', tz:'America/Belize'},    // flag blue
  ie:{name:'Ireland',         color:'#1B8A5A', tz:'Europe/Dublin'},     // flag green
};
// Fallback for any country code not in the map above — keeps map/calendar from crashing
const _DEFAULT_COUNTRY = {name:'', color:'#888', tz:''};
const _country = cc => COUNTRIES[cc] || _DEFAULT_COUNTRY;

// Inject CSS rules at runtime so every country in COUNTRIES gets working
// .stop-number.XX / .fill-XX / .ev-XX styles automatically. Add a country
// to COUNTRIES above and it just works — no CSS edits needed.
(function injectCountryStyles(){
  const _hex2rgb = h => {
    const m = h.replace('#','').match(/.{2}/g);
    return m ? m.map(x => parseInt(x,16)).join(',') : '136,136,136';
  };
  const css = Object.entries(COUNTRIES).map(([cc,{color}]) => {
    const rgb = _hex2rgb(color);
    return `.stop-number.${cc}{border-color:${color};color:${color};}`
         + `.fill-${cc}{background:rgba(${rgb},0.13);}`
         + `.ev-${cc}{background:${color};color:white;}`
         + `.cal-key-dot.k-${cc}{background:${color};}`;
  }).join('');
  const style = document.createElement('style');
  style.id = 'country-styles';
  style.textContent = css;
  document.head.appendChild(style);
})();
// Trip stops are the single source of truth in the config — one file per stop in
// config-files/, listed in order by trip-manifest.json, with shared blocks in main-config.json.
// loadTripConfig() fetches and merges them, then fills this array at startup
// (TRIP_STOPS.length=0 then push). Kept empty here on purpose; the site requires the
// config to be served (over http, not file://).
const TRIP_STOPS = [];
// Where the "you are here" marker sits before the trip starts and after it ends (config: `home`).
const TRIP_HOME = {name:'Chicago', lat:41.8781, lng:-87.6298, tz:'America/Chicago'};
// The clock the trip runs on, so every viewer sees the same day whatever zone their device is in.
// Every stop but London is CET/CEST; London trails by an hour, which only matters for the last
// hour of a London day. Config: `tripTimeZone`.
let TRIP_TZ = 'America/Belize';
const TRIP_END = {name:'Belize BZE ✈ Home', date:'2027-02-16', label:'✈ BZE→ORD', lat:17.5391, lng:-88.3082, cc:'bz', transport:'Fly home Feb 16 from Belize City (BZE).'};

function _fmtIso(iso){const [y,m,d]=iso.split('-').map(Number);return new Date(y,m-1,d);}
function _dateKey(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function _fmtMD(d){return d.toLocaleDateString('en-US',{month:'short',day:'numeric'});}
// End of a stay's displayed date range. Normally start + nights, but a base city with a
// mid-stay side trip (e.g. Salzburg, with a night out in Berchtesgaden) can set an explicit
// `endDate` so its window reads arrival → departure instead of colliding with the side trip.
function stopDateRange(s){const start=_fmtIso(s.start);const end=s.endDate?_fmtIso(s.endDate):(()=>{const e=new Date(start);e.setDate(start.getDate()+s.nights);return e;})();return _fmtMD(start)+' – '+_fmtMD(end);}
// Whole-stay view of a stop for the Stays & Food tabs. For a base city split into itinerary
// segments (Salzburg → Berchtesgaden → Salzburg), the first segment carries the full booking via
// stayNights/stayEndDate, so those tabs read "Sep 4 – Sep 7 · 2 nights" while the itinerary keeps
// the per-segment nights. Falls back to the stop's own nights/endDate when no override is set.
function _stayView(s){const nights=(s.stayNights!=null)?s.stayNights:s.nights;return {start:s.start,nights,endDate:s.stayEndDate||s.endDate||''};}

// Today, as a date key. `?today=YYYY-MM-DD` overrides it so the "you are here" marker can be
// previewed on any day of the trip without waiting for the calendar to catch up.
// Today's date key in a named IANA zone. The marker answers "where is the trip right now", which
// is a fact about the traveller's clock, not the viewer's — a device in Chicago and one in Rome
// disagree about the date for seven hours of every evening, and on a travel day that's two
// different cities. Everything date-driven here runs on the trip's zone instead.
function _dateKeyInTz(d,tz){
  try{
    const p={};
    new Intl.DateTimeFormat('en-US',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'})
      .formatToParts(d).forEach(x=>{p[x.type]=x.value;});
    if(p.year&&p.month&&p.day)return `${p.year}-${p.month}-${p.day}`;
  }catch(e){}   // unknown zone / no Intl → fall back to the device clock
  return _dateKey(d);
}
// The `?today=YYYY-MM-DD` override, when present and well-formed.
function _todayOverride(){
  const q=new URLSearchParams(location.search).get('today');
  return (q&&/^\d{4}-\d{2}-\d{2}$/.test(q))?q:'';
}
// Minutes since midnight for `d` read in an IANA zone — the clock-time sibling of _dateKeyInTz's
// calendar-date trick. hourCycle:'h23' keeps midnight itself at 0 rather than Intl's occasional "24".
function _minutesInTz(d,tz){
  try{
    const p={};
    new Intl.DateTimeFormat('en-US',{timeZone:tz,hourCycle:'h23',hour:'2-digit',minute:'2-digit'})
      .formatToParts(d).forEach(x=>{p[x.type]=x.value;});
    if(p.hour!=null&&p.minute!=null)return (+p.hour)*60+(+p.minute);
  }catch(e){}
  return d.getHours()*60+d.getMinutes();
}
// The `?transitAt=HH:MM` override, when present and well-formed — lets the "riding the train"
// marker (see _currentTransitLeg) be previewed at any point in a leg without waiting for the
// actual travel window, the same way ?today= previews any day of the trip.
function _transitOverrideMinutes(){
  const q=new URLSearchParams(location.search).get('transitAt');
  return (q&&/^\d{1,2}:\d{2}$/.test(q))?_parseHM(q):null;
}
// Which stop owns a given date, or null. Same ownership rule as the calendar: a stop claims
// `nights` days from its start plus any explicit fillDates, and the first stop to claim a date
// keeps it (so a 0-night stopover holds the day it shares with the next stay). The fly-home date
// claims nothing, but you're still in the last city that morning, so it resolves there.
function _stopOwningDate(iso){
  const claimed={};
  TRIP_STOPS.forEach(s=>{
    const start=_fmtIso(s.start);
    // Math.max(...,1): a 0-night stopover still occupies its start day, so it must claim at
    // least that one day itself (see comment above) rather than ceding it to the next stay.
    for(let n=0;n<Math.max(s.nights,1);n++){
      const d=new Date(start);d.setDate(start.getDate()+n);
      const k=_dateKey(d);if(!claimed[k])claimed[k]=s;
    }
    (s.fillDates||[]).forEach(f=>{const k=_dateKey(_fmtIso(f));if(!claimed[k])claimed[k]=s;});
  });
  if(claimed[iso])return claimed[iso];
  if(TRIP_END.date&&iso===TRIP_END.date)return TRIP_STOPS[TRIP_STOPS.length-1]||null;
  return null;
}
// On a handoff day, which of the day's stops you're actually in *right now*. A 0-night stopover
// shares its date with the next stay — Aug 31 is both Antwerp and Bruges — and _stopOwningDate
// answers with the first claimant, which stays right only until the next leg lands. So among the
// stops starting today, take the last one whose inbound leg has already arrived: before 16:35 you
// are in Antwerp, after it you are in Bruges. Null on an ordinary single-stop day, or before the
// day's first arrival (you're still inbound, and the transit marker is drawing that ride anyway).
function _stopArrivedOn(iso,nowTotal){
  if(nowTotal==null)return null;
  const sameDay=TRIP_STOPS.filter(s=>s.start===iso);
  if(sameDay.length<2)return null;
  let cur=null;
  sameDay.forEach(s=>{
    const w=_legTransitWindow(s.arrLeg,s.start);
    if(w&&nowTotal>=w.arr)cur=s;                  // its inbound leg has already pulled in
  });
  return cur;
}
// The day you actually leave home — what the countdown counts down to. Usually the first stop's
// start, but an overnight outbound (the ORD→AMS red-eye, "18:30–09:30") is dated to its arrival,
// so wheels-up is the day before: same backwards-window rule the calendar uses to give an
// overnight leg a chip on its departure day too.
function _departureIso(){
  const first=TRIP_STOPS[0];if(!first)return '';
  const t=String(first.arrWhen||'').match(/\d{1,2}[:.]\d{2}/g);
  if(t&&t.length===2){
    const dep=_parseHM(t[0].replace('.',':')), arr=_parseHM(t[1].replace('.',':'));
    if(dep!=null&&arr!=null&&arr<dep){const d=_fmtIso(first.start);d.setDate(d.getDate()-1);return _dateKey(d);}
  }
  return first.start;
}
// A leg's departure/arrival instants as absolute minute counts (day index * 1440 + minute-of-day),
// anchored to `arrDateIso` — the arrival-side stop's `start` date, which _stopOwningDate already
// treats as that leg's arrival day. Same backwards-window rule _departureIso uses for the trip's
// first leg, generalized to every leg: if the parsed departure clock time is later than the
// arrival clock time, the leg crosses midnight (the Köln→Munich sleeper, "21:51–05:43") and
// departure was the day before. Returns null for a leg with no/unparseable "when" (a leg that's
// booking guidance rather than a clock-time range, or no leg at all — TRIP_END has none).
function _legTransitWindow(leg,arrDateIso){
  const t=String((leg&&leg.when)||'').match(/\d{1,2}[:.]\d{2}/g);
  if(!t||t.length!==2)return null;
  const dep=_parseHM(t[0].replace('.',':')), arr=_parseHM(t[1].replace('.',':'));
  if(dep==null||arr==null)return null;
  const arrDay=_dayNum(arrDateIso);
  const depDay=arr<dep?arrDay-1:arrDay;   // overnight: departure was the day before arrival
  return {dep:depDay*1440+dep, arr:arrDay*1440+arr};
}
// A whole-number day index for a "YYYY-MM-DD" key, anchored to UTC noon rather than local midnight
// (unlike _fmtIso's device-local Date) so leg-window minute arithmetic above stays correct to the
// minute across a DST change, which a day-level Math.round (as in _tripDayNum) would just shrug off.
function _dayNum(iso){
  const [y,m,d]=iso.split('-').map(Number);
  return Math.round(Date.UTC(y,m-1,d,12)/86400000);
}
// "Now" on a given trip date as one absolute minute count, on the trip's clock rather than the
// viewer's, and honoring ?transitAt= so any moment of any leg can be previewed.
function _nowTotalOn(now,dateIso){
  const ov=_transitOverrideMinutes();
  return _dayNum(dateIso)*1440+(ov!=null?ov:_minutesInTz(now,TRIP_TZ));
}
// Which leg (if any) the traveller is physically mid-transit on right now, and how far along
// (0-1). Scans every stop from index 1 on — TRIP_STOPS[0]'s inbound leg (home → the first city)
// has no drawn route line to ride, see _routeFeatureCollection — rather than deriving this from
// _whereAmI(): _stopOwningDate resolves "today" to the ARRIVAL city the instant the calendar date
// rolls over, which for a same-day leg is already true mid-journey, but for an overnight leg is
// still the DEPARTURE city until midnight (Köln owns the evening the Munich sleeper leaves).
// Scanning every leg's own absolute window sidesteps that asymmetry rather than special-casing it.
function _currentTransitLeg(now){
  const dateIso=_todayOverride()||_dateKeyInTz(now,TRIP_TZ);
  const nowTotal=_nowTotalOn(now,dateIso);
  for(let i=1;i<TRIP_STOPS.length;i++){
    const leg=TRIP_STOPS[i].arrLeg; if(!leg)continue;
    const win=_legTransitWindow(leg,TRIP_STOPS[i].start); if(!win)continue;
    if(nowTotal>=win.dep&&nowTotal<=win.arr)
      return {stopIndex:i, leg, fraction:win.arr>win.dep?(nowTotal-win.dep)/(win.arr-win.dep):0};
  }
  return null;
}
// Where the "you are here" marker goes today: the current city while the trip is running,
// otherwise home. Resolved on the trip's clock first; if that date isn't a trip day, the countdown
// falls back to home's clock, which is the one you're actually living on before you fly. The label
// is the chip drawn beside the dot — used only at home, where there's no numbered pin to explain
// what the dot is doing there.
function _whereAmI(){
  const now=new Date(), ov=_todayOverride();
  const tripToday=ov||_dateKeyInTz(now,TRIP_TZ);
  const owner=_stopOwningDate(tripToday);
  // On a day shared by a stopover and the next stay, the clock decides which of the two you're in.
  const stop=owner&&(_stopArrivedOn(tripToday,_nowTotalOn(now,tripToday))||owner);
  if(stop)return {lat:stop.lat, lng:stop.lng, name:stop.name, stop, today:tripToday, label:''};
  const today=ov||_dateKeyInTz(now,TRIP_HOME.tz||TRIP_TZ);
  const dep=_departureIso();
  const days=dep?Math.round((_fmtIso(dep)-_fmtIso(today))/86400000):0;
  const label=days>1?`Home · ${days} days to go`:days===1?'Home · leaves tomorrow'
             :days===0?'Home · leaves today':'Home';
  return {lat:TRIP_HOME.lat, lng:TRIP_HOME.lng, name:TRIP_HOME.name, stop:null, today, label};
}
// The zone the clock on the map should read: the current stop's country zone while the trip is
// running, home's zone before and after. TRIP_TZ backs up a stop whose country has no zone.
function _hereTz(here){
  if(!here.stop)return TRIP_HOME.tz||TRIP_TZ;
  return _country(here.stop.cc).tz||TRIP_TZ;
}
// Clock time in a named zone ("3:42 PM") plus its UTC offset ("GMT+2"). The offset form is used
// rather than the abbreviation because en-US only has abbreviations for American zones — Chicago
// reads "CDT" but Amsterdam falls back to "GMT+2" anyway, so asking for offsets everywhere at
// least keeps one format across the whole trip, and the offset is the number you want when you're
// working out whether it's a reasonable hour to call home. Both lookups are guarded on their own:
// an unknown zone loses the label but should still show the viewer's clock, and `shortOffset` is
// only in browsers from 2023 on.
function _clockInTz(d,tz){
  const opts={hour:'numeric',minute:'2-digit'};
  let time; try{ time=d.toLocaleTimeString('en-US',{...opts,timeZone:tz}); }
  catch(e){ return {time:d.toLocaleTimeString('en-US',opts), zone:''}; }
  let zone='';
  for(const style of ['shortOffset','short']){
    try{
      const parts=new Intl.DateTimeFormat('en-US',{timeZone:tz,timeZoneName:style}).formatToParts(d);
      zone=(parts.find(p=>p.type==='timeZoneName')||{}).value||'';
      if(zone)break;
    }catch(e){}
  }
  return {time, zone};
}
// The local-time readout on the map, refreshed on the minute. Reads "where am I" fresh each tick
// so a page left open overnight rolls onto the next city's clock rather than freezing on the one
// it loaded with.
function updateMapClock(){
  const el=document.getElementById('map-clock');if(!el)return;
  const here=_whereAmI(), c=_clockInTz(new Date(),_hereTz(here));
  el.querySelector('.map-clock-place').textContent=here.name;
  el.querySelector('.map-clock-time').textContent=c.time;
  el.querySelector('.map-clock-zone').textContent=c.zone;
  el.hidden=false;
}
// Moves the "you are here" figure onto the route line for whichever leg the traveller is
// physically mid-transit on right now, riding a small vehicle icon in proportion to elapsed
// travel time; when no leg is in progress it puts the SAME marker back on the static city dot,
// exactly where initMap() would place it on a fresh load. Reuses window._hereMarker/_routeFC
// rather than a second marker or re-derived line — see initMap()'s hereEl/_routeFC comments.
function _updateTransitMarker(){
  const hm=window._hereMarker; if(!hm)return;             // map tab never opened this session
  const el=hm.getElement&&hm.getElement(); if(!el)return;
  const hit=_currentTransitLeg(new Date());
  const fc=window._routeFC;
  const coords=hit&&fc&&fc.features[hit.stopIndex-1]&&fc.features[hit.stopIndex-1].geometry.coordinates;
  if(hit&&coords&&coords.length>=2){
    const pt=_pointAtFraction(coords,hit.fraction);
    if(pt)hm.setLngLat(pt);
    if(!el.classList.contains('is-transit')){
      el.classList.add('is-transit');
      const veh=el.querySelector('.transit-vehicle'); if(veh)veh.innerHTML=_modeIcon(hit.leg.mode);
      hm.setOffset([0,0]);
      el.title='En route to '+TRIP_STOPS[hit.stopIndex].name;
    }
  }else{
    // Not riding anything: sit on the current city's dot. Re-checked every tick against a key
    // rather than only on the way out of transit, so a page left open also follows a handoff the
    // clock makes without a ride in between (and the midnight roll into the next city).
    const here=_whereAmI(), key=here.stop?here.stop.name:'home';
    if(el.classList.contains('is-transit')||window._hereKey!==key){
      el.classList.remove('is-transit');
      hm.setLngLat([here.lng,here.lat]);
      hm.setOffset(_hereOffset(here.stop));
      el.title=here.stop?`You are here — ${here.name}`:here.label;
      window._hereKey=key;
    }
  }
}
// Tick on the minute boundary rather than every N seconds, so the displayed minute flips when the
// real one does instead of drifting up to a full interval behind it. _updateTransitMarker rides
// the same tick — legs run hours, not frames, so minute granularity is plenty and it avoids a
// second timer.
function startMapClock(){
  updateMapClock(); _updateTransitMarker();
  const ms=60000-(Date.now()%60000)+250;
  setTimeout(()=>{updateMapClock();_updateTransitMarker();setInterval(()=>{updateMapClock();_updateTransitMarker();},60000);},ms);
}
// 1-based day number within the trip (Aug 29 = Day 1). 0 when off-trip.
function _tripDayNum(today){
  const first=TRIP_STOPS[0];if(!first)return 0;
  const n=Math.round((_fmtIso(today)-_fmtIso(first.start))/86400000)+1;
  return n>0?n:0;
}

function buildRouteBar(){
  const el=document.getElementById('route-stops');
  if(!el)return;
  const parts=[];
  TRIP_STOPS.forEach((s,i)=>{
    if(i>0){
      const isFlight=s.arr&&s.arr.startsWith('✈');
      parts.push(isFlight?'<span class="route-divider">✈</span>':'<span class="route-arrow">→</span>');
    }
    parts.push('<span class="route-stop'+(s.hub?' hub':'')+'">'+s.name+'</span>');
  });
  el.innerHTML=parts.join('');
}

// Kept: _addDays is used by initCalendar to find the trip-end date
function _addDays(iso,delta){
  const d=_fmtIso(iso);d.setDate(d.getDate()+delta);return _dateKey(d);
}

function switchTab(name,btn){
  document.querySelectorAll('.tab-panel').forEach(p=>p.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b=>b.classList.remove('active'));
  document.getElementById(name+'-panel').classList.add('active');
  (btn||document.querySelector(".tab-btn[onclick*=\"'"+name+"'\"]"))?.classList.add('active');
  if(name==='map'){
    if(!window._mapInit){initMap();window._mapInit=true;}
    else if(window._map){requestAnimationFrame(()=>{try{_sizeMap();}catch(e){}});}
  }
  if(name==='calendar'&&!window._calInit){initCalendar();window._calInit=true;}
  // Land on today's city by default, same as the map's "you are here" marker — but not when
  // goToCity() is mid-navigation to a specific (possibly different) city; it sets this flag
  // around its own switchTab() call so the two don't fight over where to scroll.
  if(_CITY_TABS.includes(name)&&!window._goToCityNav)_scrollToCurrentCity(name);
  // Floating "back to map" button shows on every tab except the map itself.
  const bm=document.getElementById('back-to-map');
  if(bm)bm.style.display = name==='map' ? 'none' : 'flex';
  try{renderCityRail();}catch(e){}
  try{localStorage.setItem('activeTab',name);}catch(e){}
}

// The four tabs organized by city, each with its own [data-city] blocks — same set goToCity()
// can jump within.
const _CITY_TABS=['itinerary','food','booking','stays'];

// Scrolls the given city-organized tab to today's city block (the "you are here" city while the
// trip is running). No-op at home/before/after the trip, and on a tab where today's city has no
// card (e.g. a stop with no hotel has no Stays entry) — there's simply nowhere to jump to.
function _scrollToCurrentCity(tab){
  const here=_whereAmI();
  if(!here.stop)return;
  requestAnimationFrame(()=>{
    const el=document.querySelector('#'+tab+'-panel [data-city="'+String(here.stop.name).replace(/"/g,'')+'"]');
    if(!el)return;
    // Make sure the target isn't hidden inside a collapsed act/region, same as goToCity().
    if(tab==='itinerary'){ if(typeof setActsState==='function')setActsState(true); }
    else if(typeof setRegionsState==='function'){ setRegionsState(tab,true); }
    el.scrollIntoView({behavior:'smooth',block:'start'});
  });
}

// Left/Right arrow keys move between the top tabs, in their on-screen order. The list is read
// from the DOM on each press, so it follows any future tab reorder automatically; the CSV button
// has no switchTab() call and is skipped. Wraps around at both ends. Ignored while typing in a
// field, holding a modifier, or panning a focused map canvas (so it doesn't fight those).
const _tabNameFromBtn=b=>((b&&b.getAttribute('onclick')||'').match(/switchTab\('([^']+)'/)||[])[1]||null;
function initTabKeyNav(){
  document.addEventListener('keydown',e=>{
    if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
    if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
    // The calendar day-detail view captures ←/→ for day stepping; don't also switch tabs.
    const dm=document.getElementById('cal-day-modal');
    if(dm&&dm.classList.contains('open'))return;
    const t=e.target;
    if(t&&t.closest&&t.closest('input,textarea,select,[contenteditable]'))return;
    const ae=document.activeElement;
    if(ae&&ae.tagName==='CANVAS'&&ae.closest&&ae.closest('#map-panel'))return;
    const names=Array.from(document.querySelectorAll('.tabs-bar .tab-btn')).map(_tabNameFromBtn).filter(Boolean);
    if(!names.length)return;
    let idx=names.indexOf(_tabNameFromBtn(document.querySelector('.tabs-bar .tab-btn.active')));
    if(idx<0)idx=0;
    const next=e.key==='ArrowRight'?(idx+1)%names.length:(idx-1+names.length)%names.length;
    e.preventDefault();
    switchTab(names[next]);
  });
}

// Jump from a map popup to a given city's block in another tab.
function goToCity(tab, city){
  // Not every city has a card in every tab — a stop with no hotel has no Stays entry,
  // one with no dining notes has no Food entry, etc. The jump icons are rendered for all
  // four tabs regardless, so guard here: if the target tab has no card for this city, the
  // icon is inert — do nothing rather than switch to the tab and land on an empty view.
  const _target=document.querySelector('#'+tab+'-panel [data-city="'+String(city).replace(/"/g,'')+'"]');
  if(!_target)return;
  // Snapshot the map's exact state so "back to map" can restore it (camera + the open popup).
  const _m=window._map;
  if(_m){ try{ window._mapReturn={c:_m.getCenter(),z:_m.getZoom(),b:_m.getBearing(),p:_m.getPitch(),city:String(city)}; }catch(e){} }
  // Suppress switchTab's default "land on today's city" jump — this navigation already has an
  // explicit target, which may not be today's city.
  window._goToCityNav=true;
  switchTab(tab);
  window._goToCityNav=false;
  // Make sure the target isn't hidden inside a collapsed act/region.
  if(tab==='itinerary'){ if(typeof setActsState==='function') setActsState(true); }
  else if(typeof setRegionsState==='function'){ setRegionsState(tab, true); }
  (window._mapMarkers||[]).forEach(m=>{const p=m.marker&&m.marker.getPopup&&m.marker.getPopup();if(p&&p.isOpen&&p.isOpen())p.remove();});
  requestAnimationFrame(()=>{
    const el=document.querySelector('#'+tab+'-panel [data-city="'+String(city).replace(/"/g,'')+'"]');
    if(!el)return;
    // All four content tabs land at the top of the city block (city name + nav row) so the view
    // starts where the city info starts and the first entries aren't cut off behind the sticky
    // header. scroll-margin-top on .stop / .food-city / .stay / .leg-card does the offset so each
    // card's sticky header settles just under the tabs bar + section label.
    el.scrollIntoView({behavior:'smooth',block:'start'});
    el.classList.remove('nav-flash'); void el.offsetWidth; el.classList.add('nav-flash');
    setTimeout(()=>el.classList.remove('nav-flash'),1600);
  });
}

// Floating left-gutter rail: a clickable list of the cities on the active content tab. Reuses
// goToCity() for the jump. Rebuilt on every tab switch; a scroll-spy listener highlights the
// city currently in view. The rail is shown only on wide desktop (gated by a CSS media query) —
// this function only controls its contents and whether it has anything to show.
function renderCityRail(){
  const rail=document.getElementById('city-rail');
  if(!rail)return;
  // Tear down any previous scroll-spy listeners before rebuilding.
  if(window._cityRailCleanup){try{window._cityRailCleanup();}catch(e){}window._cityRailCleanup=null;}
  const panel=document.querySelector('.tab-panel.active');
  const tab=panel?panel.id.replace(/-panel$/,''):'';
  // Only the four content tabs have [data-city] blocks; map/calendar have none → hide the rail.
  const blocks=panel?Array.from(panel.querySelectorAll('[data-city]')):[];
  if(!blocks.length){rail.style.display='none';rail.innerHTML='';return;}
  // Unique city names in DOM order.
  const seen=new Set(), cities=[];
  blocks.forEach(b=>{const c=b.getAttribute('data-city');if(c&&!seen.has(c)){seen.add(c);cities.push(c);}});
  rail.innerHTML=cities.map(c=>{
    const esc=String(c).replace(/'/g,"\\'");
    return `<button type="button" data-city="${c}" onclick="goToCity('${tab}','${esc}')">${c}</button>`;
  }).join('');
  rail.style.display='';  // revert to stylesheet (flex on wide screens, none otherwise)
  // Scroll-spy: the active city is the last visible block whose top has scrolled past the sticky
  // header line (~90px). Read LIVE positions on each scroll frame — an earlier version cached the
  // rects from IntersectionObserver entries, which go stale between crossings, so a click-navigate
  // that smooth-scrolled past several cities could leave the highlight on the wrong one.
  const OFFSET=90;
  // Trailing room so the LAST city can behave like every other one. Without it the final block
  // (e.g. Rome) can't be scrolled up to the header line — the page bottoms out first — so a nav
  // jump leaves it mid-viewport and the scroll-spy highlight never reaches it. We append a spacer
  // sized to exactly the shortfall (viewport − header − last-block height), so the last block's top
  // can just reach OFFSET and no further. Re-sized on resize; removed/rebuilt on every tab switch.
  let spacer=panel.querySelector(':scope > .tab-tail-spacer');
  if(!spacer){ spacer=document.createElement('div'); spacer.className='tab-tail-spacer'; spacer.setAttribute('aria-hidden','true'); panel.appendChild(spacer); }
  else { panel.appendChild(spacer); }  // keep it last even if content was appended after it
  function sizeSpacer(){
    let last=null;
    for(const b of blocks){ if(b.offsetParent!==null)last=b; }  // last visible block, respects collapsed regions
    if(!last){ spacer.style.height='0px'; return; }
    spacer.style.height='0px';                                  // measure without the spacer's own contribution
    const h=last.getBoundingClientRect().height;
    // +16 slack so the block clears the sticky scroll-margin target (84px) rather than the spy line.
    const need=window.innerHeight-OFFSET-h+16;
    spacer.style.height=Math.max(0,Math.round(need))+'px';
  }
  const byCity={};
  Array.from(rail.querySelectorAll('button')).forEach(b=>{byCity[b.getAttribute('data-city')]=b;});
  let raf=0;
  function update(){
    raf=0;
    let cur=cities[0];
    for(const b of blocks){
      if(b.offsetParent===null)continue;              // skip collapsed/hidden blocks
      if(b.getBoundingClientRect().top<=OFFSET)cur=b.getAttribute('data-city');
      else break;                                     // blocks are in top-to-bottom order
    }
    Object.values(byCity).forEach(x=>x.classList.remove('cur'));
    if(byCity[cur])byCity[cur].classList.add('cur');
  }
  function onScroll(){ if(!raf)raf=requestAnimationFrame(update); }
  function onResize(){ sizeSpacer(); onScroll(); }
  window.addEventListener('scroll',onScroll,{passive:true});
  window.addEventListener('resize',onResize,{passive:true});
  window._sizeTabSpacer=sizeSpacer;  // let section collapse/expand re-size the tail (heights change)
  window._cityRailCleanup=()=>{
    window.removeEventListener('scroll',onScroll);
    window.removeEventListener('resize',onResize);
    if(window._sizeTabSpacer===sizeSpacer)window._sizeTabSpacer=null;
    if(spacer)spacer.style.height='0px';
    if(raf)cancelAnimationFrame(raf);
  };
  sizeSpacer();
  update();  // set the initial highlight
}

// "Back to map" — return to the map in the exact state it was left in (camera + reopened popup)
// when navigated away via a city popup. Otherwise just shows the map (its view persists anyway).
function returnToMap(){
  const r=window._mapReturn;
  switchTab('map');
  const map=window._map;
  if(r && map){
    requestAnimationFrame(()=>{
      try{ map.jumpTo({center:r.c,zoom:r.z,bearing:r.b,pitch:r.p}); }catch(e){}
      if(window._pinsVisible!==false){
        const mk=(window._mapMarkers||[]).find(m=>m.stop&&m.stop.name===r.city);
        const p=mk&&mk.marker&&mk.marker.getPopup&&mk.marker.getPopup();
        if(p&&p.isOpen&&!p.isOpen()){ try{ mk.marker.togglePopup(); }catch(e){} }
      }
    });
  }
  window._mapReturn=null;
}

const BASE_ORDER=['flat','satellite'];
const BASE_NAMES={flat:'Map',satellite:'Satellite'};
// Raster imagery layer ids per base map (labels are crisp vector layers shared across all bases).
const BASE_LAYERS={ flat:['l-flat-base'], satellite:['l-sat-img'] };
const ALL_BASE_LAYERS=['l-flat-base','l-sat-img'];
function _currentBase(){ return window._baseKey||'satellite'; }
// Vector label colours: white on the dark satellite imagery, dark ink on the light bases.
function _setLabelTheme(sat){
  const map=window._map; if(!map)return;
  const set=(id,prop,val)=>{ if(map.getLayer(id)) map.setPaintProperty(id,prop,val); };
  ['lbl-country','lbl-city'].forEach(id=>{
    set(id,'text-color', sat?'#ffffff':'#3a3530');
    set(id,'text-halo-color', sat?'rgba(0,0,0,0.7)':'rgba(255,255,255,0.9)');
  });
  set('lbl-city-dot','circle-color', sat?'#ffffff':'#5a544c');
  set('lbl-city-dot','circle-stroke-color', sat?'rgba(0,0,0,0.5)':'rgba(255,255,255,0.85)');
  set('lbl-water','text-color', sat?'#bcd2e8':'#5e7fa0');
  set('lbl-water','text-halo-color', sat?'rgba(0,0,0,0.55)':'rgba(255,255,255,0.7)');
}
function _setBase(key){
  const map=window._map; if(!map||!BASE_LAYERS[key])return;
  window._baseKey=key;
  const show=new Set(BASE_LAYERS[key]);
  ALL_BASE_LAYERS.forEach(id=>{ if(map.getLayer(id)) map.setLayoutProperty(id,'visibility', show.has(id)?'visible':'none'); });
  // Consistent vector water on the Map base (sits above the hillshade so terrain never tints the
  // ocean); on satellite it's hidden so the imagery ocean shows through.
  if(map.getLayer('water-fill')) map.setLayoutProperty('water-fill','visibility', key==='flat'?'visible':'none');
  _setLabelTheme(key==='satellite');
}
function toggleBaseMap(){
  const map=window._map; if(!map)return;
  const next=BASE_ORDER[(BASE_ORDER.indexOf(_currentBase())+1)%BASE_ORDER.length];
  _setBase(next);
  applyMapTheme(next==="satellite");
  localStorage.setItem('trip2026:base', next);
  updateBaseMapBtn();
}
function updateBaseMapBtn(){
  const btn=document.getElementById('basemap-toggle-btn'); if(!btn)return;
  const next=BASE_ORDER[(BASE_ORDER.indexOf(_currentBase())+1)%BASE_ORDER.length];
  btn.textContent=BASE_NAMES[next];   // shows the view it switches TO
}

const ROUTE_LAYERS=['route-casing','route-casing-f','route-line','route-line-f'];
// "You are here"/the transit rider stays visible regardless of this toggle — it's the one thing
// on the map you always want to be able to find, pins on or off.
function _setPinsVisible(v){ (window._mapMarkers||[]).forEach(m=>{ if(m.el) m.el.style.display=v?'':'none'; }); window._pinsVisible=v; }
function _setRouteVisible(v){
  const map=window._map; if(!map)return;
  ROUTE_LAYERS.forEach(id=>{ if(map.getLayer(id)) map.setLayoutProperty(id,'visibility', v?'visible':'none'); });
  window._routeVisible=v;
}
function toggleTripPins(){ _setPinsVisible(!window._pinsVisible); localStorage.setItem('trip2026:pins', window._pinsVisible?'shown':'hidden'); updateOverlayBtns(); }
function toggleTripRoute(){ _setRouteVisible(!window._routeVisible); localStorage.setItem('trip2026:route', window._routeVisible?'shown':'hidden'); updateOverlayBtns(); }
// Terrain hillshade is an overlay (not a base) — it stacks on whichever base map is active.
function _setTerrain(v){ const map=window._map; if(map&&map.getLayer('l-terr-hill')) map.setLayoutProperty('l-terr-hill','visibility', v?'visible':'none'); window._terrainOn=v; }
function toggleTerrain(){ _setTerrain(!window._terrainOn); localStorage.setItem('trip2026:terr2', window._terrainOn?'on':'off'); updateTerrainBtn(); }
function updateTerrainBtn(){ const btn=document.getElementById('terrain-toggle-btn'); if(!btn)return; btn.textContent=window._terrainOn?'Hide Terrain':'Terrain'; btn.classList.toggle('active',!!window._terrainOn); }
function updateOverlayBtns(){
  const set=(on,btnId,label)=>{const btn=document.getElementById(btnId);if(!btn)return;btn.textContent=(on?'Hide ':'Show ')+label;btn.classList.toggle('active',!!on);};
  set(window._pinsVisible,'pins-toggle-btn','Pins');
  set(window._routeVisible,'route-toggle-btn','Route');
}

// Size the map element to fill from its top to the bottom of the viewport.
function _sizeMap(){
  const el=document.getElementById('trip-map'); if(!el)return;
  const top=el.getBoundingClientRect().top;
  el.style.height=Math.max(360,Math.round(window.innerHeight-top))+'px';
  if(window._map){try{window._map.resize();}catch(e){}}
}
window.addEventListener('resize',()=>{ if(document.getElementById('map-panel')?.classList.contains('active')) _sizeMap(); });

// City pin SVG.
//  · Map view (sat=false): solid country-colour badge, white number, country-colour outer rim.
//  · Satellite (sat=true): neutral white badge with a slate ring/number (colours read muddy over imagery).
function pinSvg(stop, sat){
  const isHome=stop.num==='✈';
  const fs=isHome?'12':stop.num.length>1?'10.5':'13';
  // Satellite: solid dark badge + white text (opaque — a translucent fill+stroke overlap made a faint dark ring).
  const body   = sat ? '#3a2c1e' : stop.color;   // blob interior
  const accent = sat ? '#3a2c1e' : stop.color;   // pointer + ring
  const num    = '#ffffff';                      // number (white on both)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="40" viewBox="0 0 34 40"><polygon points="11,27.5 23,27.5 17,39" fill="${accent}"/><circle cx="17" cy="15" r="13" fill="${body}" stroke="${accent}" stroke-width="3.5"/><text x="17" y="19.6" text-anchor="middle" fill="${num}" font-family="Georgia,serif" font-size="${fs}" font-weight="bold">${stop.num}</text></svg>`;
}
// Thin outer rim around the whole pin: the country colour on Map view, white on satellite.
function pinFilter(stop, sat){
  const c = sat ? '#ffffff' : stop.color;
  return `drop-shadow(1.2px 0 0 ${c}) drop-shadow(-1.2px 0 0 ${c}) drop-shadow(0 1.2px 0 ${c}) drop-shadow(0 -1.2px 0 ${c}) drop-shadow(0.9px 0.9px 0 ${c}) drop-shadow(-0.9px 0.9px 0 ${c}) drop-shadow(0.9px -0.9px 0 ${c}) drop-shadow(-0.9px -0.9px 0 ${c}) drop-shadow(0 2px 3px rgba(0,0,0,0.4))`;
}

// A city can appear twice on the route — Salzburg is stops 7 and 9, either side of the
// Berchtesgaden overnight — and both pins then sit on exactly the same coordinate. Markers stack
// in the order they're added, so the later pin covered the earlier one completely and pin 7 was
// simply gone from the map. Fan any group of coincident stops out horizontally instead, centred on
// the true point and spaced by the badge width so every number stays readable. Grouping is on the
// coordinate to 4dp (~11m): only genuinely-same-spot stops fan, nearby-but-distinct ones don't.
const PIN_FAN_STEP=30;    // px between fanned pins — badge is ~26px across, so this leaves a gap
const HERE_PIN_DODGE=-21; // px the "you are here" figure steps aside to stand beside a pin, not behind it
// Returns one {dx, hereDx} per stop: dx shifts that stop's pin, hereDx places the figure clear of
// the whole cluster (left of its leftmost pin) rather than only of the stop's own pin.
function _pinFanOffsets(stops){
  const groups=new Map();
  stops.forEach((s,i)=>{
    const k=s.lat.toFixed(4)+','+s.lng.toFixed(4);
    if(!groups.has(k))groups.set(k,[]);
    groups.get(k).push(i);
  });
  const fan=stops.map(()=>({dx:0,hereDx:HERE_PIN_DODGE}));
  groups.forEach(idxs=>{
    const left=-PIN_FAN_STEP*(idxs.length-1)/2;
    idxs.forEach((i,n)=>{ fan[i]={dx:left+n*PIN_FAN_STEP, hereDx:left+HERE_PIN_DODGE}; });
  });
  return fan;
}
// Offset for the "you are here" marker when it's parked on a city, honouring any fan above.
function _hereOffset(stop){
  if(!stop)return [0,0];
  const f=(window._pinFan||[])[TRIP_STOPS.indexOf(stop)];
  return [f?f.hereDx:HERE_PIN_DODGE,2];
}

// The "you are here" figure — a little traveller with a pack, standing on the pulsing ring. Kept
// chunky and single-colour on purpose: at ~20px anything finer (arms, faces) turns to mush, and one
// solid silhouette takes a white rim cleanly so it reads on the dark satellite base as well as the
// light one. viewBox bottom = his feet, which is what puts him standing on the point.
// Body and legs are one shape with a notch cut between the legs, rather than separate limbs —
// that's what gives the chunky icon read at small sizes.
const _HG_BODY='M7.6 15.6A3.2 3.2 0 0 1 10.8 12.4L13.2 12.4A3.2 3.2 0 0 1 16.4 15.6L16.4 27.85A1.75 1.75 0 0 1 12.9 27.85L12.9 22.6A0.9 0.9 0 0 0 11.1 22.6L11.1 27.85A1.75 1.75 0 0 1 7.6 27.85Z';
const _HG_ARMS='M8.6 14.8 2.8 8.6M15.4 14.8 21.2 8.6';   // arms up in a V
// Three stacked passes of the same shapes — a dark outer edge, a white rim, then the figure — all
// as real geometry. NOTHING here may use a CSS filter: a filtered element gets its own
// rasterization boundary that doesn't follow the display's pixel ratio, so it renders at 1x and is
// scaled up, which is what made him look low-res next to the unfiltered ring. Pure vector stays
// sharp at any DPI. viewBox carries 2 units of margin so the fattened silhouette isn't clipped.
const _hgLayer=(fatten,color)=>'<g fill="'+color+'" stroke="'+color+'" stroke-linecap="round" stroke-linejoin="round">'
  +'<circle cx="12" cy="5.6" r="'+(5+fatten)+'"/>'
  +'<path d="'+_HG_ARMS+'" fill="none" stroke-width="'+(3.4+2*fatten)+'"/>'
  +'<path d="'+_HG_BODY+'" stroke-width="'+(2*fatten)+'"/>'
  +'</g>';
const HERE_GUY_SVG='<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 27 34" width="26" height="32.7" aria-hidden="true">'
  +_hgLayer(2,'rgba(0,0,0,0.3)')     // outer edge — definition on pale imagery, and a little depth
  +_hgLayer(1.5,'#fff')              // white rim
  +'<g fill="#b85c38">'
    +'<circle cx="12" cy="5.6" r="5"/>'
    +'<path d="'+_HG_ARMS+'" fill="none" stroke="#b85c38" stroke-width="3.4" stroke-linecap="round"/>'
    +'<path d="'+_HG_BODY+'"/>'
  +'</g>'
  +'</svg>';

// Minimalist line icons (inherit currentColor) for the popup jump buttons.
const NAV_ICONS={
  itinerary:'<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M7 5h10M7 10h10M7 15h10"/><circle cx="3.5" cy="5" r="1.1" fill="currentColor" stroke="none"/><circle cx="3.5" cy="10" r="1.1" fill="currentColor" stroke="none"/><circle cx="3.5" cy="15" r="1.1" fill="currentColor" stroke="none"/></svg>',
  food:'<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 3v5a2 2 0 0 1-4 0V3M4.5 8v9M13.5 3c-1.3 0-2.2 1.8-2.2 4.2S12.2 11 13.5 11M13.5 3v14"/></svg>',
  stays:'<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v10M3 13h14v4M17 17v-4a3 3 0 0 0-3-3H9v3"/><circle cx="6" cy="10.5" r="1.3"/></svg>',
  booking:'<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2.5" width="10" height="11" rx="3"/><path d="M5 9h10M8 5.5h4"/><circle cx="8" cy="11" r="0.6" fill="currentColor" stroke="none"/><circle cx="12" cy="11" r="0.6" fill="currentColor" stroke="none"/><path d="M7.5 14l-2 3.5M12.5 14l2 3.5"/></svg>'
};
// Build the 4-icon jump row for a city. opts.cls picks the wrapper style
// ('popup-nav' on the map, 'city-nav' inside the content tabs); opts.current
// marks the tab you're already on so its icon reads as the active one.
function navRow(city, opts){
  opts=opts||{};
  const cls=opts.cls||'popup-nav', cur=opts.current||'';
  const c=String(city).replace(/'/g,"\\'");
  const b=(tab,label)=>`<button title="${label}"${tab===cur?' class="cur"':''} onclick="goToCity('${tab}','${c}')">${NAV_ICONS[tab]}</button>`;
  return `<div class="${cls}">${b('itinerary','Itinerary')}${b('food','Food')}${b('booking','Transport')}${b('stays','Stays')}</div>`;
}

// Icons for the mobile bottom tab bar — on small screens the text labels are hidden and these
// show instead, so every tab fits without sideways scrolling. The four content tabs reuse
// NAV_ICONS; Map / Calendar / CSV get matching line-art glyphs in the same style.
const TAB_ICONS={
  map:'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 3.5 3 5.5v11l4.5-2 5 2 4.5-2v-11l-4.5 2-5-2Z"/><path d="M7.5 3.5v11M12.5 5.5v11"/></svg>',
  calendar:'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="14" height="12.5" rx="2"/><path d="M3 8.5h14M7 2.8v3.4M13 2.8v3.4"/></svg>',
  itinerary:NAV_ICONS.itinerary,
  food:NAV_ICONS.food,
  stays:NAV_ICONS.stays,
  booking:NAV_ICONS.booking,
  csv:'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.5v8.5M6.5 8.5 10 12l3.5-3.5"/><path d="M4.5 14.5v1.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1.5"/></svg>'
};
// Inject an icon + a wrapped text label into each tab button. CSS shows the label on desktop and
// swaps to the icon on mobile. Runs once at load; the onclick/active class on each button are left intact.
function initTabIcons(){
  document.querySelectorAll('.tabs-bar .tab-btn').forEach(b=>{
    const name=_tabNameFromBtn(b)||(/exportTripCSV/.test(b.getAttribute('onclick')||'')?'csv':null);
    if(!name||!TAB_ICONS[name])return;
    const label=b.textContent.trim();
    b.innerHTML=`<span class="tab-icon">${TAB_ICONS[name]}</span><span class="tab-label">${label}</span>`;
    if(!b.getAttribute('title'))b.setAttribute('title',label);
  });
}

// Minimalist line icons for the weather line — monochrome, inherit the muted text color so they
// match the rest of the editorial type instead of fighting it (unlike color emoji).
const WX_SUN='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="3"/><path d="M10 2.8v1.6M10 15.6v1.6M2.8 10h1.6M15.6 10h1.6M5 5l1.1 1.1M13.9 13.9 15 15M15 5l-1.1 1.1M6.1 13.9 5 15"/></svg>';
const WX_PARTLY='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="6.5" r="2.2"/><path d="M7 2.7v1.1M3.3 6.5h1.1M4.3 3.8l.8.8M9.7 3.8l-.8.8"/><path d="M7.5 16h6.8a2.6 2.6 0 0 0 .2-5.2 3.6 3.6 0 0 0-6.9-1A2.7 2.7 0 0 0 7.5 16Z"/></svg>';
const WX_RAIN='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 12.5h8a3 3 0 0 0 .2-6 4.2 4.2 0 0 0-8-1.1A3 3 0 0 0 6 12.5Z"/><path d="M7.5 15l-.8 1.8M10.4 15l-.8 1.8M13.3 15l-.8 1.8"/></svg>';
const WX_SUNRAIN='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.5" cy="6" r="1.9"/><path d="M6.5 2.4v1M3 6h1M3.9 3.4l.7.7M9.1 3.4l-.7.7"/><path d="M8 13.3h6.4a2.5 2.5 0 0 0 .2-5 3.4 3.4 0 0 0-6.5-.9A2.5 2.5 0 0 0 8 13.3Z"/><path d="M9 15.3l-.7 1.6M12.2 15.3l-.7 1.6"/></svg>';
// Sunrise / sunset: a half-sun on the horizon with an up / down arrow — clearly distinct (unlike the
// near-identical 🌅/🌇 emoji), and monochrome to match.
const ICON_SUNRISE='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 16.5h15"/><path d="M6.7 16.5a3.3 3.3 0 0 1 6.6 0"/><path d="M10 11V3.2"/><path d="M7.2 6 10 3.2l2.8 2.8"/></svg>';
const ICON_SUNSET='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 16.5h15"/><path d="M6.7 16.5a3.3 3.3 0 0 1 6.6 0"/><path d="M10 3.2V11"/><path d="M7.2 8.2 10 11l2.8-2.8"/></svg>';
// Speech bubble for the language share that sits at the end of the weather line.
const ICON_LANG='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M17 11.2A2.8 2.8 0 0 1 14.2 14H8.4L4.4 16.8V14H5.8A2.8 2.8 0 0 1 3 11.2V6a2.8 2.8 0 0 1 2.8-2.8h8.4A2.8 2.8 0 0 1 17 6Z"/></svg>';
// Language line: "{native} {nativePct}% · English {englishPct}%" — city-level shares, not national.
// A third language is listed only where it is genuinely in daily use (the Flemish cities, where
// French is the other official language) — see the `third`/`thirdPct` keys on the stop.
// Where the local language IS English (London) the two numbers mean different things — everyone who
// speaks it vs. those who grew up with it — so it flips to "English 99% · 78% native".
function _languageText(l){
  if(!l)return '';
  const nativeIsEnglish=String(l.native||'').toLowerCase()==='english';
  if(nativeIsEnglish){
    return [l.englishPct!=null?`English ${l.englishPct}%`:l.native,
            l.nativePct!=null?`${l.nativePct}% native`:''].filter(Boolean).join(' · ');
  }
  const parts=[];
  if(l.native&&l.nativePct!=null) parts.push(`${l.native} ${l.nativePct}%`);
  else if(l.native) parts.push(l.native);
  if(l.englishPct!=null) parts.push(`English ${l.englishPct}%`);
  if(l.third&&l.thirdPct!=null) parts.push(`${l.third} ${l.thirdPct}%`);
  return parts.join(' · ');
}
// Pick a condition glyph from the free-text weather type (sun+rain when both are mentioned).
function _weatherIcon(type){
  const t=String(type||'').toLowerCase();
  const showers=/shower/.test(t), sunny=/sun/.test(t), partly=/partly cloudy/.test(t);
  if(showers&&(sunny||partly)) return WX_SUNRAIN;
  if(showers) return WX_RAIN;
  if(partly) return WX_PARTLY;
  if(sunny||/mild/.test(t)) return WX_SUN;
  return WX_PARTLY;
}

// Transport mode glyphs (monochrome line-art) shown inline before each leg's route.
const MODE_PLANE='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"><path d="M10 2.4c.7 0 1.1.8 1.1 1.8v3.9l5 2.9v1.6l-5-1.4v3l1.5 1.1v1.2L10 16.6l-2.6.9v-1.2l1.5-1.1v-3l-5 1.4v-1.6l5-2.9V4.2c0-1 .4-1.8 1.1-1.8z"/></svg>';
const MODE_TRAIN='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="10" height="10.5" rx="2.5"/><path d="M5 9.5h10M8.2 6h3.6"/><path d="M7.5 13.5 6 16.5M12.5 13.5 14 16.5"/></svg>';
// Sleeper/night train: the same carriage shape shifted down-left to make room for a crescent,
// so an overnight leg reads differently from a daytime one at a glance.
const MODE_NIGHT='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="9.5" height="9.5" rx="2.4"/><path d="M2.5 11h9.5M5.4 7.6h3.7"/><path d="M5.2 14.5 3.9 17M9.3 14.5 10.6 17"/><path d="M18 5.6a2.9 2.9 0 1 1-3-3.6 2.5 2.5 0 0 0 3 3.6z"/></svg>';
function _modeIcon(mode){ return mode==='✈' ? MODE_PLANE : mode==='🌙' ? MODE_NIGHT : MODE_TRAIN; }

// Build the transport chip shown on stop cards / map popups from the inbound leg.
// Derived from the leg's route + duration: "<mode-icon> <duration> from <origin>",
// where origin is the first segment of the route (split on the → arrow). The mode icon
// is the same SVG used in the Transport tab (_modeIcon), not a raw emoji.
// Derive the itinerary/popup transport line ("~3h from Munich") from a stop's inbound leg.
// originName (the previous stop's city) is preferred as the "from" so multi-hop legs read as
// the place you actually departed — Berlin shows "from Dresden", not the route's first token.
// Falls back to the route's first token for the very first stop (the home flight, e.g. "from
// ORD"). A segment stop's qualifier is dropped, so the leg out of "Salzburg · return" reads
// "from Salzburg" rather than repeating the bookkeeping.
function _transportFromLeg(leg, originName){
  if(!leg||!leg.route)return null;
  const origin=(originName||String(leg.route).split(/→|->/)[0].trim()).split('·')[0].trim();
  const txt=[leg.duration,origin&&('from '+origin)].filter(Boolean).join(' ').trim();
  if(!txt)return null;
  return `<span class="stop-transport-i">${_modeIcon(leg.mode)}</span>${txt}`;
}

// Swap the leading transport emoji (✈/🚆/🌙/…) on a calendar chip for the matching SVG icon,
// so calendar glyphs match the Transport tab. mode (from the leg) wins when present, else the
// emoji at the start of the text is detected. Returns {icon, text} with the emoji stripped.
// Match ANY leading pictograph, not a hand-picked transport range: when mode is set we always
// render an icon, so a glyph the range missed (🌙 sits outside 1F680–1F6FF) would otherwise
// survive in the text and print next to the SVG.
function _calIcon(text,mode){
  const t=String(text==null?'':text);
  const m=t.match(/^\s*(\p{Extended_Pictographic})️?\s*/u);
  const glyph=mode||(m&&m[1]);
  if(!glyph)return {icon:'',text:t};
  return {icon:`<span class="cal-ev-modei">${_modeIcon(glyph)}</span>`,text:m?t.slice(m[0].length):t};
}

// Pins and routes are styled consistently across all base maps now (white pins with
// country-colored rings; gold-bordered routes). Kept as a hook for any future per-base tweaks.
function applyMapTheme(sat){
  (window._mapMarkers||[]).forEach(m=>{ if(m.el){ m.el.innerHTML=pinSvg(m.stop, sat); m.el.style.filter=pinFilter(m.stop, sat); } });
}
// Build a GeoJSON FeatureCollection of the trip legs (real rail geometry where available).
function _routeFeatureCollection(stops, geo, via){
  const feats=[];
  for(let i=1;i<stops.length;i++){
    const f=stops[i-1],t=stops[i],isFlight=t.isFlight,key=f.name+'→'+t.name;
    let latlngs;
    if(isFlight) latlngs=[[f.lat,f.lng],[t.lat,t.lng]];
    else if(geo&&geo[key]) latlngs=geo[key];
    else latlngs=[[f.lat,f.lng],...((via&&via[key])||[]),[t.lat,t.lng]];
    feats.push({type:'Feature',properties:{isFlight:isFlight?1:0},geometry:{type:'LineString',coordinates:latlngs.map(p=>[p[1],p[0]])}});
  }
  return {type:'FeatureCollection',features:feats};
}
// Great-circle distance between two [lng,lat] points, in km — used only as a ruler for placing the
// transit marker proportionally along a route, not for display.
function _haversineKm(a,b){
  const R=6371,rad=Math.PI/180;
  const dLat=(b[1]-a[1])*rad, dLng=(b[0]-a[0])*rad;
  const s=Math.sin(dLat/2)**2+Math.cos(a[1]*rad)*Math.cos(b[1]*rad)*Math.sin(dLng/2)**2;
  return 2*R*Math.asin(Math.sqrt(s));
}
// A point a given fraction (0=start,1=end) along a polyline of [lng,lat] pairs (the order
// _routeFeatureCollection's geometry.coordinates already uses), measured by real-world distance
// rather than vertex count — a route with vertices dense through a city and sparse across open
// country still advances at a constant geographic pace. Returns null for a degenerate (<2-point
// or zero-length) line.
function _pointAtFraction(coords,frac){
  if(!coords||coords.length<2)return null;
  const segs=[]; let total=0;
  for(let i=1;i<coords.length;i++){const d=_haversineKm(coords[i-1],coords[i]);segs.push(d);total+=d;}
  if(total<=0)return coords[0];
  let target=Math.max(0,Math.min(1,frac))*total, run=0;
  for(let i=0;i<segs.length;i++){
    if(run+segs[i]>=target){
      const t=segs[i]>0?(target-run)/segs[i]:0, a=coords[i], b=coords[i+1];
      return [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t];
    }
    run+=segs[i];
  }
  return coords[coords.length-1];
}

// Parse "H:MM"/"HH:MM" → minutes since midnight; null if unparseable.
function _parseHM(v){const m=/^(\d{1,2}):(\d{2})/.exec(String(v||'').trim());return m?(+m[1])*60+(+m[2]):null;}
// Minutes → "H:MM" (feeds _fmtTime, which strips the leading hour zero).
function _minToHM(m){return Math.floor(m/60)+':'+String(m%60).padStart(2,'0');}
// Minutes → human duration: "2h", "1h 30m", "45m", "0m".
function _fmtDur(min){min=Math.max(0,Math.round(min));const h=Math.floor(min/60),m=min%60;return (h?h+'h':'')+(h&&m?' ':'')+((m||!h)?m+'m':'');}

// Build a vertical day timeline for the calendar day-modal: each activity (and timed
// transport leg) becomes a block sized to its duration, the gaps between them are marked
// as free time, and a summary tots up scheduled vs free across the active part of the day.
// Returns '' when nothing on the day carries a parseable time.
function _buildDayTimeline(events){
  // The day's hourly grid (6am–midnight): every timed item — activities AND transport legs —
  // becomes a block sized to its duration. Open-ended items (a dinner with no end time) get a
  // short nominal slot so they're still tappable. Any item with detail reveals its description in
  // place on tap. Blocks drive the busy/free math. Returns '' when nothing carries a time.
  const ranged=[];
  (events||[]).forEach(e=>{
    const s=_parseHM(e.time); if(s==null) return;
    let en=_parseHM(e.endTime); if(en==null||en<=s) en=s+45;
    let name=e.text, desc=e.desc||'';
    if(e.transport){ const lg=e.leg||{}; const ci=_calIcon(lg.route||e.text,lg.mode); name=`${ci.icon}${ci.text}`; desc=lg.detail||lg.note||''; }
    ranged.push({s,e:en,name,time:e.time,endTime:e.endTime,desc,transport:!!e.transport});
  });
  if(!ranged.length) return '';
  ranged.sort((a,b)=>a.s-b.s||a.e-b.e);
  // Day frame: 7:00 AM → midnight. Drop the start to an earlier hour only if something that day
  // begins before 7 (e.g. a 6:15 dawn walk), so nothing gets clipped.
  const winE=24*60;
  let winS=7*60;
  const earliest=ranged.reduce((m,x)=>Math.min(m,x.s),winS);
  if(earliest<winS) winS=Math.floor(earliest/60)*60;
  const span=winE-winS;
  const clamp=t=>Math.max(winS,Math.min(winE,t));
  // Interval-merge ranged blocks (overlaps/back-to-back collapsed) so the complement gives
  // clean free bands.
  const merged=[];
  ranged.forEach(x=>{const s=clamp(x.s),e=clamp(x.e);if(e<=s)return;const last=merged[merged.length-1];if(last&&s<=last.e){last.e=Math.max(last.e,e);}else merged.push({s,e});});
  // Free bands = the complement of the busy intervals across the whole 6am–midnight day.
  const gaps=[]; let cursor=winS;
  merged.forEach(iv=>{if(iv.s-cursor>=10)gaps.push({s:cursor,e:iv.s});cursor=iv.e;});
  if(winE-cursor>=10)gaps.push({s:cursor,e:winE});
  const pxPerHour=38;
  const ppm=pxPerHour/60;
  const top=t=>Math.round((clamp(t)-winS)*ppm);
  let lines='';
  for(let h=winS;h<=winE;h+=60){lines+=`<div class="cal-tl-hr" style="top:${top(h)}px"><span class="cal-tl-hrlab">${h>=winE?'24:00':_fmtTime(_minToHM(h))}</span></div>`;}
  const gapHtml=gaps.map(g=>`<div class="cal-tl-gap" style="top:${top(g.s)}px;height:${Math.max(top(g.e)-top(g.s),0)}px">${(g.e-g.s)>=40?`<span>${_fmtDur(g.e-g.s)} free</span>`:''}</div>`).join('');
  // Overlap lanes: two activities that share a time window (e.g. "Nymphenburg" vs the
  // "Dachau" alternative) are split into side-by-side columns instead of colliding. Group
  // ranged blocks into clusters of transitively-overlapping items, greedily pack each cluster
  // into columns, then width each block to its cluster's column count. `ranged` is start-sorted.
  let cluster=[], clusterEnd=-1;
  const flush=()=>{
    if(!cluster.length)return;
    const cols=[]; // cols[i] = end-minute of the last block placed in column i
    cluster.forEach(b=>{
      let c=cols.findIndex(end=>b.s>=end);
      if(c<0){c=cols.length;}
      cols[c]=b.e; b.col=c;
    });
    const ncols=cols.length;
    cluster.forEach(b=>{b.ncols=ncols;});
    cluster=[]; clusterEnd=-1;
  };
  ranged.forEach(b=>{
    if(cluster.length&&b.s>=clusterEnd) flush();
    cluster.push(b); clusterEnd=Math.max(clusterEnd,b.e);
  });
  flush();
  const segHtml=ranged.map(x=>{
    const h=Math.max(top(x.e)-top(x.s),16);
    // Short blocks can't fit name stacked over time — lay them out on a single row instead.
    // (Lane-split blocks are narrow, so keep them compact regardless of height.)
    const compact=h<32||x.ncols>1;
    // Open-ended items show just their start time (no fabricated end); ranged items show the span.
    const rng=x.endTime?_fmtTime(x.time)+'–'+_fmtTime(x.endTime):_fmtTime(x.time);
    // Single-lane blocks keep the original full-width layout (left:5px; right:0 via CSS).
    // Multi-lane blocks split the track into equal columns with a small gutter between them.
    const pos=x.ncols>1
      ? ` style="top:${top(x.s)}px;height:${h}px;left:calc(5px + ${x.col}*(100% - 5px)/${x.ncols});width:calc((100% - 5px)/${x.ncols} - 3px);right:auto"`
      : ` style="top:${top(x.s)}px;height:${h}px"`;
    // Any block with detail gets a tap target: the expand affordance opens a full card with the
    // full name + description in place (works for tall blocks too, not just clipped ones).
    const hasDesc=!!x.desc;
    const exp=hasDesc?`<button type="button" class="cal-tl-exp" aria-label="Toggle details"></button>`:'';
    const desc=hasDesc?`<div class="cal-tl-seg-desc">${x.desc}</div>`:'';
    const isTbd=/^\(TBD\)/.test(x.name);
    const cls=`cal-tl-seg${compact?' tl-compact':''}${x.ncols>1?' tl-lane':''}${hasDesc?' tl-clickable':''}${x.transport?' tl-transport':''}${isTbd?' tl-tbd':''}`;
    return `<div class="${cls}"${pos}><span class="cal-tl-seg-name">${x.name}</span><span class="cal-tl-seg-time">${rng}</span>${exp}${desc}</div>`;
  }).join('');
  return `<div class="cal-tl-wrap"><div class="cal-tl" style="height:${Math.round(span*ppm)}px;--tl-gutter:46px">${lines}${gapHtml}${segHtml}</div></div>`;
}

function initCalendar(){
  const days={};
  const dayCity={};   // date key → city (stop) name, so the day-detail view can jump to the itinerary
  function key(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function setRange(y1,m1,d1,y2,m2,d2,fill){
    let d=new Date(y1,m1-1,d1),end=new Date(y2,m2-1,d2);
    while(d<=end){const k=key(d);if(!days[k])days[k]={fill,events:[]};else days[k].fill=fill;d.setDate(d.getDate()+1);}
  }
  function addEvent(y,m,d,text,cls,meta){
    const k=key(new Date(y,m-1,d));
    if(!days[k])days[k]={fill:'',events:[]};
    days[k].events.push({text,cls,time:(meta&&meta.time)||'',endTime:(meta&&meta.endTime)||'',cost:(meta&&meta.cost)||'',transport:!!(meta&&meta.transport),window:(meta&&meta.window)||'',label:(meta&&meta.label)||'',leg:(meta&&meta.leg)||null,desc:(meta&&meta.desc)||''});
  }

  // Travel bookends ("Depart <origin> → <dest>…" / "Arrive <city> · …") are already represented
  // on the calendar by the auto arrival chip (and in the Transport tab), so keep them OUT of the
  // calendar — otherwise the same journey shows two or three times on a travel day (and the
  // depart/arrive pair overlaps into side-by-side lanes). They still appear in the itinerary tab's
  // day plans, which is where the bookend convention lives.
  // Match on structure, not transport mode: a Depart leg always carries the origin→dest arrow and
  // an Arrive leg always carries the "· <note>" separator, whatever the suffix ("train", "flight",
  // a service name like "ICE International"/"RB 26", or a note like "check in"). Keying on the mode
  // word missed service-named legs and let them leak back onto the calendar as duplicates.
  const _isTravelLeg=n=>/^(Depart|Arrive)\b.*[→·]/.test(n||'');

  // Derive day data from TRIP_STOPS (single source of truth)
  TRIP_STOPS.forEach(stop=>{
    const start=_fmtIso(stop.start);
    // Math.max(...,1): a 0-night stopover still occupies its start day, so it must claim at
    // least that one day itself rather than ceding it to the next stay (see dayCity comment below).
    for(let n=0;n<Math.max(stop.nights,1);n++){
      const dd=new Date(start);dd.setDate(start.getDate()+n);
      const dk=_dateKey(dd);
      // A 0-night stopover shares its date with the next stop's first night; seed the fill but
      // keep any events the stopover already added so this loop doesn't wipe them.
      if(days[dk])days[dk].fill='fill-'+stop.cc;else days[dk]={fill:'fill-'+stop.cc,events:[]};
      if(!dayCity[dk])dayCity[dk]=stop.name;   // first stop to claim a date owns it (stopovers seed before the next stay)
    }
    // Explicit extra fill-dates for non-contiguous stays (e.g. a base city with a mid-stay side
    // trip that returns): colour these days too without inflating the stop's `nights` count.
    (stop.fillDates||[]).forEach(iso=>{
      const dk=_dateKey(_fmtIso(iso));
      if(days[dk])days[dk].fill='fill-'+stop.cc;else days[dk]={fill:'fill-'+stop.cc,events:[]};
      if(!dayCity[dk])dayCity[dk]=stop.name;
    });
    (stop.extra||[]).forEach(e=>addEvent(...e.date.split('-').map(Number),e.text,e.cls));
    // The arrival/transport chip (e.g. "→Bruges") names the city; colour it with the destination
    // country's colour. Times come from the leg's own when-string, falling back to the stop's
    // "Arrive …" day-plan entry only when that isn't a clock range at all.
    const [ay,am,ad]=(stop.arrDate||stop.start).split('-').map(Number);
    const at=_legTimes(stop.arrWhen);
    // The leg's own window IS the ride: a travel block starts when the train/plane leaves and ends
    // when it arrives, full stop. Getting to the station beforehand and the lockers/transfer
    // afterwards belong in the "Arrive …"/"Depart …" day-plan entry's prose, never stretched onto
    // the ride itself — that used to inflate this block (Rome read 10:06–13:00 for a 1h30 train).
    const jt=String(stop.arrWhen||'').match(/\d{1,2}[:.]\d{2}/g);
    const dep=(jt&&jt.length===2)?jt[0].replace('.',':'):'', arr=(jt&&jt.length===2)?jt[1].replace('.',':'):'';
    const dm=_parseHM(dep), am2=_parseHM(arr);
    let tStart='', tEnd='';
    if(dm!=null&&am2!=null){
      // A backwards window (21:51–05:43) is an overnight leg, dated to its ARRIVAL: on the arrival
      // day you're aboard from midnight until it pulls in. The departure evening gets its own chip
      // below, so between the two the journey reads as spoken for on both cells.
      tStart=am2<dm?'00:00':dep; tEnd=arr;
    }else{
      // No clean clock range (a `when` that's booking guidance like "60 days out") — fall back to
      // the stop's "Arrive …" entry, which is then the only time information there is.
      const arrAct=(stop.plan||[]).find(a=>a&&/^Arrive\b/.test(a.name||''));
      tStart=(arrAct&&arrAct.time)||at.dep||''; tEnd=(arrAct&&arrAct.endTime)||'';
    }
    addEvent(ay,am,ad,stop.arr,'ev-'+stop.cc,{transport:true,time:tStart,endTime:tEnd,window:at.window||((tStart&&tEnd)?tStart+'–'+tEnd:''),label:at.label,leg:stop.arrLeg});
    // The departure-evening half of an overnight leg, running from the departure to midnight.
    if(dm!=null&&am2!=null&&am2<dm){
      const pd=new Date(ay,am-1,ad); pd.setDate(pd.getDate()-1);
      addEvent(pd.getFullYear(),pd.getMonth()+1,pd.getDate(),stop.arr,'ev-'+stop.cc,
        {transport:true,time:dep,endTime:'23:59',window:dep+'–'+arr,label:at.label,leg:stop.arrLeg});
    }
    // Day-plan activities show their name on the matching calendar day,
    // ordered by time within each day so the cell and the detail popover read chronologically.
    (stop.plan||[]).slice().sort((a,b)=>a.date!==b.date?(a.date<b.date?-1:1):_byTime(a,b))
      .forEach(p=>{if(p.name&&p.date&&!_isTravelLeg(p.name))addEvent(...p.date.split('-').map(Number),p.name,'ev-plan',{time:p.time,endTime:p.endTime,cost:p.cost,desc:p.desc});});
  });
  // Trip-end (home flight) keeps the neutral ink chip — it has no destination-country color.
  // Color the departure day itself with the last country's fill so it matches the surrounding days.
  {const [ey,em,ed]=TRIP_END.date.split('-').map(Number);const et=_legTimes(TRIP_END.when);addEvent(ey,em,ed,TRIP_END.label,'ev-fly',{transport:true,time:et.dep,window:et.window,label:et.label,leg:TRIP_END.leg});const tk=key(new Date(ey,em-1,ed));if(days[tk]&&!days[tk].fill)days[tk].fill='fill-'+TRIP_END.cc;}

  // Always float transportation (arrival/flight) to the top of each day; keep everything
  // else in insertion order (plan activities are already time-sorted). Stable sort preserves that.
  Object.values(days).forEach(d=>d.events.sort((a,b)=>(a.transport?0:1)-(b.transport?0:1)));

  // ---- Continuous calendar: one grid spanning the entire trip ----
  // Determine date range from the trip itself (no hardcoded months).
  if(!TRIP_STOPS.length){document.getElementById('cal-months').innerHTML='';return;}
  const firstStop=TRIP_STOPS[0];
  const lastStop=TRIP_STOPS[TRIP_STOPS.length-1];
  const startDate=_fmtIso(firstStop.start);
  // Last actual trip date = last stop's start + (nights-1). Extend to TRIP_END if later.
  const lastTripIso=_addDays(lastStop.start, Math.max(lastStop.nights-1, 0));
  const endIsoCandidates=[lastTripIso, TRIP_END.date].filter(Boolean);
  const finalIso=endIsoCandidates.sort().slice(-1)[0];
  const finalDate=_fmtIso(finalIso);
  // Pad to whole weeks (Sunday → Saturday)
  const gridStart=new Date(startDate);
  gridStart.setDate(gridStart.getDate()-gridStart.getDay());
  const gridEnd=new Date(finalDate);
  gridEnd.setDate(gridEnd.getDate()+(6-gridEnd.getDay()));

  const DOW=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const container=document.getElementById('cal-months');
  // Same trip-clock date _whereAmI() uses for the map's "you are here" marker, so the
  // calendar's today-border and the map agree on what day it is.
  const todayKey=_whereAmI().today;

  // How many events a cell shows before collapsing the rest into "+N more".
  // Mobile cells are short, so show fewer there; the detail popover holds the full list either way.
  const MAX_VISIBLE=window.matchMedia('(max-width:700px)').matches?1:3;

  // Day-of-week labels live in their own grid so the row can stick to the top while the days scroll.
  // Wrap header + grid together so the parent's inter-month flex gap doesn't open up between them.
  let html=`<div class="cal-stage"><div class="cal-dow-row">${DOW.map(d=>`<div class="cal-dow">${d}</div>`).join('')}</div><div class="cal-grid">`;
  let prevMonth=-1;
  let cur=new Date(gridStart);
  while(cur<=gridEnd){
    const inRange=cur>=startDate&&cur<=finalDate;
    if(!inRange){
      html+=`<div class="cal-day empty"></div>`;
    }else{
      const k=_dateKey(cur);
      const info=days[k];
      const day=cur.getDate();
      const month=cur.getMonth();
      const fill=info?info.fill:'';
      const evs=info?info.events:[];
      const evHtml=evs.slice(0,MAX_VISIBLE).map(e=>{
        const ci=e.transport?_calIcon(e.text,e.leg&&e.leg.mode):{icon:'',text:e.text};
        return `<div class="cal-event ${e.cls}">${e.time?`<span class="cal-ev-time">${_fmtTime(e.time)}</span>`:''}${ci.icon}${ci.text}</div>`;
      }).join('');
      const hidden=evs.length-Math.min(evs.length,MAX_VISIBLE);
      const moreHtml=hidden>0?`<div class="cal-more">+${hidden} more</div>`:'';
      // Days with any events become clickable to open a full-detail popover.
      const clickable=evs.length?' cal-clickable':'';
      const dayAttr=evs.length?` data-daykey="${k}"`:'';
      // First day of a new month gets an inline badge so you can scan the boundary
      const monthBadge=(month!==prevMonth)?`<span class="cal-month-badge">${MONTHS[month]}</span>`:'';
      const isToday=k===todayKey?' today':'';
      html+=`<div class="cal-day ${fill}${clickable}${isToday}"${dayAttr}><div class="cal-day-num">${day}${monthBadge}</div>${evHtml}${moreHtml}</div>`;
      prevMonth=month;
    }
    cur.setDate(cur.getDate()+1);
  }
  html+=`</div></div>`;
  container.innerHTML=html;

  // Pin the day-of-week header just below the (sticky) tabs bar on desktop; at the very top on
  // mobile where the tabs bar sits at the bottom instead. Recompute on resize so it stays exact.
  const dowRow=container.querySelector('.cal-dow-row');
  function _positionDow(){
    if(!dowRow)return;
    const tabs=document.querySelector('.tabs-bar');
    const onMobile=window.matchMedia('(max-width:700px)').matches;
    const offset=(!onMobile&&tabs)?Math.round(tabs.getBoundingClientRect().height):0;
    dowRow.style.top=offset+'px';
  }
  _positionDow();
  if(!window._dowResizeBound){window.addEventListener('resize',()=>{const d=document.querySelector('.cal-dow-row');if(d){const tabs=document.querySelector('.tabs-bar');const onMobile=window.matchMedia('(max-width:700px)').matches;d.style.top=((!onMobile&&tabs)?Math.round(tabs.getBoundingClientRect().height):0)+'px';}});window._dowResizeBound=true;}

  // ---- Day-detail popover: tap/click any day with events to see the full list ----
  let modal=document.getElementById('cal-day-modal');
  if(!modal){
    modal=document.createElement('div');
    modal.id='cal-day-modal';
    modal.className='cal-modal-backdrop';
    modal.innerHTML='<div class="cal-modal" role="dialog" aria-modal="true" aria-labelledby="cal-modal-date"><button class="cal-modal-close" aria-label="Close">×</button><div class="cal-modal-head"><div class="cal-modal-headtext"><span class="cal-modal-city" hidden></span><h3 class="cal-modal-date" id="cal-modal-date"></h3></div><button type="button" class="cal-modal-jump" hidden></button></div><div class="cal-modal-list"></div></div>';
    document.body.appendChild(modal);
    modal.addEventListener('click',e=>{if(e.target===modal||e.target.classList.contains('cal-modal-close'))modal.classList.remove('open');});
    // Keyboard control while the day-detail view is open: Esc closes, ←/→ step between days
    // (no wrap past the trip's first/last event day), ↑/↓ scroll the open day's content.
    // Registered once; reads fresh nav data from window._calNav so re-renders aren't stale.
    document.addEventListener('keydown',e=>{
      if(!modal.classList.contains('open'))return;
      if(e.key==='Escape'){modal.classList.remove('open');return;}
      if(e.target&&e.target.closest&&e.target.closest('input,textarea,select,[contenteditable]'))return;
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
        if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
        const nav=window._calNav;if(!nav||!nav.keys.length)return;
        const idx=nav.keys.indexOf(modal.dataset.daykey);if(idx<0)return;
        const ni=e.key==='ArrowRight'?idx+1:idx-1;
        if(ni<0||ni>=nav.keys.length)return;
        e.preventDefault();
        nav.open(nav.keys[ni]);
      }else if(e.key==='ArrowUp'||e.key==='ArrowDown'){
        e.preventDefault();
        modal.scrollTop+=(e.key==='ArrowDown'?60:-60);
      }
    });
    // Touch swipe (mobile): a decisive horizontal swipe steps between days, mirroring ←/→.
    // Swipe left → next day, swipe right → previous. Vertical scrolls and taps are ignored so
    // the timeline still scrolls and clickable blocks still expand.
    let _sx=0,_sy=0,_st=0,_swipe=false;
    modal.addEventListener('touchstart',e=>{
      if(e.touches.length!==1){_swipe=false;return;}
      const t=e.touches[0];_sx=t.clientX;_sy=t.clientY;_st=e.timeStamp;_swipe=true;
    },{passive:true});
    modal.addEventListener('touchend',e=>{
      if(!_swipe)return;_swipe=false;
      if(!modal.classList.contains('open'))return;
      const t=e.changedTouches[0];
      const dx=t.clientX-_sx,dy=t.clientY-_sy,dt=e.timeStamp-_st;
      // Require a clear, quick horizontal gesture: long enough, more sideways than vertical, not a slow drag.
      if(Math.abs(dx)<50||Math.abs(dx)<=Math.abs(dy)*1.5||dt>600)return;
      const nav=window._calNav;if(!nav||!nav.keys.length)return;
      const idx=nav.keys.indexOf(modal.dataset.daykey);if(idx<0)return;
      const ni=dx<0?idx+1:idx-1;
      if(ni<0||ni>=nav.keys.length)return;
      nav.open(nav.keys[ni]);
    },{passive:true});
  }
  function openDay(k){
    const info=days[k];if(!info)return;
    const [yy,mm,dd]=k.split('-').map(Number);
    const dt=new Date(yy,mm-1,dd);
    modal.querySelector('.cal-modal-date').textContent=`${DOW[dt.getDay()]}, ${MONTHS[mm-1]} ${dd}, ${yy}`;
    // The hourly timeline is the whole day view now — activities and transport legs both render as
    // blocks, with their detail tucked behind a tap (no always-on description list below).
    const timelineHtml=_buildDayTimeline(info.events);
    const listEl=modal.querySelector('.cal-modal-list');
    listEl.className='cal-modal-list';
    listEl.innerHTML=timelineHtml||'<div class="cal-modal-empty">No events.</div>';
    // Tapping a timeline block expands it into a full card (full name + description); only one stays
    // open at a time. Reassigned each open so handlers never stack.
    listEl.onclick=ev=>{
      const seg=ev.target.closest('.cal-tl-seg.tl-clickable');
      if(!seg||!listEl.contains(seg))return;
      const wasOpen=seg.classList.contains('tl-open');
      listEl.querySelectorAll('.cal-tl-seg.tl-open').forEach(s=>s.classList.remove('tl-open'));
      if(!wasOpen)seg.classList.add('tl-open');
    };
    // "Jump to itinerary" — close the day-detail view and scroll the Itinerary tab to this day's city.
    const jump=modal.querySelector('.cal-modal-jump');
    const cityLabel=modal.querySelector('.cal-modal-city');
    const city=dayCity[k];
    if(city){
      cityLabel.hidden=false;
      cityLabel.textContent=city;
      jump.hidden=false;
      jump.textContent='Itinerary →';
      jump.title='Jump to '+city+' in the itinerary';
      jump.onclick=()=>{modal.classList.remove('open');goToCity('itinerary',city);};
    }else{
      cityLabel.hidden=true;
      jump.hidden=true;
      jump.onclick=null;
    }
    modal.dataset.daykey=k;     // remembered so ←/→ know which day is current
    modal.scrollTop=0;          // each day opens scrolled to its top
    modal.classList.add('open');
  }
  // Sorted list of arrow-navigable day keys (only days that have events, i.e. the clickable cells),
  // published with the opener so the once-registered keydown handler always sees the latest render.
  window._calNav={keys:Object.keys(days).filter(k=>days[k].events&&days[k].events.length).sort(),open:openDay};
  // Reassign (not addEventListener) so re-renders never stack duplicate handlers; closure captures fresh `days`.
  container.onclick=e=>{const cell=e.target.closest('.cal-clickable');if(cell&&cell.dataset.daykey)openDay(cell.dataset.daykey);};
}

function initMap(){
  if(window._map){try{window._map.remove();}catch(e){} window._map=null;}
  const isMobile = window.matchMedia('(max-width:700px)').matches;
  const ESRI='https://server.arcgisonline.com/ArcGIS/rest/services/';
  // Esri raster tile sources (z/y/x order). Light Gray + Hillshade cap at z16.
  const ras=(path,extra)=>Object.assign({type:'raster',tiles:[ESRI+path+'/MapServer/tile/{z}/{y}/{x}'],tileSize:256},extra||{});
  const style={
    version:8,
    projection:{type:'globe'},                                  // <- the sphere
    glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources:{
      'sat-img':ras('World_Imagery',{attribution:'Imagery © Esri, Maxar, Earthstar Geographics'}),
      // Label-free light base (CARTO) — the Esri Light Gray base bakes in faint country/ocean
      // labels that duplicated our crisp vector ones. light_nolabels has none.
      'flat-base':{type:'raster',tiles:['https://a.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}.png','https://b.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}.png','https://c.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}.png','https://d.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}.png'],tileSize:256,maxzoom:20,attribution:'© OpenStreetMap © CARTO'},
      'terr-hill':ras('Elevation/World_Hillshade',{attribution:'Hillshade © Esri'}),
      // Vector tiles — used only for crisp, themeable place/water labels (no blur on the globe).
      'ofm':{type:'vector',url:'https://tiles.openfreemap.org/planet',attribution:'© OpenFreeMap · OpenMapTiles · OSM'},
      'routes':{type:'geojson',data:{type:'FeatureCollection',features:[]}}
    },
    layers:[
      {id:'bg',type:'background',paint:{'background-color':'#aeb7c2'}},
      {id:'l-flat-base',type:'raster',source:'flat-base',layout:{visibility:'none'}},
      {id:'l-sat-img',type:'raster',source:'sat-img',layout:{visibility:'none'}},
      {id:'l-terr-hill',type:'raster',source:'terr-hill',layout:{visibility:'none'},paint:{'raster-opacity':0.5}},  // elevation overlay, stacks on any base
      // Vector water drawn above the hillshade on the Map base → ocean colour stays constant when terrain toggles.
      {id:'water-fill',type:'fill',source:'ofm','source-layer':'water',layout:{visibility:'none'},paint:{'fill-color':'#a9c6d6'}},
      // Crisp vector labels (OpenFreeMap / OpenMapTiles schema); colours set per base by _setLabelTheme.
      {id:'lbl-water',type:'symbol',source:'ofm','source-layer':'water_name',filter:['in',['get','class'],['literal',['ocean','sea']]],layout:{'text-field':['coalesce',['get','name:en'],['get','name']],'text-font':['Noto Sans Italic'],'text-size':['interpolate',['linear'],['zoom'],3,11,6,15],'text-max-width':6},paint:{'text-color':'#5e7fa0','text-halo-color':'rgba(255,255,255,0.7)','text-halo-width':1.1}},
      {id:'lbl-country',type:'symbol',source:'ofm','source-layer':'place',maxzoom:7,filter:['==',['get','class'],'country'],layout:{'text-field':['coalesce',['get','name:en'],['get','name']],'text-font':['Noto Sans Regular'],'text-transform':'uppercase','text-letter-spacing':0.12,'text-size':['interpolate',['linear'],['zoom'],2,10,5,15],'text-max-width':6,'symbol-sort-key':['get','rank']},paint:{'text-color':'#3a3530','text-halo-color':'rgba(255,255,255,0.9)','text-halo-width':1.3}},
      {id:'lbl-city-dot',type:'circle',source:'ofm','source-layer':'place',minzoom:4,filter:['in',['get','class'],['literal',['city','town']]],paint:{'circle-radius':2,'circle-color':'#5a544c','circle-stroke-color':'rgba(255,255,255,0.85)','circle-stroke-width':1}},
      {id:'lbl-city',type:'symbol',source:'ofm','source-layer':'place',minzoom:3,filter:['in',['get','class'],['literal',['city','town']]],layout:{'text-field':['coalesce',['get','name:en'],['get','name']],'text-font':['Noto Sans Regular'],'text-size':['interpolate',['linear'],['zoom'],3,10,6,13,9,16],'text-max-width':7,'text-variable-anchor':['top','bottom','left','right'],'text-radial-offset':0.7,'text-justify':'auto','symbol-sort-key':['get','rank']},paint:{'text-color':'#3a3530','text-halo-color':'rgba(255,255,255,0.9)','text-halo-width':1.2}},
      // Gold border (casing) distinguishes the route from the thin white country borders.
      {id:'route-casing',type:'line',source:'routes',filter:['==',['get','isFlight'],0],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#c9a84c','line-width':4.5}},
      // flight: gold border AND white core dashed together (aligned) → clean gold-edged white capsules with transparent gaps.
      {id:'route-casing-f',type:'line',source:'routes',filter:['==',['get','isFlight'],1],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#c9a84c','line-width':4.5,'line-dasharray':[2.444,2.444]}},
      {id:'route-line',type:'line',source:'routes',filter:['==',['get','isFlight'],0],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#ffffff','line-width':2.2}},        // train: solid white core
      {id:'route-line-f',type:'line',source:'routes',filter:['==',['get','isFlight'],1],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#ffffff','line-width':2.2,'line-dasharray':[5,5]}}
    ]
  };
  // Where the trip is today drives the opening camera: while it's running, the usual Europe
  // framing; before it starts (and after it ends) the "you are here" dot is in Chicago, which
  // that framing crops out entirely, so open wide enough to hold home and the route at once.
  // Set on the constructor rather than in a load handler — the OpenFreeMap style occasionally
  // fails to finish loading, and the camera shouldn't depend on that.
  const here=_whereAmI();
  const cam=here.stop?{center:[-88.2,17.5],zoom:isMobile?7.2:8.4}
                     :{center:[-88.2,17.5],zoom:isMobile?7.2:8.4};
  const map=new maplibregl.Map({container:'trip-map',style,center:cam.center,zoom:cam.zoom,attributionControl:false,dragRotate:true});
  window._map=map;
  // The home framing has to hold Chicago and Rome at once, and how much longitude a given zoom
  // shows depends on the globe projection and the viewport's aspect — a value that frames well on
  // a desktop clips both ends on a phone. Let MapLibre solve it: size the container first (the
  // constructor read whatever height the element happened to have), then fit the bounds. The
  // constructor camera above stays as the fallback if this throws. Right padding clears the
  // basemap control buttons.
  if(!here.stop){
    _sizeMap();
    try{ map.fitBounds([[-89.3,16.9],[-87.6,18.2]],{padding:{top:70,right:110,bottom:50,left:30},duration:0,animate:false}); }catch(e){}
  }
  map.addControl(new maplibregl.NavigationControl({visualizePitch:true}),'top-left');
  // Attribution collapsed to just the ⓘ by default (click to expand).
  map.addControl(new maplibregl.AttributionControl({compact:true}),'bottom-right');
  map.on('load',()=>{const a=map.getContainer().querySelector('.maplibregl-ctrl-attrib');if(a){a.classList.remove('maplibregl-compact-show');a.removeAttribute('open');}});

  const stops = TRIP_STOPS.map((s,i)=>({
    name: s.name,
    country: s.countrySub || _country(s.cc).name,
    dates: stopDateRange(s),
    nights: s.nights + (s.nights===1?' night':' nights') + (s.subtitle?' · '+s.subtitle:''),
    lat: s.lat, lng: s.lng, color: _country(s.cc).color,
    num: String(i+1), transport: s.transport,
    isFlight: s.arr && s.arr.indexOf('✈')===0,
  }));
  // Trip ends at Rome on the map — the FCO airport / home flight is omitted here.

  // Nudge apart any stops sharing a coordinate (Salzburg, visited twice) so neither pin hides the
  // other. Parked on window so _updateTransitMarker can place the figure by the same numbers.
  const pinFan=_pinFanOffsets(stops);
  window._pinFan=pinFan;

  // Fallback rail corridor waypoints [lat,lng] used only when real track geometry for a leg
  // isn't available (e.g. London→Paris through the Channel Tunnel). Keyed "From→To".
  const RAIL_VIA={
    'London→Paris':[[51.1456,0.8740],[50.9513,1.8587],[50.6292,3.0573]]              // Ashford, Calais (Chunnel), Lille
  };

  // Which base map to start in.
  // Satellite is the default view for a first-time visitor; a saved choice still wins.
  const savedBase=localStorage.getItem('trip2026:base');
  const initialBase=BASE_LAYERS[savedBase]?savedBase:'satellite';
  window._baseKey=initialBase;

  // "You are here": a pulsing ring on wherever the trip is today — the current city while it's
  // running, home in Chicago before and after. Added before the city pins in DOM order (pins
  // anchor bottom, so on a trip city the ring haloes the pin's tip) but layered above them via
  // z-index (styles.css) — a dense pin cluster would otherwise bury it, and it's always meant to
  // be findable. At home there's no numbered pin to explain the dot, so it carries a label chip;
  // on a trip city it doesn't need one.
  const hereIdx=here.stop?TRIP_STOPS.indexOf(here.stop):-1;
  const hereEl=document.createElement('div');
  hereEl.className='here-marker'+(here.label?' here-labelled':'');
  hereEl.title=here.stop?`You are here — ${here.name}`:here.label;
  // .transit-vehicle starts empty/hidden — _updateTransitMarker() fills it with a mode icon and
  // flips the .is-transit class only while a leg is actually in progress (see there).
  hereEl.innerHTML='<span class="here-ring"></span><span class="transit-vehicle"></span><span class="here-guy">'+HERE_GUY_SVG+'</span>'
    +(here.label?`<span class="here-label">${here.label}</span>`:'');
  // On a trip city the numbered pin already occupies the space directly above the coordinate, so
  // shift the whole ring-and-figure unit left to stand him beside it rather than behind it — clear
  // of the whole fan where a city has two pins (_hereOffset). At home there's no pin to dodge, so
  // he stands right on the spot.
  window._hereMarker=new maplibregl.Marker({element:hereEl,anchor:'center',offset:_hereOffset(here.stop)})
    .setLngLat([here.lng,here.lat])
    .addTo(map);
  window._hereKey=here.stop?here.stop.name:'home';   // what _updateTransitMarker compares against

  // City pins are DOM markers (kept in window._mapMarkers so they can be re-themed / toggled).
  window._mapMarkers=[];
  stops.forEach((stop,i)=>{
    const popup=`<div style="font-family:'DM Sans',sans-serif;min-width:160px;">
      <div style="font-family:'Playfair Display',Georgia,serif;font-size:16px;font-weight:700;margin-bottom:3px;">${stop.name}</div>
      <div style="font-size:10px;color:#8a837a;letter-spacing:0.1em;text-transform:uppercase;margin-bottom:6px;">${stop.country}</div>
      <div style="font-size:12px;color:#3a3530;margin-bottom:2px;">${stop.dates}</div>
      <div style="font-size:11px;color:#8a837a;margin-bottom:${stop.transport?'8px':'0'};">${stop.nights}</div>
      ${i===hereIdx?`<div style="font-size:11px;color:#b85c38;font-weight:500;margin-top:6px;">● You are here · Day ${_tripDayNum(here.today)}</div>`:''}
      ${stop.transport?`<div style="font-size:11px;color:#c9a84c;font-weight:500;padding-top:6px;border-top:1px solid #d4cfc6;">${stop.transport}</div>`:''}
      ${navRow(stop.name)}
    </div>`;
    const el=document.createElement('div');
    el.className='trip-pin';
    el.style.cursor='pointer';
    el.innerHTML=pinSvg(stop, initialBase==="satellite");
    el.style.filter=pinFilter(stop, initialBase==="satellite");
    const marker=new maplibregl.Marker({element:el,anchor:'bottom',offset:[pinFan[i].dx,0]})
      .setLngLat([stop.lng,stop.lat])
      .setPopup(new maplibregl.Popup({offset:42,maxWidth:'250px'}).setHTML(popup))
      .addTo(map);
    window._mapMarkers.push({marker,el,stop});
  });

  // OpenFreeMap is a free, no-SLA public host; its vector-tile / glyph (font) requests
  // occasionally fail or get rate-limited. When a *glyph* fetch fails MapLibre poisons that
  // font's cache and silently stops drawing every label that uses it — so the city/country
  // text vanishes while the pins (DOM markers, independent of that host) stay. The only
  // reliable cure is a fresh style, so we watch for openfreemap errors and rebuild the map,
  // preserving the current camera and capping retries so a sustained outage can't loop.
  map.on('error',e=>{
    const url=(e&&e.error&&e.error.url)||'';
    const isOfm=/openfreemap\.org/.test(url)||(e&&e.sourceId==='ofm');
    if(!isOfm)return;
    const now=Date.now();
    if(now-(window._ofmLastRetry||0)>20000)window._ofmRetries=0;   // reset budget for spread-out blips
    if((window._ofmRetries||0)>=3||window._ofmRetryTimer)return;
    window._ofmRetryTimer=setTimeout(()=>{
      window._ofmRetryTimer=null;
      window._ofmRetries=(window._ofmRetries||0)+1;
      window._ofmLastRetry=Date.now();
      try{window._mapReinitView={c:map.getCenter(),z:map.getZoom(),b:map.getBearing(),p:map.getPitch()};}catch(_){}
      initMap();
    },2500);   // debounce: let a burst of failures settle into one rebuild
  });

  map.on('load',()=>{
    // Restore the camera after an error-triggered rebuild so the retry is invisible to the user.
    if(window._mapReinitView){const v=window._mapReinitView;window._mapReinitView=null;try{map.jumpTo({center:v.c,zoom:v.z,bearing:v.b,pitch:v.p});}catch(_){}}
    _setBase(initialBase);
    updateBaseMapBtn();
    // Real per-leg track geometry from config-files/rail-routes.json (baked from the OSM rail network);
    // flights + any missing legs fall back to direct/corridor lines.
    fetch('./config-files/rail-routes.json?v='+Date.now()).then(r=>r.ok?r.json():null).then(geo=>{
      const fc=_routeFeatureCollection(stops, geo, RAIL_VIA);
      // Kept (not just handed to the map source) so _updateTransitMarker can ride the exact same
      // line that's drawn on screen for the current leg — real rail curve or fallback alike —
      // without re-deriving which one applies. Index i-1 is the line arriving at TRIP_STOPS[i].
      window._routeFC=fc;
      const src=map.getSource('routes');
      if(src) src.setData(fc);
      // Correct the marker immediately rather than waiting for the next minute-tick — this data
      // is what _updateTransitMarker needs to place it mid-route, and startMapClock() may already
      // have ticked once before this fetch resolved (or before this map even existed, on a page
      // load that starts on a non-Map tab).
      _updateTransitMarker();
    }).catch(()=>{});
    applyMapTheme(_currentBase()==="satellite");
    // Restore independent pin / route visibility + the terrain overlay.
    _setPinsVisible(localStorage.getItem('trip2026:pins')!=='hidden');
    _setRouteVisible(localStorage.getItem('trip2026:route')!=='hidden');
    _setTerrain(localStorage.getItem('trip2026:terr2')==='on');   // off by default; a saved choice still wins
    updateOverlayBtns();
    updateTerrainBtn();
    _sizeMap();
  });

  // Fill the viewport precisely (more reliable than a CSS calc against variable header heights).
  _sizeMap();
}

function exportTripCSV(){
  const esc=v=>{const s=String(v==null?'':v);return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;};
  const isoAdd=(iso,d)=>{const [y,m,day]=iso.split('-').map(Number);const dt=new Date(y,m-1,day);dt.setDate(dt.getDate()+d);return dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0')+'-'+String(dt.getDate()).padStart(2,'0');};
  const stripEmoji=s=>String(s||'').replace(/<[^>]*>/g,'').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu,'').trim();
  const rows=[['#','City','Country','Arrive','Depart','Nights','Transport in','Highlights','Special highlights']];
  TRIP_STOPS.forEach((s,i)=>{
    rows.push([i+1,s.name,(COUNTRIES[s.cc]||{}).name||s.cc,s.start,isoAdd(s.start,s.nights),s.nights,stripEmoji(s.transport||s.arr),(s.highlights||[]).join('; '),(s.specialHighlights||[]).join('; ')]);
  });
  rows.push([TRIP_STOPS.length+1,TRIP_END.name,(COUNTRIES[TRIP_END.cc]||{}).name||TRIP_END.cc,TRIP_END.date,TRIP_END.date,0,stripEmoji(TRIP_END.transport||TRIP_END.label),'','']);
  const csv=rows.map(r=>r.map(esc).join(',')).join('\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download='europe-trip-2026.csv';a.click();
  URL.revokeObjectURL(url);
}
function _collapseKey(scope,label){return 'trip2026:collapsed:'+scope+':'+label.replace(/\s+/g,'_');}
function _toggleSection(headEl,bodyEls,chevEl,force,storageKey){
  const open=force===undefined?headEl.getAttribute('aria-expanded')==='true':!force;
  headEl.setAttribute('aria-expanded',!open);
  bodyEls.forEach(s=>s.style.display=open?'none':'');
  if(chevEl)chevEl.style.transform=open?'rotate(-90deg)':'';
  if(storageKey){if(open)localStorage.setItem(storageKey,'1');else localStorage.removeItem(storageKey);}
  if(typeof window._sizeTabSpacer==='function')window._sizeTabSpacer();  // last-block height changed → re-fit the tail room
}
function initRegionToggles(){
  ['booking','stays','food'].forEach(panel=>{
    document.querySelectorAll('#'+panel+'-panel .region').forEach(region=>{
      const head=region.querySelector('.region-head');
      if(!head)return;
      const title=head.querySelector('.region-title');
      const label=title?title.textContent.trim().split(/\s+/).slice(0,4).join(' '):'';
      const key=_collapseKey('region:'+panel,label);
      head.style.cursor='pointer';
      head.setAttribute('role','button');
      head.setAttribute('aria-expanded','true');
      const chev=document.createElement('span');
      chev.className='region-chev';
      chev.textContent='▾';
      chev.style.cssText='margin-left:auto;font-size:14px;color:var(--muted);transition:transform 0.2s;flex-shrink:0;';
      head.appendChild(chev);
      const body=[];
      let el=head.nextElementSibling;
      while(el){body.push(el);el=el.nextElementSibling;}
      region._body=body;region._head=head;region._chev=chev;region._key=key;
      head.addEventListener('click',()=>_toggleSection(head,body,chev,undefined,key));
      // Restore collapsed state
      if(localStorage.getItem(key)==='1')_toggleSection(head,body,chev,false,key);
    });
  });
}
function setRegionsState(panelId,expanded){
  document.querySelectorAll('#'+panelId+'-panel .region').forEach(region=>{
    if(region._head)_toggleSection(region._head,region._body,region._chev,expanded,region._key);
  });
  if(!expanded)window.scrollTo({top:0,behavior:'smooth'});  // collapse all → jump back to the top
}

function initActToggles(){
  document.querySelectorAll('#itinerary-panel .act-header').forEach((h,i)=>{
    const titleEl=h.querySelector('.act-title');
    const label=titleEl?titleEl.textContent.trim():'act-'+i;
    const key=_collapseKey('act',label);
    h.style.cursor='pointer';
    h.setAttribute('role','button');
    h.setAttribute('aria-expanded','true');
    // Collect sibling .stop elements that belong to this act (until next .act-header)
    const stops=[];
    let el=h.nextElementSibling;
    while(el && !el.classList.contains('act-header')){
      if(el.classList.contains('stop'))stops.push(el);
      el=el.nextElementSibling;
    }
    h._stops=stops;
    // Chevron indicator
    const chev=document.createElement('span');
    chev.className='act-chev';
    chev.textContent='▾';
    chev.style.cssText='margin-left:auto;font-size:14px;color:var(--muted);transition:transform 0.2s;';
    h.appendChild(chev);
    h._chev=chev;h._key=key;
    h.addEventListener('click',()=>_toggleSection(h,stops,chev,undefined,key));
    if(localStorage.getItem(key)==='1')_toggleSection(h,stops,chev,false,key);
  });
}
function setActsState(expanded){
  document.querySelectorAll('#itinerary-panel .act-header').forEach(h=>{
    if(h._stops)_toggleSection(h,h._stops,h._chev,expanded,h._key);
  });
  if(!expanded)window.scrollTo({top:0,behavior:'smooth'});  // collapse all → jump back to the top
}

// ===== LOAD config (config-files/main-config.json + config-files/*.json) =====
// Fetches stops, labels and stats. Works on GitHub Pages and locally.
// Add new keys to main-config.json (or a stop file) freely — no code changes needed.
// ===== RENDERERS =====
// All three content tabs are generated from the config — no hardcoded HTML.
// Dates and night counts are computed from stops, so editing a stop updates every tab.

let _cfg = null; // holds the loaded config so re-renders can happen without re-fetching

function toRoman(n){return['I','II','III','IV','V','VI','VII','VIII','IX','X'][n-1]||String(n);}
function _verdictCls(v){return{yes:'v-yes','no-brainer':'v-yes',maybe:'v-maybe',skip:'v-skip'}[v]||'v-maybe';}

// Date helpers
function _fmtMDfromIso(iso){return _fmtMD(_fmtIso(iso));}
function _stopEndIso(s){return _addDays(s.start, s.nights);}
function _fmtDOW(iso){return _fmtIso(iso).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'});}
// Display an optional 24-hour activity time. Strips a leading-zero hour ("09:00" -> "9:00"); passes through anything non-HH:MM as typed.
function _fmtTime(v){const s=String(v==null?'':v).trim();const m=s.match(/^(\d{1,2}):(\d{2})$/);return m?String(Number(m[1]))+':'+m[2]:s;}
// Sort plan activities by time within a day; untimed entries fall to the end ('~' > digits and ':').
function _byTime(a,b){const ta=a&&a.time?a.time:'~',tb=b&&b.time?b.time:'~';return ta<tb?-1:ta>tb?1:0;}
// Parse a travel-leg "when" value into pieces the calendar can use. The field is free-form and
// messy in practice — single ranges ("10:06-11:36"), multi-segment journeys with HTML separators
// ("9:11-10:22 <p><p>10:34-12:15"), typos ("14:35-15.55"), or non-times ("Anytime", "60 days out").
// Strategy: pull every HH:MM (or HH.MM) token; if any exist, the journey window is first→last
// (collapsing connections); otherwise treat the text as a non-time label.
// Returns {dep, window, label}: dep = first departure (chip prefix + sorting); window = each segment's
// range joined ("7:37–8:34 · 8:51–12:29") so connections stay visible; label = non-time text ("Anytime")
// when no segment has a parseable time. Segments are split on the <p> runs used in the source data.
function _legTimes(when){
  const segs=String(when==null?'':when).split(/(?:<[^>]*>|\n)+/).map(x=>x.trim()).filter(Boolean);
  const parts=[]; let dep='', foundTime=false;
  segs.forEach(seg=>{
    const toks=seg.match(/\d{1,2}[:.]\d{2}/g);
    if(toks&&toks.length){
      foundTime=true;
      const a=_fmtTime(toks[0].replace('.',':')), b=_fmtTime(toks[toks.length-1].replace('.',':'));
      if(!dep)dep=toks[0].replace('.',':');
      parts.push((toks.length>1&&a!==b)?a+'–'+b:a);
    }else{
      parts.push(seg); // non-time text (e.g. "Anytime") kept inline so the segment isn't lost
    }
  });
  if(!foundTime)return{dep:'',window:'',label:parts.join(' · ')};
  return{dep:dep,window:parts.join(' · '),label:''};
}

// Auto-compute date range + nights for a group of stops (act, train region, stays region)
function _groupCtx(stops){
  if(!stops||!stops.length)return{dateRange:'',nights:'',totalNights:0};
  const first=stops[0], last=stops[stops.length-1];
  const totalNights=stops.reduce((sum,s)=>sum+(s.nights||0),0);
  return{
    dateRange: _fmtMDfromIso(first.start)+' – '+_fmtMDfromIso(_stopEndIso(last)),
    nights:    totalNights+' nights',
    totalNights,
  };
}

// Trip-wide context for placeholders in footer, calendar header, timeline strings
function _tripCtx(){
  if(!TRIP_STOPS.length)return{};
  const first=TRIP_STOPS[0], last=TRIP_STOPS[TRIP_STOPS.length-1];
  return{
    tripStart:   _fmtMDfromIso(first.start),
    tripEnd:     _fmtMDfromIso(_stopEndIso(last)),
    totalNights: TRIP_STOPS.reduce((sum,s)=>sum+(s.nights||0),0),
    // Return segments of a split base city are the same place — don't count them as extra cities.
    totalStops:  TRIP_STOPS.filter(s=>!s.segment).length,
  };
}

// Resolve {placeholders} in any string.
// Supports:  {date:CityName}  — that city's arrival date ("Sep 25")
//            {dateRange}, {nights}, {tripStart}, {tripEnd}, {totalNights}, {totalStops}
function _resolve(str, ctx){
  if(str==null)return '';
  ctx=ctx||{};
  return String(str)
    .replace(/\{date:([^}]+)\}/g,(_,name)=>{
      const s=TRIP_STOPS.find(t=>t.name===name.trim());
      return s?_fmtMDfromIso(s.start):name;
    })
    .replace(/\{(\w+)\}/g,(m,k)=>ctx[k]!=null?ctx[k]:m);
}

// Stops belonging to a given act / trainRegion / staysRegion (by index)
function _stopsForGroup(cfg, key, idx){
  return (cfg.stops||[])
    .map((cs,i)=>({cs, ts:TRIP_STOPS[i]}))
    .filter(({cs})=>((cs[key]!=null?cs[key]:0)===idx))
    .map(({ts})=>ts)
    .filter(Boolean);
}

function renderAll(cfg){
  if(!cfg)return;
  renderItinerary(cfg);
  renderTrains(cfg);
  renderStays(cfg);
  renderFood(cfg);
}

// Maps each localized venue type to a category (drives group order + color accent).
// Picks are shown under a small fixed set of group headers (in this order); the
// specific localized venue (Bouchon, Heuriger, Bacaro…) rides along as a muted
// parenthetical on each name instead of fragmenting into its own header.
const FOOD_GROUPS=[
  {key:'eat',     label:'Restaurants'},
  {key:'casual',  label:'Casual & Street'},
  {key:'beer',    label:'Beer'},
  {key:'cocktail',label:'Cocktails & Bars'},
  {key:'wine',    label:'Wine'},
  {key:'coffee',  label:'Coffee'},
  {key:'sweet',   label:'Sweets'},
];
const FOOD_VENUE_GROUP={
  // sit-down meals
  'Restaurant':'eat','Bistro':'eat','Bouchon':'eat','Bouchon Lyonnais':'eat','Trattoria':'eat','Osteria':'eat','Gasthaus':'eat','Gasthof':'eat','Brasserie':'eat','Gastropub':'eat','Wirtshaus':'eat','Beisl':'eat','Restaurace':'eat','Eetcafé':'eat','Néo-bistrot':'eat','Salumeria/Restaurant':'eat','Castle Restaurant':'eat','Historic tavern':'eat','Student tavern':'eat',
  // markets / street food / casual lunch
  'Food Hall':'casual','Market':'casual','Markt':'casual','Markthalle':'casual','Marché':'casual','Mercato':'casual','Paninoteca':'casual','Friggitoria':'casual','Pizzeria al Taglio':'casual','Imbiss':'casual','Snackbar':'casual','Frietkraam':'casual','Würstelstand':'casual','Traiteur':'casual','Lunchcafé':'casual','Deli / covered market':'casual',
  // beer halls / gardens / pubs
  'Biergarten':'beer','Brauhaus':'beer','Bräustüberl':'beer','Bierkeller':'beer','Brouwerij':'beer','Pivnice':'beer','Pub':'beer','Beer café':'beer',
  // cocktails / bars
  'Cocktail Bar':'cocktail','Speakeasy':'cocktail','Bar':'cocktail','Bruin Café':'cocktail',
  // wine bars / wine institutions
  'Bar à Vin':'wine','Cave à Vin':'wine','Enoteca':'wine','Bacaro':'wine','Weinstube':'wine','Weingut':'wine','Heuriger':'wine','Natural Wine Bar':'wine','Wine Bar':'wine','Siena rooftop':'wine',
  // coffee
  'Café':'coffee','Kaffeehaus':'coffee','Kavárna':'coffee','Koffiebar':'coffee','Caffè':'coffee','Coffee':'coffee','Specialty Coffee':'coffee',
  // sweets / bakeries
  'Konditorei':'sweet','Cukrárna':'sweet','Pâtisserie':'sweet','Pasticceria':'sweet','Gelateria':'sweet','Boulangerie':'sweet','Chocolatier':'sweet','Wafels':'sweet','Tea Room':'sweet',
};
// Venue terms generic enough that a "(…)" tag would just echo the group header.
const FOOD_GENERIC_VENUE=new Set(['Restaurant','Bar','Cocktail Bar','Wine Bar','Café','Coffee','Specialty Coffee','Caffè','Market','Food Hall']);

function renderFood(cfg){
  const el=document.getElementById('food-cards');
  if(!el)return;
  const regions=cfg.staysRegions||[];
  let html='', lastR=-1;
  (cfg.stops||[]).forEach(cs=>{
    const f=cs.food;if(!f)return;
    const picks=(f.picks||[]).filter(p=>p&&p.name);
    if(!picks.length&&!f.note)return;
    const r=cs.staysRegion!=null?cs.staysRegion:0;
    if(r!==lastR){
      if(lastR>=0)html+=`</div>`;
      const sr=regions[r]||{};
      const ctx=_groupCtx(_stopsForGroup(cfg,'staysRegion',r));
      const meta = sr.meta ? _resolve(sr.meta, ctx)
                 : [ctx.dateRange, ctx.nights, sr.tagline].filter(Boolean).join(' · ');
      html+=`<div class="region"><div class="region-head"><span class="region-num">${toRoman(r+1)}</span><div class="region-info"><div class="region-title">${sr.title||''}</div><div class="region-meta">${meta}</div></div></div>`;
      lastR=r;
    }
    const ts=TRIP_STOPS.find(t=>t.name===cs.name)||{nights:cs.nights,start:cs.start,name:cs.name};
    const sv=_stayView(ts);   // whole-stay span/nights (a split base city keeps it on segment 1)
    const headMeta = stopDateRange(sv) + ' · ' + sv.nights + (sv.nights===1?' night':' nights');
    // Group picks under the fixed FOOD_GROUPS headers; localized venue rides on the name.
    const groupKey=p=>FOOD_VENUE_GROUP[p.venue]||'eat';
    const groups={};
    picks.forEach(p=>{const k=groupKey(p);(groups[k]||(groups[k]=[])).push(p);});
    const renderPick=p=>{
      const primaryUrl=(p.links&&p.links[0]&&p.links[0].url)||'';
      // Show the localized venue as a tag, unless it's generic or the name already says it.
      const dupVenue=p.venue&&p.name.toLowerCase().includes(p.venue.toLowerCase());
      const venueTag=(p.venue&&!FOOD_GENERIC_VENUE.has(p.venue)&&!dupVenue)?` <span class="fitem-venue">(${p.venue})</span>`:'';
      const nameHtml=(primaryUrl?`<a class="meal-name-link" href="${primaryUrl}" target="_blank" rel="noopener"><strong>${p.name}</strong></a>`:`<strong>${p.name}</strong>`)+venueTag;
      const pin=p.address?`<a class="fitem-pin" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.address)}" target="_blank" rel="noopener" title="${p.address}">📍</a>`:'';
      // Reservation signal: 'booked' = confirmed reservation, 'book' = reserve ahead, 'walkin' = no bookings, queue.
      const reserveFlag=p.reserve==='booked'?'<span class="meal-flag flag-booked">✓ Booked</span>'
                       :p.reserve==='book'?'<span class="meal-flag flag-book">Reserve ahead</span>'
                       :p.reserve==='walkin'?'<span class="meal-flag flag-walkin">Walk-in · queue</span>':'';
      // p.price stays in config but isn't shown — the site is shared, so prices are kept off it.
      const orderLine=p.order?`<div class="fitem-order">${p.order}</div>`:'';
      const descLine=p.desc?`<div class="fitem-desc">${p.desc}</div>`:'';
      return `<div class="fitem"><div class="fitem-top"><span class="fitem-name">${nameHtml}${pin}</span><span class="fitem-meta">${reserveFlag}</span></div>${orderLine}${descLine}</div>`;
    };
    const mealsHtml=FOOD_GROUPS.filter(g=>groups[g.key]).map(g=>`<div class="fgroup"><div class="fgroup-label cat-${g.key}">${g.label}</div>${groups[g.key].map(renderPick).join('')}</div>`).join('');
    const foodCountry=((COUNTRIES[cs.country]||{}).name)||'';
    const foodNights=sv.nights+(sv.nights===1?' night':' nights');
    html+=`<div class="food-city" data-city="${cs.name}"><div class="food-city-head"><span class="food-city-name">${cs.name}</span>${foodCountry?`<span class="food-city-country">${foodCountry}</span>`:''}${navRow(cs.name,{cls:'city-nav',current:'food'})}</div><div class="food-city-dates">${stopDateRange(sv)}<span class="food-city-nights">${foodNights}</span></div>${f.intro?`<div class="food-intro">${_resolve(f.intro,_tripCtx())}</div>`:''}${mealsHtml}${f.note?`<div class="food-note">${_resolve(f.note,_tripCtx())}</div>`:''}</div>`;
  });
  if(lastR>=0)html+=`</div>`;
  html+=renderBookingGuide(cfg.foodBookingGuide);
  el.innerHTML=html||'<p style="font-size:13px;color:var(--muted);font-style:italic;text-align:center;padding:40px 20px;">No food picks yet. Add a "food" block to a stop file in config-files/ — see config-files/1_amsterdam.json for the template.</p>';
}

// Restaurant Booking Guide — pinned at the bottom of the Food tab. Tiers of
// {when, items:[{name, city, action}]}; action is optional (some entries just
// list a city's restaurants under the tier's timing header).
function renderBookingGuide(g){
  if(!g||!Array.isArray(g.tiers)||!g.tiers.length)return '';
  const ctx=_tripCtx();
  const tiers=g.tiers.map(t=>{
    const items=(t.items||[]).map(it=>{
      const city=it.city?`<span class="fbg-city">${it.city}</span>`:'';
      const action=it.action?`<div class="fbg-action">${_resolve(it.action,ctx)}</div>`:'';
      return `<div class="fbg-item"><div class="fbg-item-head"><span class="fbg-name">${it.name}</span>${city}</div>${action}</div>`;
    }).join('');
    return `<div class="fbg-tier"><div class="fbg-when">${t.when||''}</div><div class="fbg-items">${items}</div></div>`;
  }).join('');
  const intro=g.intro?`<div class="fbg-intro">${_resolve(g.intro,ctx)}</div>`:'';
  const footer=g.footer?`<div class="fbg-footer">${_resolve(g.footer,ctx)}</div>`:'';
  return `<div class="food-booking-guide"><div class="fbg-title">${g.title||'Restaurant Booking Guide'}</div>${intro}${tiers}${footer}</div>`;
}

// ===== Decorative per-stop panel: country flag + city nameplate =====
// Inline SVG flags (zero network requests). Renders to the right of the photo slideshow on
// desktop — see .stop-media / .stop-flag in styles.css. Defined once, reused across stops.
const FLAGS = {
  bz:'<svg viewBox="0 0 3 2"><rect width="3" height="2" fill="#003F87"/><rect width="3" height="0.25" fill="#CE1126"/><rect y="1.75" width="3" height="0.25" fill="#CE1126"/><circle cx="1.5" cy="1" r="0.62" fill="#fff"/></svg>',
  nl:'<svg viewBox="0 0 3 2"><rect width="3" height="2" fill="#fff"/><rect width="3" height="0.6667" fill="#AE1C28"/><rect y="1.3333" width="3" height="0.6667" fill="#21468B"/></svg>',
  be:'<svg viewBox="0 0 3 2"><rect width="1" height="2" fill="#000"/><rect x="1" width="1" height="2" fill="#FDDA24"/><rect x="2" width="1" height="2" fill="#EF3340"/></svg>',
  de:'<svg viewBox="0 0 3 2"><rect width="3" height="0.6667" fill="#000"/><rect y="0.6667" width="3" height="0.6667" fill="#DD0000"/><rect y="1.3333" width="3" height="0.6667" fill="#FFCE00"/></svg>',
  at:'<svg viewBox="0 0 3 2"><rect width="3" height="2" fill="#ED2939"/><rect y="0.6667" width="3" height="0.6667" fill="#fff"/></svg>',
  cz:'<svg viewBox="0 0 3 2"><rect width="3" height="1" fill="#fff"/><rect y="1" width="3" height="1" fill="#D7141A"/><path d="M0 0 1.5 1 0 2Z" fill="#11457E"/></svg>',
  uk:'<svg viewBox="0 0 60 40"><rect width="60" height="40" fill="#012169"/><path d="M0 0 60 40M60 0 0 40" stroke="#fff" stroke-width="9"/><path d="M0 0 60 40M60 0 0 40" stroke="#C8102E" stroke-width="4"/><path d="M30 0V40M0 20H60" stroke="#fff" stroke-width="12"/><path d="M30 0V40M0 20H60" stroke="#C8102E" stroke-width="6"/></svg>',
  fr:'<svg viewBox="0 0 3 2"><rect width="3" height="2" fill="#fff"/><rect width="1" height="2" fill="#002395"/><rect x="2" width="1" height="2" fill="#ED2939"/></svg>',
  it:'<svg viewBox="0 0 3 2"><rect width="3" height="2" fill="#fff"/><rect width="1" height="2" fill="#009246"/><rect x="2" width="1" height="2" fill="#CE2B37"/></svg>',
};
// Compact uppercase date range for the passport stamp, e.g. "SEP 20–25" or "AUG 29 – SEP 1".
// Mirrors stopDateRange's end-date logic (start + nights, or an explicit endDate for split stays).
const _STAMP_MON = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
function _stampDates(s){
  const start = _fmtIso(s.start);
  const end = s.endDate ? _fmtIso(s.endDate) : (()=>{const e=new Date(start);e.setDate(start.getDate()+s.nights);return e;})();
  if (start.getTime()===end.getTime()) return `${_STAMP_MON[start.getMonth()]} ${start.getDate()}`;  // day trip (0 nights)
  return start.getMonth()===end.getMonth()
    ? `${_STAMP_MON[start.getMonth()]} ${start.getDate()}–${end.getDate()}`
    : `${_STAMP_MON[start.getMonth()]} ${start.getDate()} – ${_STAMP_MON[end.getMonth()]} ${end.getDate()}`;
}
// Build the decorative panel beside the slideshow: framed country flag above a rotated passport
// stamp (city name arched over the date range, drawn in the country's accent color). Returns ''
// when the country code has no flag (never for real stops).
function _flagPanelHtml(s){
  const flag = FLAGS[s.cc]; if(!flag) return '';
  const col = (COUNTRIES[s.cc]||{}).color || '#888';
  const id = String(s.name).toLowerCase().replace(/[^a-z]/g,'');
  const stamp = `<svg class="flag-stamp" viewBox="0 0 80 80" aria-hidden="true">`
    + `<defs><path id="stamp-${id}" d="M18 40a22 22 0 0 1 44 0"/></defs>`
    + `<g transform="rotate(-7 40 40)">`
    + `<circle cx="40" cy="40" r="31" fill="none" stroke="${col}" stroke-width="2"/>`
    + `<circle cx="40" cy="40" r="26" fill="none" stroke="${col}" stroke-width="0.7" stroke-dasharray="1.5 2.2"/>`
    + `<text font-family="Arial,sans-serif" font-size="8.5" font-weight="700" letter-spacing="1.4" fill="${col}"><textPath href="#stamp-${id}" startOffset="50%" text-anchor="middle">${String(s.name).toUpperCase()}</textPath></text>`
    + `<path d="M40 33.5l1.7 3.5 3.9.6-2.8 2.7.7 3.9-3.5-1.8-3.5 1.8.7-3.9-2.8-2.7 3.9-.6z" fill="${col}"/>`
    + `<text x="40" y="55" text-anchor="middle" font-family="Arial,sans-serif" font-size="7" font-weight="600" letter-spacing="1" fill="${col}">${_stampDates(s)}</text>`
    + `</g></svg>`;
  return `<aside class="stop-flag" aria-hidden="true"><div class="flag-frame">${flag}</div>${stamp}</aside>`;
}

// Build the photo slideshow markup for a stop. Slides are stacked and cross-faded
// via CSS (.is-active); arrows + dots are wired up by _initSlideshows after render.
function _slideshowHtml(photos, city){
  const slides=photos.map((f,i)=>`<img class="ss-slide${i===0?' is-active':''}" src="photos/${f}" alt="${city} photo ${i+1}" loading="lazy" draggable="false">`).join('');
  if(photos.length<2){
    return `<div class="stop-slideshow stop-slideshow--single"><div class="ss-track">${slides}</div></div>`;
  }
  const dots=photos.map((_,i)=>`<button class="ss-dot${i===0?' is-active':''}" type="button" data-i="${i}" aria-label="Go to photo ${i+1}"></button>`).join('');
  return `<div class="stop-slideshow" data-autoplay="1">`
    + `<div class="ss-track">${slides}</div>`
    + `<button class="ss-nav ss-prev" type="button" aria-label="Previous photo">‹</button>`
    + `<button class="ss-nav ss-next" type="button" aria-label="Next photo">›</button>`
    + `<div class="ss-dots">${dots}</div>`
    + `</div>`;
}

// Activate every slideshow under root: 6s auto-advance, pause on hover, arrows + dots.
// Idempotent — already-initialized slideshows are skipped so re-renders don't stack timers.
function _initSlideshows(root){
  (root||document).querySelectorAll('.stop-slideshow[data-autoplay]').forEach(ss=>{
    if(ss.dataset.ssInit)return; ss.dataset.ssInit='1';
    const slides=[...ss.querySelectorAll('.ss-slide')];
    const dots=[...ss.querySelectorAll('.ss-dot')];
    if(slides.length<2)return;
    let idx=0, timer=null;
    const show=i=>{
      idx=(i+slides.length)%slides.length;
      slides.forEach((s,j)=>s.classList.toggle('is-active',j===idx));
      dots.forEach((d,j)=>d.classList.toggle('is-active',j===idx));
    };
    const start=()=>{ stop(); timer=setInterval(()=>show(idx+1),6000); };
    const stop=()=>{ if(timer){clearInterval(timer);timer=null;} };
    ss.querySelector('.ss-next').addEventListener('click',()=>{show(idx+1);start();});
    ss.querySelector('.ss-prev').addEventListener('click',()=>{show(idx-1);start();});
    dots.forEach((d,j)=>d.addEventListener('click',()=>{show(j);start();}));
    ss.addEventListener('mouseenter',stop);
    ss.addEventListener('mouseleave',start);
    // Touch swipe (mobile): pause auto-advance while a finger is down, then on
    // release switch slides only for a clear horizontal swipe so vertical page
    // scrolling is never hijacked. Listeners stay passive to keep scrolling smooth.
    let tx=0, ty=0, swiping=false;
    ss.addEventListener('touchstart',e=>{
      const t=e.touches[0]; tx=t.clientX; ty=t.clientY; swiping=true; stop();
    },{passive:true});
    ss.addEventListener('touchend',e=>{
      if(!swiping)return; swiping=false;
      const t=e.changedTouches[0], dx=t.clientX-tx, dy=t.clientY-ty;
      if(Math.abs(dx)>40 && Math.abs(dx)>Math.abs(dy)) show(idx+(dx<0?1:-1));
      start();
    },{passive:true});
    ss.addEventListener('touchcancel',()=>{ swiping=false; start(); },{passive:true});
    start();
  });
}

function renderItinerary(cfg){
  const el=document.getElementById('itinerary-stops');
  if(!el)return;
  const acts=cfg.acts||[], notes=cfg.notes||{};
  let html='', lastAct=-1;
  let planActCount=0, planDayCount=0;
  TRIP_STOPS.forEach((s,i)=>{
    const cs=(cfg.stops||[])[i]||{};
    const ai=cs.act!=null?cs.act:0;
    if(ai!==lastAct){
      const a=acts[ai]||{};
      const ctx=_groupCtx(_stopsForGroup(cfg,'act',ai));
      // Subtitle: if provided, resolve placeholders. Otherwise auto-build "{dateRange} · {tagline} · {nights}".
      const sub = a.subtitle ? _resolve(a.subtitle, ctx)
                : [ctx.dateRange, a.tagline, ctx.nights].filter(Boolean).join(' · ');
      html+=`<div class="act-header"><div class="act-num">${a.num||toRoman(ai+1)}</div><div class="act-info"><div class="act-title">${a.title||''}</div><div class="act-sub">${sub}</div></div></div>`;
      lastAct=ai;
    }
    // Use transport text as-is — the leading emoji (🚆 / 🚄 / ✈) IS the visual indicator.
    // Old code stripped them with a non-unicode regex that left broken half-surrogates,
    // which Safari rendered as boxes.
    const tr=s.transport||null;
    const w=cs.weather;
    // Weather bar: temps, condition, sunrise/sunset, then the local language shares.
    const lang=_languageText(cs.language);
    const wxParts=[
      w?w.tempRange:'',
      w&&w.type?`${_weatherIcon(w.type)} ${w.type}`:'',
      w&&w.sunrise?`${ICON_SUNRISE} ${w.sunrise}`:'',
      w&&w.sunset?`${ICON_SUNSET} ${w.sunset}`:'',
      lang?`<span class="stop-lang" title="Share of city residents — first-language speakers of the local language, then those able to hold a conversation in each other language. City-level estimates based on Eurobarometer 540 (2023) national data.">${ICON_LANG} ${lang}</span>`:'',
    ].filter(Boolean);
    const wx=wxParts.length?`<div class="stop-weather">${wxParts.join(' · ')}</div>`:'';
    // Photo slideshow: sits between the weather bar and the description. Auto-advances
    // (handled by _initSlideshows after render); also clickable arrows + dots. Files live
    // in photos/ — see README for the naming convention.
    const photos=(Array.isArray(cs.photos)?cs.photos:[]).filter(Boolean);
    const slideshow=photos.length?_slideshowHtml(photos,s.name):'';
    // Wrap the photo + decorative flag/landmark panel in a row (flexed side-by-side on desktop,
    // stacked/panel-hidden on mobile). Only when the stop actually has a photo.
    const media=slideshow?`<div class="stop-media">${slideshow}${_flagPanelHtml(s)}</div>`:'';
    const tags=(cs.highlights||[]).map(h=>`<span class="tag">${h}</span>`).join('')
             +(cs.specialHighlights||[]).map(h=>`<span class="tag special">${h}</span>`).join('')
             +(cs.souvenirs||[]).map(h=>`<span class="tag souvenir">${h}</span>`).join('');
    const _considerBlock=c=>`<div class="stop-consider"><span class="consider-label">${c.label||'Consider'}</span><span class="consider-title">${c.title||''}</span>${c.verdict||c.verdictText?`<span class="consider-verdict ${_verdictCls(c.verdict)}">${c.verdictText||c.verdict}</span>`:''}${c.text?`<p>${_resolve(c.text,_tripCtx())}</p>`:''}</div>`;
    const consider=[cs.consider,...Object.keys(cs).filter(k=>/^consider\d+$/.test(k)).sort((a,b)=>(+a.slice(8))-(+b.slice(8))).map(k=>cs[k])].filter(Boolean).map(_considerBlock).join('');
    // Transport-apps guidance: which router app to use and how you pay locally, plus rail apps.
    // 'flag' (prep/easy) surfaces a colored badge — Paris needs advance setup, London needs nothing.
    const ta=cs.transportApps;
    const taBlock=ta?`<div class="stop-transport-apps"><span class="ta-label">Transport apps</span>${ta.flag?`<span class="ta-flag ta-${ta.flag}">${ta.flagText||ta.flag}</span>`:''}${ta.local?`<p><span class="ta-key">Local:</span> ${_resolve(ta.local,_tripCtx())}</p>`:''}${ta.rail?`<p><span class="ta-key">Rail:</span> ${_resolve(ta.rail,_tripCtx())}</p>`:''}</div>`:'';
    const callout=cs.callout?`<div class="stop-callout">${_resolve(cs.callout,_tripCtx())}</div>`:'';
    const guides=(cs.guides||[]).map(g=>`<a href="${g.url}" target="_blank" rel="noopener">${g.label}</a>`).join('');
    // Day-by-day plan: group named entries by date, sum costs into the rollup below.
    const planEntries=(cs.plan||[]).filter(p=>p&&p.date&&p.name&&String(p.name).trim());
    let planHtml='';
    if(planEntries.length){
      const groups=[], gi={};
      planEntries.forEach(p=>{
        if(gi[p.date]==null){gi[p.date]=groups.length;groups.push({date:p.date,items:[]});}
        groups[gi[p.date]].items.push(p);
      });
      groups.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0);
      planDayCount+=groups.length;
      const daysHtml=groups.map(g=>{
        // Reserve the time column for the whole day only when something in it is timed,
        // so untimed activities line up under timed ones (and untimed-only days stay flush left).
        const anyTime=g.items.some(p=>p.time);
        const anyRange=g.items.some(p=>p.time&&p.endTime);
        const items=g.items.slice().sort(_byTime).map(p=>{
          planActCount++;
          // p.cost stays in config but isn't rendered — the site is shared, so prices are kept off it.
          const tt=p.time?(p.endTime?_fmtTime(p.time)+'–'+_fmtTime(p.endTime):_fmtTime(p.time)):'';
          const time=anyTime?`<span class="plan-time">${tt}</span>`:'';
          const desc=p.desc?`<span class="plan-desc">${p.desc}</span>`:'';
          // Layout: name on the left, time pinned to the far right; desc wraps to its own full-width line below.
          return `<li><span class="plan-act">${p.name}</span>${time}${desc}</li>`;
        }).join('');
        return `<div class="plan-day"><span class="plan-day-date">${_fmtDOW(g.date)}</span><ul class="plan-items${anyRange?' plan-items--ranged':''}">${items}</ul></div>`;
      }).join('');
      planHtml=`<div class="stop-plan"><div class="stop-plan-title">Day plans</div>${daysHtml}</div>`;
    }
    html+=`<div class="stop" data-city="${s.name}"><div class="stop-left"><div class="stop-number ${s.cc}">${i+1}</div></div><div class="stop-right"><div class="stop-header"><span class="stop-city">${s.name}</span><span class="stop-country">${(COUNTRIES[s.cc]||{}).name||''}</span>${navRow(s.name,{cls:'city-nav',current:'itinerary'})}</div><div class="stop-dates">${stopDateRange(s)}<span class="stop-nights">${s.nights} ${s.nights===1?'night':'nights'}</span>${s.sideTrip?`<span class="stop-sidetrip">↳ overnight side trip from ${s.sideTrip}</span>`:''}${tr?`<span class="stop-transport">${tr}</span>`:''}</div>${wx}${media}<p class="stop-body">${_resolve(cs.description,_tripCtx())}</p>${guides?`<div class="stop-guides">${guides}</div>`:''}<div class="highlights">${tags}</div>${callout}${consider}${taBlock}${planHtml}</div></div>`;
  });
  const li=arr=>(arr||[]).map(n=>`<li>${_resolve(n,_tripCtx())}</li>`).join('');
  if(notes.bookInAdvance){
    const bkLi=(notes.bookInAdvance||[]).map(n=>{
      const booked=/✓/.test(n);
      // The coloured ✓ bullet conveys booked status, so drop the inline ✓ marker from the text.
      const txt=_resolve(n,_tripCtx()).replace(/✓\s*/g,'');
      return `<li class="${booked?'bk-done':'bk-todo'}">${txt}</li>`;
    }).join('');
    html+=`<div class="notes"><div class="note-block"><h3>Book in advance</h3><ul class="book-list">${bkLi}</ul></div></div>`;
  }
  [['budget','Budget (estimates)'],['confirm','Confirm before booking']].forEach(([k,t])=>{
    if(!(notes[k]||[]).length)return;
    html+=`<div class="notes"><div class="note-block"><h3>${t}</h3><ul class="book-list">${notes[k].map(n=>`<li class="bk-todo">${_resolve(n,_tripCtx())}</li>`).join('')}</ul></div></div>`;
  });
  el.innerHTML=html;
  _initSlideshows(el);

  // Activities rollup hero stat. (The cost rollup that used to sit beside it is gone — see index.html.)
  const ctEl=document.getElementById('itinerary-plan-count');
  const ctSubEl=document.getElementById('itinerary-plan-count-sub');
  if(ctEl)ctEl.textContent=planActCount?String(planActCount):'—';
  if(ctSubEl)ctSubEl.textContent=`across ${planDayCount} day${planDayCount===1?'':'s'}`;
}

// Render a single transport leg as a card (city header + the row + optional booked / note sub-rows).
// dateIso supplies the date prefixed to the detail line when it has no {date} placeholder.
// anchor is the leg's destination city: it drives the card header, the jump anchor, and the nav row.
function _legRowHtml(leg, route, dateIso, anchor, country){
  const legCtx={date:_fmtMDfromIso(dateIso)};
  // The date + duration live on the meta line, so the detail is just the journey detail.
  const fullDetail=leg.detail?_resolve(leg.detail, legCtx):'';
  // Arrivals (anchored) get the full city header (city · country · nav). The flight-home leg has no
  // header, but every leg gets the date + duration meta line so both legs of a city look consistent.
  const cityHeader=anchor?`<div class="leg-card-head"><span class="leg-card-city">${anchor}</span>${country?`<span class="leg-card-country">${country}</span>`:''}${navRow(anchor,{cls:'city-nav',current:'booking'})}</div>`:'';
  const metaLine=`<div class="leg-card-meta">${legCtx.date}${leg.duration?`<span class="leg-card-dur">${leg.duration}</span>`:''}</div>`;
  const head=cityHeader+metaLine;
  // Mode icon sits inline at the head of the route. Drop the detail line when it just restates the
  // route (e.g. route "ORD → AMS" + detail "ORD→AMS") — compare with whitespace/case ignored.
  const _norm=s=>String(s||'').replace(/\s+/g,'').toLowerCase();
  const metaHtml=(fullDetail&&_norm(fullDetail)!==_norm(route))?`<div class="leg-meta">${fullDetail}</div>`:'';
  // The departure time sits at the far right (where the urgency pill used to be); booked status
  // still shows via the green confirmation row below when there's a booking note.
  // leg.fee / leg.feeSub stay in config but aren't rendered — the site is shared, so prices are kept off it.
  let h=`<div class="leg"><div class="leg-main"><div class="leg-route"><span class="leg-modei">${_modeIcon(leg.mode)}</span>${route}</div>${metaHtml}</div><div class="leg-when">${leg.when||''}</div></div>`;
  if(leg.booked)h+=`<div class="leg-booked"><span class="leg-booked-label">✓ Booked</span>${_resolve(leg.booked,_tripCtx())}</div>`;
  if(leg.note)h+=`<div class="leg-note${leg.noteDanger?' danger':''}">${_resolve(leg.note,_tripCtx())}</div>`;
  return `<div class="leg-card"${anchor?` data-city="${anchor}"`:''}>${head}${h}</div>`;
}

function renderTrains(cfg){
  const el=document.getElementById('trains-legs');
  const remEl=document.getElementById('trains-reminders');
  if(!el)return;
  const regions=cfg.trainRegions||[];
  let html='', lastR=-1;
  // leg.fee / cfg.eurailPassCost stay in config, but neither the per-leg fee nor the
  // "total so far" rollup is rendered — the site is shared, so prices are kept off it.
  (cfg.stops||[]).forEach((cs,i)=>{
    if(!cs.leg)return;
    const leg=cs.leg, r=cs.trainRegion!=null?cs.trainRegion:0;
    if(r!==lastR){
      if(lastR>=0){
        html+=`</div>`;
      }
      const tr=regions[r]||{};
      const ctx=_groupCtx(_stopsForGroup(cfg,'trainRegion',r));
      // Meta: if provided, resolve placeholders. Otherwise auto-build "{dateRange} · {tagline}".
      const meta = tr.meta ? _resolve(tr.meta, ctx)
                 : [ctx.dateRange, tr.tagline].filter(Boolean).join(' · ');
      html+=`<div class="region"><div class="region-head"><span class="region-num">${toRoman(r+1)}</span><div class="region-info"><div class="region-title">${tr.title||''}</div><div class="region-meta">${meta}</div></div></div>`;
      lastR=r;
    }
    // Auto-compute route from prev → this stop name if not specified
    const prev=(cfg.stops||[])[i-1];
    const route=leg.route||(prev?`${prev.name} → ${cs.name}`:cs.name);
    html+=_legRowHtml(leg, route, cs.start, cs.name, (COUNTRIES[cs.country]||{}).name||'');
    // Optional departure leg (e.g. the final flight home) — rendered right after
    // the inbound leg, in the same region. Dated from tripEnd unless overridden.
    if(cs.legOut){
      const outDate=cs.legOut.dateIso||(cfg.tripEnd&&cfg.tripEnd.date)||cs.start;
      html+=_legRowHtml(cs.legOut, cs.legOut.route||cs.name, outDate);
    }
  });
  if(lastR>=0){
    html+=`</div>`;
  }
  el.innerHTML=html;
  if(remEl){remEl.innerHTML='';(cfg.trainReminders||[]).forEach(r=>{const li=document.createElement('li');li.innerHTML=_resolve(r,_tripCtx());remEl.appendChild(li);});}
}

// Parse a money value entered as a number OR a string like "€130", "130", "1,500"
// Returns NaN when empty/null/missing so the renderer can skip it.
function _parseMoney(v){
  if(typeof v==='number'&&isFinite(v))return v;
  if(typeof v!=='string')return NaN;
  const cleaned=v.replace(/[^\d.]/g,'');
  return cleaned?parseFloat(cleaned):NaN;
}

function renderStays(cfg){
  const el=document.getElementById('stays-cards');
  const remEl=document.getElementById('stays-reminders');
  if(!el)return;
  const regions=cfg.staysRegions||[];
  let html='', lastR=-1;
  // h.bookedTotal / p.price stay in config, but no amounts are rendered and the cost
  // hero stats are gone — the site is shared, so prices are kept off it. bookedTotal is
  // still read, purely as the "is this stay booked?" flag.
  (cfg.stops||[]).forEach(cs=>{
    const h=cs.hotel;if(!h)return;
    const r=cs.staysRegion!=null?cs.staysRegion:0;
    if(r!==lastR){
      if(lastR>=0)html+=`</div>`;
      const sr=regions[r]||{};
      const ctx=_groupCtx(_stopsForGroup(cfg,'staysRegion',r));
      const meta = sr.meta ? _resolve(sr.meta, ctx)
                 : [ctx.dateRange, ctx.nights, sr.tagline].filter(Boolean).join(' · ');
      html+=`<div class="region"><div class="region-head"><span class="region-num">${toRoman(r+1)}</span><div class="region-info"><div class="region-title">${sr.title||''}</div><div class="region-meta">${meta}</div></div></div>`;
      lastR=r;
    }
    const ts=TRIP_STOPS.find(t=>t.name===cs.name)||{nights:cs.nights,start:cs.start,name:cs.name};
    const sv=_stayView(ts);   // whole booking span/nights (a split base city keeps it on segment 1)

    // A stay counts as booked once a total is entered; the amount itself isn't shown.
    const isBooked=!isNaN(_parseMoney(h.bookedTotal));
    const bookedRow=isBooked?`<div class="stay-booked"><span class="stay-booked-label">✓ Booked</span></div>`:'';
    const picks=(h.picks||[]).map(p=>{
      const addrLink=p.address?`<a class="pick-address" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.address)}" target="_blank" rel="noopener">${p.address}</a>`:'';
      // Make the hotel name itself a link to its primary (first) booking URL.
      const primaryUrl=(p.links&&p.links[0]&&p.links[0].url)||'';
      const nameHtml=primaryUrl?`<a class="pick-name-link" href="${primaryUrl}" target="_blank" rel="noopener"><strong>${p.name}</strong></a>`:`<strong>${p.name}</strong>`;
      return `<div class="pick"><div class="pick-name">${nameHtml}<span>${p.desc||''}</span></div>${addrLink}</div>`;
    }).join('');
    const stayCountry=((COUNTRIES[cs.country]||{}).name)||'';
    html+=`<div class="stay" data-city="${cs.name}"><div class="stay-head"><span class="stay-city">${cs.name}</span>${stayCountry?`<span class="stay-country">${stayCountry}</span>`:''}${navRow(cs.name,{cls:'city-nav',current:'stays'})}</div><div class="stay-meta"><span class="stay-dates">${stopDateRange(sv)}</span><span class="stay-nights">${sv.nights} ${sv.nights===1?'night':'nights'}</span>${ts.sideTrip?`<span class="stay-sidetrip">↳ side trip from ${ts.sideTrip}</span>`:''}${h.neighborhood?`<span class="stay-hood">${h.neighborhood}</span>`:''}</div>${picks}${bookedRow}${h.note?`<div class="stay-note">${_resolve(h.note,_tripCtx())}</div>`:''}</div>`;
  });
  if(lastR>=0)html+=`</div>`;
  el.innerHTML=html;

  if(remEl){remEl.innerHTML='';(cfg.staysReminders||[]).forEach(r=>{const li=document.createElement('li');li.innerHTML=_resolve(r,_tripCtx());remEl.appendChild(li);});}
}

// ===== LOAD config (config-files/main-config.json + config-files/*.json) =====
async function loadTripConfig(){
  let cfg;
  // Config is split for editability: trip-manifest.json lists the stop files in order,
  // main-config.json holds the shared blocks, and each stop lives in config-files/NN_<slug>.json.
  // We fetch them all and stitch stops[] back together so the object below is exactly the
  // shape the rest of this function expects. Cache-bust so a stale file is never served.
  const v='?v='+Date.now(), opt={cache:'no-store'};
  const get=async u=>{try{const r=await fetch(u+v,opt);return r.ok?await r.json():null;}catch{return null;}};
  const man=await get('./config-files/trip-manifest.json');
  if(man&&Array.isArray(man.stops)){
    const main=await get('./config-files/main-config.json');
    const cities=await Promise.all(man.stops.map(s=>get('./config-files/'+s+'.json')));
    if(main&&cities.every(Boolean))cfg={...main, stops:cities};
  }
  if(!cfg)return;
  _cfg=cfg;

  // Normalize each stop's plan in place to a flat [{date,name,cost,time}] list
  // so every reader (calendar + Day-plans card) sees one shape. Authors may use
  // the legacy one-activity-per-date form OR a grouped
  // {date, activities:[{name,cost,time},...]} form (one date, many events).
  // `time` is optional 24-hour "HH:MM"; blank entries simply have no time.
  (cfg.stops||[]).forEach(s=>{
    if(!Array.isArray(s.plan))return;
    s.plan=s.plan.flatMap(p=>{
      if(!p||!p.date)return [];
      if(Array.isArray(p.activities))return p.activities.map(a=>({date:p.date,name:(a&&a.name)||'',cost:(a&&a.cost)||'',time:(a&&a.time)||'',endTime:(a&&a.endTime)||'',desc:(a&&a.desc)||''}));
      return [{date:p.date,name:p.name||'',cost:p.cost||'',time:p.time||'',endTime:p.endTime||'',desc:p.desc||''}];
    });
  });

  if(cfg.stops&&cfg.stops.length>0){
    TRIP_STOPS.length=0;
    cfg.stops.forEach((s,i)=>TRIP_STOPS.push({
      name:s.name, cc:s.country, start:s.start, nights:s.nights,
      // Optional explicit end for the displayed date range (base city with a mid-stay side trip).
      endDate:s.endDate||'',
      // Name of the base city this stop is an overnight side trip from (renders a "↳ side trip" tag).
      sideTrip:s.sideTrip||'',
      // A base city split into segments (e.g. Salzburg around a Berchtesgaden night) keeps its whole
      // hotel booking on the first segment: the Stays & Food tabs honor these over nights/endDate.
      stayNights:s.stayNights,
      stayEndDate:s.stayEndDate||'',
      // A return segment of a split base city (same place, later night) — kept out of the city count.
      segment:!!s.segment,
      lat:s.lat, lng:s.lng,
      arr:s.arrival||('🚆 →'+s.name),
      // "from" = the previous stop's city (the place actually departed); first stop falls back
      // to the leg route (home flight → "from ORD").
      transport:_transportFromLeg(s.leg, i>0?cfg.stops[i-1].name:''),
      // Inbound travel-leg time window (e.g. "10:06-11:36") shown on the calendar arrival chip.
      arrWhen:(s.leg&&s.leg.when)||'',
      // Full inbound leg (route, detail, fee, booked, note) shown in the calendar detail popover.
      arrLeg:s.leg||null,
      hub:!!s.hub,
      highlights:s.highlights||[],
      specialHighlights:s.specialHighlights||[],
      souvenirs:s.souvenirs||[],
      plan:(s.plan||[]).filter(p=>p&&p.date),
      extra:(s.events||[]).map(e=>({date:e.date,text:e.text,cls:e.cls||'ev-fly'})),
      // Extra calendar-fill dates for non-contiguous stays (base city + returning side trip).
      fillDates:s.fillDates||[],
    }));
  }
  if(cfg.tripEnd){
    TRIP_END.date=cfg.tripEnd.date||TRIP_END.date;
    TRIP_END.label=cfg.tripEnd.label||TRIP_END.label;
    TRIP_END.transport=cfg.tripEnd.transport||TRIP_END.transport;
    TRIP_END.lat=cfg.tripEnd.lat||TRIP_END.lat;
    TRIP_END.lng=cfg.tripEnd.lng||TRIP_END.lng;
    // Final departure leg: from the last stop's outbound leg (full object for the popover; when for the chip).
    const lastStop=cfg.stops&&cfg.stops[cfg.stops.length-1];
    TRIP_END.leg=(lastStop&&lastStop.legOut)||null;
    TRIP_END.when=cfg.tripEnd.when||(TRIP_END.leg&&TRIP_END.leg.when)||'';
  }
  if(cfg.home&&cfg.home.lat!=null&&cfg.home.lng!=null)Object.assign(TRIP_HOME,cfg.home);
  if(cfg.tripTimeZone)TRIP_TZ=cfg.tripTimeZone;
  // Resolve {tripStart}, {tripEnd}, {totalNights}, {date:City} in any data-config value
  const tripCtx=_tripCtx();
  if(cfg.pageTitle)document.title=_resolve(cfg.pageTitle, tripCtx);
  document.querySelectorAll('[data-config]').forEach(el=>{
    const v=cfg[el.dataset.config];if(v!=null)el.textContent=_resolve(v, tripCtx);
  });
  document.querySelectorAll('[data-config-html]').forEach(el=>{
    const v=cfg[el.dataset.configHtml];if(v!=null)el.innerHTML=_resolve(v, tripCtx);
  });
  renderAll(cfg);
}

(async()=>{
  await loadTripConfig();  // fetch config → sets TRIP_STOPS → renders all tab content
  buildRouteBar();
  startMapClock();         // local-time readout on the map — needs TRIP_STOPS to know where "here" is
  initActToggles();        // must run after content is rendered
  initRegionToggles();     // must run after content is rendered
  initTabIcons();          // add icons to the tab buttons (shown on mobile)
  initTabKeyNav();         // Left/Right arrow keys move between tabs
  // Restore the last tab the user was on (survives reloads). Done AFTER loadTripConfig
  // so Map/Calendar initialize with fresh trip-config data, not the hardcoded fallback.
  var saved=null;
  try{saved=localStorage.getItem('activeTab');}catch(e){}
  var savedBtn=saved&&document.querySelector('.tab-btn[onclick*="\''+saved+'\'"]');
  if(savedBtn){
    switchTab(saved,savedBtn);  // switchTab inits Map/Calendar on demand with current data
  }else{
    if(!window._mapInit && document.getElementById('map-panel')?.classList.contains('active')){initMap();window._mapInit=true;}
    if(!window._calInit && document.getElementById('calendar-panel')?.classList.contains('active')){initCalendar();window._calInit=true;}
  }
  try{renderCityRail();}catch(e){}  // populate (or hide, on map/calendar) the city rail on load
})();
