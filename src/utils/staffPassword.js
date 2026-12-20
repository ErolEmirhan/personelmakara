/** Staff passwords were historically stored as both strings and numbers. */
export function normalizeStaffPassword(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

export function findStaffPasswordMatches(docs, password) {
  const expected = normalizeStaffPassword(password);
  if (!expected) return [];
  return docs.filter((doc) => normalizeStaffPassword(doc.data()?.password) === expected);
}
