const state = {
  user: null,
  lookups: null,
  view: 'overview',
  subTab: {
    departments: 'departments',
    users: 'users',
    analytics: 'queries',
  },
  filters: {
    complaints: { q: '', status: '', priority: '' },
    tasks: { status: '', mine: false },
    assets: { q: '', status: '', asset_type: '' },
  },
  queries: [],
  activeQueryId: null,
  activeQueryResult: null,
  routines: null,
};

/* ---------- HELPERS ---------- */

async function api(url, options = {}) {
  const init = {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  };
  if (init.body && typeof init.body !== 'string') {
    init.body = JSON.stringify(init.body);
  }
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.message || `Request failed (${res.status})`);
  }
  return data;
}

function esc(val) {
  return String(val ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fmtMoney(val) {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num)) return '$0.00';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(num);
}

function fmtDate(val) {
  if (!val) return '—';
  const s = String(val);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toISOString().slice(0, 10);
}

function fmtLabel(val) {
  return String(val ?? '').replaceAll('_', ' ');
}

function statusPill(val) {
  const map = {
    working: 'pill-ok',
    closed: 'pill-ok',
    done: 'pill-ok',
    low: 'pill-neutral',
    medium: 'pill-warn',
    in_progress: 'pill-warn',
    under_repair: 'pill-warn',
    pending: 'pill-warn',
    open: 'pill-danger',
    damaged: 'pill-danger',
    high: 'pill-danger',
  };
  const cls = map[val] || 'pill-neutral';
  return `<span class="pill ${cls}">${esc(fmtLabel(val))}</span>`;
}

function toast(message, type = 'info') {
  const region = document.getElementById('toast-region');
  const node = document.createElement('div');
  node.className = `toast ${type === 'error' ? 'is-error' : type === 'success' ? 'is-success' : ''}`;
  node.textContent = message;
  region.append(node);
  setTimeout(() => node.remove(), 3600);
}

function canEdit(roles) {
  return state.user && roles.includes(state.user.role_name);
}

/* ---------- MWG ACCESSIBLE VALIDATION & DIALOG FALLBACK ---------- */

function setupAriaValidation() {
  const linkError = (el, shown) => {
    const errorId = el.dataset.error;
    if (!errorId) return;
    const ids = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const supportsUserInvalid = CSS.supports('selector(:user-invalid)');
  const syncAria = (el) => {
    if (!el.matches?.('input, select, textarea')) return;
    const invalid = supportsUserInvalid
      ? el.matches(':user-invalid')
      : el.classList.contains('user-invalid-fallback');
    el.setAttribute('aria-invalid', invalid ? 'true' : 'false');
    linkError(el, invalid);
  };

  document.addEventListener('blur', (e) => {
    if (!supportsUserInvalid && e.target.checkValidity) {
      e.target.classList.toggle('user-invalid-fallback', !e.target.validity.valid);
    }
    syncAria(e.target);
  }, true);

  document.addEventListener('input', (e) => {
    if (!supportsUserInvalid && e.target.classList?.contains('user-invalid-fallback')) {
      e.target.classList.toggle('user-invalid-fallback', !e.target.validity.valid);
    }
    if (e.target.hasAttribute?.('aria-invalid')) syncAria(e.target);
  });

  document.addEventListener('invalid', (e) => {
    if (!supportsUserInvalid) e.target.classList.add('user-invalid-fallback');
    syncAria(e.target);
  }, true);
}

function setupDialogLightDismissFallback() {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const outside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  }
}

/* ---------- MODALS ---------- */

const recordDialog = document.getElementById('record-dialog');
const confirmDialog = document.getElementById('confirm-dialog');
let activeFormSubmit = null;

function openFormModal({ title, submitLabel = 'Save changes', fields, onSubmit }) {
  const titleEl = document.getElementById('record-dialog-title');
  const fieldsEl = document.getElementById('record-form-fields');
  const errEl = document.getElementById('record-form-error');
  const submitBtn = document.getElementById('record-submit-btn');

  titleEl.textContent = title;
  submitBtn.textContent = submitLabel;
  errEl.hidden = true;
  errEl.textContent = '';

  fieldsEl.innerHTML = fields
    .map((f, idx) => {
      const id = `field-${f.name}`;
      const spanClass = f.full ? 'span-2' : '';
      const auto = idx === 0 ? 'autofocus' : '';
      const req = f.required ? 'required' : '';
      const hintHtml = f.hint ? `<span id="${id}-hint" class="hint">${esc(f.hint)}</span>` : '';
      const desc = f.hint ? `aria-describedby="${id}-hint"` : '';
      let control = '';

      if (f.type === 'select') {
        const opts = f.options
          .map((o) => {
            const val = String(o.value ?? '');
            const sel = String(f.value ?? '') === val ? 'selected' : '';
            return `<option value="${esc(val)}" ${sel}>${esc(o.label)}</option>`;
          })
          .join('');
        control = `<select id="${id}" name="${esc(f.name)}" ${req} ${auto} ${desc}>${opts}</select>`;
      } else if (f.type === 'textarea') {
        control = `<textarea id="${id}" name="${esc(f.name)}" ${req} ${auto} ${desc} placeholder="${esc(f.placeholder || '')}">${esc(f.value ?? '')}</textarea>`;
      } else {
        const step = f.step ? `step="${f.step}"` : '';
        const min = f.min !== undefined ? `min="${f.min}"` : '';
        const minLen = f.minlength ? `minlength="${f.minlength}"` : '';
        control = `<input type="${esc(f.type || 'text')}" id="${id}" name="${esc(f.name)}" value="${esc(f.value ?? '')}" ${req} ${auto} ${step} ${min} ${minLen} ${desc} placeholder="${esc(f.placeholder || '')}">`;
      }

      return `<div class="field ${spanClass}">
        <label for="${id}">${esc(f.label)}${f.required ? ' *' : ''}</label>
        ${hintHtml}
        ${control}
      </div>`;
    })
    .join('');

  activeFormSubmit = onSubmit;
  recordDialog.showModal();
}

document.getElementById('record-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const errEl = document.getElementById('record-form-error');
  if (!form.reportValidity()) return;

  const data = Object.fromEntries(new FormData(form).entries());
  const btn = document.getElementById('record-submit-btn');
  btn.disabled = true;
  errEl.hidden = true;

  try {
    await activeFormSubmit(data);
    recordDialog.close();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
  }
});

function confirmDelete(message) {
  return new Promise((resolve) => {
    document.getElementById('confirm-dialog-message').textContent = message;
    confirmDialog.returnValue = '';
    const onClose = () => {
      const confirmed = confirmDialog.returnValue === 'confirm';
      confirmDialog.returnValue = '';
      confirmDialog.removeEventListener('close', onClose);
      resolve(confirmed);
    };
    confirmDialog.addEventListener('close', onClose);
    confirmDialog.showModal();
  });
}

for (const btn of document.querySelectorAll('[data-close-dialog]')) {
  btn.addEventListener('click', () => {
    document.getElementById(btn.dataset.closeDialog)?.close();
  });
}

/* ---------- AUTH FLOW ---------- */

async function loadHealthBadge() {
  const authPill = document.getElementById('auth-db-status');
  const countsEl = document.getElementById('auth-schema-counts');
  const appBadge = document.getElementById('app-db-badge');
  try {
    const h = await api('/api/health');
    const totalRows = h.tables.reduce((acc, t) => acc + t.row_count, 0);
    authPill.textContent = `Supabase PostgreSQL connected (${h.tables.length} tables, ${totalRows} rows)`;
    authPill.classList.remove('is-error');
    countsEl.innerHTML = h.tables
      .map(
        (t) => `<div class="schema-stat"><dt>${esc(fmtLabel(t.table_name))}</dt><dd>${t.row_count}</dd></div>`
      )
      .join('');
    appBadge.textContent = `Supabase live: ${h.tables.length} tables (${totalRows} rows)`;
  } catch (err) {
    authPill.textContent = `Database error: ${err.message}`;
    authPill.classList.add('is-error');
    appBadge.textContent = 'Database unreachable';
  }
}

