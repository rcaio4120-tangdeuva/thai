// StructStudy v3 – IndexedDB + FSRS + PWA + Click mode + Stats + Export/Import + Clipboard
const DB_NAME = 'structstudy_db';
const DB_VERSION = 1;
const STORE_NAME = 'data';

let db = null;
let state = {
  decks: [],
  stats: {
    studiedToday: 0,
    correctToday: 0,
    totalAnsweredToday: 0,
    streak: 0,
    lastStudyDate: null
  },
  currentDeckId: null,
  editingCard: null,
  study: {
    cards: [],
    index: 0,
    showingLabels: false,
    answered: false,
    mode: 'type', // 'type' | 'click'
    foundLabels: new Set()
  },
  drag: { active: false, labelIndex: -1, startX: 0, startY: 0, origX: 0, origY: 0 }
};

// ========== IndexedDB ==========
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const database = e.target.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = (e) => {
      db = e.target.result;
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
}

function idbGet(key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbSet(key, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function loadData() {
  try {
    await openDB();
    const data = await idbGet('main');
    if (data) {
      state.decks = data.decks || [];
      state.stats = data.stats || state.stats;
    } else {
      // Migração do localStorage antigo
      try {
        const raw = localStorage.getItem('structstudy_data_v2') || localStorage.getItem('structstudy_data_v1');
        if (raw) {
          const old = JSON.parse(raw);
          state.decks = old.decks || [];
          await saveData();
        }
      } catch (_) {}
    }
    checkStreak();
  } catch (e) {
    console.error('Erro ao carregar', e);
    state.decks = [];
  }
}

async function saveData() {
  try {
    await idbSet('main', {
      decks: state.decks,
      stats: state.stats
    });
  } catch (e) {
    console.error('Erro ao salvar', e);
    showModal('Erro', 'Não foi possível salvar. A imagem pode ser muito grande.', [
      { text: 'OK', class: 'primary' }
    ]);
  }
}

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ========== Stats & Streak ==========
function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function checkStreak() {
  const today = todayStr();
  const last = state.stats.lastStudyDate;
  if (!last) return;
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yStr = yesterday.toISOString().slice(0, 10);
  if (last !== today && last !== yStr) {
    state.stats.streak = 0;
  }
  if (last !== today) {
    state.stats.studiedToday = 0;
    state.stats.correctToday = 0;
    state.stats.totalAnsweredToday = 0;
  }
}

function recordStudy(wasCorrect) {
  const today = todayStr();
  if (state.stats.lastStudyDate !== today) {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (state.stats.lastStudyDate === yesterday.toISOString().slice(0, 10)) {
      state.stats.streak = (state.stats.streak || 0) + 1;
    } else {
      state.stats.streak = 1;
    }
    state.stats.studiedToday = 0;
    state.stats.correctToday = 0;
    state.stats.totalAnsweredToday = 0;
  }
  state.stats.lastStudyDate = today;
  state.stats.studiedToday++;
  state.stats.totalAnsweredToday++;
  if (wasCorrect) state.stats.correctToday++;
  updateStatsUI();
  saveData();
}

function updateStatsUI() {
  document.getElementById('stat-studied').textContent = state.stats.studiedToday || 0;
  document.getElementById('stat-streak').textContent = state.stats.streak || 0;
  const total = state.stats.totalAnsweredToday || 0;
  const acc = total > 0 ? Math.round((state.stats.correctToday / total) * 100) + '%' : '—';
  document.getElementById('stat-accuracy').textContent = acc;
}

// ========== Modal ==========
function showModal(title, bodyHtml, buttons = []) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = bodyHtml;
  const actions = document.getElementById('modal-actions');
  actions.innerHTML = '';
  buttons.forEach(b => {
    const btn = document.createElement('button');
    btn.className = 'btn ' + (b.class || 'secondary');
    btn.textContent = b.text;
    btn.onclick = () => {
      hideModal();
      if (b.onClick) b.onClick();
    };
    actions.appendChild(btn);
  });
  document.getElementById('modal-overlay').classList.remove('hidden');
}

function hideModal() {
  document.getElementById('modal-overlay').classList.add('hidden');
}

function promptModal(title, placeholder = '', defaultValue = '') {
  return new Promise(resolve => {
    showModal(title, `<input type="text" id="modal-input" placeholder="${placeholder}" value="${escapeHtml(defaultValue)}">`, [
      { text: 'Cancelar', class: 'ghost', onClick: () => resolve(null) },
      { text: 'OK', class: 'primary', onClick: () => {
        const val = document.getElementById('modal-input').value;
        resolve(val);
      }}
    ]);
    setTimeout(() => {
      const input = document.getElementById('modal-input');
      if (input) { input.focus(); input.select(); }
    }, 50);
  });
}

function confirmModal(title, message) {
  return new Promise(resolve => {
    showModal(title, `<p>${message}</p>`, [
      { text: 'Cancelar', class: 'ghost', onClick: () => resolve(false) },
      { text: 'Confirmar', class: 'danger', onClick: () => resolve(true) }
    ]);
  });
}

// ========== Navegação ==========
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  document.body.classList.toggle('interacting', id === 'study' || id === 'card-edit');
}

