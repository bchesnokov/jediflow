const STORAGE_KEY = 'jediflow_db_v1';
const APP_VERSION = 'v1.3';

const DEFAULT_REVIEW_STEPS = [
  { id: 'r1', text: 'Очистить «Входящие» до нуля: каждую мысль удалить или отправить в нужный горизонт', done: false },
  { id: 'r2', text: 'Проверить корзину «Сегодня»: оставить не более 5–7 реальных дел на день', done: false },
  { id: 'r3', text: 'Заглянуть в «Проекты»: убедиться, что у каждого проекта есть следующий шаг в работе', done: false },
  { id: 'r4', text: 'Просмотреть «На неделе» и перенести актуальное в «Сегодня»', done: false }
];

let state = loadState();
let currentTab = 'tasks';
let currentBucket = 'today';
let modalMode = null;
let editingTaskId = null;
let selectedProjectId = null;
let activeContextFilter = '';
let onlyMyTasksFilter = false;
let tempEditSubtasks = [];

function extractContextFromTitle(rawTitle) {
  const match = rawTitle.match(/(?:^|\s)#([a-zA-Zа-яА-ЯёЁ0-9_-]+)/);
  if (!match) return { title: rawTitle, context: '' };
  const context = match[1].toLowerCase();
  const title = rawTitle.replace(match[0], ' ').replace(/\s+/g, ' ').trim();
  return { title: title || rawTitle, context };
}

function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    const parsed = JSON.parse(raw);
    if (!parsed.theme) parsed.theme = 'light';
	if (!parsed.rituals) parsed.rituals = [];
	if (parsed.workspaces) {
      parsed.workspaces.forEach((ws) => {
        if (!ws.members) ws.members = [];
      });
    }
    return parsed;
  }

  return {
    theme: 'light',
    user: null,
    activeWorkspaceId: 'ws_personal',
    workspaces: [
      { id: 'ws_personal', name: 'Мои дела', type: 'personal', ownerId: 'local' },
      { id: 'ws_family', name: 'Семья', type: 'family', ownerId: 'local' }
    ],
    projects: [
      { id: 'p1', workspaceId: 'ws_personal', title: 'Запустить свой таск-трекер', isArchived: false }
    ],
    tasks: [
      {
        id: 't1',
        workspaceId: 'ws_personal',
        projectId: 'p1',
        title: 'Протестировать локальный прототип в браузере',
        bucket: 'today',
        isDone: false,
        postponeCount: 0,
        createdAt: Date.now(),
        context: 'work',
        note: 'Не забудь проверить все тесты',
        subtasks: [
          { id: 'st1', text: 'Проверить функциональность', done: false },
          { id: 'st2', text: 'Проверить производительность', done: true }
        ]
      },
      {
        id: 't2',
        workspaceId: 'ws_personal',
        projectId: null,
        title: 'Спроектировать таблицы Supabase для семьи и отдела',
        bucket: 'week',
        isDone: false,
        postponeCount: 0,
        createdAt: Date.now()
      }
    ],
    reviewSteps: DEFAULT_REVIEW_STEPS
  };
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  render();
}

// --- ТЕМА И АВТОРИЗАЦИЯ ---
const btnThemeToggle = document.getElementById('btn-theme-toggle');
btnThemeToggle.addEventListener('click', () => {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  saveState();
});

const authScreen = document.getElementById('auth-screen');
const appContainer = document.getElementById('app-container');

document.getElementById('auth-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const email = document.getElementById('auth-email').value.trim();
  const name = document.getElementById('auth-name').value.trim();
  state.user = { id: 'user_' + Date.now(), email, name, plan: 'free' };
  saveState();
});

document.getElementById('btn-logout').addEventListener('click', () => {
  state.user = null;
  saveState();
});

// --- ПРОСТРАНСТВА И БЫСТРЫЙ ЗАХВАТ ---
const workspaceSelect = document.getElementById('workspace-select');
workspaceSelect.addEventListener('change', (e) => {
  state.activeWorkspaceId = e.target.value;
  saveState();
});

document.getElementById('quick-task-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = document.getElementById('quick-task-input');
  const projectSelect = document.getElementById('quick-project-select');
  const rawTitle = input.value.trim();
  if (!rawTitle) return;

  const parsed = extractContextFromTitle(rawTitle);

  state.tasks.unshift({
    id: 't_' + Date.now(),
    workspaceId: state.activeWorkspaceId,
    projectId: projectSelect.value || null,
    title: parsed.title,
    context: parsed.context,
    note: '',
    subtasks: [],
    bucket: 'inbox',
    isDone: false,
    postponeCount: 0,
    createdAt: Date.now()
  });

  input.value = '';
  saveState();
});

