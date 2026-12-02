// Util bersama untuk halaman admin
async function api(url, opts = {}) {
  const r = await fetch(url, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opts });
  if (r.status === 401 && !url.includes('/login')) { location.href = '/admin/login/'; throw new Error('unauth'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Terjadi kesalahan'), { data: j, status: r.status });
  return j;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (t) => (t ? new Date(t).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
function showMsg(el, type, text) { el.className = `msg show ${type}`; el.textContent = text; }
function renderNav(active) {
  const items = [['dashboard', 'Dashboard'], ['communities', 'Instansi & Form'], ['checkin', 'Check-in'], ['voucher', 'Tukar Souvenir'], ['peserta', 'Data peserta']];
  document.getElementById('nav').innerHTML =
    items.map(([k, l]) => `<a href="/admin/${k}/" class="${k === active ? 'active' : ''}">${l}</a>`).join('') +
    `<span class="sp"></span><a class="nav-visit" href="/" target="_blank" rel="noopener">Form pendaftaran ↗</a><button class="nav-logout" id="logout">Keluar</button>`;
  document.getElementById('logout').onclick = async () => { await api('/api/admin/logout', { method: 'POST' }); location.href = '/admin/login/'; };
}
