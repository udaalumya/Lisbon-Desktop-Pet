const navTabs = document.getElementById('navTabs');
const tabMemCountEl = document.getElementById('tabMemCount');
const tabConvCountEl = document.getElementById('tabConvCount');
const tabRemCountEl = document.getElementById('tabRemCount');

// Memories elements
const memSearchEl = document.getElementById('memSearch');
const memCatFilterEl = document.getElementById('memCatFilter');
const memCountLabelEl = document.getElementById('memCountLabel');
const newMemContentEl = document.getElementById('newMemContent');
const newMemCategoryEl = document.getElementById('newMemCategory');
const newMemImportantEl = document.getElementById('newMemImportant');
const addMemBtn = document.getElementById('addMemBtn');
const memStatusEl = document.getElementById('memStatus');
const memListEl = document.getElementById('memList');
const memEmptyEl = document.getElementById('memEmpty');

// Conversations elements
const convSearchEl = document.getElementById('convSearch');
const clearAllHistBtn = document.getElementById('clearAllHistBtn');
const convCountLabelEl = document.getElementById('convCountLabel');
const convListViewEl = document.getElementById('convListView');
const convListEl = document.getElementById('convList');
const convEmptyEl = document.getElementById('convEmpty');
const convDetailViewEl = document.getElementById('convDetailView');
const convDetailTitleEl = document.getElementById('convDetailTitle');
const convDetailMetaEl = document.getElementById('convDetailMeta');
const convBackBtn = document.getElementById('convBackBtn');
const convMsgListEl = document.getElementById('convMsgList');

// Reminders elements
const remFilterTabsEl = document.getElementById('remFilterTabs');
const remCountLabelEl = document.getElementById('remCountLabel');
const newRemTitleEl = document.getElementById('newRemTitle');
const newRemDescEl = document.getElementById('newRemDesc');
const newRemWhenEl = document.getElementById('newRemWhen');
const addRemBtn = document.getElementById('addRemBtn');
const remStatusEl = document.getElementById('remStatus');
const remListEl = document.getElementById('remList');
const remEmptyEl = document.getElementById('remEmpty');

// Activity elements
const actKpiGridEl = document.getElementById('actKpiGrid');
const refreshActBtn = document.getElementById('refreshActBtn');
const actListEl = document.getElementById('actList');
const actEmptyEl = document.getElementById('actEmpty');

// Preferences elements
const prefResponseLengthEl = document.getElementById('prefResponseLength');
const prefRoutingEnabledEl = document.getElementById('prefRoutingEnabled');
const prefLocalSimpleEl = document.getElementById('prefLocalSimple');
const prefMutedEl = document.getElementById('prefMuted');
const prefWakeWordEl = document.getElementById('prefWakeWord');
const prefAlwaysOnTopEl = document.getElementById('prefAlwaysOnTop');
const prefModelEl = document.getElementById('prefModel');
const prefStatusEl = document.getElementById('prefStatus');

let currentRemFilter = 'all';

function setStatus(el, msg, isErr = false) {
  el.textContent = msg || '';
  el.className = isErr ? 'status error' : 'status';
}

function fmtDate(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return 'Unknown';
  return new Date(ts).toLocaleString();
}

function fmtUsd(val) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 'Unavailable';
  if (val > 0 && val < 0.01) return `$${val.toFixed(5)}`;
  return `$${val.toFixed(4)}`;
}

