export const DESSERT_TOGETHER_NOTE = 'Tatlıyla beraber';

function isDessertTogetherLine(line) {
  return line.trim().toLocaleLowerCase('tr-TR') === DESSERT_TOGETHER_NOTE.toLocaleLowerCase('tr-TR');
}

export function hasDessertTogetherNote(note) {
  return String(note || '').split(/\r?\n/).some(isDessertTogetherLine);
}

export function toggleDessertTogetherNote(note) {
  const text = String(note || '');
  if (hasDessertTogetherNote(text)) {
    return text.split(/\r?\n/).filter((line) => !isDessertTogetherLine(line)).join('\n').trim();
  }
  return text.trim() ? text.trimEnd() + '\n' + DESSERT_TOGETHER_NOTE : DESSERT_TOGETHER_NOTE;
}
