import { useEffect, useRef, useState } from 'react';
import { BottomSheet } from '../ui/BottomSheet';
import { useAuth } from '../../context/AuthContext';
import { useBranch } from '../../context/BranchContext';
import { useApp } from '../../context/AppContext';
import { submitCategoryNote, waitForMobileAction } from '../../services/firebaseService';
import { canSendCategoryNote, CATEGORY_NOTE_LIMIT } from '../../utils/categoryNote';
import { useKeyboardInset } from '../../hooks/useKeyboardInset';
import { registerAppBusyChecker } from '../../utils/appBusy';

export function CategoryNoteModal({ open, onClose }) {
  const { staff } = useAuth();
  const { branchKey, theme } = useBranch();
  const { categories, showToast } = useApp();
  const [categoryId, setCategoryId] = useState('');
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');
  const inFlight = useRef(false);
  const keyboardInset = useKeyboardInset();
  const allowed = canSendCategoryNote(staff, branchKey);
  const busy = status === 'sending' || status === 'waiting';
  const selected = categories.find((category) => String(category.id) === categoryId);
  const canSubmit = allowed && selected && note.trim() && !busy && status !== 'unknown';

  useEffect(() => {
    if (!open && !inFlight.current) {
      setCategoryId('');
      setNote('');
      setStatus('idle');
      setMessage('');
    }
  }, [open]);

  useEffect(() => registerAppBusyChecker(() => open && (inFlight.current || !!note.trim())), [open, note]);

  async function send(event) {
    event.preventDefault();
    if (!canSubmit || inFlight.current) return;
    inFlight.current = true;
    setStatus('sending');
    setMessage('');
    let actionDocId;
    try {
      document.activeElement?.blur?.();
      // Firestore writes may wait for a lost connection. Do not automatically send again.
      const queued = await submitCategoryNote(staff, branchKey, categoryId, note);
      if (!queued?.actionDocId) {
        setStatus('unknown');
        setMessage('Gönderim onayı alınamadı. Tekrar göndermeden önce yazıcıyı kontrol edin.');
        return;
      }
      actionDocId = queued.actionDocId;
      setStatus('waiting');
      setMessage('Not kasanın yazdırma kuyruğuna alındı.');
      const result = await waitForMobileAction(actionDocId);
      if (result.success) {
        showToast('success', 'Not yazıcıya gönderildi', result.result?.categoryName || selected.name);
        setStatus('idle');
        setNote('');
        setCategoryId('');
        onClose();
      } else if (/yanıt vermedi/i.test(result.error || '')) {
        setStatus('unknown');
        setMessage('Not kuyruğa alındı ancak yazdırma onayı henüz gelmedi. Tekrar göndermeyin.');
      } else {
        setStatus('error');
        setMessage(result.error || 'Not yazdırılamadı.');
      }
    } catch (error) {
      setStatus(actionDocId ? 'unknown' : 'error');
      setMessage(actionDocId
        ? 'Not kuyruğa alındı ancak yazdırma onayı henüz gelmedi. Tekrar göndermeyin.'
        : error?.message || 'Not gönderilemedi.');
    } finally {
      inFlight.current = false;
    }
  }

  return (
    <BottomSheet
      open={open && allowed}
      onClose={() => { if (!busy) onClose(); }}
      title="Not gönder"
      subtitle="Seçtiğiniz kategorinin yazıcısından ücret içermeyen müdür notu çıkar."
      bottomInset={keyboardInset}
      enableSwipeToClose={!busy}
      zIndexClass="z-[90]"
    >
      <form onSubmit={send} className="px-5 py-5 space-y-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div>
          <label htmlFor="category-note-category" className="block text-sm font-semibold text-slate-800 mb-2">Kategori</label>
          <select
            id="category-note-category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            disabled={busy || status === 'unknown'}
            required
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-base text-slate-900"
          >
            <option value="">Kategori seçin</option>
            {categories.map((category) => (
              <option key={category.id} value={String(category.id)}>{category.name}</option>
            ))}
          </select>
          {!categories.length && <p className="mt-1 text-xs text-slate-500">Kategoriler yükleniyor.</p>}
        </div>
        <div>
          <label htmlFor="category-note-text" className="block text-sm font-semibold text-slate-800 mb-2">Notunuz</label>
          <textarea
            id="category-note-text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={busy || status === 'unknown'}
            placeholder="Yazıcıdan çıkmasını istediğiniz notu yazın…"
            maxLength={CATEGORY_NOTE_LIMIT}
            rows={4}
            required
            className="block w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-base text-slate-900 resize-none"
          />
          <p className="text-right text-xs text-slate-400 mt-1">{note.length}/{CATEGORY_NOTE_LIMIT}</p>
        </div>
        {message && <p role={status === 'error' ? 'alert' : 'status'} className={`rounded-xl p-3 text-sm ${status === 'error' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-900'}`}>{message}</p>}
        <button
          type="submit"
          disabled={!canSubmit}
          style={{ backgroundColor: theme.accentSolid }}
          className="w-full rounded-xl py-3.5 text-white font-bold disabled:opacity-45 active:scale-[0.98] transition"
        >
          {status === 'sending' ? 'Gönderiliyor…' : status === 'waiting' ? 'Yazıcı onayı bekleniyor…' : 'Notu yazıcıya gönder'}
        </button>
        <button type="button" disabled={busy} onClick={onClose} className="w-full text-sm text-slate-600 py-2 disabled:opacity-40">Kapat</button>
      </form>
    </BottomSheet>
  );
}
