import { initializeApp, getApps, deleteApp } from 'firebase/app';
import {
  getFirestore,
  collection,
  getDocs,
  getDoc,
  query,
  where,
  addDoc,
  onSnapshot,
  doc,
  updateDoc,
  setDoc,
  deleteDoc,
  orderBy,
  limit,
  serverTimestamp,
  increment,
  writeBatch,
  runTransaction,
  arrayUnion,
} from 'firebase/firestore';
import {
  BRANCH_FIREBASE,
  MAKARA_SURICI_OUTSIDE,
  buildBaseTables,
  mergeFirestoreTables,
} from '../config/firebase';
import { getBranchTheme, YAN_URUNLER_CATEGORY_ID } from '../config/branch';
import { canSendStaffAnnouncements } from '../utils/staffRole';
import { normalizeStaffPassword, findStaffPasswordMatches } from '../utils/staffPassword';
import { normalizeProductImage } from './productImageCache';
import {
  buildProductDetailProfile,
  isLegacyGenericContent,
} from '../utils/productDetailDefaults';
import { isOrderCallRecord, normalizeOrderCall, getOrderCallSortTime } from '../utils/orderCalls';
import {
  isPendingTableCallStatus,
  normalizeTableCall,
  getTableCallSortTime,
} from '../utils/tableCalls';

let mainApp = null;
let tablesApp = null;
let mainDb = null;
let tablesDb = null;
let currentBranchKey = null;
let tablesUnsub = null;
let broadcastsUnsub = null;
let initPromise = null;

const PRESENCE_HEARTBEAT_MS = 30000;
const ONLINE_THRESHOLD_MS = 90000;
let presenceHeartbeat = null;
let presenceVisibilityHandler = null;
let presencePageHideHandler = null;
let presenceStaffRef = null;
let presenceBranchKey = null;
let presenceViewingTable = null; // { tableId, tableName } | null

function getTablesConfig(branchKey) {
  const cfg = BRANCH_FIREBASE[branchKey];
  if (!cfg) return null;
  return cfg.tables || cfg.main;
}

function cleanupListeners() {
  if (tablesUnsub) {
    try { tablesUnsub(); } catch { /* */ }
  }
  if (broadcastsUnsub) {
    try { broadcastsUnsub(); } catch { /* */ }
  }
  tablesUnsub = null;
  broadcastsUnsub = null;
}

export function isFirebaseReady() {
  return !!(mainDb && tablesDb && currentBranchKey);
}

async function doInitFirebase(branchKey) {
  const cfg = BRANCH_FIREBASE[branchKey];
  if (branchKey !== 'makarasur' || cfg?.main?.projectId !== 'makarasurici' || cfg.tables) {
    throw new Error('Suriçi Firebase yapılandırması geçersiz');
  }

  cleanupListeners();

  if (currentBranchKey !== branchKey || !mainDb || !tablesDb) {
    for (const app of [...getApps()]) {
      await deleteApp(app).catch(() => {});
    }
    mainApp = null;
    tablesApp = null;
    mainDb = null;
    tablesDb = null;

    mainApp = initializeApp(cfg.main, 'main');
    mainDb = getFirestore(mainApp);

    const tablesCfg = getTablesConfig(branchKey);
    if (tablesCfg.projectId === cfg.main.projectId) {
      tablesApp = mainApp;
      tablesDb = mainDb;
    } else {
      tablesApp = initializeApp(tablesCfg, 'tables');
      tablesDb = getFirestore(tablesApp);
    }
  }

  currentBranchKey = branchKey;
}

export async function initFirebase(branchKey) {
  if (currentBranchKey === branchKey && mainDb && tablesDb) {
    return;
  }

  if (initPromise) {
    await initPromise;
    if (currentBranchKey === branchKey && mainDb && tablesDb) return;
  }

  initPromise = doInitFirebase(branchKey);
  try {
    await initPromise;
  } finally {
    initPromise = null;
  }
}

export function getBranchKey() {
  return currentBranchKey;
}

function requireMainDb() {
  if (!mainDb || currentBranchKey !== 'makarasur' || mainApp?.options?.projectId !== 'makarasurici') throw new Error('Suriçi Firebase hazır değil');
  return mainDb;
}

function requireTablesDb() {
  if (!tablesDb || currentBranchKey !== 'makarasur' || tablesApp?.options?.projectId !== 'makarasurici') throw new Error('Suriçi masa Firebase hazır değil');
  return tablesDb;
}

function staffProfileSrc(data) {
  const raw =
    data?.profile_image_base64 ||
    data?.image_base64 ||
    data?.profileImage ||
    null;
  return normalizeProductImage(raw);
}

function parseStaffFlag(value) {
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  return false;
}

function mapStaffRecord(data, docId) {
  const idNum = Number(docId);
  const id = Number.isFinite(idNum) ? idNum : docId;
  return {
    id,
    name: data?.name || '',
    surname: data?.surname || '',
    is_manager: parseStaffFlag(data?.is_manager) || parseStaffFlag(data?.isManager),
    is_chef: parseStaffFlag(data?.is_chef) || parseStaffFlag(data?.isChef),
    is_admin: parseStaffFlag(data?.is_admin) || parseStaffFlag(data?.isAdmin),
    is_boss: parseStaffFlag(data?.is_boss) || parseStaffFlag(data?.isBoss),
    profileImageSrc: staffProfileSrc(data),
  };
}

const STAFF_DELETIONS = 'staff_deletions';

async function fetchStaffDeletionMap() {
  const snap = await getDocs(collection(requireMainDb(), STAFF_DELETIONS));
  const byId = new Set();
  const byPassword = new Set();
  snap.forEach((d) => {
    byId.add(d.id);
    const data = d.data();
    if (data?.staffId != null) byId.add(String(data.staffId));
    const deletedPassword = normalizeStaffPassword(data?.password);
    if (deletedPassword) byPassword.add(deletedPassword);
  });
  return { byId, byPassword };
}

function isStaffTombstoned(staffId, password, deletionMap) {
  if (deletionMap.byId.has(String(staffId))) return true;
  if (password && deletionMap.byPassword.has(String(password))) return true;
  return false;
}

async function writeStaffTombstone(staffId, { password, branchKey, deletedBy } = {}) {
  const db = requireMainDb();
  const id = String(staffId);
  const idNum = Number(id);
  await setDoc(
    doc(db, STAFF_DELETIONS, id),
    {
      staffId: Number.isFinite(idNum) ? idNum : id,
      password: password ? String(password) : null,
      branchKey: branchKey || null,
      deletedAt: new Date().toISOString(),
      deletedBy: deletedBy ?? null,
    },
    { merge: true }
  );
}

async function collectStaffDocRefs(staffId) {
  const db = requireMainDb();
  const refs = new Map();
  let password = null;
  let branchKey = null;

  const primaryRef = doc(db, 'staff', String(staffId));
  const primarySnap = await getDoc(primaryRef);
  if (primarySnap.exists()) {
    refs.set(primarySnap.id, primaryRef);
    const data = primarySnap.data();
    password = data?.password ?? null;
    branchKey = data?.branchKey ?? null;
  }

  const allSnap = await getDocs(collection(db, 'staff'));
  allSnap.forEach((d) => {
    const data = d.data();
    const matchesId =
      String(d.id) === String(staffId) ||
      (data?.id != null && String(data.id) === String(staffId));
    const matchesPassword = password && String(data?.password) === String(password);
    if (matchesId || matchesPassword) {
      refs.set(d.id, d.ref);
      if (!password && data?.password) password = data.password;
      if (!branchKey && data?.branchKey) branchKey = data.branchKey;
    }
  });

  if (password) {
    const pwdSnap = await getDocs(
      query(collection(db, 'staff'), where('password', '==', String(password)))
    );
    pwdSnap.forEach((d) => refs.set(d.id, d.ref));
  }

  return { refs: [...refs.values()], password, branchKey };
}

async function purgeStaffArtifacts(staffIds) {
  const db = requireMainDb();
  const uniqueIds = [...new Set(staffIds.map(String))];
  await Promise.all(
    uniqueIds.map(async (id) => {
      try {
        await deleteDoc(doc(db, 'staff', id));
      } catch {
        /* yoksa sorun değil */
      }
      try {
        await deleteDoc(doc(db, 'staff_presence', id));
      } catch {
        /* yoksa sorun değil */
      }
      try {
        await deleteDoc(doc(db, 'staff_push_tokens', id));
      } catch {
        /* yoksa sorun değil */
      }
    })
  );
}

export async function fetchStaffRecord(staffId) {
  const deletionMap = await fetchStaffDeletionMap();
  const ref = doc(requireMainDb(), 'staff', String(staffId));
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data();
  if (data?.branchKey && data.branchKey !== 'makarasur') return null;
  if (isStaffTombstoned(staffId, data?.password, deletionMap) || data?.deleted === true) {
    purgeStaffArtifacts([staffId]).catch(() => {});
    return null;
  }
  return mapStaffRecord(data, staffId);
}