// ========== Home ==========
function renderHome() {
  updateStatsUI();
  const list = document.getElementById('deck-list');
  list.innerHTML = '';
  if (state.decks.length === 0) {
    list.innerHTML = `<p style="color:var(--text-muted);text-align:center;padding:40px 0;">Nenhum baralho ainda.<br>Crie o primeiro para começar!</p>`;
    return;
  }
  state.decks.forEach(deck => {
    const due = deck.cards.filter(c => !c.nextReview || new Date(c.nextReview) <= new Date()).length;
    const el = document.createElement('div');
    el.className = 'deck-card';
    el.innerHTML = `
      <div>
        <h3>${escapeHtml(deck.name)}</h3>
        <div class="deck-meta">${deck.cards.length} cards • ${due} para revisar</div>
      </div>
      <span>→</span>
    `;
    el.onclick = () => openDeck(deck.id);
    list.appendChild(el);
  });
}

async function createDeck() {
  const name = await promptModal('Nome do baralho', 'Ex: Crânio – Vista lateral');
  if (!name || !name.trim()) return;
  const deck = {
    id: generateId(),
    name: name.trim(),
    cards: [],
    createdAt: new Date().toISOString()
  };
  state.decks.push(deck);
  await saveData();
  renderHome();
  openDeck(deck.id);
}

// ========== Deck View ==========
function openDeck(deckId) {
  state.currentDeckId = deckId;
  const deck = state.decks.find(d => d.id === deckId);
  if (!deck) return;
  document.getElementById('deck-title').textContent = deck.name;
  renderCardList();
  showScreen('deck-view');
}

function renderCardList() {
  const deck = state.decks.find(d => d.id === state.currentDeckId);
  const list = document.getElementById('card-list');
  list.innerHTML = '';
  if (!deck || deck.cards.length === 0) {
    list.innerHTML = `<p style="color:var(--text-muted);text-align:center;padding:30px 0;">Nenhum card ainda. Adicione imagens de estruturas!</p>`;
    return;
  }
  deck.cards.forEach((card, idx) => {
    const el = document.createElement('div');
    el.className = 'card-item';
    const names = (card.structures || []).join(', ') || 'Sem nomes';
    const next = card.nextReview ? new Date(card.nextReview) : null;
    const dueText = next ? (next <= new Date() ? 'Vencido' : `Revisa em ${Math.ceil((next - new Date()) / 86400000)}d`) : 'Novo';
    el.innerHTML = `
      <div style="display:flex;align-items:center;gap:12px;flex:1;min-width:0;">
        ${card.imageData ? `<img src="${card.imageData}" style="width:50px;height:50px;object-fit:cover;border-radius:6px;flex-shrink:0;">` : ''}
        <div style="min-width:0;">
          <strong>Card ${idx + 1}</strong>
          <div class="deck-meta">${escapeHtml(names.slice(0, 50))}${names.length > 50 ? '…' : ''} • ${dueText}</div>
        </div>
      </div>
      <div style="display:flex;gap:6px;">
        <button class="btn ghost" style="padding:6px 10px;" data-edit="${card.id}">Editar</button>
        <button class="btn danger" style="padding:6px 10px;" data-del="${card.id}">×</button>
      </div>
    `;
    el.querySelector('[data-edit]').onclick = (e) => { e.stopPropagation(); editCard(card.id); };
    el.querySelector('[data-del]').onclick = async (e) => {
      e.stopPropagation();
      if (await confirmModal('Excluir card', 'Tem certeza que deseja excluir este card?')) {
        deck.cards = deck.cards.filter(c => c.id !== card.id);
        await saveData();
        renderCardList();
      }
    };
    list.appendChild(el);
  });
}

