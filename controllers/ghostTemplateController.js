import axios from 'axios';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertOctagon,
  CheckCircle2,
  ChevronDown,
  HeadphonesIcon,
  Loader2,
  Radio,
  Pencil,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  Zap,
} from 'lucide-react';
import { ITEM_GIFS } from '../constants/itemGifs';
import { useEffect, useRef, useState } from 'react';
import { VoiceRecorder } from '../components/voiceOver';
import SaveToast from '../components/saveToast';

// ─── Helpers ──────────────────────────────────────────────────────────────────
const getTokenPayload = () => {
  const token = localStorage.getItem('token');
  if (!token) return null;
  try { return JSON.parse(atob(token.split('.')[1])); }
  catch { return null; }
};

const formatRp = (n) => {
  if (n === '' || n === null || n === undefined) return '–';
  return `Rp ${Number(n).toLocaleString('id-ID')}`;
};

const ALERT_ITEMS = [
  ...['🎁', '☕', '🌹', '💎'].map((emoji) => ({ emoji })),
  ...ITEM_GIFS.map((gif) => ({ gif })),
];

const PRESET_AMOUNTS = [
  { label: '10K',  value: 10000   },
  { label: '50K',  value: 50000   },
  { label: '100K', value: 100000  },
  { label: '500K', value: 500000  },
  { label: '1jt',  value: 1000000 },
];

const PRESET_MESSAGES = [
  'Mantap banget streamernya! 🔥',
  'GG bro, keep it up!',
  'Semangat terus, ditunggu konten selanjutnya!',
  'Test donasi dari admin 👑',
];

// ✅ Hapus 'video' (Video Langsung), sisakan image/gif dan youtube
const MEDIA_TYPES = [
  { value: 'image',   label: 'Gambar / GIF' },
  { value: 'youtube', label: 'YouTube' },
];

// ─── Template (disimpan di database) ─────────────────────────────────────────
const TEMPLATE_URL = 'https://server-taptiptup.web.id/api/ghost-templates';
const MAX_TEMPLATES = 5;
const authConfig = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
});

const itemKey = (item) => (item ? item.gif || item.emoji : null);

// ─── YouTube Helpers ───────────────────────────────────────────────────────────
const isYouTubeUrl = (url) => {
  if (!url) return false;
  return /^(https?:\/\/)?(www\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com)/i.test(url);
};

const getYouTubeEmbedUrl = (url, startSeconds = 0) => {
  if (!url) return '';
  let videoId = '';
  if (url.includes('youtu.be')) {
    videoId = url.split('youtu.be/')[1]?.split(/[?&]/)[0];
  } else {
    try {
      const urlObj = new URL(url);
      videoId = urlObj.searchParams.get('v') || '';
    } catch { /* fallback */ }
  }
  if (!videoId) return url;
  let embedUrl = `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=1`;
  if (startSeconds > 0) embedUrl += `&start=${startSeconds}`;
  return embedUrl;
};

// ─── YouTube Time Picker ───────────────────────────────────────────────────────
const YouTubeTimePicker = ({ startTime, onChange }) => {
  const total   = Math.floor(startTime || 0);
  const hours   = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;

  const setHours   = (h) => onChange(h * 3600 + minutes * 60 + seconds);
  const setMinutes = (m) => onChange(hours * 3600 + m * 60 + seconds);
  const setSeconds = (d) => onChange(hours * 3600 + minutes * 60 + d);

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      className="mt-3 p-4 bg-gradient-to-r from-yellow-50/70 to-orange-50/70 dark:from-yellow-900/30 dark:to-orange-900/30 border border-yellow-200 dark:border-yellow-800 rounded-[16px] space-y-3"
    >
      <p className="text-xs font-black text-yellow-700 dark:text-yellow-400 leading-none">
        Kustom Waktu Mulai Video
      </p>
      <p className="text-[10px] text-yellow-500 dark:text-yellow-400 font-medium">
        Video akan dimulai dari waktu yang kamu pilih
      </p>
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: 'Jam',   value: hours,   set: setHours,   max: 23 },
          { label: 'Menit', value: minutes, set: setMinutes, max: 59 },
          { label: 'Detik', value: seconds, set: setSeconds, max: 59 },
        ].map(({ label, value, set, max }) => (
          <div key={label} className="space-y-1">
            <label className="block text-[9px] font-black text-yellow-600 dark:text-yellow-400 uppercase tracking-wider text-center">
              {label}
            </label>
            <input
              type="number"
              min="0"
              max={max}
              value={value}
              onChange={(e) => set(Math.max(0, Math.min(max, parseInt(e.target.value) || 0)))}
              className="w-full p-2 text-center rounded-[16px] bg-white dark:bg-slate-800 border border-yellow-200 dark:border-yellow-700 focus:border-yellow-400 font-mono text-sm font-bold text-slate-700 dark:text-white outline-none"
            />
          </div>
        ))}
      </div>
      {/* Preview label waktu */}
      {(hours > 0 || minutes > 0 || seconds > 0) && (
        <p className="text-[10px] font-mono font-bold text-yellow-600 dark:text-yellow-400">
          Mulai dari: {String(hours).padStart(2, '0')}:{String(minutes).padStart(2, '0')}:{String(seconds).padStart(2, '0')}
        </p>
      )}
    </motion.div>
  );
};

