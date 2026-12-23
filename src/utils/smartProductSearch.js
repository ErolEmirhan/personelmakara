/** Yerel, Türkçe yazım hatalarına dayanıklı ürün araması.
 * Ürünleri değiştirmez; mevcut katalog nesnelerini benzerlik sırasıyla döndürür.
 */
export function normalizeProductSearch(value) {
  return String(value ?? '')
    .toLocaleLowerCase('tr-TR')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function buildProductSearchIndex(products) {
  return (Array.isArray(products) ? products : []).map((product, order) => {
    const name = normalizeProductSearch(product?.name);
    return { product, order, name, compact: name.replace(/ /g, ''), words: name.split(' ').filter(Boolean) };
  }).filter((entry) => entry.name);
}

// Optimal string alignment: ekleme, silme, değiştirme ve bitişik harflerin yer değiştirmesi.
function editDistance(a, b) {
  let previousPrevious;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        current[j] = Math.min(current[j], previousPrevious[j - 2] + 1);
      }
    }
    previousPrevious = previous;
    previous = current;
  }
  return previous[b.length];
}

function wordScore(query, word) {
  if (query === word) return 0;
  if (word.startsWith(query)) return 1;
  if (word.includes(query)) return 2;

  // 1–2 harfte tahmin yapma. 3 harfte yalnızca yakın tam kelimeye izin ver.
  if (query.length < 3) return Infinity;
  const maxEdits = query.length <= 4 ? 1 : query.length <= 8 ? 2 : 3;
  let score = Infinity;

  if (Math.abs(query.length - word.length) <= maxEdits) {
    const distance = editDistance(query, word);
    if (distance <= maxEdits) score = 5 + distance * 3 + Math.abs(query.length - word.length) * 0.25;
  }

  // Garson henüz kelimeyi tamamlamamış olabilir: 'wafl' -> waffle.
  if (query.length >= 4 && word.length > query.length) {
    for (let length = Math.max(3, query.length - 1); length <= Math.min(word.length, query.length + maxEdits); length++) {
      if (length === word.length) continue;
      const distance = editDistance(query, word.slice(0, length));
      if (distance <= maxEdits) {
        score = Math.min(score, 6 + distance * 3 + Math.abs(query.length - length) * 0.25);
      }
    }
  }
  return score;
}

export function searchProducts(index, rawQuery) {
  const query = normalizeProductSearch(rawQuery).slice(0, 120).trim();
  if (!query) return index.map((entry) => entry.product);
  const words = [...new Set(query.split(' '))];
  const compact = query.replace(/ /g, '');
  const matches = [];
  for (const entry of index) {
    let score;
    if (entry.name === query) {
      score = 0;
    } else if (entry.name.startsWith(query)) {
      score = 1;
    } else if (entry.name.includes(query)) {
      score = 2;
    } else if (compact.length >= 4 && entry.compact.includes(compact)) {
      score = 3;
    } else {
      // Aramadaki bütün kelimeler bulunmalı. Sırası önemli değil.
      let total = 0;
      for (const token of words) {
        let best = Infinity;
        for (const word of entry.words) {
          best = Math.min(best, wordScore(token, word));
          if (best === 0) break;
        }
        if (!Number.isFinite(best)) {
          total = Infinity;
          break;
        }
        total += best;
      }
      if (!Number.isFinite(total)) continue;
      score = 10 + total;
    }
    matches.push({ entry, score });
  }
  matches.sort((a, b) => a.score - b.score || a.entry.order - b.entry.order);
  return matches.map(({ entry }) => entry.product);
}