async function deleteDeck() {
  if (!(await confirmModal('Excluir baralho', 'Excluir este baralho e todos os cards?'))) return;
  state.decks = state.decks.filter(d => d.id !== state.currentDeckId);
  await saveData();
  state.currentDeckId = null;
  showScreen('home');
  renderHome();
}

// ========== Compressão de imagem ==========
function compressImage(dataUrl, maxWidth = 1400, quality = 0.78) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let w = img.width, h = img.height;
      if (w > maxWidth) {
        h = Math.round(h * maxWidth / w);
        w = maxWidth;
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

// ========== Card Edit ==========
function startNewCard() {
  state.editingCard = { id: null, imageData: null, labels: [], structures: [] };
  document.getElementById('image-input').value = '';
  document.getElementById('structures-text').value = '';
  document.getElementById('image-preview-container').classList.add('hidden');
  document.getElementById('labels-overlay').innerHTML = '';
  document.getElementById('card-edit-title').textContent = 'Novo Card';
  showScreen('card-edit');
}

function editCard(cardId) {
  const deck = state.decks.find(d => d.id === state.currentDeckId);
  const card = deck.cards.find(c => c.id === cardId);
  if (!card) return;
  state.editingCard = {
    id: card.id,
    imageData: card.imageData,
    labels: JSON.parse(JSON.stringify(card.labels || [])),
    structures: [...(card.structures || [])]
  };
  document.getElementById('structures-text').value = state.editingCard.structures.join('\n');
  if (state.editingCard.imageData) {
    document.getElementById('image-preview').src = state.editingCard.imageData;
    document.getElementById('image-preview-container').classList.remove('hidden');
    renderLabelsOverlay();
  } else {
    document.getElementById('image-preview-container').classList.add('hidden');
  }
  document.getElementById('card-edit-title').textContent = 'Editar Card';
  showScreen('card-edit');
}

async function handleImageUpload(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) {
    showModal('Imagem grande', 'A imagem é muito grande (máx ~8MB). Tente uma menor.', [{ text: 'OK', class: 'primary' }]);
    return;
  }
  const reader = new FileReader();
  reader.onload = async (ev) => {
    const compressed = await compressImage(ev.target.result);
    state.editingCard.imageData = compressed;
    document.getElementById('image-preview').src = compressed;
    document.getElementById('image-preview-container').classList.remove('hidden');
    state.editingCard.labels = [];
    renderLabelsOverlay();
  };
  reader.readAsDataURL(file);
}

async function pasteImage() {
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const type = item.types.find(t => t.startsWith('image/'));
      if (type) {
        const blob = await item.getType(type);
        const reader = new FileReader();
        reader.onload = async (ev) => {
          const compressed = await compressImage(ev.target.result);
          state.editingCard.imageData = compressed;
          document.getElementById('image-preview').src = compressed;
          document.getElementById('image-preview-container').classList.remove('hidden');
          state.editingCard.labels = [];
          renderLabelsOverlay();
        };
        reader.readAsDataURL(blob);
        return;
      }
    }
    showModal('Nada encontrado', 'Nenhuma imagem na área de transferência.', [{ text: 'OK', class: 'primary' }]);
  } catch (err) {
    showModal('Erro', 'Não foi possível acessar a área de transferência. Use o seletor de arquivo.', [{ text: 'OK', class: 'primary' }]);
  }
}