// --- ГОЛОСОВОЙ ВВОД ЗАДАЧ (Web Speech API) ---
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const btnVoiceInput = document.getElementById('btn-voice-input');

if (SpeechRecognition && btnVoiceInput) {
  const recognition = new SpeechRecognition();
  recognition.lang = 'ru-RU';
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  let isRecording = false;

  btnVoiceInput.addEventListener('click', () => {
    if (isRecording) {
      recognition.stop();
      return;
    }
    try {
      recognition.start();
    } catch (err) {
      console.warn('Ошибка старта распознавания речи:', err);
    }
  });

  recognition.onstart = () => {
    isRecording = true;
    btnVoiceInput.classList.add('recording');
    btnVoiceInput.textContent = '🔴';
    document.getElementById('quick-task-input').placeholder = 'Слушаю... говорите задачу';
  };

  recognition.onresult = (event) => {
    let transcript = event.results[0][0].transcript.trim();
    if (!transcript) return;

    // Превращаем произнесённое слово "хэштег" или "тег" в символ #
    transcript = transcript.replace(/\b(хэштег|хештег|тег)\s+/gi, '#');
    // Делаем первую букву заглавной
    transcript = transcript.charAt(0).toUpperCase() + transcript.slice(1);

    const input = document.getElementById('quick-task-input');
    input.value = transcript;

    // Автоматически отправляем форму, чтобы задача сразу упала во Входящие
    document.getElementById('quick-task-form').requestSubmit();
  };

  recognition.onerror = (event) => {
    if (event.error === 'not-allowed') {
      alert('Разрешите доступ к микрофону в настройках браузера, чтобы диктовать задачи.');
    }
  };

  recognition.onend = () => {
    isRecording = false;
    btnVoiceInput.classList.remove('recording');
    btnVoiceInput.textContent = '🎤';
    document.getElementById('quick-task-input').placeholder = 'Записать или надиктовать мысль...';
  };
} else if (btnVoiceInput) {
  // Если старый браузер не поддерживает Web Speech API — скрываем кнопку
  btnVoiceInput.classList.add('hidden');
}

// --- ДЕЙСТВИЯ С ЗАДАЧАМИ ---
window.toggleTaskDone = function (taskId) {
  const task = state.tasks.find((t) => t.id === taskId);
  if (task) {
    task.isDone = !task.isDone;
    saveState();
  }
};

window.moveTaskBucket = function (taskId, newBucket) {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) return;

  if (task.bucket === 'today' && !task.isDone && (newBucket === 'week' || newBucket === 'later')) {
    task.postponeCount = (task.postponeCount || 0) + 1;
  }

  task.bucket = newBucket;
  saveState();
};

window.deleteTask = function (taskId) {
  state.tasks = state.tasks.filter((t) => t.id !== taskId);
  saveState();
};

window.toggleTaskStar = function (taskId) {
  const task = state.tasks.find((t) => t.id === taskId);
  if (task) {
    task.isStarred = !task.isStarred;
    saveState();
  }
};

document.getElementById('btn-archive-done').addEventListener('click', () => {
  state.tasks.forEach((t) => {
    if (t.workspaceId === state.activeWorkspaceId && t.isDone) {
      t.isArchived = true;
    }
  });
  saveState();
});

// --- МОДАЛКИ: РЕДАКТИРОВАНИЕ ЗАДАЧ, ПРОЕКТЫ И ПРОСТРАНСТВА ---
const editModalOverlay = document.getElementById('edit-modal-overlay');
const editTaskTitle = document.getElementById('edit-task-title');
const editTaskProject = document.getElementById('edit-task-project');
const editTaskContext = document.getElementById('edit-task-context');
const editTaskNote = document.getElementById('edit-task-note');
const editSubtasksList = document.getElementById('edit-subtasks-list');
const btnAddSubtask = document.getElementById('btn-add-subtask');

function renderEditSubtasks() {
  editSubtasksList.innerHTML = tempEditSubtasks
    .map(
      (subtask, idx) => `
      <div class="subtask-row ${subtask.done ? 'done' : ''}">
        <label>
          <input type="checkbox" ${subtask.done ? 'checked' : ''} onchange="toggleTempSubtask(${idx})" />
          <span>${subtask.text}</span>
        </label>
        <button type="button" class="btn-text" onclick="removeTempSubtask(${idx})" title="Удалить подзадачу">✕</button>
      </div>
    `
    )
    .join('');
}

