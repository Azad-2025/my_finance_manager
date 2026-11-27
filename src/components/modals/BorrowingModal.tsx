import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, User, Phone, Banknote, ChevronDown, Check } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { useLanguage } from '../../context/LanguageContext';
import { getTodayString } from '../../utils/formatters';
import { Borrowing, PaymentMethod } from '../../types/finance';

interface BorrowingModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingBorrowing?: Borrowing | null;
}

export const BorrowingModal: React.FC<BorrowingModalProps> = ({
  isOpen,
  onClose,
  editingBorrowing = null,
}) => {
  const { addBorrowing, updateBorrowing, borrowings } = useFinance();
  const { isBn } = useLanguage();

  const [personName, setPersonName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [borrowedDate, setBorrowedDate] = useState(getTodayString());
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | string>('Cash');
  const [purpose, setPurpose] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const dropdownRef = useRef<HTMLDivElement>(null);

  // Extract unique previous lenders with their saved phone numbers & borrowing count
  const previousLenders = useMemo(() => {
    const map = new Map<string, { name: string; phone?: string; count: number }>();
    borrowings.forEach((b) => {
      const rawName = b.person_name?.trim();
      if (!rawName) return;
      const key = rawName.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        if (!existing.phone && b.phone_number?.trim()) {
          existing.phone = b.phone_number.trim();
        }
      } else {
        map.set(key, {
          name: rawName,
          phone: b.phone_number?.trim() || undefined,
          count: 1,
        });
      }
    });
    return Array.from(map.values());
  }, [borrowings]);

  // Filter suggestions as the user types, or show all if empty / exact match
  const filteredSuggestions = useMemo(() => {
    const q = personName.trim().toLowerCase();
    if (!q) return previousLenders;
    const isExact = previousLenders.some((l) => l.name.toLowerCase() === q);
    if (isExact) return previousLenders;
    return previousLenders.filter(
      (l) => l.name.toLowerCase().includes(q) || (l.phone && l.phone.includes(q))
    );
  }, [previousLenders, personName]);

  useEffect(() => {
    if (editingBorrowing) {
      setPersonName(editingBorrowing.person_name || '');
      setPhoneNumber(editingBorrowing.phone_number || '');
      setBorrowedDate(editingBorrowing.borrowed_date || getTodayString());
      setAmount(editingBorrowing.amount ? editingBorrowing.amount.toString() : '');
      setPaymentMethod(editingBorrowing.payment_method || 'Cash');
      setPurpose(editingBorrowing.purpose || '');
      setDueDate(editingBorrowing.due_date || '');
      setNotes(editingBorrowing.notes || '');
    } else {
      setPersonName('');
      setPhoneNumber('');
      setBorrowedDate(getTodayString());
      setAmount('');
      setPaymentMethod('Cash');
      setPurpose('');
      setDueDate('');
      setNotes('');
    }
    setError('');
    setShowSuggestions(false);
  }, [editingBorrowing, isOpen]);

  // Close suggestions dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!isOpen) return null;

  const handleSelectLender = (lender: { name: string; phone?: string }) => {
    setPersonName(lender.name);
    if (lender.phone) {
      setPhoneNumber(lender.phone);
    }
    setShowSuggestions(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setError(isBn ? 'অনুগ্রহ করে সঠিক পরিমাণ লিখুন।' : 'Please enter a valid positive amount.');
      return;
    }
    if (!personName.trim()) {
      setError(isBn ? 'যার থেকে ধার নিয়েছেন তার নাম লিখুন।' : "Please provide the lender person's name.");
      return;
    }

    setSubmitting(true);
    try {
      if (editingBorrowing) {
        await updateBorrowing({
          ...editingBorrowing,
          person_name: personName.trim(),
          phone_number: phoneNumber.trim() || undefined,
          borrowed_date: borrowedDate,
          amount: numAmount,
          payment_method: paymentMethod,
          purpose: purpose.trim() || undefined,
          due_date: dueDate || undefined,
          notes: notes.trim() || undefined,
        });
      } else {
        await addBorrowing({
          person_name: personName.trim(),
          phone_number: phoneNumber.trim() || undefined,
          borrowed_date: borrowedDate,
          amount: numAmount,
          payment_method: paymentMethod,
          purpose: purpose.trim() || undefined,
          due_date: dueDate || undefined,
          notes: notes.trim() || undefined,
        });
      }
      setSubmitting(false);
      onClose();
    } catch (err: any) {
      setError(err.message || (isBn ? 'রেকর্ড সংরক্ষণ করা যায়নি' : 'Failed to save borrowing record'));
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-8">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-orange-50/50 dark:bg-orange-950/20">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {editingBorrowing
                ? (isBn ? 'ধার নেওয়ার রেকর্ড সম্পাদনা' : 'Edit Borrowing Record')
                : (isBn ? 'ধার গ্রহণ লিপিবদ্ধ করুন (যে টাকা আমি ধার নিয়েছি)' : 'Record Borrowed Money (Debt Liability)')}
            </h3>
            <p className="text-[11px] text-slate-500">
              {isBn
                ? 'ধার নেওয়া দেনা ও কিস্তি পরিশোধ ট্র্যাকিং'
                : 'Track loans received from others to repay in installments'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-600 dark:text-red-400 font-medium">
              {error}
            </div>
          )}

          {/* Person's Name with Previous Lenders Dropdown & Quick-Select Chips */}
          <div ref={dropdownRef} className="relative">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {isBn ? 'যার থেকে ধার নিয়েছেন তার নাম *' : "Borrowed From (Lender's Name) *"}
            </label>
            <div className="relative">
              <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              <input
                type="text"
                required
                placeholder={
                  previousLenders.length > 0
                    ? (isBn ? 'নাম লিখুন অথবা নিচের তালিকা থেকে বেছে নিন' : 'Type name or select from previous lenders')
                    : (isBn ? 'যেমন: ফারুক ভাই, খালেক সাহেব' : 'e.g. Brother Faruk, Uncle Rafiq')
                }
                value={personName}
                onFocus={() => {
                  if (previousLenders.length > 0) setShowSuggestions(true);
                }}
                onChange={(e) => {
                  setPersonName(e.target.value);
                  if (previousLenders.length > 0) setShowSuggestions(true);
                }}
                className={`w-full pl-10 ${
                  previousLenders.length > 0 ? 'pr-9' : 'pr-4'
                } py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-orange-500`}
              />
              {previousLenders.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSuggestions((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-orange-600 dark:hover:text-orange-400 rounded-md transition"
                  title={isBn ? 'আগের ঋণদাতাদের তালিকা দেখুন' : 'Show previous lenders'}
                >
                  <ChevronDown
                    className={`w-4 h-4 transition-transform ${showSuggestions ? 'rotate-180' : ''}`}
                  />
                </button>
              )}
            </div>

            {/* Interactive Dropdown List of Previous Lenders */}
            {showSuggestions && filteredSuggestions.length > 0 && (
              <div className="absolute z-30 left-0 right-0 mt-1.5 max-h-48 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl divide-y divide-slate-100 dark:divide-slate-800">
                <div className="px-3 py-1.5 bg-orange-50/70 dark:bg-orange-950/30 text-[10px] font-bold text-orange-700 dark:text-orange-300 uppercase tracking-wider">
                  {isBn
                    ? `আগের ঋণদাতাদের তালিকা (${filteredSuggestions.length})`
                    : `Previous Lenders (${filteredSuggestions.length})`}
                </div>
                {filteredSuggestions.map((lender) => {
                  const isSelected = personName.trim().toLowerCase() === lender.name.toLowerCase();
                  return (
                    <button
                      key={lender.name}
                      type="button"
                      onClick={() => handleSelectLender(lender)}
                      className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-orange-50 dark:hover:bg-orange-950/30 transition ${
                        isSelected ? 'bg-orange-50/80 dark:bg-orange-950/40' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                          <span>{lender.name}</span>
                          {isSelected && <Check className="w-3.5 h-3.5 text-orange-600 shrink-0" />}
                        </div>
                        {lender.phone && (
                          <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                            {lender.phone}
                          </div>
                        )}
                      </div>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0">
                        {lender.count} {isBn ? 'বার' : 'x'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Quick-Select Name Pills for One-Tap Selection */}
            {previousLenders.length > 0 && (
              <div className="mt-2">
                <span className="text-[10px] font-semibold text-slate-400 block mb-1">
                  {isBn ? 'আগে যাদের থেকে ধার নিয়েছেন (ট্যাপ করে সিলেক্ট করুন):' : 'Quick select previous lenders:'}
                </span>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {previousLenders.map((lender) => {
                    const isSelected =
                      personName.trim().toLowerCase() === lender.name.toLowerCase();
                    return (
                      <button
                        key={lender.name}
                        type="button"
                        onClick={() => handleSelectLender(lender)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                          isSelected
                            ? 'bg-orange-600 text-white border-orange-600 shadow-2xs'
                            : 'bg-orange-50/70 dark:bg-orange-950/30 text-orange-800 dark:text-orange-300 border-orange-200 dark:border-orange-900/60 hover:bg-orange-100 dark:hover:bg-orange-900/50'
                        }`}
                      >
                        <User className="w-3 h-3 shrink-0 opacity-80" />
                        <span>{lender.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Amount & Payment Method (Cash or bKash) */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {isBn ? 'পরিমাণ (৳) *' : 'Amount (BDT / ৳) *'}
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">৳</span>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full pl-8 pr-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white font-mono font-semibold text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {isBn ? 'পেমেন্ট মাধ্যম (ক্যাশ বা বিকাশ) *' : 'Payment Method *'}
              </label>
              <div className="relative">
                <Banknote className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full pl-8 pr-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  <option value="Cash">{isBn ? 'নগদ (Cash)' : 'Cash'}</option>
                  <option value="bKash">{isBn ? 'বিকাশ (bKash)' : 'bKash'}</option>
                  <option value="Nagad">{isBn ? 'নগদ (Nagad)' : 'Nagad'}</option>
                  <option value="Bank Transfer">{isBn ? 'ব্যাংক একাউন্ট' : 'Bank Transfer'}</option>
                  <option value="Other">{isBn ? 'অন্যান্য' : 'Other'}</option>
                </select>
              </div>
            </div>
          </div>

          {/* Borrowed Date & Phone */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {isBn ? 'ধার নেওয়ার তারিখ *' : 'Borrowed Date *'}
              </label>
              <input
                type="date"
                required
                value={borrowedDate}
                onChange={(e) => setBorrowedDate(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                {isBn ? 'ফোন নম্বর (ঐচ্ছিক)' : 'Phone (Optional)'}
              </label>
              <div className="relative">
                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                <input
                  type="tel"
                  placeholder="01712-XXXXXX"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  className="w-full pl-8 pr-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>
            </div>
          </div>

          {/* Purpose / Description */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {isBn ? 'উদ্দেশ্য / বিবরণ' : 'Purpose / Description'}
            </label>
            <input
              type="text"
              placeholder={isBn ? 'যেমন: ল্যাপটপ মেরামত, পারিবারিক জরুরি খরচ' : 'e.g. Laptop repair, family medical emergency'}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>

          {/* Due Date */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {isBn ? 'পরিশোধের সম্ভাব্য শেষ তারিখ (ঐচ্ছিক)' : 'Due Date (Optional)'}
            </label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>

          {/* Optional Notes */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {isBn ? 'নোট / শর্তাবলী (ঐচ্ছিক)' : 'Optional Notes'}
            </label>
            <textarea
              rows={2}
              placeholder={isBn ? 'কোনো বিশেষ চুক্তি বা কিস্তির শর্ত থাকলে লিখুন...' : 'Any agreement terms or reminders...'}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>

          {/* Form Actions */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 rounded-xl shadow-sm transition disabled:opacity-50"
            >
              {submitting
                ? (isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...')
                : editingBorrowing
                ? (isBn ? 'আপডেট করুন' : 'Update Record')
                : (isBn ? 'ধার গ্রহণ সংরক্ষণ করুন' : 'Record Borrowing')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
