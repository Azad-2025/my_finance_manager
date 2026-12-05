import React, { useState, useMemo } from 'react';
import {
  Building2,
  Plus,
  Download,
  Filter,
  AlertCircle,
  FileCheck,
  Edit2,
  Trash2,
  Wallet,
  Calendar,
  Coins,
  TrendingDown,
  Info,
  X,
  Banknote,
  Calculator,
  Briefcase,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { useLanguage } from '../context/LanguageContext';
import {
  Transaction,
  SalaryAdvance,
  MonthlySalary,
  OfficeFundSource,
} from '../types/finance';
import { formatBDT, formatDate } from '../utils/formatters';
import { exportOfficeExpensesToPDF, exportSalaryAdvanceStatementToPDF } from '../utils/pdfExport';

interface OfficeExpensesViewProps {
  onOpenAddOfficeExpense: (fundSource?: OfficeFundSource) => void;
  onEditTransaction: (tx: Transaction) => void;
  onOpenReimbursementModal: (tx: Transaction) => void;
}

type PeriodFilterType = 'month' | 'last_month' | 'specific_month' | 'today' | 'week' | 'all';
type FundFilterType = 'all' | 'personal_cash' | 'office_cash';
type MainTabType = 'office_expenses' | 'salary';

/**
 * Calculates today, currentMonth, lastMonth, start of week (Monday), and start of month in Asia/Dhaka (UTC+6)
 */
function getDhakaDateBoundaries() {
  const now = new Date();
  const dhakaDateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now); // e.g. "2026-12-04"

  const [yearStr, monthStr, dayStr] = dhakaDateStr.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10) - 1;
  const day = parseInt(dayStr, 10);

  const today = dhakaDateStr;
  const currentMonth = `${yearStr}-${monthStr}`;
  const startOfMonth = `${yearStr}-${monthStr}-01`;

  const lastMonthDate = new Date(year, month - 1, 1);
  const lastMonth = `${lastMonthDate.getFullYear()}-${String(lastMonthDate.getMonth() + 1).padStart(2, '0')}`;

  const dhakaDate = new Date(year, month, day);
  const dayOfWeek = dhakaDate.getDay();
  const distanceToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const mondayDate = new Date(dhakaDate);
  mondayDate.setDate(dhakaDate.getDate() - distanceToMonday);

  const startOfWeek = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(mondayDate);

  return { today, currentMonth, lastMonth, startOfWeek, startOfMonth };
}

function formatMonthLabel(ym: string, isBn: boolean): string {
  if (ym === 'all') return isBn ? 'সকল মাস' : 'All Months';
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const y = Number(parts[0]);
  const m = Number(parts[1]) - 1;
  if (isNaN(y) || isNaN(m)) return ym;
  const d = new Date(y, m, 1);
  return d.toLocaleDateString(isBn ? 'bn-BD' : 'en-US', {
    month: 'long',
    year: 'numeric',
  });
}

