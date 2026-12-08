(() => {
  'use strict';

  const STORAGE_KEY = 'studentHubData_v1';
  const STUDY_SECONDS = 25 * 60;
  const BREAK_SECONDS = 5 * 60;
  const RING_CIRCUMFERENCE = 2 * Math.PI * 88; // r = 88 -> ~552.92

  // ---------- Date & Utility Helpers ----------
  function getLocalISODate(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  function parseLocalDate(isoDateStr) {
    if (!isoDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(isoDateStr)) return null;
    const [y, m, d] = isoDateStr.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function getDaysLeft(isoDateStr) {
    const due = parseLocalDate(isoDateStr);
    if (!due) return 0;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((due.getTime() - today.getTime()) / 86400000);
  }

  function formatReadableDate(isoDateStr) {
    const d = parseLocalDate(isoDateStr);
    if (!d) return isoDateStr || '—';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function formatTimestamp(isoString) {
    if (!isoString) return '—';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function generateId(prefix = 'id') {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
    }
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatTimeMMSS(totalSeconds) {
    const clamped = Math.max(0, Math.floor(totalSeconds));
    const mins = Math.floor(clamped / 60);
    const secs = clamped % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  // ---------- Default Starter Data ----------
  function createDemoData() {
    const note1Id = generateId('note');
    const note2Id = generateId('note');
    return {
      activeTab: 'overview',
      attendance: [
        { id: generateId('sub'), name: 'Data Structures & Algorithms', attended: 22, total: 26 },
        { id: generateId('sub'), name: 'Operating Systems', attended: 16, total: 22 },
        { id: generateId('sub'), name: 'Database Management Systems', attended: 13, total: 20 },
        { id: generateId('sub'), name: 'Computer Networks', attended: 18, total: 22 },
      ],
      tasks: [
        {
          id: generateId('task'),
          title: 'DBMS Normalization Assignment #3',
          subject: 'Database Management Systems',
          type: 'Assignment',
          dueDate: getLocalISODate(2),
          completed: false,
        },
        {
          id: generateId('task'),
          title: 'OS Process Scheduling Lab',
          subject: 'Operating Systems',
          type: 'Lab',
          dueDate: getLocalISODate(4),
          completed: false,
        },
        {
          id: generateId('task'),
          title: 'DSA Mid-Semester Exam',
          subject: 'Data Structures & Algorithms',
          type: 'Exam',
          dueDate: getLocalISODate(9),
          completed: false,
        },
        {
          id: generateId('task'),
          title: 'CN Socket Programming Viva',
          subject: 'Computer Networks',
          type: 'Viva',
          dueDate: getLocalISODate(6),
          completed: false,
        },
      ],
      notes: [
        {
          id: note1Id,
          title: 'Graph Traversal & Shortest Paths',
          subject: 'Data Structures & Algorithms',
          body: '- BFS: O(V + E), shortest path in unweighted graphs\n- Dijkstra: O((V + E) log V), non-negative edge weights\n- Bellman-Ford: O(VE), detects negative weight cycles\n- Revise topological sort (Kahn\'s algorithm) before Mid-Sem.',
          updatedAt: new Date().toISOString(),
        },
        {
          id: note2Id,
          title: 'Deadlock Conditions (Coffman)',
          subject: 'Operating Systems',
          body: '1. Mutual Exclusion\n2. Hold and Wait\n3. No Preemption\n4. Circular Wait\n\nBanker\'s Algorithm checks safe sequence before resource allocation.',
          updatedAt: new Date().toISOString(),
        },
      ],
      activeNoteId: note1Id,
      pomodoro: {
        mode: 'study',
        completedSessions: 2,
        soundEnabled: true,
      },
    };
  }

  function createEmptyData() {
    return {
      activeTab: 'overview',
      attendance: [],
      tasks: [],
      notes: [],
      activeNoteId: null,
      pomodoro: {
        mode: 'study',
        completedSessions: 0,
        soundEnabled: true,
      },
    };
  }

  // ---------- Application State ----------
  let state = loadState();
  let taskFilterType = 'all';
  let hideCompletedTasks = false;
  let attendanceFilterStatus = 'all';
  let notesFilterSubject = 'all';

  // Timer runtime state (ephemeral)
  const timerRuntime = {
    remainingSeconds: state.pomodoro.mode === 'break' ? BREAK_SECONDS : STUDY_SECONDS,
    totalSeconds: state.pomodoro.mode === 'break' ? BREAK_SECONDS : STUDY_SECONDS,
    running: false,
    targetEndMs: null,
    intervalId: null,
  };

  let noteSaveDebounce = null;
  let audioCtx = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null) {
        const demo = createDemoData();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(demo));
        return demo;
      }
      const parsed = JSON.parse(raw);
      return normalizeState(parsed);
    } catch (err) {
      console.warn('Could not load saved state, falling back to demo data:', err);
      return createDemoData();
    }
  }

  function normalizeState(raw) {
    const validTabs = new Set(['overview', 'attendance', 'tasks', 'focus']);
    const validTypes = new Set(['Exam', 'Assignment', 'Lab', 'Viva']);

    const attendance = Array.isArray(raw?.attendance)
      ? raw.attendance
          .filter((s) => s && typeof s.name === 'string')
          .map((s) => {
            const total = Math.max(0, Math.floor(Number(s.total) || 0));
            const attended = Math.min(total, Math.max(0, Math.floor(Number(s.attended) || 0)));
            return {
              id: typeof s.id === 'string' && s.id ? s.id : generateId('sub'),
              name: s.name.trim().slice(0, 60) || 'Untitled Subject',
              attended,
              total,
            };
          })
      : [];

    const tasks = Array.isArray(raw?.tasks)
      ? raw.tasks
          .filter((t) => t && typeof t.title === 'string')
          .map((t) => ({
            id: typeof t.id === 'string' && t.id ? t.id : generateId('task'),
            title: t.title.trim().slice(0, 80) || 'Untitled Task',
            subject: typeof t.subject === 'string' && t.subject.trim() ? t.subject.trim().slice(0, 50) : 'General',
            type: validTypes.has(t.type) ? t.type : 'Assignment',
            dueDate: /^\d{4}-\d{2}-\d{2}$/.test(t.dueDate) ? t.dueDate : getLocalISODate(1),
            completed: Boolean(t.completed),
          }))
      : [];

    const notes = Array.isArray(raw?.notes)
      ? raw.notes
          .filter((n) => n && typeof n.title === 'string')
          .map((n) => ({
            id: typeof n.id === 'string' && n.id ? n.id : generateId('note'),
            title: n.title.slice(0, 100),
            subject: typeof n.subject === 'string' ? n.subject.slice(0, 50) : 'General',
            body: typeof n.body === 'string' ? n.body : '',
            updatedAt: typeof n.updatedAt === 'string' ? n.updatedAt : new Date().toISOString(),
          }))
      : [];

    const activeNoteId =
      notes.some((n) => n.id === raw?.activeNoteId) ? raw.activeNoteId : notes[0]?.id || null;

    const pomodoro = {
      mode: raw?.pomodoro?.mode === 'break' ? 'break' : 'study',
      completedSessions: Math.max(0, Math.floor(Number(raw?.pomodoro?.completedSessions) || 0)),
      soundEnabled: raw?.pomodoro?.soundEnabled !== false,
    };

    return {
      activeTab: validTabs.has(raw?.activeTab) ? raw.activeTab : 'overview',
      attendance,
      tasks,
      notes,
      activeNoteId,
      pomodoro,
    };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.error('Failed to save to localStorage:', err);
      showToast('Unable to save changes to localStorage.', 'error');
    }
  }

  // ---------- Toast Notifications ----------
  function showToast(message, variant = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const palette = {
      info: 'bg-surface-800 border-slate-700 text-slate-100',
      success: 'bg-emerald-950/90 border-emerald-500/40 text-emerald-100',
      warning: 'bg-amber-950/90 border-amber-500/40 text-amber-100',
      error: 'bg-rose-950/90 border-rose-500/40 text-rose-100',
    };

    const toast = document.createElement('div');
    toast.className = `toast-enter pointer-events-auto max-w-sm px-4 py-3 rounded-xl border shadow-2xl backdrop-blur-md text-xs sm:text-sm font-medium flex items-center gap-2.5 ${palette[variant] || palette.info}`;
    toast.textContent = message;

    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(6px)';
      toast.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, 3200);
  }

  // ---------- Custom Non-Blocking Confirm Dialog ----------
  function showConfirmDialog({ title, message, confirmLabel = 'Confirm', danger = false }) {
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className =
        'fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm';

      const btnClass = danger
        ? 'bg-rose-600 hover:bg-rose-500 text-white'
        : 'bg-indigo-600 hover:bg-indigo-500 text-white';

      overlay.innerHTML = `
        <div class="glass-card w-full max-w-sm rounded-2xl p-5 sm:p-6 border border-slate-700/80 shadow-2xl">
          <h4 class="text-base font-semibold text-white">${escapeHtml(title)}</h4>
          <p class="text-xs sm:text-sm text-slate-300 mt-2 leading-relaxed">${escapeHtml(message)}</p>
          <div class="flex items-center justify-end gap-2.5 mt-5">
            <button type="button" data-dialog="cancel" class="px-3.5 py-2 rounded-xl text-xs font-medium bg-surface-800 hover:bg-surface-700 text-slate-200 border border-slate-700 transition-colors">
              Cancel
            </button>
            <button type="button" data-dialog="confirm" class="px-3.5 py-2 rounded-xl text-xs font-semibold ${btnClass} transition-colors">
              ${escapeHtml(confirmLabel)}
            </button>
          </div>
        </div>
      `;

      const cleanup = (result) => {
        overlay.remove();
        resolve(result);
      };

      overlay.addEventListener('click', (e) => {
        if (e.target === overlay || e.target.closest('[data-dialog="cancel"]')) {
          cleanup(false);
        } else if (e.target.closest('[data-dialog="confirm"]')) {
          cleanup(true);
        }
      });

      document.body.appendChild(overlay);
    });
  }

  // ---------- 75% Attendance Math ----------
  function analyzeAttendance(attended, total) {
    if (total <= 0) {
      return {
        pct: 0,
        status: 'warning',
        label: 'No Classes',
        actionText: 'Log your first class using +1 Present or +1 Absent.',
        canBunk: 0,
        needAttend: 0,
      };
    }

    const pct = (attended / total) * 100;
    const isSafe = 4 * attended >= 3 * total;

    let status = 'danger';
    let label = 'Danger';
    if (isSafe) {
      status = 'safe';
      label = 'Safe';
    } else if (pct >= 70) {
      status = 'warning';
      label = 'Warning';
    }

    if (isSafe) {
      const canBunk = Math.floor((4 * attended - 3 * total) / 3);
      return {
        pct,
        status,
        label,
        canBunk,
        needAttend: 0,
        actionText: `You can safely bunk ${canBunk} ${canBunk === 1 ? 'class' : 'classes'}`,
      };
    }

    const needAttend = 3 * total - 4 * attended;
    return {
      pct,
      status,
      label,
      canBunk: 0,
      needAttend,
      actionText: `You need to attend ${needAttend} consecutive ${needAttend === 1 ? 'class' : 'classes'} to reach 75%`,
    };
  }

  function getStatusStyles(status) {
    if (status === 'safe') {
      return {
        badge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
        bar: 'bg-emerald-500',
        text: 'text-emerald-400',
        callout: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300',
      };
    }
    if (status === 'warning') {
      return {
        badge: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
        bar: 'bg-amber-500',
        text: 'text-amber-400',
        callout: 'bg-amber-500/10 border-amber-500/20 text-amber-300',
      };
    }
    return {
      badge: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
      bar: 'bg-rose-500',
      text: 'text-rose-400',
      callout: 'bg-rose-500/10 border-rose-500/20 text-rose-300',
    };
  }

  // ---------- Navigation & Layout ----------
  const TAB_META = {
    overview: {
      title: 'Dashboard Overview',
      subtitle: 'Track your 75% attendance target, deadlines, and deep-work sessions in one place.',
    },
    attendance: {
      title: '75% Attendance Tracker',
      subtitle: 'Smart Bunk Meter: see exact safe bunks or consecutive classes required to hit 75%.',
    },
    tasks: {
      title: 'Exam & Assignment Tracker',
      subtitle: 'Sorted automatically by nearest deadline with live Days Left countdown badges.',
    },
    focus: {
      title: 'Focus Timer & Quick Notes',
      subtitle: '25/5 Pomodoro focus cycles, auto-saved subject notes, and JSON data backup.',
    },
  };

  function switchTab(tabId) {
    if (!TAB_META[tabId]) return;
    state.activeTab = tabId;
    saveState();

    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.id !== `tab-${tabId}`);
    });

    document.querySelectorAll('.nav-btn, .mobile-nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabId);
    });

    document.getElementById('pageTitle').textContent = TAB_META[tabId].title;
    document.getElementById('pageSubtitle').textContent = TAB_META[tabId].subtitle;

    closeMobileSidebar();
  }

  function openMobileSidebar() {
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebarBackdrop');
    sidebar.classList.remove('-translate-x-full');
    backdrop.classList.remove('hidden');
  }

  function closeMobileSidebar() {
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebarBackdrop');
    sidebar.classList.add('-translate-x-full');
    backdrop.classList.add('hidden');
  }

  // ---------- Subject Autocomplete Datalist ----------
  function renderSubjectSuggestions() {
    const datalist = document.getElementById('subjectSuggestions');
    if (!datalist) return;
    const names = new Set();
    state.attendance.forEach((s) => names.add(s.name));
    state.tasks.forEach((t) => names.add(t.subject));
    state.notes.forEach((n) => {
      if (n.subject && n.subject.trim()) names.add(n.subject.trim());
    });

    datalist.innerHTML = Array.from(names)
      .sort((a, b) => a.localeCompare(b))
      .map((name) => `<option value="${escapeHtml(name)}"></option>`)
      .join('');
  }

  // ---------- Render: Overview Tab & Badges ----------
  function renderOverviewAndBadges() {
    const totalAttended = state.attendance.reduce((sum, s) => sum + s.attended, 0);
    const totalClasses = state.attendance.reduce((sum, s) => sum + s.total, 0);
    const overall = analyzeAttendance(totalAttended, totalClasses);
    const overallStyles = getStatusStyles(overall.status);

    const below75Count = state.attendance.filter((s) => s.total > 0 && 4 * s.attended < 3 * s.total).length;

    const pendingTasks = getSortedTasks().filter((t) => !t.completed);

    // Sidebar badges
    const navAttBadge = document.getElementById('navAttendanceBadge');
    navAttBadge.textContent = totalClasses > 0 ? `${overall.pct.toFixed(0)}%` : '—';
    navAttBadge.className = `text-[11px] font-mono px-2 py-0.5 rounded-full border ${
      totalClasses > 0 ? overallStyles.badge : 'bg-surface-800 text-slate-400 border-slate-700'
    }`;

    document.getElementById('navTasksBadge').textContent = String(pendingTasks.length);

    // KPI Cards
    const kpiPctEl = document.getElementById('kpiAttendancePct');
    const kpiStatusEl = document.getElementById('kpiAttendanceStatus');
    const kpiDetailEl = document.getElementById('kpiAttendanceDetail');

    kpiPctEl.textContent = totalClasses > 0 ? `${overall.pct.toFixed(1)}%` : '—';
    kpiStatusEl.textContent = totalClasses > 0 ? overall.label : 'Empty';
    kpiStatusEl.className = `text-xs font-medium px-2 py-0.5 rounded-full border ${
      totalClasses > 0 ? overallStyles.badge : 'bg-surface-800 text-slate-400 border-slate-700'
    }`;
    kpiDetailEl.textContent =
      state.attendance.length > 0
        ? `${totalAttended}/${totalClasses} classes across ${state.attendance.length} ${state.attendance.length === 1 ? 'subject' : 'subjects'}`
        : 'Add subjects in Bunk Meter';

    document.getElementById('kpiAtRiskCount').textContent = String(below75Count);
    document.getElementById('kpiAtRiskDetail').textContent =
      below75Count === 0
        ? state.attendance.length > 0
          ? 'All tracked subjects >= 75%'
          : 'No subjects tracked yet'
        : `${below75Count} ${below75Count === 1 ? 'subject needs' : 'subjects need'} recovery`;

    document.getElementById('kpiPendingTasks').textContent = String(pendingTasks.length);
    if (pendingTasks.length > 0) {
      const nearest = pendingTasks[0];
      const badge = getDaysLeftBadge(nearest);
      document.getElementById('kpiNextDeadline').textContent = `Next: ${nearest.title} (${badge.text})`;
    } else {
      document.getElementById('kpiNextDeadline').textContent = 'All caught up!';
    }

    document.getElementById('kpiSessionsCount').textContent = String(state.pomodoro.completedSessions);
    document.getElementById('kpiNotesCount').textContent = `${state.notes.length} quick ${state.notes.length === 1 ? 'note' : 'notes'} saved`;

    // Overview Attendance Snapshot
    const ovAttList = document.getElementById('overviewAttendanceList');
    if (state.attendance.length === 0) {
      ovAttList.innerHTML = `
        <div class="text-center py-8 text-xs text-slate-400 border border-dashed border-slate-800 rounded-xl">
          No subjects added yet. Open <strong class="text-slate-200">Bunk Meter</strong> to add your classes.
        </div>`;
    } else {
      ovAttList.innerHTML = state.attendance
        .slice(0, 4)
        .map((sub) => {
          const info = analyzeAttendance(sub.attended, sub.total);
          const st = getStatusStyles(info.status);
          return `
            <div class="p-3 rounded-xl bg-surface-950/80 border border-slate-800/80">
              <div class="flex items-center justify-between gap-2 mb-1.5">
                <span class="text-sm font-medium text-slate-100 truncate">${escapeHtml(sub.name)}</span>
                <span class="text-xs font-mono font-semibold px-2 py-0.5 rounded-full border ${st.badge}">
                  ${sub.total > 0 ? `${info.pct.toFixed(1)}%` : '0%'}
                </span>
              </div>
              <div class="w-full h-1.5 rounded-full bg-surface-800 overflow-hidden mb-1.5">
                <div class="h-full rounded-full ${st.bar}" style="width: ${Math.min(100, info.pct).toFixed(1)}%"></div>
              </div>
              <p class="text-[11px] text-slate-400">${escapeHtml(info.actionText)}</p>
            </div>`;
        })
        .join('');
    }

    // Overview Tasks Snapshot
    const ovTaskList = document.getElementById('overviewTasksList');
    if (pendingTasks.length === 0) {
      ovTaskList.innerHTML = `
        <div class="text-center py-8 text-xs text-slate-400 border border-dashed border-slate-800 rounded-xl">
          No pending deadlines. Add exams or assignments in <strong class="text-slate-200">Exams &amp; Tasks</strong>.
        </div>`;
    } else {
      ovTaskList.innerHTML = pendingTasks
        .slice(0, 4)
        .map((task) => {
          const badge = getDaysLeftBadge(task);
          return `
            <div class="p-3 rounded-xl bg-surface-950/80 border border-slate-800/80 flex items-center justify-between gap-3">
              <div class="min-w-0">
                <p class="text-sm font-medium text-slate-100 truncate">${escapeHtml(task.title)}</p>
                <p class="text-xs text-slate-400 truncate">${escapeHtml(task.subject)} &bull; ${escapeHtml(task.type)}</p>
              </div>
              <span class="shrink-0 text-[11px] font-semibold px-2.5 py-1 rounded-full border ${badge.classes}">
                ${escapeHtml(badge.text)}
              </span>
            </div>`;
        })
        .join('');
    }
  }

  // ---------- Render: Attendance ("Bunk Meter") ----------
  function renderAttendance() {
    const totalAttended = state.attendance.reduce((sum, s) => sum + s.attended, 0);
    const totalClasses = state.attendance.reduce((sum, s) => sum + s.total, 0);
    const overall = analyzeAttendance(totalAttended, totalClasses);
    const overallStyles = getStatusStyles(overall.status);

    let safeCount = 0;
    let warnCount = 0;
    let dangerCount = 0;

    state.attendance.forEach((s) => {
      const info = analyzeAttendance(s.attended, s.total);
      if (info.status === 'safe') safeCount += 1;
      else if (info.status === 'warning') warnCount += 1;
      else dangerCount += 1;
    });

    document.getElementById('safeCountBadge').textContent = String(safeCount);
    document.getElementById('warnCountBadge').textContent = String(warnCount);
    document.getElementById('dangerCountBadge').textContent = String(dangerCount);

    document.getElementById('overallAttendancePct').textContent =
      totalClasses > 0 ? `${overall.pct.toFixed(1)}%` : '0.0%';
    document.getElementById('overallClassesFraction').textContent = `${totalAttended} / ${totalClasses} classes`;

    const insightPill = document.getElementById('overallInsightPill');
    insightPill.textContent = totalClasses > 0 ? overall.actionText : 'Add subjects to begin';
    insightPill.className = `text-xs font-medium px-3 py-1 rounded-full border ${
      totalClasses > 0 ? overallStyles.badge : 'bg-surface-800 text-slate-400 border-slate-700'
    }`;

    const bar = document.getElementById('overallAttendanceBar');
    bar.style.width = `${Math.min(100, overall.pct).toFixed(1)}%`;
    bar.className = `h-full rounded-full transition-all duration-500 ${overallStyles.bar}`;

    const grid = document.getElementById('attendanceGrid');
    const filtered = state.attendance.filter((s) => {
      if (attendanceFilterStatus === 'all') return true;
      return analyzeAttendance(s.attended, s.total).status === attendanceFilterStatus;
    });

    if (filtered.length === 0) {
      grid.innerHTML = `
        <div class="md:col-span-2 xl:col-span-3 glass-card rounded-2xl p-10 text-center">
          <p class="text-sm font-medium text-slate-300">
            ${state.attendance.length === 0 ? 'No subjects added yet' : 'No subjects match this status filter'}
          </p>
          <p class="text-xs text-slate-500 mt-1">
            ${state.attendance.length === 0 ? 'Use the Add Subject form to start tracking your 75% attendance.' : 'Try switching the filter dropdown to All Subjects.'}
          </p>
        </div>`;
      return;
    }

    grid.innerHTML = filtered
      .map((sub) => {
        const info = analyzeAttendance(sub.attended, sub.total);
        const st = getStatusStyles(info.status);
        const pctDisplay = sub.total > 0 ? `${info.pct.toFixed(1)}%` : '0.0%';

        return `
          <article class="glass-card rounded-2xl p-5 flex flex-col justify-between gap-4 border border-slate-800/80 hover:border-slate-700/80 transition-colors" data-subject-id="${escapeHtml(sub.id)}">
            <div>
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <h4 class="font-semibold text-base text-white truncate" title="${escapeHtml(sub.name)}">${escapeHtml(sub.name)}</h4>
                  <p class="text-xs font-mono text-slate-400 mt-0.5">${sub.attended} / ${sub.total} classes attended</p>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <span class="text-xs font-semibold px-2.5 py-0.5 rounded-full border ${st.badge}">
                    ${escapeHtml(info.label)}
                  </span>
                  <button
                    type="button"
                    data-action="delete-subject"
                    data-id="${escapeHtml(sub.id)}"
                    title="Delete subject"
                    class="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                  >
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  </button>
                </div>
              </div>

              <!-- Percentage & Progress Bar -->
              <div class="mt-4">
                <div class="flex items-baseline justify-between mb-1.5">
                  <span class="text-3xl font-bold font-mono ${st.text}">${pctDisplay}</span>
                  <span class="text-[11px] font-mono text-slate-500">Target: 75%</span>
                </div>
                <div class="relative w-full h-2.5 rounded-full bg-surface-950 overflow-hidden">
                  <div class="h-full rounded-full ${st.bar} transition-all duration-300" style="width: ${Math.min(100, info.pct).toFixed(1)}%"></div>
                  <div class="absolute top-0 bottom-0 left-3/4 w-0.5 bg-white/50"></div>
                </div>
              </div>

              <!-- Actionable Bunk Math Callout -->
              <div class="mt-3.5 px-3 py-2.5 rounded-xl border text-xs font-medium ${st.callout}">
                ${escapeHtml(info.actionText)}
              </div>
            </div>

            <!-- Quick +1 Present / +1 Absent Buttons -->
            <div class="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                data-action="mark-present"
                data-id="${escapeHtml(sub.id)}"
                class="py-2 px-3 rounded-xl text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 active:scale-[0.98] transition-all"
              >
                +1 Present
              </button>
              <button
                type="button"
                data-action="mark-absent"
                data-id="${escapeHtml(sub.id)}"
                class="py-2 px-3 rounded-xl text-xs font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 active:scale-[0.98] transition-all"
              >
                +1 Absent
              </button>
            </div>
          </article>`;
      })
      .join('');
  }

  // ---------- Render: Exam & Assignment Tracker ----------
  function getSortedTasks() {
    return [...state.tasks].sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;
      return a.dueDate.localeCompare(b.dueDate);
    });
  }

  function getDaysLeftBadge(task) {
    if (task.completed) {
      return {
        text: 'Completed',
        classes: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
      };
    }

    const diff = getDaysLeft(task.dueDate);
    if (diff < 0) {
      const overdue = Math.abs(diff);
      return {
        text: `Overdue ${overdue}d`,
        classes: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
      };
    }
    if (diff === 0) {
      return {
        text: 'Due Today',
        classes: 'bg-rose-500/20 text-rose-200 border-rose-500/40',
      };
    }
    if (diff === 1) {
      return {
        text: '1 day left',
        classes: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
      };
    }
    if (diff <= 3) {
      return {
        text: `${diff} days left`,
        classes: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      };
    }
    return {
      text: `${diff} days left`,
      classes: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    };
  }

  function getTaskTypeBadgeClasses(type) {
    switch (type) {
      case 'Exam':
        return 'bg-purple-500/15 text-purple-300 border-purple-500/30';
      case 'Lab':
        return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30';
      case 'Viva':
        return 'bg-pink-500/15 text-pink-300 border-pink-500/30';
      default:
        return 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30';
    }
  }

  function renderTasks() {
    const sorted = getSortedTasks();
    const pendingCount = sorted.filter((t) => !t.completed).length;
    const completedCount = sorted.length - pendingCount;

    document.getElementById('tasksSummaryText').textContent =
      `${pendingCount} pending · ${completedCount} completed`;

    const visible = sorted.filter((t) => {
      if (taskFilterType !== 'all' && t.type !== taskFilterType) return false;
      if (hideCompletedTasks && t.completed) return false;
      return true;
    });

    const listEl = document.getElementById('tasksList');
    if (visible.length === 0) {
      listEl.innerHTML = `
        <div class="glass-card rounded-2xl p-10 text-center">
          <p class="text-sm font-medium text-slate-300">No tasks to display</p>
          <p class="text-xs text-slate-500 mt-1">
            ${state.tasks.length === 0 ? 'Add an upcoming exam, assignment, lab, or viva above.' : 'Try adjusting the type filter or completed toggle.'}
          </p>
        </div>`;
      return;
    }

    listEl.innerHTML = visible
      .map((task) => {
        const daysBadge = getDaysLeftBadge(task);
        const typeClasses = getTaskTypeBadgeClasses(task.type);

        return `
          <div class="glass-card rounded-2xl p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-slate-800/80 ${
            task.completed ? 'opacity-65' : ''
          }">
            <div class="flex items-start sm:items-center gap-3.5 min-w-0">
              <input
                type="checkbox"
                data-action="toggle-task"
                data-id="${escapeHtml(task.id)}"
                ${task.completed ? 'checked' : ''}
                aria-label="Mark ${escapeHtml(task.title)} as complete"
                class="mt-1 sm:mt-0 w-4 h-4 rounded border-slate-600 bg-surface-950 text-indigo-500 focus:ring-indigo-500 cursor-pointer shrink-0"
              />
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <h4 class="text-sm sm:text-base font-semibold text-white truncate ${
                    task.completed ? 'line-through text-slate-400' : ''
                  }">${escapeHtml(task.title)}</h4>
                  <span class="text-[11px] font-medium px-2 py-0.5 rounded-md border ${typeClasses}">
                    ${escapeHtml(task.type)}
                  </span>
                </div>
                <p class="text-xs text-slate-400 mt-0.5">
                  <span class="text-slate-300 font-medium">${escapeHtml(task.subject)}</span>
                  &bull; Due ${escapeHtml(formatReadableDate(task.dueDate))}
                </p>
              </div>
            </div>

            <div class="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 pl-7 sm:pl-0">
              <span class="text-xs font-semibold px-3 py-1 rounded-full border ${daysBadge.classes}">
                ${escapeHtml(daysBadge.text)}
              </span>
              <button
                type="button"
                data-action="delete-task"
                data-id="${escapeHtml(task.id)}"
                title="Delete task"
                class="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
              </button>
            </div>
          </div>`;
      })
      .join('');
  }

  // ---------- Pomodoro Timer & Web Audio Chime ----------
  function playCompletionChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtx) audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }

      const now = audioCtx.currentTime;
      const notes = [523.25, 659.25, 783.99]; // C5, E5, G5 gentle triad
      notes.forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.14);

        gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.14 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.55);

        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.6);
      });
    } catch (err) {
      console.warn('Web Audio chime unavailable:', err);
    }
  }

  function renderTimer() {
    const formatted = formatTimeMMSS(timerRuntime.remainingSeconds);
    const isStudy = state.pomodoro.mode === 'study';

    document.getElementById('timerDisplay').textContent = formatted;
    document.getElementById('navTimerBadge').textContent = formatted;
    document.getElementById('pomodoroSessionCount').textContent = String(state.pomodoro.completedSessions);

    const mobilePill = document.getElementById('mobileTimerPill');
    mobilePill.textContent = formatted;
    mobilePill.classList.toggle('hidden', !timerRuntime.running);

    document.getElementById('timerModeLabel').textContent = isStudy ? 'Focus Session' : 'Short Break';
    document.getElementById('timerModeLabel').className = `text-[11px] font-semibold uppercase tracking-widest mb-1 ${
      isStudy ? 'text-indigo-400' : 'text-emerald-400'
    }`;

    document.getElementById('timerStatusLabel').textContent = timerRuntime.running
      ? isStudy
        ? 'Focusing...'
        : 'Resting...'
      : timerRuntime.remainingSeconds === timerRuntime.totalSeconds
        ? 'Ready'
        : 'Paused';

    const ring = document.getElementById('timerProgressRing');
    const fraction =
      timerRuntime.totalSeconds > 0
        ? timerRuntime.remainingSeconds / timerRuntime.totalSeconds
        : 1;
    const offset = RING_CIRCUMFERENCE * (1 - fraction);
    ring.style.strokeDasharray = String(RING_CIRCUMFERENCE);
    ring.style.strokeDashoffset = String(offset);
    ring.setAttribute('stroke', isStudy ? '#6366f1' : '#10b981');

    // Mode toggle button styles
    const studyBtn = document.getElementById('modeStudyBtn');
    const breakBtn = document.getElementById('modeBreakBtn');
    if (isStudy) {
      studyBtn.className = 'px-4 py-1.5 rounded-lg text-xs font-semibold transition-all bg-indigo-600 text-white shadow';
      breakBtn.className = 'px-4 py-1.5 rounded-lg text-xs font-semibold transition-all text-slate-400 hover:text-white';
    } else {
      breakBtn.className = 'px-4 py-1.5 rounded-lg text-xs font-semibold transition-all bg-emerald-600 text-white shadow';
      studyBtn.className = 'px-4 py-1.5 rounded-lg text-xs font-semibold transition-all text-slate-400 hover:text-white';
    }

    document.getElementById('timerStartBtn').disabled = timerRuntime.running;
    document.getElementById('timerStartBtn').classList.toggle('opacity-50', timerRuntime.running);
    document.getElementById('timerPauseBtn').disabled = !timerRuntime.running;
    document.getElementById('timerSoundToggle').checked = state.pomodoro.soundEnabled;

    if (timerRuntime.running) {
      document.title = `${formatted} • ${isStudy ? 'Focus' : 'Break'} | Student Hub`;
    } else {
      document.title = 'Student Hub by Asmit — Exam Tracker, Attendance & Study Planner';
    }
  }

  function setTimerMode(mode, autoReset = true) {
    stopTimerInterval();
    state.pomodoro.mode = mode === 'break' ? 'break' : 'study';
    saveState();
    if (autoReset) {
      const secs = state.pomodoro.mode === 'break' ? BREAK_SECONDS : STUDY_SECONDS;
      timerRuntime.totalSeconds = secs;
      timerRuntime.remainingSeconds = secs;
    }
    renderTimer();
  }

  function stopTimerInterval() {
    if (timerRuntime.intervalId !== null) {
      clearInterval(timerRuntime.intervalId);
      timerRuntime.intervalId = null;
    }
    timerRuntime.running = false;
    timerRuntime.targetEndMs = null;
  }

  function startTimer() {
    if (timerRuntime.running) return;
    if (timerRuntime.remainingSeconds <= 0) {
      timerRuntime.remainingSeconds = timerRuntime.totalSeconds;
    }
    timerRuntime.running = true;
    timerRuntime.targetEndMs = Date.now() + timerRuntime.remainingSeconds * 1000;

    timerRuntime.intervalId = setInterval(() => {
      const diffSec = Math.ceil((timerRuntime.targetEndMs - Date.now()) / 1000);
      if (diffSec <= 0) {
        handleTimerComplete();
      } else if (diffSec !== timerRuntime.remainingSeconds) {
        timerRuntime.remainingSeconds = diffSec;
        renderTimer();
      }
    }, 250);

    renderTimer();
  }

  function pauseTimer() {
    if (!timerRuntime.running) return;
    const remaining = Math.max(0, Math.ceil((timerRuntime.targetEndMs - Date.now()) / 1000));
    stopTimerInterval();
    timerRuntime.remainingSeconds = remaining;
    renderTimer();
  }

  function resetTimer() {
    stopTimerInterval();
    const secs = state.pomodoro.mode === 'break' ? BREAK_SECONDS : STUDY_SECONDS;
    timerRuntime.totalSeconds = secs;
    timerRuntime.remainingSeconds = secs;
    renderTimer();
  }

  function handleTimerComplete() {
    const finishedMode = state.pomodoro.mode;
    stopTimerInterval();
    timerRuntime.remainingSeconds = 0;

    if (state.pomodoro.soundEnabled) {
      playCompletionChime();
    }

    if (finishedMode === 'study') {
      state.pomodoro.completedSessions += 1;
      state.pomodoro.mode = 'break';
      timerRuntime.totalSeconds = BREAK_SECONDS;
      timerRuntime.remainingSeconds = BREAK_SECONDS;
      saveState();
      showToast('Study session complete! Switched to 5m Break.', 'success');
    } else {
      state.pomodoro.mode = 'study';
      timerRuntime.totalSeconds = STUDY_SECONDS;
      timerRuntime.remainingSeconds = STUDY_SECONDS;
      saveState();
      showToast('Break finished! Ready for a 25m Study session.', 'info');
    }

    renderTimer();
    renderOverviewAndBadges();
  }

  // ---------- Quick Notes ----------
  function renderNotes() {
    const filterSelect = document.getElementById('notesSubjectFilter');
    const uniqueSubjects = Array.from(
      new Set(
        state.notes
          .map((n) => (n.subject || 'General').trim())
          .filter(Boolean)
      )
    ).sort((a, b) => a.localeCompare(b));

    if (notesFilterSubject !== 'all' && !uniqueSubjects.includes(notesFilterSubject)) {
      notesFilterSubject = 'all';
    }

    filterSelect.innerHTML =
      `<option value="all">All Subjects (${state.notes.length})</option>` +
      uniqueSubjects
        .map((sub) => `<option value="${escapeHtml(sub)}">${escapeHtml(sub)}</option>`)
        .join('');
    filterSelect.value = notesFilterSubject;

    const filteredNotes = state.notes.filter((n) => {
      if (notesFilterSubject === 'all') return true;
      return (n.subject || 'General').trim() === notesFilterSubject;
    });

    if (filteredNotes.length > 0 && !filteredNotes.some((n) => n.id === state.activeNoteId)) {
      state.activeNoteId = filteredNotes[0].id;
    }

    const bar = document.getElementById('notesListBar');
    if (filteredNotes.length === 0) {
      bar.innerHTML = `<span class="text-xs text-slate-500">No notes yet</span>`;
    } else {
      bar.innerHTML = filteredNotes
        .map((note) => {
          const isActive = note.id === state.activeNoteId;
          const label = note.title.trim() || 'Untitled Note';
          const tag = note.subject.trim() || 'General';
          return `
            <button
              type="button"
              data-action="select-note"
              data-id="${escapeHtml(note.id)}"
              class="note-pill ${isActive ? 'active' : ''}"
            >
              <span class="text-indigo-300/90 mr-1">[${escapeHtml(tag)}]</span>${escapeHtml(label.slice(0, 22))}${label.length > 22 ? '…' : ''}
            </button>`;
        })
        .join('');
    }

    const activeNote = state.notes.find((n) => n.id === state.activeNoteId) || null;
    const titleInput = document.getElementById('noteTitleInput');
    const subjectInput = document.getElementById('noteSubjectInput');
    const bodyInput = document.getElementById('noteBodyInput');
    const deleteBtn = document.getElementById('deleteNoteBtn');
    const updatedEl = document.getElementById('noteUpdatedAt');
    const charEl = document.getElementById('noteCharCount');

    if (!activeNote) {
      titleInput.value = '';
      subjectInput.value = '';
      bodyInput.value = '';
      titleInput.disabled = true;
      subjectInput.disabled = true;
      bodyInput.disabled = true;
      deleteBtn.disabled = true;
      updatedEl.textContent = 'Click "+ New Note" to start writing';
      charEl.textContent = '0 chars';
      return;
    }

    titleInput.disabled = false;
    subjectInput.disabled = false;
    bodyInput.disabled = false;
    deleteBtn.disabled = false;

    if (document.activeElement !== titleInput) titleInput.value = activeNote.title;
    if (document.activeElement !== subjectInput) subjectInput.value = activeNote.subject;
    if (document.activeElement !== bodyInput) bodyInput.value = activeNote.body;

    updatedEl.textContent = `Last updated: ${formatTimestamp(activeNote.updatedAt)}`;
    charEl.textContent = `${activeNote.body.length} chars`;
  }

  function createNewNote() {
    const newNote = {
      id: generateId('note'),
      title: 'Untitled Note',
      subject: notesFilterSubject !== 'all' ? notesFilterSubject : state.attendance[0]?.name || 'General',
      body: '',
      updatedAt: new Date().toISOString(),
    };
    state.notes.unshift(newNote);
    state.activeNoteId = newNote.id;
    saveState();
    renderNotes();
    renderOverviewAndBadges();
    renderSubjectSuggestions();

    const titleInput = document.getElementById('noteTitleInput');
    titleInput.focus();
    titleInput.select();
  }

  function handleNoteInput() {
    const activeNote = state.notes.find((n) => n.id === state.activeNoteId);
    if (!activeNote) return;

    const statusBadge = document.getElementById('noteSaveStatus');
    statusBadge.textContent = 'Saving...';
    statusBadge.className = 'text-xs text-amber-300 font-medium px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-500/20';

    activeNote.title = document.getElementById('noteTitleInput').value;
    activeNote.subject = document.getElementById('noteSubjectInput').value;
    activeNote.body = document.getElementById('noteBodyInput').value;
    activeNote.updatedAt = new Date().toISOString();

    document.getElementById('noteCharCount').textContent = `${activeNote.body.length} chars`;
    document.getElementById('noteUpdatedAt').textContent = `Last updated: ${formatTimestamp(activeNote.updatedAt)}`;

    clearTimeout(noteSaveDebounce);
    noteSaveDebounce = setTimeout(() => {
      saveState();
      renderNotes();
      renderSubjectSuggestions();
      renderOverviewAndBadges();
      statusBadge.textContent = 'Saved';
      statusBadge.className = 'text-xs text-emerald-400 font-medium px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20';
    }, 220);
  }

  // ---------- JSON Backup Export & Import ----------
  function exportJsonBackup() {
    const payload = {
      app: 'Student Hub',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: {
        attendance: state.attendance,
        tasks: state.tasks,
        notes: state.notes,
        activeNoteId: state.activeNoteId,
        pomodoro: state.pomodoro,
      },
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `student-hub-backup-${getLocalISODate(0)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Backup exported as JSON.', 'success');
  }

  function handleJsonImport(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const parsed = JSON.parse(String(evt.target?.result || ''));
        const candidate = parsed && typeof parsed === 'object' && parsed.data ? parsed.data : parsed;

        if (
          !candidate ||
          typeof candidate !== 'object' ||
          (!Array.isArray(candidate.attendance) &&
            !Array.isArray(candidate.tasks) &&
            !Array.isArray(candidate.notes))
        ) {
          throw new Error('Invalid Student Hub backup format.');
        }

        const previousTab = state.activeTab;
        state = normalizeState({ ...candidate, activeTab: previousTab });
        saveState();
        resetTimer();
        renderAll();
        showToast('Backup imported successfully!', 'success');
      } catch (err) {
        console.error('Import failed:', err);
        showToast(err.message || 'Could not import JSON file.', 'error');
      }
    };
    reader.readAsText(file);
  }

  // ---------- Master Render ----------
  function renderAll() {
    switchTab(state.activeTab);
    renderSubjectSuggestions();
    renderAttendance();
    renderTasks();
    renderNotes();
    renderTimer();
    renderOverviewAndBadges();
  }

  // ---------- Event Binding ----------
  function bindEvents() {
    // Today display
    const todayEl = document.getElementById('todayDateDisplay');
    if (todayEl) {
      todayEl.textContent = new Date().toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }

    // Default task due date to tomorrow
    const taskDueInput = document.getElementById('taskDueInput');
    if (taskDueInput && !taskDueInput.value) {
      taskDueInput.value = getLocalISODate(1);
    }

    // Navigation clicks
    document.querySelectorAll('.nav-btn, .mobile-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.querySelectorAll('[data-jump]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.jump));
    });

    document.getElementById('mobileMenuBtn').addEventListener('click', openMobileSidebar);
    document.getElementById('closeSidebarBtn').addEventListener('click', closeMobileSidebar);
    document.getElementById('sidebarBackdrop').addEventListener('click', closeMobileSidebar);

    // Attendance Add Form
    document.getElementById('attendanceForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const nameInput = document.getElementById('subjectNameInput');
      const attendedInput = document.getElementById('attendedInput');
      const totalInput = document.getElementById('totalInput');
      const errEl = document.getElementById('attendanceFormError');

      const name = nameInput.value.trim();
      const attended = Number(attendedInput.value);
      const total = Number(totalInput.value);

      if (!name) {
        errEl.textContent = 'Please enter a subject name.';
        errEl.classList.remove('hidden');
        return;
      }
      if (!Number.isInteger(attended) || !Number.isInteger(total) || attended < 0 || total < 0) {
        errEl.textContent = 'Classes must be whole numbers (0 or greater).';
        errEl.classList.remove('hidden');
        return;
      }
      if (attended > total) {
        errEl.textContent = 'Attended classes cannot exceed Total classes.';
        errEl.classList.remove('hidden');
        return;
      }

      errEl.classList.add('hidden');
      state.attendance.push({
        id: generateId('sub'),
        name,
        attended,
        total,
      });
      saveState();

      nameInput.value = '';
      attendedInput.value = '';
      totalInput.value = '';
      renderAttendance();
      renderOverviewAndBadges();
      renderSubjectSuggestions();
      showToast(`Added "${name}" to Bunk Meter.`, 'success');
    });

    // Attendance Grid Actions (+1 Present, +1 Absent, Delete)
    document.getElementById('attendanceGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const { action, id } = btn.dataset;
      const idx = state.attendance.findIndex((s) => s.id === id);
      if (idx === -1) return;

      if (action === 'mark-present') {
        state.attendance[idx].attended += 1;
        state.attendance[idx].total += 1;
      } else if (action === 'mark-absent') {
        state.attendance[idx].total += 1;
      } else if (action === 'delete-subject') {
        const removed = state.attendance.splice(idx, 1)[0];
        showToast(`Removed "${removed.name}".`, 'info');
      }

      saveState();
      renderAttendance();
      renderOverviewAndBadges();
      renderSubjectSuggestions();
    });

    document.getElementById('attendanceFilter').addEventListener('change', (e) => {
      attendanceFilterStatus = e.target.value;
      renderAttendance();
    });

    // Tasks Form
    document.getElementById('taskForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const titleEl = document.getElementById('taskTitleInput');
      const subjectEl = document.getElementById('taskSubjectInput');
      const typeEl = document.getElementById('taskTypeInput');
      const dueEl = document.getElementById('taskDueInput');

      const title = titleEl.value.trim();
      const subject = subjectEl.value.trim() || 'General';
      const type = typeEl.value;
      const dueDate = dueEl.value;

      if (!title || !dueDate) return;

      state.tasks.push({
        id: generateId('task'),
        title,
        subject,
        type,
        dueDate,
        completed: false,
      });
      saveState();

      titleEl.value = '';
      subjectEl.value = '';
      renderTasks();
      renderOverviewAndBadges();
      renderSubjectSuggestions();
      showToast(`Scheduled "${title}".`, 'success');
    });

    // Tasks List Actions
    document.getElementById('tasksList').addEventListener('change', (e) => {
      const cb = e.target.closest('input[data-action="toggle-task"]');
      if (!cb) return;
      const task = state.tasks.find((t) => t.id === cb.dataset.id);
      if (!task) return;
      task.completed = cb.checked;
      saveState();
      renderTasks();
      renderOverviewAndBadges();
    });

    document.getElementById('tasksList').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action="delete-task"]');
      if (!btn) return;
      const idx = state.tasks.findIndex((t) => t.id === btn.dataset.id);
      if (idx === -1) return;
      const removed = state.tasks.splice(idx, 1)[0];
      saveState();
      renderTasks();
      renderOverviewAndBadges();
      showToast(`Deleted "${removed.title}".`, 'info');
    });

    // Task Filters
    document.getElementById('taskTypeFilters').addEventListener('click', (e) => {
      const chip = e.target.closest('button[data-type]');
      if (!chip) return;
      taskFilterType = chip.dataset.type;
      document.querySelectorAll('#taskTypeFilters .filter-chip').forEach((c) => {
        c.classList.toggle('active', c === chip);
      });
      renderTasks();
    });

    document.getElementById('hideCompletedToggle').addEventListener('change', (e) => {
      hideCompletedTasks = e.target.checked;
      renderTasks();
    });

    // Timer Controls
    document.getElementById('modeStudyBtn').addEventListener('click', () => setTimerMode('study'));
    document.getElementById('modeBreakBtn').addEventListener('click', () => setTimerMode('break'));
    document.getElementById('timerStartBtn').addEventListener('click', startTimer);
    document.getElementById('timerPauseBtn').addEventListener('click', pauseTimer);
    document.getElementById('timerResetBtn').addEventListener('click', resetTimer);

    document.getElementById('timerSoundToggle').addEventListener('change', (e) => {
      state.pomodoro.soundEnabled = e.target.checked;
      saveState();
    });

    document.getElementById('testSoundBtn').addEventListener('click', () => {
      playCompletionChime();
    });

    // Quick Notes Events
    document.getElementById('newNoteBtn').addEventListener('click', createNewNote);

    document.getElementById('notesListBar').addEventListener('click', (e) => {
      const pill = e.target.closest('button[data-action="select-note"]');
      if (!pill) return;
      state.activeNoteId = pill.dataset.id;
      saveState();
      renderNotes();
    });

    document.getElementById('notesSubjectFilter').addEventListener('change', (e) => {
      notesFilterSubject = e.target.value;
      renderNotes();
    });

    ['noteTitleInput', 'noteSubjectInput', 'noteBodyInput'].forEach((id) => {
      document.getElementById(id).addEventListener('input', handleNoteInput);
    });

    document.getElementById('deleteNoteBtn').addEventListener('click', () => {
      if (!state.activeNoteId) return;
      const idx = state.notes.findIndex((n) => n.id === state.activeNoteId);
      if (idx === -1) return;
      const removed = state.notes.splice(idx, 1)[0];
      state.activeNoteId = state.notes[0]?.id || null;
      saveState();
      renderNotes();
      renderOverviewAndBadges();
      renderSubjectSuggestions();
      showToast(`Deleted note "${removed.title || 'Untitled'}".`, 'info');
    });

    // Export / Import Buttons (Sidebar + Focus & Notes module)
    document.querySelectorAll('[data-action="export-json"]').forEach((btn) => {
      btn.addEventListener('click', exportJsonBackup);
    });

    const importInput = document.getElementById('importJsonInput');
    document.querySelectorAll('[data-action="trigger-import"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        importInput.value = '';
        importInput.click();
      });
    });

    importInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) handleJsonImport(file);
    });

    // Reset Demo Data & Clear All
    document.getElementById('quickResetDemoBtn').addEventListener('click', async () => {
      const confirmed = await showConfirmDialog({
        title: 'Reset to Demo Data?',
        message: 'This will replace your current subjects, deadlines, notes, and session count with starter sample data.',
        confirmLabel: 'Reset Demo Data',
      });
      if (!confirmed) return;
      const tab = state.activeTab;
      state = { ...createDemoData(), activeTab: tab };
      saveState();
      resetTimer();
      renderAll();
      showToast('Starter demo data restored.', 'info');
    });

    document.getElementById('clearAllDataBtn').addEventListener('click', async () => {
      const confirmed = await showConfirmDialog({
        title: 'Clear All Data?',
        message: 'All subjects, exams, notes, and Pomodoro stats will be permanently removed from this browser.',
        confirmLabel: 'Clear Everything',
        danger: true,
      });
      if (!confirmed) return;
      const tab = state.activeTab;
      state = { ...createEmptyData(), activeTab: tab };
      saveState();
      resetTimer();
      renderAll();
      showToast('All local data cleared.', 'warning');
    });
  }

  // ---------- Boot ----------
  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    renderAll();
  });
})();