async function loadLookups() {
  state.lookups = await api('/api/lookups');
}

function showAuthScreen() {
  document.getElementById('app-shell').hidden = true;
  document.getElementById('auth-screen').hidden = false;
  loadHealthBadge();
}

async function enterApp(user) {
  state.user = user;
  document.getElementById('auth-screen').hidden = true;
  document.getElementById('app-shell').hidden = false;
  document.getElementById('current-username').textContent = user.username;
  document.getElementById('current-role').textContent = user.role_name;
  document.getElementById('current-dept').textContent = user.department_name || '';

  for (const navBtn of document.querySelectorAll('.nav-item[data-roles]')) {
    const allowed = navBtn.dataset.roles.split(',');
    navBtn.hidden = !allowed.includes(user.role_name);
  }

  await Promise.all([loadLookups(), loadHealthBadge()]);
  await navigateTo('overview');
}

for (const tabBtn of document.querySelectorAll('[data-auth-tab]')) {
  tabBtn.addEventListener('click', () => {
    const target = tabBtn.dataset.authTab;
    for (const b of document.querySelectorAll('[data-auth-tab]')) {
      const active = b.dataset.authTab === target;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    }
    document.getElementById('signin-form').hidden = target !== 'signin';
    document.getElementById('register-form').hidden = target !== 'register';
  });
}

for (const chip of document.querySelectorAll('[data-fill-user]')) {
  chip.addEventListener('click', () => {
    const input = document.getElementById('login-username');
    input.value = chip.dataset.fillUser;
    document.getElementById('login-password').focus();
  });
}

for (const pwBtn of document.querySelectorAll('[data-toggle-pw]')) {
  pwBtn.addEventListener('click', () => {
    const input = document.getElementById(pwBtn.dataset.togglePw);
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    pwBtn.textContent = showing ? 'Show' : 'Hide';
    pwBtn.setAttribute('aria-pressed', String(!showing));
  });
}

document.getElementById('signin-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const errEl = document.getElementById('signin-server-error');
  errEl.hidden = true;
  if (!form.reportValidity()) return;

  try {
    const { user } = await api('/api/auth/login', {
      method: 'POST',
      body: {
        username: form.username.value.trim(),
        password: form.password.value,
      },
    });
    form.reset();
    toast(`Signed in as ${user.username}`, 'success');
    await enterApp(user);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  }
});

document.getElementById('register-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const errEl = document.getElementById('register-server-error');
  errEl.hidden = true;
  if (!form.reportValidity()) return;

  try {
    const { user } = await api('/api/auth/register', {
      method: 'POST',
      body: {
        username: form.username.value.trim(),
        email: form.email.value.trim(),
        password: form.password.value,
      },
    });
    form.reset();
    toast(`Account created for ${user.username}`, 'success');
    await enterApp(user);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  }
});

document.getElementById('logout-btn').addEventListener('click', async () => {
  await api('/api/auth/logout', { method: 'POST' });
  state.user = null;
  toast('Signed out');
  showAuthScreen();
});

/* ---------- NAVIGATION ---------- */

const VIEW_META = {
  overview: {
    title: 'Operations overview',
    subtitle: 'Live metrics across municipal departments, assets, complaints, and field maintenance.',
  },
  complaints: {
    title: 'Resident complaints',
    subtitle: 'Log, triage, update, and resolve complaints linked to locations and departments.',
  },
  tasks: {
    title: 'Maintenance tasks',
    subtitle: 'Schedule technicians, track work progress, and record repair costs.',
  },
  assets: {
    title: 'City assets',
    subtitle: 'Manage street lights, traffic signals, waste bins, water pipes, and park equipment.',
  },
  departments: {
    title: 'Departments & locations',
    subtitle: 'Manage municipal departments, annual budgets, and city districts/streets.',
  },
  users: {
    title: 'Users & roles',
    subtitle: 'Manage staff and citizen accounts plus role groups used for access control.',
  },
  analytics: {
    title: 'Analytics & PL/SQL lab',
    subtitle: 'Execute the 7 management SQL queries and inspect live database routines and triggers.',
  },
};