function renderLabelsOverlay() {
  const overlay = document.getElementById('labels-overlay');
  overlay.innerHTML = '';
  state.editingCard.labels.forEach((lab, i) => {
    const tag = document.createElement('div');
    tag.className = 'label-tag editable';
    tag.style.left = lab.x + '%';
    tag.style.top = lab.y + '%';
    tag.dataset.index = i;
    tag.innerHTML = `
      <span class="label-text">${escapeHtml(lab.text)}</span>
      <button class="label-delete" title="Remover">×</button>
    `;
    tag.addEventListener('mousedown', (e) => startDrag(e, i));
    tag.addEventListener('touchstart', (e) => startDrag(e, i), { passive: false });
    tag.querySelector('.label-delete').onclick = (e) => {
      e.stopPropagation();
      state.editingCard.labels.splice(i, 1);
      syncStructuresFromLabels();
      renderLabelsOverlay();
    };
    tag.addEventListener('dblclick', async (e) => {
      e.stopPropagation();
      const novo = await promptModal('Editar nome', '', lab.text);
      if (novo !== null && novo.trim()) {
        state.editingCard.labels[i].text = novo.trim();
        syncStructuresFromLabels();
        renderLabelsOverlay();
      }
    });
    overlay.appendChild(tag);
  });
}

function startDrag(e, index) {
  e.preventDefault();
  e.stopPropagation();
  const isTouch = e.type.startsWith('touch');
  const point = isTouch ? e.touches[0] : e;
  state.drag = {
    active: true,
    labelIndex: index,
    startX: point.clientX,
    startY: point.clientY,
    origX: state.editingCard.labels[index].x,
    origY: state.editingCard.labels[index].y
  };
  document.addEventListener('mousemove', onDrag);
  document.addEventListener('mouseup', endDrag);
  document.addEventListener('touchmove', onDrag, { passive: false });
  document.addEventListener('touchend', endDrag);
}

function onDrag(e) {
  if (!state.drag.active) return;
  e.preventDefault();
  const isTouch = e.type.startsWith('touch');
  const point = isTouch ? e.touches[0] : e;
  const img = document.getElementById('image-preview');
  const rect = img.getBoundingClientRect();
  const dx = ((point.clientX - state.drag.startX) / rect.width) * 100;
  const dy = ((point.clientY - state.drag.startY) / rect.height) * 100;
  let newX = Math.max(2, Math.min(98, state.drag.origX + dx));
  let newY = Math.max(2, Math.min(98, state.drag.origY + dy));
  state.editingCard.labels[state.drag.labelIndex].x = newX;
  state.editingCard.labels[state.drag.labelIndex].y = newY;
  const tags = document.querySelectorAll('#labels-overlay .label-tag');
  const tag = tags[state.drag.labelIndex];
  if (tag) {
    tag.style.left = newX + '%';
    tag.style.top = newY + '%';
  }
}

function endDrag() {
  state.drag.active = false;
  document.removeEventListener('mousemove', onDrag);
  document.removeEventListener('mouseup', endDrag);
  document.removeEventListener('touchmove', onDrag);
  document.removeEventListener('touchend', endDrag);
}

async function onImageClick(e) {
  if (state.drag.active) return;
  const img = document.getElementById('image-preview');
  if (!img.src) return;
  if (e.target.closest('.label-tag')) return;
  const rect = img.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * 100;
  const y = ((e.clientY - rect.top) / rect.height) * 100;
  const text = await promptModal('Nome da estrutura neste ponto');
  if (!text || !text.trim()) return;
  state.editingCard.labels.push({ x, y, text: text.trim() });
  syncStructuresFromLabels();
  renderLabelsOverlay();
}

function syncStructuresFromLabels() {
  const fromLabels = state.editingCard.labels.map(l => l.text);
  const fromText = document.getElementById('structures-text').value
    .split('\n').map(s => s.trim()).filter(Boolean);
  const combined = [...new Set([...fromLabels, ...fromText])];
  document.getElementById('structures-text').value = combined.join('\n');
  state.editingCard.structures = combined;
}

