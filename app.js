const STORAGE_KEY = 'amar_hisab_data_v1';

const MONTHS_BN = [
  'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'
];

const DEFAULT_DATA = {
  settings: {
    darkMode: false,
    monthlyBudget: 20000,
    selectedYear: new Date().getFullYear()
  },
  categories: {
    expense: ['বাজার ও খাবার', 'বাসা ভাড়া', 'যাতায়াত', 'বিল ও রিচার্জ', 'চিকিৎসা', 'পড়াশোনা', 'শপিং', 'অন্যান্য'],
    income: ['অফিসের বেতন', 'অনলাইন ইনকাম', 'ব্যবসার আয়', 'অন্যান্য আয়']
  },
  incomes: [],
  expenses: [],
  savings: [],
  receivables: [],
  payables: []
};

let appData = loadData();
let activeTab = 'dashboard';
let activeMonth = new Date().getMonth(); // 0..11
let dashBarChart = null;
let categoryPieChart = null;

function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_DATA);
    const parsed = JSON.parse(raw);
    return {
      settings: { ...DEFAULT_DATA.settings, ...(parsed.settings || {}) },
      categories: {
        expense: parsed.categories?.expense?.length ? parsed.categories.expense : [...DEFAULT_DATA.categories.expense],
        income: parsed.categories?.income?.length ? parsed.categories.income : [...DEFAULT_DATA.categories.income]
      },
      incomes: parsed.incomes || [],
      expenses: parsed.expenses || [],
      savings: parsed.savings || [],
      receivables: parsed.receivables || [],
      payables: parsed.payables || []
    };
  } catch (e) {
    return structuredClone(DEFAULT_DATA);
  }
}

