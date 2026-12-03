const TABS = ['antrean', 'prospek', 'template', 'pengaturan', 'statistik', 'foto-ai'];
const STORAGE_TAB_KEY = 'sales-assistant-active-tab';

const state = {
  settings: null,
  packages: [],
  areas: [],
  promos: [],
  cards: [],
  cardFilter: 'menunggu',
  sampleBrochures: [],
  references: [],
  prospects: [],
  prospectFilter: 'menunggu',
  templates: [],
  templateFilter: 'semua',
  heroes: [],
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatRupiah(amount) {
  if (amount === null || amount === undefined || amount === '') return '-';
  return `Rp ${Number(amount).toLocaleString('id-ID')}`;
}

function showToast(message, type = 'success') {
  if (typeof window.Swal !== 'undefined') {
    const icon = type === 'error' ? 'error' : type === 'info' ? 'info' : 'success';
    window.Swal.fire({
      toast: true,
      position: 'top-end',
      icon,
      title: message,
      showConfirmButton: false,
      timer: 3200,
      timerProgressBar: true,
    });
    return;
  }

  const container = document.getElementById('toast-container');
  if (!container) return;

  const palette =
    type === 'error'
      ? 'border-rose-300 bg-rose-50 text-rose-900'
      : type === 'info'
        ? 'border-blue-300 bg-blue-50 text-blue-900'
        : 'border-emerald-300 bg-emerald-50 text-emerald-900';

  const toast = document.createElement('div');
  toast.className = `pointer-events-auto rounded-lg border px-4 py-3 text-sm font-medium shadow-md transition ${palette}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 4000);
}

async function confirmDialog({ title = 'Konfirmasi', text = '', confirmText = 'Ya, Hapus', icon = 'warning' } = {}) {
  if (typeof window.Swal !== 'undefined') {
    const result = await window.Swal.fire({
      title,
      text,
      icon,
      showCancelButton: true,
      confirmButtonText: confirmText,
      cancelButtonText: 'Batal',
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      reverseButtons: true,
    });
    return Boolean(result.isConfirmed);
  }
  return window.confirm(text || title);
}

let activeLightbox = null;

function openPhotoPopup(items, startIndex = 0) {
  const validItems = (items || []).filter((item) => item && item.href);
  if (!validItems.length) return;
  const safeIndex = Math.max(0, Math.min(startIndex, validItems.length - 1));

  if (typeof window.GLightbox === 'function') {
    if (activeLightbox && typeof activeLightbox.destroy === 'function') {
      try {
        activeLightbox.destroy();
      } catch {}
    }
    let holder = document.getElementById('glightbox-virtual');
    if (!holder) {
      holder = document.createElement('div');
      holder.id = 'glightbox-virtual';
      holder.className = 'hidden';
      document.body.appendChild(holder);
    }
    holder.innerHTML = validItems
      .map(
        (item) =>
          `<a href="${escapeHtml(item.href)}" class="glightbox-virtual-item" data-type="image" data-title="${escapeHtml(item.title || '')}" data-description="${escapeHtml(item.description || '')}"></a>`
      )
      .join('');
    activeLightbox = window.GLightbox({
      selector: '.glightbox-virtual-item',
      touchNavigation: true,
      loop: validItems.length > 1,
      zoomable: true,
    });
    activeLightbox.openAt(safeIndex);
    return;
  }

  const current = validItems[safeIndex];
  if (typeof window.Swal !== 'undefined') {
    window.Swal.fire({
      title: current.title || 'Pratinjau Foto',
      text: current.description || '',
      imageUrl: current.href,
      imageAlt: current.title || 'Foto',
      width: 680,
      confirmButtonText: 'Tutup',
    });
    return;
  }
  window.open(current.href, '_blank', 'noopener,noreferrer');
}

function setDbAlert(message) {
  const alertEl = document.getElementById('db-alert');
  if (!alertEl) return;
  if (!message) {
    alertEl.classList.add('hidden');
    alertEl.textContent = '';
    return;
  }
  alertEl.textContent = message;
  alertEl.classList.remove('hidden');
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
    ...options,
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload.error || `Permintaan gagal (${res.status})`);
  }
  return payload;
}

function switchTab(tabName) {
  const active = TABS.includes(tabName) ? tabName : 'pengaturan';
  localStorage.setItem(STORAGE_TAB_KEY, active);

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const isActive = btn.dataset.tab === active;
    btn.className = isActive
      ? 'tab-btn rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white'
      : 'tab-btn rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-white hover:text-slate-900';
  });

  document.querySelectorAll('[data-panel]').forEach((panel) => {
    panel.classList.toggle('hidden', panel.dataset.panel !== active);
  });
}

async function checkServerHealth() {
  const badge = document.getElementById('server-status');
  if (!badge) return;

  try {
    const data = await apiFetch('/api/health');
    badge.textContent = data.supabaseConfigured
      ? 'Server aktif · Supabase siap'
      : 'Server aktif · .env belum lengkap';
    badge.className = data.supabaseConfigured
      ? 'rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-800'
      : 'rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800';
  } catch (err) {
    badge.textContent = 'Server tidak terjangkau';
    badge.className = 'rounded-full bg-rose-100 px-3 py-1 text-xs font-medium text-rose-800';
    console.error('[ui] Gagal memeriksa server:', err);
  }
}

function renderSettings(settings) {
  state.settings = settings;
  document.getElementById('set-seller-name').value = settings.seller_name ?? '';
  document.getElementById('set-whatsapp').value = settings.whatsapp ?? '';
  document.getElementById('set-tone').value = settings.tone ?? 'santai';
  document.getElementById('set-interval').value = settings.interval_minutes ?? 10;
  document.getElementById('set-active-from').value = settings.active_from ?? '08:00';
  document.getElementById('set-active-to').value = settings.active_to ?? '21:00';
  document.getElementById('set-daily-cap').value = settings.daily_cap ?? 12;
  document.getElementById('set-uniq-days').value = settings.uniqueness_window_days ?? 7;

  const paused = Boolean(settings.paused);
  const badge = document.getElementById('scheduler-badge');
  const formToggle = document.getElementById('settings-toggle-pause');
  const headerToggle = document.getElementById('header-scheduler-btn');

  badge.textContent = paused ? 'Dijeda' : 'Aktif';
  badge.className = paused
    ? 'rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800'
    : 'rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800';

  formToggle.textContent = paused ? 'Lanjutkan Penjadwal' : 'Jeda Penjadwal';
  headerToggle.disabled = false;
  headerToggle.textContent = paused ? 'Mulai Penjadwal' : 'Jeda Penjadwal';
  headerToggle.className = paused
    ? 'rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700'
    : 'rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-amber-700';
}

function statusPill(active) {
  return active
    ? '<span class="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">Aktif</span>'
    : '<span class="inline-flex rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-600">Nonaktif</span>';
}

function renderPackages() {
  const tbody = document.getElementById('packages-tbody');
  const count = document.getElementById('packages-count');
  count.textContent = `${state.packages.length} paket`;

  if (!state.packages.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="py-6 text-center text-sm text-slate-500">Belum ada paket WiFi. Tambahkan paket pertama di atas.</td></tr>';
    return;
  }

  tbody.innerHTML = state.packages
    .map((pkg) => {
      const targetLabel = pkg.target === 'kos' ? 'Kos / Kontrakan' : 'Rumah';
      const installText =
        pkg.install_fee === null || pkg.install_fee === undefined
          ? 'Tanpa info pasang'
          : pkg.install_fee === 0
            ? 'Pasang gratis'
            : `Pasang ${formatRupiah(pkg.install_fee)}`;
      return `
        <tr class="hover:bg-slate-50/70">
          <td class="py-3 pr-3 font-medium text-slate-900">${escapeHtml(pkg.name)}</td>
          <td class="py-3 pr-3 whitespace-nowrap">${escapeHtml(pkg.speed_mbps)} Mbps</td>
          <td class="py-3 pr-3 whitespace-nowrap">
            <div class="font-medium">${formatRupiah(pkg.price_monthly)}/bln</div>
            <div class="text-xs text-slate-500">${escapeHtml(installText)}</div>
          </td>
          <td class="py-3 pr-3">${escapeHtml(targetLabel)}</td>
          <td class="py-3 pr-3 text-xs text-slate-600">${escapeHtml(pkg.notes || '-')}</td>
          <td class="py-3 pr-3">${statusPill(pkg.active)}</td>
          <td class="py-3 text-right whitespace-nowrap">
            <button data-action="toggle-pkg" data-id="${pkg.id}" type="button" class="mr-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">${pkg.active ? 'Nonaktifkan' : 'Aktifkan'}</button>
            <button data-action="edit-pkg" data-id="${pkg.id}" type="button" class="mr-1 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100">Edit</button>
            <button data-action="delete-pkg" data-id="${pkg.id}" type="button" class="rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100">Hapus</button>
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderAreas() {
  const tbody = document.getElementById('areas-tbody');
  const count = document.getElementById('areas-count');
  count.textContent = `${state.areas.length} area`;

  if (!state.areas.length) {
    tbody.innerHTML = '<tr><td colspan="4" class="py-6 text-center text-sm text-slate-500">Belum ada area target. Tambahkan area pertama di atas.</td></tr>';
    return;
  }

  tbody.innerHTML = state.areas
    .map(
      (area) => `
      <tr class="hover:bg-slate-50/70">
        <td class="py-3 pr-3 font-medium text-slate-900">${escapeHtml(area.name)}</td>
        <td class="py-3 pr-3 text-xs text-slate-600">${escapeHtml(area.notes || '-')}</td>
        <td class="py-3 pr-3">${statusPill(area.active)}</td>
        <td class="py-3 text-right whitespace-nowrap">
          <button data-action="toggle-area" data-id="${area.id}" type="button" class="mr-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">${area.active ? 'Nonaktifkan' : 'Aktifkan'}</button>
          <button data-action="edit-area" data-id="${area.id}" type="button" class="mr-1 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100">Edit</button>
          <button data-action="delete-area" data-id="${area.id}" type="button" class="rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100">Hapus</button>
        </td>
      </tr>
    `
    )
    .join('');
}

function renderPromos() {
  const tbody = document.getElementById('promos-tbody');
  const count = document.getElementById('promos-count');
  count.textContent = `${state.promos.length} promo`;

  if (!state.promos.length) {
    tbody.innerHTML = '<tr><td colspan="4" class="py-6 text-center text-sm text-slate-500">Belum ada promo. Promo bersifat opsional.</td></tr>';
    return;
  }

  tbody.innerHTML = state.promos
    .map((promo) => {
      const period =
        promo.valid_from || promo.valid_to
          ? `${promo.valid_from || 'Sekarang'} s/d ${promo.valid_to || 'Seterusnya'}`
          : 'Tanpa batas tanggal';
      return `
      <tr class="hover:bg-slate-50/70">
        <td class="py-3 pr-3 font-medium text-slate-900">${escapeHtml(promo.text)}</td>
        <td class="py-3 pr-3 text-xs text-slate-600 whitespace-nowrap">${escapeHtml(period)}</td>
        <td class="py-3 pr-3">${statusPill(promo.active)}</td>
        <td class="py-3 text-right whitespace-nowrap">
          <button data-action="toggle-promo" data-id="${promo.id}" type="button" class="mr-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">${promo.active ? 'Nonaktifkan' : 'Aktifkan'}</button>
          <button data-action="edit-promo" data-id="${promo.id}" type="button" class="mr-1 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100">Edit</button>
          <button data-action="delete-promo" data-id="${promo.id}" type="button" class="rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100">Hapus</button>
        </td>
      </tr>
    `;
    })
    .join('');
}

async function loadAllSettingsData() {
  try {
    setDbAlert('');
    const [settingsRes, pkgRes, areaRes, promoRes, refRes, modeRes] = await Promise.all([
      apiFetch('/api/settings'),
      apiFetch('/api/packages'),
      apiFetch('/api/areas'),
      apiFetch('/api/promos'),
      apiFetch('/api/settings/references'),
      apiFetch('/api/cards/brochure-mode'),
    ]);
    renderSettings(settingsRes.settings);
    state.packages = pkgRes.items;
    state.areas = areaRes.items;
    state.promos = promoRes.items;
    state.references = refRes.items;
    const modeSelect = document.getElementById('brochure-mode-select');
    if (modeSelect && modeRes?.mode) modeSelect.value = modeRes.mode;
    renderPackages();
    renderAreas();
    renderPromos();
    renderReferences();
  } catch (err) {
    setDbAlert(err.message);
    showToast(err.message, 'error');
  }
}

function renderSampleBrochures() {
  const grid = document.getElementById('sample-brochure-grid');
  if (!grid) return;

  if (!state.sampleBrochures.length) {
    grid.innerHTML =
      '<div class="col-span-full rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">Klik "Buat contoh brosur" untuk melihat hasil render lokal PNG.</div>';
    return;
  }

  grid.innerHTML = state.sampleBrochures
    .map((b, idx) => {
      const m = b.metrics || {};
      const dims = `${m.scrollWidth || 1080}×${m.scrollHeight || 1080}`;
      const fitBadge =
        m.scrollHeight <= 1080 && m.scrollWidth <= 1080
          ? '<span class="rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">Muat rapi</span>'
          : '<span class="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Terpotong</span>';
      return `
        <div class="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
          <img src="${escapeHtml(b.previewUrl)}" data-popup-sample="${idx}" title="Klik untuk perbesar" alt="Contoh brosur ${idx + 1}" class="aspect-square w-full cursor-zoom-in bg-white object-contain transition hover:opacity-90" loading="lazy" />
          <div class="flex flex-1 flex-col justify-between gap-2 p-3 text-xs">
            <div class="flex flex-wrap items-center justify-between gap-1">
              <span class="font-semibold text-slate-900">#${idx + 1} · ${escapeHtml(b.layout)}</span>
              ${fitBadge}
            </div>
            <div class="text-slate-600">Palet: <span class="font-medium text-slate-800">${escapeHtml(b.paletteName || b.palette)}</span> · ${escapeHtml(dims)}</div>
            <div class="flex items-center justify-between gap-2 pt-1">
              <a href="${escapeHtml(b.previewUrl)}" download="${escapeHtml(b.fileName)}" class="rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100">Unduh PNG</a>
              ${b.publicUrl ? `<a href="${escapeHtml(b.publicUrl)}" target="_blank" rel="noopener noreferrer" class="text-indigo-600 hover:underline">Storage</a>` : ''}
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderReferences() {
  const grid = document.getElementById('references-grid');
  const count = document.getElementById('references-count');
  if (!grid || !count) return;
  count.textContent = `${state.references.length} acuan`;

  if (!state.references.length) {
    grid.innerHTML =
      '<div class="col-span-full py-4 text-center text-sm text-slate-500">Belum ada gambar acuan.</div>';
    return;
  }

  grid.innerHTML = state.references
    .map(
      (ref, idx) => `
      <div class="overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
        <img src="${escapeHtml(ref.image_path)}" data-popup-ref="${idx}" title="Klik untuk perbesar" alt="Acuan" class="h-36 w-full cursor-zoom-in bg-white object-contain transition hover:opacity-90" loading="lazy" />
        <div class="flex items-center justify-between gap-2 p-2.5 text-xs">
          <span class="truncate text-slate-700">${escapeHtml(ref.note || 'Tanpa catatan')}</span>
          <button data-action="delete-ref" data-id="${ref.id}" type="button" class="rounded border border-rose-200 bg-rose-50 px-2 py-1 font-medium text-rose-700 hover:bg-rose-100">Hapus</button>
        </div>
      </div>
    `
    )
    .join('');
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

async function generateSampleBrochures(count) {
  const btn1 = document.getElementById('btn-sample-brochure');
  const btn10 = document.getElementById('btn-sample-10');
  const statusEl = document.getElementById('sample-brochure-status');

  btn1.disabled = true;
  btn10.disabled = true;
  statusEl.textContent =
    count > 1
      ? `Sedang merender ${count} contoh brosur berbeda...`
      : 'Sedang merender contoh brosur...';
  statusEl.classList.remove('hidden');

  try {
    const mode = document.getElementById('brochure-mode-select')?.value || 'table';
    const data = await apiFetch('/api/cards/sample-brochure', {
      method: 'POST',
      body: JSON.stringify({ count, mode }),
    });
    state.sampleBrochures = [...data.brochures, ...state.sampleBrochures].slice(0, 12);
    renderSampleBrochures();
    statusEl.textContent = `${data.brochures.length} contoh brosur selesai dibuat dan diunggah ke Storage.`;
    showToast(`${data.brochures.length} contoh brosur dibuat.`);
  } catch (err) {
    statusEl.textContent = err.message;
    showToast(err.message, 'error');
  } finally {
    btn1.disabled = false;
    btn10.disabled = false;
  }
}

const notifyAudio = new Audio('/sounds/notify.mp3');
notifyAudio.preload = 'auto';

function playNotifySound() {
  try {
    notifyAudio.currentTime = 0;
    const p = notifyAudio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {});
    }
  } catch {}
}

function updateNotificationButton() {
  const btn = document.getElementById('btn-enable-notif');
  if (!btn) return;
  if (!('Notification' in window)) {
    btn.textContent = 'Notifikasi tidak didukung';
    btn.disabled = true;
    return;
  }
  if (Notification.permission === 'granted') {
    btn.textContent = 'Notifikasi Browser Aktif';
    btn.className = 'rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700';
  } else if (Notification.permission === 'denied') {
    btn.textContent = 'Notifikasi Diblokir Browser';
    btn.className = 'rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700';
  } else {
    btn.textContent = 'Aktifkan Notifikasi Browser';
    btn.className = 'rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100';
  }
}

function showBrowserNotification(card) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const title = 'Kartu WiFi Baru Siap Posting';
    const body = card?.title || card?.headline || 'Buka tab Antrean untuk salin dan posting.';
    new Notification(title, {
      body,
      icon: card?.previewUrl || undefined,
    });
  } catch {}
}

function showNewCardBanner(card) {
  const banner = document.getElementById('new-card-banner');
  const textEl = document.getElementById('new-card-banner-text');
  if (!banner || !textEl) return;
  textEl.textContent = `Kartu baru siap diposting: ${card?.title || card?.headline || 'Listing WiFi'}`;
  banner.classList.remove('hidden');
}

function formatDateTimeId(iso) {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function toLocalDatetimeInputValue(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function extractProspectPlatform(prospect) {
  if (prospect.platform) return prospect.platform;
  const match = /^\[(facebook|instagram|tiktok|whatsapp|lainnya)\]/i.exec(String(prospect.note || '').trim());
  return match ? match[1].toLowerCase() : 'facebook';
}

function cardStatusBadge(status) {
  const map = {
    menunggu: 'bg-blue-100 text-blue-800',
    diposting: 'bg-emerald-100 text-emerald-800',
    dilewati: 'bg-slate-200 text-slate-700',
    gagal: 'bg-rose-100 text-rose-800',
  };
  const labelMap = {
    menunggu: 'Menunggu',
    diposting: 'Sudah Diposting',
    dilewati: 'Dilewati',
    gagal: 'Gagal',
  };
  const cls = map[status] || 'bg-slate-100 text-slate-700';
  const lbl = labelMap[status] || status;
  return `<span class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${cls}">${escapeHtml(lbl)}</span>`;
}

function renderCards() {
  const counts = {
    menunggu: 0,
    diposting: 0,
    dilewati: 0,
    gagal: 0,
    semua: state.cards.length,
  };
  for (const c of state.cards) {
    if (Object.prototype.hasOwnProperty.call(counts, c.status)) {
      counts[c.status] += 1;
    }
  }
  for (const [k, v] of Object.entries(counts)) {
    const el = document.getElementById(`count-${k}`);
    if (el) el.textContent = String(v);
  }

  document.querySelectorAll('.card-filter-btn').forEach((btn) => {
    const active = btn.dataset.cardFilter === state.cardFilter;
    btn.className = active
      ? 'card-filter-btn rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white'
      : 'card-filter-btn rounded-lg bg-slate-100 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200';
  });

  const listEl = document.getElementById('cards-list');
  if (!listEl) return;

  const visible =
    state.cardFilter === 'semua'
      ? state.cards
      : state.cards.filter((c) => c.status === state.cardFilter);

  if (!visible.length) {
    const emptyMsg =
      state.cardFilter === 'menunggu'
        ? 'Belum ada kartu menunggu. Pastikan paket & area sudah diisi, lalu klik "Mulai Penjadwal" di pojok kanan atas.'
        : `Belum ada kartu berstatus "${state.cardFilter}".`;
    listEl.innerHTML = `<div class="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">${escapeHtml(emptyMsg)}</div>`;
    return;
  }

  listEl.innerHTML = visible
    .map((card) => {
      const pkgName = card.packages?.name || '-';
      const areaName = card.areas?.name || '-';
      const promoText = card.promos?.text || '';
      const imgUrl = card.previewUrl || card.publicUrl || '';
      const fallbackUrl = card.publicUrl || '';
      const isFailed = card.status === 'gagal';
      const hasImage = Boolean(imgUrl);

      return `
        <article class="rounded-xl border ${isFailed ? 'border-rose-300 bg-rose-50/40' : 'border-slate-200 bg-white'} p-4 shadow-sm">
          <div class="grid gap-5 md:grid-cols-[240px_1fr]">
            <div class="flex flex-col gap-2">
              ${
                hasImage
                  ? `<button type="button" data-popup-card="${card.id}" title="Klik untuk perbesar" class="group relative block w-full cursor-zoom-in overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                      <img src="${escapeHtml(imgUrl)}" data-fallback="${escapeHtml(fallbackUrl)}" onerror="if(this.dataset.fallback && this.src!==this.dataset.fallback){this.src=this.dataset.fallback;}" alt="Brosur ${escapeHtml(card.title || pkgName)}" class="aspect-square w-full object-contain transition group-hover:scale-[1.02]" loading="lazy" />
                      <span class="pointer-events-none absolute bottom-2 right-2 rounded-md bg-slate-900/75 px-2 py-0.5 text-[11px] font-medium text-white opacity-0 transition group-hover:opacity-100">🔍 Perbesar</span>
                    </button>`
                  : `<div class="flex aspect-square w-full items-center justify-center rounded-lg border border-dashed border-rose-300 bg-rose-50 p-4 text-center text-xs font-medium text-rose-700">Brosur belum tersedia</div>`
              }
              <div class="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
                <span>${escapeHtml(card.layout || '-')} · ${escapeHtml(card.palette || '-')}</span>
                <span>${escapeHtml(formatDateTimeId(card.created_at))}</span>
              </div>
            </div>

            <div class="flex flex-col justify-between gap-4">
              <div class="space-y-3">
                <div class="flex flex-wrap items-center gap-2">
                  ${cardStatusBadge(card.status)}
                  <span class="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">${escapeHtml(pkgName)}</span>
                  <span class="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">${escapeHtml(areaName)}</span>
                  <span class="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">${card.target === 'kos' ? 'Kos/Kontrakan' : 'Rumah'}</span>
                  ${promoText ? `<span class="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">${escapeHtml(promoText)}</span>` : ''}
                </div>

                ${
                  isFailed
                    ? `<div class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"><strong>Alasan gagal:</strong> ${escapeHtml(card.fail_reason || 'Kesalahan saat membuat kartu.')}</div>`
                    : ''
                }

                <div>
                  <div class="text-xs font-semibold uppercase tracking-wide text-slate-500">Judul Listing</div>
                  <h3 class="mt-0.5 text-base font-bold text-slate-900">${escapeHtml(card.title || '(Belum ada judul)')}</h3>
                </div>

                <div>
                  <div class="text-xs font-semibold uppercase tracking-wide text-slate-500">Deskripsi</div>
                  <div class="mt-1 whitespace-pre-line rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed text-slate-800">${escapeHtml(card.description || '(Belum ada deskripsi)')}</div>
                </div>
              </div>

              <div class="space-y-2 border-t border-slate-100 pt-3">
                <div class="flex flex-wrap gap-2">
                  <button data-card-action="copy-image" data-id="${card.id}" type="button" ${!hasImage ? 'disabled' : ''} class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40">Salin Gambar</button>
                  <button data-card-action="copy-title" data-id="${card.id}" type="button" ${!card.title ? 'disabled' : ''} class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40">Salin Judul</button>
                  <button data-card-action="copy-desc" data-id="${card.id}" type="button" ${!card.description ? 'disabled' : ''} class="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40">Salin Deskripsi</button>
                  ${
                    hasImage
                      ? `<a href="${escapeHtml(imgUrl)}" download="${escapeHtml(card.fileName || 'brosur-wifi.png')}" class="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Unduh PNG</a>`
                      : ''
                  }
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  ${
                    card.status !== 'diposting' && !isFailed
                      ? `<button data-card-action="mark-posted" data-id="${card.id}" type="button" class="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700">Sudah Diposting</button>`
                      : ''
                  }
                  ${
                    card.status === 'menunggu'
                      ? `<button data-card-action="mark-skipped" data-id="${card.id}" type="button" class="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">Lewati</button>`
                      : ''
                  }
                  <button data-card-action="regenerate" data-id="${card.id}" type="button" class="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100">${isFailed ? 'Coba Lagi' : 'Buat Ulang'}</button>
                </div>
              </div>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

async function loadCards() {
  try {
    const res = await apiFetch('/api/cards');
    state.cards = res.items;
    renderCards();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function fetchCardPngBlob(card) {
  const candidates = [card.previewUrl, card.publicUrl].filter(Boolean);
  for (const url of candidates) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const blob = await res.blob();
      if (blob.type === 'image/png') return blob;
      return new Blob([blob], { type: 'image/png' });
    } catch {}
  }
  throw new Error('Gagal mengunduh file gambar PNG.');
}

async function copyCardImageToClipboard(card) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    throw new Error('Browser tidak mendukung salin gambar otomatis. Gunakan tombol Unduh PNG.');
  }
  const pngPromise = fetchCardPngBlob(card);
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngPromise })]);
  } catch (err) {
    if (err?.name === 'TypeError') {
      const resolvedBlob = await pngPromise;
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': resolvedBlob })]);
    } else {
      throw err;
    }
  }
}

