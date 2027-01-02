// 카카오맵 SDK 로더, 미니 지도(클릭 시 길찾기), 장소 키워드 검색.
import { h } from './common.js';

let sdkPromise = null;

// 카카오맵 길찾기 주소. 좌표가 있으면 목적지가 바로 찍힌 길찾기 화면으로 연결한다.
export function mapDirectionsUrl(place) {
  if (!place) return null;
  const label = place.name || place.address || '';
  if (place.lat != null && place.lng != null && Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lng))) {
    return `https://map.kakao.com/link/to/${encodeURIComponent(label)},${place.lat},${place.lng}`;
  }
  return label ? `https://map.kakao.com/link/search/${encodeURIComponent(place.address || label)}` : null;
}

// 서버에서 공개 키를 받아 카카오맵 SDK를 한 번만 불러온다.
export function loadKakaoMap() {
  if (sdkPromise) return sdkPromise;
  sdkPromise = (async () => {
    const res = await fetch('/api/config').catch(() => null);
    const { kakaoMapKey } = res?.ok ? await res.json().catch(() => ({})) : {};
    if (!kakaoMapKey) return null;
    if (window.kakao?.maps?.services) return window.kakao.maps;
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(kakaoMapKey)}&libraries=services&autoload=false`;
      script.async = true;
      script.onload = () => window.kakao.maps.load(resolve);
      script.onerror = () => reject(new Error('카카오맵을 불러오지 못했어요.'));
      document.head.append(script);
    });
    return window.kakao.maps;
  })().catch(() => {
    sdkPromise = null;
    return null;
  });
  return sdkPromise;
}

// 키워드(장소 이름/주소)로 카카오 장소 목록 검색
export async function searchPlaces(query) {
  const keyword = query.trim();
  if (!keyword) return [];
  const maps = await loadKakaoMap();
  if (!maps?.services) throw new Error('카카오맵 API 키가 설정되지 않았거나 지도를 불러오지 못했어요.');
  const ps = new maps.services.Places();
  return new Promise((resolve, reject) => {
    ps.keywordSearch(keyword, (data, status) => {
      if (status === maps.services.Status.OK) {
        resolve(data.slice(0, 6).map((item) => ({
          name: item.place_name,
          address: item.road_address_name || item.address_name || '',
          lat: Number(item.y),
          lng: Number(item.x),
        })));
      } else if (status === maps.services.Status.ZERO_RESULT) {
        resolve([]);
      } else {
        reject(new Error('장소 검색에 실패했어요. 잠시 뒤 다시 시도해 주세요.'));
      }
    });
  });
}

// 좌표가 없는 예전 데이터는 이름/주소로 한 번 찾아 좌표를 보완한다.
async function resolveCoords(maps, place) {
  if (place.lat != null && place.lng != null) {
    return { lat: Number(place.lat), lng: Number(place.lng), name: place.name, address: place.address };
  }
  const query = place.address || place.name;
  if (!query || !maps?.services) return null;
  const ps = new maps.services.Places();
  const byKeyword = await new Promise((resolve) => {
    ps.keywordSearch(query, (data, status) => {
      if (status === maps.services.Status.OK && data[0]) {
        resolve({ lat: Number(data[0].y), lng: Number(data[0].x), name: place.name || data[0].place_name, address: place.address || data[0].road_address_name || data[0].address_name });
      } else resolve(null);
    });
  });
  if (byKeyword) return byKeyword;
  const geocoder = new maps.services.Geocoder();
  return new Promise((resolve) => {
    geocoder.addressSearch(query, (data, status) => {
      if (status === maps.services.Status.OK && data[0]) {
        resolve({ lat: Number(data[0].y), lng: Number(data[0].x), name: place.name, address: place.address || data[0].address_name });
      } else resolve(null);
    });
  });
}

// 오프라인 수업 장소 미니 지도. 지도를 누르면 카카오맵 길찾기로 바로 이동한다.
export function renderMiniMap(place, { height = 200, clickable = true } = {}) {
  if (!place || place.type === 'online' || (!place.name && !place.address && place.lat == null)) return null;
  const fallbackHref = mapDirectionsUrl(place);
  const canvas = h('div', { class: 'mini-map' });
  canvas.style.height = `${height}px`;

  const hint = clickable
    ? h('span', { class: 'mini-map-hint', 'aria-hidden': 'true' }, '지도 눌러 길찾기 ↗')
    : null;
  const overlay = clickable
    ? h('a', {
      class: 'mini-map-cover',
      href: fallbackHref,
      target: '_blank',
      rel: 'noopener',
      'aria-label': `${place.name || place.address} 카카오맵 길찾기 열기`,
    }, hint)
    : null;

  const fallback = h('a', {
    class: 'mini-map-fallback',
    href: fallbackHref,
    target: '_blank',
    rel: 'noopener',
  },
  h('strong', {}, place.name || place.address),
  place.address ? h('span', { class: 'sub' }, place.address) : null,
  h('span', { class: 'mini-map-link' }, '카카오맵에서 길찾기 ↗'));

  const wrap = h('div', { class: 'mini-map-wrap' }, fallback);

  loadKakaoMap().then(async (maps) => {
    if (!maps) return;
    const coords = await resolveCoords(maps, place);
    if (!coords) return;
    if (overlay) overlay.href = mapDirectionsUrl(coords);
    wrap.replaceChildren(canvas, overlay);

    const draw = () => {
      if (!canvas.isConnected) return;
      const center = new maps.LatLng(coords.lat, coords.lng);
      const map = new maps.Map(canvas, { center, level: 3, draggable: !clickable, scrollwheel: !clickable });
      const marker = new maps.Marker({ position: center, map });
      if (coords.name) {
        const label = new maps.CustomOverlay({
          position: center,
          yAnchor: 2.35,
          content: `<div class="mini-map-pin">${coords.name.replace(/[<>&"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[ch]))}</div>`,
        });
        label.setMap(map);
      }
      // 모달이나 숨겨진 영역에서 열린 경우 타일 깨짐 방지
      setTimeout(() => { map.relayout(); map.setCenter(marker.getPosition()); }, 80);
    };
    requestAnimationFrame(draw);
  });

  return wrap;
}