export async function loginStaff(password) {
  const db = requireMainDb();
  const pwd = normalizeStaffPassword(password);
  if (!pwd) return { success: false, error: 'Personel şifresini girin' };

  const deletionMap = await fetchStaffDeletionMap();
  if (deletionMap.byPassword.has(pwd)) {
    return { success: false, error: 'Bu hesap silinmiş. Yöneticinize başvurun.' };
  }

  // Eski kasa kayıtlarında password alanı bazen sayı, bazen metin olarak yazılmış.
  // Firestore'da tür bazlı eşitlik bu iki kaydı eşleştirmediği için tüm küçük
  // personel listesini normalize ederek tara; boşluk ve sayı/metin farkı login'i bozmasın.
  const snap = await getDocs(collection(db, 'staff'));
  const matches = findStaffPasswordMatches(snap.docs, pwd);
  if (matches.length === 0) return { success: false, error: 'Şifre hatalı' };
  if (matches.length > 1) {
    return {
      success: false,
      error: 'Bu şifre birden fazla personele kayıtlı. Yöneticinizden benzersiz şifre isteyin.',
    };
  }

  const docSnap = matches[0];
  const data = docSnap.data();
  if (data?.branchKey && data.branchKey !== 'makarasur') return { success: false, error: 'Suriçi personel kaydı değil' };
  if (isStaffTombstoned(docSnap.id, pwd, deletionMap) || data?.deleted === true) {
    purgeStaffArtifacts([docSnap.id]).catch(() => {});
    return { success: false, error: 'Bu hesap silinmiş. Yöneticinize başvurun.' };
  }
  return {
    success: true,
    staff: mapStaffRecord(data, docSnap.id),
  };
}

export async function updateStaffProfileImage(staffId, imageDataUrl) {
  const ref = doc(requireMainDb(), 'staff', String(staffId));
  await updateDoc(ref, {
    profile_image_base64: imageDataUrl || null,
    updatedAt: new Date().toISOString(),
  });
  return { success: true };
}

/** Havzan: loginStaff aynı şifreyi iki kayıtta ya da silinmiş hesapta görünce girişi kilitler */
async function assertHavzanPasswordAvailable(staffId, password) {
  if (currentBranchKey !== 'makara') return;
  const pwd = String(password);
  const deletionMap = await fetchStaffDeletionMap();
  if (deletionMap.byPassword.has(pwd)) {
    throw new Error('Bu şifre silinmiş bir personele ait. Farklı bir şifre seçin.');
  }
  const snap = await getDocs(query(collection(requireMainDb(), 'staff'), where('password', '==', pwd)));
  if (snap.docs.some((d) => String(d.id) !== String(staffId))) {
    throw new Error('Bu şifre başka bir personel tarafından kullanılıyor. Farklı bir şifre seçin.');
  }
}

export async function changeStaffPassword(staffId, currentPassword, newPassword) {
  const login = await loginStaff(currentPassword);
  if (!login.success || login.staff.id !== staffId) {
    return { success: false, error: 'Mevcut şifre hatalı' };
  }
  try {
    await assertHavzanPasswordAvailable(staffId, newPassword);
  } catch (err) {
    return { success: false, error: err.message };
  }
  const ref = doc(requireMainDb(), 'staff', String(staffId));
  await updateDoc(ref, { password: newPassword.toString(), updatedAt: new Date().toISOString() });
  return { success: true };
}

export async function updateStaffMemberRoles(branchKey, staffId, roles) {
  const db = requireMainDb();
  const id = String(staffId);
  const timestamp = new Date().toISOString();

  let isAdmin = !!roles.is_admin;
  let isBoss = !!roles.is_boss;
  let isManager = !!roles.is_manager;
  let isChef = branchKey === 'makara' ? !!roles.is_chef : false;

  if (isManager) isChef = false;
  if (isChef) isManager = false;

  await updateDoc(doc(db, 'staff', id), {
    is_admin: isAdmin,
    is_boss: isBoss,
    is_manager: isManager,
    is_chef: isChef,
    updatedAt: timestamp,
  });

  try {
    const presenceRef = doc(db, 'staff_presence', id);
    const presenceSnap = await getDoc(presenceRef);
    if (presenceSnap.exists()) {
      await updateDoc(presenceRef, {
        is_admin: isAdmin,
        is_boss: isBoss,
        is_manager: isManager,
        is_chef: isChef,
      });
    }
  } catch {
    /* presence yoksa sorun değil */
  }

  return { success: true };
}

export async function deleteStaffMember(staffId, options = {}) {
  const { deletedBy, branchKey: branchKeyOpt } = options;
  const { refs, password, branchKey } = await collectStaffDocRefs(staffId);
  const branch = branchKeyOpt || branchKey || null;
  const allIds = [...new Set([String(staffId), ...refs.map((r) => r.id)])];

  await Promise.all(
    allIds.map((id) => writeStaffTombstone(id, { password, branchKey: branch, deletedBy }))
  );
  await purgeStaffArtifacts(allIds);
  return { success: true };
}

export async function updateStaffMemberProfile(staffId, { name, surname, password }) {
  const db = requireMainDb();
  const id = String(staffId);
  const trimmedName = (name ?? '').trim();
  const trimmedSurname = (surname ?? '').trim();

  if (!trimmedName || !trimmedSurname) {
    throw new Error('Ad ve soyad gerekli');
  }

  const patch = {
    name: trimmedName,
    surname: trimmedSurname,
    updatedAt: new Date().toISOString(),
  };

  const nextPassword = (password ?? '').toString().trim();
  if (nextPassword) {
    await assertHavzanPasswordAvailable(id, nextPassword);
    patch.password = nextPassword;
  }

  await updateDoc(doc(db, 'staff', id), patch);

  try {
    const presenceRef = doc(db, 'staff_presence', id);
    const presenceSnap = await getDoc(presenceRef);
    if (presenceSnap.exists()) {
      await updateDoc(presenceRef, {
        name: trimmedName,
        surname: trimmedSurname,
      });
    }
  } catch {
    /* presence yoksa sorun değil */
  }

  return { success: true };
}

export async function fetchCategories() {
  const snap = await getDocs(collection(requireMainDb(), 'categories'));
  return mapCategoryDocs(snap.docs);
}

function mapCategoryDocs(docs) {
  let cats = [];
  docs.forEach((d) => {
    const c = d.data();
    cats.push({
      id: typeof c.id === 'string' ? parseInt(c.id, 10) : c.id,
      name: c.name || '',
      order_index: c.order_index || 0,
    });
  });
  cats.sort((a, b) => (a.order_index - b.order_index) || (a.id - b.id));

  if (currentBranchKey === 'sultansomati') {
    cats = cats.filter((c) => {
      const n = Number(c.id);
      if (n === 999999 || n === -999) return false;
      const nm = (c.name && String(c.name).trim().toLowerCase()) || '';
      return nm !== 'yan ürünler' && nm !== 'yan urunler';
    });
  }
  return cats;
}

function resolveProductId(docSnap, data) {
  if (data.id != null && data.id !== '') {
    return typeof data.id === 'string' ? parseInt(data.id, 10) : data.id;
  }
  const fromDocId = Number(docSnap.id);
  if (Number.isFinite(fromDocId)) return fromDocId;
  return docSnap.id;
}

function mapProductDocs(docs, categoryId) {
  let products = [];
  docs.forEach((d) => {
    const p = d.data();
    const id = resolveProductId(d, p);
    products.push({
      id,
      firestoreDocId: d.id,
      name: p.name || '',
      price: Number(p.price) || 0,
      category_id: typeof p.category_id === 'string' ? parseInt(p.category_id, 10) : p.category_id,
      imageRaw: extractProductImageRaw(p),
      content: p.content || p.description || p.ingredients || '',
      calories: p.calories != null && p.calories !== '' ? String(p.calories) : (
        p.calorie != null && p.calorie !== '' ? String(p.calorie) : (
          p.calorie_info != null && p.calorie_info !== '' ? String(p.calorie_info) : ''
        )
      ),
      detailsEditedManually: !!p.detailsEditedManually,
      stock: p.stock,
      trackStock: p.trackStock || p.track_stock || false,
    });
  });
  if (categoryId) {
    products = products.filter((p) => p.category_id === categoryId);
  }
  return products;
}

/** Firestore ürün dokümanından görsel ham verisini çıkarır */
export function extractProductImageRaw(p) {
  if (!p) return null;
  const raw =
    p.image_base64 ||
    p.imageBase64 ||
    p.image ||
    p.image_url ||
    p.imageUrl ||
    null;
  if (raw == null || raw === '') return null;
  return typeof raw === 'string' ? raw : String(raw);
}

export async function fetchProducts(categoryId) {
  const snap = await getDocs(collection(requireMainDb(), 'products'));
  return mapProductDocs(snap.docs, categoryId);
}

async function resolveProductDocRef(productId, firestoreDocId) {
  const db = requireMainDb();
  const idStr = String(productId);

  if (firestoreDocId) {
    const byDocId = doc(db, 'products', String(firestoreDocId));
    const byDocSnap = await getDoc(byDocId);
    if (byDocSnap.exists()) return byDocId;
  }

  const snap = await getDocs(collection(db, 'products'));
  for (const d of snap.docs) {
    const data = d.data();
    const pid = resolveProductId(d, data);
    if (String(pid) === idStr) return d.ref;
  }

  const directRef = doc(db, 'products', idStr);
  const directSnap = await getDoc(directRef);
  if (directSnap.exists()) return directRef;

  return null;
}

