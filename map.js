// 페이지 안에 넣는 구글지도 주소. 지도 주소 형식은 이 파일에서만 다룬다.
// 키가 없을 때 쓰는 output=embed 형식은 구글이 문서로 보장하지 않는다. 막히면 config.js의 mapsEmbedKey를 쓴다.
const MAP_STOPS = () => (window.TRIP_CONFIG?.mapsEmbedKey ? 20 : 10);
function embedUrl(t) { // t: {q} 한 곳 또는 {stops:[...]} 동선
  const E = encodeURIComponent, key = str(window.TRIP_CONFIG?.mapsEmbedKey).trim(), s = t.stops && t.stops.slice(0, MAP_STOPS());
  if (key) {
    const b = 'https://www.google.com/maps/embed/v1/';
    return s ? `${b}directions?key=${E(key)}&language=ko&origin=${E(s[0])}&destination=${E(s[s.length - 1])}${s.length > 2 ? '&waypoints=' + E(s.slice(1, -1).join('|')) : ''}` : `${b}place?key=${E(key)}&language=ko&q=${E(t.q)}`;
  }
  return s ? `https://www.google.com/maps?saddr=${E(s[0])}&daddr=${s.slice(1).map(E).join('+to:')}&output=embed` : `https://www.google.com/maps?q=${E(t.q)}&output=embed`;
}
// 구글 내 지도 공유 링크 → 넣을 수 있는 주소. 아니면 ''
function myMapsEmbed(raw) {
  let u; try { u = new URL(str(raw).trim()); } catch { return ''; }
  if (u.protocol !== 'https:' || u.hostname !== 'www.google.com' || u.port || u.username || u.password || !u.pathname.startsWith('/maps/d/')) return '';
  const id = u.searchParams.get('mid') || '';
  return /^[\w.-]{8,200}$/.test(id) ? 'https://www.google.com/maps/d/embed?mid=' + encodeURIComponent(id) : '';
}
