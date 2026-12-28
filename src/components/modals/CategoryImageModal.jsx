import { useEffect, useRef, useState } from 'react';
import { BottomSheet } from '../ui/BottomSheet';
import { useAuth } from '../../context/AuthContext';
import { useBranch } from '../../context/BranchContext';
import { useApp } from '../../context/AppContext';
import { submitCategoryImage, waitForMobileAction } from '../../services/firebaseService';
import { canSendCategoryNote } from '../../utils/categoryNote';
import { prepareThermalImage } from '../../utils/thermalSketch';
import { registerAppBusyChecker } from '../../utils/appBusy';

export function CategoryImageModal({ open, onClose }) {
  const { staff } = useAuth();
  const { branchKey, theme } = useBranch();
  const { categories, showToast } = useApp();
  const [categoryId, setCategoryId] = useState('');
  const [image, setImage] = useState(null);
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');
  const inFlight = useRef(false);
  const fileInput = useRef(null);
  const allowed = canSendCategoryNote(staff, branchKey);
  const busy = ['preparing', 'sending', 'waiting'].includes(status);
  const locked = busy || status === 'unknown';
  const selected = categories.find((category) => String(category.id) === categoryId);
  const canSubmit = allowed && selected && image && !locked;

  useEffect(() => {
    if (!open && !inFlight.current) {
      setCategoryId('');
      setImage(null);
      setStatus('idle');
      setMessage('');
      if (fileInput.current) fileInput.current.value = '';
    }
  }, [open]);

  useEffect(() => registerAppBusyChecker(() => open && (inFlight.current || !!image)), [open, image]);

  async function choose(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !allowed || inFlight.current || locked) return;
    inFlight.current = true;
    setStatus('preparing');
    setMessage('');
    setImage(null);
    try {
      // Wait for one paint so the preparation message is visible even on slower phones.
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const prepared = await prepareThermalImage(file);
      setImage(prepared);
      setStatus('idle');
    } catch (error) {
      setStatus('error');
      setMessage(error?.message || 'Görsel hazırlanamadı.');
    } finally {
      inFlight.current = false;
    }
  }

  async function send(event) {
    event.preventDefault();
    if (!canSubmit || inFlight.current) return;
    inFlight.current = true;
    setStatus('sending');
    setMessage('');
    let actionDocId;
    try {
      const queued = await submitCategoryImage(staff, branchKey, categoryId, image);
      if (!queued?.actionDocId) {
        setStatus('unknown');
        setMessage('Gönderim onayı alınamadı. Tekrar göndermeden önce yazıcıyı kontrol edin.');
        return;
      }
      actionDocId = queued.actionDocId;
      setStatus('waiting');
      setMessage('Görsel kasanın yazdırma kuyruğuna alındı.');
      const result = await waitForMobileAction(actionDocId);
      if (result.success) {
        showToast('success', 'Görsel yazıcıya gönderildi', result.result?.categoryName || selected.name);
        setImage(null);
        setCategoryId('');
        setStatus('idle');
        onClose();
      } else if (/yanıt vermedi/i.test(result.error || '')) {
        setStatus('unknown');
        setMessage('Yazdırma onayı henüz gelmedi. Tekrar göndermeyin; önce yazıcıyı kontrol edin.');
      } else {
        setStatus('error');
        setMessage(result.error || 'Görsel yazdırılamadı.');
      }
    } catch (error) {
      setStatus(actionDocId ? 'unknown' : 'error');
      setMessage(actionDocId
        ? 'Yazdırma onayı henüz gelmedi. Tekrar göndermeyin; önce yazıcıyı kontrol edin.'
        : error?.message || 'Görsel gönderilemedi.');
    } finally {
      inFlight.current = false;
    }
  }

  return (
    <BottomSheet
      open={open && allowed}
      onClose={() => { if (!busy) onClose(); }}
      title="Görsel yazdır"
      subtitle="Galeriden seç, siyah-beyaz eskiz önizlemesini kontrol et ve kategori yazıcısına gönder."
      enableSwipeToClose={!busy}
      zIndexClass="z-[90]"
    >
      <form onSubmit={send} className="px-5 py-5 space-y-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div>
          <label htmlFor="category-image-category" className="block text-sm font-semibold text-slate-800 mb-2">Kategori</label>
          <select id="category-image-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}
            disabled={locked} required className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-base text-slate-900">
            <option value="">Kategori seçin</option>
            {categories.map((category) => (
              <option key={category.id} value={String(category.id)}>{category.name}</option>
            ))}
          </select>
          {!categories.length && <p className="mt-1 text-xs text-slate-500">Kategoriler yükleniyor.</p>}
        </div>
        <div>
          <input ref={fileInput} type="file" accept="image/*" onChange={choose} disabled={locked} className="hidden" aria-label="Galeriden görsel seç" />
          <button type="button" disabled={locked} onClick={() => fileInput.current?.click()}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-3.5 text-sm font-semibold text-slate-900 disabled:opacity-50">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16v12H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01" />
            </svg>
            {status === 'preparing' ? 'Eskiz hazırlanıyor…' : image ? 'Görseli değiştir' : 'Galeriden görsel seç'}
          </button>
        </div>
        {image && (
          <div className="bg-slate-100 rounded-2xl px-4 py-4">
            <p className="text-xs font-semibold text-slate-600 mb-3 text-center">Fiş önizlemesi</p>
            <div className="mx-auto bg-white shadow-sm max-w-[260px] w-full px-2 pt-2 pb-7">
              <img src={image.preview} alt="Siyah-beyaz termal eskiz" width={image.width} height={image.height}
                className="block mx-auto max-w-full max-h-[360px] object-contain" style={{ imageRendering: 'pixelated' }} />
            </div>
          </div>
        )}
        {message && <p role={status === 'error' ? 'alert' : 'status'} className={`rounded-xl p-3 text-sm ${status === 'error' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-900'}`}>{message}</p>}
        <button type="submit" disabled={!canSubmit} style={{ backgroundColor: theme.accentSolid }}
          className="w-full rounded-xl py-3.5 text-white font-bold disabled:opacity-45 active:scale-[0.98] transition">
          {status === 'sending' ? 'Gönderiliyor…' : status === 'waiting' ? 'Yazıcı onayı bekleniyor…' : 'Görseli yazdır'}
        </button>
        <button type="button" disabled={busy} onClick={onClose} className="w-full text-sm text-slate-600 py-2 disabled:opacity-40">Kapat</button>
      </form>
    </BottomSheet>
  );
}