// --- Tab Navigation ---
navTabs.querySelectorAll('button[data-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.getAttribute('data-tab');
    navTabs.querySelectorAll('button[data-tab]').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${target}`));
    if (target === 'memories') loadMemories();
    if (target === 'conversations') loadConversations();
    if (target === 'reminders') loadReminders();
    if (target === 'activity') loadActivity();
    if (target === 'preferences') loadPreferences();
  });
});

// --- A. Saved Memories ---
async function loadMemories() {
  const res = await window.pet.listMemories({
    search: memSearchEl.value.trim(),
    category: memCatFilterEl.value
  });
  const items = (res && res.items) || [];
  const total = typeof res.totalCount === 'number' ? res.totalCount : items.length;
  tabMemCountEl.textContent = String(total);
  memCountLabelEl.textContent = items.length === total
    ? `${total} memor${total === 1 ? 'y' : 'ies'}`
    : `Showing ${items.length} of ${total} memories`;

  memListEl.innerHTML = '';
  memEmptyEl.hidden = items.length > 0;

  items.forEach((m) => {
    const card = document.createElement('div');
    card.className = 'item-card';

    const top = document.createElement('div');
    top.className = 'item-top';

    const badges = document.createElement('div');
    badges.className = 'actions';
    const catBadge = document.createElement('span');
    catBadge.className = 'badge';
    catBadge.textContent = m.category || 'Other';
    badges.appendChild(catBadge);

    if (m.importance >= 2) {
      const impBadge = document.createElement('span');
      impBadge.className = 'badge imp';
      impBadge.textContent = 'Important';
      badges.appendChild(impBadge);
    }

    const btns = document.createElement('div');
    btns.className = 'actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.textContent = 'Edit';

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'danger';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      if (!window.confirm('Delete this saved memory?')) return;
      await window.pet.deleteMemoryById(m.id);
      await loadMemories();
    });

    btns.appendChild(editBtn);
    btns.appendChild(delBtn);
    top.appendChild(badges);
    top.appendChild(btns);

    const body = document.createElement('div');
    body.className = 'item-text';
    body.textContent = m.content;

    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = `Created: ${fmtDate(m.createdAt)}${m.updatedAt && m.updatedAt !== m.createdAt ? ` • Updated: ${fmtDate(m.updatedAt)}` : ''}`;

    const editForm = document.createElement('div');
    editForm.className = 'form-grid';
    editForm.style.marginTop = '8px';
    editForm.hidden = true;

    const editInput = document.createElement('input');
    editInput.type = 'text';
    editInput.value = m.content;

    const editCat = document.createElement('select');
    ['Personal information', 'Preferences', 'Projects', 'Skills and interests', 'Goals', 'Important events', 'Other'].forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      if (c === m.category) opt.selected = true;
      editCat.appendChild(opt);
    });

    const editImpLbl = document.createElement('label');
    editImpLbl.className = 'meta';
    const editImp = document.createElement('input');
    editImp.type = 'checkbox';
    editImp.checked = m.importance >= 2;
    editImpLbl.appendChild(editImp);
    editImpLbl.appendChild(document.createTextNode(' Important'));

    const saveEditBtn = document.createElement('button');
    saveEditBtn.type = 'button';
    saveEditBtn.className = 'primary';
    saveEditBtn.textContent = 'Save';
    saveEditBtn.addEventListener('click', async () => {
      try {
        await window.pet.updateMemoryItem({
          id: m.id,
          content: editInput.value,
          category: editCat.value,
          importance: editImp.checked ? 2 : 1
        });
        await loadMemories();
      } catch (err) {
        setStatus(memStatusEl, err.message || 'Could not update memory.', true);
      }
    });

    editForm.appendChild(editInput);
    editForm.appendChild(editCat);
    editForm.appendChild(editImpLbl);
    editForm.appendChild(saveEditBtn);

    editBtn.addEventListener('click', () => {
      editForm.hidden = !editForm.hidden;
    });

    card.appendChild(top);
    card.appendChild(body);
    card.appendChild(meta);
    card.appendChild(editForm);
    memListEl.appendChild(card);
  });
}

addMemBtn.addEventListener('click', async () => {
  const content = newMemContentEl.value.trim();
  if (!content) {
    setStatus(memStatusEl, 'Enter memory text first.', true);
    return;
  }
  try {
    await window.pet.createMemoryItem({
      content,
      category: newMemCategoryEl.value,
      importance: newMemImportantEl.checked ? 2 : 1
    });
    newMemContentEl.value = '';
    newMemImportantEl.checked = false;
    setStatus(memStatusEl, 'Memory saved.');
    await loadMemories();
  } catch (err) {
    setStatus(memStatusEl, err.message || 'Could not save memory.', true);
  }
});

memSearchEl.addEventListener('input', loadMemories);
memCatFilterEl.addEventListener('change', loadMemories);

// --- B. Chat History / Conversations ---
async function openConversationDetail(convId) {
  const data = await window.pet.getConversationMessages(convId);
  if (!data) return;
  convListViewEl.hidden = true;
  convDetailViewEl.hidden = false;
  convDetailTitleEl.textContent = data.conversation.title || `Conversation #${data.conversation.id}`;
  convDetailMetaEl.textContent = `${data.messages.length} message${data.messages.length === 1 ? '' : 's'} • Updated ${fmtDate(data.conversation.updatedAt)}`;

  convMsgListEl.innerHTML = '';
  data.messages.forEach((msg) => {
    const mc = document.createElement('div');
    mc.className = `msg-card ${msg.role === 'assistant' ? 'assistant' : 'user'}`;
    const hdr = document.createElement('div');
    hdr.className = 'item-top';
    const role = document.createElement('strong');
    role.textContent = msg.role === 'assistant' ? 'Lisbon' : (msg.role === 'system' ? 'System' : 'You');
    const info = document.createElement('span');
    info.className = 'meta';
    info.textContent = [msg.modelUsed, fmtDate(msg.timestamp)].filter(Boolean).join(' • ');
    hdr.appendChild(role);
    hdr.appendChild(info);

    const body = document.createElement('div');
    body.className = 'msg-body';
    body.textContent = msg.content || '';
    mc.appendChild(hdr);
    mc.appendChild(body);
    convMsgListEl.appendChild(mc);
  });
}