async function navigateTo(view) {
  state.view = view;
  for (const btn of document.querySelectorAll('.nav-item')) {
    const active = btn.dataset.view === view;
    btn.classList.toggle('is-active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  }

  document.getElementById('sidebar-nav').classList.remove('is-open');
  document.getElementById('mobile-nav-toggle').setAttribute('aria-expanded', 'false');

  const meta = VIEW_META[view];
  document.getElementById('view-title').textContent = meta.title;
  document.getElementById('view-subtitle').textContent = meta.subtitle;
  document.getElementById('view-actions').innerHTML = '';
  document.getElementById('view-content').innerHTML = '<div class="empty-state">Loading live data...</div>';

  try {
    if (view === 'overview') await renderOverview();
    else if (view === 'complaints') await renderComplaints();
    else if (view === 'tasks') await renderTasks();
    else if (view === 'assets') await renderAssets();
    else if (view === 'departments') await renderDepartmentsAndLocations();
    else if (view === 'users') await renderUsersAndRoles();
    else if (view === 'analytics') await renderAnalytics();
  } catch (err) {
    document.getElementById('view-content').innerHTML = `<div class="server-error">${esc(err.message)}</div>`;
  }
}

for (const btn of document.querySelectorAll('.nav-item')) {
  btn.addEventListener('click', () => navigateTo(btn.dataset.view));
}

document.getElementById('mobile-nav-toggle').addEventListener('click', (e) => {
  const nav = document.getElementById('sidebar-nav');
  const open = nav.classList.toggle('is-open');
  e.currentTarget.setAttribute('aria-expanded', String(open));
});

/* ---------- SCREEN 1: OVERVIEW ---------- */

async function renderOverview() {
  const data = await api('/api/overview');
  const k = data.kpis;
  const actionsEl = document.getElementById('view-actions');

  if (canEdit(['admin', 'employee', 'citizen'])) {
    actionsEl.innerHTML = `<button type="button" id="quick-complaint-btn" class="btn btn-primary">New complaint</button>`;
    document.getElementById('quick-complaint-btn').addEventListener('click', () => openComplaintModal());
  }

  const content = document.getElementById('view-content');
  content.innerHTML = `
    <div class="kpi-strip">
      <div class="kpi-tile">
        <div class="kpi-label">Open complaints</div>
        <div class="kpi-value">${k.open_complaints_count}</div>
        <div class="kpi-note">${k.complaints_count} total logged</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">Active tasks</div>
        <div class="kpi-value">${k.active_tasks_count}</div>
        <div class="kpi-note">${k.tasks_count} total scheduled</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">Faulty assets</div>
        <div class="kpi-value">${k.assets_needing_attention}</div>
        <div class="kpi-note">out of ${k.assets_count} city assets</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-label">Maintenance spend</div>
        <div class="kpi-value">${esc(fmtMoney(k.total_maintenance_cost))}</div>
        <div class="kpi-note">${k.departments_count} departments, ${k.locations_count} locations</div>
      </div>
    </div>

    <div class="split-grid">
      <section class="panel">
        <div class="panel-head">
          <h2>Priority open complaints</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-jump="complaints">View all</button>
        </div>
        <div tabindex="0" role="region" aria-labelledby="ov-complaints-cap" class="table-wrapper">
          <table>
            <caption id="ov-complaints-cap">Unclosed complaints sorted by urgency</caption>
            <thead>
              <tr><th>Title</th><th>District</th><th>Priority</th><th>Status</th></tr>
            </thead>
            <tbody>
              ${
                data.urgent_complaints.length
                  ? data.urgent_complaints
                      .map(
                        (c) => `<tr>
                          <th>#${c.complaint_id} ${esc(c.title)}</th>
                          <td data-label="District">${esc(c.district)}</td>
                          <td data-label="Priority">${statusPill(c.priority)}</td>
                          <td data-label="Status">${statusPill(c.status)}</td>
                        </tr>`
                      )
                      .join('')
                  : '<tr><td colspan="4" class="empty-state">No open complaints right now.</td></tr>'
              }
            </tbody>
          </table>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>Assets needing attention</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-jump="assets">View all</button>
        </div>
        <div tabindex="0" role="region" aria-labelledby="ov-assets-cap" class="table-wrapper">
          <table>
            <caption id="ov-assets-cap">Damaged and under-repair infrastructure</caption>
            <thead>
              <tr><th>Asset</th><th>Type</th><th>District</th><th>Status</th></tr>
            </thead>
            <tbody>
              ${
                data.damaged_assets.length
                  ? data.damaged_assets
                      .map(
                        (a) => `<tr>
                          <th>${esc(a.name)}</th>
                          <td data-label="Type">${esc(fmtLabel(a.asset_type))}</td>
                          <td data-label="District">${esc(a.district)}</td>
                          <td data-label="Status">${statusPill(a.status)}</td>
                        </tr>`
                      )
                      .join('')
                  : '<tr><td colspan="4" class="empty-state">All city assets are currently working.</td></tr>'
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `;

  for (const jumpBtn of content.querySelectorAll('[data-jump]')) {
    jumpBtn.addEventListener('click', () => navigateTo(jumpBtn.dataset.jump));
  }
}

/* ---------- SCREEN 2: COMPLAINTS ---------- */

async function renderComplaints() {
  const f = state.filters.complaints;
  const actionsEl = document.getElementById('view-actions');
  if (canEdit(['admin', 'employee', 'citizen'])) {
    actionsEl.innerHTML = `<button type="button" id="add-complaint-btn" class="btn btn-primary">New complaint</button>`;
    document.getElementById('add-complaint-btn').addEventListener('click', () => openComplaintModal());
  }

  const content = document.getElementById('view-content');
  content.innerHTML = `
    <div class="filter-bar">
      <input type="search" id="cmp-search" placeholder="Search title, description, or district" value="${esc(f.q)}" enterkeyhint="search">
      <select id="cmp-status" aria-label="Filter by status">
        <option value="">All statuses</option>
        ${['open', 'in_progress', 'closed']
          .map((s) => `<option value="${s}" ${f.status === s ? 'selected' : ''}>${fmtLabel(s)}</option>`)
          .join('')}
      </select>
      <select id="cmp-priority" aria-label="Filter by priority">
        <option value="">All priorities</option>
        ${['high', 'medium', 'low']
          .map((p) => `<option value="${p}" ${f.priority === p ? 'selected' : ''}>${p}</option>`)
          .join('')}
      </select>
    </div>
    <div id="cmp-table-slot"><div class="empty-state">Loading complaints...</div></div>
  `;

  let requestSeq = 0;
  async function loadRows() {
    const seq = ++requestSeq;
    const params = new URLSearchParams();
    if (f.q) params.set('q', f.q);
    if (f.status) params.set('status', f.status);
    if (f.priority) params.set('priority', f.priority);

    const rows = await api(`/api/complaints?${params.toString()}`);
    if (seq !== requestSeq) return;
    const slot = document.getElementById('cmp-table-slot');
    if (!slot) return;

    slot.innerHTML = `
      <div tabindex="0" role="region" aria-labelledby="cmp-cap" class="table-wrapper">
        <table>
          <caption id="cmp-cap">Showing ${rows.length} complaint records</caption>
          <thead>
            <tr>
              <th>Complaint</th>
              <th>Department</th>
              <th>Location</th>
              <th>Reporter</th>
              <th>Priority</th>
              <th>Status</th>
              <th>Logged</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map((c) => {
                      const isStaff = canEdit(['admin', 'employee']);
                      const isTech = state.user.role_name === 'technician';
                      const isOwnOpen = state.user.role_name === 'citizen' && c.user_id === state.user.user_id && c.status === 'open';
                      const canUpdate = isStaff || isTech || isOwnOpen;
                      const canDelete = isStaff || isOwnOpen;
                      return `<tr>
                        <th>#${c.complaint_id} ${esc(c.title)}</th>
                        <td data-label="Department">${esc(c.department_name)}</td>
                        <td data-label="Location">${esc(c.district)}, ${esc(c.street)}</td>
                        <td data-label="Reporter">${esc(c.reporter)}</td>
                        <td data-label="Priority">${statusPill(c.priority)}</td>
                        <td data-label="Status">${statusPill(c.status)}</td>
                        <td data-label="Logged" class="mono">${fmtDate(c.created_at)}</td>
                        <td data-label="Actions">
                          <div class="row-actions">
                            ${canUpdate ? `<button type="button" class="btn btn-outline btn-sm" data-edit-cmp="${c.complaint_id}">Edit</button>` : ''}
                            ${canDelete ? `<button type="button" class="btn btn-ghost btn-sm" data-del-cmp="${c.complaint_id}">Delete</button>` : ''}
                          </div>
                        </td>
                      </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="8" class="empty-state">No complaints match your filters.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    `;

    for (const btn of slot.querySelectorAll('[data-edit-cmp]')) {
      const row = rows.find((r) => r.complaint_id === Number(btn.dataset.editCmp));
      btn.addEventListener('click', () => openComplaintModal(row));
    }
    for (const btn of slot.querySelectorAll('[data-del-cmp]')) {
      const row = rows.find((r) => r.complaint_id === Number(btn.dataset.delCmp));
      btn.addEventListener('click', async () => {
        const ok = await confirmDelete(
          `Delete complaint #${row.complaint_id} ("${row.title}")? Any linked maintenance tasks will also be removed via ON DELETE CASCADE.`
        );
        if (!ok) return;
        try {
          await api(`/api/complaints/${row.complaint_id}`, { method: 'DELETE' });
          await loadLookups();
          toast(`Deleted complaint #${row.complaint_id}`, 'success');
          await loadRows();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }
  }

  const refresh = () => loadRows().catch((err) => toast(err.message, 'error'));
  let searchTimer;
  document.getElementById('cmp-search').addEventListener('input', (e) => {
    f.q = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(refresh, 220);
  });
  document.getElementById('cmp-status').addEventListener('change', (e) => {
    f.status = e.target.value;
    refresh();
  });
  document.getElementById('cmp-priority').addEventListener('change', (e) => {
    f.priority = e.target.value;
    refresh();
  });

  await loadRows();
}

function openComplaintModal(row = null) {
  const isTech = state.user.role_name === 'technician';
  const isStaff = canEdit(['admin', 'employee']);

  const fields = isTech
    ? [
        {
          name: 'status',
          label: 'Complaint status',
          type: 'select',
          required: true,
          full: true,
          value: row.status,
          options: state.lookups.enums.complaint_statuses.map((s) => ({ value: s, label: fmtLabel(s) })),
        },
      ]
    : [
        { name: 'title', label: 'Title', required: true, full: true, value: row?.title || '' },
        {
          name: 'department_id',
          label: 'Department',
          type: 'select',
          required: true,
          value: row?.department_id || state.lookups.departments[0]?.department_id,
          options: state.lookups.departments.map((d) => ({ value: d.department_id, label: d.name })),
        },
        {
          name: 'location_id',
          label: 'Location',
          type: 'select',
          required: true,
          value: row?.location_id || state.lookups.locations[0]?.location_id,
          options: state.lookups.locations.map((l) => ({ value: l.location_id, label: `${l.district} — ${l.street}` })),
        },
        {
          name: 'priority',
          label: 'Priority',
          type: 'select',
          required: true,
          value: row?.priority || 'medium',
          options: state.lookups.enums.complaint_priorities.map((p) => ({ value: p, label: p })),
        },
        ...(isStaff
          ? [
              {
                name: 'status',
                label: 'Status',
                type: 'select',
                required: true,
                value: row?.status || 'open',
                options: state.lookups.enums.complaint_statuses.map((s) => ({ value: s, label: fmtLabel(s) })),
              },
              {
                name: 'user_id',
                label: 'Reporter',
                type: 'select',
                required: true,
                full: true,
                value: row?.user_id || state.user.user_id,
                options: state.lookups.users.map((u) => ({ value: u.user_id, label: `${u.username} (${u.role_name})` })),
              },
            ]
          : []),
        { name: 'description', label: 'Description', type: 'textarea', full: true, value: row?.description || '' },
      ];

  openFormModal({
    title: row ? `Edit complaint #${row.complaint_id}` : 'Log new complaint',
    submitLabel: row ? 'Save complaint' : 'Create complaint',
    fields,
    onSubmit: async (data) => {
      if (row) {
        await api(`/api/complaints/${row.complaint_id}`, { method: 'PUT', body: data });
        toast(`Updated complaint #${row.complaint_id}`, 'success');
      } else {
        await api('/api/complaints', { method: 'POST', body: data });
        toast('Complaint logged', 'success');
      }
      await loadLookups();
      await navigateTo(state.view);
    },
  });
}

/* ---------- SCREEN 3: MAINTENANCE TASKS ---------- */

async function renderTasks() {
  const f = state.filters.tasks;
  const params = new URLSearchParams();
  if (f.status) params.set('status', f.status);
  if (f.mine) params.set('mine', 'true');

  const rows = await api(`/api/tasks?${params.toString()}`);
  const actionsEl = document.getElementById('view-actions');
  if (canEdit(['admin', 'employee'])) {
    actionsEl.innerHTML = `<button type="button" id="add-task-btn" class="btn btn-primary">Schedule task</button>`;
    document.getElementById('add-task-btn').addEventListener('click', () => openTaskModal());
  }

  const content = document.getElementById('view-content');
  content.innerHTML = `
    <div class="filter-bar">
      <select id="task-status" aria-label="Filter tasks by status">
        <option value="">All statuses</option>
        ${['pending', 'in_progress', 'done']
          .map((s) => `<option value="${s}" ${f.status === s ? 'selected' : ''}>${fmtLabel(s)}</option>`)
          .join('')}
      </select>
      ${
        state.user.role_name === 'technician'
          ? `<label class="checkbox-inline"><input type="checkbox" id="task-mine" ${f.mine ? 'checked' : ''}> Assigned to me only</label>`
          : ''
      }
    </div>

    <div tabindex="0" role="region" aria-labelledby="tasks-cap" class="table-wrapper">
      <table>
        <caption id="tasks-cap">Showing ${rows.length} maintenance tasks</caption>
        <thead>
          <tr>
            <th>Task</th>
            <th>Complaint target</th>
            <th>Asset target</th>
            <th>Technician</th>
            <th>Scheduled</th>
            <th>Status</th>
            <th>Cost</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${
            rows.length
              ? rows
                  .map((t) => {
                    const isStaff = canEdit(['admin', 'employee']);
                    const isTech = state.user.role_name === 'technician';
                    return `<tr>
                      <th class="mono">#${t.task_id}</th>
                      <td data-label="Complaint">${t.complaint_id ? `#${t.complaint_id} ${esc(t.complaint_title)}` : '—'}</td>
                      <td data-label="Asset">${t.asset_id ? esc(t.asset_name) : '—'}</td>
                      <td data-label="Technician">${esc(t.technician_name || 'Unassigned')}</td>
                      <td data-label="Scheduled" class="mono">${fmtDate(t.scheduled_date)}</td>
                      <td data-label="Status">${statusPill(t.status)}</td>
                      <td data-label="Cost" class="mono">${esc(fmtMoney(t.cost))}</td>
                      <td data-label="Actions">
                        <div class="row-actions">
                          ${isStaff || isTech ? `<button type="button" class="btn btn-outline btn-sm" data-edit-task="${t.task_id}">Edit</button>` : ''}
                          ${isStaff ? `<button type="button" class="btn btn-ghost btn-sm" data-del-task="${t.task_id}">Delete</button>` : ''}
                        </div>
                      </td>
                    </tr>`;
                  })
                  .join('')
              : '<tr><td colspan="8" class="empty-state">No maintenance tasks match your filters.</td></tr>'
          }
        </tbody>
      </table>
    </div>
  `;

  document.getElementById('task-status').addEventListener('change', (e) => {
    f.status = e.target.value;
    renderTasks();
  });
  document.getElementById('task-mine')?.addEventListener('change', (e) => {
    f.mine = e.target.checked;
    renderTasks();
  });

  for (const btn of content.querySelectorAll('[data-edit-task]')) {
    const row = rows.find((r) => r.task_id === Number(btn.dataset.editTask));
    btn.addEventListener('click', () => openTaskModal(row));
  }
  for (const btn of content.querySelectorAll('[data-del-task]')) {
    const row = rows.find((r) => r.task_id === Number(btn.dataset.delTask));
    btn.addEventListener('click', async () => {
      const ok = await confirmDelete(`Delete maintenance task #${row.task_id}?`);
      if (!ok) return;
      try {
        await api(`/api/tasks/${row.task_id}`, { method: 'DELETE' });
        toast(`Deleted task #${row.task_id}`, 'success');
        await renderTasks();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }
}

function openTaskModal(row = null) {
  const isTech = state.user.role_name === 'technician';
  const fields = isTech
    ? [
        {
          name: 'status',
          label: 'Task status',
          type: 'select',
          required: true,
          value: row.status,
          options: state.lookups.enums.task_statuses.map((s) => ({ value: s, label: fmtLabel(s) })),
        },
        { name: 'cost', label: 'Repair cost (USD)', type: 'number', min: 0, step: '0.01', required: true, value: row.cost ?? 0 },
      ]
    : [
        {
          name: 'complaint_id',
          label: 'Linked complaint',
          type: 'select',
          hint: 'Select a complaint, an asset, or both',
          value: row?.complaint_id ?? '',
          options: [
            { value: '', label: 'None' },
            ...state.lookups.complaints.map((c) => ({ value: c.complaint_id, label: `#${c.complaint_id} ${c.title}` })),
          ],
        },
        {
          name: 'asset_id',
          label: 'Linked asset',
          type: 'select',
          hint: 'Required if no complaint is selected',
          value: row?.asset_id ?? '',
          options: [
            { value: '', label: 'None' },
            ...state.lookups.assets.map((a) => ({ value: a.asset_id, label: `${a.name} (${a.district})` })),
          ],
        },
        {
          name: 'technician_id',
          label: 'Assigned technician',
          type: 'select',
          value: row?.technician_id ?? '',
          options: [
            { value: '', label: 'Unassigned' },
            ...state.lookups.technicians.map((t) => ({
              value: t.user_id,
              label: `${t.username}${t.department_name ? ` — ${t.department_name}` : ''}`,
            })),
          ],
        },
        {
          name: 'scheduled_date',
          label: 'Scheduled date',
          type: 'date',
          value: row?.scheduled_date || new Date().toISOString().slice(0, 10),
        },
        {
          name: 'status',
          label: 'Status',
          type: 'select',
          required: true,
          value: row?.status || 'pending',
          options: state.lookups.enums.task_statuses.map((s) => ({ value: s, label: fmtLabel(s) })),
        },
        { name: 'cost', label: 'Cost (USD)', type: 'number', min: 0, step: '0.01', required: true, value: row?.cost ?? 0 },
      ];

  openFormModal({
    title: row ? `Edit task #${row.task_id}` : 'Schedule maintenance task',
    submitLabel: row ? 'Save task' : 'Create task',
    fields,
    onSubmit: async (data) => {
      if (row) {
        await api(`/api/tasks/${row.task_id}`, { method: 'PUT', body: data });
        toast(`Updated task #${row.task_id}`, 'success');
      } else {
        await api('/api/tasks', { method: 'POST', body: data });
        toast('Maintenance task created', 'success');
      }
      await renderTasks();
    },
  });
}

/* ---------- SCREEN 4: CITY ASSETS ---------- */

async function renderAssets() {
  const f = state.filters.assets;
  const actionsEl = document.getElementById('view-actions');
  if (canEdit(['admin', 'employee'])) {
    actionsEl.innerHTML = `<button type="button" id="add-asset-btn" class="btn btn-primary">Add city asset</button>`;
    document.getElementById('add-asset-btn').addEventListener('click', () => openAssetModal());
  }

  const content = document.getElementById('view-content');
  content.innerHTML = `
    <div class="filter-bar">
      <input type="search" id="ast-search" placeholder="Search asset name, district, or street" value="${esc(f.q)}" enterkeyhint="search">
      <select id="ast-type" aria-label="Filter by asset type">
        <option value="">All asset types</option>
        ${state.lookups.enums.asset_types
          .map((t) => `<option value="${t}" ${f.asset_type === t ? 'selected' : ''}>${fmtLabel(t)}</option>`)
          .join('')}
      </select>
      <select id="ast-status" aria-label="Filter by asset status">
        <option value="">All statuses</option>
        ${state.lookups.enums.asset_statuses
          .map((s) => `<option value="${s}" ${f.status === s ? 'selected' : ''}>${fmtLabel(s)}</option>`)
          .join('')}
      </select>
    </div>
    <div id="ast-table-slot"><div class="empty-state">Loading city assets...</div></div>
  `;

  let requestSeq = 0;
  async function loadRows() {
    const seq = ++requestSeq;
    const params = new URLSearchParams();
    if (f.q) params.set('q', f.q);
    if (f.status) params.set('status', f.status);
    if (f.asset_type) params.set('asset_type', f.asset_type);

    const rows = await api(`/api/assets?${params.toString()}`);
    if (seq !== requestSeq) return;
    const slot = document.getElementById('ast-table-slot');
    if (!slot) return;

    slot.innerHTML = `
      <div tabindex="0" role="region" aria-labelledby="ast-cap" class="table-wrapper">
        <table>
          <caption id="ast-cap">Showing ${rows.length} infrastructure assets</caption>
          <thead>
            <tr>
              <th>Asset</th>
              <th>Type</th>
              <th>Department</th>
              <th>Location</th>
              <th>Status</th>
              <th>Installed</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map((a) => {
                      const isStaff = canEdit(['admin', 'employee']);
                      const isTech = state.user.role_name === 'technician';
                      return `<tr>
                        <th>${esc(a.name)}</th>
                        <td data-label="Type">${esc(fmtLabel(a.asset_type))}</td>
                        <td data-label="Department">${esc(a.department_name)}</td>
                        <td data-label="Location">${esc(a.district)}, ${esc(a.street)}</td>
                        <td data-label="Status">${statusPill(a.status)}</td>
                        <td data-label="Installed" class="mono">${fmtDate(a.installed_on)}</td>
                        <td data-label="Actions">
                          <div class="row-actions">
                            ${isStaff || isTech ? `<button type="button" class="btn btn-outline btn-sm" data-edit-ast="${a.asset_id}">Edit</button>` : ''}
                            ${isStaff ? `<button type="button" class="btn btn-ghost btn-sm" data-del-ast="${a.asset_id}">Delete</button>` : ''}
                          </div>
                        </td>
                      </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="7" class="empty-state">No city assets match your filters.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    `;

    for (const btn of slot.querySelectorAll('[data-edit-ast]')) {
      const row = rows.find((r) => r.asset_id === Number(btn.dataset.editAst));
      btn.addEventListener('click', () => openAssetModal(row));
    }
    for (const btn of slot.querySelectorAll('[data-del-ast]')) {
      const row = rows.find((r) => r.asset_id === Number(btn.dataset.delAst));
      btn.addEventListener('click', async () => {
        const ok = await confirmDelete(`Delete asset "${row.name}"? Deletion fails if maintenance tasks still reference it.`);
        if (!ok) return;
        try {
          await api(`/api/assets/${row.asset_id}`, { method: 'DELETE' });
          await loadLookups();
          toast(`Deleted asset "${row.name}"`, 'success');
          await loadRows();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }
  }

  const refresh = () => loadRows().catch((err) => toast(err.message, 'error'));
  let timer;
  document.getElementById('ast-search').addEventListener('input', (e) => {
    f.q = e.target.value;
    clearTimeout(timer);
    timer = setTimeout(refresh, 220);
  });
  document.getElementById('ast-type').addEventListener('change', (e) => {
    f.asset_type = e.target.value;
    refresh();
  });
  document.getElementById('ast-status').addEventListener('change', (e) => {
    f.status = e.target.value;
    refresh();
  });

  await loadRows();
}

function openAssetModal(row = null) {
  const isTech = state.user.role_name === 'technician';
  const fields = isTech
    ? [
        {
          name: 'status',
          label: 'Operational status',
          type: 'select',
          required: true,
          full: true,
          value: row.status,
          options: state.lookups.enums.asset_statuses.map((s) => ({ value: s, label: fmtLabel(s) })),
        },
      ]
    : [
        { name: 'name', label: 'Asset name', required: true, full: true, value: row?.name || '' },
        {
          name: 'asset_type',
          label: 'Asset type',
          type: 'select',
          required: true,
          value: row?.asset_type || 'street_light',
          options: state.lookups.enums.asset_types.map((t) => ({ value: t, label: fmtLabel(t) })),
        },
        {
          name: 'status',
          label: 'Status',
          type: 'select',
          required: true,
          value: row?.status || 'working',
          options: state.lookups.enums.asset_statuses.map((s) => ({ value: s, label: fmtLabel(s) })),
        },
        {
          name: 'department_id',
          label: 'Department',
          type: 'select',
          required: true,
          value: row?.department_id || state.lookups.departments[0]?.department_id,
          options: state.lookups.departments.map((d) => ({ value: d.department_id, label: d.name })),
        },
        {
          name: 'location_id',
          label: 'Location',
          type: 'select',
          required: true,
          value: row?.location_id || state.lookups.locations[0]?.location_id,
          options: state.lookups.locations.map((l) => ({ value: l.location_id, label: `${l.district} — ${l.street}` })),
        },
        {
          name: 'installed_on',
          label: 'Installed date',
          type: 'date',
          full: true,
          value: row?.installed_on || new Date().toISOString().slice(0, 10),
        },
      ];

  openFormModal({
    title: row ? `Edit asset: ${row.name}` : 'Add city asset',
    submitLabel: row ? 'Save asset' : 'Create asset',
    fields,
    onSubmit: async (data) => {
      if (row) {
        await api(`/api/assets/${row.asset_id}`, { method: 'PUT', body: data });
        toast('Asset updated', 'success');
      } else {
        await api('/api/assets', { method: 'POST', body: data });
        toast('Asset created', 'success');
      }
      await loadLookups();
      await renderAssets();
    },
  });
}

/* ---------- SCREEN 5: DEPARTMENTS & LOCATIONS ---------- */

async function renderDepartmentsAndLocations() {
  const activeTab = state.subTab.departments;
  const isStaff = canEdit(['admin', 'employee']);
  const actionsEl = document.getElementById('view-actions');
  if (isStaff) {
    actionsEl.innerHTML = `<button type="button" id="add-org-btn" class="btn btn-primary">${
      activeTab === 'departments' ? 'Add department' : 'Add location'
    }</button>`;
  }

  const [departments, locations] = await Promise.all([api('/api/departments'), api('/api/locations')]);
  const content = document.getElementById('view-content');

  content.innerHTML = `
    <div class="sub-tabs" role="tablist" aria-label="Departments and locations">
      <button type="button" role="tab" class="sub-tab ${activeTab === 'departments' ? 'is-active' : ''}" data-subtab="departments">Departments (${departments.length})</button>
      <button type="button" role="tab" class="sub-tab ${activeTab === 'locations' ? 'is-active' : ''}" data-subtab="locations">Locations (${locations.length})</button>
    </div>
    <div id="org-table-slot"></div>
  `;

  for (const tab of content.querySelectorAll('[data-subtab]')) {
    tab.addEventListener('click', () => {
      state.subTab.departments = tab.dataset.subtab;
      renderDepartmentsAndLocations();
    });
  }

  const slot = document.getElementById('org-table-slot');

  if (activeTab === 'departments') {
    document.getElementById('add-org-btn')?.addEventListener('click', () => openDepartmentModal());
    slot.innerHTML = `
      <div tabindex="0" role="region" aria-labelledby="dept-cap" class="table-wrapper">
        <table>
          <caption id="dept-cap">Municipal departments and annual budgets</caption>
          <thead>
            <tr><th>Department</th><th>Budget</th><th>Phone</th><th>Assets</th><th>Complaints</th><th>Actions</th></tr>
          </thead>
          <tbody>
            ${departments
              .map(
                (d) => `<tr>
                  <th>${esc(d.name)}</th>
                  <td data-label="Budget" class="mono">${esc(fmtMoney(d.budget))}</td>
                  <td data-label="Phone" class="mono">${esc(d.phone || '—')}</td>
                  <td data-label="Assets" class="mono">${d.asset_count}</td>
                  <td data-label="Complaints" class="mono">${d.complaint_count}</td>
                  <td data-label="Actions">
                    <div class="row-actions">
                      ${isStaff ? `<button type="button" class="btn btn-outline btn-sm" data-edit-dept="${d.department_id}">Edit</button>` : ''}
                      ${isStaff ? `<button type="button" class="btn btn-ghost btn-sm" data-del-dept="${d.department_id}">Delete</button>` : ''}
                    </div>
                  </td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
    for (const btn of slot.querySelectorAll('[data-edit-dept]')) {
      const row = departments.find((d) => d.department_id === Number(btn.dataset.editDept));
      btn.addEventListener('click', () => openDepartmentModal(row));
    }
    for (const btn of slot.querySelectorAll('[data-del-dept]')) {
      const row = departments.find((d) => d.department_id === Number(btn.dataset.delDept));
      btn.addEventListener('click', async () => {
        const ok = await confirmDelete(`Delete department "${row.name}"?`);
        if (!ok) return;
        try {
          await api(`/api/departments/${row.department_id}`, { method: 'DELETE' });
          await loadLookups();
          toast(`Deleted department "${row.name}"`, 'success');
          await renderDepartmentsAndLocations();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }
  } else {
    document.getElementById('add-org-btn')?.addEventListener('click', () => openLocationModal());
    slot.innerHTML = `
      <div tabindex="0" role="region" aria-labelledby="loc-cap" class="table-wrapper">
        <table>
          <caption id="loc-cap">City districts and street locations</caption>
          <thead>
            <tr><th>District</th><th>Street</th><th>Description</th><th>Assets</th><th>Complaints</th><th>Actions</th></tr>
          </thead>
          <tbody>
            ${locations
              .map(
                (l) => `<tr>
                  <th>${esc(l.district)}</th>
                  <td data-label="Street">${esc(l.street)}</td>
                  <td data-label="Description">${esc(l.description || '—')}</td>
                  <td data-label="Assets" class="mono">${l.asset_count}</td>
                  <td data-label="Complaints" class="mono">${l.complaint_count}</td>
                  <td data-label="Actions">
                    <div class="row-actions">
                      ${isStaff ? `<button type="button" class="btn btn-outline btn-sm" data-edit-loc="${l.location_id}">Edit</button>` : ''}
                      ${isStaff ? `<button type="button" class="btn btn-ghost btn-sm" data-del-loc="${l.location_id}">Delete</button>` : ''}
                    </div>
                  </td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
    for (const btn of slot.querySelectorAll('[data-edit-loc]')) {
      const row = locations.find((l) => l.location_id === Number(btn.dataset.editLoc));
      btn.addEventListener('click', () => openLocationModal(row));
    }
    for (const btn of slot.querySelectorAll('[data-del-loc]')) {
      const row = locations.find((l) => l.location_id === Number(btn.dataset.delLoc));
      btn.addEventListener('click', async () => {
        const ok = await confirmDelete(`Delete location "${row.district} — ${row.street}"?`);
        if (!ok) return;
        try {
          await api(`/api/locations/${row.location_id}`, { method: 'DELETE' });
          await loadLookups();
          toast('Location deleted', 'success');
          await renderDepartmentsAndLocations();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }
  }
}

function openDepartmentModal(row = null) {
  openFormModal({
    title: row ? `Edit department: ${row.name}` : 'Add municipal department',
    submitLabel: row ? 'Save department' : 'Create department',
    fields: [
      { name: 'name', label: 'Department name', required: true, full: true, value: row?.name || '' },
      { name: 'budget', label: 'Annual budget (USD)', type: 'number', min: 0, step: '0.01', required: true, value: row?.budget ?? 0 },
      { name: 'phone', label: 'Contact phone', type: 'tel', value: row?.phone || '' },
    ],
    onSubmit: async (data) => {
      if (row) await api(`/api/departments/${row.department_id}`, { method: 'PUT', body: data });
      else await api('/api/departments', { method: 'POST', body: data });
      await loadLookups();
      toast(row ? 'Department updated' : 'Department created', 'success');
      await renderDepartmentsAndLocations();
    },
  });
}

function openLocationModal(row = null) {
  openFormModal({
    title: row ? `Edit location #${row.location_id}` : 'Add city location',
    submitLabel: row ? 'Save location' : 'Create location',
    fields: [
      { name: 'district', label: 'District', required: true, value: row?.district || '' },
      { name: 'street', label: 'Street', required: true, value: row?.street || '' },
      { name: 'description', label: 'Description', type: 'textarea', full: true, value: row?.description || '' },
    ],
    onSubmit: async (data) => {
      if (row) await api(`/api/locations/${row.location_id}`, { method: 'PUT', body: data });
      else await api('/api/locations', { method: 'POST', body: data });
      await loadLookups();
      toast(row ? 'Location updated' : 'Location created', 'success');
      await renderDepartmentsAndLocations();
    },
  });
}

/* ---------- SCREEN 6: USERS & ROLES ---------- */

async function renderUsersAndRoles() {
  const activeTab = state.subTab.users;
  const isAdmin = canEdit(['admin']);
  const actionsEl = document.getElementById('view-actions');
  if (isAdmin) {
    actionsEl.innerHTML = `<button type="button" id="add-acct-btn" class="btn btn-primary">${
      activeTab === 'users' ? 'Add user' : 'Add role group'
    }</button>`;
  }

  const [users, roles] = await Promise.all([api('/api/users'), api('/api/roles')]);
  const content = document.getElementById('view-content');

  content.innerHTML = `
    <div class="sub-tabs" role="tablist" aria-label="Users and roles">
      <button type="button" role="tab" class="sub-tab ${activeTab === 'users' ? 'is-active' : ''}" data-subtab="users">Users (${users.length})</button>
      <button type="button" role="tab" class="sub-tab ${activeTab === 'roles' ? 'is-active' : ''}" data-subtab="roles">Roles (${roles.length})</button>
    </div>
    <div id="acct-table-slot"></div>
  `;

  for (const tab of content.querySelectorAll('[data-subtab]')) {
    tab.addEventListener('click', () => {
      state.subTab.users = tab.dataset.subtab;
      renderUsersAndRoles();
    });
  }

  const slot = document.getElementById('acct-table-slot');

  if (activeTab === 'users') {
    document.getElementById('add-acct-btn')?.addEventListener('click', () => openUserModal());
    slot.innerHTML = `
      <div tabindex="0" role="region" aria-labelledby="users-cap" class="table-wrapper">
        <table>
          <caption id="users-cap">System accounts and role assignments</caption>
          <thead>
            <tr><th>Username</th><th>Email</th><th>Role</th><th>Department</th><th>Created</th><th>Actions</th></tr>
          </thead>
          <tbody>
            ${users
              .map(
                (u) => `<tr>
                  <th>${esc(u.username)}</th>
                  <td data-label="Email">${esc(u.email)}</td>
                  <td data-label="Role"><span class="role-badge">${esc(u.role_name)}</span></td>
                  <td data-label="Department">${esc(u.department_name || '—')}</td>
                  <td data-label="Created" class="mono">${fmtDate(u.created_at)}</td>
                  <td data-label="Actions">
                    <div class="row-actions">
                      ${isAdmin ? `<button type="button" class="btn btn-outline btn-sm" data-edit-user="${u.user_id}">Edit</button>` : ''}
                      ${isAdmin && u.user_id !== state.user.user_id ? `<button type="button" class="btn btn-ghost btn-sm" data-del-user="${u.user_id}">Delete</button>` : ''}
                    </div>
                  </td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
    for (const btn of slot.querySelectorAll('[data-edit-user]')) {
      const row = users.find((u) => u.user_id === Number(btn.dataset.editUser));
      btn.addEventListener('click', () => openUserModal(row));
    }
    for (const btn of slot.querySelectorAll('[data-del-user]')) {
      const row = users.find((u) => u.user_id === Number(btn.dataset.delUser));
      btn.addEventListener('click', async () => {
        const ok = await confirmDelete(`Delete user account "${row.username}"?`);
        if (!ok) return;
        try {
          await api(`/api/users/${row.user_id}`, { method: 'DELETE' });
          await loadLookups();
          toast(`Deleted user "${row.username}"`, 'success');
          await renderUsersAndRoles();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }
  } else {
    document.getElementById('add-acct-btn')?.addEventListener('click', () => openRoleModal());
    slot.innerHTML = `
      <div tabindex="0" role="region" aria-labelledby="roles-cap" class="table-wrapper">
        <table>
          <caption id="roles-cap">User groups and role descriptions</caption>
          <thead>
            <tr><th>Role name</th><th>Description</th><th>Assigned users</th><th>Actions</th></tr>
          </thead>
          <tbody>
            ${roles
              .map(
                (r) => `<tr>
                  <th>${esc(r.role_name)}</th>
                  <td data-label="Description">${esc(r.description || '—')}</td>
                  <td data-label="Assigned users" class="mono">${r.user_count}</td>
                  <td data-label="Actions">
                    <div class="row-actions">
                      ${isAdmin ? `<button type="button" class="btn btn-outline btn-sm" data-edit-role="${r.role_id}">Edit</button>` : ''}
                      ${isAdmin ? `<button type="button" class="btn btn-ghost btn-sm" data-del-role="${r.role_id}">Delete</button>` : ''}
                    </div>
                  </td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
    for (const btn of slot.querySelectorAll('[data-edit-role]')) {
      const row = roles.find((r) => r.role_id === Number(btn.dataset.editRole));
      btn.addEventListener('click', () => openRoleModal(row));
    }
    for (const btn of slot.querySelectorAll('[data-del-role]')) {
      const row = roles.find((r) => r.role_id === Number(btn.dataset.delRole));
      btn.addEventListener('click', async () => {
        const ok = await confirmDelete(`Delete role "${row.role_name}"? Roles with assigned users cannot be deleted.`);
        if (!ok) return;
        try {
          await api(`/api/roles/${row.role_id}`, { method: 'DELETE' });
          await loadLookups();
          toast(`Deleted role "${row.role_name}"`, 'success');
          await renderUsersAndRoles();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }
  }
}

function openUserModal(row = null) {
  openFormModal({
    title: row ? `Edit user: ${row.username}` : 'Create user account',
    submitLabel: row ? 'Save user' : 'Create user',
    fields: [
      { name: 'username', label: 'Username', required: true, minlength: 3, value: row?.username || '' },
      { name: 'email', label: 'Email address', type: 'email', required: true, value: row?.email || '' },
      {
        name: 'role_id',
        label: 'Role group',
        type: 'select',
        required: true,
        value: row?.role_id || state.lookups.roles[0]?.role_id,
        options: state.lookups.roles.map((r) => ({ value: r.role_id, label: r.role_name })),
      },
      {
        name: 'department_id',
        label: 'Department',
        type: 'select',
        value: row?.department_id ?? '',
        options: [
          { value: '', label: 'None' },
          ...state.lookups.departments.map((d) => ({ value: d.department_id, label: d.name })),
        ],
      },
      {
        name: 'password',
        label: row ? 'New password (optional)' : 'Password',
        type: 'password',
        full: true,
        required: !row,
        minlength: row ? undefined : 6,
        hint: row ? 'Leave blank to keep the existing bcrypt password' : 'Minimum 6 characters (stored as bcrypt hash)',
      },
    ],
    onSubmit: async (data) => {
      if (row) await api(`/api/users/${row.user_id}`, { method: 'PUT', body: data });
      else await api('/api/users', { method: 'POST', body: data });
      await loadLookups();
      toast(row ? 'User updated' : 'User created', 'success');
      await renderUsersAndRoles();
    },
  });
}

function openRoleModal(row = null) {
  openFormModal({
    title: row ? `Edit role: ${row.role_name}` : 'Create user group (role)',
    submitLabel: row ? 'Save role' : 'Create role',
    fields: [
      { name: 'role_name', label: 'Role name', required: true, full: true, value: row?.role_name || '' },
      { name: 'description', label: 'Description', type: 'textarea', full: true, value: row?.description || '' },
    ],
    onSubmit: async (data) => {
      if (row) await api(`/api/roles/${row.role_id}`, { method: 'PUT', body: data });
      else await api('/api/roles', { method: 'POST', body: data });
      await loadLookups();
      toast(row ? 'Role updated' : 'Role created', 'success');
      await renderUsersAndRoles();
    },
  });
}

/* ---------- SCREEN 7: ANALYTICS & PL/SQL ---------- */

async function renderAnalytics() {
  const activeTab = state.subTab.analytics;
  if (!state.queries.length) {
    state.queries = await api('/api/analytics/queries');
    state.activeQueryId = state.queries[0]?.id || null;
  }

  const content = document.getElementById('view-content');
  content.innerHTML = `
    <div class="sub-tabs" role="tablist" aria-label="Analytics sections">
      <button type="button" role="tab" class="sub-tab ${activeTab === 'queries' ? 'is-active' : ''}" data-atab="queries">7 SQL queries</button>
      <button type="button" role="tab" class="sub-tab ${activeTab === 'routines' ? 'is-active' : ''}" data-atab="routines">PL/pgSQL blocks</button>
    </div>
    <div id="analytics-slot"></div>
  `;

  for (const tab of content.querySelectorAll('[data-atab]')) {
    tab.addEventListener('click', () => {
      state.subTab.analytics = tab.dataset.atab;
      renderAnalytics();
    });
  }

  const slot = document.getElementById('analytics-slot');

  if (activeTab === 'queries') {
    slot.innerHTML = `
      <div class="query-layout">
        <div class="query-list">
          ${state.queries
            .map(
              (q, i) => `<button type="button" class="query-card ${q.id === state.activeQueryId ? 'is-active' : ''}" data-qid="${q.id}">
                <div class="query-card-title">Q${i + 1}. ${esc(q.title)}</div>
                <div class="query-card-tag">${esc(q.category)}</div>
              </button>`
            )
            .join('')}
        </div>
        <div id="query-output" class="panel">
          <div class="empty-state">Running query against Supabase...</div>
        </div>
      </div>
    `;

    for (const card of slot.querySelectorAll('[data-qid]')) {
      card.addEventListener('click', () => {
        state.activeQueryId = card.dataset.qid;
        renderAnalytics();
      });
    }

    if (state.activeQueryId) {
      await runSelectedQuery(state.activeQueryId);
    }
  } else {
    const data = await api('/api/analytics/routines');
    const totalBlocks = data.routines.length + data.triggers.length;
    slot.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <h2>Live PL/pgSQL functions, procedures, and triggers in Supabase</h2>
          <span class="pill ${totalBlocks >= 5 ? 'pill-ok' : 'pill-warn'}">${totalBlocks} custom block(s) detected</span>
        </div>
        ${
          totalBlocks === 0
            ? `<p class="workspace-subtitle">No custom PL/pgSQL procedures, functions, or triggers exist in the <code>public</code> schema yet. Once your team adds the 5 required PL/pgSQL blocks in Supabase, click Refresh to inspect them here.</p>`
            : ''
        }
        <div style="margin: 1rem 0;">
          <button type="button" id="refresh-routines-btn" class="btn btn-outline btn-sm">Refresh schema metadata</button>
        </div>

        ${
          data.routines.length
            ? `<div tabindex="0" role="region" aria-labelledby="proc-cap" class="table-wrapper" style="margin-bottom: 1rem;">
                <table>
                  <caption id="proc-cap">Stored procedures and functions</caption>
                  <thead><tr><th>Name</th><th>Kind</th><th>Arguments</th><th>Returns</th><th>Language</th></tr></thead>
                  <tbody>
                    ${data.routines
                      .map(
                        (r) => `<tr>
                          <th class="mono">${esc(r.name)}</th>
                          <td data-label="Kind">${esc(r.kind)}</td>
                          <td data-label="Arguments" class="mono">${esc(r.arguments || '()')}</td>
                          <td data-label="Returns" class="mono">${esc(r.returns || 'void')}</td>
                          <td data-label="Language" class="mono">${esc(r.language)}</td>
                        </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
            : ''
        }

        ${
          data.triggers.length
            ? `<div tabindex="0" role="region" aria-labelledby="trig-cap" class="table-wrapper">
                <table>
                  <caption id="trig-cap">Active database triggers</caption>
                  <thead><tr><th>Trigger</th><th>Table</th><th>Timing</th><th>Events</th><th>Action</th></tr></thead>
                  <tbody>
                    ${data.triggers
                      .map(
                        (t) => `<tr>
                          <th class="mono">${esc(t.name)}</th>
                          <td data-label="Table" class="mono">${esc(t.table_name)}</td>
                          <td data-label="Timing">${esc(t.timing)}</td>
                          <td data-label="Events">${esc(t.events)}</td>
                          <td data-label="Action" class="mono">${esc(t.action)}</td>
                        </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
            : ''
        }
      </div>
    `;
    document.getElementById('refresh-routines-btn').addEventListener('click', renderAnalytics);
  }
}

async function runSelectedQuery(id) {
  const out = document.getElementById('query-output');
  const res = await api(`/api/analytics/queries/${id}`);

  const numericRows = res.rows.filter((r) => Number.isFinite(Number(r[res.chartValue])));
  const maxVal = Math.max(...numericRows.map((r) => Number(r[res.chartValue])), 1);

  const chartHtml =
    numericRows.length > 0 && res.chartLabel && res.chartValue !== 'complaint_id'
      ? `<div class="bar-chart" aria-label="Visual comparison">
          ${numericRows
            .map((r) => {
              const val = Number(r[res.chartValue]);
              const pct = Math.max(2, Math.round((val / maxVal) * 100));
              return `<div class="bar-row">
                <span>${esc(fmtLabel(r[res.chartLabel]))}</span>
                <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
                <span class="bar-val">${esc(r[res.chartValue])}</span>
              </div>`;
            })
            .join('')}
        </div>`
      : '';

  out.innerHTML = `
    <div class="panel-head">
      <div>
        <h2>${esc(res.title)}</h2>
        <p class="workspace-subtitle">${esc(res.summary)}</p>
      </div>
      <span class="pill pill-neutral mono">${res.row_count} rows, ${res.duration_ms} ms</span>
    </div>

    ${chartHtml}

    <div tabindex="0" role="region" aria-labelledby="q-result-cap" class="table-wrapper">
      <table>
        <caption id="q-result-cap">Live query result from Supabase PostgreSQL</caption>
        <thead>
          <tr>${res.columns.map((c) => `<th>${esc(fmtLabel(c))}</th>`).join('')}</tr>
        </thead>
        <tbody>
          ${
            res.rows.length
              ? res.rows
                  .map(
                    (row) => `<tr>
                      ${res.columns
                        .map((col, idx) =>
                          idx === 0
                            ? `<th>${esc(row[col])}</th>`
                            : `<td data-label="${esc(fmtLabel(col))}">${esc(row[col] ?? '—')}</td>`
                        )
                        .join('')}
                    </tr>`
                  )
                  .join('')
              : `<tr><td colspan="${res.columns.length}" class="empty-state">Query returned 0 rows.</td></tr>`
          }
        </tbody>
      </table>
    </div>

    <details style="margin-top: 1rem;">
      <summary style="cursor: pointer; font-weight: 600; font-size: 0.88rem;">Inspect SQL query</summary>
      <pre class="sql-box"><code>${esc(res.sql)}</code></pre>
    </details>
  `;
}

/* ---------- BOOT ---------- */

setupAriaValidation();
setupDialogLightDismissFallback();

(async function init() {
  try {
    const { user } = await api('/api/auth/me');
    if (user) await enterApp(user);
    else showAuthScreen();
  } catch {
    showAuthScreen();
  }
})();