async function saveCard() {
  const text = document.getElementById('structures-text').value;
  const structures = text.split('\n').map(s => s.trim()).filter(Boolean);
  if (!state.editingCard.imageData) {
    showModal('Falta imagem', 'Adicione uma imagem.', [{ text: 'OK', class: 'primary' }]);
    return;
  }
  if (structures.length === 0) {
    showModal('Falta nomes', 'Adicione pelo menos um nome de estrutura.', [{ text: 'OK', class: 'primary' }]);
    return;
  }
  const deck = state.decks.find(d => d.id === state.currentDeckId);
  const cardData = {
    id: state.editingCard.id || generateId(),
    imageData: state.editingCard.imageData,
    labels: state.editingCard.labels,
    structures,
    // FSRS state
    stability: 0,
    difficulty: 5,
    elapsed_days: 0,
    scheduled_days: 0,
    reps: 0,
    lapses: 0,
    state: 0, // 0=New, 1=Learning, 2=Review, 3=Relearning
    nextReview: new Date().toISOString()
  };
  if (state.editingCard.id) {
    const idx = deck.cards.findIndex(c => c.id === state.editingCard.id);
    if (idx >= 0) {
      const old = deck.cards[idx];
      // Preserve FSRS history
      cardData.stability = old.stability ?? 0;
      cardData.difficulty = old.difficulty ?? 5;
      cardData.elapsed_days = old.elapsed_days ?? 0;
      cardData.scheduled_days = old.scheduled_days ?? 0;
      cardData.reps = old.reps ?? 0;
      cardData.lapses = old.lapses ?? 0;
      cardData.state = old.state ?? 0;
      cardData.nextReview = old.nextReview ?? cardData.nextReview;
      // Legacy SM-2 fields if present
      if (old.interval !== undefined) {
        cardData.interval = old.interval;
        cardData.ease = old.ease;
        cardData.repetitions = old.repetitions;
      }
      deck.cards[idx] = cardData;
    }
  } else {
    deck.cards.push(cardData);
  }
  await saveData();
  openDeck(state.currentDeckId);
}

// ========== FSRS (simplificado / prático) ==========
/**
 * Implementação prática inspirada em FSRS
 * Grades: 1=Again, 2=Hard, 3=Good, 4=Easy
 * Mantém stability + difficulty
 */
function applyFSRS(card, grade) {
  // grade: 1 again, 2 hard, 3 good, 4 easy
  let { stability = 0, difficulty = 5, reps = 0, lapses = 0, state = 0 } = card;

  const now = new Date();
  let scheduled_days = 0;

  if (grade === 1) { // Again
    lapses += 1;
    reps = 0;
    state = 3; // Relearning
    stability = Math.max(0.1, stability * 0.5);
    difficulty = Math.min(10, difficulty + 1.2);
    scheduled_days = 0; // 10 min
  } else {
    reps += 1;
    if (state === 0 || state === 3) { // New or Relearning
      state = 1; // Learning
      if (grade === 2) scheduled_days = 1;
      else if (grade === 3) scheduled_days = 3;
      else scheduled_days = 7; // Easy
      stability = scheduled_days;
    } else {
      state = 2; // Review
      // Fórmula simplificada de estabilidade
      const hardBonus = grade === 2 ? 0.8 : 1;
      const easyBonus = grade === 4 ? 1.4 : 1;
      const factor = Math.pow(stability, -0.2) * (11 - difficulty) * 0.1 + 1;
      stability = Math.max(1, stability * factor * hardBonus * easyBonus);
      scheduled_days = Math.round(stability);
      if (grade === 2) scheduled_days = Math.max(1, Math.round(scheduled_days * 0.7));
      if (grade === 4) scheduled_days = Math.round(scheduled_days * 1.3);
    }
    // Ajuste de dificuldade
    difficulty = Math.max(1, Math.min(10, difficulty + (grade === 2 ? 0.3 : grade === 4 ? -0.4 : 0)));
  }

  scheduled_days = Math.min(scheduled_days, 365);
  const next = new Date(now);
  if (scheduled_days === 0) {
    next.setMinutes(next.getMinutes() + 10);
  } else {
    next.setDate(next.getDate() + scheduled_days);
  }

  return {
    stability: Math.round(stability * 100) / 100,
    difficulty: Math.round(difficulty * 100) / 100,
    elapsed_days: 0,
    scheduled_days,
    reps,
    lapses,
    state,
    nextReview: next.toISOString()
  };
}