window.toggleTempSubtask = function (idx) {
  if (tempEditSubtasks[idx]) {
    tempEditSubtasks[idx].done = !tempEditSubtasks[idx].done;
    renderEditSubtasks();
  }
};

window.removeTempSubtask = function (idx) {
  tempEditSubtasks.splice(idx, 1);
  renderEditSubtasks();
};

window.openEditTask = function (taskId) {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) return;

  editingTaskId = taskId;
  editTaskTitle.value = task.title;
  editTaskContext.value = task.context || '';
  editTaskNote.value = task.note || '';
  tempEditSubtasks = JSON.parse(JSON.stringify(task.subtasks || []));

  const wsProjects = state.projects.filter((p) => p.workspaceId === state.activeWorkspaceId && !p.isArchived);
  editTaskProject.innerHTML =
    `<option value="">Без проекта</option>` +
    wsProjects
      .map((p) => `<option value="${p.id}" ${p.id === task.projectId ? 'selected' : ''}>📁 ${p.title}</option>`)
      .join('');
	
  const ws = getActiveWorkspace();
  const assigneeSelect = document.getElementById('edit-task-assignee');
  if (ws && ws.type !== 'personal') {
    const members = getWorkspaceMembers(ws);
    assigneeSelect.classList.remove('hidden');
    assigneeSelect.innerHTML =
      `<option value="">👤 Общая задача (без ответственного)</option>` +
      members
        .map((m) => `<option value="${m.id}" ${m.id === task.assigneeId ? 'selected' : ''}>👤 ${m.name}</option>`)
        .join('');
  } else {
    assigneeSelect.classList.add('hidden');
  }

  renderEditSubtasks();
  editModalOverlay.classList.remove('hidden');
  editTaskTitle.focus();
};

document.getElementById('btn-edit-cancel').addEventListener('click', () => {
  editModalOverlay.classList.add('hidden');
  editingTaskId = null;
});

document.getElementById('edit-task-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const task = state.tasks.find((t) => t.id === editingTaskId);
  const newTitle = editTaskTitle.value.trim();
  const newContext = editTaskContext.value.trim().toLowerCase().replace(/^#/, '');
  const newNote = editTaskNote.value.trim();
  const assigneeEl = document.getElementById('edit-task-assignee');
  if (task && newTitle) {
    task.title = newTitle;
    task.projectId = editTaskProject.value || null;
    task.assigneeId = assigneeEl && !assigneeEl.classList.contains('hidden') ? assigneeEl.value || null : null;
    task.context = newContext;
    task.note = newNote;
    task.subtasks = tempEditSubtasks;
  }
  editModalOverlay.classList.add('hidden');
  editingTaskId = null;
  saveState();
});

document.addEventListener('click', (e) => {
  if (e.target && e.target.id === 'btn-add-subtask') {
    e.preventDefault();
    const subtaskInput = document.getElementById('new-subtask-input');
    if (!subtaskInput) return;
    const subtaskText = subtaskInput.value.trim();
    if (subtaskText) {
      tempEditSubtasks.push({
        id: 'st_' + Date.now(),
        text: subtaskText,
        done: false
      });
      renderEditSubtasks();
      subtaskInput.value = '';
      subtaskInput.focus();
    }
  }
});

document.addEventListener('keydown', (e) => {
  if (e.target && e.target.id === 'new-subtask-input' && e.key === 'Enter') {
    e.preventDefault();
    const btn = document.getElementById('btn-add-subtask');
    if (btn) btn.click();
  }
});

window.deleteSubtask = function (taskId, subtaskId) {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) return;
  task.subtasks = task.subtasks.filter((st) => st.id !== subtaskId);
  saveState();
};

const modalOverlay = document.getElementById('modal-overlay');
const modalTitle = document.getElementById('modal-title');
const modalInputName = document.getElementById('modal-input-name');
const modalInputType = document.getElementById('modal-input-type');

document.getElementById('btn-add-project').addEventListener('click', () => {
  const wsProjects = state.projects.filter((p) => p.workspaceId === state.activeWorkspaceId && !p.isArchived);
  if (state.user?.plan === 'free' && wsProjects.length >= 5) {
    alert('На тарифе FREE доступно до 5 активных проектов в пространстве. Перейдите на PRO для безлимита!');
    return;
  }
  modalMode = 'project';
  modalTitle.textContent = 'Новый проект';
  modalInputName.placeholder = 'Например: Ремонт на кухне';
  modalInputName.value = '';
  modalInputType.classList.add('hidden');
  modalOverlay.classList.remove('hidden');
});

