import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canSendCategoryNote, buildCategoryNoteAction } from '../src/utils/categoryNote.js';

const manager = { id: 42, is_manager: true };
test('Bosna manager/admin/boss only, including other branch denial', () => {
  for (const role of ['is_manager', 'is_boss', 'is_admin']) assert.ok(canSendCategoryNote({ id: 42, [role]: true }, 'bosna'));
  assert.equal(canSendCategoryNote({ id: 42, is_chef: true }, 'bosna'), false);
  assert.equal(canSendCategoryNote({ id: 42 }, 'bosna'), false);
  for (const branch of ['makara','makarasur','sultansomati']) assert.equal(canSendCategoryNote(manager, branch), false);
});
test('payload has no sale, table or client role flags; validates note and category', () => {
  assert.deepEqual(buildCategoryNoteAction(manager, 'bosna', 2, '  Buz hazırlayın  '), {
    type:'print_category_note', staffId:42, categoryId:'2', note:'Buz hazırlayın'
  });
  assert.throws(() => buildCategoryNoteAction(manager, 'bosna', '', 'not'), /Kategori/);
  for (const note of ['', ' ', 'x'.repeat(501)]) assert.throws(() => buildCategoryNoteAction(manager, 'bosna', 2, note), /karakter/);
  assert.throws(() => buildCategoryNoteAction({ id: 42 }, 'bosna', 2, 'not'), /yetki/);
});
