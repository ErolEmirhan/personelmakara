export const CATEGORY_NOTE_LIMIT = 500;

export function canSendCategoryNote(staff, branchKey) {
  return branchKey === 'bosna' && !!staff?.id &&
    !!(staff.is_manager || staff.is_admin || staff.is_boss);
}

export function buildCategoryNoteAction(staff, branchKey, categoryId, note) {
  if (!canSendCategoryNote(staff, branchKey)) throw new Error('Not göndermek için müdür yetkisi gerekir.');
  if (categoryId == null || String(categoryId).trim() === '') throw new Error('Kategori seçin.');
  const trimmed = typeof note === 'string' ? note.trim() : '';
  if (!trimmed || trimmed.length > CATEGORY_NOTE_LIMIT) throw new Error('Not 1–500 karakter olmalıdır.');
  return { type: 'print_category_note', staffId: staff.id, categoryId: String(categoryId), note: trimmed };
}