// ========== Estudo ==========
function startStudy(onlyDue = true) {
  const deck = state.decks.find(d => d.id === state.currentDeckId);
  if (!deck || deck.cards.length === 0) {
    showModal('Sem cards', 'Adicione cards primeiro.', [{ text: 'OK', class: 'primary' }]);
    return;
  }
  const now = new Date();
  let cards = onlyDue
    ? deck.cards.filter(c => !c.nextReview || new Date(c.nextReview) <= now)
    : [...deck.cards];
  if (cards.length === 0) {
    showModal('Nada vencido', 'Não há cards para revisar agora. Quer estudar todos?', [
      { text: 'Não', class: 'ghost' },
      { text: 'Estudar todos', class: 'primary', onClick: () => startStudy(false) }
    ]);
    return;
  }
  cards = cards.sort(() => Math.random() - 0.5);
  state.study = {
    cards,
    index: 0,
    showingLabels: false,
    answered: false,
    mode: 'type',
    foundLabels: new Set()
  };
  updateModeUI();
  showStudyCard();
  showScreen('study');
}

function updateModeUI() {
  const btn = document.getElementById('btn-toggle-mode');
  const typeMode = document.getElementById('type-mode');
  const clickMode = document.getElementById('click-mode');
  const hint = document.getElementById('click-hint');
  if (state.study.mode === 'type') {
    btn.textContent = '✍️ Digitar';
    typeMode.classList.remove('hidden');
    clickMode.classList.add('hidden');
    hint.classList.add('hidden');
  } else {
    btn.textContent = '👆 Clicar';
    typeMode.classList.add('hidden');
    clickMode.classList.remove('hidden');
    hint.classList.remove('hidden');
  }
}

function showStudyCard() {
  const { cards, index } = state.study;
  if (index >= cards.length) {
    showModal('Sessão concluída', 'Parabéns! Você terminou esta sessão de estudo.', [
      { text: 'OK', class: 'primary', onClick: () => openDeck(state.currentDeckId) }
    ]);
    return;
  }
  const card = cards[index];
  document.getElementById('study-progress').textContent = `${index + 1} / ${cards.length}`;
  document.getElementById('study-image').src = card.imageData;

  // Labels
  const overlay = document.getElementById('study-labels-overlay');
  overlay.innerHTML = '';
  state.study.foundLabels = new Set();

  (card.labels || []).forEach((lab, i) => {
    const tag = document.createElement('div');
    tag.className = 'label-tag' + (state.study.showingLabels ? '' : ' hidden-label');
    if (state.study.mode === 'click') {
      tag.classList.add('clickable');
      tag.textContent = (i + 1).toString();
      tag.dataset.labelIndex = i;
      tag.style.pointerEvents = 'auto';
      tag.onclick = (e) => {
        e.stopPropagation();
        if (state.study.answered) return;
        handleLabelClick(i, tag);
      };
    } else {
      tag.textContent = lab.text;
    }
    tag.style.left = lab.x + '%';
    tag.style.top = lab.y + '%';
    overlay.appendChild(tag);
  });

  // Type mode inputs
  const inputsDiv = document.getElementById('answer-inputs');
  inputsDiv.innerHTML = '';
  card.structures.forEach((name, i) => {
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = `Estrutura ${i + 1}`;
    input.dataset.index = i;
    input.autocomplete = 'off';
    inputsDiv.appendChild(input);
  });

  // Click mode progress
  const progress = document.getElementById('click-progress');
  progress.innerHTML = '';
  (card.labels || []).forEach((lab, i) => {
    const chip = document.createElement('div');
    chip.className = 'click-chip';
    chip.id = `chip-${i}`;
    chip.textContent = `${i + 1}. ?`;
    progress.appendChild(chip);
  });

  document.getElementById('feedback').classList.add('hidden');
  document.getElementById('rating-buttons').classList.add('hidden');
  document.getElementById('btn-check').classList.remove('hidden');
  document.getElementById('btn-show-answer').classList.remove('hidden');
  state.study.answered = false;
  state.study.showingLabels = false;
  updateToggleLabelsBtn();
  updateModeUI();
}

function handleLabelClick(index, tagEl) {
  if (state.study.foundLabels.has(index)) return;
  state.study.foundLabels.add(index);
  tagEl.classList.add('correct-click');
  tagEl.classList.remove('hidden-label');
  const card = state.study.cards[state.study.index];
  const chip = document.getElementById(`chip-${index}`);
  if (chip) {
    chip.classList.add('found');
    chip.textContent = `${index + 1}. ${card.labels[index].text}`;
  }
  // Auto-check when all found
  if (state.study.foundLabels.size === (card.labels || []).length) {
    setTimeout(() => checkAnswers(), 400);
  }
}

