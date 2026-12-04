import React, { useState, useEffect } from 'react';
import { Lock, AlertTriangle, CheckCircle2, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { StorageService } from '../../db/storage';
import { useAuth } from '../../context/AuthContext';

export interface AdminPasswordConfirmModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  subNote?: string;
  confirmYesLabel?: string;
  onConfirm: () => Promise<void> | void;
  onCancel: () => void;
}

export const AdminPasswordConfirmModal: React.FC<AdminPasswordConfirmModalProps> = ({
  isOpen,
  title,
  description,
  subNote,
  confirmYesLabel = 'Yes, Delete Permanently',
  onConfirm,
  onCancel,
}) => {
  const { currentUser } = useAuth();
  const [step, setStep] = useState<'password' | 'confirm'>('password');
  const [passwordInput, setPasswordInput] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [isExecuting, setIsExecuting] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setStep('password');
      setPasswordInput('');
      setShowPassword(false);
      setErrorMsg('');
      setIsExecuting(false);
    }
  }, [isOpen, title]);

  if (!isOpen) return null;

  const verifyAdminPassword = (entered: string): boolean => {
    const trimmed = entered.trim();
    if (!trimmed) return false;
    const allUsers = StorageService.getUsers();
    const adminUsers = allUsers.filter((u) => u.role === 'admin' && u.isActive !== false);
    if (adminUsers.some((u) => (u.password || '') === trimmed)) {
      return true;
    }
    if (currentUser?.role === 'admin' && (currentUser.password || '') === trimmed) {
      return true;
    }
    // Safety fallback if primary admin password has never been customized
    if (adminUsers.length === 0 && trimmed === 'Malik@456') {
      return true;
    }
    return false;
  };

  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyAdminPassword(passwordInput)) {
      setErrorMsg('Incorrect Administrator password. Deletion is locked until verified.');
      return;
    }
    setErrorMsg('');
    setStep('confirm');
  };

  const handleFinalYes = async () => {
    setIsExecuting(true);
    setErrorMsg('');
    try {
      await onConfirm();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Action could not be completed.');
      setIsExecuting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-4 no-print">
      <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4 text-xs">
        <div className="flex items-center justify-between border-b border-rose-100 pb-3">
          <div className="flex items-center gap-2 text-rose-700">
            {step === 'password' ? <Lock className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
            <h3 className="text-base font-bold text-slate-900">{title}</h3>
          </div>
          <button
            type="button"
            disabled={isExecuting}
            onClick={onCancel}
            className="text-slate-400 hover:text-slate-600 font-bold text-sm"
          >
            ✕
          </button>
        </div>

        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-1">
          <p className="font-bold">{description}</p>
          {subNote && <p className="text-[11px] text-rose-800">{subNote}</p>}
        </div>

        {step === 'password' ? (
          <form onSubmit={handlePasswordSubmit} className="space-y-3">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4 text-amber-600" />
              <span>Step 1 of 2: Enter Administrator Password</span>
            </div>

            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                autoFocus
                required
                value={passwordInput}
                onChange={(e) => {
                  setPasswordInput(e.target.value);
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder="Enter Admin Password..."
                className="w-full p-2.5 pr-10 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-200 outline-none font-mono font-bold text-slate-900"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
                title={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {errorMsg && (
              <p className="text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 font-semibold text-[11px]">
                {errorMsg}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl shadow-xs"
              >
                Verify Password →
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Step 2 of 2: Password verified. Confirm Yes / No to proceed.</span>
            </div>

            <p className="text-slate-700 font-bold text-sm">
              Are you sure you want to execute this action?
            </p>

            {errorMsg && (
              <p className="text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 font-semibold text-[11px]">
                {errorMsg}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isExecuting}
                onClick={onCancel}
                className="px-5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl"
              >
                No, Cancel
              </button>
              <button
                type="button"
                disabled={isExecuting}
                onClick={handleFinalYes}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl shadow-xs disabled:opacity-50"
              >
                {isExecuting ? 'Processing...' : confirmYesLabel}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