async function loadConversations() {
  convDetailViewEl.hidden = true;
  convListViewEl.hidden = false;

  const res = await window.pet.listConversations({ search: convSearchEl.value.trim() });
  const items = (res && res.items) || [];
  const totalConvs = typeof res.totalCount === 'number' ? res.totalCount : items.length;
  const totalMsgs = typeof res.totalMessages === 'number' ? res.totalMessages : 0;

  tabConvCountEl.textContent = String(totalConvs);
  convCountLabelEl.textContent = items.length === totalConvs
    ? `${totalConvs} conversation${totalConvs === 1 ? '' : 's'} (${totalMsgs} message${totalMsgs === 1 ? '' : 's'})`
    : `Showing ${items.length} of ${totalConvs} conversations (${totalMsgs} total messages)`;

  convListEl.innerHTML = '';
  convEmptyEl.hidden = items.length > 0;

  items.forEach((c) => {
    const card = document.createElement('div');
    card.className = 'item-card';

    const top = document.createElement('div');
    top.className = 'item-top';

    const title = document.createElement('strong');
    title.textContent = `${c.title || `Conversation #${c.id}`} (${c.messageCount || 0} msgs)`;

    const btns = document.createElement('div');
    btns.className = 'actions';
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.textContent = 'Open';
    openBtn.addEventListener('click', () => openConversationDetail(c.id));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'danger';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      if (!window.confirm('Delete this conversation and all its messages?')) return;
      await window.pet.deleteConversation(c.id);
      await loadConversations();
    });

    btns.appendChild(openBtn);
    btns.appendChild(delBtn);
    top.appendChild(title);
    top.appendChild(btns);

    const preview = document.createElement('div');
    preview.className = 'item-text';
    preview.textContent = c.lastMessage ? `Last: ${c.lastMessage}` : 'No messages yet.';

    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = `Updated: ${fmtDate(c.lastMessageAt || c.updatedAt)}`;

    card.appendChild(top);
    card.appendChild(preview);
    card.appendChild(meta);
    convListEl.appendChild(card);
  });
}

convBackBtn.addEventListener('click', () => {
  convDetailViewEl.hidden = true;
  convListViewEl.hidden = false;
});

convSearchEl.addEventListener('input', loadConversations);

