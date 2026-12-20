import { hardReloadWithCacheBust } from './serviceWorkerClient';
import { fetchRemoteBuildVersion, readLocalBuildVersion as readMetaBuildVersion } from './buildVersion';

const APP_VERSION_KEY = 'makara-app-version';
const MIGRATION_RELOAD_KEY = 'makara-cache-migrated';

function readStoredVersion() {
  try {
    return localStorage.getItem(APP_VERSION_KEY);
  } catch {
    return null;
  }
}

function writeStoredVersion(version) {
  try {
    localStorage.setItem(APP_VERSION_KEY, version);
  } catch {
    /* iOS gizli sekme / depolama kapalı */
  }
}

function resolveAppVersion(fallbackVersion) {
  return readMetaBuildVersion() || fallbackVersion || 'unknown';
}

async function purgeAllCaches() {
  try {
    if (!('caches' in window)) return;
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key).catch(() => false)));
  } catch {
    // Safari/iOS bazı PWA ve gizli sekme bağlamlarında CacheStorage'ı reddedebilir.
  }
}

async function unregisterAllServiceWorkers() {
  try {
    if (!('serviceWorker' in navigator)) return [];
    const registrations = await navigator.serviceWorker.getRegistrations();
    return await Promise.all(registrations.map((reg) => reg.unregister().catch(() => false)));
  } catch {
    // Service Worker erişimi engellense bile uygulamanın açılmasını durdurma.
    return [];
  }
}

function stripRecoveryParams(url) {
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete('reset-sw');
    parsed.searchParams.delete('_makara_v');
    return parsed.toString();
  } catch {
    return url.split('?')[0];
  }
}

/**
 * Eski /mobile/ SW, sürüm sıçraması veya reset-sw ile bozuk önbellek — güvenli sıfırlama.
 * iOS Safari CacheStorage/ServiceWorker erişimini reddederse uygulama yine açılır.
 */
export async function migrateServiceWorkerCache(fallbackVersion) {
  const appVersion = resolveAppVersion(fallbackVersion);
  const forceReset = new URLSearchParams(window.location.search).get('reset-sw') === '1';

  if (!('serviceWorker' in navigator)) {
    if (forceReset) {
      await purgeAllCaches();
      try {
        localStorage.removeItem(APP_VERSION_KEY);
      } catch {
        /* ignore */
      }
    }
    writeStoredVersion(appVersion);
    return;
  }

  if (forceReset) {
    await unregisterAllServiceWorkers();
    await purgeAllCaches();
    writeStoredVersion(appVersion);
    return;
  }

  const previousVersion = readStoredVersion();
  const versionChanged = !!previousVersion && previousVersion !== appVersion;

  let remoteVersion = null;
  try {
    remoteVersion = await fetchRemoteBuildVersion();
  } catch {
    /* offline */
  }

  const localMetaVersion = readMetaBuildVersion();
  const remoteMismatch = !!(remoteVersion && localMetaVersion && remoteVersion !== localMetaVersion);
  const storedMismatch = !!(remoteVersion && previousVersion && remoteVersion !== previousVersion);

  let registrations = [];
  try {
    registrations = await navigator.serviceWorker.getRegistrations();
  } catch {
    // Safari güvenlik kısıtlaması: temizleme kontrolünü atla, boot devam etsin.
    writeStoredVersion(remoteVersion || appVersion);
    return;
  }

  const isRootDeploy = !window.location.pathname.startsWith('/mobile');
  const hasLegacyScope = registrations.some((reg) => {
    try {
      const scopePath = new URL(reg.scope).pathname;
      return isRootDeploy && scopePath.includes('/mobile');
    } catch {
      return false;
    }
  });

  const shouldReset = versionChanged || remoteMismatch || storedMismatch || hasLegacyScope;
  if (!shouldReset) {
    writeStoredVersion(remoteVersion || appVersion);
    return;
  }

  try {
    const active = registrations.find((r) => r.active)?.active;
    active?.postMessage({ type: 'PURGE_CACHES' });
  } catch {
    /* ignore */
  }

  await unregisterAllServiceWorkers();
  await purgeAllCaches();
  writeStoredVersion(remoteVersion || appVersion);

  try {
    if (!sessionStorage.getItem(MIGRATION_RELOAD_KEY)) {
      sessionStorage.setItem(MIGRATION_RELOAD_KEY, '1');
      hardReloadWithCacheBust();
      return;
    }
    sessionStorage.removeItem(MIGRATION_RELOAD_KEY);
    window.location.replace(stripRecoveryParams(window.location.href));
  } catch {
    // sessionStorage da iOS'ta engellenebilir; sonsuz reload yerine normal açılışa izin ver.
    try {
      window.location.replace(stripRecoveryParams(window.location.href));
    } catch {
      /* boot devam eder */
    }
  }
}