document.getElementById('btn-new-workspace').addEventListener('click', () => {
  modalMode = 'workspace';
  modalTitle.textContent = 'Новое пространство';
  modalInputName.placeholder = 'Например: Отдел маркетинга';
  modalInputName.value = '';
  modalInputType.classList.remove('hidden');
  modalOverlay.classList.remove('hidden');
});

document.getElementById('btn-modal-cancel').addEventListener('click', () => {
  modalOverlay.classList.add('hidden');
});

document.getElementById('modal-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = modalInputName.value.trim();
  if (!name) return;

  if (modalMode === 'project') {
    state.projects.push({
      id: 'p_' + Date.now(),
      workspaceId: state.activeWorkspaceId,
      title: name,
      isArchived: false
    });
  } else if (modalMode === 'workspace') {
    const newWsId = 'ws_' + Date.now();
    state.workspaces.push({
      id: newWsId,
      name,
      type: modalInputType.value,
      ownerId: state.user?.id || 'local'
    });
    state.activeWorkspaceId = newWsId;
  }

  modalOverlay.classList.add('hidden');
  saveState();
});

// --- НАВИГАЦИЯ И ОБЗОР ---
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    currentTab = btn.dataset.tab;
    selectedProjectId = null;
    render();
  });
});

// --- ДЕТАЛЬНАЯ КАРТОЧКА ПРОЕКТА ---
window.openProjectDetail = function (projectId) {
  selectedProjectId = projectId;
  render();
};

document.getElementById('btn-back-projects').addEventListener('click', () => {
  selectedProjectId = null;
  render();
});

document.getElementById('detail-project-note').addEventListener('change', (e) => {
  const proj = state.projects.find((p) => p.id === selectedProjectId);
  if (proj) {
    proj.note = e.target.value.trim();
    saveState();
  }
});

document.getElementById('btn-archive-project').addEventListener('click', () => {
  const proj = state.projects.find((p) => p.id === selectedProjectId);
  if (proj && confirm(`Завершить и убрать в архив проект «${proj.title}»?`)) {
    proj.isArchived = true;
    selectedProjectId = null;
    saveState();
  }
});

document.getElementById('project-add-task-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = document.getElementById('project-new-task-input');
  const bucketSelect = document.getElementById('project-new-task-bucket');
  const rawTitle = input.value.trim();
  if (!rawTitle || !selectedProjectId) return;

  const parsed = extractContextFromTitle(rawTitle);
  state.tasks.unshift({
    id: 't_' + Date.now(),
    workspaceId: state.activeWorkspaceId,
    projectId: selectedProjectId,
    title: parsed.title,
    context: parsed.context,
    note: '',
    subtasks: [],
    bucket: bucketSelect.value,
    isDone: false,
    postponeCount: 0,
    createdAt: Date.now()
  });

  input.value = '';
  saveState();
});

document.querySelectorAll('.horizon-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    currentBucket = btn.dataset.bucket;
    render();
  });
});

document.getElementById('btn-reset-review').addEventListener('click', () => {
  state.reviewSteps.forEach((step) => (step.done = false));
  saveState();
});

window.toggleReviewStep = function (index) {
  state.reviewSteps[index].done = !state.reviewSteps[index].done;
  saveState();
};

// --- УЧАСТНИКИ ПРОСТРАНСТВА И ДЕЛЕГИРОВАНИЕ ---
function getActiveWorkspace() {
  return state.workspaces.find((ws) => ws.id === state.activeWorkspaceId);
}

function getWorkspaceMembers(ws) {
  if (!ws) return [];
  const owner = state.user
    ? [{ id: state.user.id, name: state.user.name + ' (Вы)', email: state.user.email, isOwner: true }]
    : [];
  return [...owner, ...(ws.members || [])];
}

const membersModalOverlay = document.getElementById('members-modal-overlay');

document.getElementById('btn-ws-members').addEventListener('click', () => {
  renderMembersModal();
  membersModalOverlay.classList.remove('hidden');
});

document.getElementById('btn-members-close').addEventListener('click', () => {
  membersModalOverlay.classList.add('hidden');
});

function renderMembersModal() {
  const ws = getActiveWorkspace();
  if (!ws) return;
  const members = getWorkspaceMembers(ws);
  const listEl = document.getElementById('members-list');

  listEl.innerHTML = members
    .map(
      (m) => `
      <div class="member-row">
        <div class="member-info">
          <strong>👤 ${m.name}</strong>
          <span class="member-email">${m.email}</span>
        </div>
        ${!m.isOwner ? `<button type="button" class="btn-text" onclick="removeWorkspaceMember('${m.id}')" title="Удалить">✕</button>` : ''}
      </div>
    `
    )
    .join('');
}

