import test from 'node:test';
import assert from 'node:assert/strict';
import { BRANCH_FIREBASE, LOCKED_BRANCH_KEY, DEFAULT_BRANCH_KEY, buildBaseTables, mergeFirestoreTables } from '../src/config/firebase.js';
test('Yalnızca Suriçi bağlantısı ve 41 benzersiz masa',()=>{
  assert.equal(LOCKED_BRANCH_KEY,'makarasur');
  assert.equal(DEFAULT_BRANCH_KEY,'makarasur');
  assert.deepEqual(Object.keys(BRANCH_FIREBASE),['makarasur']);
  assert.equal(BRANCH_FIREBASE.makarasur.main.projectId,'makarasurici');
  assert.equal(BRANCH_FIREBASE.makarasur.tables,null);
  assert.throws(()=>buildBaseTables('makara'));
  assert.throws(()=>buildBaseTables('bosna'));
  assert.throws(()=>buildBaseTables('sultansomati'));
  const tables=buildBaseTables('makarasur');
  assert.equal(tables.length,41);
  assert.equal(new Set(tables.map(t=>t.id)).size,41);
  assert.deepEqual(tables.filter(t=>t.id.startsWith('package-')).map(t=>t.number).sort((a,b)=>a-b),[1,2,3,4,5,6,7,8,9,10]);
});
test('Eski açık sipariş görünür ve yeni masa adı numaralıdır',()=>{
  const tables=buildBaseTables('makarasur');
  const remote={is_occupied:true,items:[{id:1}],total_amount:200,table_name:'Eski müşteri'};
  const old=mergeFirestoreTables(tables,{'outside-1':remote}).find(t=>t.id==='outside-61');
  assert.equal(old.name,'Dış Masa 1');assert.equal(old.hasOrder,true);assert.equal(old.orderTotal,200);
  assert.equal(old.legacyCustomerName,'Eski müşteri');
  const canonical=mergeFirestoreTables(tables,{'outside-61':{...remote,total_amount:500},'outside-1':remote}).find(t=>t.id==='outside-61');
  assert.equal(canonical.orderTotal,500);
  assert.deepEqual(tables.filter(t=>t.id.startsWith('outside-')).map(t=>t.number),[1,2,3,4,5,6,7,8,9,10,11]);
  assert.equal(mergeFirestoreTables(tables,{'outside-74':remote}).find(t=>t.id==='outside-74').name,'Eski Dış Masa 12');
});
