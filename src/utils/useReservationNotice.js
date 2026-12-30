import { useEffect, useState } from 'react';
import { doc, onSnapshot, setDoc, arrayUnion } from 'firebase/firestore';
import { istanbulDay, todaysReservations, reservationKey } from './bosnaReservations';

const localRead = key => {
  try { const value = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(value) ? value : []; }
  catch { return []; }
};

export function useReservationNotice(db, staffId, schedule) {
  const day = istanbulDay(schedule.now);
  const scope = db && staffId ? encodeURIComponent(String(staffId)) + '_' + day : '';
  const storageKey = 'bosna-reservation-read:' + scope;
  const [local, setLocal] = useState({ scope: '', keys: [] });
  const [remote, setRemote] = useState({ scope: '', keys: [], ready: false });
  useEffect(() => {
    if (!scope) return;
    setLocal({scope, keys: localRead(storageKey)});
    let alive = true;
    const ref = doc(db, 'bosna_reservation_ack', scope);
    const unsubscribe = onSnapshot(ref, snap => {
      if (alive) setRemote({scope, keys: Array.isArray(snap.data()?.seen) ? snap.data().seen : [], ready: true});
    }, () => { if (alive) setRemote({scope, keys: [], ready: true}); });
    return () => { alive = false; unsubscribe(); };
  }, [db, scope, storageKey]);
  const seen = new Set([...(local.scope === scope ? local.keys : []), ...(remote.scope === scope ? remote.keys : [])]);
  const pending = scope && local.scope === scope && remote.scope === scope && remote.ready && schedule.ready
    ? todaysReservations(schedule.rows, schedule.now).filter(r => !seen.has(reservationKey(r))) : [];
  const acknowledge = rows => {
    if (!scope || !rows.length) return;
    const keys = rows.map(reservationKey);
    const merged = [...new Set([...localRead(storageKey), ...seen, ...keys])];
    try { localStorage.setItem(storageKey, JSON.stringify(merged)); } catch {}
    setLocal({scope, keys: merged});
    setDoc(doc(db, 'bosna_reservation_ack', scope), { seen: arrayUnion(...keys), day }, {merge:true}).catch(() => {});
  };
  return { pending, acknowledge };
}
