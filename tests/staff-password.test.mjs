import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeStaffPassword, findStaffPasswordMatches } from '../src/utils/staffPassword.js';

const doc = (password, id) => ({ id, data: () => ({ password }) });

test('sayı olarak kaydedilmiş eski şifreyi metin girişiyle eşleştirir', () => {
  assert.equal(normalizeStaffPassword(1234), '1234');
  assert.equal(findStaffPasswordMatches([doc(1234, '1')], '1234').length, 1);
});

test('başında ve sonunda yanlışlıkla kalan boşlukları yok sayar', () => {
  assert.equal(findStaffPasswordMatches([doc('  5678  ', '2')], '5678').length, 1);
});

test('sayı/metin karışık kayıtlar arasındaki mükerrer şifreleri tespit eder', () => {
  assert.equal(findStaffPasswordMatches([doc(1234, '1'), doc('1234', '2')], '1234').length, 2);
});

test('boş şifreyle hiçbir personeli eşleştirmez', () => {
  assert.equal(findStaffPasswordMatches([doc('', '1')], '   ').length, 0);
});