/** Müdür paneli — ürün adı, fiyat, içerik, kalori, görsel güncelleme */
export async function updateProductRecord(productId, fields = {}, meta = {}) {
  const ref = await resolveProductDocRef(productId, meta.firestoreDocId);
  if (!ref) throw new Error('Ürün bulunamadı');

  const timestamp = new Date().toISOString();
  const patch = { updatedAt: timestamp };

  if (fields.name != null) {
    const name = String(fields.name).trim();
    if (!name) throw new Error('Ürün adı gerekli');
    patch.name = name;
  }
  if (fields.price != null) {
    const price = Number(fields.price);
    if (!Number.isFinite(price) || price < 0) throw new Error('Geçerli bir fiyat girin');
    patch.price = price;
  }
  if (fields.content != null) {
    const text = String(fields.content).trim();
    patch.content = text;
    // Masaüstü POS `description` alanını da okuyor
    patch.description = text;
    patch.ingredients = text;
    patch.detailsEditedManually = true;
    patch.pwaDetailsUpdatedAt = timestamp;
  }
  if (fields.calories != null) {
    const text = String(fields.calories).trim();
    patch.calories = text;
    patch.calorie = text;
    patch.calorie_info = text;
    patch.detailsEditedManually = true;
    patch.pwaDetailsUpdatedAt = timestamp;
  }
  if (fields.image_base64 !== undefined) {
    const imageValue = fields.image_base64;
    patch.image_base64 = imageValue;
    patch.image = imageValue;
    patch.detailsEditedManually = true;
    patch.pwaDetailsUpdatedAt = timestamp;
  }

  try {
    await updateDoc(ref, patch);
  } catch (err) {
    const code = err?.code || '';
    const msg = String(err?.message || '');
    if (code === 'permission-denied' || msg.includes('permission')) {
      throw new Error(
        'Firestore yazma izni yok (rules). Console → makara-16344 / ilgili şube → Firestore Rules içinde products için write açık olmalı.'
      );
    }
    throw err;
  }

  const verifySnap = await getDoc(ref);
  if (!verifySnap.exists()) throw new Error('Kayıt doğrulanamadı');

  if (fields.content != null) {
    const saved = (verifySnap.data().content || verifySnap.data().description || '').trim();
    const expected = String(fields.content).trim();
    if (saved !== expected) {
      throw new Error('İçerik kaydedildi ancak sunucudan okunamadı — masaüstü senkronu kontrol edin');
    }
  }
  if (fields.calories != null) {
    const saved = String(verifySnap.data().calories || verifySnap.data().calorie || '').trim();
    const expected = String(fields.calories).trim();
    if (saved !== expected) {
      throw new Error('Kalori kaydedildi ancak sunucudan okunamadı — masaüstü senkronu kontrol edin');
    }
  }

  return { success: true, firestoreDocId: ref.id };
}

/** Tüm ürünlere ürün adına göre profesyonel içerik/kalori yazar */
export async function seedAllProductDetailsFromFirestore(options = {}) {
  const { force = false } = options;
  const db = requireMainDb();

  const [productSnap, categorySnap] = await Promise.all([
    getDocs(collection(db, 'products')),
    getDocs(collection(db, 'categories')),
  ]);

  const categoryMap = new Map();
  categorySnap.docs.forEach((d) => {
    const data = d.data();
    const rawId = data.id != null ? data.id : d.id;
    const id = typeof rawId === 'string' ? parseInt(rawId, 10) : rawId;
    const label = data.name || '';
    if (Number.isFinite(id)) categoryMap.set(id, label);
    categoryMap.set(String(id), label);
    categoryMap.set(d.id, label);
  });

  const timestamp = new Date().toISOString();
  const batches = [];
  let batch = writeBatch(db);
  let batchCount = 0;
  let updated = 0;
  let skipped = 0;

  for (const docSnap of productSnap.docs) {
    const data = docSnap.data();
    const name = (data.name || '').trim() || 'Ürün';
    const rawCategoryId = data.category_id;
    const categoryId =
      typeof rawCategoryId === 'string' ? parseInt(rawCategoryId, 10) : rawCategoryId;
    const categoryName =
      categoryMap.get(categoryId) ||
      categoryMap.get(String(categoryId)) ||
      categoryMap.get(docSnap.id) ||
      'Menü';

    const existingContent = (data.content || data.description || data.ingredients || '').trim();
    const existingCalories = String(data.calories || data.calorie || data.calorie_info || '').trim();
    const isLegacy = isLegacyGenericContent(existingContent);
    const manuallyEdited = !!data.detailsEditedManually;

    if (!force && manuallyEdited) {
      skipped += 1;
      continue;
    }

    // force=false: yalnızca eksik alanları doldur; elle girilen kalori/içeriği ASLA ezme
    const needContent = force || !existingContent || isLegacy;
    const needCalories = force || !existingCalories;

    if (!needContent && !needCalories) {
      skipped += 1;
      continue;
    }

    const profile = buildProductDetailProfile(name, categoryName);
    const seedPatch = { updatedAt: timestamp };
    if (needContent) {
      seedPatch.content = profile.content;
      seedPatch.description = profile.content;
      seedPatch.ingredients = profile.content;
    }
    if (needCalories) {
      seedPatch.calories = profile.calories;
      seedPatch.calorie = profile.calories;
      seedPatch.calorie_info = profile.calories;
    }

    batch.update(docSnap.ref, seedPatch);
    batchCount += 1;
    updated += 1;

    if (batchCount >= 450) {
      batches.push(batch);
      batch = writeBatch(db);
      batchCount = 0;
    }
  }

  if (batchCount > 0) batches.push(batch);
  for (const b of batches) {
    await b.commit();
  }

  return { updated, skipped, total: productSnap.docs.length };
}

/** @deprecated — seedAllProductDetailsFromFirestore kullanın */
export async function seedMissingProductDetails(products, categories) {
  return seedAllProductDetailsFromFirestore({ force: false });
}

/** Kasa/masaüstünden eklenen ürünler dahil katalog canlı senkronu */
export function subscribeCatalog(onUpdate) {
  if (!isFirebaseReady()) return () => {};

  const db = requireMainDb();
  let categories = [];
  let products = [];
  let hasCategories = false;
  let hasProducts = false;

  const emit = () => {
    if (!hasCategories || !hasProducts) return;
    onUpdate({ categories, products });
  };

  const unsubCategories = onSnapshot(
    collection(db, 'categories'),
    (snap) => {
      categories = mapCategoryDocs(snap.docs);
      hasCategories = true;
      emit();
    },
    (err) => {
      // Kota dolu / bağlantı yok: boş liste gönderme, mevcut katalog ve önbellek korunur
      console.error('categories snapshot error:', err);
    }
  );

  const unsubProducts = onSnapshot(
    collection(db, 'products'),
    (snap) => {
      products = mapProductDocs(snap.docs);
      hasProducts = true;
      emit();
    },
    (err) => {
      // Kota dolu / bağlantı yok: boş liste gönderme, mevcut katalog ve önbellek korunur
      console.error('products snapshot error:', err);
    }
  );

  return () => {
    unsubCategories();
    unsubProducts();
  };
}

function mapFirestoreSaleDoc(docSnap) {
  const data = docSnap.data();
  return {
    firestoreId: docSnap.id,
    sale_id: data.sale_id ?? null,
    total_amount: data.total_amount ?? 0,
    payment_method: data.payment_method ?? null,
    sale_date: data.sale_date ?? null,
    sale_time: data.sale_time ?? null,
    staff_name: data.staff_name ?? null,
    table_name: data.table_name ?? null,
    table_order_id: data.table_order_id ?? null,
    items: data.items ?? null,
    items_array: Array.isArray(data.items_array) ? data.items_array : [],
    created_at: data.created_at ?? null,
  };
}

/** Masaüstü POS'un Firestore `sales` koleksiyonundan satış kayıtları */
export async function fetchFirestoreSales(options = {}) {
  const { limitCount = 2000 } = options;
  const db = requireMainDb();
  const salesCol = collection(db, 'sales');

  try {
    const q = query(salesCol, orderBy('created_at', 'desc'), limit(limitCount));
    const snap = await getDocs(q);
    return snap.docs.map(mapFirestoreSaleDoc);
  } catch (err) {
    console.warn('sales orderBy(created_at) başarısız, tam tarama deneniyor:', err);
    const snap = await getDocs(salesCol);
    const rows = snap.docs.map(mapFirestoreSaleDoc);
    rows.sort((a, b) => {
      const ta = parseSaleDateTimeForSort(a);
      const tb = parseSaleDateTimeForSort(b);
      return tb - ta;
    });
    return rows.slice(0, limitCount);
  }
}

function parseSaleDateTimeForSort(sale) {
  if (sale?.sale_date) {
    const parts = String(sale.sale_date).split('.');
    if (parts.length === 3) {
      const [d, m, y] = parts.map((x) => parseInt(x, 10));
      const t = (sale.sale_time || '00:00:00').split(':').map((x) => parseInt(x, 10));
      return new Date(y, m - 1, d, t[0] || 0, t[1] || 0, t[2] || 0).getTime();
    }
  }
  if (sale?.created_at?.toDate) return sale.created_at.toDate().getTime();
  if (sale?.created_at?.seconds) return sale.created_at.seconds * 1000;
  return 0;
}