clearAllHistBtn.addEventListener('click', async () => {
  if (!window.confirm('Clear all chat history messages? Saved memories will be preserved.')) return;
  await window.pet.clearHistory();
  await loadConversations();
});

// --- C. Reminders & Tasks ---
function getRemDisplayStatus(r) {
  if (r.status === 'fired') return 'completed';
  if (r.status === 'cancelled') return 'completed';
  if (r.remindAt < Date.now()) return 'overdue';
  return 'pending';
}

async function loadReminders() {
  const all = (await window.pet.listReminders()) || [];
  const pendingCount = all.filter((r) => r.status === 'pending').length;
  tabRemCountEl.textContent = String(pendingCount);

  const filtered = all.filter((r) => currentRemFilter === 'all' || getRemDisplayStatus(r) === currentRemFilter);
  remCountLabelEl.textContent = filtered.length === all.length
    ? `${all.length} reminder${all.length === 1 ? '' : 's'}`
    : `Showing ${filtered.length} of ${all.length} reminders`;

  remListEl.innerHTML = '';
  remEmptyEl.hidden = filtered.length > 0;

  filtered.forEach((r) => {
    const st = getRemDisplayStatus(r);
    const card = document.createElement('div');
    card.className = 'item-card';

    const top = document.createElement('div');
    top.className = 'item-top';

    const left = document.createElement('div');
    const badge = document.createElement('span');
    badge.className = `badge ${st === 'completed' ? 'ok' : (st === 'overdue' ? 'overdue' : 'imp')}`;
    badge.textContent = st.toUpperCase();
    const title = document.createElement('strong');
    title.style.marginLeft = '6px';
    title.textContent = r.title;
    left.appendChild(badge);
    left.appendChild(title);

    const btns = document.createElement('div');
    btns.className = 'actions';
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.textContent = r.status === 'fired' ? 'Reopen' : 'Complete';
    toggleBtn.addEventListener('click', async () => {
      await window.pet.updateReminder({
        id: r.id,
        title: r.title,
        description: r.description || '',
        remindAt: r.remindAt,
        status: r.status === 'fired' ? 'pending' : 'fired'
      });
      await loadReminders();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'danger';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      if (!window.confirm('Delete this reminder?')) return;
      await window.pet.deleteReminder(r.id);
      await loadReminders();
    });

    btns.appendChild(toggleBtn);
    btns.appendChild(delBtn);
    top.appendChild(left);
    top.appendChild(btns);

    if (r.description) {
      const desc = document.createElement('div');
      desc.className = 'item-text';
      desc.textContent = r.description;
      card.appendChild(desc);
    }

    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = `Due: ${fmtDate(r.remindAt)}`;

    card.appendChild(top);
    card.appendChild(meta);
    remListEl.appendChild(card);
  });
}

remFilterTabsEl.querySelectorAll('button[data-rfilter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    currentRemFilter = btn.getAttribute('data-rfilter') || 'all';
    remFilterTabsEl.querySelectorAll('button[data-rfilter]').forEach((b) => b.classList.toggle('primary', b === btn));
    loadReminders();
  });
});

addRemBtn.addEventListener('click', async () => {
  const title = newRemTitleEl.value.trim();
  const whenVal = newRemWhenEl.value;
  const remindAt = whenVal ? new Date(whenVal).getTime() : Date.now() + 15 * 60000;
  if (!title || !Number.isFinite(remindAt)) {
    setStatus(remStatusEl, 'Enter a reminder title and valid date/time.', true);
    return;
  }
  await window.pet.createReminder({ title, description: newRemDescEl.value.trim(), remindAt });
  newRemTitleEl.value = '';
  newRemDescEl.value = '';
  setStatus(remStatusEl, 'Reminder added.');
  await loadReminders();
});