document.getElementById('add-member-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const ws = getActiveWorkspace();
  if (!ws) return;

  const nameInput = document.getElementById('member-name-input');
  const emailInput = document.getElementById('member-email-input');
  const name = nameInput.value.trim();
  const email = emailInput.value.trim();
  if (!name || !email) return;

  if (!ws.members) ws.members = [];
  ws.members.push({
    id: 'mem_' + Date.now(),
    name,
    email
  });

  nameInput.value = '';
  emailInput.value = '';
  renderMembersModal();
  saveState();
});

window.removeWorkspaceMember = function (memberId) {
  const ws = getActiveWorkspace();
  if (!ws || !ws.members) return;
  ws.members = ws.members.filter((m) => m.id !== memberId);
  saveState();
  renderMembersModal();
};

window.toggleOnlyMyFilter = function () {
  onlyMyTasksFilter = !onlyMyTasksFilter;
  render();
};

// --- ПОВТОРЯЮЩИЕСЯ РИТУАЛЫ ---
function getTodayDateKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function isRitualDueToday(ritual) {
  const now = new Date();
  const dayOfWeek = now.getDay(); // 0 (Вс) .. 6 (Сб)
  const dayOfMonth = now.getDate(); // 1 .. 31

  if (ritual.freq === 'daily') return true;
  if (ritual.freq === 'weekdays') return dayOfWeek >= 1 && dayOfWeek <= 5;
  if (ritual.freq === 'weekly') return Number(ritual.day) === dayOfWeek;
  if (ritual.freq === 'monthly') return Number(ritual.day) === dayOfMonth;
  return false;
}

function processDueRituals() {
  if (!state.rituals || state.rituals.length === 0) return false;
  const todayKey = getTodayDateKey();
  let createdAny = false;

  state.rituals.forEach((ritual) => {
    if (ritual.lastGeneratedDate !== todayKey && isRitualDueToday(ritual)) {
      state.tasks.unshift({
        id: 't_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        workspaceId: ritual.workspaceId,
        projectId: null,
        title: ritual.title,
        context: ritual.context || '',
        note: 'Создано автоматически из регулярного ритуала',
        subtasks: [],
        bucket: 'today',
        isDone: false,
        isRitualInstance: true,
        postponeCount: 0,
        createdAt: Date.now()
      });
      ritual.lastGeneratedDate = todayKey;
      createdAny = true;
    }
  });

  if (createdAny) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }
  return createdAny;
}

const ritualFreqSelect = document.getElementById('ritual-freq');
const ritualDaySelect = document.getElementById('ritual-day');

ritualFreqSelect.addEventListener('change', () => {
  const freq = ritualFreqSelect.value;
  if (freq === 'daily' || freq === 'weekdays') {
    ritualDaySelect.classList.add('hidden');
  } else if (freq === 'weekly') {
    ritualDaySelect.classList.remove('hidden');
    ritualDaySelect.innerHTML = `
      <option value="1">Понедельник</option>
      <option value="2">Вторник</option>
      <option value="3">Среда</option>
      <option value="4">Четверг</option>
      <option value="5">Пятница</option>
      <option value="6">Суббота</option>
      <option value="0">Воскресенье</option>
    `;
  } else if (freq === 'monthly') {
    ritualDaySelect.classList.remove('hidden');
    ritualDaySelect.innerHTML = Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}">${i + 1}-е число</option>`).join('');
  }
});
ritualFreqSelect.dispatchEvent(new Event('change'));

document.getElementById('ritual-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const titleInput = document.getElementById('ritual-title');
  const rawTitle = titleInput.value.trim();
  if (!rawTitle) return;

  const parsed = extractContextFromTitle(rawTitle);
  state.rituals.push({
    id: 'rit_' + Date.now(),
    workspaceId: state.activeWorkspaceId,
    title: parsed.title,
    context: parsed.context,
    freq: ritualFreqSelect.value,
    day: ritualDaySelect.value,
    lastGeneratedDate: ''
  });

  titleInput.value = '';
  processDueRituals();
  saveState();
});

window.deleteRitual = function (ritualId) {
  state.rituals = state.rituals.filter((r) => r.id !== ritualId);
  saveState();
};