export function subscribeTables(branchKey, onUpdate) {
  if (branchKey !== 'makarasur' || !isFirebaseReady()) {
    console.warn('subscribeTables: Suriçi Firebase henüz hazır değil');
    return () => {};
  }

  cleanupListeners();

  const base = buildBaseTables(branchKey);
  const firestoreMap = {};
  const apply = () => onUpdate(mergeFirestoreTables(base, firestoreMap));
  const db = requireTablesDb();

  tablesUnsub = onSnapshot(
    collection(db, 'tables'),
    (snap) => {
      for (const key of Object.keys(firestoreMap)) delete firestoreMap[key];
      snap.forEach((d) => {
        firestoreMap[d.id] = d.data();
      });
      apply();
    },
    (err) => {
      console.error('tables snapshot error:', err);
      apply();
    }
  );

  apply();

  return () => {
    if (tablesUnsub) {
      try { tablesUnsub(); } catch { /* */ }
      tablesUnsub = null;
    }
  };
}

export function subscribeBroadcasts(onMessage) {
  if (!isFirebaseReady()) return () => {};

  if (broadcastsUnsub) {
    try { broadcastsUnsub(); } catch { /* */ }
  }

  const db = requireMainDb();
  const q = query(collection(db, 'broadcasts'), orderBy('created_at', 'desc'), limit(1));
  let initialized = false;

  broadcastsUnsub = onSnapshot(q, (snap) => {
    if (!initialized) {
      initialized = true;
      return;
    }
    snap.docChanges().forEach((change) => {
      if (change.type === 'added') {
        const d = change.doc.data();
        onMessage({ message: d.message, date: d.date, time: d.time });
      }
    });
  });

  return () => {
    if (broadcastsUnsub) {
      try { broadcastsUnsub(); } catch { /* */ }
      broadcastsUnsub = null;
    }
  };
}

function mapTableOrderItems(data) {
  if (!data || !data.is_occupied || !Array.isArray(data.items)) return [];
  return data.items.map((item, idx) => ({
    id: item.id || idx,
    order_id: data.order_id,
    product_id: item.product_id,
    product_name: item.product_name,
    quantity: item.quantity,
    price: item.price,
    isGift: item.isGift,
    staff_id: item.staff_id ?? null,
    staff_name: item.staff_name ?? null,
    item_note: item.item_note,
  }));
}

function suriciTableRefs(tableId) {
  const refs = [doc(requireTablesDb(), 'tables', tableId)];
  const n = Number(String(tableId).replace('outside-', ''));
  const legacyIndex = String(tableId).startsWith('outside-') ? MAKARA_SURICI_OUTSIDE.indexOf(n) : -1;
  if (legacyIndex >= 0) refs.push(doc(requireTablesDb(), 'tables', `outside-${legacyIndex + 1}`));
  return refs;
}

function pickSuriciTableItems(values) {
  const active = values.find((v) => v?.is_occupied && Array.isArray(v.items) && v.items.length);
  return mapTableOrderItems(active);
}

export async function getTableOrderItems(tableId) {
  const snapshots = await Promise.all(suriciTableRefs(tableId).map((ref) => getDoc(ref)));
  return pickSuriciTableItems(snapshots.map((snap) => snap.data()));
}

export function subscribeTableOrderItems(tableId, onUpdate) {
  if (!tableId) return () => {};
  const refs = suriciTableRefs(tableId);
  const values = refs.map(() => null);
  const unsubs = refs.map((ref, index) => onSnapshot(
    ref,
    (snap) => {
      values[index] = snap.data();
      onUpdate(pickSuriciTableItems(values));
    },
    () => { values[index] = null; onUpdate(pickSuriciTableItems(values)); }
  ));
  return () => unsubs.forEach((unsub) => unsub());
}

export async function submitMobileOrder({ items, tableId, tableName, tableType, orderNote, staffId, staffName }) {
  const table = buildBaseTables('makarasur').find((t) => t.id === tableId);
  if (!table || table.type !== tableType) throw new Error('Geçersiz Suriçi masası');
  tableName = table.name;
  const totalAmount = items.reduce(
    (s, i) => s + (i.isGift ? 0 : (Number(i.price) || 0) * (Number(i.quantity) || 0)),
    0
  );

  const payload = {
    status: 'pending',
    branchKey: currentBranchKey,
    items: items.map((item) => ({
      id: item.id,
      name: item.name,
      price: item.price,
      quantity: item.quantity,
      category_id: item.category_id ?? null,
      isGift: item.isGift || false,
      isYanUrun: item.isYanUrun || false,
      extraNote: item.extraNote?.trim() || null,
    })),
    tableId,
    tableName,
    tableType,
    orderNote: orderNote || null,
    staffId,
    staffName,
    totalAmount,
    createdAt: serverTimestamp(),
    source: 'pwa',
  };

  const ref = await addDoc(collection(requireTablesDb(), 'mobile_orders'), payload);
  return { success: true, orderDocId: ref.id };
}

// ── Garson çağrıları (QR menü → tablecalls, ana DB) ─────────────────

const TABLE_CALLS_COLLECTION = 'tablecalls';
const TABLE_CALL_PUSH_LOG = 'table_call_push_log';
const ORDER_CALL_PUSH_LOG = 'order_call_push_log';

function sortTableCallsDesc(list) {
  return [...list].sort((a, b) => getTableCallSortTime(b) - getTableCallSortTime(a));
}

function matchesBranch(row, branchKey) {
  if (!branchKey) return true;
  if (!row.branchKey) return true;
  return row.branchKey === branchKey;
}

export function subscribeActiveTableCalls(branchKey, onUpdate) {
  if (!isFirebaseReady() || !branchKey) {
    onUpdate([]);
    return () => {};
  }

  const db = requireMainDb();
  const col = collection(db, TABLE_CALLS_COLLECTION);

  const applySnapshot = (snap) => {
    const rows = snap.docs
      .map((docSnap) => normalizeTableCall(docSnap))
      .filter((row) => matchesBranch(row, branchKey) && isPendingTableCallStatus(row.status));
    onUpdate(sortTableCallsDesc(rows));
  };

  const q = query(
    col,
    where('status', '==', 'pending'),
    orderBy('timestamp', 'desc'),
    limit(60)
  );

  let fallbackUnsub = null;
  const primaryUnsub = onSnapshot(
    q,
    applySnapshot,
    (err) => {
      console.warn('tablecalls indexed query failed, fallback scan:', err?.message || err);
      if (fallbackUnsub) return;
      fallbackUnsub = onSnapshot(query(col, limit(80)), applySnapshot, () => onUpdate([]));
    }
  );

  return () => {
    primaryUnsub();
    if (fallbackUnsub) fallbackUnsub();
  };
}

/** Bildirimler sekmesi — son garson çağrıları */
export function subscribeRecentTableCalls(branchKey, onUpdate) {
  if (!isFirebaseReady() || !branchKey) {
    onUpdate([]);
    return () => {};
  }

  const db = requireMainDb();
  const col = collection(db, TABLE_CALLS_COLLECTION);
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;

  return onSnapshot(
    query(col, orderBy('timestamp', 'desc'), limit(40)),
    (snap) => {
      const rows = snap.docs
        .map((docSnap) => normalizeTableCall(docSnap))
        .filter((row) => {
          if (!matchesBranch(row, branchKey)) return false;
          const ts = getTableCallSortTime(row);
          return ts === 0 || ts >= cutoff;
        });
      onUpdate(sortTableCallsDesc(rows));
    },
    () => onUpdate([])
  );
}

export function subscribeNewTableCalls(branchKey, onNewCall) {
  if (!isFirebaseReady() || !branchKey) return () => {};

  const seen = new Set();
  let initialized = false;

  return subscribeActiveTableCalls(branchKey, (calls) => {
    if (!initialized) {
      calls.forEach((call) => seen.add(call.id));
      initialized = true;
      return;
    }

    calls.forEach((call) => {
      if (seen.has(call.id)) return;
      seen.add(call.id);
      onNewCall(call);
    });
  });
}

export async function acknowledgeTableCall(callId, staff) {
  if (!callId || !staff?.id) {
    return { success: false, error: 'Eksik bilgi' };
  }

  const ref = doc(requireMainDb(), TABLE_CALLS_COLLECTION, callId);
  const staffEntry = {
    staffId: String(staff.id),
    staffName: `${staff.name || ''} ${staff.surname || ''}`.trim() || 'Personel',
    at: Date.now(),
  };

  await updateDoc(ref, {
    acknowledgedBy: arrayUnion(staffEntry),
    lastAcknowledgedAt: serverTimestamp(),
  });

  return { success: true };
}

export async function claimTableCallPushNotification(callId) {
  if (!callId || !isFirebaseReady()) return false;
  const ref = doc(requireMainDb(), TABLE_CALL_PUSH_LOG, String(callId));

  try {
    return await runTransaction(requireMainDb(), async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) return false;
      tx.set(ref, {
        callId: String(callId),
        sentAt: serverTimestamp(),
        source: 'pwa_relay',
      });
      return true;
    });
  } catch {
    return false;
  }
}