export const OfficeExpensesView: React.FC<OfficeExpensesViewProps> = ({
  onOpenAddOfficeExpense,
  onEditTransaction,
  onOpenReimbursementModal,
}) => {
  const {
    transactions,
    deleteTransaction,
    salaryAdvances,
    salaryAdjustments,
    monthlySalaries,
    addSalaryAdvance,
    updateSalaryAdvance,
    deleteSalaryAdvance,
    deleteSalaryAdjustment,
    addMonthlySalary,
    updateMonthlySalary,
    deleteMonthlySalary,
  } = useFinance();
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const { currentMonth, lastMonth } = useMemo(() => getDhakaDateBoundaries(), []);

  // Navigation Tab: Office Expenses vs Salary (বেতন)
  const [activeTab, setActiveTab] = useState<MainTabType>('office_expenses');

  // Office Expenses Filters (defaulting to current month so only current month entries show)
  const [periodFilter, setPeriodFilter] = useState<PeriodFilterType>('month');
  const [specificOfficeMonth, setSpecificOfficeMonth] = useState<string>(currentMonth);
  const [fundFilter, setFundFilter] = useState<FundFilterType>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [deletingTxId, setDeletingTxId] = useState<string | null>(null);

  // Salary Tab State & Modals
  const [selectedSalaryMonth, setSelectedSalaryMonth] = useState<string>(currentMonth);
  const [isSalaryModalOpen, setIsSalaryModalOpen] = useState(false);
  const [editingMonthlySalary, setEditingMonthlySalary] = useState<MonthlySalary | null>(null);
  const [salMonth, setSalMonth] = useState(currentMonth);
  const [salAmount, setSalAmount] = useState('');
  const [salNotes, setSalNotes] = useState('');
  const [salFormError, setSalFormError] = useState('');
  const [deletingSalaryId, setDeletingSalaryId] = useState<string | null>(null);

  // Salary Advance Modals
  const [isAddAdvanceModalOpen, setIsAddAdvanceModalOpen] = useState(false);
  const [editingAdvance, setEditingAdvance] = useState<SalaryAdvance | null>(null);
  const [deletingAdvanceId, setDeletingAdvanceId] = useState<string | null>(null);
  const [deletingAdjustmentId, setDeletingAdjustmentId] = useState<string | null>(null);

  // Salary Advance Form state
  const [advAmount, setAdvAmount] = useState('');
  const [advDate, setAdvDate] = useState(() => getDhakaDateBoundaries().today);
  const [advPurpose, setAdvPurpose] = useState('');
  const [advReceivedFrom, setAdvReceivedFrom] = useState('Office Manager');
  const [advPaymentMethod, setAdvPaymentMethod] = useState('Cash');
  const [advFormError, setAdvFormError] = useState('');

  // All office expenses
  const officeExpenses = useMemo(() => {
    return transactions.filter((t) => t.type === 'office_expense');
  }, [transactions]);

  // Unique projects for filtering
  const uniqueProjects = useMemo(() => {
    const set = new Set<string>();
    officeExpenses.forEach((t) => {
      if (t.project_name) set.add(t.project_name);
    });
    return Array.from(set);
  }, [officeExpenses]);

  // Period-filtered office expenses (KPI cards reflect the selected timeline)
  const periodOfficeExpenses = useMemo(() => {
    const { today, startOfWeek, currentMonth: curMonth, lastMonth: prevMonth } = getDhakaDateBoundaries();

    return officeExpenses.filter((t) => {
      if (periodFilter === 'today') return t.date === today;
      if (periodFilter === 'week') return t.date >= startOfWeek && t.date <= today;
      if (periodFilter === 'month') return t.date.startsWith(curMonth);
      if (periodFilter === 'last_month') return t.date.startsWith(prevMonth);
      if (periodFilter === 'specific_month') return specificOfficeMonth ? t.date.startsWith(specificOfficeMonth) : true;
      return true;
    });
  }, [officeExpenses, periodFilter, specificOfficeMonth]);

  // Period Totals Split: Own Money vs Office Cash
  const {
    totalExpense,
    ownMoneyTotal,
    officeCashTotal,
    totalReimbursed,
    pendingReimbursement,
    ownMoneyCount,
    officeCashCount,
  } = useMemo(() => {
    let total = 0;
    let ownTotal = 0;
    let officeTotal = 0;
    let ownReimb = 0;
    let ownCount = 0;
    let officeCount = 0;

    periodOfficeExpenses.forEach((t) => {
      const amt = Number(t.amount || 0);
      total += amt;
      if (t.office_fund_source === 'office_cash') {
        officeTotal += amt;
        officeCount += 1;
      } else {
        ownTotal += amt;
        ownReimb += Number(t.reimbursed_amount || 0);
        ownCount += 1;
      }
    });

    return {
      totalExpense: total,
      ownMoneyTotal: ownTotal,
      officeCashTotal: officeTotal,
      totalReimbursed: ownReimb,
      pendingReimbursement: Math.max(0, ownTotal - ownReimb),
      ownMoneyCount: ownCount,
      officeCashCount: officeCount,
    };
  }, [periodOfficeExpenses]);

  // Filtered List based on Period, Fund Source, Status, and Project
  const filteredList = useMemo(() => {
    return periodOfficeExpenses.filter((t) => {
      const source = t.office_fund_source || 'personal_cash';
      if (fundFilter !== 'all' && source !== fundFilter) return false;

      if (statusFilter !== 'all' && t.reimbursement_status !== statusFilter) return false;
      if (projectFilter !== 'all' && t.project_name !== projectFilter) return false;

      return true;
    });
  }, [periodOfficeExpenses, fundFilter, statusFilter, projectFilter]);

  const filteredPeriodTotal = useMemo(() => {
    return filteredList.reduce((acc, t) => acc + Number(t.amount || 0), 0);
  }, [filteredList]);

  // Handler for Office Expenses PDF Export
  const handleExportPDF = () => {
    let periodTitle = 'All Time';
    if (periodFilter === 'today') periodTitle = 'Today';
    else if (periodFilter === 'week') periodTitle = 'This Week (Mon-Sun)';
    else if (periodFilter === 'month') periodTitle = `This Month (${formatMonthLabel(currentMonth, false)})`;
    else if (periodFilter === 'last_month') periodTitle = `Last Month (${formatMonthLabel(lastMonth, false)})`;
    else if (periodFilter === 'specific_month') periodTitle = formatMonthLabel(specificOfficeMonth, false);

    const filtOwn = filteredList
      .filter((t) => t.office_fund_source !== 'office_cash')
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    const filtOffice = filteredList
      .filter((t) => t.office_fund_source === 'office_cash')
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    const filtReimb = filteredList
      .filter((t) => t.office_fund_source !== 'office_cash')
      .reduce((s, t) => s + Number(t.reimbursed_amount || 0), 0);

    exportOfficeExpensesToPDF(filteredList, {
      periodTitle,
      totalExpense: filtOwn + filtOffice,
      totalReimbursed: filtReimb,
      pendingReimbursement: Math.max(0, filtOwn - filtReimb),
      ownMoneyTotal: filtOwn,
      officeCashTotal: filtOffice,
    });
  };

  // =========================================================================
  // SALARY TAB RECONCILIATION LOGIC (বেতন ও মাসিক কস্টিং হিসাব)
  // =========================================================================
  const availableSalaryMonths = useMemo(() => {
    const set = new Set<string>([currentMonth, lastMonth]);
    monthlySalaries.forEach((m) => {
      if (m.salary_month) set.add(m.salary_month);
    });
    salaryAdvances.forEach((a) => {
      if (a.date && a.date.length >= 7) set.add(a.date.slice(0, 7));
    });
    transactions.forEach((t) => {
      if (t.date && t.date.length >= 7) {
        set.add(t.date.slice(0, 7));
      }
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [currentMonth, lastMonth, monthlySalaries, salaryAdvances, transactions]);

  // Records filtered strictly by selectedSalaryMonth
  const periodMonthlySalaries = useMemo(() => {
    if (selectedSalaryMonth === 'all') return monthlySalaries;
    return monthlySalaries.filter((m) => m.salary_month === selectedSalaryMonth);
  }, [monthlySalaries, selectedSalaryMonth]);

  // All own-money office expenses in the selected month (shows full monthly costing, paid + pending)
  const periodOwnOfficeExpenses = useMemo(() => {
    return officeExpenses.filter((t) => {
      if (t.office_fund_source === 'office_cash') return false;
      if (selectedSalaryMonth === 'all') return true;
      return t.date.startsWith(selectedSalaryMonth);
    });
  }, [officeExpenses, selectedSalaryMonth]);

  // All office-cash expenses in the selected month (for full monthly costing visibility)
  const periodOfficeCashExpenses = useMemo(() => {
    return officeExpenses.filter((t) => {
      if (t.office_fund_source !== 'office_cash') return false;
      if (selectedSalaryMonth === 'all') return true;
      return t.date.startsWith(selectedSalaryMonth);
    });
  }, [officeExpenses, selectedSalaryMonth]);

  // Personal expenses in the selected month (for complete monthly spending overview)
  const periodPersonalExpenseTotal = useMemo(() => {
    return transactions
      .filter((t) => {
        if (t.type !== 'personal_expense') return false;
        if (selectedSalaryMonth === 'all') return true;
        return t.date.startsWith(selectedSalaryMonth);
      })
      .reduce((sum, t) => sum + Number(t.amount || 0), 0);
  }, [transactions, selectedSalaryMonth]);

  const periodSalaryAdvances = useMemo(() => {
    if (selectedSalaryMonth === 'all') return salaryAdvances;
    return salaryAdvances.filter((a) => a.date.startsWith(selectedSalaryMonth));
  }, [salaryAdvances, selectedSalaryMonth]);

  // Exact 5-step Salary Formula + Monthly Costing Totals
  const salaryCalculation = useMemo(() => {
    const baseSalary = periodMonthlySalaries.reduce((sum, s) => sum + Number(s.amount || 0), 0);

    let ownOfficeSpentTotal = 0;
    let ownOfficeReimbursedTotal = 0;
    let ownOfficeExpenseTotal = 0;

    periodOwnOfficeExpenses.forEach((t) => {
      const amt = Number(t.amount || 0);
      const reimb = Number(t.reimbursed_amount || 0);
      ownOfficeSpentTotal += amt;
      ownOfficeReimbursedTotal += reimb;
      ownOfficeExpenseTotal += Math.max(0, amt - reimb);
    });

    const officeCashTotal = periodOfficeCashExpenses.reduce((sum, t) => sum + Number(t.amount || 0), 0);
    const totalOfficeCosting = ownOfficeSpentTotal + officeCashTotal;
    const grossPayable = baseSalary + ownOfficeExpenseTotal;
    const totalAdvances = periodSalaryAdvances.reduce((sum, a) => sum + Number(a.amount || 0), 0);
    const totalPaidOrReceived = totalAdvances + ownOfficeReimbursedTotal;
    const netRemaining = grossPayable - totalAdvances;

    return {
      baseSalary,
      ownOfficeSpentTotal,
      ownOfficeReimbursedTotal,
      ownOfficeExpenseTotal,
      officeCashTotal,
      totalOfficeCosting,
      personalExpenseTotal: periodPersonalExpenseTotal,
      grossPayable,
      totalAdvances,
      totalPaidOrReceived,
      netRemaining,
    };
  }, [
    periodMonthlySalaries,
    periodOwnOfficeExpenses,
    periodOfficeCashExpenses,
    periodPersonalExpenseTotal,
    periodSalaryAdvances,
  ]);

  // Handler for Unified Salary Statement PDF Export
  const handleExportSalaryPDF = () => {
    const monthLabel = formatMonthLabel(selectedSalaryMonth, isBn);
    exportSalaryAdvanceStatementToPDF(periodSalaryAdvances, salaryAdjustments, {
      monthLabel,
      baseSalary: salaryCalculation.baseSalary,
      ownOfficeExpenseTotal: salaryCalculation.ownOfficeExpenseTotal,
      ownOfficeSpentTotal: salaryCalculation.ownOfficeSpentTotal,
      ownOfficeReimbursedTotal: salaryCalculation.ownOfficeReimbursedTotal,
      officeCashTotal: salaryCalculation.officeCashTotal,
      grossSalaryPayable: salaryCalculation.grossPayable,
      totalAdvanceReceived: salaryCalculation.totalAdvances,
      totalSalaryAdjusted: salaryAdjustments.reduce((s, a) => s + Number(a.amount || 0), 0),
      outstandingAdvance: Math.max(0, salaryCalculation.totalAdvances - salaryCalculation.grossPayable),
      netRemainingSalary: salaryCalculation.netRemaining,
      monthlySalaries: periodMonthlySalaries,
      ownOfficeExpenses: periodOwnOfficeExpenses,
      officeCashExpenses: periodOfficeCashExpenses,
    });
  };

  // Monthly Salary Modal handlers
  const handleOpenAddMonthlySalary = () => {
    setEditingMonthlySalary(null);
    setSalMonth(selectedSalaryMonth === 'all' ? currentMonth : selectedSalaryMonth);
    setSalAmount('');
    setSalNotes('');
    setSalFormError('');
    setIsSalaryModalOpen(true);
  };

  const handleOpenEditMonthlySalary = (item: MonthlySalary) => {
    setEditingMonthlySalary(item);
    setSalMonth(item.salary_month);
    setSalAmount(String(item.amount));
    setSalNotes(item.notes || '');
    setSalFormError('');
    setIsSalaryModalOpen(true);
  };

  const handleSaveMonthlySalary = async (e: React.FormEvent) => {
    e.preventDefault();
    setSalFormError('');
    const amt = parseFloat(salAmount);
    if (!amt || isNaN(amt) || amt <= 0) {
      setSalFormError(isBn ? 'দয়া করে সঠিক বেতনের পরিমাণ লিখুন' : 'Please enter a valid salary amount greater than 0');
      return;
    }
    if (!salMonth) {
      setSalFormError(isBn ? 'দয়া করে মাস নির্বাচন করুন' : 'Please select a salary month');
      return;
    }

    try {
      if (editingMonthlySalary) {
        await updateMonthlySalary({
          ...editingMonthlySalary,
          salary_month: salMonth,
          amount: amt,
          notes: salNotes.trim() || undefined,
        });
      } else {
        await addMonthlySalary({
          salary_month: salMonth,
          amount: amt,
          notes: salNotes.trim() || undefined,
        });
      }
      setSelectedSalaryMonth(salMonth);
      setIsSalaryModalOpen(false);
      setEditingMonthlySalary(null);
    } catch (err: any) {
      setSalFormError(err.message || 'Failed to save monthly salary');
    }
  };

  // Salary advance handlers
  const handleOpenAddAdvance = () => {
    setEditingAdvance(null);
    setAdvAmount('');
    setAdvDate(getDhakaDateBoundaries().today);
    setAdvPurpose('');
    setAdvReceivedFrom('Office Manager');
    setAdvPaymentMethod('Cash');
    setAdvFormError('');
    setIsAddAdvanceModalOpen(true);
  };

  const handleSaveSalaryAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdvFormError('');
    const amt = parseFloat(advAmount);
    if (!amt || isNaN(amt) || amt <= 0) {
      setAdvFormError(isBn ? 'সঠিক টাকার পরিমাণ দিন' : 'Please enter a valid amount greater than 0');
      return;
    }
    if (!advPurpose.trim()) {
      setAdvFormError(isBn ? 'উদ্দেশ্য বা বিবরণ লিখুন' : 'Please enter a purpose or note');
      return;
    }

    try {
      if (editingAdvance) {
        await updateSalaryAdvance({
          ...editingAdvance,
          amount: amt,
          date: advDate,
          purpose: advPurpose.trim(),
          received_from: advReceivedFrom.trim() || 'Office Manager',
          payment_method: advPaymentMethod,
        });
        setEditingAdvance(null);
      } else {
        await addSalaryAdvance({
          amount: amt,
          date: advDate,
          purpose: advPurpose.trim(),
          received_from: advReceivedFrom.trim() || 'Office Manager',
          payment_method: advPaymentMethod,
        });
      }
      setIsAddAdvanceModalOpen(false);
    } catch (err: any) {
      setAdvFormError(err.message || 'Error saving salary advance');
    }
  };

  const handleOpenEditAdvance = (adv: SalaryAdvance) => {
    setEditingAdvance(adv);
    setAdvAmount(String(adv.amount));
    setAdvDate(adv.date);
    setAdvPurpose(adv.purpose);
    setAdvReceivedFrom(adv.received_from);
    setAdvPaymentMethod(adv.payment_method);
    setAdvFormError('');
    setIsAddAdvanceModalOpen(true);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      {/* Top Segmented Navigation Tabs */}
      <div className="flex items-center gap-2 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-800 max-w-md">
        <button
          type="button"
          onClick={() => setActiveTab('office_expenses')}
          className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs sm:text-sm font-bold transition ${
            activeTab === 'office_expenses'
              ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Building2 className="w-4 h-4 shrink-0" />
          <span>{isBn ? 'অফিস খরচ' : 'Office Expenses'}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('salary')}
          className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs sm:text-sm font-bold transition ${
            activeTab === 'salary'
              ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Wallet className="w-4 h-4 shrink-0" />
          <span>{isBn ? 'বেতন' : 'Salary'}</span>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: OFFICE EXPENSES MANAGEMENT (Own Money vs Office Cash) */}
      {/* ========================================================================= */}
      {activeTab === 'office_expenses' && (
        <div className="space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Building2 className="w-5 h-5 text-amber-500" />
                <span>{isBn ? 'অফিস খরচ ব্যবস্থাপনা' : 'Office Expense Management'}</span>
              </h2>
              <p className="text-xs text-slate-500">
                {isBn
                  ? 'নিজের টাকায় অফিস খরচ (বেতন/বিলে প্রাপ্য) এবং অফিসের টাকায় অফিস খরচ আলাদাভাবে পরিচালনা করুন'
                  : 'Track own-money reimbursable expenses separately from expenses paid with office cash'}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap self-stretch sm:self-auto">
              <button
                type="button"
                onClick={handleExportPDF}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 transition active:scale-95 shadow-xs"
                title={isBn ? 'পিডিএফ রিপোর্ট ডাউনলোড করুন' : 'Download clean PDF report'}
              >
                <Download className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>{isBn ? 'এক্সপোর্ট (PDF)' : 'Export (PDF)'}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenAddOfficeExpense('office_cash')}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-sm transition active:scale-95"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isBn ? 'অফিসের টাকায় খরচ' : 'Office Cash Expense'}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenAddOfficeExpense('personal_cash')}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm transition active:scale-95"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isBn ? 'নিজের টাকায় খরচ' : 'Own Money Expense'}</span>
              </button>
            </div>
          </div>

          {/* 4 Summary KPI Cards (Strictly reflects selected timeline) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
              <span className="text-[11px] font-semibold text-slate-500">
                {isBn ? 'মোট অফিস খরচ' : 'Total Office Expenses'}
              </span>
              <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                {formatBDT(totalExpense)}
              </div>
              <span className="text-[10px] text-slate-400">
                {isBn ? `${periodOfficeExpenses.length}টি ভাউচার রসিদ` : `${periodOfficeExpenses.length} office entries`}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/60 shadow-xs">
              <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                {isBn ? 'নিজের টাকায় অফিস খরচ' : 'Own-Money Office Expenses'}
              </span>
              <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
                {formatBDT(ownMoneyTotal)}
              </div>
              <span className="text-[10px] text-amber-700/80 dark:text-amber-400/80">
                {isBn ? `${ownMoneyCount}টি এন্ট্রি · বেতন/বিলে যোগ হবে` : `${ownMoneyCount} entries · Reimbursable`}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-sky-50/60 dark:bg-sky-950/20 border border-sky-200 dark:border-sky-900/60 shadow-xs">
              <span className="text-[11px] font-bold text-sky-800 dark:text-sky-300">
                {isBn ? 'অফিসের টাকায় অফিস খরচ' : 'Office-Cash Expenses'}
              </span>
              <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-sky-600 dark:text-sky-400 mt-1">
                {formatBDT(officeCashTotal)}
              </div>
              <span className="text-[10px] text-sky-700/80 dark:text-sky-400/80">
                {isBn ? `${officeCashCount}টি এন্ট্রি · অফিস ফান্ড থেকে ব্যয়` : `${officeCashCount} entries · Paid from office cash`}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/60 shadow-xs">
              <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                {isBn ? 'বকেয়া পাওনা (নিজের টাকা)' : 'Pending Receivable (Own Money)'}
              </span>
              <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
                {formatBDT(pendingReimbursement)}
              </div>
              <span className="text-[10px] text-emerald-700/80 dark:text-emerald-400/80">
                {isBn
                  ? `পরিশোধিত: ${formatBDT(totalReimbursed)}`
                  : `Already Reimbursed: ${formatBDT(totalReimbursed)}`}
              </span>
            </div>
          </div>

          {/* Filters Strip */}
          <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
            {/* Funding Source Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-semibold text-slate-500 mr-1 flex items-center gap-1">
                  <Briefcase className="w-3.5 h-3.5 text-amber-500" />
                  <span>{isBn ? 'খরচের উৎস:' : 'Fund Source:'}</span>
                </span>
                {(
                  [
                    { key: 'all', labelEn: 'All Expenses', labelBn: 'সকল খরচ' },
                    { key: 'personal_cash', labelEn: 'Own Money', labelBn: 'নিজের টাকায়' },
                    { key: 'office_cash', labelEn: 'Office Cash', labelBn: 'অফিসের টাকায়' },
                  ] as const
                ).map((ft) => (
                  <button
                    key={ft.key}
                    type="button"
                    onClick={() => setFundFilter(ft.key)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
                      fundFilter === ft.key
                        ? ft.key === 'office_cash'
                          ? 'bg-sky-600 text-white shadow-xs'
                          : ft.key === 'personal_cash'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {isBn ? ft.labelBn : ft.labelEn}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              {/* Segmented Period Filter */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-semibold text-slate-500 mr-1 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-amber-500" />
                  <span>{isBn ? 'সময়কাল:' : 'Period:'}</span>
                </span>
                {(
                  [
                    { key: 'month', labelEn: 'This Month', labelBn: 'চলতি মাস' },
                    { key: 'last_month', labelEn: 'Last Month', labelBn: 'গত মাস' },
                    { key: 'specific_month', labelEn: 'Specific Month', labelBn: 'নির্দিষ্ট মাস' },
                    { key: 'today', labelEn: 'Today', labelBn: 'আজকে' },
                    { key: 'week', labelEn: 'This Week', labelBn: 'এই সপ্তাহ' },
                    { key: 'all', labelEn: 'All Time', labelBn: 'সব সময়' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setPeriodFilter(tab.key)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition active:scale-95 ${
                      periodFilter === tab.key
                        ? 'bg-amber-500 text-white shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {isBn ? tab.labelBn : tab.labelEn}
                  </button>
                ))}

                {periodFilter === 'specific_month' && (
                  <input
                    type="month"
                    value={specificOfficeMonth}
                    onChange={(e) => setSpecificOfficeMonth(e.target.value || currentMonth)}
                    className="px-2.5 py-1 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/60 dark:bg-slate-950 text-xs font-bold text-slate-800 dark:text-slate-200 focus:outline-hidden focus:ring-2 focus:ring-amber-500"
                  />
                )}
              </div>

              {/* Status and Project Dropdown Filters */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5 text-slate-400" />
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-700 dark:text-slate-300 font-medium"
                  >
                    <option value="all">{isBn ? 'সব স্ট্যাটাস' : 'All Statuses'}</option>
                    <option value="Not Submitted">{isBn ? 'জমা দেওয়া হয়নি' : 'Not Submitted'}</option>
                    <option value="Submitted">{isBn ? 'জমা দেওয়া হয়েছে' : 'Submitted'}</option>
                    <option value="Partially Reimbursed">{isBn ? 'আংশিক পরিশোধিত' : 'Partially Reimbursed'}</option>
                    <option value="Fully Reimbursed">{isBn ? 'সম্পূর্ণ পরিশোধিত' : 'Fully Reimbursed'}</option>
                  </select>
                </div>

                {uniqueProjects.length > 0 && (
                  <select
                    value={projectFilter}
                    onChange={(e) => setProjectFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-700 dark:text-slate-300 font-medium"
                  >
                    <option value="all">{isBn ? 'সব প্রজেক্ট' : 'All Projects'}</option>
                    {uniqueProjects.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {(periodFilter !== 'all' || fundFilter !== 'all') && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
                <span>
                  {isBn ? 'ফিল্টারকৃত মোট খরচ:' : 'Filtered Office Expense Total:'}{' '}
                  <strong className="text-amber-600 dark:text-amber-400 font-mono tabular-nums">
                    {formatBDT(filteredPeriodTotal)}
                  </strong>
                </span>
                <span className="text-[11px] text-slate-400">
                  {filteredList.length} {isBn ? 'টি এন্ট্রি' : 'entries'}
                </span>
              </div>
            )}
          </div>

          {/* Office Expenses Records List */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
            {filteredList.map((tx) => {
              const isOfficeCash = tx.office_fund_source === 'office_cash';
              const reimbursedAmount = Number(tx.reimbursed_amount || 0);
              const pendingThis = isOfficeCash ? 0 : Math.max(0, tx.amount - reimbursedAmount);
              const isFully = tx.reimbursement_status === 'Fully Reimbursed';

              return (
                <div
                  key={tx.id}
                  className="p-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                        {tx.description}
                      </span>

                      {/* Fund Source Badge */}
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                          isOfficeCash
                            ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/80 dark:text-sky-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300'
                        }`}
                      >
                        {isOfficeCash
                          ? isBn
                            ? 'অফিসের টাকায়'
                            : 'Office Cash'
                          : isBn
                          ? 'নিজের টাকায়'
                          : 'Own Money'}
                      </span>

                      {!isOfficeCash && (
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-md shrink-0 ${
                            isFully
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300'
                              : tx.reimbursement_status === 'Partially Reimbursed'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {tx.reimbursement_status}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 mt-1">
                      <span className="font-medium text-amber-600 dark:text-amber-400">{tx.category}</span>
                      {tx.project_name && (
                        <>
                          <span>·</span>
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            {isBn ? 'প্রজেক্ট:' : 'Project:'} {tx.project_name}
                          </span>
                        </>
                      )}
                      <span>·</span>
                      <span>{tx.payment_method}</span>
                      {tx.account_name && (
                        <>
                          <span>·</span>
                          <span>{isBn ? 'অ্যাকাউন্ট:' : 'Account:'} {tx.account_name}</span>
                        </>
                      )}
                      <span>·</span>
                      <span>{formatDate(tx.date)}</span>
                    </div>

                    {!isOfficeCash ? (
                      <div className="mt-2 flex items-center gap-3 text-xs">
                        <span className="text-slate-500">
                          {isBn ? 'পরিশোধিত:' : 'Reimbursed:'}{' '}
                          <strong className="text-emerald-600 font-mono tabular-nums">
                            {formatBDT(reimbursedAmount)}
                          </strong>
                        </span>
                        <span className="text-slate-400">|</span>
                        <span className="text-slate-500">
                          {isBn ? 'বকেয়া দাবি:' : 'Pending Claim:'}{' '}
                          <strong className="text-amber-600 font-mono tabular-nums">
                            {formatBDT(pendingThis)}
                          </strong>
                        </span>
                      </div>
                    ) : (
                      <div className="mt-1.5 text-[11px] text-sky-600 dark:text-sky-400 font-medium">
                        {isBn
                          ? 'অফিসের ফান্ড থেকে খরচ — বেতন বা ব্যক্তিগত পাওনায় যোগ হবে না'
                          : 'Paid via Office Cash — Excluded from personal reimbursement & salary payable'}
                      </div>
                    )}

                    {tx.notes && <p className="text-[11px] text-slate-400 italic mt-1">"{tx.notes}"</p>}
                  </div>

                  {/* Actions & Amount */}
                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800">
                    <div className="text-left sm:text-right">
                      <div
                        className={`text-sm sm:text-base font-bold font-mono tabular-nums ${
                          isOfficeCash
                            ? 'text-sky-600 dark:text-sky-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {formatBDT(tx.amount)}
                      </div>
                    </div>

                    {!isOfficeCash && !isFully && pendingThis > 0 && (
                      <button
                        type="button"
                        onClick={() => onOpenReimbursementModal(tx)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs transition active:scale-95"
                        title={isBn ? 'রিইমবার্সমেন্ট পেমেন্ট রেকর্ড করুন' : 'Record reimbursement payment'}
                      >
                        <FileCheck className="w-3.5 h-3.5" />
                        <span>{isBn ? 'ক্লেম ক্লিয়ার' : 'Clear Claim'}</span>
                      </button>
                    )}

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onEditTransaction(tx)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition"
                        title={isBn ? 'সম্পাদনা' : 'Edit'}
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingTxId(tx.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 transition"
                        title={isBn ? 'মুছে ফেলুন' : 'Delete'}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {filteredList.length === 0 && (
              <div className="p-12 text-center text-xs text-slate-400">
                {isBn ? 'কোন অফিস খরচের রেকর্ড পাওয়া যায়নি।' : 'No office expenses recorded under this filter.'}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: SALARY & OFFICE EXPENSE RECONCILIATION (বেতন) */}
      {/* ========================================================================= */}
      {activeTab === 'salary' && (
        <div className="space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Wallet className="w-5 h-5 text-emerald-500" />
                <span>{isBn ? 'বেতন ও হিসাব সমন্বয়' : 'Salary & Advance Reconciliation'}</span>
              </h2>
              <p className="text-xs text-slate-500">
                {isBn
                  ? 'মাসিক মূল বেতন + নিজের টাকায় অফিস খরচ − অগ্রিম বেতন গ্রহণ = অবশিষ্ট প্রাপ্য নিট বেতন'
                  : 'Monthly Base Salary + Own-Money Office Expenses − Salary Advances = Net Salary Payable'}
              </p>
            </div>
            <div className="flex items-center gap-2 self-stretch sm:self-auto flex-wrap">
              <button
                type="button"
                onClick={handleExportSalaryPDF}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 transition active:scale-95 shadow-xs"
                title={isBn ? 'বেতন ও অফিস খরচের সম্পূর্ণ পিডিএফ ডাউনলোড করুন' : 'Download Salary Statement PDF'}
              >
                <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>{isBn ? 'এক্সপোর্ট (PDF)' : 'Export (PDF)'}</span>
              </button>
              <button
                type="button"
                onClick={handleOpenAddMonthlySalary}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 text-white text-xs font-bold shadow-sm transition active:scale-95"
              >
                <Banknote className="w-4 h-4" />
                <span>{isBn ? '+ মাসিক বেতন যোগ করুন' : '+ Add Monthly Salary'}</span>
              </button>
              <button
                type="button"
                onClick={handleOpenAddAdvance}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition active:scale-95"
              >
                <Plus className="w-4 h-4" />
                <span>{isBn ? '+ অগ্রিম বেতন গ্রহণ' : '+ Add Salary Advance'}</span>
              </button>
            </div>
          </div>

          {/* Month Filter Selector: Current Month, Last Month, Specific Month & All Months */}
          <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300 mr-1 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-emerald-500" />
                  <span>{isBn ? 'মাস নির্বাচন:' : 'Select Month:'}</span>
                </span>

                <button
                  type="button"
                  onClick={() => setSelectedSalaryMonth(currentMonth)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
                    selectedSalaryMonth === currentMonth
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {isBn ? 'চলতি মাস' : 'This Month'}
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedSalaryMonth(lastMonth)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
                    selectedSalaryMonth === lastMonth
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {isBn ? 'গত মাস' : 'Last Month'}
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedSalaryMonth('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
                    selectedSalaryMonth === 'all'
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {isBn ? 'সকল মাস' : 'All Months'}
                </button>
              </div>

              {/* Specific Month Picker (any custom YYYY-MM or recorded month dropdown) */}
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-[11px] font-semibold text-slate-500">
                  {isBn ? 'নির্দিষ্ট মাস:' : 'Specific Month:'}
                </label>
                <input
                  type="month"
                  value={selectedSalaryMonth === 'all' ? currentMonth : selectedSalaryMonth}
                  onChange={(e) => {
                    if (e.target.value) setSelectedSalaryMonth(e.target.value);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-slate-950 text-xs font-bold text-slate-800 dark:text-slate-200 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
                <select
                  value={selectedSalaryMonth}
                  onChange={(e) => setSelectedSalaryMonth(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-slate-700 dark:text-slate-300 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                >
                  {availableSalaryMonths.map((m) => (
                    <option key={m} value={m}>
                      {formatMonthLabel(m, isBn)}
                    </option>
                  ))}
                  <option value="all">{isBn ? 'সকল মাস (সর্বমোট)' : 'All Months (Combined)'}</option>
                </select>
              </div>
            </div>
          </div>

          {/* NET SALARY RECONCILIATION FORMULA CARD */}
          <div className="p-5 rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 text-white border border-slate-800 shadow-md space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Calculator className="w-5 h-5 text-emerald-400" />
                <div>
                  <h3 className="text-sm font-bold">
                    {isBn
                      ? `মাসিক বেতন ও হিসাব ফর্মুলা (${formatMonthLabel(selectedSalaryMonth, isBn)})`
                      : `Net Salary Reconciliation (${formatMonthLabel(selectedSalaryMonth, isBn)})`}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {isBn
                      ? 'মূল বেতন + নিজের টাকায় বকেয়া অফিস খরচ − অগ্রিম গ্রহণ = অবশিষ্ট প্রাপ্য'
                      : 'Base Salary + Unpaid Own-Money Office Expense − Advances = Net Payable'}
                  </p>
                </div>
              </div>
              <span className="self-start sm:self-center text-xs font-mono font-bold px-3 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                {selectedSalaryMonth === 'all' ? (isBn ? 'সর্বমোট' : 'All Time') : formatMonthLabel(selectedSalaryMonth, isBn)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {/* Step 1: Base Salary */}
              <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
                <span className="text-[10px] font-semibold text-slate-300 block">
                  {isBn ? '১. মাসিক মূল বেতন' : '1. Base Salary'}
                </span>
                <div className="text-lg font-bold font-mono tabular-nums text-white mt-1">
                  {formatBDT(salaryCalculation.baseSalary)}
                </div>
                <span className="text-[10px] text-slate-400">
                  {periodMonthlySalaries.length} {isBn ? 'টি এন্ট্রি' : 'entry'}
                </span>
              </div>

              {/* Step 2: + Own Office Expense */}
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30">
                <span className="text-[10px] font-semibold text-amber-300 block">
                  {isBn ? '২. (+) নিজের টাকায় অফিস খরচ' : '2. (+) Own Office Expense'}
                </span>
                <div className="text-lg font-bold font-mono tabular-nums text-amber-400 mt-1">
                  + {formatBDT(salaryCalculation.ownOfficeExpenseTotal)}
                </div>
                <span className="text-[10px] text-amber-200/70">
                  {isBn ? 'অফিসের টাকায় খরচ বাদে' : 'Excludes office cash'}
                </span>
              </div>

              {/* Step 3: = Gross Payable */}
              <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
                <span className="text-[10px] font-semibold text-slate-300 block">
                  {isBn ? '৩. (=) মোট প্রাপ্য বেতন' : '3. (=) Gross Payable'}
                </span>
                <div className="text-lg font-bold font-mono tabular-nums text-sky-300 mt-1">
                  {formatBDT(salaryCalculation.grossPayable)}
                </div>
                <span className="text-[10px] text-slate-400">
                  {isBn ? 'বেতন + বকেয়া খরচ' : 'Salary + Unpaid Exp'}
                </span>
              </div>

              {/* Step 4: - Advances Taken */}
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30">
                <span className="text-[10px] font-semibold text-rose-300 block">
                  {isBn ? '৪. (−) অগ্রিম বেতন গ্রহণ' : '4. (−) Salary Advances'}
                </span>
                <div className="text-lg font-bold font-mono tabular-nums text-rose-400 mt-1">
                  − {formatBDT(salaryCalculation.totalAdvances)}
                </div>
                <span className="text-[10px] text-rose-200/70">
                  {periodSalaryAdvances.length} {isBn ? 'বার গৃহীত' : 'advances'}
                </span>
              </div>

              {/* Step 5: = Net Remaining Payable */}
              <div
                className={`p-3.5 rounded-xl border ${
                  salaryCalculation.netRemaining >= 0
                    ? 'bg-emerald-500/20 border-emerald-400/50'
                    : 'bg-rose-500/20 border-rose-400/50'
                }`}
              >
                <span className="text-[10px] font-bold text-emerald-200 block">
                  {salaryCalculation.netRemaining >= 0
                    ? isBn
                      ? '৫. (=) অবশিষ্ট প্রাপ্য নিট বেতন'
                      : '5. (=) Net Remaining Salary'
                    : isBn
                    ? '৫. (=) অতিরিক্ত অগ্রিম গ্রহণ'
                    : '5. (=) Excess Advance Taken'}
                </span>
                <div
                  className={`text-xl font-extrabold font-mono tabular-nums mt-1 ${
                    salaryCalculation.netRemaining >= 0 ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {formatBDT(salaryCalculation.netRemaining)}
                </div>
                <span className="text-[10px] text-emerald-100/80">
                  {isBn ? 'চূড়ান্ত প্রাপ্য হিসাব' : 'Final balance due'}
                </span>
              </div>
            </div>
          </div>

          {/* Monthly Costing, Paid & Receivable Snapshot */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
              <span className="text-[11px] font-semibold text-slate-500 block">
                {isBn ? 'ঐ মাসের মোট অফিস কস্টিং' : 'Monthly Office Costing'}
              </span>
              <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                {formatBDT(salaryCalculation.totalOfficeCosting)}
              </div>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                {isBn
                  ? `নিজের: ${formatBDT(salaryCalculation.ownOfficeSpentTotal)} · অফিস: ${formatBDT(salaryCalculation.officeCashTotal)}`
                  : `Own: ${formatBDT(salaryCalculation.ownOfficeSpentTotal)} · Office: ${formatBDT(salaryCalculation.officeCashTotal)}`}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
              <span className="text-[11px] font-semibold text-slate-500 block">
                {isBn ? 'ঐ মাসে নিজের মোট খরচ' : 'Own Spending This Month'}
              </span>
              <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
                {formatBDT(salaryCalculation.ownOfficeSpentTotal + salaryCalculation.personalExpenseTotal)}
              </div>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                {isBn
                  ? `অফিস: ${formatBDT(salaryCalculation.ownOfficeSpentTotal)} · ব্যক্তিগত: ${formatBDT(salaryCalculation.personalExpenseTotal)}`
                  : `Office: ${formatBDT(salaryCalculation.ownOfficeSpentTotal)} · Personal: ${formatBDT(salaryCalculation.personalExpenseTotal)}`}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
              <span className="text-[11px] font-semibold text-slate-500 block">
                {isBn ? 'অফিস থেকে দিয়েছে (পরিশোধিত)' : 'Total Received from Office'}
              </span>
              <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-1">
                {formatBDT(salaryCalculation.totalPaidOrReceived)}
              </div>
              <span className="text-[10px] text-slate-400 block mt-0.5">
                {isBn
                  ? `অগ্রিম: ${formatBDT(salaryCalculation.totalAdvances)} · বিল: ${formatBDT(salaryCalculation.ownOfficeReimbursedTotal)}`
                  : `Advance: ${formatBDT(salaryCalculation.totalAdvances)} · Reimb: ${formatBDT(salaryCalculation.ownOfficeReimbursedTotal)}`}
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 shadow-xs">
              <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 block">
                {salaryCalculation.netRemaining >= 0
                  ? isBn
                    ? 'এখনো পাবো (অবশিষ্ট প্রাপ্য)'
                    : 'Net Still Receivable'
                  : isBn
                  ? 'অতিরিক্ত অগ্রিম নেওয়া'
                  : 'Excess Advance Taken'}
              </span>
              <div
                className={`text-lg sm:text-xl font-extrabold font-mono tabular-nums mt-1 ${
                  salaryCalculation.netRemaining >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatBDT(Math.abs(salaryCalculation.netRemaining))}
              </div>
              <span className="text-[10px] text-emerald-700/80 dark:text-emerald-400/80 block mt-0.5">
                {formatMonthLabel(selectedSalaryMonth, isBn)}
              </span>
            </div>
          </div>

          {/* Info Note */}
          <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
            <Info className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              {isBn
                ? 'এখানে শুধুমাত্র "নিজের টাকায় অফিস খরচ" (যেগুলো এখনো আলাদাভাবে পরিশোধ হয়নি) আপনার মাসিক মূল বেতনের সাথে যোগ হয় এবং "অফিসের টাকায় খরচ" বাদ থাকে। মোট প্রাপ্য থেকে "অগ্রিম বেতন গ্রহণ" বাদ দিয়ে আপনার নিট প্রাপ্য বেতন স্বয়ংক্রিয়ভাবে হিসাব করা হয়।'
                : 'Only unpaid "Own-Money" office expenses are added to your monthly base salary ("Office Cash" expenses are automatically excluded). Salary advances taken are deducted to calculate your exact net remaining salary.'}
            </p>
          </div>

          {/* Three Sections: Monthly Base Salary, Own-Money Office Expense Breakdown, Salary Advances History */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Column 1: Monthly Base Salary Records */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Banknote className="w-4 h-4 text-emerald-500" />
                  <span>{isBn ? 'মাসিক মূল বেতন' : 'Monthly Base Salary'}</span>
                </h3>
                <button
                  type="button"
                  onClick={handleOpenAddMonthlySalary}
                  className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-0.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isBn ? 'যুক্ত করুন' : 'Add'}</span>
                </button>
              </div>

              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {periodMonthlySalaries.map((sal) => (
                  <div
                    key={sal.id}
                    className="p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                        {formatMonthLabel(sal.salary_month, isBn)}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {sal.notes || (isBn ? 'মাসিক মূল বেতন' : 'Monthly Base Salary')}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="text-sm font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatBDT(sal.amount)}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenEditMonthlySalary(sal)}
                        className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        title={isBn ? 'সম্পাদনা' : 'Edit'}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingSalaryId(sal.id)}
                        className="p-1 rounded-lg text-slate-400 hover:text-rose-600"
                        title={isBn ? 'মুছে ফেলুন' : 'Delete'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}

                {periodMonthlySalaries.length === 0 && (
                  <div className="p-8 text-center space-y-2">
                    <p className="text-xs text-slate-400">
                      {isBn ? 'এই মাসের মূল বেতন এখনো যুক্ত করা হয়নি।' : 'No monthly salary set for this period.'}
                    </p>
                    <button
                      type="button"
                      onClick={handleOpenAddMonthlySalary}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isBn ? 'মাসিক বেতন যোগ করুন' : 'Set Monthly Salary'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Column 2: Own-Money Office Expenses Included (Full Monthly Costing) */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-amber-500" />
                  <span>{isBn ? 'নিজের টাকায় অফিস খরচ' : 'Own-Money Office Exp'}</span>
                </h3>
                <span className="text-xs font-mono font-bold text-amber-600 dark:text-amber-400">
                  {formatBDT(salaryCalculation.ownOfficeSpentTotal)}
                </span>
              </div>

              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {periodOwnOfficeExpenses.map((tx) => {
                  const amt = Number(tx.amount || 0);
                  const reimb = Number(tx.reimbursed_amount || 0);
                  const pending = Math.max(0, amt - reimb);
                  const isCleared = pending <= 0;
                  return (
                    <div
                      key={tx.id}
                      className="p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                            {tx.description}
                          </span>
                          <span
                            className={`text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                              isCleared
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300'
                            }`}
                          >
                            {isCleared
                              ? isBn
                                ? 'পরিশোধিত'
                                : 'Paid'
                              : isBn
                              ? 'বকেয়া'
                              : 'Due'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {formatDate(tx.date)} · {tx.category}
                          {reimb > 0 && pending > 0 && (
                            <span className="text-emerald-600 dark:text-emerald-400 ml-1">
                              ({isBn ? `পরিশোধ: ${formatBDT(reimb)}` : `Paid: ${formatBDT(reimb)}`})
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`text-sm font-bold font-mono tabular-nums ${
                            isCleared
                              ? 'text-slate-400 line-through'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {isCleared ? formatBDT(amt) : `+ ${formatBDT(pending)}`}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {periodOwnOfficeExpenses.length === 0 && (
                  <div className="p-8 text-center text-xs text-slate-400">
                    {isBn
                      ? 'এই মাসে নিজের টাকায় অফিস খরচ নেই।'
                      : 'No own-money office expenses in this period.'}
                  </div>
                )}
              </div>
            </div>

            {/* Column 3: Salary Advances Received */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Coins className="w-4 h-4 text-rose-500" />
                  <span>{isBn ? 'অগ্রিম বেতন গ্রহণ' : 'Salary Advances Taken'}</span>
                </h3>
                <button
                  type="button"
                  onClick={handleOpenAddAdvance}
                  className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-0.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isBn ? 'যুক্ত করুন' : 'Add'}</span>
                </button>
              </div>

              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {periodSalaryAdvances.map((adv) => (
                  <div
                    key={adv.id}
                    className="p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                        {adv.purpose}
                      </div>
                      <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500 mt-0.5">
                        <span>{formatDate(adv.date)}</span>
                        <span>·</span>
                        <span>{adv.payment_method}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="text-sm font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                        − {formatBDT(adv.amount)}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenEditAdvance(adv)}
                        className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition"
                        title={isBn ? 'সম্পাদনা' : 'Edit'}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingAdvanceId(adv.id)}
                        className="p-1 rounded-lg text-slate-400 hover:text-rose-600 transition"
                        title={isBn ? 'মুছে ফেলুন' : 'Delete'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}

                {periodSalaryAdvances.length === 0 && (
                  <div className="p-8 text-center text-xs text-slate-400">
                    {isBn ? 'এই মাসে কোনো অগ্রিম বেতন নেওয়া হয়নি।' : 'No salary advances taken in this period.'}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Office-Cash Costing Section for Selected Month */}
          {periodOfficeCashExpenses.length > 0 && (
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-sky-500" />
                  <span>
                    {isBn
                      ? `অফিসের টাকায় অফিস কস্টিং (${formatMonthLabel(selectedSalaryMonth, isBn)})`
                      : `Office-Cash Costing (${formatMonthLabel(selectedSalaryMonth, isBn)})`}
                  </span>
                </h3>
                <span className="text-xs font-mono font-bold text-sky-600 dark:text-sky-400">
                  {formatBDT(salaryCalculation.officeCashTotal)}
                </span>
              </div>

              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {periodOfficeCashExpenses.map((tx) => (
                  <div
                    key={tx.id}
                    className="p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                        {tx.description}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {formatDate(tx.date)} · {tx.category} ·{' '}
                        <span className="text-sky-600 dark:text-sky-400">
                          {isBn ? 'অফিস ফান্ড (বেতনে যোগ হবে না)' : 'Office Cash (Excluded from salary)'}
                        </span>
                      </div>
                    </div>
                    <div className="text-sm font-bold font-mono tabular-nums text-sky-600 dark:text-sky-400 shrink-0">
                      {formatBDT(tx.amount)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Historical Salary Adjustments if any exist */}
          {salaryAdjustments.length > 0 && (
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <TrendingDown className="w-4 h-4 text-emerald-500" />
                  <span>{isBn ? 'পূর্ববর্তী বেতন সমন্বয় রেকর্ড' : 'Historical Salary Adjustments'}</span>
                </h3>
                <span className="text-xs text-slate-400">
                  {salaryAdjustments.length} {isBn ? 'টি রেকর্ড' : 'records'}
                </span>
              </div>

              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {salaryAdjustments.map((adj) => (
                  <div
                    key={adj.id}
                    className="p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs sm:text-sm font-bold text-emerald-600 dark:text-emerald-400">
                          {adj.salary_month}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 font-semibold">
                          {isBn ? 'সমন্বিত' : 'Adjusted'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-1">
                        <span>{formatDate(adj.adjustment_date)}</span>
                        {adj.notes && (
                          <>
                            <span>·</span>
                            <span className="truncate italic">"{adj.notes}"</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-sm font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatBDT(adj.amount)}
                      </div>
                      <button
                        type="button"
                        onClick={() => setDeletingAdjustmentId(adj.id)}
                        className="p-1 rounded-lg text-slate-400 hover:text-rose-600 transition"
                        title={isBn ? 'মুছে ফেলুন' : 'Delete'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: ADD / EDIT MONTHLY BASE SALARY */}
      {/* ========================================================================= */}
      {isSalaryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Banknote className="w-5 h-5 text-emerald-500" />
                <span>
                  {editingMonthlySalary
                    ? isBn
                      ? 'মাসিক বেতন সম্পাদনা'
                      : 'Edit Monthly Salary'
                    : isBn
                    ? 'মাসিক মূল বেতন যোগ করুন'
                    : 'Add Monthly Base Salary'}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsSalaryModalOpen(false);
                  setEditingMonthlySalary(null);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {salFormError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-xs font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{salFormError}</span>
              </div>
            )}

            <form onSubmit={handleSaveMonthlySalary} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {isBn ? 'বেতনের মাস *' : 'Salary Month *'}
                </label>
                <input
                  type="month"
                  required
                  value={salMonth}
                  onChange={(e) => setSalMonth(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {isBn ? 'মাসিক মূল বেতন (BDT / ৳) *' : 'Monthly Base Salary (BDT / ৳) *'}
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  placeholder="13000"
                  value={salAmount}
                  onChange={(e) => setSalAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-sm font-bold font-mono text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {isBn ? 'নোট / বিবরণ (ঐচ্ছিক)' : 'Notes / Description (Optional)'}
                </label>
                <input
                  type="text"
                  placeholder={isBn ? 'যেমন: মূল বেতন / মাসিক স্যালারি' : 'e.g., Base Monthly Salary'}
                  value={salNotes}
                  onChange={(e) => setSalNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setIsSalaryModalOpen(false);
                    setEditingMonthlySalary(null);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition active:scale-95"
                >
                  {editingMonthlySalary
                    ? isBn
                      ? 'আপডেট করুন'
                      : 'Update'
                    : isBn
                    ? 'বেতন সংরক্ষণ করুন'
                    : 'Save Salary'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: ADD / EDIT SALARY ADVANCE */}
      {/* ========================================================================= */}
      {isAddAdvanceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Coins className="w-5 h-5 text-emerald-500" />
                <span>
                  {editingAdvance
                    ? isBn
                      ? 'অগ্রিম বেতন সম্পাদনা'
                      : 'Edit Salary Advance'
                    : isBn
                    ? 'অগ্রিম বেতন গ্রহণ যোগ করুন'
                    : 'Add Salary Advance'}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsAddAdvanceModalOpen(false);
                  setEditingAdvance(null);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {advFormError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-xs font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{advFormError}</span>
              </div>
            )}

            <form onSubmit={handleSaveSalaryAdvance} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {isBn ? 'টাকার পরিমাণ (BDT) *' : 'Advance Amount (BDT) *'}
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  placeholder="5000"
                  value={advAmount}
                  onChange={(e) => setAdvAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-sm font-bold font-mono text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {isBn ? 'গ্রহণের তারিখ *' : 'Received Date *'}
                  </label>
                  <input
                    type="date"
                    required
                    value={advDate}
                    onChange={(e) => setAdvDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {isBn ? 'পেমেন্ট মাধ্যম' : 'Payment Method'}
                  </label>
                  <select
                    value={advPaymentMethod}
                    onChange={(e) => setAdvPaymentMethod(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank">Bank Transfer</option>
                    <option value="bKash">bKash</option>
                    <option value="Nagad">Nagad</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {isBn ? 'কার নিকট হতে প্রাপ্ত' : 'Received From'}
                </label>
                <input
                  type="text"
                  placeholder="Office Manager / HR / Accounts"
                  value={advReceivedFrom}
                  onChange={(e) => setAdvReceivedFrom(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {isBn ? 'উদ্দেশ্য বা নোট *' : 'Purpose / Note *'}
                </label>
                <input
                  type="text"
                  required
                  placeholder={isBn ? 'যেমন: অগ্রিম বেতন / জরুরি প্রয়োজন' : 'e.g., Advance salary, Personal need'}
                  value={advPurpose}
                  onChange={(e) => setAdvPurpose(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddAdvanceModalOpen(false);
                    setEditingAdvance(null);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition active:scale-95"
                >
                  {editingAdvance ? (isBn ? 'আপডেট করুন' : 'Update') : (isBn ? 'সংরক্ষণ করুন' : 'Save Advance')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* DELETE DIALOGS */}
      {/* ========================================================================= */}
      {deletingTxId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {isBn ? 'অফিস খরচ মুছে ফেলবেন?' : 'Delete Office Expense?'}
            </h3>
            <p className="text-xs text-slate-500">
              {isBn
                ? 'এই লেনদেনটি মুছে ফেলা হবে এবং সংশ্লিষ্ট হিসাব সমন্বয় করা হবে।'
                : 'This will remove the transaction and restore account balances.'}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingTxId(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await deleteTransaction(deletingTxId);
                  setDeletingTxId(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition"
              >
                {isBn ? 'মুছে ফেলুন' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {deletingSalaryId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {isBn ? 'মাসিক বেতনের রেকর্ড মুছে ফেলবেন?' : 'Delete Monthly Salary Record?'}
            </h3>
            <p className="text-xs text-slate-500">
              {isBn
                ? 'এটি মুছে ফেললে এই মাসের নিট বেতন হিসাব থেকে এটি বাদ যাবে।'
                : 'This will remove the monthly base salary from your net calculation.'}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingSalaryId(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await deleteMonthlySalary(deletingSalaryId);
                  setDeletingSalaryId(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition"
              >
                {isBn ? 'মুছে ফেলুন' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {deletingAdvanceId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {isBn ? 'অগ্রিম বেতনের রেকর্ড মুছে ফেলবেন?' : 'Delete Salary Advance Record?'}
            </h3>
            <p className="text-xs text-slate-500">
              {isBn
                ? 'এটি বকেয়া অগ্রিম হিসাব থেকে অপসারিত হবে।'
                : 'This record will be removed from your advance balance.'}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingAdvanceId(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await deleteSalaryAdvance(deletingAdvanceId);
                  setDeletingAdvanceId(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition"
              >
                {isBn ? 'মুছে ফেলুন' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {deletingAdjustmentId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {isBn ? 'বেতন সমন্বয় রেকর্ড মুছে ফেলবেন?' : 'Delete Salary Adjustment Record?'}
            </h3>
            <p className="text-xs text-slate-500">
              {isBn
                ? 'এটি মুছে ফেললে সমন্বিত অর্থ পুনরায় বকেয়া অগ্রিমে যোগ হবে।'
                : 'This will revert the deduction back into outstanding advance.'}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingAdjustmentId(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await deleteSalaryAdjustment(deletingAdjustmentId);
                  setDeletingAdjustmentId(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition"
              >
                {isBn ? 'মুছে ফেলুন' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