// --- D. AI Activity ---
async function loadActivity() {
  const dash = await window.pet.getUsageDashboard('all');
  const ov = (dash && dash.overview) || {};
  actKpiGridEl.innerHTML = '';
  const kpis = [
    ['Local responses', String(ov.localRequests ?? 0)],
    ['OpenRouter reqs', String(ov.openRouterRequests ?? ov.totalRequests ?? 0)],
    ['Tokens consumed', String((ov.totalTokens || 0).toLocaleString())],
    ['API costs', fmtUsd(ov.totalSpend)],
    ['Est. cost avoided', typeof ov.estimatedCostSavedUsd === 'number' ? `${fmtUsd(ov.estimatedCostSavedUsd)} (est.)` : 'Unavailable']
  ];
  kpis.forEach(([lbl, val]) => {
    const box = document.createElement('div');
    box.className = 'kpi-box';
    const l = document.createElement('div');
    l.className = 'kpi-label';
    l.textContent = lbl;
    const v = document.createElement('div');
    v.className = 'kpi-value';
    v.textContent = val;
    box.appendChild(l);
    box.appendChild(v);
    actKpiGridEl.appendChild(box);
  });

  const recent = (dash && dash.recentActivity) || [];
  actListEl.innerHTML = '';
  actEmptyEl.hidden = recent.length > 0;
  recent.slice(0, 15).forEach((r) => {
    const card = document.createElement('div');
    card.className = 'item-card';
    const top = document.createElement('div');
    top.className = 'item-top';
    const left = document.createElement('strong');
    left.textContent = r.model;
    const badge = document.createElement('span');
    badge.className = `badge ${r.status === 'local' ? 'ok' : (r.status === 'error' ? 'overdue' : '')}`;
    badge.textContent = r.status;
    top.appendChild(left);
    top.appendChild(badge);
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = `${fmtDate(r.timestamp)} • Tokens: ${r.totalTokens ?? 'N/A'} • Cost: ${r.cost !== null ? fmtUsd(r.cost) : 'N/A'}`;
    card.appendChild(top);
    card.appendChild(meta);
    actListEl.appendChild(card);
  });
}

refreshActBtn.addEventListener('click', loadActivity);

// --- E. Preferences ---
async function loadPreferences() {
  const s = await window.pet.getSettings();
  const ar = (s && s.aiRouting) || {};
  prefResponseLengthEl.value = ['concise', 'balanced', 'detailed'].includes(ar.responseLength) ? ar.responseLength : 'concise';
  prefRoutingEnabledEl.checked = ar.enabled !== false;
  prefLocalSimpleEl.checked = ar.localSimpleEnabled !== false;
  prefMutedEl.checked = Boolean(s.muted);
  prefWakeWordEl.checked = s.wakeWord !== false;
  prefAlwaysOnTopEl.checked = s.alwaysOnTop !== false;
  prefModelEl.value = s.openRouterModel || 'openai/gpt-4o-mini';
}

async function savePref(patch) {
  await window.pet.updateSettings(patch);
  setStatus(prefStatusEl, 'Preferences saved.');
}

prefResponseLengthEl.addEventListener('change', () => savePref({ aiRouting: { responseLength: prefResponseLengthEl.value } }));
prefRoutingEnabledEl.addEventListener('change', () => savePref({ aiRouting: { enabled: prefRoutingEnabledEl.checked } }));
prefLocalSimpleEl.addEventListener('change', () => savePref({ aiRouting: { localSimpleEnabled: prefLocalSimpleEl.checked } }));
prefMutedEl.addEventListener('change', () => savePref({ muted: prefMutedEl.checked }));
prefWakeWordEl.addEventListener('change', () => savePref({ wakeWord: prefWakeWordEl.checked }));
prefAlwaysOnTopEl.addEventListener('change', () => savePref({ alwaysOnTop: prefAlwaysOnTopEl.checked }));
prefModelEl.addEventListener('change', () => savePref({ openRouterModel: prefModelEl.value.trim() }));

async function refreshAllCounts() {
  await Promise.all([loadMemories(), loadConversations(), loadReminders()]);
}

window.pet.onMemoryUpdated(refreshAllCounts);
refreshAllCounts();