export async function claimOrderCallPushNotification(orderCallId) {
  if (!orderCallId || !isFirebaseReady()) return false;
  const ref = doc(requireMainDb(), ORDER_CALL_PUSH_LOG, String(orderCallId));

  try {
    return await runTransaction(requireMainDb(), async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) return false;
      tx.set(ref, {
        orderCallId: String(orderCallId),
        sentAt: serverTimestamp(),
        source: 'pwa_relay',
      });
      return true;
    });
  } catch {
    return false;
  }
}

const ORDER_CALLS_COLLECTION = 'OrderCalls';

function sortOrderCallsDesc(list) {
  return [...list].sort((a, b) => getOrderCallSortTime(b) - getOrderCallSortTime(a));
}

export function subscribeOrderCalls(branchKey, onUpdate) {
  if (!isFirebaseReady() || !branchKey) {
    onUpdate([]);
    return () => {};
  }

  const db = requireMainDb();
  const col = collection(db, ORDER_CALLS_COLLECTION);

  const applySnapshot = (snap) => {
    const rows = snap.docs
      .map((docSnap) => normalizeOrderCall(docSnap))
      .filter((row) => {
        if (row.branchKey && row.branchKey !== branchKey) return false;
        return isOrderCallRecord(row);
      });
    onUpdate(sortOrderCallsDesc(rows));
  };

  const q = query(
    col,
    where('branchKey', '==', branchKey),
    where('status', '==', 'pending'),
    where('type', '==', 'table_order'),
    orderBy('timestamp', 'desc'),
    limit(80)
  );

  let fallbackUnsub = null;
  const primaryUnsub = onSnapshot(
    q,
    applySnapshot,
    (err) => {
      console.warn('OrderCalls indexed query failed, fallback scan:', err?.message || err);
      if (fallbackUnsub) return;
      const fallbackQ = query(col, where('branchKey', '==', branchKey), limit(120));
      fallbackUnsub = onSnapshot(fallbackQ, applySnapshot, () => onUpdate([]));
    }
  );

  return () => {
    primaryUnsub();
    if (fallbackUnsub) fallbackUnsub();
  };
}

export function subscribeNewOrderCalls(branchKey, onNewOrderCall) {
  if (!isFirebaseReady() || !branchKey) return () => {};

  const seen = new Set();
  let initialized = false;

  return subscribeOrderCalls(branchKey, (calls) => {
    if (!initialized) {
      calls.forEach((call) => seen.add(call.id));
      initialized = true;
      return;
    }

    calls.forEach((call) => {
      if (seen.has(call.id)) return;
      seen.add(call.id);
      onNewOrderCall(call);
    });
  });
}

/** Bildirimler sekmesi — son QR masa siparişleri */
export function subscribeRecentOrderCalls(branchKey, onUpdate) {
  if (!isFirebaseReady() || !branchKey) {
    onUpdate([]);
    return () => {};
  }

  const db = requireMainDb();
  const col = collection(db, ORDER_CALLS_COLLECTION);
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;

  const applySnapshot = (snap) => {
    const rows = snap.docs
      .map((docSnap) => normalizeOrderCall(docSnap))
      .filter((row) => {
        if (row.branchKey && row.branchKey !== branchKey) return false;
        if (row.type && row.type !== 'table_order') return false;
        const ts = getOrderCallSortTime(row);
        return ts === 0 || ts >= cutoff;
      });
    onUpdate(sortOrderCallsDesc(rows));
  };

  const q = query(col, where('branchKey', '==', branchKey), orderBy('timestamp', 'desc'), limit(40));

  let fallbackUnsub = null;
  const primaryUnsub = onSnapshot(
    q,
    applySnapshot,
    () => {
      if (fallbackUnsub) return;
      fallbackUnsub = onSnapshot(query(col, where('branchKey', '==', branchKey), limit(60)), applySnapshot, () => onUpdate([]));
    }
  );

  return () => {
    primaryUnsub();
    if (fallbackUnsub) fallbackUnsub();
  };
}

export async function approveOrderCall(orderCall, staff, table) {
  if (!orderCall?.id || !staff?.id || !table?.id) {
    return { success: false, error: 'Eksik sipariş veya masa bilgisi' };
  }
  if (!Array.isArray(orderCall.items) || orderCall.items.length === 0) {
    return { success: false, error: 'Siparişte ürün yok' };
  }

  const callRef = doc(requireMainDb(), ORDER_CALLS_COLLECTION, orderCall.id);
  await updateDoc(callRef, {
    status: 'processing',
    processingBy: String(staff.id),
    processingAt: serverTimestamp(),
  });

  try {
    const queueResult = await submitMobileOrder({
      items: orderCall.items.map((item) => ({
        id: item.id,
        name: item.name,
        price: item.price,
        quantity: item.quantity,
        category_id: item.category_id ?? null,
        isGift: item.isGift || false,
        isYanUrun: item.isYanUrun || false,
        extraNote: item.extraNote?.trim() || null,
      })),
      tableId: table.id,
      tableName: table.name,
      tableType: table.type,
      orderNote: orderCall.orderNote || null,
      staffId: staff.id,
      staffName: `${staff.name} ${staff.surname}`,
    });

    if (!queueResult?.success) {
      await updateDoc(callRef, { status: 'pending' });
      return { success: false, error: 'Sipariş kuyruğa eklenemedi' };
    }

    await deleteDoc(callRef);
    return { success: true, orderDocId: queueResult.orderDocId };
  } catch (err) {
    try {
      await updateDoc(callRef, { status: 'pending' });
    } catch {
      /* ignore */
    }
    return { success: false, error: err.message || 'Onaylama başarısız' };
  }
}

export async function cancelOrderCall(orderCallId) {
  if (!orderCallId) return { success: false, error: 'Kayıt bulunamadı' };
  await deleteDoc(doc(requireMainDb(), ORDER_CALLS_COLLECTION, orderCallId));
  return { success: true };
}

const MOBILE_QUEUE_COLLECTION = 'mobile_orders';

export async function submitMobileAction(action) {
  const payload = {
    ...action,
    status: 'pending',
    branchKey: 'makarasur',
    source: 'pwa',
    queueKind: 'action',
    createdAt: serverTimestamp(),
  };
  const ref = await addDoc(collection(requireTablesDb(), MOBILE_QUEUE_COLLECTION), payload);
  return { success: true, actionDocId: ref.id };
}

function resolveMobileActionWait(data) {
  if (!data) return null;
  if (data.status === 'processed') {
    return { success: true, result: data.result || null };
  }
  if (data.status === 'failed') {
    return {
      success: false,
      error: friendlyMobileActionError(data.error),
      requiresReason: !!data.requiresReason,
    };
  }
  return null;
}

/** Kasa yeni bir işlemi henüz tanımıyorsa (güncellenmemiş) anlaşılır mesaj */
function friendlyMobileActionError(error) {
  const msg = String(error || '').trim();
  if (!msg) return 'İşlem başarısız';
  if (/^Bilinmeyen işlem türü/i.test(msg)) {
    return 'Kasa uygulaması bu özellik için henüz güncellenmedi. Kasayı kapatıp açın (yeni sürümü kurar), sonra tekrar deneyin.';
  }
  return msg;
}

export function waitForMobileAction(actionDocId, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const ref = doc(requireTablesDb(), MOBILE_QUEUE_COLLECTION, actionDocId);
    let unsub = () => {};
    let processingStartedAt = null;
    const PROCESSING_LIMIT_MS = 25000;
    const POLL_MS = 2000;

    const cleanup = () => {
      clearTimeout(timer);
      clearInterval(pollTimer);
      try { unsub(); } catch { /* */ }
    };

    const finish = (value) => {
      cleanup();
      resolve(value);
    };

    const fail = (err) => {
      cleanup();
      reject(err);
    };

    const handleData = (data) => {
      if (!data) return;

      if (data.status === 'processing') {
        if (!processingStartedAt) processingStartedAt = Date.now();
        else if (Date.now() - processingStartedAt > PROCESSING_LIMIT_MS) {
          finish({
            success: false,
            error: 'Masaüstü uygulama yanıt vermedi. Uygulamanın açık olduğundan emin olun.',
          });
        }
        return;
      }

      processingStartedAt = null;
      const outcome = resolveMobileActionWait(data);
      if (outcome) finish(outcome);
    };

    const timer = setTimeout(() => {
      fail(new Error('İşlem zaman aşımına uğradı. Masaüstü uygulama açık ve doğru şubede mi?'));
    }, timeoutMs);

    const pollTimer = setInterval(() => {
      getDoc(ref)
        .then((snap) => handleData(snap.data()))
        .catch(() => {});
    }, POLL_MS);

    unsub = onSnapshot(
      ref,
      (snap) => handleData(snap.data()),
      (err) => fail(err)
    );
  });
}

export async function submitAndWaitMobileAction(action, timeoutMs = 45000) {
  const { actionDocId } = await submitMobileAction(action);
  return waitForMobileAction(actionDocId, timeoutMs);
}

export function cleanupFirebase() {
  stopStaffPresence(true);
  cleanupListeners();
}

// ── Personel çevrimiçi durumu (staff_presence) ───────────────────────────────