// --- ФУНКЦИИ РЕНДЕРА ---
function render() {
  processDueRituals();
  document.documentElement.setAttribute('data-theme', state.theme || 'light');
  btnThemeToggle.textContent = state.theme === 'dark' ? '☀️' : '🌙';

  if (!state.user) {
    authScreen.classList.remove('hidden');
    appContainer.classList.add('hidden');
    return;
  }
  authScreen.classList.add('hidden');
  appContainer.classList.remove('hidden');

  workspaceSelect.innerHTML = state.workspaces
    .map((ws) => `<option value="${ws.id}" ${ws.id === state.activeWorkspaceId ? 'selected' : ''}>${ws.name}</option>`)
    .join('');
  const currentWs = getActiveWorkspace();
  const btnMembers = document.getElementById('btn-ws-members');
  if (currentWs && currentWs.type !== 'personal') {
    btnMembers.classList.remove('hidden');
    document.getElementById('ws-members-count').textContent = getWorkspaceMembers(currentWs).length;
  } else {
    btnMembers.classList.add('hidden');
    onlyMyTasksFilter = false;
  }

  const wsProjects = state.projects.filter((p) => p.workspaceId === state.activeWorkspaceId && !p.isArchived);
  const wsTasks = state.tasks.filter((t) => t.workspaceId === state.activeWorkspaceId && !t.isArchived);

  const quickProjectSelect = document.getElementById('quick-project-select');
  quickProjectSelect.innerHTML =
    `<option value="">Без проекта</option>` +
	wsProjects.map((p) => `<option value="${p.id}">📁 ${p.title}</option>`).join('');

  document.querySelectorAll('.tab-view').forEach((el) => el.classList.add('hidden'));
  document.getElementById(`tab-${currentTab}`).classList.remove('hidden');

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === currentTab);
  });

  const inboxTasks = wsTasks.filter((t) => t.bucket === 'inbox' && !t.isDone);
  const todayTasks = wsTasks.filter((t) => t.bucket === 'today');
  const weekTasks = wsTasks.filter((t) => t.bucket === 'week');
  const laterTasks = wsTasks.filter((t) => t.bucket === 'later');

  document.getElementById('inbox-count').textContent = inboxTasks.length;
  document.getElementById('count-today').textContent = todayTasks.filter((t) => !t.isDone).length;
  document.getElementById('count-week').textContent = weekTasks.filter((t) => !t.isDone).length;
  document.getElementById('count-later').textContent = laterTasks.filter((t) => !t.isDone).length;

  const activeTodayCount = todayTasks.filter((t) => !t.isDone).length;
  document.getElementById('overload-warning').classList.toggle('hidden', activeTodayCount <= 7);

  renderTaskList('inbox-list', inboxTasks, wsProjects);

  document.querySelectorAll('.horizon-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.bucket === currentBucket);
  });

  const doneInWorkspace = wsTasks.filter((t) => t.isDone && t.bucket !== 'inbox');
  const doneBar = document.getElementById('done-actions-bar');
  doneBar.classList.toggle('hidden', doneInWorkspace.length === 0);
  document.getElementById('done-count-label').textContent = `Выполнено: ${doneInWorkspace.length}`;

  let currentHorizonTasks = wsTasks.filter((t) => t.bucket === currentBucket);
  if (activeContextFilter) {
    currentHorizonTasks = currentHorizonTasks.filter((t) => t.context === activeContextFilter);
  }
	if (onlyMyTasksFilter && state.user) {
		currentHorizonTasks = currentHorizonTasks.filter((t) => t.assigneeId === state.user.id);
	}

  renderTaskList('horizon-list', currentHorizonTasks, wsProjects);

  const listView = document.getElementById('projects-list-view');
  const detailView = document.getElementById('project-detail-view');
  const activeProject = wsProjects.find((p) => p.id === selectedProjectId);

  if (activeProject) {
    listView.classList.add('hidden');
    detailView.classList.remove('hidden');

    document.getElementById('detail-project-title').textContent = `📁 ${activeProject.title}`;
    document.getElementById('detail-project-note').value = activeProject.note || '';

    const projectTasks = wsTasks.filter((t) => t.projectId === activeProject.id);
    renderTaskList('detail-project-tasks', projectTasks, wsProjects);
  } else {
    selectedProjectId = null;
    listView.classList.remove('hidden');
    detailView.classList.add('hidden');

    const projectsListEl = document.getElementById('projects-list');
    projectsListEl.innerHTML = wsProjects
      .map((proj) => {
        const hasNextStep = wsTasks.some(
          (t) => t.projectId === proj.id && !t.isDone && (t.bucket === 'today' || t.bucket === 'week')
        );
        const activeCount = wsTasks.filter((t) => t.projectId === proj.id && !t.isDone).length;
        return `
          <div class="project-card ${hasNextStep ? '' : 'stuck'}" onclick="openProjectDetail('${proj.id}')">
            <div class="project-info">
              <div class="project-title">${proj.title}</div>
              <div class="project-status-row">
                ${
                  hasNextStep
                    ? `<span class="status-pill ok">В работе · шагов: ${activeCount}</span>`
                    : `<span class="status-pill warn">Нет следующего шага</span>`
                }
              </div>
            </div>
            <span class="project-chevron">›</span>
          </div>
        `;
      })
      .join('');
  }

  const reviewEl = document.getElementById('review-checklist');
  reviewEl.innerHTML = state.reviewSteps
    .map(
      (step, idx) => `
      <label class="review-item">
        <input type="checkbox" ${step.done ? 'checked' : ''} onchange="toggleReviewStep(${idx})" />
        <span>${step.text}</span>
      </label>
    `
    )
    .join('');
	
		const freqLabels = {
		  daily: 'Каждый день',
		  weekdays: 'По будням (Пн–Пт)',
		  weekly: 'Раз в неделю',
		  monthly: 'Раз в месяц'
		};
		const dayNames = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
		const wsRituals = (state.rituals || []).filter((r) => r.workspaceId === state.activeWorkspaceId);
		const ritualsListEl = document.getElementById('rituals-list');

		if (wsRituals.length === 0) {
		  ritualsListEl.innerHTML = `<div class="section-desc">Регулярных ритуалов пока нет.</div>`;
		} else {
		  ritualsListEl.innerHTML = wsRituals
			.map((r) => {
			  let scheduleText = freqLabels[r.freq] || r.freq;
			  if (r.freq === 'weekly') scheduleText += ` (${dayNames[Number(r.day)]})`;
			  if (r.freq === 'monthly') scheduleText += ` (${r.day}-го числа)`;
			  return `
				<div class="ritual-card">
				  <div>
					<strong>🔁 ${r.title}</strong>
					<div class="task-meta">
					  <span class="ritual-badge">${scheduleText}</span>
					  ${r.context ? `<span class="pill">#${r.context}</span>` : ''}
					</div>
				  </div>
				  <button class="move-btn" onclick="deleteRitual('${r.id}')" title="Удалить ритуал">✕</button>
				</div>
			  `;
			})
			.join('');
		}

  const contextFilterBar = document.getElementById('context-filter-bar');
  const contexts = Array.from(new Set(wsTasks.map((t) => t.context).filter(Boolean)));
  const isSharedWs = currentWs && currentWs.type !== 'personal';

  if (contexts.length === 0 && !isSharedWs) {
    activeContextFilter = '';
    contextFilterBar.classList.add('hidden');
  } else {
    contextFilterBar.classList.remove('hidden');
    const myBtn = isSharedWs
      ? `<button class="context-chip ${onlyMyTasksFilter ? 'active' : ''}" onclick="toggleOnlyMyFilter()">👤 Только мои</button>`
      : '';
    contextFilterBar.innerHTML = `
      <button class="context-chip ${activeContextFilter === '' && !onlyMyTasksFilter ? 'active' : ''}" onclick="setContextFilter(''); onlyMyTasksFilter=false; render();">Все</button>
      ${myBtn}
      ${contexts
        .map(
          (context) => `
          <button class="context-chip ${activeContextFilter === context ? 'active' : ''}" onclick="setContextFilter('${context}')">#${context}</button>
        `
        )
        .join('')}
    `;
  }
}

function renderTaskList(containerId, tasks, projects) {
  const members = getWorkspaceMembers(getActiveWorkspace());
  const container = document.getElementById(containerId);
  if (tasks.length === 0) {
    container.innerHTML = `<li class="section-desc">Список пуст.</li>`;
    return;
  }

  const sortedTasks = [...tasks].sort((a, b) => {
    if (a.isDone !== b.isDone) return a.isDone ? 1 : -1;
    if (!a.isDone && (a.isStarred || false) !== (b.isStarred || false)) {
      return a.isStarred ? -1 : 1;
    }
    return 0;
  });

  container.innerHTML = sortedTasks
    .map((task) => {
      const project = projects.find((p) => p.id === task.projectId);
      const projectBadge = project ? `<span>📁 ${project.title}</span>` : '';
      const assignee = task.assigneeId ? members.find((m) => m.id === task.assigneeId) : null;
      const assigneeBadge = assignee ? `<span class="assignee-badge">👤 ${assignee.name.replace(' (Вы)', '')}</span>` : '';
      const rotCount = task.postponeCount || 0;
      const rotBadge =
        rotCount > 0
          ? `<span class="rot-badge" title="Сколько раз задачу отложили из Сегодня">🔥 Отложена: ${rotCount}</span>`
          : '';
      const contextBadge = task.context ? `<span class="pill">#${task.context}</span>` : '';
      const noteIndicator = task.note ? `<span class="note-indicator">📝</span>` : '';
      const ritualBadge = task.isRitualInstance ? `<span class="ritual-badge" title="Регулярный ритуал">🔁 Ритуал</span>` : '';
      const subtasks = task.subtasks || [];
      const subtaskCount = subtasks.length > 0 ? `<span>☑ ${subtasks.filter((st) => st.done).length}/${subtasks.length}</span>` : '';
      const hasMeta = projectBadge || assigneeBadge || rotBadge || contextBadge || noteIndicator || subtaskCount || ritualBadge;

      return `
        <li class="task-item ${task.isDone ? 'done' : ''} ${task.isStarred && !task.isDone ? 'starred' : ''}">
          <div class="task-left">
            <input type="checkbox" class="task-checkbox" ${task.isDone ? 'checked' : ''} onchange="toggleTaskDone('${task.id}')" />
            <button class="star-btn ${task.isStarred ? 'active' : ''}" onclick="toggleTaskStar('${task.id}')" title="Главная задача дня">
              ${task.isStarred ? '★' : '☆'}
            </button>
            <div>
              <div class="task-title" onclick="openEditTask('${task.id}')" title="Нажмите, чтобы редактировать">${task.title}</div>
              ${hasMeta ? `<div class="task-meta">${assigneeBadge}${projectBadge}${contextBadge}${subtaskCount}${noteIndicator}${ritualBadge}${rotBadge}</div>` : ''}
            </div>
          </div>
          <div class="task-actions">
            <button class="move-btn" onclick="openEditTask('${task.id}')" title="Редактировать">✎</button>
            ${task.bucket !== 'today' ? `<button class="move-btn" onclick="moveTaskBucket('${task.id}', 'today')">Сегодня</button>` : ''}
            ${task.bucket !== 'week' ? `<button class="move-btn" onclick="moveTaskBucket('${task.id}', 'week')">На неделе</button>` : ''}
            ${task.bucket !== 'later' ? `<button class="move-btn" onclick="moveTaskBucket('${task.id}', 'later')">Позже</button>` : ''}
            <button class="move-btn" onclick="deleteTask('${task.id}')" title="Удалить">✕</button>
          </div>
        </li>
      `;
    })
    .join('');
}