// ─── Streamer Autocomplete ────────────────────────────────────────────────────
const StreamerSelect = ({ streamers, value, onChange, loading }) => {
  const [open, setOpen]     = useState(false);
  const [query, setQuery]   = useState('');
  const [active, setActive] = useState(0);
  const ref = useRef(null);
  const listRef = useRef(null);

  const selected = streamers.find((s) => s._id === value);
  const keyword = query.trim().toLowerCase().replace(/^@/, '');
  const results = streamers.filter((s) =>
    !keyword ||
    s.username?.toLowerCase().includes(keyword) ||
    s.email?.toLowerCase().includes(keyword)
  );

  const close = () => { setOpen(false); setQuery(''); setActive(0); };
  const pick = (s) => { onChange(s._id); close(); };

  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) close(); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const handleKeyDown = (e) => {
    if (e.key === 'Escape' || e.key === 'Tab') return close();
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, Math.max(results.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (open && results[active]) pick(results[active]);
    }
  };

  return (
    <div ref={ref} className="relative">
      <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-label="Cari streamer"
        autoComplete="off"
        value={open ? query : selected ? `@${selected.username}` : ''}
        placeholder={loading ? 'Memuat streamer...' : selected ? `@${selected.username}` : 'Ketik nama atau email streamer...'}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true); }}
        onKeyDown={handleKeyDown}
        className="w-full py-4 pl-11 pr-10 rounded-[16px] bg-slate-50 dark:bg-slate-800 border-2 border-slate-100 dark:border-slate-700 hover:border-blue-200 dark:hover:border-blue-700 focus:border-blue-400 dark:focus:border-blue-500 outline-none transition-all font-bold text-sm text-slate-700 dark:text-slate-200 placeholder:font-medium placeholder:text-slate-400"
      />
      <ChevronDown size={16} className={`absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none transition-transform ${open ? 'rotate-180' : ''}`} />

      <AnimatePresence>
        {open && (
          <motion.div
            ref={listRef}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className="absolute z-50 top-full mt-2 left-0 right-0 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-[16px] shadow-2xl max-h-60 overflow-y-auto"
          >
            {results.length === 0 ? (
              <div className="px-4 py-6 text-center text-sm text-slate-400 dark:text-slate-500 font-medium">
                Tidak ada streamer ditemukan
              </div>
            ) : (
              results.map((s, i) => (
                <button
                  key={s._id}
                  type="button"
                  tabIndex={-1}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(s)}
                  className={`cursor-pointer w-full flex items-center gap-3 px-4 py-3 text-left transition-colors ${
                    i === active ? 'bg-blue-50 dark:bg-blue-950/30' : ''
                  }`}
                >
                  <div className="w-8 h-8 rounded-[16px] bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center text-white text-xs font-black flex-shrink-0">
                    {s.username?.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-slate-800 dark:text-slate-100 truncate">@{s.username}</p>
                    {s.email && <p className="text-xs text-slate-400 dark:text-slate-500 truncate">{s.email}</p>}
                  </div>
                  {s._id === value && <CheckCircle2 size={14} className="ml-auto flex-shrink-0 text-blue-500" />}
                </button>
              ))
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

// ─── Log Entry ────────────────────────────────────────────────────────────────
const LogEntry = ({ entry }) => (
  <motion.div
    initial={{ opacity: 0, x: -12 }}
    animate={{ opacity: 1, x: 0 }}
    className="flex items-start gap-3 py-3 border-b border-slate-50 dark:border-slate-800 last:border-0"
  >
    <div className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${entry.status === 'ok' ? 'bg-emerald-400' : 'bg-red-400'}`} />
    <div className="min-w-0 flex-1">
      <p className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
        @{entry.streamer} — {formatRp(entry.amount)}
      </p>
      {entry.message && (
        <p className="text-[10px] text-slate-400 dark:text-slate-500 italic truncate">"{entry.message}"</p>
      )}
      <p className="text-[10px] text-slate-300 dark:text-slate-600 mt-0.5 font-mono">{entry.time}</p>
    </div>
    <span className={`text-[10px] font-black px-2 py-0.5 rounded-[16px] flex-shrink-0 ${
      entry.status === 'ok'
        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400'
        : 'bg-red-50 dark:bg-red-950/40 text-red-500 dark:text-red-400'
    }`}>
      {entry.status === 'ok' ? 'SENT' : 'ERR'}
    </span>
  </motion.div>
);

// ─── MAIN COMPONENT ───────────────────────────────────────────────────────────
const GhostAlertPage = () => {
  const payload = getTokenPayload();
  const isSuperAdmin = payload?.role === 'superAdmin' || payload?.role === 'streamerSuper';

  const [streamers, setStreamers]               = useState([]);
  const [loadingStreamers, setLoadingStreamers] = useState(false);
  const [sending, setSending]                   = useState(false);
  const [toast, setToast]                       = useState(null);
  const [log, setLog]                           = useState([]);

  // ✅ Tambah startTime untuk YouTube time picker
  const [startTime, setStartTime] = useState(0);
  const [item, setItem] = useState(null);   // null = nominal biasa
  const [itemName, setItemName] = useState('Hadiah');

  const [form, setForm] = useState({
    targetUserId: '',
    donorName:    'SuperAdmin 👑',
    amount:       50000,
    message:      '',
    mediaUrl:     '',
    mediaType:    'image', // default image/gif
    voiceUrl:     '',
  });

  const [templates, setTemplates]       = useState([]);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [editingId, setEditingId]       = useState(null);

  const sendingRef = useRef(false); // cegah klik ganda

  const showToast = (message, type = 'success', title = type === 'error' ? 'Gagal' : 'Berhasil') =>
    setToast({ id: Date.now(), open: true, type, title, message });
  const closeToast = () => setToast((prev) => prev && { ...prev, open: false });

  // Reset startTime kalau mediaUrl berubah atau bukan YouTube
  useEffect(() => {
    if (!isYouTubeUrl(form.mediaUrl)) setStartTime(0);
  }, [form.mediaUrl]);

  // Auto-set mediaType ke 'youtube' kalau URL adalah YouTube
  useEffect(() => {
    if (isYouTubeUrl(form.mediaUrl) && form.mediaType !== 'youtube') {
      setForm((prev) => ({ ...prev, mediaType: 'youtube' }));
    }
  }, [form.mediaUrl]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    setLoadingStreamers(true);
    axios
      .get(`${'https://server-taptiptup.web.id'}/api/midtrans/admin/users`, {
        params: { limit: 1000 },
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      })
      .then((res) => setStreamers(res.data?.users || res.data || []))
      .catch(() =>
        axios
          .get(`${'https://server-taptiptup.web.id'}/api/overlay/admin/streamers`, {
            headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
          })
          .then((res) => setStreamers(res.data || []))
          .catch(() => showToast('Gagal memuat daftar streamer', 'error'))
      )
      .finally(() => setLoadingStreamers(false));
  }, [isSuperAdmin]);

  const sendAlert = async (data) => {
    if (sendingRef.current) return;
    if (!data.targetUserId) return showToast('Pilih streamer target terlebih dahulu', 'error');
    const amount = Number(data.amount || 0);
    if (!Number.isFinite(amount) || amount < 0) return showToast('Nominal tidak valid', 'error');

    const mediaUrl = (data.mediaUrl || '').trim();
    const streamer = streamers.find((s) => s._id === data.targetUserId);
    const username = streamer?.username || data.username || data.targetUserId;
    const addLog = (status) => setLog((prev) => [{
      streamer: username,
      amount,
      message:  data.message,
      status,
      time:     new Date().toLocaleTimeString('id-ID'),
    }, ...prev.slice(0, 19)]);

    sendingRef.current = true;
    setSending(true);
    try {
      await axios.post(
        `${'https://server-taptiptup.web.id'}/api/midtrans/ghost-alert`,
        {
          targetUserId: data.targetUserId,
          donorName: data.donorName || 'SuperAdmin',
          amount,
          message: data.message,
          mediaUrl: mediaUrl || null,
          donationItem: data.item
            ? { name: data.itemName?.trim() || 'Hadiah', emoji: data.item.emoji || '🎁', gif: data.item.gif || null }
            : null,
          mediaType: mediaUrl ? data.mediaType : null,
          startTime: isYouTubeUrl(mediaUrl) ? data.startTime : 0,
          voiceUrl: data.voiceUrl?.trim() || null,
        },
        { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } }
      );
      addLog('ok');
      showToast(`Alert berhasil dikirim ke @${username}! 🚀`, 'success', 'Alert Terkirim');
    } catch (err) {
      addLog('error');
      showToast(err?.response?.data?.message || `Alert ke @${username} gagal dikirim`, 'error', 'Gagal Mengirim');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const handleSend = () => sendAlert({ ...form, item, itemName, startTime });

  useEffect(() => {
    if (!isSuperAdmin) return;
    axios
      .get(TEMPLATE_URL, authConfig())
      .then((res) => setTemplates(res.data?.templates || []))
      .catch(() => showToast('Gagal memuat template', 'error'));
  }, [isSuperAdmin]);

  // ── Template ──────────────────────────────────────────────────────────────
  const resetTemplateForm = () => { setEditingId(null); setTemplateName(''); };

  const saveTemplate = async () => {
    if (savingTemplate) return;
    if (!form.targetUserId) return showToast('Pilih streamer untuk template ini', 'error');
    if (!editingId && templates.length >= MAX_TEMPLATES) {
      return showToast(`Maksimal ${MAX_TEMPLATES} template`, 'error');
    }
    const body = {
      name:         templateName.trim(),
      targetUserId: form.targetUserId,
      donorName:    form.donorName,
      amount:       Number(form.amount || 0),
      message:      form.message,
      mediaUrl:     form.mediaUrl,
      mediaType:    form.mediaType,
      startTime,
      itemKey:      itemKey(item),
      itemName,
    };

    setSavingTemplate(true);
    try {
      const res = editingId
        ? await axios.put(`${TEMPLATE_URL}/${editingId}`, body, authConfig())
        : await axios.post(TEMPLATE_URL, body, authConfig());
      const saved = res.data.template;
      setTemplates((prev) =>
        editingId ? prev.map((t) => (t.id === saved.id ? saved : t)) : [...prev, saved]
      );
      resetTemplateForm();
      showToast(
        `"${saved.name}" ${editingId ? 'sudah diperbarui' : 'masuk ke Kirim Instan'}`,
        'success',
        editingId ? 'Template Diperbarui' : 'Template Ditambahkan'
      );
    } catch (err) {
      showToast(err?.response?.data?.message || 'Gagal menyimpan template', 'error');
    } finally {
      setSavingTemplate(false);
    }
  };

  const findItem = (key) => ALERT_ITEMS.find((opt) => itemKey(opt) === key) || null;

  const sendTemplate = (t) => sendAlert({ ...t, item: findItem(t.itemKey), voiceUrl: '' });

  const editTemplate = (t) => {
    setForm((prev) => ({
      ...prev,
      targetUserId: t.targetUserId,
      donorName:    t.donorName,
      amount:       t.amount,
      message:      t.message,
      mediaUrl:     t.mediaUrl,
      mediaType:    t.mediaType,
    }));
    setStartTime(t.startTime || 0);
    setItem(findItem(t.itemKey));
    setItemName(t.itemName);
    setTemplateName(t.name);
    setEditingId(t.id);
  };

  const deleteTemplate = async (t) => {
    if (!window.confirm(`Hapus template "${t.name}"?`)) return;
    try {
      await axios.delete(`${TEMPLATE_URL}/${t.id}`, authConfig());
      setTemplates((prev) => prev.filter((x) => x.id !== t.id));
      if (editingId === t.id) resetTemplateForm();
      showToast(`"${t.name}" sudah dihapus`, 'success', 'Template Dihapus');
    } catch (err) {
      showToast(err?.response?.data?.message || 'Gagal menghapus template', 'error');
    }
  };

  // ── Unauthorized ──────────────────────────────────────────────────────────
  if (!isSuperAdmin) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center text-center px-6">
        <div className="w-20 h-20 rounded-full bg-red-100 dark:bg-red-950/40 text-red-500 flex items-center justify-center mb-6">
          <ShieldAlert size={36} />
        </div>
        <h2 className="text-2xl font-black text-slate-800 dark:text-slate-100 mb-2">Akses Ditolak</h2>
        <p className="text-slate-400 dark:text-slate-500 font-medium">Halaman ini hanya untuk SuperAdmin.</p>
      </div>
    );
  }

  const isYouTube = isYouTubeUrl(form.mediaUrl);

  // ── Main UI ───────────────────────────────────────────────────────────────
  return (
    <div className="max-w-8xl mx-auto px-0 md:px-0 py-0 space-y-6">

      {/* Toast — key baru tiap notifikasi supaya hitung mundurnya mulai ulang */}
      <SaveToast
        key={toast?.id}
        open={!!toast?.open}
        onClose={closeToast}
        type={toast?.type}
        title={toast?.title}
        message={toast?.message}
      />

      <div className="mb-5 bg-white/30 dark:bg-slate-900/60 backdrop-blur-sm border border-slate-100 dark:border-slate-800 rounded-[16px] p-4 md:p-6 text-white relative overflow-hidden">
        <div className="absolute inset-0 opacity-5" style={{ backgroundImage: 'radial-gradient(circle at 20% 80%, #3b82f6 0%, transparent 50%), radial-gradient(circle at 80% 20%, #6366f1 0%, transparent 50%)' }} />
          <div className="relative flex items-start justify-between gap-4">
            <div>
                <div className="flex items-center gap-4">
                <div className="bg-blue-600 p-3 rounded-[16px] text-white shadow-lg">
                    <AlertOctagon size={20} />
                </div>
                <div>
                    <h3 className="md:capitalize text-sm uppercase md:text-xl font-black text-slate-800 dark:text-slate-100 tracking-tight">
                      Notif Superadmin
                    </h3>
                </div>
                </div>
            </div>
          </div>
      </div>

      {/* ── Kirim Instan ── */}
      <div className="bg-white/30 dark:bg-slate-900/60 backdrop-blur-sm rounded-[16px] border border-slate-100 dark:border-slate-800 p-4 md:p-6">
        <div className="flex items-center justify-between mb-3">
          <p className="flex items-center gap-2 text-xs font-black text-slate-600 dark:text-slate-300 uppercase tracking-widest">
            <Zap size={14} className="text-blue-500" /> Kirim Instan
          </p>
          <span className="text-[10px] font-bold text-slate-400">{templates.length}/{MAX_TEMPLATES} template</span>
        </div>
        {templates.length === 0 ? (
          <p className="text-xs text-slate-400 font-medium">
            Belum ada template. Isi form di bawah, lalu klik "Simpan sebagai template".
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {templates.map((t) => (
              <div key={t.id} className={`border-2 rounded-[16px] p-3 space-y-2 min-w-0 ${editingId === t.id ? 'border-blue-500' : 'border-slate-100 dark:border-slate-700'}`}>
                <p className="text-sm font-black text-slate-800 dark:text-slate-100 truncate">{t.name}</p>
                <p className="text-[10px] font-bold text-slate-400 truncate">@{t.username} · {formatRp(t.amount)}</p>
                <p className="text-[10px] italic text-slate-400 truncate">{t.message || 'Tanpa pesan'}</p>
                <div className="flex gap-1">
                  <button type="button" onClick={() => sendTemplate(t)} disabled={sending}
                    className="cursor-pointer rounded-[10px] flex-1 flex items-center justify-center gap-1.5 py-2 bg-blue-600 text-white text-xs font-black disabled:opacity-50 disabled:cursor-not-allowed">
                    <Send size={12} /> Kirim
                  </button>
                  <button type="button" onClick={() => editTemplate(t)} aria-label={`Edit template ${t.name}`}
                    className="cursor-pointer rounded-[10px] px-2 border-2 border-slate-100 dark:border-slate-700 text-slate-400 hover:text-blue-500">
                    <Pencil size={12} />
                  </button>
                  <button type="button" onClick={() => deleteTemplate(t)} aria-label={`Hapus template ${t.name}`}
                    className="cursor-pointer rounded-[10px] px-2 border-2 border-slate-100 dark:border-slate-700 text-slate-400 hover:text-red-500">
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">

        {/* ── Form Panel ── */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="lg:col-span-3 bg-white/30 dark:bg-slate-900/60 backdrop-blur-sm rounded-[16px] border border-slate-100 dark:border-slate-800 shadow-xl shadow-slate-100/50 dark:shadow-none p-4 md:p-6 space-y-6"
        >
          {/* Streamer Target */}
          <div>
            <label className="block text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2 ml-1">
              Streamer Target
            </label>
            <StreamerSelect
              streamers={streamers}
              value={form.targetUserId}
              onChange={(id) => setForm({ ...form, targetUserId: id })}
              loading={loadingStreamers}
            />
          </div>

          {/* Donor Name */}
          <div>
            <label className="block text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2 ml-1">
              Nama Pengirim
            </label>
            <input
              type="text"
              value={form.donorName}
              onChange={(e) => setForm({ ...form, donorName: e.target.value })}
              className="w-full p-3.5 px-4 rounded-[16px] bg-slate-50 dark:bg-slate-800 border-2 border-slate-100 dark:border-slate-700 focus:border-blue-300 dark:focus:border-blue-600 focus:bg-white dark:focus:bg-slate-800 outline-none font-bold text-sm text-slate-700 dark:text-slate-200 transition-all placeholder:text-slate-400 dark:placeholder:text-slate-600"
              placeholder="Nama yang muncul di overlay..."
            />
          </div>

          {/* Amount */}
          <div>
            <label className="block text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2 ml-1">
              Nominal
            </label>
            <div className="grid grid-cols-5 gap-2 mb-3">
              {PRESET_AMOUNTS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setForm({ ...form, amount: p.value })}
                  className={`cursor-pointer active:scale-[0.96] py-2.5 rounded-[16px] font-black text-sm transition-all border-2 ${
                    form.amount === p.value
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-100 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-blue-200 dark:hover:border-blue-700 hover:text-blue-600 dark:hover:text-blue-400'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 font-black text-blue-600 dark:text-blue-400 text-sm pointer-events-none">Rp</span>
              <input
                type="number"
                min="0"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value === '' ? '' : Number(e.target.value) })}
                className="w-full p-4 pl-12 rounded-[16px] font-black text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-800 border-2 border-slate-100 dark:border-slate-700 focus:border-blue-300 dark:focus:border-blue-600 focus:bg-white dark:focus:bg-slate-800 outline-none transition-all placeholder:text-slate-400 dark:placeholder:text-slate-600"
                placeholder="Custom nominal..."
              />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Item (opsional)</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setItem(null)} aria-pressed={!item}
                className={`h-14 w-14 border-2 rounded-[12px] text-[10px] font-black cursor-pointer text-slate-500 ${
                  !item ? 'border-blue-600 bg-blue-500/20' : 'border-slate-200 dark:border-slate-700'
                }`}>
                Nominal
              </button>
              {ALERT_ITEMS.map((opt) => (
                <button key={opt.gif || opt.emoji} type="button" onClick={() => setItem(opt)} aria-pressed={item === opt}
                  className={`h-14 w-14 border-2 rounded-[12px] flex items-center justify-center cursor-pointer ${
                    item === opt ? 'border-blue-600 bg-blue-500/20' : 'border-slate-200 dark:border-slate-700'
                  }`}>
                  {opt.gif
                    ? <img src={opt.gif} alt="GIF item" className="w-full h-full object-contain p-1" />
                    : <span className="text-2xl">{opt.emoji}</span>}
                </button>
              ))}
            </div>
            {item && (
              <input value={itemName} onChange={(e) => setItemName(e.target.value)} maxLength={30}
                placeholder="Nama item" aria-label="Nama item"
                className="w-full p-3 rounded-[16px] mt-[1px] bg-slate-50 dark:bg-slate-800 border-2 border-slate-100 dark:border-slate-700 outline-none font-bold text-sm text-slate-700 dark:text-slate-200" />
            )}
          </div>

          {/* Message */}
          <div>
            <label className="block text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2 ml-1">
              Pesan
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {PRESET_MESSAGES.map((msg) => (
                <button
                  key={msg}
                  type="button"
                  onClick={() => setForm({ ...form, message: msg })}
                  className="cursor-pointer px-3 py-1 bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/30 border border-slate-100 dark:border-slate-700 hover:border-blue-200 dark:hover:border-blue-700 rounded-[16px] text-[10px] font-bold text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition-all"
                >
                  {msg}
                </button>
              ))}
            </div>
            <textarea
              value={form.message}
              onChange={(e) => setForm({ ...form, message: e.target.value })}
              className="w-full p-4 rounded-[16px] bg-slate-50 dark:bg-slate-800 border-2 border-slate-100 dark:border-slate-700 focus:border-blue-300 dark:focus:border-blue-600 focus:bg-white dark:focus:bg-slate-800 outline-none min-h-[80px] font-medium text-sm text-slate-700 dark:text-slate-200 transition-all resize-none placeholder:text-slate-400 dark:placeholder:text-slate-600"
              placeholder="Isi pesan overlay (opsional)..."
            />
          </div>

          {/* ✅ Media Section — hanya Gambar/GIF dan YouTube */}
          <div className="rounded-[16px] border-2 border-dashed border-slate-200 dark:border-slate-700 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <span className="text-slate-400 dark:text-slate-500 text-sm">🖼️</span>
              <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                Media Alert (Opsional)
              </span>
            </div>

            {/* Type selector — 2 opsi saja */}
            <div className="grid grid-cols-2 gap-2">
              {MEDIA_TYPES.map((mt) => (
                <button
                  key={mt.value}
                  type="button"
                  onClick={() => setForm({ ...form, mediaType: mt.value })}
                  className={`cursor-pointer py-3.5 rounded-[16px] font-bold text-xs transition-all border-2 ${
                    form.mediaType === mt.value
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-100 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-blue-200 dark:hover:border-blue-700 hover:text-blue-600 dark:hover:text-blue-400'
                  }`}
                >
                  {mt.value === 'image' ? '🖼️' : '📺'} {mt.label}
                </button>
              ))}
            </div>

            {/* URL input */}
            <input
              type="url"
              value={form.mediaUrl}
              onChange={(e) => setForm({ ...form, mediaUrl: e.target.value })}
              className="w-full p-3.5 rounded-[16px] bg-white dark:bg-slate-800 border-2 border-slate-100 dark:border-slate-700 focus:border-blue-300 dark:focus:border-blue-600 outline-none font-mono text-xs text-slate-700 dark:text-slate-300 transition-all placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-600"
              placeholder={
                form.mediaType === 'youtube'
                  ? 'https://youtu.be/xxxx atau https://youtube.com/watch?v=xxxx'
                  : 'https://i.imgur.com/xxxx.gif atau https://example.com/image.png'
              }
            />

            {/* ✅ YouTube Time Picker — muncul kalau URL adalah YouTube */}
            <AnimatePresence>
              {isYouTube && form.mediaUrl && (
                <YouTubeTimePicker
                  startTime={startTime}
                  onChange={setStartTime}
                />
              )}
            </AnimatePresence>

            {/* Preview sederhana kalau ada URL */}
            <AnimatePresence>
              {form.mediaUrl && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  className="rounded-[16px] overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-900"
                  style={{ maxHeight: 180 }}
                >
                  {isYouTube ? (
                    <iframe
                      src={getYouTubeEmbedUrl(form.mediaUrl, startTime)}
                      className="w-full aspect-video"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  ) : (
                    <img
                      src={form.mediaUrl}
                      alt="Preview"
                      className="w-full object-cover"
                      style={{ maxHeight: 180 }}
                      onError={(e) => { e.target.style.display = 'none'; }}
                    />
                  )}
                  <div className="px-3 py-1.5 bg-black/60">
                    <p className="text-[10px] text-white/80 font-bold">
                      {isYouTube
                        ? <>📺 YouTube{startTime > 0 && (
                            <span className="ml-1 bg-yellow-500/30 px-1 py-0.5 text-[9px]">
                              {String(Math.floor(startTime / 3600)).padStart(2, '0')}:{String(Math.floor((startTime % 3600) / 60)).padStart(2, '0')}:{String(startTime % 60).padStart(2, '0')}
                            </span>
                          )}</>
                        : '🖼️ Gambar / GIF'
                      } — Preview
                    </p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* ✅ Voice Note section - Pakai VoiceRecorder kayak SupporterPage */}
            <div className="rounded-[16px] border-2 border-dashed border-slate-200 dark:border-slate-700 p-5 space-y-3">
              <div className="flex items-center gap-2">
                <HeadphonesIcon size={14} className="text-slate-400 dark:text-slate-500" />
                <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                  Voice Note (Opsional)
                </span>
              </div>
              
              {/* ✅ Ganti input URL dengan VoiceRecorder */}
              <VoiceRecorder
                onVoiceReady={(url) => setForm({ ...form, voiceUrl: url || '' })}
                maxSeconds={60}
                disabled={sending}
              />
            </div>
          </div>

          {/* Submit */}
          <motion.button
            // whileHover={{ scale: 1.012 }}
            // whileTap={{ scale: 0.97 }}
            type="button"
            onClick={handleSend}
            disabled={sending || !form.targetUserId}
            className="active:scale-[0.99] cursor-pointer w-full py-4 text-sm bg-blue-600 text-white rounded-[16px] font-black hover:brightness-80 text-base shadow-xl shadow-blue-200 dark:shadow-blue-900/30 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2.5 transition-all"
          >
            {sending ? (
              <><Loader2 size={18} className="animate-spin" /> Mengirim Alert...</>
            ) : (
              <><Send size={18} /> Kirim Ghost Alert ({formatRp(Number(form.amount || 0))})</>
            )}
          </motion.button>

          {/* Simpan template */}
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              maxLength={30}
              placeholder="Nama template (opsional)"
              aria-label="Nama template"
              className="flex-1 p-4 rounded-[16px] bg-slate-50 dark:bg-slate-800 border-2 border-slate-100 dark:border-slate-700 outline-none font-bold text-sm text-slate-700 dark:text-slate-200"
            />
            <button type="button" onClick={saveTemplate}
              disabled={savingTemplate || (!editingId && templates.length >= MAX_TEMPLATES)}
              className="cursor-pointer rounded-[16px] px-4 py-3 border-2 border-blue-600 text-blue-600 dark:text-blue-400 text-xs font-black disabled:opacity-50 disabled:cursor-not-allowed">
              {editingId ? 'Perbarui template' : templates.length >= MAX_TEMPLATES ? 'Template penuh (5/5)' : 'Simpan sebagai template'}
            </button>
            {editingId && (
              <button type="button" onClick={resetTemplateForm}
                className="cursor-pointer rounded-[16px] px-4 py-3 text-xs font-black text-slate-400">
                Batal
              </button>
            )}
          </div>
        </motion.div>

        {/* ── Right Panel: Info + Log ── */}
        <div className="lg:col-span-2 space-y-5">

          {/* Info Card */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="md:flex flex-col hidden bg-gradient-to-br from-blue-600 to-blue-700 rounded-[16px] p-4 md:p-6 text-white shadow-xl shadow-blue-200 dark:shadow-blue-900/30"
          >
            <div className="flex items-center gap-2.5 mb-4">
              <Radio size={16} className="text-blue-200" />
              <p className="text-xs font-black uppercase tracking-widest text-blue-200">Cara Kerja</p>
            </div>
            <div className="space-y-3">
              {[
                { step: '01', text: 'Pilih streamer target dan isi form' },
                { step: '02', text: 'Nominal digunakan untuk trigger durasi overlay' },
                { step: '03', text: 'Pilih media: Gambar/GIF atau YouTube (dengan custom start time)' },
                { step: '04', text: 'Opsional: tambahkan Voice Note via URL audio' },
                { step: '05', text: 'Alert langsung dikirim ke OBS via Socket.IO tanpa transaksi Midtrans' },
              ].map((item) => (
                <div key={item.step} className="flex items-start gap-3">
                  <span className="text-[10px] font-black text-blue-300 mt-0.5 flex-shrink-0 w-5">{item.step}</span>
                  <p className="text-xs text-blue-100 font-medium leading-relaxed">{item.text}</p>
                </div>
              ))}
            </div>
          </motion.div>

          {/* Activity Log */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
            className="bg-white/30 dark:bg-slate-900/60 backdrop-blur-sm rounded-[16px] border border-slate-100 dark:border-slate-800 shadow-xl shadow-slate-100/50 dark:shadow-none overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-50 dark:border-slate-800">
              <p className="text-xs font-black text-slate-600 dark:text-slate-300 uppercase tracking-widest">Log Aktivitas</p>
              {log.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLog([])}
                  className="cursor-pointer text-[10px] font-bold text-slate-300 dark:text-slate-600 hover:text-red-400 dark:hover:text-red-400 transition-colors"
                >
                  Hapus
                </button>
              )}
            </div>
            <div className="px-5 py-2 max-h-72 overflow-y-auto">
              <AnimatePresence>
                {log.length === 0 ? (
                  <motion.div
                    key="empty"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="py-10 text-center"
                  >
                    <p className="text-sm text-slate-300 dark:text-slate-600 font-bold">Belum ada aktivitas</p>
                    <p className="text-[10px] text-slate-200 dark:text-slate-700 mt-1">Alert yang terkirim akan muncul di sini</p>
                  </motion.div>
                ) : (
                  log.map((entry, i) => <LogEntry key={i} entry={entry} />)
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </div>
      </div>
    </div>
  );
};

export default GhostAlertPage;