export async function touchStaffPresence(staff, branchKey, isOnline = true) {
  if (!staff?.id || !branchKey || !mainDb) return;
  const ref = doc(requireMainDb(), 'staff_presence', String(staff.id));
  const viewing = isOnline ? presenceViewingTable : null;
  await setDoc(
    ref,
    {
      staffId: staff.id,
      name: staff.name || '',
      surname: staff.surname || '',
      is_manager: !!staff.is_manager,
      is_chef: !!staff.is_chef,
      is_admin: !!staff.is_admin,
      is_boss: !!staff.is_boss,
      branchKey,
      isOnline,
      viewingTableId: viewing?.tableId ?? null,
      viewingTableName: viewing?.tableName ?? null,
      lastSeenAt: serverTimestamp(),
      clientTime: new Date().toISOString(),
    },
    { merge: true }
  );
}

/** Hangi masaya bakıldığını diğer personelle paylaş */
export function setStaffPresenceViewingTable(viewing) {
  presenceViewingTable = viewing;
  if (presenceStaffRef && presenceBranchKey) {
    touchStaffPresence(presenceStaffRef, presenceBranchKey, true).catch(() => {});
  }
}

export function startStaffPresence(staff, branchKey) {
  stopStaffPresence(false);
  presenceStaffRef = staff;
  presenceBranchKey = branchKey;

  const ping = () => touchStaffPresence(staff, branchKey, true).catch(() => {});
  ping();
  presenceHeartbeat = setInterval(ping, PRESENCE_HEARTBEAT_MS);

  presenceVisibilityHandler = () => {
    if (document.visibilityState === 'hidden') {
      touchStaffPresence(staff, branchKey, false).catch(() => {});
    } else {
      ping();
    }
  };
  document.addEventListener('visibilitychange', presenceVisibilityHandler);

  presencePageHideHandler = () => {
    touchStaffPresence(staff, branchKey, false).catch(() => {});
  };
  window.addEventListener('pagehide', presencePageHideHandler);
}

export function stopStaffPresence(markOffline = true) {
  if (presenceHeartbeat) {
    clearInterval(presenceHeartbeat);
    presenceHeartbeat = null;
  }
  if (presenceVisibilityHandler) {
    document.removeEventListener('visibilitychange', presenceVisibilityHandler);
    presenceVisibilityHandler = null;
  }
  if (presencePageHideHandler) {
    window.removeEventListener('pagehide', presencePageHideHandler);
    presencePageHideHandler = null;
  }
  if (markOffline && presenceStaffRef && presenceBranchKey) {
    touchStaffPresence(presenceStaffRef, presenceBranchKey, false).catch(() => {});
  }
  presenceStaffRef = null;
  presenceBranchKey = null;
  presenceViewingTable = null;
}

export async function fetchBranchStaff(branchKey) {
  const deletionMap = await fetchStaffDeletionMap();
  const snap = await getDocs(collection(requireMainDb(), 'staff'));
  const list = [];
  const zombieIds = [];

  snap.forEach((d) => {
    const s = d.data();
    if (s.branchKey && s.branchKey !== branchKey) return;
    if (isStaffTombstoned(d.id, s.password, deletionMap) || s.deleted === true) {
      zombieIds.push(d.id);
      return;
    }
    list.push(mapStaffRecord(s, d.id));
  });

  if (zombieIds.length > 0) {
    purgeStaffArtifacts(zombieIds).catch(() => {});
  }

  return list.sort((a, b) =>
    `${a.name} ${a.surname}`.localeCompare(`${b.name} ${b.surname}`, 'tr')
  );
}

function isPresenceRecordOnline(data) {
  if (!data) return false;
  const lastMs =
    data.lastSeenAt?.toMillis?.() ??
    (data.clientTime ? new Date(data.clientTime).getTime() : 0);
  const recentlySeen = lastMs > 0 && Date.now() - lastMs < ONLINE_THRESHOLD_MS;
  return !!data.isOnline && recentlySeen;
}

export function subscribeStaffPresence(branchKey, onUpdate) {
  if (!isFirebaseReady()) return () => {};
  const db = requireMainDb();
  const q = query(collection(db, 'staff_presence'), where('branchKey', '==', branchKey));
  return onSnapshot(
    q,
    (snap) => {
      const map = new Map();
      snap.forEach((d) => {
        const data = d.data();
        const staffId = data.staffId ?? (Number.isFinite(Number(d.id)) ? Number(d.id) : d.id);
        map.set(staffId, { ...data, online: isPresenceRecordOnline(data) });
      });
      onUpdate(map);
    },
    () => onUpdate(new Map())
  );
}

// ── Ekip bildirimleri (yönetici → personel + yorumlar) ───────────────────────

const STAFF_ANNOUNCEMENTS = 'staff_announcements';

function timestampToMs(value) {
  if (!value) return null;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function mapStaffAnnouncement(docSnap) {
  const data = docSnap.data();
  return {
    id: docSnap.id,
    branchKey: data.branchKey,
    title: data.title || '',
    message: data.message || '',
    authorStaffId: data.authorStaffId,
    authorName: data.authorName || '',
    authorSurname: data.authorSurname || '',
    authorProfileImageSrc: data.authorProfileImageSrc || null,
    authorIsManager: !!data.authorIsManager,
    authorIsAdmin: !!data.authorIsAdmin,
    authorIsBoss: !!data.authorIsBoss,
    authorIsChef: !!data.authorIsChef,
    commentCount: data.commentCount || 0,
    readCount: data.readCount || 0,
    likeCount: data.likeCount || 0,
    createdAtMs: timestampToMs(data.createdAt),
  };
}

function mapAnnouncementLike(docSnap) {
  const data = docSnap.data();
  return {
    id: docSnap.id,
    staffId: data.staffId,
    staffName: data.staffName || '',
    staffSurname: data.staffSurname || '',
    profileImageSrc: data.profileImageSrc || null,
    isManager: !!data.isManager,
    isAdmin: !!data.isAdmin,
    isBoss: !!data.isBoss,
    isChef: !!data.isChef,
    likedAtMs: timestampToMs(data.likedAt),
  };
}

function mapAnnouncementRead(docSnap) {
  const data = docSnap.data();
  return {
    id: docSnap.id,
    staffId: data.staffId,
    staffName: data.staffName || '',
    staffSurname: data.staffSurname || '',
    profileImageSrc: data.profileImageSrc || null,
    isManager: !!data.isManager,
    isAdmin: !!data.isAdmin,
    isBoss: !!data.isBoss,
    isChef: !!data.isChef,
    readAtMs: timestampToMs(data.readAt),
  };
}

function mapAnnouncementComment(docSnap) {
  const data = docSnap.data();
  return {
    id: docSnap.id,
    announcementId: data.announcementId,
    parentCommentId: data.parentCommentId || null,
    replyToStaffName: data.replyToStaffName || '',
    replyToStaffSurname: data.replyToStaffSurname || '',
    staffId: data.staffId,
    staffName: data.staffName || '',
    staffSurname: data.staffSurname || '',
    profileImageSrc: data.profileImageSrc || null,
    isManager: !!data.isManager,
    isAdmin: !!data.isAdmin,
    isBoss: !!data.isBoss,
    isChef: !!data.isChef,
    isReply: !!data.parentCommentId,
    text: data.text || '',
    createdAtMs: timestampToMs(data.createdAt),
  };
}

export async function createStaffAnnouncement(branchKey, staff, { title, message }) {
  if (!branchKey || !staff?.id) throw new Error('Oturum gerekli');
  const trimmedMessage = (message || '').trim();
  if (!trimmedMessage) throw new Error('Mesaj gerekli');
  if (trimmedMessage.length > 1000) throw new Error('Mesaj en fazla 1000 karakter olabilir');

  const trimmedTitle = (title || '').trim();
  if (trimmedTitle.length > 120) throw new Error('Başlık en fazla 120 karakter olabilir');

  const db = requireMainDb();
  const docRef = await addDoc(collection(db, STAFF_ANNOUNCEMENTS), {
    branchKey,
    title: trimmedTitle || null,
    message: trimmedMessage,
    authorStaffId: staff.id,
    authorName: staff.name || '',
    authorSurname: staff.surname || '',
    authorProfileImageSrc: staff.profileImageSrc || null,
    authorIsManager: !!staff.is_manager,
    authorIsAdmin: !!staff.is_admin,
    authorIsBoss: !!staff.is_boss,
    authorIsChef: !!staff.is_chef,
    commentCount: 0,
    readCount: 0,
    likeCount: 0,
    createdAt: serverTimestamp(),
  });
  return { success: true, id: docRef.id };
}

export function subscribeStaffAnnouncements(branchKey, onUpdate) {
  if (!isFirebaseReady() || !branchKey) return () => {};
  const db = requireMainDb();
  const q = query(
    collection(db, STAFF_ANNOUNCEMENTS),
    where('branchKey', '==', branchKey)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map(mapStaffAnnouncement);
      list.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      onUpdate(list.slice(0, 50));
    },
    (err) => {
      console.error('staff_announcements snapshot error:', err);
      onUpdate([]);
    }
  );
}

export function subscribeAnnouncementComments(announcementId, onUpdate) {
  if (!isFirebaseReady() || !announcementId) return () => {};
  const db = requireMainDb();
  const q = query(
    collection(db, STAFF_ANNOUNCEMENTS, announcementId, 'comments')
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map(mapAnnouncementComment);
      list.sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0));
      onUpdate(list.slice(0, 200));
    },
    (err) => {
      console.error('announcement comments snapshot error:', err);
      onUpdate([]);
    }
  );
}