// --- ШИЛЬДИК ВЕРСИИ И ПРИНУДИТЕЛЬНОЕ ОБНОВЛЕНИЕ PWA ---
const versionTextEl = document.getElementById('app-version-text');
const authVersionEl = document.getElementById('auth-version-text');
	if (authVersionEl) {
		authVersionEl.textContent = APP_VERSION;
	}
const btnAppVersion = document.getElementById('btn-app-version');

if (versionTextEl) {
  versionTextEl.textContent = APP_VERSION;
}

if (btnAppVersion) {
  btnAppVersion.addEventListener('click', async () => {
    btnAppVersion.textContent = 'Проверяем обновления... ⏳';
    btnAppVersion.disabled = true;

    try {
      // 1. Спрашиваем актуальный app.js с сервера в обход кэша, чтобы сравнить версию
      const res = await fetch(`./app.js?t=${Date.now()}`, { cache: 'no-store' });
      const remoteCode = await res.text();
      const match = remoteCode.match(/const\s+APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
      const remoteVersion = match ? match[1] : null;

      // 2. Обновляем Service Worker, если он зарегистрирован
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) await reg.update();
      }

      if (remoteVersion && remoteVersion !== APP_VERSION) {
        alert(`Найдена новая версия (${remoteVersion})! Сейчас приложение обновится.`);
        // Очищаем кэш файлов (задачи в localStorage при этом остаются в сохранности)
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((key) => caches.delete(key)));
        }
        window.location.reload();
      } else {
        // Даже если версия совпадает, предлагаем принудительно сбросить кэш при необходимости
        if (confirm(`У вас установлена актуальная версия (${APP_VERSION}). Перезагрузить и обновить кэш принудительно?`)) {
          if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.map((key) => caches.delete(key)));
          }
          window.location.reload();
        }
      }
    } catch (err) {
      alert('Не удалось проверить обновления. Проверьте подключение к интернету.');
    } finally {
      btnAppVersion.disabled = false;
      btnAppVersion.innerHTML = `JediFlow <span id="app-version-text">${APP_VERSION}</span> · Проверить обновления ↻`;
    }
  });
}

function setContextFilter(context) {
  activeContextFilter = context;
  render();
}

render();