// 장소 입력 칸에 카카오 장소 검색과 미니 지도 미리보기를 붙인다.
export function createPlaceSearch(nameInput, { initialPlace = null, onChange = null, showPreview = true } = {}) {
  const addressInput = h('input', { type: 'hidden', name: 'placeAddress', value: initialPlace?.address ?? '' });
  const latInput = h('input', { type: 'hidden', name: 'placeLat', value: initialPlace?.lat ?? '' });
  const lngInput = h('input', { type: 'hidden', name: 'placeLng', value: initialPlace?.lng ?? '' });

  let pickedName = initialPlace?.lat != null ? (initialPlace.name ?? '') : '';

  const status = h('p', { class: 'sub place-status', hidden: true });
  const results = h('div', { class: 'place-results', hidden: true });
  const preview = h('div', { class: 'place-preview' });

  const renderPicked = () => {
    const addr = addressInput.value;
    const lat = latInput.value ? Number(latInput.value) : null;
    const lng = lngInput.value ? Number(lngInput.value) : null;
    if (addr) {
      status.textContent = `선택한 주소: ${addr}`;
      status.hidden = false;
    } else {
      status.hidden = true;
    }
    if (!showPreview) return;
    preview.replaceChildren();
    if (lat != null && lng != null) {
      const mini = renderMiniMap({ type: 'offline', name: nameInput.value.trim(), address: addr, lat, lng }, { height: 150, clickable: true });
      if (mini) preview.append(mini);
    }
  };

  const apply = (place) => {
    nameInput.value = place?.name ?? '';
    addressInput.value = place?.address ?? '';
    latInput.value = place?.lat ?? '';
    lngInput.value = place?.lng ?? '';
    pickedName = place?.lat != null ? (place.name ?? '') : '';
    results.hidden = true;
    results.replaceChildren();
    renderPicked();
    onChange?.();
  };

  // 사용자가 검색 결과 선택 후 이름을 직접 고치면 이전 좌표를 비운다.
  nameInput.addEventListener('input', () => {
    if (pickedName && nameInput.value.trim() !== pickedName) {
      addressInput.value = '';
      latInput.value = '';
      lngInput.value = '';
      pickedName = '';
      renderPicked();
    }
    onChange?.();
  });

  const doSearch = async () => {
    const query = nameInput.value.trim();
    if (!query) {
      status.textContent = '검색할 장소 이름이나 주소를 입력해 주세요.';
      status.hidden = false;
      return;
    }
    searchBtn.disabled = true;
    status.textContent = '장소를 찾고 있어요…';
    status.hidden = false;
    try {
      const list = await searchPlaces(query);
      if (!list.length) {
        results.hidden = true;
        status.textContent = '검색 결과가 없어요. 다른 이름이나 도로명 주소로 찾아보세요.';
        return;
      }
      status.textContent = '아래에서 장소를 고르면 지도에 표시돼요.';
      results.replaceChildren(...list.map((item) => h('button', {
        type: 'button',
        class: 'place-result',
        onclick: () => apply(item),
      }, h('strong', {}, item.name), h('span', { class: 'sub' }, item.address))));
      results.hidden = false;
    } catch (error) {
      results.hidden = true;
      status.textContent = error.message;
    } finally {
      searchBtn.disabled = false;
    }
  };

  const searchBtn = h('button', { type: 'button', class: 'button light', onclick: doSearch }, '지도 검색');
  const row = h('div', { class: 'row place-search-row' }, nameInput, searchBtn);
  nameInput.classList.add('grow');
  const element = h('div', { class: 'place-search stack small' }, row, addressInput, latInput, lngInput, status, results, showPreview ? preview : null);
  renderPicked();

  return {
    element,
    setPlace: apply,
    setVisible(visible) {
      searchBtn.hidden = !visible;
      if (!visible) {
        results.hidden = true;
        status.hidden = true;
        preview.hidden = true;
      } else {
        preview.hidden = false;
        renderPicked();
      }
    },
    getValue() {
      return {
        name: nameInput.value.trim(),
        address: addressInput.value || null,
        lat: latInput.value ? Number(latInput.value) : null,
        lng: lngInput.value ? Number(lngInput.value) : null,
      };
    },
  };
}