function toggleLabels() {
  state.study.showingLabels = !state.study.showingLabels;
  document.querySelectorAll('#study-labels-overlay .label-tag').forEach(t => {
    if (!t.classList.contains('correct-click')) {
      t.classList.toggle('hidden-label', !state.study.showingLabels);
    }
  });
  updateToggleLabelsBtn();
}

function updateToggleLabelsBtn() {
  const btn = document.getElementById('btn-toggle-labels');
  btn.textContent = state.study.showingLabels ? '🙈' : '👁';
}

function toggleMode() {
  state.study.mode = state.study.mode === 'type' ? 'click' : 'type';
  showStudyCard();
}

function normalize(str) {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, '')
    .trim();
}

function checkAnswers() {
  const card = state.study.cards[state.study.index];
  let allCorrect = false;
  let wasCorrect = false;

  if (state.study.mode === 'type') {
    const inputs = document.querySelectorAll('#answer-inputs input');
    const userAnswers = [...inputs].map(i => normalize(i.value)).filter(Boolean);
    const correctSet = new Set(card.structures.map(normalize));
    const matched = new Set();
    userAnswers.forEach(ua => {
      for (const c of correctSet) {
        if (!matched.has(c) && (ua === c || c.includes(ua) || ua.includes(c))) {
          matched.add(c);
          break;
        }
      }
    });
    allCorrect = matched.size === correctSet.size && userAnswers.length >= correctSet.size;
    inputs.forEach((input, i) => {
      const user = normalize(input.value);
      const isMatch = [...correctSet].some(c => user === c || c.includes(user) || user.includes(c));
      input.classList.remove('correct', 'incorrect');
      input.classList.add(isMatch && user ? 'correct' : 'incorrect');
    });
  } else {
    // Click mode
    allCorrect = state.study.foundLabels.size === (card.labels || []).length && (card.labels || []).length > 0;
  }

  wasCorrect = allCorrect;
  const feedback = document.getElementById('feedback');
  feedback.classList.remove('hidden', 'correct', 'incorrect');
  if (allCorrect) {
    feedback.classList.add('correct');
    feedback.innerHTML = `<strong>✅ Correto!</strong><br>Respostas: ${card.structures.join(', ')}`;
  } else {
    feedback.classList.add('incorrect');
    feedback.innerHTML = `<strong>Resposta correta:</strong><br>${card.structures.map((s, i) => `${i + 1}. ${s}`).join('<br>')}`;
    // Reveal labels
    state.study.showingLabels = true;
    document.querySelectorAll('#study-labels-overlay .label-tag').forEach(t => t.classList.remove('hidden-label'));
    updateToggleLabelsBtn();
  }

  document.getElementById('btn-check').classList.add('hidden');
  document.getElementById('btn-show-answer').classList.add('hidden');
  document.getElementById('rating-buttons').classList.remove('hidden');
  state.study.answered = true;
  recordStudy(wasCorrect);
}

function showAnswer() {
  const card = state.study.cards[state.study.index];
  const feedback = document.getElementById('feedback');
  feedback.classList.remove('hidden');
  feedback.classList.add('incorrect');
  feedback.innerHTML = `<strong>Resposta:</strong><br>${card.structures.map((s, i) => `${i + 1}. ${s}`).join('<br>')}`;
  state.study.showingLabels = true;
  document.querySelectorAll('#study-labels-overlay .label-tag').forEach(t => t.classList.remove('hidden-label'));
  updateToggleLabelsBtn();
  document.getElementById('btn-check').classList.add('hidden');
  document.getElementById('btn-show-answer').classList.add('hidden');
  document.getElementById('rating-buttons').classList.remove('hidden');
  state.study.answered = true;
  recordStudy(false);
}

