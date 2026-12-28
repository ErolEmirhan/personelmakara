import { canSendCategoryNote } from './categoryNote.js';
import { THERMAL_WIDTH, THERMAL_MAX_HEIGHT } from './thermalSketch.js';

export function buildCategoryImageAction(staff, branchKey, categoryId, image) {
  if (!canSendCategoryNote(staff, branchKey)) throw new Error('Görsel yazdırmak için müdür yetkisi gerekir.');
  if (categoryId == null || String(categoryId).trim() === '') throw new Error('Kategori seçin.');
  const { width, height, bits } = image || {};
  if (!Number.isInteger(width) || width < 1 || width > THERMAL_WIDTH ||
      !Number.isInteger(height) || height < 1 || height > THERMAL_MAX_HEIGHT ||
      typeof bits !== 'string' || bits.length !== Math.ceil(Math.ceil(width / 8) * height / 3) * 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(bits)) throw new Error('Görsel hazır değil.');
  return { type: 'print_category_image', staffId: staff.id, categoryId: String(categoryId), raster: { width, height, bits } };
}
