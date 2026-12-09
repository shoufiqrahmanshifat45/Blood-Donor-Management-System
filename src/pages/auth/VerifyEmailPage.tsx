import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Info,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';

export const VerifyEmailPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, refreshUser, isAuthenticated } = useAuth();
  const { success, error, info } = useNotification();

  const initialChallengeId = searchParams.get('challengeId') || '';
  const initialEmail = searchParams.get('email') || '';

  const [challengeId, setChallengeId] = useState(initialChallengeId);
  const [maskedEmail, setMaskedEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [delivered, setDelivered] = useState<boolean>(searchParams.get('delivered') !== 'false');
  const [providerMessage, setProviderMessage] = useState<string | null>(null);
  const [providerName, setProviderName] = useState<string>(searchParams.get('provider') || '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState(900); // 15 min
  const [resendCooldown, setResendCooldown] = useState<number>(initialChallengeId ? 60 : 0);

  useEffect(() => {
    if (!maskedEmail && user?.email) {
      const [local, domain] = user.email.split('@');
      if (domain) {
        const prefix = local.slice(0, 2);
        setMaskedEmail(`${prefix}${'*'.repeat(Math.max(2, local.length - 2))}@${domain}`);
      } else {
        setMaskedEmail(user.email);
      }
    }
  }, [maskedEmail, user?.email]);

  useEffect(() => {
    if (user?.emailVerified) {
      navigate('/member/dashboard', { replace: true });
    }
  }, [user?.emailVerified, navigate]);

  useEffect(() => {
    if (import.meta.env.DEV && challengeId) {
      const apiBase = import.meta.env.VITE_API_BASE_URL || '/api';
      fetch(`${apiBase}/auth/dev-code/${encodeURIComponent(challengeId)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && data.code) {
            setDevCode(data.code);
          }
        })
        .catch(() => {});
    } else {
      setDevCode(null);
    }
  }, [challengeId]);

  useEffect(() => {
    if (secondsRemaining <= 0) return;
    const timer = setInterval(() => {
      setSecondsRemaining((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [secondsRemaining]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const minutes = Math.floor(secondsRemaining / 60);
  const seconds = secondsRemaining % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanCode = code.trim();
    if (!cleanCode || cleanCode.length < 6) {
      setErrorMessage('Please enter the 6-digit verification code.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.verifyMemberEmail({
        challengeId: challengeId || undefined,
        code: cleanCode,
      });
      await refreshUser();
      success('Email Verified', res.message || 'Your email address has been verified.');
      navigate('/member/dashboard', { replace: true });
    } catch (err: any) {
      const msg = err.message || 'Email verification failed. Please check the code and try again.';
      setErrorMessage(msg);
      error('Verification Failed', msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResend = async () => {
    setErrorMessage(null);
    setIsResending(true);
    try {
      const res = await api.resendVerificationCode({
        purpose: 'EMAIL_VERIFICATION',
        challengeId: challengeId || undefined,
      });
      if (res.challengeId) {
        setChallengeId(res.challengeId);
      }
      if (res.maskedEmail) {
        setMaskedEmail(res.maskedEmail);
      }
      setDelivered(Boolean(res.delivered));
      setProviderName(res.provider || '');
      setProviderMessage(res.message);
      setSecondsRemaining(res.expiresInSeconds || 900);
      setResendCooldown(res.cooldownSeconds || 60);
      setCode('');

      if (res.delivered) {
        success('Verification Code Sent', res.message);
      } else {
        info('Email Provider Notice', res.message);
      }
    } catch (err: any) {
      const retryAfter = err?.details?.retryAfterSeconds;
      if (typeof retryAfter === 'number' && retryAfter > 0) {
        setResendCooldown(retryAfter);
      }
      const msg = err.message || 'Unable to resend verification code.';
      setErrorMessage(msg);
      error('Resend Blocked', msg);
    } finally {
      setIsResending(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-md w-full bg-white dark:bg-[#0f172a] rounded-3xl p-8 border border-slate-200 dark:border-slate-800 text-center space-y-4">
          <MailCheck className="w-10 h-10 text-red-500 mx-auto" />
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">Sign In Required</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Please sign in to your member account to verify your email address or request a new verification code.
          </p>
          <Link
            to="/login"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors"
          >
            Go to Sign In <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[80vh] flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full space-y-6">
        <div className="text-center">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-red-600 to-rose-600 text-white flex items-center justify-center mx-auto shadow-lg shadow-red-500/25">
            <MailCheck className="w-7 h-7" />
          </div>
          <h2 className="mt-4 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Verify Your Email
          </h2>
          <p className="mt-1.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            We issued a single-use 6-digit verification code to:
          </p>
          <div className="mt-1.5 inline-block px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-mono font-bold text-slate-800 dark:text-slate-200">
            {maskedEmail || 'your registered email'}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0f172a] rounded-3xl p-6 sm:p-8 border border-slate-200/90 dark:border-slate-800 shadow-xl shadow-slate-200/50 dark:shadow-none space-y-5">
          {errorMessage && (
            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-500" />
              <span>{errorMessage}</span>
            </div>
          )}

          {secondsRemaining <= 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
              <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
              <span>This verification code has expired. Click &ldquo;Resend Code&rdquo; below to get a fresh one.</span>
            </div>
          )}

          <div className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/60 dark:border-slate-700 text-xs">
            <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
              <Clock className="w-3.5 h-3.5 text-red-500" /> Code Expiry:
            </span>
            <span className={`font-mono font-bold ${secondsRemaining < 60 ? 'text-red-600 animate-pulse' : 'text-slate-800 dark:text-slate-100'}`}>
              {formattedTime}
            </span>
          </div>

          <form onSubmit={handleVerify} className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-2 text-center">
                Enter 6-Digit Verification Code
              </label>
              <input
                type="text"
                maxLength={8}
                autoFocus
                placeholder="0 0 0 0 0 0"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ''))}
                className="w-full text-center tracking-[0.5em] font-mono text-2xl font-black px-4 py-3 bg-slate-50 dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 focus:border-red-500 rounded-2xl text-slate-900 dark:text-white focus:outline-none focus:ring-4 focus:ring-red-500/20"
              />
              <p className="text-[11px] text-slate-400 text-center mt-2">
                Single-use code valid for 15 minutes. Maximum 5 attempts allowed.
              </p>
            </div>

            {devCode && (
              <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-300 dark:border-amber-700/80 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    Dev Mode Code:
                  </span>
                  <span className="font-mono text-base font-black tracking-widest text-amber-700 dark:text-amber-300 bg-white dark:bg-slate-900 px-2 py-0.5 rounded-lg border border-amber-200 dark:border-amber-800">
                    {devCode}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setCode(devCode)}
                  className="w-full py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition-all"
                >
                  Click to Auto-Fill [{devCode}]
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting || secondsRemaining <= 0}
              className="w-full py-3.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 text-white font-bold text-sm shadow-lg shadow-red-500/25 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              {isSubmitting ? 'Verifying Email...' : 'Verify Email Address'}
            </button>
          </form>

          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={handleResend}
              disabled={isResending || resendCooldown > 0}
              className="flex-1 py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isResending ? 'animate-spin' : ''}`} />
              {isResending
                ? 'Sending...'
                : resendCooldown > 0
                  ? `Resend Code (${resendCooldown}s)`
                  : 'Resend Code'}
            </button>

            <Link
              to="/member/dashboard"
              className="py-2.5 px-4 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
            >
              Verify Later &rarr;
            </Link>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
            <div
              className={`p-3 rounded-xl border text-[11px] flex items-start gap-2 ${
                delivered
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                  : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
              }`}
            >
              {delivered ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              )}
              <span>
                {providerMessage ||
                  (delivered
                    ? `Verification email accepted by ${providerName || 'the mail provider'}. Please check your inbox and spam folder.`
                    : 'Email delivery is currently unavailable or not configured on the backend server. Configure RESEND_API_KEY + EMAIL_FROM (HTTPS 443) or SMTP credentials to receive verification emails.')}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