function upsertCardInState(card) {
  if (!card?.id) return;
  const idx = state.cards.findIndex((c) => c.id === card.id);
  if (idx >= 0) {
    state.cards[idx] = card;
  } else {
    state.cards.unshift(card);
  }
  renderCards();
}

function setSchedulerAlert(message) {
  const alertEl = document.getElementById('scheduler-alert');
  if (!alertEl) return;
  if (!message) {
    alertEl.classList.add('hidden');
    alertEl.textContent = '';
    return;
  }
  alertEl.textContent = message;
  alertEl.classList.remove('hidden');
}

function connectEvents() {
  const es = new EventSource('/api/events');

  es.addEventListener('card:new', (evt) => {
    try {
      const payload = JSON.parse(evt.data);
      const card = payload?.card;
      setSchedulerAlert('');
      if (card) {
        upsertCardInState(card);
        showNewCardBanner(card);
        playNotifySound();
        showBrowserNotification(card);
      } else {
        loadCards();
      }
      showToast(`Kartu baru siap: ${card?.title || 'Kartu baru'}`, 'info');
    } catch {}
  });

  es.addEventListener('card:updated', (evt) => {
    try {
      const payload = JSON.parse(evt.data);
      if (payload?.card) upsertCardInState(payload.card);
    } catch {}
  });

  es.addEventListener('card:failed', (evt) => {
    try {
      const payload = JSON.parse(evt.data);
      if (payload?.card) upsertCardInState(payload.card);
      const reason = payload?.card?.fail_reason || 'Gagal membuat kartu';
      showToast(`Pembuatan kartu gagal: ${reason}`, 'error');
    } catch {}
  });

  es.addEventListener('combos:exhausted', (evt) => {
    try {
      const payload = JSON.parse(evt.data);
      const message = payload?.message || 'Kombinasi habis, tambah paket/area/promo.';
      if (state.settings) {
        state.settings.paused = true;
        renderSettings(state.settings);
      }
      setSchedulerAlert(message);
      showToast(message, 'error');
    } catch {}
  });

  wireProspectSse(es);
}