async function rateCard(rating) {
  const card = state.study.cards[state.study.index];
  const gradeMap = { again: 1, hard: 2, good: 3, easy: 4 };
  const grade = gradeMap[rating];
  const updated = applyFSRS(card, grade);
  Object.assign(card, updated);
  const deck = state.decks.find(d => d.id === state.currentDeckId);
  const orig = deck.cards.find(c => c.id === card.id);
  if (orig) Object.assign(orig, updated);
  await saveData();
  state.study.index += 1;
  showStudyCard();
}

// ========== Export / Import ==========
function exportDeck() {
  const deck = state.decks.find(d => d.id === state.currentDeckId);
  if (!deck) return;
  const data = {
    version: 3,
    exportedAt: new Date().toISOString(),
    deck: {
      name: deck.name,
      cards: deck.cards.map(c => ({
        structures: c.structures,
        labels: c.labels,
        imageData: c.imageData,
        // não exporta estado de SRS para o colega começar do zero, ou exporta se quiser
        stability: c.stability,
        difficulty: c.difficulty,
        nextReview: c.nextReview
      }))
    }
  };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `structstudy-${deck.name.replace(/[^a-z0-9]/gi, '_')}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function importDeck() {
  document.getElementById('import-file').click();
}

async function handleImportFile(e) {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    let deckData = data.deck || data;
    if (!deckData.name || !Array.isArray(deckData.cards)) {
      throw new Error('Formato inválido');
    }
    const newDeck = {
      id: generateId(),
      name: deckData.name + ' (importado)',
      cards: deckData.cards.map(c => ({
        id: generateId(),
        imageData: c.imageData,
        labels: c.labels || [],
        structures: c.structures || [],
        stability: 0,
        difficulty: 5,
        reps: 0,
        lapses: 0,
        state: 0,
        nextReview: new Date().toISOString()
      })),
      createdAt: new Date().toISOString()
    };
    state.decks.push(newDeck);
    await saveData();
    renderHome();
    showModal('Importado!', `Baralho "${newDeck.name}" com ${newDeck.cards.length} cards adicionado.`, [
      { text: 'OK', class: 'primary' }
    ]);
  } catch (err) {
    showModal('Erro', 'Não foi possível importar o arquivo. Verifique se é um JSON válido do StructStudy.', [
      { text: 'OK', class: 'primary' }
    ]);
  }
  e.target.value = '';
}

// ========== Service Worker registration ==========
function registerSW() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(err => console.log('SW failed', err));
  }
}

// ========== Event Listeners ==========
document.addEventListener('DOMContentLoaded', async () => {
  await loadData();
  renderHome();
  registerSW();

  document.getElementById('btn-new-deck').onclick = createDeck;
  document.getElementById('btn-import').onclick = importDeck;
  document.getElementById('import-file').onchange = handleImportFile;
  document.getElementById('btn-back-home').onclick = () => {
    showScreen('home');
    renderHome();
  };
  document.getElementById('btn-add-card').onclick = startNewCard;
  document.getElementById('btn-delete-deck').onclick = deleteDeck;
  document.getElementById('btn-study-due').onclick = () => startStudy(true);
  document.getElementById('btn-study-all').onclick = () => startStudy(false);
  document.getElementById('btn-export').onclick = exportDeck;
  document.getElementById('btn-back-deck').onclick = () => openDeck(state.currentDeckId);
  document.getElementById('btn-save-card').onclick = saveCard;
  document.getElementById('image-input').onchange = handleImageUpload;
  document.getElementById('btn-paste-image').onclick = pasteImage;
  document.getElementById('image-preview-container').onclick = onImageClick;
  document.getElementById('structures-text').onchange = () => {
    if (state.editingCard) {
      state.editingCard.structures = document.getElementById('structures-text').value
        .split('\n').map(s => s.trim()).filter(Boolean);
    }
  };
  document.getElementById('btn-exit-study').onclick = () => openDeck(state.currentDeckId);
  document.getElementById('btn-toggle-labels').onclick = toggleLabels;
  document.getElementById('btn-toggle-mode').onclick = toggleMode;
  document.getElementById('btn-check').onclick = checkAnswers;
  document.getElementById('btn-show-answer').onclick = showAnswer;
  document.getElementById('rating-buttons').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-rating]');
    if (btn) rateCard(btn.dataset.rating);
  });
  document.getElementById('modal-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'modal-overlay') hideModal();
  });
});