function saveData() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function fmt(num) {
  const n = Number(num) || 0;
  return '৳ ' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function esc(str = '') {
  return String(str).replace(/[&<>"']/g, s => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[s]));
}

// ---------- Carry-Forward & Summary Engine ----------
function getAllMonthsTimeline(targetYear) {
  const allDates = [
    ...appData.incomes.map(x => x.date),
    ...appData.expenses.map(x => x.date),
    ...appData.savings.map(x => x.date)
  ].filter(Boolean);

  let minYear = targetYear;
  allDates.forEach(dt => {
    const y = Number(dt.slice(0, 4));
    if (y && y < minYear) minYear = y;
  });

  const timeline = {};
  let carry = 0;

  for (let y = minYear; y <= targetYear; y++) {
    for (let m = 0; m < 12; m++) {
      const prefix = `${y}-${String(m + 1).padStart(2, '0')}`;
      const inc = appData.incomes.filter(i => i.date.startsWith(prefix)).reduce((s, x) => s + Number(x.amount), 0);
      const exp = appData.expenses.filter(e => e.date.startsWith(prefix)).reduce((s, x) => s + Number(x.amount), 0);
      const savDep = appData.savings.filter(sv => sv.date.startsWith(prefix) && sv.type === 'deposit').reduce((s, x) => s + Number(x.amount), 0);
      const savWith = appData.savings.filter(sv => sv.date.startsWith(prefix) && sv.type === 'withdraw').reduce((s, x) => s + Number(x.amount), 0);
      const netSav = savDep - savWith;
      const closing = carry + inc - exp - netSav;

      timeline[prefix] = {
        year: y,
        month: m,
        opening: carry,
        income: inc,
        expense: exp,
        netSaving: netSav,
        closing
      };
      carry = closing;
    }
  }
  return timeline;
}

function getGlobalStats() {
  const totalIncome = appData.incomes.reduce((s, x) => s + Number(x.amount), 0);
  const totalExpense = appData.expenses.reduce((s, x) => s + Number(x.amount), 0);
  const totalSavings = appData.savings.reduce((s, x) => s + (x.type === 'deposit' ? Number(x.amount) : -Number(x.amount)), 0);
  const cashInHand = totalIncome - totalExpense - totalSavings;

  const activeReceivables = appData.receivables.filter(r => (Number(r.total) - Number(r.paid)) > 0);
  const totalReceivableAmt = activeReceivables.reduce((s, r) => s + (Number(r.total) - Number(r.paid)), 0);

  const activePayables = appData.payables.filter(p => (Number(p.total) - Number(p.paid)) > 0);
  const totalPayableAmt = activePayables.reduce((s, p) => s + (Number(p.total) - Number(p.paid)), 0);

  return {
    totalIncome,
    totalExpense,
    totalSavings,
    cashInHand,
    receivableCount: activeReceivables.length,
    totalReceivableAmt,
    payableCount: activePayables.length,
    totalPayableAmt
  };
}

// ---------- Initialization ----------
function init() {
  applyTheme();
  populateYearSelect();
  document.getElementById('currentDateDisplay').textContent =
    new Date().toLocaleDateString('bn-BD', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  ['incomeDate', 'expenseDate', 'savingDate', 'recDate', 'payDate'].forEach(id => {
    const el = document.getElementById(id);
    if (el && !el.value) el.value = todayStr();
  });

  switchTab('dashboard');
}

function populateYearSelect() {
  const sel = document.getElementById('yearSelect');
  const cur = new Date().getFullYear();
  const years = new Set([cur - 2, cur - 1, cur, cur + 1, cur + 2, appData.settings.selectedYear]);
  const sorted = [...years].sort((a, b) => a - b);
  sel.innerHTML = sorted.map(y => `<option value="${y}" ${y === appData.settings.selectedYear ? 'selected' : ''}>${y} সাল</option>`).join('');
}

function changeYear(val) {
  appData.settings.selectedYear = Number(val);
  saveData();
  renderAll();
}

// ---------- Theme & Sidebar ----------
function applyTheme() {
  const html = document.documentElement;
  const label = document.getElementById('themeLabel');
  if (appData.settings.darkMode) {
    html.classList.add('dark');
    if (label) label.textContent = '☀️ লাইট মোড';
  } else {
    html.classList.remove('dark');
    if (label) label.textContent = '🌙 ডার্ক মোড';
  }
}

function toggleDarkMode() {
  appData.settings.darkMode = !appData.settings.darkMode;
  saveData();
  applyTheme();
  renderCharts();
}

function toggleSidebar() {
  const sb = document.getElementById('sidebar');
  const ov = document.getElementById('sidebarOverlay');
  sb.classList.toggle('-translate-x-full');
  ov.classList.toggle('hidden');
}

// ---------- Navigation ----------
function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll('.tab-section').forEach(s => s.classList.add('hidden'));
  document.getElementById(`tab-${tab}`)?.classList.remove('hidden');

  const titles = {
    dashboard: 'মূল ড্যাশবোর্ড',
    months: '১২ মাসের আলাদা প্যানেল',
    savings: 'সঞ্চয়ের হিসাব',
    receivables: 'পাওনাদারের হিসাব',
    payables: 'দেনাদারের হিসাব',
    reports: 'রিপোর্ট ও চার্ট',
    search: 'হিসাব খুঁজুন',
    settings: 'বাজেট, ক্যাটাগরি ও ব্যাকআপ'
  };
  document.getElementById('pageTitle').textContent = titles[tab] || 'ড্যাশবোর্ড';

  document.querySelectorAll('.nav-btn').forEach(btn => {
    if (btn.dataset.tab === tab) {
      btn.classList.add('bg-emerald-600', 'text-white', 'shadow-sm');
      btn.classList.remove('hover:bg-slate-100', 'dark:hover:bg-slate-800');
    } else {
      btn.classList.remove('bg-emerald-600', 'text-white', 'shadow-sm');
      btn.classList.add('hover:bg-slate-100', 'dark:hover:bg-slate-800');
    }
  });

  if (window.innerWidth < 1024) {
    document.getElementById('sidebar').classList.add('-translate-x-full');
    document.getElementById('sidebarOverlay').classList.add('hidden');
  }

  renderAll();
}

function goToCurrentMonth() {
  const now = new Date();
  appData.settings.selectedYear = now.getFullYear();
  activeMonth = now.getMonth();
  populateYearSelect();
  switchTab('months');
}

function renderAll() {
  checkBudgetAlert();
  populateCategorySelects();
  if (activeTab === 'dashboard') renderDashboard();
  if (activeTab === 'months') renderMonthsPanel();
  if (activeTab === 'savings') renderSavings();
  if (activeTab === 'receivables') renderLoans('receivable');
  if (activeTab === 'payables') renderLoans('payable');
  if (activeTab === 'reports') renderReports();
  if (activeTab === 'search') runSearch();
  if (activeTab === 'settings') renderSettings();
}

// ---------- Budget Alert ----------
function checkBudgetAlert() {
  const budget = Number(appData.settings.monthlyBudget) || 0;
  const now = new Date();
  const curPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const curExpense = appData.expenses.filter(e => e.date.startsWith(curPrefix)).reduce((s, x) => s + Number(x.amount), 0);
  const banner = document.getElementById('budgetAlertBanner');
  const txt = document.getElementById('budgetAlertText');

  if (budget > 0 && curExpense > budget) {
    banner.classList.remove('hidden');
    txt.textContent = `⚠️ সতর্কবার্তা: চলতি মাসে আপনার খরচ (${fmt(curExpense)}) নির্ধারিত বাজেট (${fmt(budget)}) ছাড়িয়ে গেছে!`;
  } else if (budget > 0 && curExpense >= budget * 0.85) {
    banner.classList.remove('hidden');
    txt.textContent = `⚠️ সতর্কতা: চলতি মাসে আপনার নির্ধারিত বাজেটের (${fmt(budget)}) প্রায় ৮৫%+ খরচ হয়ে গেছে (${fmt(curExpense)})।`;
  } else {
    banner.classList.add('hidden');
  }
}

// ---------- 1. Dashboard ----------
function renderDashboard() {
  const stats = getGlobalStats();
  const now = new Date();
  const curPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const curInc = appData.incomes.filter(i => i.date.startsWith(curPrefix)).reduce((s, x) => s + Number(x.amount), 0);
  const curExp = appData.expenses.filter(e => e.date.startsWith(curPrefix)).reduce((s, x) => s + Number(x.amount), 0);

  const cards = [
    { label: 'আমার মোট আয়', val: fmt(stats.totalIncome), color: 'emerald', icon: '💵' },
    { label: 'আমার মোট খরচ', val: fmt(stats.totalExpense), color: 'rose', icon: '🧾' },
    { label: 'বর্তমানে হাতে আছে', val: fmt(stats.cashInHand), color: 'indigo', icon: '👛' },
    { label: 'আমার মোট সঞ্চয়', val: fmt(stats.totalSavings), color: 'sky', icon: '🏦' },
    { label: `পাওনাদার (মানুষ আমার কাছে পাবে: ${stats.payableCount} জন)`, val: fmt(stats.totalPayableAmt), color: 'amber', icon: '💳' },
    { label: `দেনাদার (আমি মানুষের কাছে পাব: ${stats.receivableCount} জন)`, val: fmt(stats.totalReceivableAmt), color: 'teal', icon: '🤝' }
  ];

  const colorMap = {
    emerald: 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300',
    rose: 'border-rose-200 dark:border-rose-900 bg-rose-50/60 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300',
    indigo: 'border-indigo-200 dark:border-indigo-900 bg-indigo-50/60 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300',
    sky: 'border-sky-200 dark:border-sky-900 bg-sky-50/60 dark:bg-sky-950/30 text-sky-700 dark:text-sky-300',
    amber: 'border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300',
    teal: 'border-teal-200 dark:border-teal-900 bg-teal-50/60 dark:bg-teal-950/30 text-teal-700 dark:text-teal-300'
  };

  document.getElementById('dashboardCards').innerHTML = cards.map(c => `
    <div class="rounded-2xl p-5 border ${colorMap[c.color]} shadow-sm flex items-center justify-between">
      <div>
        <p class="text-xs font-semibold opacity-85">${c.label}</p>
        <p class="text-2xl font-bold mt-1">${c.val}</p>
      </div>
      <span class="text-3xl">${c.icon}</span>
    </div>
  `).join('');

  document.getElementById('currentMonthBox').innerHTML = `
    <div class="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex justify-between items-center">
      <span class="text-sm font-medium">চলতি মাস</span>
      <span class="font-bold">${MONTHS_BN[now.getMonth()]} ${now.getFullYear()}</span>
    </div>
    <div class="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 flex justify-between items-center">
      <span class="text-sm font-medium text-emerald-700 dark:text-emerald-300">চলতি মাসের মোট আয়</span>
      <span class="font-bold text-emerald-700 dark:text-emerald-300">${fmt(curInc)}</span>
    </div>
    <div class="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 flex justify-between items-center">
      <span class="text-sm font-medium text-rose-700 dark:text-rose-300">চলতি মাসের মোট খরচ</span>
      <span class="font-bold text-rose-700 dark:text-rose-300">${fmt(curExp)}</span>
    </div>
    <div class="p-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 flex justify-between items-center">
      <span class="text-sm font-medium text-indigo-700 dark:text-indigo-300">চলতি মাসের নিট অবশিষ্ট</span>
      <span class="font-bold text-indigo-700 dark:text-indigo-300">${fmt(curInc - curExp)}</span>
    </div>
  `;

  renderCharts();
}

// ---------- 2. 12-Month Panel & Daily Expense Box ----------
function renderMonthsPanel() {
  const year = appData.settings.selectedYear;
  const prefix = `${year}-${String(activeMonth + 1).padStart(2, '0')}`;
  const timeline = getAllMonthsTimeline(year);
  const mSum = timeline[prefix] || { opening: 0, income: 0, expense: 0, netSaving: 0, closing: 0 };
  const stats = getGlobalStats();

  document.getElementById('monthButtons').innerHTML = MONTHS_BN.map((name, idx) => `
    <button onclick="selectMonth(${idx})" class="py-2 px-2 rounded-xl text-xs sm:text-sm font-semibold transition ${
      idx === activeMonth
        ? 'bg-emerald-600 text-white shadow'
        : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
    }">${name}</button>
  `).join('');

  document.getElementById('selectedMonthTitle').textContent = `${MONTHS_BN[activeMonth]} ${year} — মাসিক আর্থিক সারসংক্ষেপ`;

  const sumCards = [
    { t: 'আগের মাসের জের', v: fmt(mSum.opening), c: 'text-slate-700 dark:text-slate-200' },
    { t: 'চলতি মাসের আয়', v: fmt(mSum.income), c: 'text-emerald-600 dark:text-emerald-400' },
    { t: 'চলতি মাসের খরচ', v: fmt(mSum.expense), c: 'text-rose-600 dark:text-rose-400' },
    { t: 'মাস শেষে অবশিষ্ট', v: fmt(mSum.closing), c: 'text-indigo-600 dark:text-indigo-400' },
    { t: 'মোট পাওনা', v: fmt(stats.totalReceivableAmt), c: 'text-teal-600 dark:text-teal-400' },
    { t: 'মোট দেনা', v: fmt(stats.totalPayableAmt), c: 'text-amber-600 dark:text-amber-400' },
    { t: 'মোট সঞ্চয়', v: fmt(stats.totalSavings), c: 'text-sky-600 dark:text-sky-400' }
  ];

  document.getElementById('monthSummaryCards').innerHTML = sumCards.map(s => `
    <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
      <p class="text-[11px] text-slate-500 dark:text-slate-400">${s.t}</p>
      <p class="text-sm sm:text-base font-bold mt-1 ${s.c}">${s.v}</p>
    </div>
  `).join('');

  // Sync default dates in forms to active month if not editing
  if (!document.getElementById('incomeEditId').value) {
    document.getElementById('incomeDate').value = `${prefix}-01`;
  }
  if (!document.getElementById('expenseEditId').value) {
    document.getElementById('expenseDate').value = `${prefix}-01`;
  }

  // Month Incomes List
  const monthIncomes = appData.incomes.filter(i => i.date.startsWith(prefix)).sort((a, b) => b.date.localeCompare(a.date));
  document.getElementById('monthIncomeTotalBadge').textContent = `মোট: ${fmt(mSum.income)}`;
  document.getElementById('monthIncomeList').innerHTML = monthIncomes.length
    ? monthIncomes.map(i => `
      <div class="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
        <div>
          <p class="text-sm font-semibold">${esc(i.desc)} <span class="text-xs px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">${esc(i.category)}</span></p>
          <p class="text-xs text-slate-500">${i.date}</p>
        </div>
        <div class="flex items-center gap-2">
          <span class="font-bold text-emerald-600 dark:text-emerald-400 text-sm">${fmt(i.amount)}</span>
          <button onclick="editIncome('${i.id}')" class="text-xs px-2 py-1 rounded bg-slate-200 dark:bg-slate-700">✏️</button>
          <button onclick="deleteItem('incomes','${i.id}')" class="text-xs px-2 py-1 rounded bg-rose-100 dark:bg-rose-950 text-rose-600">🗑️</button>
        </div>
      </div>
    `).join('')
    : `<p class="text-sm text-slate-400 text-center py-4">এই মাসে এখনো কোনো আয় যোগ করা হয়নি।</p>`;

  // Daily Expense Box (1 to last day)
  const monthExpenses = appData.expenses.filter(e => e.date.startsWith(prefix));
  document.getElementById('monthExpenseTotalBadge').textContent = `মোট: ${fmt(mSum.expense)}`;
  document.getElementById('dailyBoxSummary').textContent = `মাসের মোট খরচ: ${fmt(mSum.expense)}`;

  const daysInMonth = new Date(year, activeMonth + 1, 0).getDate();
  let dailyHTML = '';

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${prefix}-${String(d).padStart(2, '0')}`;
    const dayItems = monthExpenses.filter(e => e.date === dateStr);
    const dayTotal = dayItems.reduce((s, x) => s + Number(x.amount), 0);

    dailyHTML += `
      <div class="rounded-xl border ${dayItems.length ? 'border-rose-200 dark:border-rose-900/70 bg-rose-50/30 dark:bg-rose-950/10' : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30'} p-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="w-8 h-8 rounded-lg bg-slate-200 dark:bg-slate-800 flex items-center justify-center font-bold text-sm">${d}</span>
            <div>
              <p class="text-sm font-bold">${d} ${MONTHS_BN[activeMonth]}, ${year}</p>
              <p class="text-xs text-slate-500">${dayItems.length ? `${dayItems.length}টি খরচ` : 'কোনো খরচ নেই'}</p>
            </div>
          </div>
          <div class="flex items-center gap-3">
            <span class="font-bold text-sm ${dayTotal > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'}">${fmt(dayTotal)}</span>
            <button onclick="quickAddForDate('${dateStr}')" class="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold">+ যোগ</button>
          </div>
        </div>
        ${dayItems.length ? `
          <div class="mt-2.5 pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
            ${dayItems.map(item => `
              <div class="flex items-center justify-between text-xs sm:text-sm bg-white dark:bg-slate-900 px-3 py-2 rounded-lg border border-slate-100 dark:border-slate-800">
                <div>
                  <span class="font-semibold">${esc(item.desc)}</span>
                  <span class="ml-2 text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">${esc(item.category)}</span>
                </div>
                <div class="flex items-center gap-2">
                  <span class="font-bold text-rose-600 dark:text-rose-400">${fmt(item.amount)}</span>
                  <button onclick="editExpense('${item.id}')" class="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">✏️</button>
                  <button onclick="deleteItem('expenses','${item.id}')" class="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-600">🗑️</button>
                </div>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    `;
  }
  document.getElementById('dailyExpenseBox').innerHTML = dailyHTML;
}

function selectMonth(idx) {
  activeMonth = idx;
  renderMonthsPanel();
}

function quickAddForDate(dateStr) {
  document.getElementById('expenseDate').value = dateStr;
  document.getElementById('expenseDesc').focus();
  document.getElementById('expenseForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ---------- Income & Expense CRUD ----------
function populateCategorySelects() {
  const incSel = document.getElementById('incomeCategory');
  const expSel = document.getElementById('expenseCategory');
  if (incSel) {
    const val = incSel.value;
    incSel.innerHTML = appData.categories.income.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    if (val && appData.categories.income.includes(val)) incSel.value = val;
  }
  if (expSel) {
    const val = expSel.value;
    expSel.innerHTML = appData.categories.expense.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    if (val && appData.categories.expense.includes(val)) expSel.value = val;
  }
}

function saveIncome(e) {
  e.preventDefault();
  const id = document.getElementById('incomeEditId').value;
  const item = {
    id: id || uid(),
    date: document.getElementById('incomeDate').value,
    category: document.getElementById('incomeCategory').value,
    desc: document.getElementById('incomeDesc').value.trim(),
    amount: Number(document.getElementById('incomeAmount').value)
  };
  if (id) {
    const idx = appData.incomes.findIndex(x => x.id === id);
    if (idx > -1) appData.incomes[idx] = item;
  } else {
    appData.incomes.push(item);
  }
  saveData();
  resetIncomeForm();
  syncMonthFromDate(item.date);
  renderAll();
}

function editIncome(id) {
  const item = appData.incomes.find(x => x.id === id);
  if (!item) return;
  document.getElementById('incomeEditId').value = item.id;
  document.getElementById('incomeDate').value = item.date;
  document.getElementById('incomeCategory').value = item.category;
  document.getElementById('incomeDesc').value = item.desc;
  document.getElementById('incomeAmount').value = item.amount;
  document.getElementById('incomeSubmitBtn').textContent = 'আপডেট করুন';
  document.getElementById('incomeCancelBtn').classList.remove('hidden');
  document.getElementById('incomeForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function resetIncomeForm() {
  document.getElementById('incomeEditId').value = '';
  document.getElementById('incomeDesc').value = '';
  document.getElementById('incomeAmount').value = '';
  document.getElementById('incomeSubmitBtn').textContent = '+ আয় যোগ করুন';
  document.getElementById('incomeCancelBtn').classList.add('hidden');
}

function saveExpense(e) {
  e.preventDefault();
  const id = document.getElementById('expenseEditId').value;
  const item = {
    id: id || uid(),
    date: document.getElementById('expenseDate').value,
    category: document.getElementById('expenseCategory').value,
    desc: document.getElementById('expenseDesc').value.trim(),
    amount: Number(document.getElementById('expenseAmount').value)
  };
  if (id) {
    const idx = appData.expenses.findIndex(x => x.id === id);
    if (idx > -1) appData.expenses[idx] = item;
  } else {
    appData.expenses.push(item);
  }
  saveData();
  resetExpenseForm();
  syncMonthFromDate(item.date);
  renderAll();
}

function editExpense(id) {
  const item = appData.expenses.find(x => x.id === id);
  if (!item) return;
  if (activeTab !== 'months') switchTab('months');
  document.getElementById('expenseEditId').value = item.id;
  document.getElementById('expenseDate').value = item.date;
  document.getElementById('expenseCategory').value = item.category;
  document.getElementById('expenseDesc').value = item.desc;
  document.getElementById('expenseAmount').value = item.amount;
  document.getElementById('expenseSubmitBtn').textContent = 'আপডেট করুন';
  document.getElementById('expenseCancelBtn').classList.remove('hidden');
  document.getElementById('expenseForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function resetExpenseForm() {
  document.getElementById('expenseEditId').value = '';
  document.getElementById('expenseDesc').value = '';
  document.getElementById('expenseAmount').value = '';
  document.getElementById('expenseSubmitBtn').textContent = '+ খরচ যোগ করুন';
  document.getElementById('expenseCancelBtn').classList.add('hidden');
}

function syncMonthFromDate(dateStr) {
  if (!dateStr) return;
  const [y, m] = dateStr.split('-').map(Number);
  appData.settings.selectedYear = y;
  activeMonth = m - 1;
  populateYearSelect();
}

function deleteItem(collection, id) {
  if (!confirm('আপনি কি নিশ্চিতভাবে এটি মুছে ফেলতে চান?')) return;
  appData[collection] = appData[collection].filter(x => x.id !== id);
  saveData();
  renderAll();
}

// ---------- 3. Savings ----------
function saveSaving(e) {
  e.preventDefault();
  const id = document.getElementById('savingEditId').value;
  const item = {
    id: id || uid(),
    date: document.getElementById('savingDate').value,
    type: document.getElementById('savingType').value,
    desc: document.getElementById('savingDesc').value.trim(),
    amount: Number(document.getElementById('savingAmount').value)
  };
  if (id) {
    const idx = appData.savings.findIndex(x => x.id === id);
    if (idx > -1) appData.savings[idx] = item;
  } else {
    appData.savings.push(item);
  }
  saveData();
  resetSavingForm();
  renderAll();
}

function editSaving(id) {
  const item = appData.savings.find(x => x.id === id);
  if (!item) return;
  document.getElementById('savingEditId').value = item.id;
  document.getElementById('savingDate').value = item.date;
  document.getElementById('savingType').value = item.type;
  document.getElementById('savingDesc').value = item.desc;
  document.getElementById('savingAmount').value = item.amount;
  document.getElementById('savingSubmitBtn').textContent = 'আপডেট করুন';
  document.getElementById('savingCancelBtn').classList.remove('hidden');
}

function resetSavingForm() {
  document.getElementById('savingEditId').value = '';
  document.getElementById('savingDesc').value = '';
  document.getElementById('savingAmount').value = '';
  document.getElementById('savingSubmitBtn').textContent = 'সংরক্ষণ করুন';
  document.getElementById('savingCancelBtn').classList.add('hidden');
}

function renderSavings() {
  const total = getGlobalStats().totalSavings;
  document.getElementById('totalSavingsBadge').textContent = `মোট সঞ্চয়: ${fmt(total)}`;
  const list = [...appData.savings].sort((a, b) => b.date.localeCompare(a.date));
  document.getElementById('savingList').innerHTML = list.length
    ? list.map(s => `
      <div class="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
        <div>
          <p class="font-semibold text-sm">${esc(s.desc)} <span class="text-xs px-2 py-0.5 rounded ${s.type === 'deposit' ? 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300' : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'}">${s.type === 'deposit' ? 'জমা' : 'উত্তোলন'}</span></p>
          <p class="text-xs text-slate-500">${s.date}</p>
        </div>
        <div class="flex items-center gap-2">
          <span class="font-bold text-sm ${s.type === 'deposit' ? 'text-sky-600' : 'text-rose-600'}">${s.type === 'deposit' ? '+' : '-'} ${fmt(s.amount)}</span>
          <button onclick="editSaving('${s.id}')" class="px-2 py-1 text-xs rounded bg-slate-200 dark:bg-slate-700">✏️</button>
          <button onclick="deleteItem('savings','${s.id}')" class="px-2 py-1 text-xs rounded bg-rose-100 dark:bg-rose-950 text-rose-600">🗑️</button>
        </div>
      </div>
    `).join('')
    : `<p class="text-center text-sm text-slate-400 py-6">এখনো কোনো সঞ্চয়ের তথ্য যোগ করা হয়নি।</p>`;
}

// ---------- 4 & 5. Receivables & Payables ----------
function saveLoan(type, e) {
  e.preventDefault();
  const p = type === 'receivable' ? 'rec' : 'pay';
  const col = type === 'receivable' ? 'receivables' : 'payables';
  const id = document.getElementById(`${p}EditId`).value;
  const existing = id ? appData[col].find(x => x.id === id) : null;

  const item = {
    id: id || uid(),
    name: document.getElementById(`${p}Name`).value.trim(),
    phone: document.getElementById(`${p}Phone`).value.trim(),
    date: document.getElementById(`${p}Date`).value,
    total: Number(document.getElementById(`${p}Total`).value),
    paid: Number(document.getElementById(`${p}Paid`).value) || 0,
    desc: document.getElementById(`${p}Desc`).value.trim(),
    history: existing?.history || []
  };

  if (id) {
    const idx = appData[col].findIndex(x => x.id === id);
    if (idx > -1) appData[col][idx] = item;
  } else {
    appData[col].push(item);
  }
  saveData();
  resetLoanForm(type);
  renderAll();
}

function editLoan(type, id) {
  const p = type === 'receivable' ? 'rec' : 'pay';
  const col = type === 'receivable' ? 'receivables' : 'payables';
  const item = appData[col].find(x => x.id === id);
  if (!item) return;
  document.getElementById(`${p}EditId`).value = item.id;
  document.getElementById(`${p}Name`).value = item.name;
  document.getElementById(`${p}Phone`).value = item.phone;
  document.getElementById(`${p}Date`).value = item.date;
  document.getElementById(`${p}Total`).value = item.total;
  document.getElementById(`${p}Paid`).value = item.paid;
  document.getElementById(`${p}Desc`).value = item.desc;
  document.getElementById(`${p}SubmitBtn`).textContent = 'আপডেট করুন';
  document.getElementById(`${p}CancelBtn`).classList.remove('hidden');
}

function resetLoanForm(type) {
  const p = type === 'receivable' ? 'rec' : 'pay';
  document.getElementById(`${p}EditId`).value = '';
  document.getElementById(`${p}Name`).value = '';
  document.getElementById(`${p}Phone`).value = '';
  document.getElementById(`${p}Total`).value = '';
  document.getElementById(`${p}Paid`).value = '0';
  document.getElementById(`${p}Desc`).value = '';
  document.getElementById(`${p}SubmitBtn`).textContent = type === 'receivable' ? '+ পাওনা যোগ করুন' : '+ দেনা যোগ করুন';
  document.getElementById(`${p}CancelBtn`).classList.add('hidden');
}

function renderLoans(type) {
  const col = type === 'receivable' ? 'receivables' : 'payables';
  const listEl = document.getElementById(type === 'receivable' ? 'receivablesList' : 'payablesList');
  const statsEl = document.getElementById(type === 'receivable' ? 'receivableStats' : 'payableStats');
  const items = appData[col];

  const active = items.filter(x => (x.total - x.paid) > 0);
  const remSum = active.reduce((s, x) => s + (x.total - x.paid), 0);
  statsEl.textContent = type === 'receivable'
    ? `মোট ${active.length} জন মানুষের কাছ থেকে বাকি পাওনা: ${fmt(remSum)}`
    : `মোট ${active.length} জন মানুষকে বাকি দিতে হবে: ${fmt(remSum)}`;

  listEl.innerHTML = items.length
    ? items.map(item => {
      const due = Math.max(0, Number(item.total) - Number(item.paid));
      const isDone = due === 0;
      return `
        <div class="p-4 rounded-2xl border ${isDone ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/30 dark:bg-emerald-950/10' : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50'} space-y-2.5">
          <div class="flex justify-between items-start">
            <div>
              <h4 class="font-bold text-base">${esc(item.name)} ${isDone ? '<span class="text-xs px-2 py-0.5 rounded-full bg-emerald-600 text-white">পরিশোধিত</span>' : ''}</h4>
              <p class="text-xs text-slate-500">📞 ${esc(item.phone || 'নম্বর নেই')} • 📅 ${item.date}</p>
              ${item.desc ? `<p class="text-xs text-slate-600 dark:text-slate-300 mt-1">${esc(item.desc)}</p>` : ''}
            </div>
            <div class="flex gap-1">
              <button onclick="editLoan('${type}','${item.id}')" class="px-2 py-1 text-xs rounded bg-slate-200 dark:bg-slate-700">✏️</button>
              <button onclick="deleteItem('${col}','${item.id}')" class="px-2 py-1 text-xs rounded bg-rose-100 dark:bg-rose-950 text-rose-600">🗑️</button>
            </div>
          </div>
          <div class="grid grid-cols-3 gap-2 text-center text-xs bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800">
            <div><p class="text-slate-400">মোট</p><p class="font-bold">${fmt(item.total)}</p></div>
            <div><p class="text-slate-400">${type === 'receivable' ? 'ফেরত পেয়েছি' : 'পরিশোধ করেছি'}</p><p class="font-bold text-emerald-600">${fmt(item.paid)}</p></div>
            <div><p class="text-slate-400">বাকি আছে</p><p class="font-bold text-rose-600">${fmt(due)}</p></div>
          </div>
          ${!isDone ? `
            <button onclick="openPartialModal('${type}','${item.id}')" class="w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold">
              ${type === 'receivable' ? '+ আংশিক/পূর্ণ টাকা ফেরত যোগ করুন' : '+ আংশিক/পূর্ণ টাকা পরিশোধ যোগ করুন'}
            </button>
          ` : ''}
          ${item.history?.length ? `
            <div class="text-[11px] text-slate-500 space-y-1 pt-1 border-t border-slate-200 dark:border-slate-700">
              <p class="font-semibold">লেনদেনের ইতিহাস:</p>
              ${item.history.map(h => `<p>• ${h.date}: ${fmt(h.amount)} ${h.note ? `(${esc(h.note)})` : ''}</p>`).join('')}
            </div>
          ` : ''}
        </div>
      `;
    }).join('')
    : `<p class="col-span-full text-center text-sm text-slate-400 py-6">কোনো তথ্য পাওয়া যায়নি।</p>`;
}

function openPartialModal(type, id) {
  document.getElementById('partialType').value = type;
  document.getElementById('partialId').value = id;
  document.getElementById('partialDate').value = todayStr();
  document.getElementById('partialAmount').value = '';
  document.getElementById('partialNote').value = '';
  document.getElementById('partialModalTitle').textContent = type === 'receivable' ? 'ফেরত পাওয়া টাকা যোগ করুন' : 'পরিশোধিত টাকা যোগ করুন';
  const modal = document.getElementById('partialModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closePartialModal() {
  const modal = document.getElementById('partialModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function submitPartialPayment(e) {
  e.preventDefault();
  const type = document.getElementById('partialType').value;
  const id = document.getElementById('partialId').value;
  const amt = Number(document.getElementById('partialAmount').value);
  const date = document.getElementById('partialDate').value;
  const note = document.getElementById('partialNote').value.trim();

  const col = type === 'receivable' ? 'receivables' : 'payables';
  const item = appData[col].find(x => x.id === id);
  if (!item) return;

  item.paid = Number(item.paid) + amt;
  item.history = item.history || [];
  item.history.push({ date, amount: amt, note });
  saveData();
  closePartialModal();
  renderAll();
}

// ---------- 6. Reports & Charts ----------
function renderCharts() {
  const year = appData.settings.selectedYear;
  const timeline = getAllMonthsTimeline(year);
  const incArr = MONTHS_BN.map((_, m) => timeline[`${year}-${String(m + 1).padStart(2, '0')}`]?.income || 0);
  const expArr = MONTHS_BN.map((_, m) => timeline[`${year}-${String(m + 1).padStart(2, '0')}`]?.expense || 0);
  const textColor = appData.settings.darkMode ? '#cbd5e1' : '#334155';

  const barCtx = document.getElementById('dashBarChart');
  if (barCtx) {
    if (dashBarChart) dashBarChart.destroy();
    dashBarChart = new Chart(barCtx, {
      type: 'bar',
      data: {
        labels: MONTHS_BN,
        datasets: [
          { label: 'আয় (৳)', data: incArr, backgroundColor: '#10b981', borderRadius: 6 },
          { label: 'খরচ (৳)', data: expArr, backgroundColor: '#f43f5e', borderRadius: 6 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: textColor } } },
        scales: {
          x: { ticks: { color: textColor } },
          y: { ticks: { color: textColor } }
        }
      }
    });
  }

  const pieCtx = document.getElementById('categoryPieChart');
  if (pieCtx && activeTab === 'reports') {
    const yearPrefix = `${year}-`;
    const catTotals = {};
    appData.expenses.filter(e => e.date.startsWith(yearPrefix)).forEach(e => {
      catTotals[e.category] = (catTotals[e.category] || 0) + Number(e.amount);
    });
    if (categoryPieChart) categoryPieChart.destroy();
    categoryPieChart = new Chart(pieCtx, {
      type: 'doughnut',
      data: {
        labels: Object.keys(catTotals).length ? Object.keys(catTotals) : ['কোনো খরচ নেই'],
        datasets: [{
          data: Object.values(catTotals).length ? Object.values(catTotals) : [1],
          backgroundColor: ['#f43f5e', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#64748b']
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom', labels: { color: textColor } } }
      }
    });
  }
}

function renderReports() {
  const year = appData.settings.selectedYear;
  document.getElementById('reportYearLabel').textContent = year;
  const timeline = getAllMonthsTimeline(year);

  let rows = '';
  let yInc = 0, yExp = 0, ySav = 0;
  MONTHS_BN.forEach((mName, m) => {
    const d = timeline[`${year}-${String(m + 1).padStart(2, '0')}`] || { opening: 0, income: 0, expense: 0, netSaving: 0, closing: 0 };
    yInc += d.income; yExp += d.expense; ySav += d.netSaving;
    rows += `
      <tr class="border-b border-slate-100 dark:border-slate-800">
        <td class="py-2 font-semibold">${mName}</td>
        <td class="py-2">${fmt(d.opening)}</td>
        <td class="py-2 text-emerald-600">${fmt(d.income)}</td>
        <td class="py-2 text-rose-600">${fmt(d.expense)}</td>
        <td class="py-2 text-sky-600">${fmt(d.netSaving)}</td>
        <td class="py-2 font-bold">${fmt(d.closing)}</td>
      </tr>`;
  });

  document.getElementById('yearlyReportTable').innerHTML = `
    <table class="w-full text-xs sm:text-sm text-left">
      <thead>
        <tr class="border-b border-slate-200 dark:border-slate-700 text-slate-500">
          <th class="py-2">মাস</th><th class="py-2">জের</th><th class="py-2">আয়</th><th class="py-2">খরচ</th><th class="py-2">সঞ্চয়</th><th class="py-2">অবশিষ্ট</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr class="font-bold bg-slate-50 dark:bg-slate-800">
          <td class="py-2 px-1">মোট</td><td>-</td><td class="text-emerald-600">${fmt(yInc)}</td><td class="text-rose-600">${fmt(yExp)}</td><td class="text-sky-600">${fmt(ySav)}</td><td>-</td>
        </tr>
      </tfoot>
    </table>
  `;

  const combined = [
    ...appData.incomes.map(i => ({ ...i, kind: 'আয়' })),
    ...appData.expenses.map(e => ({ ...e, kind: 'খরচ' }))
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);

  document.getElementById('dailyReportTable').innerHTML = combined.length
    ? `<table class="w-full text-xs sm:text-sm text-left">
        <thead><tr class="border-b border-slate-200 dark:border-slate-700 text-slate-500"><th class="py-2">তারিখ</th><th>ধরন</th><th>ক্যাটাগরি</th><th>বিবরণ</th><th>পরিমাণ</th></tr></thead>
        <tbody>
          ${combined.map(x => `
            <tr class="border-b border-slate-100 dark:border-slate-800">
              <td class="py-2">${x.date}</td>
              <td><span class="px-2 py-0.5 rounded text-xs ${x.kind === 'আয়' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}">${x.kind}</span></td>
              <td>${esc(x.category)}</td>
              <td>${esc(x.desc)}</td>
              <td class="font-bold ${x.kind === 'আয়' ? 'text-emerald-600' : 'text-rose-600'}">${fmt(x.amount)}</td>
            </tr>`).join('')}
        </tbody>
      </table>`
    : `<p class="text-sm text-slate-400">কোনো লেনদেন পাওয়া যায়নি।</p>`;

  renderCharts();
}

// ---------- 7. Search ----------
function runSearch() {
  const q = (document.getElementById('searchQuery')?.value || '').trim().toLowerCase();
  const filter = document.getElementById('searchFilter')?.value || 'all';
  const results = [];

  if (filter === 'all' || filter === 'income') {
    appData.incomes.forEach(i => {
      if (!q || `${i.desc} ${i.category} ${i.date}`.toLowerCase().includes(q)) {
        results.push({ title: i.desc, sub: `আয় • ${i.category} • ${i.date}`, amt: fmt(i.amount), color: 'text-emerald-600' });
      }
    });
  }
  if (filter === 'all' || filter === 'expense') {
    appData.expenses.forEach(e => {
      if (!q || `${e.desc} ${e.category} ${e.date}`.toLowerCase().includes(q)) {
        results.push({ title: e.desc, sub: `খরচ • ${e.category} • ${e.date}`, amt: fmt(e.amount), color: 'text-rose-600' });
      }
    });
  }
  if (filter === 'all' || filter === 'saving') {
    appData.savings.forEach(s => {
      if (!q || `${s.desc} ${s.date}`.toLowerCase().includes(q)) {
        results.push({ title: s.desc, sub: `সঞ্চয় (${s.type === 'deposit' ? 'জমা' : 'উত্তোলন'}) • ${s.date}`, amt: fmt(s.amount), color: 'text-sky-600' });
      }
    });
  }
  if (filter === 'all' || filter === 'loan') {
    appData.receivables.forEach(r => {
      if (!q || `${r.name} ${r.phone} ${r.desc}`.toLowerCase().includes(q)) {
        results.push({ title: r.name, sub: `পাওনা (আমি পাব) • ${r.phone} • ${r.date}`, amt: `বাকি ${fmt(r.total - r.paid)}`, color: 'text-teal-600' });
      }
    });
    appData.payables.forEach(p => {
      if (!q || `${p.name} ${p.phone} ${p.desc}`.toLowerCase().includes(q)) {
        results.push({ title: p.name, sub: `দেনা (দিতে হবে) • ${p.phone} • ${p.date}`, amt: `বাকি ${fmt(p.total - p.paid)}`, color: 'text-amber-600' });
      }
    });
  }

  document.getElementById('searchResults').innerHTML = results.length
    ? results.map(r => `
      <div class="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
        <div>
          <p class="font-semibold text-sm">${esc(r.title)}</p>
          <p class="text-xs text-slate-500">${esc(r.sub)}</p>
        </div>
        <span class="font-bold text-sm ${r.color}">${r.amt}</span>
      </div>
    `).join('')
    : `<p class="text-sm text-slate-400 text-center py-6">কোনো ফলাফল পাওয়া যায়নি।</p>`;
}

// ---------- 8. Settings, Categories, Budget, Backup ----------
function renderSettings() {
  document.getElementById('budgetInput').value = appData.settings.monthlyBudget || 0;
  const now = new Date();
  const curPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const curExp = appData.expenses.filter(e => e.date.startsWith(curPrefix)).reduce((s, x) => s + Number(x.amount), 0);
  const b = Number(appData.settings.monthlyBudget) || 0;
  const pct = b > 0 ? Math.min(100, Math.round((curExp / b) * 100)) : 0;

  document.getElementById('budgetStatusBox').innerHTML = b > 0
    ? `<div class="space-y-1">
        <div class="flex justify-between text-xs"><span>চলতি মাসের খরচ: ${fmt(curExp)}</span><span>বাজেট: ${fmt(b)} (${pct}%)</span></div>
        <div class="w-full h-2.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
          <div class="h-full ${curExp > b ? 'bg-rose-600' : 'bg-emerald-600'}" style="width:${pct}%"></div>
        </div>
      </div>`
    : `<p class="text-xs text-slate-400">কোনো বাজেট নির্ধারণ করা হয়নি।</p>`;

  document.getElementById('expenseCatList').innerHTML = appData.categories.expense.map(c => `
    <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-xs font-semibold">
      ${esc(c)} <button onclick="removeCategory('expense','${esc(c)}')" class="hover:text-rose-900">✕</button>
    </span>
  `).join('');

  document.getElementById('incomeCatList').innerHTML = appData.categories.income.map(c => `
    <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
      ${esc(c)} <button onclick="removeCategory('income','${esc(c)}')" class="hover:text-emerald-900">✕</button>
    </span>
  `).join('');
}

function saveBudget() {
  appData.settings.monthlyBudget = Number(document.getElementById('budgetInput').value) || 0;
  saveData();
  renderAll();
  alert('বাজেট সফলভাবে সংরক্ষিত হয়েছে!');
}

function addCategory(type) {
  const input = document.getElementById(type === 'expense' ? 'newExpenseCat' : 'newIncomeCat');
  const val = input.value.trim();
  if (!val) return;
  if (!appData.categories[type].includes(val)) {
    appData.categories[type].push(val);
    saveData();
    populateCategorySelects();
    renderSettings();
  }
  input.value = '';
}

function removeCategory(type, name) {
  if (appData.categories[type].length <= 1) return alert('অন্তত একটি ক্যাটাগরি থাকতে হবে।');
  appData.categories[type] = appData.categories[type].filter(c => c !== name);
  saveData();
  populateCategorySelects();
  renderSettings();
}

function backupData() {
  const blob = new Blob([JSON.stringify(appData, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `amar-hisab-backup-${todayStr()}.json`;
  a.click();
}

function restoreData(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!parsed.incomes || !parsed.expenses) throw new Error('Invalid');
      appData = parsed;
      saveData();
      alert('ডেটা সফলভাবে রিস্টোর হয়েছে!');
      init();
    } catch {
      alert('সঠিক JSON ব্যাকআপ ফাইল নির্বাচন করুন।');
    }
  };
  reader.readAsText(file);
}

// ---------- Excel & PDF Export ----------
function exportExcel() {
  const wb = XLSX.utils.book_new();
  const s = getGlobalStats();
  const summaryRows = [
    ['হিসাবের বিবরণ', 'টাকার পরিমাণ'],
    ['মোট আয়', s.totalIncome],
    ['মোট খরচ', s.totalExpense],
    ['বর্তমানে হাতে আছে', s.cashInHand],
    ['মোট সঞ্চয়', s.totalSavings],
    ['মোট পাওনা (আমি পাব)', s.totalReceivableAmt],
    ['মোট দেনা (দিতে হবে)', s.totalPayableAmt]
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'সারসংক্ষেপ');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(appData.incomes.map(i => ({ তারিখ: i.date, উৎস: i.category, বিবরণ: i.desc, টাকা: i.amount }))), 'আয়');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(appData.expenses.map(e => ({ তারিখ: e.date, ক্যাটাগরি: e.category, বিবরণ: e.desc, টাকা: e.amount }))), 'খরচ');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(appData.receivables.map(r => ({ নাম: r.name, মোবাইল: r.phone, তারিখ: r.date, মোট: r.total, আদায়: r.paid, বাকি: r.total - r.paid, বিবরণ: r.desc }))), 'পাওনাদার');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(appData.payables.map(p => ({ নাম: p.name, মোবাইল: p.phone, তারিখ: p.date, মোট: p.total, পরিশোধ: p.paid, বাকি: p.total - p.paid, বিবরণ: p.desc }))), 'দেনাদার');
  XLSX.writeFile(wb, `Amar-Hisab-${todayStr()}.xlsx`);
}

function exportPDF() {
  const s = getGlobalStats();
  const year = appData.settings.selectedYear;
  const container = document.getElementById('pdfExportContainer');
  container.classList.remove('hidden');
  container.innerHTML = `
    <div style="font-family:'Hind Siliguri',sans-serif; padding:16px;">
      <h2 style="text-align:center; color:#059669; margin-bottom:4px;">আমার ব্যক্তিগত আর্থিক রিপোর্ট (${year})</h2>
      <p style="text-align:center; font-size:12px; color:#64748b; margin-bottom:16px;">তারিখ: ${todayStr()}</p>
      <table style="width:100%; border-collapse:collapse; font-size:13px; margin-bottom:18px;">
        <tr><td style="border:1px solid #cbd5e1; padding:8px;">মোট আয়</td><td style="border:1px solid #cbd5e1; padding:8px; font-weight:bold;">${fmt(s.totalIncome)}</td></tr>
        <tr><td style="border:1px solid #cbd5e1; padding:8px;">মোট খরচ</td><td style="border:1px solid #cbd5e1; padding:8px; font-weight:bold;">${fmt(s.totalExpense)}</td></tr>
        <tr><td style="border:1px solid #cbd5e1; padding:8px;">বর্তমানে হাতে আছে</td><td style="border:1px solid #cbd5e1; padding:8px; font-weight:bold;">${fmt(s.cashInHand)}</td></tr>
        <tr><td style="border:1px solid #cbd5e1; padding:8px;">মোট সঞ্চয়</td><td style="border:1px solid #cbd5e1; padding:8px; font-weight:bold;">${fmt(s.totalSavings)}</td></tr>
        <tr><td style="border:1px solid #cbd5e1; padding:8px;">মোট পাওনা (আমি পাব)</td><td style="border:1px solid #cbd5e1; padding:8px; font-weight:bold;">${fmt(s.totalReceivableAmt)}</td></tr>
        <tr><td style="border:1px solid #cbd5e1; padding:8px;">মোট দেনা (দিতে হবে)</td><td style="border:1px solid #cbd5e1; padding:8px; font-weight:bold;">${fmt(s.totalPayableAmt)}</td></tr>
      </table>
      <h4 style="margin-bottom:8px;">সাম্প্রতিক আয় ও খরচ</h4>
      <table style="width:100%; border-collapse:collapse; font-size:12px;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="border:1px solid #cbd5e1; padding:6px;">তারিখ</th>
            <th style="border:1px solid #cbd5e1; padding:6px;">ধরন</th>
            <th style="border:1px solid #cbd5e1; padding:6px;">বিবরণ</th>
            <th style="border:1px solid #cbd5e1; padding:6px;">পরিমাণ</th>
          </tr>
        </thead>
        <tbody>
          ${[
            ...appData.incomes.map(i => ({ ...i, kind: 'আয়' })),
            ...appData.expenses.map(e => ({ ...e, kind: 'খরচ' }))
          ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40).map(x => `
            <tr>
              <td style="border:1px solid #cbd5e1; padding:6px;">${x.date}</td>
              <td style="border:1px solid #cbd5e1; padding:6px;">${x.kind}</td>
              <td style="border:1px solid #cbd5e1; padding:6px;">${esc(x.desc)} (${esc(x.category)})</td>
              <td style="border:1px solid #cbd5e1; padding:6px;">${fmt(x.amount)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;

  html2pdf().from(container).set({
    margin: 10,
    filename: `Amar-Hisab-${todayStr()}.pdf`,
    html2canvas: { scale: 2 },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
  }).save().then(() => {
    container.classList.add('hidden');
  });
}

window.addEventListener('DOMContentLoaded', init);