async function toggleSchedulerPause() {
  if (!state.settings) return;
  try {
    const nextPaused = !state.settings.paused;
    const { settings } = await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ paused: nextPaused }),
    });
    renderSettings(settings);
    if (!nextPaused) setSchedulerAlert('');
    showToast(nextPaused ? 'Penjadwal dijeda.' : 'Penjadwal diaktifkan.');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function resetPackageForm() {
  document.getElementById('package-form').reset();
  document.getElementById('pkg-id').value = '';
  document.getElementById('pkg-active').checked = true;
  document.getElementById('pkg-submit').textContent = 'Tambah Paket';
  document.getElementById('pkg-cancel').classList.add('hidden');
}

function resetAreaForm() {
  document.getElementById('area-form').reset();
  document.getElementById('area-id').value = '';
  document.getElementById('area-active').checked = true;
  document.getElementById('area-submit').textContent = 'Tambah';
  document.getElementById('area-cancel').classList.add('hidden');
}

function resetPromoForm() {
  document.getElementById('promo-form').reset();
  document.getElementById('promo-id').value = '';
  document.getElementById('promo-active').checked = true;
  document.getElementById('promo-submit').textContent = 'Tambah Promo';
  document.getElementById('promo-cancel').classList.add('hidden');
}

async function refreshList(stateKey, endpoint, renderFn) {
  const res = await apiFetch(endpoint);
  state[stateKey] = res.items;
  renderFn();
}

