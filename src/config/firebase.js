/** Suriçi personel dağıtımı: başka şube ayarı içermez ve ortam değişkeniyle açılamaz. */
export const LOCKED_BRANCH_KEY = 'makarasur';
export const DEFAULT_BRANCH_KEY = LOCKED_BRANCH_KEY;
export const BRANCH_FIREBASE = Object.freeze({
  makarasur: {
    key: 'makarasur',
    label: 'Makara Suriçi',
    main: {
      apiKey: 'AIzaSyDnVpG-Hl7n2a1esMO4rZhq9JfqpKd3VUo',
      authDomain: 'makarasurici.firebaseapp.com',
      projectId: 'makarasurici',
      storageBucket: 'makarasurici.firebasestorage.app',
      messagingSenderId: '237735301273',
      appId: '1:237735301273:web:bf62c8f145434df0292808',
    },
    tables: null, // aynı proje
  },
});

export const MAKARA_HAVZAN_TABLE_COUNT = 100;

/** Makara Havzan masa bölgeleri (numara aralıkları) */
export const MAKARA_HAVZAN_ZONES = [
  { key: 'iceri', label: 'İçeri', min: 1, max: 19, accent: 'pink' },
  { key: 'disari', label: 'Dışarı', min: 20, max: 79, accent: 'amber' },
  { key: 'bahce', label: 'Bahçe', min: 80, max: 100, accent: 'emerald' },
];
export const MAKARA_SURICI_ACTIVE_OUTSIDE_COUNT = 11;
export const MAKARA_SURICI_OUTSIDE = [
  61, 62, 63, 64, 65, 66, 67, 68, 71, 72, 73, 74, 75, 76, 77, 78,
  81, 82, 83, 84, 85, 86, 87, 88,
];

/** Makara Bosna: iç salon Masa 1–30, dış salon Masa 31–40 (kasa ile aynı düzen) */
export const MAKARA_BOSNA_INSIDE_COUNT = 30;
export const MAKARA_BOSNA_OUTSIDE = [31, 32, 33, 34, 35, 36, 37, 38, 39, 40];

export const SULTAN_SECTIONS = [
  { key: 'disari', label: 'Dışarı', count: 4 },
  { key: 'kis-bahcesi', label: 'Kış Bahçesi', count: 14 },
  { key: 'osmanli-odasi', label: 'Osmanlı Odası', count: 8 },
  { key: 'selcuklu-odasi', label: 'Selçuklu Odası', count: 10 },
  { key: 'mevlevi-odasi', label: 'Mevlevi Odası', count: 1 },
  { key: 'ask-odasi', label: 'Aşk Odası', count: 1 },
  { key: 'yapma-odasi', label: 'Yapma Odası', count: 1 },
];

const BRANCH_KEY = LOCKED_BRANCH_KEY ? `makaraBranchKey_${LOCKED_BRANCH_KEY}` : 'makaraBranchKey';

/** İlk açılışta otomatik seçilen şube */

export function getSavedBranchKey() {
  return LOCKED_BRANCH_KEY;
}

export function saveBranchKey(key) {
  if (key !== LOCKED_BRANCH_KEY) throw new Error('Bu uygulama sadece Suriçi içindir');
  localStorage.setItem(BRANCH_KEY, key);
}

export function buildBaseTables(branchKey) {
  if (branchKey !== LOCKED_BRANCH_KEY) throw new Error('Geçersiz Suriçi şubesi');
  if (branchKey === 'sultansomati') {
    const list = [];
    for (const sec of SULTAN_SECTIONS) {
      for (let n = 1; n <= sec.count; n++) {
        const id = `sultan-${sec.key}-${n}`;
        list.push({
          id,
          number: n,
          type: sec.key,
          name: sec.count === 1 ? sec.label : `${sec.label} · Masa ${n}`,
          hasOrder: false,
          orderTotal: null,
          sectionKey: sec.key,
          sectionLabel: sec.label,
        });
      }
    }
    return list;
  }

  const tables = [];
  const isSurici = branchKey === 'makarasur';
  const isHavzan = branchKey === 'makara';

  if (isHavzan) {
    for (const zone of MAKARA_HAVZAN_ZONES) {
      for (let n = zone.min; n <= zone.max; n += 1) {
        tables.push({
          id: `inside-${n}`,
          number: n,
          type: zone.key === 'iceri' ? 'inside' : zone.key === 'disari' ? 'outside' : 'garden',
          zoneKey: zone.key,
          zoneLabel: zone.label,
          name: `Masa ${n}`,
          hasOrder: false,
        });
      }
    }
  } else {
    const isBosna = branchKey === 'bosna';
    const insideCount = isSurici ? 20 : (isBosna ? MAKARA_BOSNA_INSIDE_COUNT : MAKARA_HAVZAN_TABLE_COUNT);

    for (let i = 1; i <= insideCount; i++) {
      tables.push({ id: `inside-${i}`, number: i, type: 'inside', name: `Masa ${i}`, hasOrder: false });
    }
    if (isSurici || isBosna) {
      (isBosna ? MAKARA_BOSNA_OUTSIDE : MAKARA_SURICI_OUTSIDE.slice(0, MAKARA_SURICI_ACTIVE_OUTSIDE_COUNT)).forEach((num, index) => {
        const display = isSurici ? index + 1 : num;
        tables.push({ id: `outside-${num}`, number: display, type: 'outside', name: isSurici ? `Dış Masa ${display}` : `Masa ${display}`, hasOrder: false });
      });
    }
  }

  for (let i = 1; i <= 5; i++) {
    tables.push({ id: `package-inside-${i}`, number: i, type: 'inside', name: `Paket ${i}`, hasOrder: false });
    tables.push({ id: `package-outside-${i}`, number: i + 5, type: 'outside', name: `Paket ${i + 5}`, hasOrder: false });
  }
  return tables;
}

export function mergeFirestoreTables(baseTables, firestoreMap) {
  const tables = [...baseTables];
  MAKARA_SURICI_OUTSIDE.forEach((num, index) => {
    if (index < MAKARA_SURICI_ACTIVE_OUTSIDE_COUNT) return;
    const id = `outside-${num}`;
    const oldId = `outside-${index + 1}`;
    if (firestoreMap[id]?.is_occupied || firestoreMap[oldId]?.is_occupied) {
      tables.push({ id, number: index + 1, type: 'outside', name: `Eski Dış Masa ${index + 1}`, hasOrder: false });
    }
  });
  return tables.map((t) => {
    const idNumber = Number(t.id.replace('outside-', ''));
    const idx = t.id.startsWith('outside-') ? MAKARA_SURICI_OUTSIDE.indexOf(idNumber) : -1;
    const legacyId = idx >= 0 ? `outside-${idx + 1}` : null;
    const legacy = legacyId ? firestoreMap[legacyId] : null;
    const canonical = firestoreMap[t.id];
    const remote = canonical?.is_occupied ? canonical : (legacy?.is_occupied ? legacy : canonical);
    if (!remote) return t;
    const occupied = remote.is_occupied === true && Array.isArray(remote.items) && remote.items.length > 0;
    return {
      ...t,
      is_occupied: remote.is_occupied === true,
      hasOrder: occupied,
      orderTotal: occupied ? (Number(remote.total_amount) || 0) : null,
      name: t.name,
      legacyCustomerName: remote.table_name && remote.table_name !== t.name ? remote.table_name : null,
      items: occupied ? remote.items : [],
      order_id: remote.order_id ?? null,
    };
  });
}