export function subscribeAnnouncementReads(announcementId, onUpdate) {
  if (!isFirebaseReady() || !announcementId) return () => {};
  const db = requireMainDb();
  const q = query(collection(db, STAFF_ANNOUNCEMENTS, announcementId, 'reads'));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map(mapAnnouncementRead);
      list.sort((a, b) => (b.readAtMs || 0) - (a.readAtMs || 0));
      onUpdate(list);
    },
    (err) => {
      console.error('announcement reads snapshot error:', err);
      onUpdate([]);
    }
  );
}

export async function markAnnouncementRead(announcementId, staff, authorStaffId) {
  if (!announcementId || !staff?.id) return { success: false, skipped: true };
  if (authorStaffId != null && String(staff.id) === String(authorStaffId)) {
    return { success: false, skipped: true };
  }

  const db = requireMainDb();
  const readRef = doc(db, STAFF_ANNOUNCEMENTS, announcementId, 'reads', String(staff.id));
  const existing = await getDoc(readRef);
  if (existing.exists()) return { success: true, alreadyRead: true };

  const announcementRef = doc(db, STAFF_ANNOUNCEMENTS, announcementId);
  await setDoc(readRef, {
    staffId: staff.id,
    staffName: staff.name || '',
    staffSurname: staff.surname || '',
    profileImageSrc: staff.profileImageSrc || null,
    isManager: !!staff.is_manager,
    isAdmin: !!staff.is_admin,
    isBoss: !!staff.is_boss,
    isChef: !!staff.is_chef,
    readAt: serverTimestamp(),
  });
  await updateDoc(announcementRef, { readCount: increment(1) });

  return { success: true };
}

export function subscribeAnnouncementLikes(announcementId, onUpdate) {
  if (!isFirebaseReady() || !announcementId) return () => {};
  const db = requireMainDb();
  const q = query(collection(db, STAFF_ANNOUNCEMENTS, announcementId, 'likes'));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map(mapAnnouncementLike);
      list.sort((a, b) => (b.likedAtMs || 0) - (a.likedAtMs || 0));
      onUpdate(list);
    },
    (err) => {
      console.error('announcement likes snapshot error:', err);
      onUpdate([]);
    }
  );
}

export async function fetchMyLikedAnnouncementIds(announcementIds, staffId) {
  if (!isFirebaseReady() || !staffId || !announcementIds?.length) return {};
  const db = requireMainDb();
  const entries = await Promise.all(
    announcementIds.map(async (id) => {
      const snap = await getDoc(
        doc(db, STAFF_ANNOUNCEMENTS, id, 'likes', String(staffId))
      );
      return [id, snap.exists()];
    })
  );
  return Object.fromEntries(entries);
}

export async function toggleAnnouncementLike(announcementId, staff) {
  if (!announcementId || !staff?.id) throw new Error('Oturum gerekli');

  const db = requireMainDb();
  const likeRef = doc(db, STAFF_ANNOUNCEMENTS, announcementId, 'likes', String(staff.id));
  const announcementRef = doc(db, STAFF_ANNOUNCEMENTS, announcementId);
  const existing = await getDoc(likeRef);

  if (existing.exists()) {
    await deleteDoc(likeRef);
    await updateDoc(announcementRef, { likeCount: increment(-1) });
    return { liked: false };
  }

  await setDoc(likeRef, {
    staffId: staff.id,
    staffName: staff.name || '',
    staffSurname: staff.surname || '',
    profileImageSrc: staff.profileImageSrc || null,
    isManager: !!staff.is_manager,
    isAdmin: !!staff.is_admin,
    isBoss: !!staff.is_boss,
    isChef: !!staff.is_chef,
    likedAt: serverTimestamp(),
  });
  await updateDoc(announcementRef, { likeCount: increment(1) });

  return { liked: true };
}

export async function addAnnouncementComment(announcementId, staff, text, options = {}) {
  if (!announcementId || !staff?.id) throw new Error('Oturum gerekli');
  const trimmed = (text || '').trim();
  if (!trimmed) throw new Error('Yorum gerekli');
  if (trimmed.length > 500) throw new Error('Yorum en fazla 500 karakter olabilir');

  const { parentCommentId, replyToStaffName, replyToStaffSurname } = options;

  if (parentCommentId && !canSendStaffAnnouncements(staff)) {
    throw new Error('Yanıt verme yetkiniz yok');
  }

  const db = requireMainDb();
  const announcementRef = doc(db, STAFF_ANNOUNCEMENTS, announcementId);

  await addDoc(collection(db, STAFF_ANNOUNCEMENTS, announcementId, 'comments'), {
    announcementId,
    parentCommentId: parentCommentId || null,
    replyToStaffName: replyToStaffName || null,
    replyToStaffSurname: replyToStaffSurname || null,
    staffId: staff.id,
    staffName: staff.name || '',
    staffSurname: staff.surname || '',
    profileImageSrc: staff.profileImageSrc || null,
    isManager: !!staff.is_manager,
    isAdmin: !!staff.is_admin,
    isBoss: !!staff.is_boss,
    isChef: !!staff.is_chef,
    text: trimmed,
    createdAt: serverTimestamp(),
  });

  await updateDoc(announcementRef, { commentCount: increment(1) });

  return { success: true };
}

export async function deleteStaffAnnouncement(announcementId, staff) {
  if (!announcementId || !staff?.id) throw new Error('Oturum gerekli');

  const db = requireMainDb();
  const announcementRef = doc(db, STAFF_ANNOUNCEMENTS, announcementId);
  const snap = await getDoc(announcementRef);

  if (!snap.exists()) throw new Error('Bildirim bulunamadı');

  const data = snap.data();
  if (String(data.authorStaffId) !== String(staff.id)) {
    throw new Error('Bu bildirimi silme yetkiniz yok');
  }

  const commentsSnap = await getDocs(
    collection(db, STAFF_ANNOUNCEMENTS, announcementId, 'comments')
  );
  const readsSnap = await getDocs(
    collection(db, STAFF_ANNOUNCEMENTS, announcementId, 'reads')
  );
  const likesSnap = await getDocs(
    collection(db, STAFF_ANNOUNCEMENTS, announcementId, 'likes')
  );

  const refs = [
    ...commentsSnap.docs.map((d) => d.ref),
    ...readsSnap.docs.map((d) => d.ref),
    ...likesSnap.docs.map((d) => d.ref),
    announcementRef,
  ];
  for (let i = 0; i < refs.length; i += 500) {
    const batch = writeBatch(db);
    refs.slice(i, i + 500).forEach((ref) => batch.delete(ref));
    await batch.commit();
  }

  return { success: true };
}

// ── Push bildirim token'ları ─────────────────────────────────────────────────

const STAFF_PUSH_TOKENS = 'staff_push_tokens';
const MAX_PUSH_TOKENS_PER_STAFF = 5;

export async function saveStaffPushToken(staffId, branchKey, token) {
  if (!staffId || !branchKey || !token) return { success: false };
  const db = requireMainDb();
  const ref = doc(db, STAFF_PUSH_TOKENS, String(staffId));
  const snap = await getDoc(ref);

  if (snap.exists()) {
    const existing = snap.data().tokens || [];
    if (existing.includes(token)) {
      return { success: true, unchanged: true, tokenCount: existing.length };
    }
    const merged = [...new Set([...existing, token])].slice(-MAX_PUSH_TOKENS_PER_STAFF);
    await updateDoc(ref, {
      branchKey,
      tokens: merged,
      updatedAt: serverTimestamp(),
    });
    return { success: true, tokenCount: merged.length };
  }

  await setDoc(ref, {
    staffId,
    branchKey,
    tokens: [token],
    updatedAt: serverTimestamp(),
  });
  return { success: true, tokenCount: 1 };
}

export async function getStaffPushRegistrationStatus(staffId) {
  const db = requireMainDb();
  const ref = doc(db, STAFF_PUSH_TOKENS, String(staffId));
  const snap = await getDoc(ref);
  const tokens = snap.exists() ? (snap.data().tokens || []) : [];
  return {
    staffRegistered: tokens.length > 0,
    staffTokenCount: tokens.length,
  };
}

export async function fetchStaffPushTokens(staffId) {
  if (staffId == null) return [];
  const db = requireMainDb();
  const snap = await getDoc(doc(db, STAFF_PUSH_TOKENS, String(staffId)));
  if (!snap.exists()) return [];
  return (snap.data()?.tokens || []).filter((t) => typeof t === 'string' && t.length > 20);
}

export async function fetchAdminPushTokens(branchKey) {
  const admins = (await fetchBranchStaff(branchKey)).filter((s) => s.is_admin);
  const tokens = new Set();
  await Promise.all(
    admins.map(async (admin) => {
      for (const token of await fetchStaffPushTokens(admin.id)) {
        tokens.add(token);
      }
    })
  );
  return [...tokens];
}