async function handleEntityAction({
  action,
  id,
  prefix,
  endpoint,
  stateKey,
  label,
  getLabel,
  fillForm,
  renderFn,
}) {
  const item = state[stateKey].find((row) => row.id === id);
  if (!item) return;

  if (action === `edit-${prefix}`) {
    fillForm(item);
    return;
  }
  if (action === `toggle-${prefix}`) {
    await apiFetch(`${endpoint}/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !item.active }),
    });
    await refreshList(stateKey, endpoint, renderFn);
    showToast(`Status ${label} diubah.`);
    return;
  }
  if (action === `delete-${prefix}`) {
    const ok = await confirmDialog({
      title: `Hapus ${label}?`,
      text: `Yakin ingin menghapus ${label} "${getLabel(item)}"?`,
    });
    if (!ok) return;
    await apiFetch(`${endpoint}/${id}`, { method: 'DELETE' });
    await refreshList(stateKey, endpoint, renderFn);
    showToast(`${label[0].toUpperCase()}${label.slice(1)} dihapus.`);
  }
}

function bindEvents() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.tab);
      if (btn.dataset.tab === 'statistik') loadStats();
      if (btn.dataset.tab === 'foto-ai') loadHeroes();
    });
  });

  document.getElementById('header-scheduler-btn').addEventListener('click', toggleSchedulerPause);
  document.getElementById('settings-toggle-pause').addEventListener('click', toggleSchedulerPause);

  document.getElementById('settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const payload = {
        seller_name: document.getElementById('set-seller-name').value,
        whatsapp: document.getElementById('set-whatsapp').value,
        tone: document.getElementById('set-tone').value,
        interval_minutes: Number(document.getElementById('set-interval').value),
        active_from: document.getElementById('set-active-from').value,
        active_to: document.getElementById('set-active-to').value,
        daily_cap: Number(document.getElementById('set-daily-cap').value),
        uniqueness_window_days: Number(document.getElementById('set-uniq-days').value),
      };
      const { settings } = await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      renderSettings(settings);
      showToast('Pengaturan tersimpan.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Paket CRUD
  document.getElementById('pkg-cancel').addEventListener('click', resetPackageForm);
  document.getElementById('package-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('pkg-id').value;
    const installVal = document.getElementById('pkg-install').value;
    const payload = {
      name: document.getElementById('pkg-name').value,
      speed_mbps: Number(document.getElementById('pkg-speed').value),
      price_monthly: Number(document.getElementById('pkg-price').value),
      install_fee: installVal === '' ? null : Number(installVal),
      target: document.getElementById('pkg-target').value,
      notes: document.getElementById('pkg-notes').value,
      active: document.getElementById('pkg-active').checked,
    };

    try {
      await apiFetch(id ? `/api/packages/${id}` : '/api/packages', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      showToast(id ? 'Paket diperbarui.' : 'Paket ditambahkan.');
      resetPackageForm();
      await refreshList('packages', '/api/packages', renderPackages);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('packages-tbody').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    try {
      await handleEntityAction({
        action: btn.dataset.action,
        id: btn.dataset.id,
        prefix: 'pkg',
        endpoint: '/api/packages',
        stateKey: 'packages',
        label: 'paket',
        getLabel: (item) => item.name,
        renderFn: renderPackages,
        fillForm: (item) => {
          document.getElementById('pkg-id').value = item.id;
          document.getElementById('pkg-name').value = item.name;
          document.getElementById('pkg-speed').value = item.speed_mbps;
          document.getElementById('pkg-price').value = item.price_monthly;
          document.getElementById('pkg-install').value = item.install_fee ?? '';
          document.getElementById('pkg-target').value = item.target;
          document.getElementById('pkg-notes').value = item.notes ?? '';
          document.getElementById('pkg-active').checked = Boolean(item.active);
          document.getElementById('pkg-submit').textContent = 'Simpan Paket';
          document.getElementById('pkg-cancel').classList.remove('hidden');
          document.getElementById('pkg-name').focus();
        },
      });
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Area CRUD
  document.getElementById('area-cancel').addEventListener('click', resetAreaForm);
  document.getElementById('area-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('area-id').value;
    const payload = {
      name: document.getElementById('area-name').value,
      notes: document.getElementById('area-notes').value,
      active: document.getElementById('area-active').checked,
    };

    try {
      await apiFetch(id ? `/api/areas/${id}` : '/api/areas', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      showToast(id ? 'Area diperbarui.' : 'Area ditambahkan.');
      resetAreaForm();
      await refreshList('areas', '/api/areas', renderAreas);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('areas-tbody').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    try {
      await handleEntityAction({
        action: btn.dataset.action,
        id: btn.dataset.id,
        prefix: 'area',
        endpoint: '/api/areas',
        stateKey: 'areas',
        label: 'area',
        getLabel: (item) => item.name,
        renderFn: renderAreas,
        fillForm: (item) => {
          document.getElementById('area-id').value = item.id;
          document.getElementById('area-name').value = item.name;
          document.getElementById('area-notes').value = item.notes ?? '';
          document.getElementById('area-active').checked = Boolean(item.active);
          document.getElementById('area-submit').textContent = 'Simpan';
          document.getElementById('area-cancel').classList.remove('hidden');
          document.getElementById('area-name').focus();
        },
      });
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Promo CRUD
  document.getElementById('promo-cancel').addEventListener('click', resetPromoForm);
  document.getElementById('promo-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('promo-id').value;
    const payload = {
      text: document.getElementById('promo-text').value,
      valid_from: document.getElementById('promo-from').value || null,
      valid_to: document.getElementById('promo-to').value || null,
      active: document.getElementById('promo-active').checked,
    };

    try {
      await apiFetch(id ? `/api/promos/${id}` : '/api/promos', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      showToast(id ? 'Promo diperbarui.' : 'Promo ditambahkan.');
      resetPromoForm();
      await refreshList('promos', '/api/promos', renderPromos);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('promos-tbody').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    try {
      await handleEntityAction({
        action: btn.dataset.action,
        id: btn.dataset.id,
        prefix: 'promo',
        endpoint: '/api/promos',
        stateKey: 'promos',
        label: 'promo',
        getLabel: (item) => item.text,
        renderFn: renderPromos,
        fillForm: (item) => {
          document.getElementById('promo-id').value = item.id;
          document.getElementById('promo-text').value = item.text;
          document.getElementById('promo-from').value = item.valid_from ?? '';
          document.getElementById('promo-to').value = item.valid_to ?? '';
          document.getElementById('promo-active').checked = Boolean(item.active);
          document.getElementById('promo-submit').textContent = 'Simpan Promo';
          document.getElementById('promo-cancel').classList.remove('hidden');
          document.getElementById('promo-text').focus();
        },
      });
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
  document.getElementById('brochure-mode-select').addEventListener('change', async (e) => {
    try {
      await apiFetch('/api/cards/brochure-mode', {
        method: 'PUT',
        body: JSON.stringify({ mode: e.target.value }),
      });
      showToast('Mode brosur diperbarui.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
  document.getElementById('btn-sample-brochure').addEventListener('click', () => generateSampleBrochures(1));
  document.getElementById('btn-sample-10').addEventListener('click', () => generateSampleBrochures(8));

  document.getElementById('reference-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fileInput = document.getElementById('ref-file');
    const file = fileInput.files?.[0];
    if (!file) {
      showToast('Pilih file gambar terlebih dahulu.', 'error');
      return;
    }
    const submitBtn = document.getElementById('ref-submit');
    submitBtn.disabled = true;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      await apiFetch('/api/settings/references', {
        method: 'POST',
        body: JSON.stringify({
          dataUrl,
          note: document.getElementById('ref-note').value,
        }),
      });
      document.getElementById('reference-form').reset();
      await refreshList('references', '/api/settings/references', renderReferences);
      showToast('Brosur acuan disimpan.');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById('samples-grid')?.addEventListener('click', (e) => {
    const img = e.target.closest('[data-popup-sample]');
    if (!img) return;
    const idx = Number(img.dataset.popupSample) || 0;
    const items = state.sampleBrochures.map((b, i) => ({
      href: b.previewUrl || b.publicUrl,
      title: `Contoh Brosur #${i + 1}`,
      description: `${b.layout || ''} · ${b.paletteName || b.palette || ''}`,
    }));
    openPhotoPopup(items, idx);
  });

  document.getElementById('references-grid').addEventListener('click', async (e) => {
    const img = e.target.closest('[data-popup-ref]');
    if (img) {
      const idx = Number(img.dataset.popupRef) || 0;
      const items = state.references.map((ref) => ({
        href: ref.image_path,
        title: 'Brosur Acuan',
        description: ref.note || '',
      }));
      openPhotoPopup(items, idx);
      return;
    }

    const btn = e.target.closest('button[data-action="delete-ref"]');
    if (!btn) return;
    try {
      const ok = await confirmDialog({
        title: 'Hapus gambar acuan?',
        text: 'Gambar acuan ini akan dihapus permanen.',
      });
      if (!ok) return;
      await apiFetch(`/api/settings/references/${btn.dataset.id}`, { method: 'DELETE' });
      await refreshList('references', '/api/settings/references', renderReferences);
      showToast('Brosur acuan dihapus.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
  document.getElementById('new-card-banner-open').addEventListener('click', () => {
    switchTab('antrean');
    state.cardFilter = 'menunggu';
    renderCards();
    document.getElementById('new-card-banner').classList.add('hidden');
  });

  document.getElementById('new-card-banner-close').addEventListener('click', () => {
    document.getElementById('new-card-banner').classList.add('hidden');
  });

  document.getElementById('btn-test-sound').addEventListener('click', () => {
    playNotifySound();
    showToast('Memutar suara notifikasi.', 'info');
  });

  document.getElementById('btn-enable-notif').addEventListener('click', async () => {
    if (!('Notification' in window)) return;
    await Notification.requestPermission();
    updateNotificationButton();
    if (Notification.permission === 'granted') {
      showToast('Notifikasi browser diaktifkan.');
    }
  });

  document.getElementById('cards-filter-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-card-filter]');
    if (!btn) return;
    state.cardFilter = btn.dataset.cardFilter;
    renderCards();
  });

  document.getElementById('cards-list').addEventListener('click', async (e) => {
    const popupBtn = e.target.closest('[data-popup-card]');
    if (popupBtn) {
      const clickedId = popupBtn.dataset.popupCard;
      const cardsWithImg = state.cards.filter((c) => Boolean(c.previewUrl || c.publicUrl));
      const idx = Math.max(0, cardsWithImg.findIndex((c) => c.id === clickedId));
      const items = cardsWithImg.map((c) => ({
        href: c.previewUrl || c.publicUrl,
        title: c.title || 'Brosur WiFi',
        description: `${c.layout || '-'} · ${c.palette || '-'}`,
      }));
      openPhotoPopup(items, idx);
      return;
    }

    const btn = e.target.closest('button[data-card-action]');
    if (!btn) return;
    const action = btn.dataset.cardAction;
    const id = btn.dataset.id;
    const card = state.cards.find((c) => c.id === id);
    if (!card) return;

    try {
      if (action === 'copy-image') {
        await copyCardImageToClipboard(card);
        showToast('Gambar brosur disalin ke clipboard.');
      } else if (action === 'copy-title') {
        await navigator.clipboard.writeText(card.title || '');
        showToast('Judul listing disalin.');
      } else if (action === 'copy-desc') {
        await navigator.clipboard.writeText(card.description || '');
        showToast('Deskripsi listing disalin.');
      } else if (action === 'mark-posted') {
        const res = await apiFetch(`/api/cards/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'diposting' }),
        });
        upsertCardInState(res.card);
        showToast('Kartu ditandai sudah diposting.');
      } else if (action === 'mark-skipped') {
        const res = await apiFetch(`/api/cards/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'dilewati' }),
        });
        upsertCardInState(res.card);
        showToast('Kartu dilewati.');
      } else if (action === 'regenerate') {
        btn.disabled = true;
        const origLabel = btn.textContent;
        btn.textContent = 'Membuat ulang...';
        try {
          const res = await apiFetch(`/api/cards/${id}/regenerate`, { method: 'POST' });
          upsertCardInState(res.card);
          showToast('Kartu berhasil dibuat ulang.');
        } finally {
          btn.disabled = false;
          btn.textContent = origLabel;
        }
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// ============================================================
// PROSPEK
// ============================================================

const PROSPECT_STATUS_LABELS = {
  baru        : 'Baru',
  dihubungi   : 'Dihubungi',
  'follow-up' : 'Follow-up',
  closing     : 'Closing',
  'tidak minat': 'Tidak Minat',
};
const PROSPECT_STATUS_COLORS = {
  baru        : 'bg-blue-100 text-blue-800',
  dihubungi   : 'bg-indigo-100 text-indigo-800',
  'follow-up' : 'bg-amber-100 text-amber-800',
  closing     : 'bg-emerald-100 text-emerald-800',
  'tidak minat': 'bg-slate-200 text-slate-600',
};

function prospectStatusBadge(status) {
  const cls = PROSPECT_STATUS_COLORS[status] || 'bg-slate-100 text-slate-700';
  const lbl = PROSPECT_STATUS_LABELS[status] || status;
  return `<span class="inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${cls}">${escapeHtml(lbl)}</span>`;
}

function checkFollowUpReminders() {
  const banner = document.getElementById('followup-banner');
  if (!banner) return;
  const now = new Date();
  const due = state.prospects.filter((p) => {
    if (!p.followup_at) return false;
    const d = new Date(p.followup_at);
    return d <= now && p.status !== 'tidak minat' && p.status !== 'closing';
  });
  if (due.length) {
    banner.textContent = `⏰ ${due.length} prospek butuh follow-up sekarang! Cek tab Prospek.`;
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }
}

function renderProspects() {
  const listEl = document.getElementById('prospects-list');
  const totalEl = document.getElementById('prospect-total');
  if (!listEl) return;

  const filter = state.prospectFilter;
  const visible = filter === 'semua'
    ? state.prospects
    : state.prospects.filter((p) => p.status === filter);

  if (totalEl) totalEl.textContent = `${visible.length} prospek`;

  document.querySelectorAll('.prs-filter').forEach((btn) => {
    const active = btn.dataset.pf === filter;
    btn.className = active
      ? 'prs-filter rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white'
      : 'prs-filter rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200';
  });

  if (!visible.length) {
    listEl.innerHTML = `<div class="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">Belum ada prospek berstatus "${escapeHtml(filter)}".</div>`;
    return;
  }

  listEl.innerHTML = visible.map((p) => {
    const drafts = p.draft_comments || p.draft_dms
      ? `<div class="mt-3 space-y-2">
          ${(p.draft_comments || []).map((c, i) => `
            <div class="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <span class="mt-0.5 shrink-0 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">KOM ${i+1}</span>
              <span class="flex-1 text-xs text-slate-800">${escapeHtml(c)}</span>
              <button data-prs-action="copy-comment" data-text="${escapeHtml(c)}" type="button" class="shrink-0 rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100">Salin</button>
            </div>`).join('')}
          ${(p.draft_dms || []).map((d, i) => `
            <div class="flex items-start gap-2 rounded-lg border border-indigo-100 bg-indigo-50 p-2.5">
              <span class="mt-0.5 shrink-0 rounded bg-indigo-200 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">DM ${i+1}</span>
              <span class="flex-1 text-xs text-slate-800 whitespace-pre-line">${escapeHtml(d)}</span>
              <button data-prs-action="copy-dm" data-text="${escapeHtml(d)}" type="button" class="shrink-0 rounded border border-indigo-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100">Salin</button>
            </div>`).join('')}
        </div>` : '';
    const followupBadge = p.followup_at
      ? `<span class="rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-medium text-amber-800">Follow-up: ${new Date(p.followup_at).toLocaleDateString('id-ID')}</span>`
      : '';
    return `
      <article class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            ${prospectStatusBadge(p.status)}
            ${p.label ? `<span class="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">${escapeHtml(p.label)}</span>` : ''}
            <span class="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600">${escapeHtml(extractProspectPlatform(p))}</span>
            ${followupBadge}
          </div>
          <span class="text-[11px] text-slate-400">${formatDateTimeId(p.created_at)}</span>
        </div>
        <div class="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700 whitespace-pre-line leading-relaxed">${escapeHtml(p.source_text)}</div>
        ${p.note ? `<div class="text-xs text-slate-500 italic">Catatan: ${escapeHtml(p.note)}</div>` : ''}
        ${drafts}
        <div class="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <button data-prs-action="generate-draft" data-id="${p.id}" type="button" class="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700">Generate Draf Komentar &amp; DM</button>
          <select data-prs-action="change-status" data-id="${p.id}" class="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-700">
            ${Object.entries(PROSPECT_STATUS_LABELS).map(([val, lbl]) =>
              `<option value="${val}" ${p.status === val ? 'selected' : ''}>${lbl}</option>`
            ).join('')}
          </select>
          <input type="datetime-local" data-prs-action="set-followup" data-id="${p.id}" value="${toLocalDatetimeInputValue(p.followup_at)}" class="rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-700" title="Tanggal follow-up" />
          <button data-prs-action="delete-prospect" data-id="${p.id}" type="button" class="ml-auto rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100">Hapus</button>
        </div>
      </article>`;
  }).join('');
}

async function loadProspects() {
  try {
    const res = await apiFetch('/api/prospects?limit=100');
    state.prospects = res.items;
    renderProspects();
    checkFollowUpReminders();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function bindProspectEvents() {
  // Filter buttons
  document.getElementById('prospect-filter-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-pf]');
    if (!btn) return;
    state.prospectFilter = btn.dataset.pf;
    renderProspects();
  });

  // Add prospect form
  document.getElementById('prospect-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const payload = {
        source_text: document.getElementById('prs-text').value,
        label      : document.getElementById('prs-label').value || null,
        platform   : document.getElementById('prs-platform').value,
        url        : document.getElementById('prs-url').value || null,
      };
      await apiFetch('/api/prospects', { method: 'POST', body: JSON.stringify(payload) });
      document.getElementById('prospect-form').reset();
      showToast('Prospek disimpan.');
      await loadProspects();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Prospect list actions (delegated)
  document.getElementById('prospects-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-prs-action]');
    if (!btn) return;
    const action = btn.dataset.prsAction;
    const id = btn.dataset.id;

    try {
      if (action === 'copy-comment' || action === 'copy-dm') {
        await navigator.clipboard.writeText(btn.dataset.text || '');
        showToast('Draf disalin ke clipboard.');
      } else if (action === 'generate-draft') {
        btn.disabled = true;
        btn.textContent = 'Memproses...';
        try {
          await apiFetch(`/api/prospects/${id}/draft`, { method: 'POST', body: JSON.stringify({ tone: state.settings?.tone ?? 'santai' }) });
          showToast('Draf komentar & DM berhasil dibuat.');
          await loadProspects();
        } finally {
          btn.disabled = false;
          btn.textContent = 'Generate Draf Komentar & DM';
        }
      } else if (action === 'delete-prospect') {
        const ok = await confirmDialog({
          title: 'Hapus prospek?',
          text: 'Data prospek dan draf terkait akan dihapus.',
        });
        if (!ok) return;
        await apiFetch(`/api/prospects/${id}`, { method: 'DELETE' });
        showToast('Prospek dihapus.');
        await loadProspects();
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Status change & follow-up (delegated via change event)
  document.getElementById('prospects-list').addEventListener('change', async (e) => {
    const el = e.target.closest('[data-prs-action]');
    if (!el) return;
    const action = el.dataset.prsAction;
    const id = el.dataset.id;
    try {
      if (action === 'change-status') {
        await apiFetch(`/api/prospects/${id}`, { method: 'PATCH', body: JSON.stringify({ status: el.value }) });
        showToast('Status prospek diperbarui.');
        await loadProspects();
      } else if (action === 'set-followup') {
        const val = el.value ? new Date(el.value).toISOString() : null;
        await apiFetch(`/api/prospects/${id}`, { method: 'PATCH', body: JSON.stringify({ followup_at: val }) });
        showToast('Tanggal follow-up disimpan.');
        await loadProspects();
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// ============================================================
// TEMPLATE
// ============================================================

function renderTemplates() {
  const tbody = document.getElementById('templates-tbody');
  if (!tbody) return;

  const filter = state.templateFilter;
  const visible = filter === 'semua'
    ? state.templates
    : state.templates.filter((t) => (t.category || 'komentar') === filter);

  document.querySelectorAll('.tpl-filter').forEach((btn) => {
    const active = btn.dataset.tf === filter;
    btn.className = active
      ? 'tpl-filter rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white'
      : 'tpl-filter rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200';
  });

  if (!visible.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="py-6 text-center text-sm text-slate-500">Belum ada template${filter !== 'semua' ? ` kategori "${filter}"` : ''}.</td></tr>`;
    return;
  }

  tbody.innerHTML = visible.map((t) => `
    <tr class="hover:bg-slate-50/70">
      <td class="py-3 pr-3 font-medium text-slate-900">${escapeHtml(t.title)}</td>
      <td class="py-3 pr-3"><span class="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">${escapeHtml(t.category || 'komentar')}</span></td>
      <td class="py-3 pr-3 max-w-xs text-xs text-slate-700 truncate">${escapeHtml(t.body)}</td>
      <td class="py-3 pr-3">${statusPill(t.active !== false)}</td>
      <td class="py-3 text-right whitespace-nowrap">
        <button data-tpl-action="copy-tpl" data-text="${escapeHtml(t.body)}" type="button" class="mr-1 rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100">Salin</button>
        <button data-tpl-action="edit-tpl" data-id="${t.id}" type="button" class="mr-1 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100">Edit</button>
        <button data-tpl-action="delete-tpl" data-id="${t.id}" type="button" class="rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100">Hapus</button>
      </td>
    </tr>`).join('');
}

async function loadTemplates() {
  try {
    const res = await apiFetch('/api/templates');
    state.templates = res.items;
    renderTemplates();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function resetTemplateForm() {
  document.getElementById('template-form').reset();
  document.getElementById('tpl-id').value = '';
  document.getElementById('tpl-active').checked = true;
  document.getElementById('tpl-submit').textContent = 'Simpan';
  document.getElementById('tpl-cancel').classList.add('hidden');
}

function bindTemplateEvents() {
  document.getElementById('template-filter-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-tf]');
    if (!btn) return;
    state.templateFilter = btn.dataset.tf;
    renderTemplates();
  });

  document.getElementById('tpl-cancel').addEventListener('click', resetTemplateForm);

  document.getElementById('template-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('tpl-id').value;
    const payload = {
      title   : document.getElementById('tpl-title').value,
      body    : document.getElementById('tpl-body').value,
      category: document.getElementById('tpl-category').value,
      active  : document.getElementById('tpl-active').checked,
    };
    try {
      await apiFetch(id ? `/api/templates/${id}` : '/api/templates', {
        method: id ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      showToast(id ? 'Template diperbarui.' : 'Template disimpan.');
      resetTemplateForm();
      await loadTemplates();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('templates-tbody').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-tpl-action]');
    if (!btn) return;
    const action = btn.dataset.tplAction;
    try {
      if (action === 'copy-tpl') {
        await navigator.clipboard.writeText(btn.dataset.text || '');
        showToast('Template disalin ke clipboard.');
      } else if (action === 'edit-tpl') {
        const item = state.templates.find((t) => t.id === btn.dataset.id);
        if (!item) return;
        document.getElementById('tpl-id').value = item.id;
        document.getElementById('tpl-title').value = item.title;
        document.getElementById('tpl-body').value = item.body;
        document.getElementById('tpl-category').value = item.category || 'komentar';
        document.getElementById('tpl-active').checked = item.active !== false;
        document.getElementById('tpl-submit').textContent = 'Perbarui';
        document.getElementById('tpl-cancel').classList.remove('hidden');
        document.getElementById('tpl-title').focus();
      } else if (action === 'delete-tpl') {
        const ok = await confirmDialog({
          title: 'Hapus template?',
          text: 'Template balasan ini akan dihapus.',
        });
        if (!ok) return;
        await apiFetch(`/api/templates/${btn.dataset.id}`, { method: 'DELETE' });
        showToast('Template dihapus.');
        await loadTemplates();
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

// ============================================================
// STATISTIK
// ============================================================

async function loadStats() {
  try {
    const data = await apiFetch('/api/stats');

    // Cards summary
    const ct = data.cards?.totals ?? {};
    document.getElementById('stat-total-cards').textContent = ct.total ?? 0;
    document.getElementById('stat-menunggu').textContent    = ct.menunggu ?? 0;
    document.getElementById('stat-diposting').textContent   = ct.diposting ?? 0;
    document.getElementById('stat-dilewati').textContent    = ct.dilewati ?? 0;
    document.getElementById('stat-gagal').textContent       = ct.gagal ?? 0;

    // Prospect summary
    const pt = data.prospects?.totals ?? {};
    document.getElementById('stat-prs-total').textContent    = pt.total ?? 0;
    document.getElementById('stat-prs-ditindak').textContent = (pt.dihubungi ?? 0) + (pt['follow-up'] ?? 0) + (pt.closing ?? 0);
    document.getElementById('stat-prs-dilewati').textContent = pt['tidak minat'] ?? 0;

    // Daily table
    const tbody = document.getElementById('stats-daily-tbody');
    const days = data.cards?.byDay ?? [];
    if (!days.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="py-4 text-center text-sm text-slate-500">Belum ada data harian.</td></tr>';
    } else {
      tbody.innerHTML = days.slice().reverse().map((d) => `
        <tr class="hover:bg-slate-50">
          <td class="py-2 pr-4 font-medium text-slate-800">${escapeHtml(d.date)}</td>
          <td class="py-2 pr-4 font-semibold">${d.total}</td>
          <td class="py-2 pr-4 text-blue-700">${d.menunggu}</td>
          <td class="py-2 pr-4 text-emerald-700">${d.diposting}</td>
          <td class="py-2 pr-4 text-amber-700">${d.dilewati}</td>
          <td class="py-2 text-rose-700">${d.gagal}</td>
        </tr>`).join('');
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function bindStatsEvents() {
  document.getElementById('btn-refresh-stats')?.addEventListener('click', loadStats);
}

// ========= FOTO HERO (unggah foto + saran prompt untuk model luar) =========

async function loadHeroes() {
  const grid = document.getElementById('hero-grid');
  if (!grid) return;
  grid.innerHTML = '<p class="col-span-4 text-center text-sm text-slate-400">Memuat...</p>';
  try {
    const res = await apiFetch('/api/heroes');
    const { heroes } = res;
    state.heroes = heroes || [];
    if (!state.heroes.length) {
      grid.innerHTML = '<p class="col-span-4 text-center text-sm text-slate-400">Belum ada foto hero. Unggah foto dari model AI pilihanmu.</p>';
      return;
    }
    grid.innerHTML = state.heroes.map((h, idx) => `
      <div class="relative group rounded-xl overflow-hidden border border-slate-200 shadow-sm bg-slate-100">
        <img src="${escapeHtml(h.url)}" data-popup-hero="${idx}" title="Klik untuk perbesar" alt="${escapeHtml(h.filename)}" class="w-full aspect-square object-cover cursor-zoom-in transition group-hover:scale-[1.03]">
        <div class="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-end p-2.5 gap-1.5">
          <p class="text-white text-xs text-center truncate w-full">${escapeHtml(h.filename)}</p>
          <div class="pointer-events-auto flex items-center gap-1.5">
            <button type="button" data-popup-hero="${idx}" class="rounded-lg bg-white/95 px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-white">
              🔍 Lihat
            </button>
            <button type="button" data-delete-hero="${escapeHtml(h.filename)}" class="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700">
              🗑️ Hapus
            </button>
          </div>
        </div>
      </div>
    `).join('');
  } catch (err) {
    grid.innerHTML = `<p class="col-span-4 text-center text-sm text-red-500">Gagal memuat: ${err.message}</p>`;
  }
}

const HERO_PROMPT_IDEAS = [
  {
    label: 'Pasangan muda di kafe Bali',
    note: 'Umum / Bali',
    foreground: 'wooden Bali cafe tabletop',
    subject: 'young Indonesian couple smiling together over an open laptop and iced coffee',
    topEdge: 'a slim wooden roof beam',
    leftBg: 'calm, softly blurred sunlit tropical foliage',
  },
  {
    label: 'Anak kos belajar dengan laptop',
    note: 'Paket kos',
    foreground: 'warm wooden kos study table',
    subject: 'Indonesian university student smiling while studying on a sleek laptop with notebooks',
    topEdge: 'a thin curtain valence',
    leftBg: 'calm, softly blurred sunlit sheer white curtain bokeh',
  },
  {
    label: 'Keluarga santai di ruang tamu',
    note: 'Paket rumah',
    foreground: 'wide teak living room coffee table',
    subject: 'happy Indonesian family relaxing together on a sofa watching a tablet',
    topEdge: 'a slim timber ceiling beam',
    leftBg: 'calm, softly blurred warm sunlit living room wall bokeh',
  },
  {
    label: 'Pekerja remote di teras vila Bali',
    note: 'Rumah / kontrakan',
    foreground: 'sunlit teak terrace counter',
    subject: 'young Indonesian freelancer typing cheerfully on a laptop beside a ceramic mug',
    topEdge: 'a narrow bamboo eave',
    leftBg: 'calm, softly blurred sunlit palm leaves and warm cream wall bokeh',
  },
  {
    label: 'Ibu dan anak video call',
    note: 'Paket rumah',
    foreground: 'bright wooden dining tabletop',
    subject: 'Indonesian mother and daughter smiling and waving during a video call on a tablet',
    topEdge: 'a slim wooden ceiling beam',
    leftBg: 'calm, softly blurred warm sunlit kitchen greenery bokeh',
  },
  {
    label: 'Anak muda main game online',
    note: 'Paket kos',
    foreground: 'sleek matte gaming desk surface',
    subject: 'young Indonesian gamer wearing a headset smiling at a glowing monitor setup',
    topEdge: 'a narrow minimalist wall shelf',
    leftBg: 'calm, softly blurred warm ambient studio wall bokeh',
  },
  {
    label: 'Pria berudeng batik tersenyum',
    note: 'Umum / Bali',
    foreground: 'warm teak veranda counter',
    subject: 'friendly Balinese man wearing a batik udeng and casual shirt holding a smartphone',
    topEdge: 'a slim wooden pergola beam',
    leftBg: 'calm, softly blurred sunlit frangipani leaves and tropical garden bokeh',
  },
  {
    label: 'Pemilik usaha UMKM di Bali',
    note: 'Bisnis / rumah',
    foreground: 'clean wooden shop counter',
    subject: 'cheerful Indonesian cafe owner smiling while managing orders on a sleek laptop',
    topEdge: 'a slim timber ceiling beam',
    leftBg: 'calm, softly blurred sunlit tropical plant and cream wall bokeh',
  },
];

function buildSuggestedHeroPrompt(idea) {
  return [
    `A 1:1 square aspect ratio, 24mm wide-angle lifestyle photograph taken 4 meters back across a broad, creamy out-of-focus ${idea.foreground} that fills the entire bottom half of the frame up to the middle.`,
    `High in the upper-right quadrant behind the far edge of the table, a small-scale ${idea.subject}, their heads close to the top border right beneath ${idea.topEdge} brushing the very top edge.`,
    `The entire upper-left side is ${idea.leftBg} leaving clean layout space.`,
    'Warm Bali morning light, crisp focus on the subject, clean unmarked surfaces, blank screens, 1:1 square commercial lifestyle photography.',
  ].join(' ');
}

function renderHeroPromptSuggestions() {
  const box = document.getElementById('hero-prompt-suggestions');
  if (!box) return;
  box.innerHTML = HERO_PROMPT_IDEAS.map((idea, i) => `
    <div class="rounded-xl border border-slate-200 p-3">
      <div class="mb-1 flex items-center justify-between gap-2">
        <p class="text-sm font-semibold text-slate-800">${escapeHtml(idea.label)}</p>
        <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">${escapeHtml(idea.note)}</span>
      </div>
      <p class="mb-2 text-xs leading-relaxed text-slate-500">${escapeHtml(buildSuggestedHeroPrompt(idea))}</p>
      <button type="button" data-copy-hero-prompt="${i}" class="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">📋 Salin Prompt</button>
    </div>`).join('');
}

async function uploadHeroFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  const btn = document.getElementById('btn-upload-hero');
  btn.disabled = true;
  let ok = 0;
  for (const [i, file] of files.entries()) {
    btn.textContent = `Mengunggah ${i + 1}/${files.length}...`;
    try {
      const res = await fetch('/api/heroes/upload', {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || `Gagal (${res.status})`);
      ok += 1;
    } catch (err) {
      showToast(`${file.name}: ${err.message}`, 'error');
    }
  }
  btn.disabled = false;
  btn.textContent = '⬆️ Unggah Foto';
  if (ok) showToast(`${ok} foto hero diunggah.`);
  await loadHeroes();
}

function bindHeroEvents() {
  renderHeroPromptSuggestions();

  const fileInput = document.getElementById('hero-upload-input');
  const dropzone = document.getElementById('hero-upload-dropzone');

  document.getElementById('btn-upload-hero')?.addEventListener('click', () => {
    fileInput?.click();
  });
  dropzone?.addEventListener('click', () => {
    fileInput?.click();
  });
  fileInput?.addEventListener('change', async (e) => {
    const input = e.target;
    await uploadHeroFiles(input.files);
    input.value = '';
  });

  if (dropzone) {
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('border-slate-900', 'bg-slate-100');
    });
    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('border-slate-900', 'bg-slate-100');
    });
    dropzone.addEventListener('drop', async (e) => {
      e.preventDefault();
      dropzone.classList.remove('border-slate-900', 'bg-slate-100');
      if (e.dataTransfer?.files?.length) {
        await uploadHeroFiles(e.dataTransfer.files);
      }
    });
  }

  document.getElementById('btn-suggest-hero-prompt')?.addEventListener('click', async () => {
    const topicEl = document.getElementById('hero-custom-topic');
    const outEl = document.getElementById('hero-custom-prompt');
    const btn = document.getElementById('btn-suggest-hero-prompt');
    if (!outEl || !btn) return;
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = '⏳ Membuat...';
    try {
      const res = await apiFetch('/api/heroes/suggest-prompt', {
        method: 'POST',
        body: JSON.stringify({ topic: topicEl?.value?.trim() || '' }),
      });
      if (res.prompt) {
        outEl.value = res.prompt;
        showToast('Prompt 1:1 dibuat (posisi objek kuadran kanan atas).');
      }
    } catch (err) {
      showToast(`Gagal membuat prompt: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  });

  document.getElementById('btn-copy-custom-prompt')?.addEventListener('click', async () => {
    const val = document.getElementById('hero-custom-prompt')?.value?.trim();
    if (!val) {
      showToast('Klik "Generate Prompt AI" terlebih dahulu.', 'error');
      return;
    }
    try {
      await navigator.clipboard.writeText(val);
      showToast('Prompt custom disalin.');
    } catch {
      showToast('Gagal menyalin prompt. Salin manual dari kotak.', 'error');
    }
  });

  document.getElementById('hero-prompt-suggestions')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-copy-hero-prompt]');
    if (!btn) return;
    const idea = HERO_PROMPT_IDEAS[Number(btn.dataset.copyHeroPrompt)];
    if (!idea) return;
    try {
      await navigator.clipboard.writeText(buildSuggestedHeroPrompt(idea));
      showToast('Prompt disalin.');
    } catch {
      showToast('Gagal menyalin prompt. Salin manual dari teks.', 'error');
    }
  });

  document.getElementById('btn-refresh-heroes')?.addEventListener('click', loadHeroes);

  document.getElementById('hero-grid')?.addEventListener('click', async (e) => {
    const popupTarget = e.target.closest('[data-popup-hero]');
    if (popupTarget) {
      const idx = Number(popupTarget.dataset.popupHero) || 0;
      const items = state.heroes.map((h) => ({
        href: h.url,
        title: h.filename,
        description: 'Foto Hero Brosur',
      }));
      openPhotoPopup(items, idx);
      return;
    }

    const btn = e.target.closest('[data-delete-hero]');
    if (!btn) return;
    const filename = btn.dataset.deleteHero;
    const ok = await confirmDialog({
      title: 'Hapus foto hero?',
      text: `Yakin ingin menghapus foto "${filename}"?`,
    });
    if (!ok) return;
    try {
      await apiFetch(`/api/heroes/${filename}`, { method: 'DELETE' });
      showToast('Foto dihapus.');
      await loadHeroes();
    } catch (err) {
      showToast(`Gagal hapus: ${err.message}`, 'error');
    }
  });
}

// wire prospek SSE
function wireProspectSse(es) {
  es.addEventListener('prospect:drafted', () => {
    loadProspects();
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  const savedTab = localStorage.getItem(STORAGE_TAB_KEY) || 'antrean';
  switchTab(savedTab);
  updateNotificationButton();
  bindEvents();
  bindProspectEvents();
  bindTemplateEvents();
  bindStatsEvents();
  bindHeroEvents();
  connectEvents();
  checkFollowUpReminders();
  await checkServerHealth();
  await Promise.all([loadAllSettingsData(), loadCards(), loadProspects(), loadTemplates()]);
  if (savedTab === 'statistik') loadStats();
  if (savedTab === 'foto-ai') loadHeroes();

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      loadCards();
      checkFollowUpReminders();
    }
  });
});