export async function fetchBranchPushTokens(branchKey) {
  const db = requireMainDb();
  const snap = await getDocs(
    query(collection(db, STAFF_PUSH_TOKENS), where('branchKey', '==', branchKey))
  );
  const tokens = new Set();
  snap.forEach((docSnap) => {
    for (const token of docSnap.data()?.tokens || []) {
      if (typeof token === 'string' && token.length > 20) tokens.add(token);
    }
  });
  return [...tokens];
}

export async function pruneInvalidPushTokens(branchKey, invalidTokens) {
  if (!branchKey || !invalidTokens?.length) return;
  const db = requireMainDb();
  const snap = await getDocs(
    query(collection(db, STAFF_PUSH_TOKENS), where('branchKey', '==', branchKey))
  );
  const removeSet = new Set(invalidTokens);
  const batch = writeBatch(db);
  let writes = 0;

  snap.forEach((docSnap) => {
    const current = docSnap.data()?.tokens || [];
    const next = current.filter((t) => !removeSet.has(t));
    if (next.length !== current.length) {
      batch.update(docSnap.ref, { tokens: next, updatedAt: serverTimestamp() });
      writes += 1;
    }
  });

  if (writes > 0) await batch.commit();
}

// ── Destek / geri bildirim (personel ↔ admin) ────────────────────────────────

const STAFF_SUPPORT_TICKETS = 'staff_support_tickets';

function mapSupportTicket(docSnap) {
  const data = docSnap.data();
  return {
    id: docSnap.id,
    branchKey: data.branchKey,
    staffId: data.staffId,
    staffName: data.staffName || '',
    staffSurname: data.staffSurname || '',
    staffProfileImageSrc: data.staffProfileImageSrc || null,
    category: data.category || 'issue',
    status: data.status || 'open',
    lastMessage: data.lastMessage || '',
    lastMessageAtMs: timestampToMs(data.lastMessageAt || data.updatedAt),
    createdAtMs: timestampToMs(data.createdAt),
    resolvedAtMs: timestampToMs(data.resolvedAt),
    resolvedByName: data.resolvedByName || '',
    needsAdminReply: !!data.needsAdminReply,
  };
}

function mapSupportMessage(docSnap) {
  const data = docSnap.data();
  return {
    id: docSnap.id,
    staffId: data.staffId,
    staffName: data.staffName || '',
    staffSurname: data.staffSurname || '',
    profileImageSrc: data.profileImageSrc || null,
    imageSrc: data.imageSrc || null,
    isAdmin: !!data.isAdmin,
    text: data.text || '',
    createdAtMs: timestampToMs(data.createdAt),
  };
}

function supportMessagePreview(text, imageSrc) {
  const trimmed = (text || '').trim();
  if (trimmed && imageSrc) return `${trimmed.slice(0, 180)} 📷`;
  if (trimmed) return trimmed.slice(0, 200);
  if (imageSrc) return '📷 Görsel';
  return '';
}

async function queueSupportResolvedPush(params) {
  try {
    const { notifySupportResolvedPush } = await import('./pushNotifications');
    await notifySupportResolvedPush(params);
  } catch (err) {
    console.warn('support resolved push failed:', err);
  }
}

async function queueSupportMessagePush(params) {
  try {
    const { notifySupportMessagePush } = await import('./pushNotifications');
    await notifySupportMessagePush(params);
  } catch (err) {
    console.warn('support push notify failed:', err);
  }
}

export async function createSupportTicket(branchKey, staff, { category, text, imageSrc = null }) {
  const trimmed = (text || '').trim();
  const image = imageSrc || null;
  if (!trimmed && !image) throw new Error('Mesaj veya görsel gerekli');

  const db = requireMainDb();
  const preview = supportMessagePreview(trimmed, image);
  const ticketRef = await addDoc(collection(db, STAFF_SUPPORT_TICKETS), {
    branchKey,
    staffId: staff.id,
    staffName: staff.name || '',
    staffSurname: staff.surname || '',
    staffProfileImageSrc: staff.profileImageSrc || null,
    category: category || 'issue',
    status: 'open',
    lastMessage: preview,
    lastMessageAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    needsAdminReply: true,
  });

  await addDoc(collection(db, STAFF_SUPPORT_TICKETS, ticketRef.id, 'messages'), {
    staffId: staff.id,
    staffName: staff.name || '',
    staffSurname: staff.surname || '',
    profileImageSrc: staff.profileImageSrc || null,
    isAdmin: !!staff.is_admin,
    text: trimmed,
    imageSrc: image,
    createdAt: serverTimestamp(),
  });

  queueSupportMessagePush({
    branchKey,
    ticketId: ticketRef.id,
    category: category || 'issue',
    messageText: trimmed || '📷 Görsel',
    hasImage: !!image,
    senderStaffId: staff.id,
    senderIsAdmin: !!staff.is_admin,
    senderName: `${staff.name || ''} ${staff.surname || ''}`.trim(),
    recipientStaffId: staff.id,
  });

  return ticketRef.id;
}

export function subscribeStaffSupportTickets(staffId, onUpdate) {
  if (!isFirebaseReady() || staffId == null) return () => {};
  const db = requireMainDb();
  const q = query(
    collection(db, STAFF_SUPPORT_TICKETS),
    where('staffId', '==', staffId)
  );

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map(mapSupportTicket);
      list.sort((a, b) => (b.lastMessageAtMs || 0) - (a.lastMessageAtMs || 0));
      onUpdate(list);
    },
    (err) => {
      console.error('support tickets snapshot error:', err);
      onUpdate([]);
    }
  );
}

export function subscribeBranchSupportTickets(branchKey, onUpdate) {
  if (!isFirebaseReady() || !branchKey) return () => {};
  const db = requireMainDb();
  const q = query(
    collection(db, STAFF_SUPPORT_TICKETS),
    where('branchKey', '==', branchKey)
  );

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map(mapSupportTicket);
      list.sort((a, b) => (b.lastMessageAtMs || 0) - (a.lastMessageAtMs || 0));
      onUpdate(list);
    },
    (err) => {
      console.error('branch support tickets snapshot error:', err);
      onUpdate([]);
    }
  );
}

export function subscribeSupportMessages(ticketId, onUpdate) {
  if (!isFirebaseReady() || !ticketId) return () => {};
  const db = requireMainDb();
  const q = query(
    collection(db, STAFF_SUPPORT_TICKETS, ticketId, 'messages'),
    orderBy('createdAt', 'asc')
  );

  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map(mapSupportMessage));
    },
    (err) => {
      console.error('support messages snapshot error:', err);
      onUpdate([]);
    }
  );
}

export async function sendSupportMessage(ticketId, staff, payload) {
  const normalized = typeof payload === 'string' ? { text: payload } : (payload || {});
  const trimmed = (normalized.text || '').trim();
  const image = normalized.imageSrc || null;
  if (!trimmed && !image) throw new Error('Mesaj veya görsel gerekli');

  const db = requireMainDb();
  const ticketRef = doc(db, STAFF_SUPPORT_TICKETS, ticketId);
  const ticketSnap = await getDoc(ticketRef);
  if (!ticketSnap.exists()) throw new Error('Konuşma bulunamadı');

  const ticket = ticketSnap.data();
  if (ticket.status === 'resolved') throw new Error('Bu konuşma kapatılmış');

  const isAdmin = !!staff.is_admin;

  if (!isAdmin && ticket.staffId !== staff.id) {
    throw new Error('Bu konuşmaya erişim yok');
  }

  await addDoc(collection(db, STAFF_SUPPORT_TICKETS, ticketId, 'messages'), {
    staffId: staff.id,
    staffName: staff.name || '',
    staffSurname: staff.surname || '',
    profileImageSrc: staff.profileImageSrc || null,
    isAdmin,
    text: trimmed,
    imageSrc: image,
    createdAt: serverTimestamp(),
  });

  await updateDoc(ticketRef, {
    lastMessage: supportMessagePreview(trimmed, image),
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    needsAdminReply: !isAdmin,
  });

  queueSupportMessagePush({
    branchKey: ticket.branchKey,
    ticketId,
    category: ticket.category || 'issue',
    messageText: trimmed || '📷 Görsel',
    hasImage: !!image,
    senderStaffId: staff.id,
    senderIsAdmin: isAdmin,
    senderName: `${staff.name || ''} ${staff.surname || ''}`.trim(),
    recipientStaffId: ticket.staffId,
  });
}

export async function resolveSupportTicket(ticketId, adminStaff) {
  if (!adminStaff?.is_admin) throw new Error('Yetki gerekli');

  const db = requireMainDb();
  const ticketRef = doc(db, STAFF_SUPPORT_TICKETS, ticketId);
  const ticketSnap = await getDoc(ticketRef);
  if (!ticketSnap.exists()) throw new Error('Konuşma bulunamadı');

  const ticket = ticketSnap.data();
  const resolvedByName = `${adminStaff.name || ''} ${adminStaff.surname || ''}`.trim();

  await updateDoc(ticketRef, {
    status: 'resolved',
    resolvedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    resolvedByName,
    needsAdminReply: false,
    lastMessage: 'Çözüldü',
  });

  queueSupportResolvedPush({
    branchKey: ticket.branchKey,
    ticketId,
    category: ticket.category || 'issue',
    resolverStaffId: adminStaff.id,
    ticketStaffId: ticket.staffId,
    resolvedByName,
  });
}

export { YAN_URUNLER_CATEGORY_ID, getBranchTheme };
