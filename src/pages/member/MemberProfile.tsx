import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  User,
  ShieldCheck,
  Mail,
  Droplet,
  Lock,
  Camera,
  KeyRound,
  AlertCircle,
  CheckCircle2,
  X,
  RotateCcw,
  HeartPulse,
  RefreshCw,
} from 'lucide-react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { MemberAddress } from '../../types/api';
import { useBangladeshLocations } from '../../hooks/useBangladeshLocations';
import { AddressSection } from '../../components/member/AddressSection';

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const GENDERS = ['Male', 'Female', 'Other'] as const;

const EMPTY_ADDRESS: MemberAddress = {
  divisionId: null,
  divisionName: null,
  districtId: null,
  districtName: null,
  upazilaId: null,
  upazilaName: null,
  unionId: null,
  unionName: null,
  villageArea: '',
  houseRoad: '',
  postalCode: '',
  details: '',
};

function computeAgeFromDob(dobStr: string): number | null {
  if (!dobStr) return null;
  const dob = new Date(dobStr);
  if (Number.isNaN(dob.getTime())) return null;
  const now = new Date();
  let years = now.getUTCFullYear() - dob.getUTCFullYear();
  const m = now.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) {
    years--;
  }
  return years;
}

function hasAddressContent(addr?: MemberAddress | null): boolean {
  if (!addr) return false;
  return Boolean(
    addr.divisionId ||
      addr.districtId ||
      addr.upazilaId ||
      addr.unionId ||
      addr.unionName?.trim() ||
      addr.villageArea?.trim() ||
      addr.houseRoad?.trim() ||
      addr.postalCode?.trim() ||
      addr.details?.trim()
  );
}

function addressesDiffer(a: MemberAddress, b: MemberAddress): boolean {
  return (
    (a.divisionId ?? null) !== (b.divisionId ?? null) ||
    (a.districtId ?? null) !== (b.districtId ?? null) ||
    (a.upazilaId ?? null) !== (b.upazilaId ?? null) ||
    (a.unionId ?? null) !== (b.unionId ?? null) ||
    (a.unionName || '').trim() !== (b.unionName || '').trim() ||
    (a.villageArea || '').trim() !== (b.villageArea || '').trim() ||
    (a.houseRoad || '').trim() !== (b.houseRoad || '').trim() ||
    (a.postalCode || '').trim() !== (b.postalCode || '').trim() ||
    (a.details || '').trim() !== (b.details || '').trim()
  );
}

export const MemberProfile: React.FC = () => {
  const { user, updateProfile, changePassword, initiateEmailChange, verifyEmailChange } = useAuth();
  const { success, error, info } = useNotification();
  const { divisions, districts, upazilas, loadUnions } = useBangladeshLocations();

  // 1 & 2 & 3. Personal & Account Info
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState<string>('Male');

  // 5 & 8. Donor Info & Availability
  const [bloodGroup, setBloodGroup] = useState('O+');
  const [weightKg, setWeightKg] = useState<string>('');
  const [totalDonations, setTotalDonations] = useState<string>('0');
  const [readyForEmergency, setReadyForEmergency] = useState(true);
  const [isAvailable, setIsAvailable] = useState(true);

  // 6 & 7. Present & Permanent Addresses
  const [presentAddress, setPresentAddress] = useState<MemberAddress>(EMPTY_ADDRESS);
  const [permanentAddress, setPermanentAddress] = useState<MemberAddress>(EMPTY_ADDRESS);
  const [sameAsPresentAddress, setSameAsPresentAddress] = useState(false);

  // 4A. Password Change
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // 4B. Email Change Verification Workflow
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [emailStep, setEmailStep] = useState<'request' | 'verify'>('request');
  const [pendingNewEmail, setPendingNewEmail] = useState('');
  const [emailChallengeId, setEmailChallengeId] = useState('');
  const [emailMaskedTarget, setEmailMaskedTarget] = useState('');
  const [emailVerificationCode, setEmailVerificationCode] = useState('');
  const [emailProviderNote, setEmailProviderNote] = useState<string | null>(null);
  const [emailDelivered, setEmailDelivered] = useState(true);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [isEmailSubmitting, setIsEmailSubmitting] = useState(false);
  const [isEmailResending, setIsEmailResending] = useState(false);
  const [emailResendCooldown, setEmailResendCooldown] = useState(0);

  useEffect(() => {
    if (emailResendCooldown <= 0) return;
    const t = window.setInterval(() => setEmailResendCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => window.clearInterval(t);
  }, [emailResendCooldown]);

  const [isUpdating, setIsUpdating] = useState(false);
  const [isChangingPass, setIsChangingPass] = useState(false);

  const hydrateFromUser = () => {
    if (!user) return;
    setName(user.name || '');
    setPhone(user.phone || '');
    setAvatarUrl(user.avatarUrl || '');
    setDateOfBirth(user.dateOfBirth || '');

    const donor = user.donorProfile;
    setGender(user.gender || donor?.gender || 'Male');
    setBloodGroup(donor?.bloodGroup || 'O+');
    setWeightKg(donor?.weightKg ? String(donor.weightKg) : '');
    setTotalDonations(donor?.totalDonations !== undefined ? String(donor.totalDonations) : '0');
    setReadyForEmergency(donor?.readyForEmergency !== false);
    setIsAvailable(donor?.isAvailable !== false);

    // Resolve Present Address (including fallback mapping from legacy donor district/thana)
    let nextPresent: MemberAddress = {
      ...EMPTY_ADDRESS,
      ...(user.presentAddress || {}),
    };

    if (!nextPresent.districtId && donor?.district) {
      const matchedDist = districts.find(
        (d) => d.name.toLowerCase() === donor.district.trim().toLowerCase()
      );
      if (matchedDist) {
        const matchedDiv = divisions.find((dv) => dv.id === matchedDist.divisionId);
        const matchedUpz = donor.thana
          ? upazilas.find(
              (u) =>
                u.districtId === matchedDist.id &&
                u.name.toLowerCase() === donor.thana.trim().toLowerCase()
            )
          : undefined;
        nextPresent = {
          ...nextPresent,
          divisionId: matchedDiv?.id ?? null,
          divisionName: matchedDiv?.name ?? null,
          districtId: matchedDist.id,
          districtName: matchedDist.name,
          upazilaId: matchedUpz?.id ?? null,
          upazilaName: matchedUpz?.name ?? donor.thana ?? null,
        };
      }
    }

    const nextSame = Boolean(user.sameAsPresentAddress);
    const nextPermanent: MemberAddress = nextSame
      ? { ...nextPresent }
      : {
          ...EMPTY_ADDRESS,
          ...(user.permanentAddress || {}),
        };

    setPresentAddress(nextPresent);
    setSameAsPresentAddress(nextSame);
    setPermanentAddress(nextPermanent);
  };

  useEffect(() => {
    hydrateFromUser();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, districts.length, divisions.length, upazilas.length]);

  const derivedAge = useMemo(() => {
    if (dateOfBirth) {
      return computeAgeFromDob(dateOfBirth);
    }
    return user?.donorProfile?.age ?? null;
  }, [dateOfBirth, user?.donorProfile?.age]);

  const handlePresentAddressChange = (updated: MemberAddress) => {
    setPresentAddress(updated);
    if (sameAsPresentAddress) {
      setPermanentAddress({ ...updated });
    }
  };

  const handleToggleSameAsPresent = (checked: boolean) => {
    if (checked) {
      if (hasAddressContent(permanentAddress) && addressesDiffer(permanentAddress, presentAddress)) {
        const confirmed = window.confirm(
          'Your Permanent Address currently has different saved details. Replace it with your Present Address?'
        );
        if (!confirmed) return;
      }
      setSameAsPresentAddress(true);
      setPermanentAddress({ ...presentAddress });
    } else {
      setSameAsPresentAddress(false);
    }
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        error('Image Too Large', 'Please select an image smaller than 2MB.');
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        setAvatarUrl(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      error('Validation Error', 'Full name is required.');
      return;
    }

    if (dateOfBirth) {
      const ageCheck = computeAgeFromDob(dateOfBirth);
      if (ageCheck === null || ageCheck < 18 || ageCheck > 65) {
        error(
          'Eligibility Age Range',
          'Date of birth must correspond to an age between 18 and 65 years for blood donor registration.'
        );
        return;
      }
    }

    if (presentAddress.postalCode && !/^\d{4}$/.test(presentAddress.postalCode)) {
      error('Invalid Postal Code', 'Present address postal code must be exactly 4 digits.');
      return;
    }

    if (!sameAsPresentAddress && permanentAddress.postalCode && !/^\d{4}$/.test(permanentAddress.postalCode)) {
      error('Invalid Postal Code', 'Permanent address postal code must be exactly 4 digits.');
      return;
    }

    const effectivePermanent = sameAsPresentAddress ? { ...presentAddress } : permanentAddress;

    setIsUpdating(true);
    try {
      await updateProfile({
        name: name.trim(),
        phone: phone.trim() || null,
        avatarUrl: avatarUrl || null,
        dateOfBirth: dateOfBirth || null,
        gender,
        presentAddress,
        sameAsPresentAddress,
        permanentAddress: effectivePermanent,
        donor: {
          bloodGroup,
          gender,
          age: derivedAge ?? user?.donorProfile?.age ?? 24,
          district: presentAddress.districtName || user?.donorProfile?.district || 'Dhaka',
          thana: presentAddress.upazilaName || user?.donorProfile?.thana || 'Dhanmondi',
          divisionId: presentAddress.divisionId ?? null,
          divisionName: presentAddress.divisionName ?? null,
          districtId: presentAddress.districtId ?? null,
          upazilaId: presentAddress.upazilaId ?? null,
          unionId: presentAddress.unionId ?? null,
          unionName: presentAddress.unionName ?? null,
          postalCode: presentAddress.postalCode || null,
          weightKg: weightKg ? Number(weightKg) : null,
          totalDonations: Math.max(0, parseInt(totalDonations, 10) || 0),
          readyForEmergency,
          isAvailable,
        },
      });
      success('Profile Saved', 'Your personal details, Bangladesh addresses, and donor settings have been saved.');
    } catch (err: any) {
      error('Update Failed', err.message || 'Unable to update profile.');
    } finally {
      setIsUpdating(false);
    }
  };

  const handleCancelChanges = () => {
    hydrateFromUser();
    info('Changes Reverted', 'Unsaved profile edits were discarded.');
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !newPassword) {
      error('Password Error', 'Please fill in current and new password fields.');
      return;
    }
    if (newPassword.length < 6) {
      error('Password Error', 'New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      error('Password Error', 'New passwords do not match.');
      return;
    }

    setIsChangingPass(true);
    try {
      await changePassword(currentPassword, newPassword);
      success('Password Updated', 'Your account password has been changed.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      error('Password Update Failed', err.message || 'Current password was incorrect.');
    } finally {
      setIsChangingPass(false);
    }
  };

  const openChangeEmailWorkflow = () => {
    setIsEmailModalOpen(true);
    setEmailStep('request');
    setPendingNewEmail('');
    setEmailChallengeId('');
    setEmailMaskedTarget('');
    setEmailVerificationCode('');
    setEmailProviderNote(null);
    setEmailDelivered(true);
    setEmailError(null);
  };

  const handleInitiateEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    const trimmed = pendingNewEmail.trim().toLowerCase();
    if (!trimmed) {
      setEmailError('Please enter a new email address.');
      return;
    }

    setIsEmailSubmitting(true);
    try {
      const res = await initiateEmailChange(trimmed);
      setEmailChallengeId(res.challengeId);
      setEmailMaskedTarget(res.maskedEmail);
      setEmailDelivered(res.delivered);
      setEmailProviderNote(res.message);
      setEmailResendCooldown(60);
      setEmailStep('verify');

      if (res.delivered) {
        success('Verification Code Sent', res.message);
      } else {
        info('Email Delivery Not Configured', res.message);
      }
    } catch (err: any) {
      const msg = err.message || 'Could not initiate email change.';
      setEmailError(msg);
      error('Email Change Error', msg);
    } finally {
      setIsEmailSubmitting(false);
    }
  };

  const handleResendEmailChangeCode = async () => {
    setEmailError(null);
    setIsEmailResending(true);
    try {
      const res = await api.resendVerificationCode({
        purpose: 'EMAIL_CHANGE',
        challengeId: emailChallengeId || undefined,
        email: pendingNewEmail.trim().toLowerCase() || undefined,
      });
      if (res.challengeId) setEmailChallengeId(res.challengeId);
      if (res.maskedEmail) setEmailMaskedTarget(res.maskedEmail);
      setEmailDelivered(Boolean(res.delivered));
      setEmailProviderNote(res.message);
      setEmailResendCooldown(res.cooldownSeconds || 60);
      if (res.delivered) {
        success('Verification Code Sent', res.message);
      } else {
        info('Email Delivery Status', res.message);
      }
    } catch (err: any) {
      const retryAfter = err?.details?.retryAfterSeconds;
      if (typeof retryAfter === 'number' && retryAfter > 0) {
        setEmailResendCooldown(retryAfter);
      }
      const msg = err.message || 'Could not resend verification code.';
      setEmailError(msg);
      error('Resend Blocked', msg);
    } finally {
      setIsEmailResending(false);
    }
  };

  const handleVerifyEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    if (!emailVerificationCode.trim() || emailVerificationCode.trim().length < 6) {
      setEmailError('Please enter the 6-digit verification code.');
      return;
    }

    setIsEmailSubmitting(true);
    try {
      const msg = await verifyEmailChange(emailChallengeId, emailVerificationCode.trim());
      success('Email Updated', msg);
      setIsEmailModalOpen(false);
    } catch (err: any) {
      const msg = err.message || 'Verification failed.';
      setEmailError(msg);
      error('Verification Error', msg);
    } finally {
      setIsEmailSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
          My Profile & Donor Settings
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
          Manage your verified account, personal information, Bangladesh present & permanent addresses, and donor readiness.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: 1. Profile Overview & 4. Email & Security */}
        <div className="lg:col-span-4 space-y-6">
          {/* 1. Profile Overview */}
          <div className="bg-white dark:bg-[#0f172a] rounded-3xl p-6 border border-slate-200/80 dark:border-slate-800 shadow-xs text-center space-y-4">
            <div className="relative inline-block mx-auto">
              <div className="w-24 h-24 rounded-full bg-red-100 dark:bg-red-950/70 border-4 border-white dark:border-slate-800 shadow-md flex items-center justify-center font-bold text-2xl text-red-600 dark:text-red-400 overflow-hidden">
                {avatarUrl ? (
                  <img src={avatarUrl} alt={name} className="w-full h-full object-cover" />
                ) : (
                  name.slice(0, 2).toUpperCase() || 'MB'
                )}
              </div>
              <label
                htmlFor="avatar-upload"
                className="absolute bottom-0 right-0 p-2 rounded-full bg-red-600 text-white shadow-md hover:bg-red-700 cursor-pointer transition-colors"
                title="Upload Profile Photo"
              >
                <Camera className="w-3.5 h-3.5" />
                <input
                  id="avatar-upload"
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div>
              <h3 className="font-bold text-lg text-slate-900 dark:text-white">{name || 'Member'}</h3>
              <p className="text-xs text-slate-400 break-all">{user?.email}</p>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Account Role:</span>
                <span className="font-bold px-2.5 py-0.5 rounded-full bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-300 border border-red-200 dark:border-red-900">
                  {user?.role || 'DONOR'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Blood Group:</span>
                <span className="font-bold text-slate-800 dark:text-slate-100">{bloodGroup}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Donations Recorded:</span>
                <span className="font-bold text-slate-800 dark:text-slate-100">{totalDonations || 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Verification:</span>
                {user?.emailVerified === false ? (
                  <Link
                    to="/verify-email"
                    className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400 hover:underline"
                  >
                    <AlertCircle className="w-3.5 h-3.5" /> Unverified (Verify Now)
                  </Link>
                ) : (
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                    <ShieldCheck className="w-3.5 h-3.5" /> Verified Member
                  </span>
                )}
              </div>
              <p className="text-[10px] text-slate-400 text-left pt-1">
                System roles and administrative privileges are strictly organization-managed and cannot be altered by members.
              </p>
            </div>
          </div>

          {/* 4. Email & Security */}
          <div className="bg-white dark:bg-[#0f172a] rounded-3xl p-6 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-5">
            <h3 className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-2">
              <Lock className="w-4 h-4 text-red-500" /> Email & Security
            </h3>

            {/* Change Email Trigger / Active Workflow */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Primary Email
                  </span>
                  <span className="block text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                    {user?.email}
                  </span>
                </div>
                {!isEmailModalOpen && (
                  <button
                    type="button"
                    onClick={openChangeEmailWorkflow}
                    className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs shrink-0 transition-colors"
                  >
                    Change Email
                  </button>
                )}
              </div>

              {isEmailModalOpen && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-700 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-amber-500" />
                      {emailStep === 'request' ? 'Step 1: Enter New Email' : 'Step 2: Verify Code'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsEmailModalOpen(false)}
                      className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      title="Cancel email change"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {emailError && (
                    <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-[11px] text-red-700 dark:text-red-300 flex items-start gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{emailError}</span>
                    </div>
                  )}

                  {emailStep === 'request' ? (
                    <form onSubmit={handleInitiateEmailChange} className="space-y-2.5">
                      <input
                        type="email"
                        required
                        placeholder="new.email@example.com"
                        value={pendingNewEmail}
                        onChange={(e) => setPendingNewEmail(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        disabled={isEmailSubmitting}
                        className="w-full py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs transition-colors disabled:opacity-50"
                      >
                        {isEmailSubmitting ? 'Checking & Sending Code...' : 'Send Verification Code'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleVerifyEmailChange} className="space-y-2.5">
                      {emailProviderNote && (
                        <div
                          className={`p-2.5 rounded-xl text-[11px] border ${
                            emailDelivered
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {emailDelivered ? (
                            <span className="flex items-start gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{emailProviderNote}</span>
                            </span>
                          ) : (
                            <span>{emailProviderNote}</span>
                          )}
                        </div>
                      )}

                      <p className="text-[11px] text-slate-500">
                        Enter the 6-digit verification code for <strong>{emailMaskedTarget}</strong>:
                      </p>

                      <input
                        type="text"
                        required
                        maxLength={8}
                        placeholder="6-digit code"
                        value={emailVerificationCode}
                        onChange={(e) => setEmailVerificationCode(e.target.value.replace(/[^0-9]/g, ''))}
                        className="w-full text-center tracking-[0.35em] font-mono font-bold px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                      />

                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setEmailStep('request')}
                          className="flex-1 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
                        >
                          Back
                        </button>
                        <button
                          type="submit"
                          disabled={isEmailSubmitting}
                          className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-colors disabled:opacity-50"
                        >
                          {isEmailSubmitting ? 'Verifying...' : 'Verify & Update'}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={handleResendEmailChangeCode}
                        disabled={isEmailResending || emailResendCooldown > 0}
                        className="w-full py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${isEmailResending ? 'animate-spin' : ''}`} />
                        {isEmailResending
                          ? 'Resending Code...'
                          : emailResendCooldown > 0
                            ? `Resend Code (${emailResendCooldown}s)`
                            : 'Resend Verification Code'}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>

            {/* Password Change Form */}
            <form onSubmit={handleChangePassword} className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Current Password
                </label>
                <input
                  type="password"
                  required
                  placeholder="••••••••"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  New Password
                </label>
                <input
                  type="password"
                  required
                  placeholder="Min 6 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Confirm Password
                </label>
                <input
                  type="password"
                  required
                  placeholder="Confirm new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={isChangingPass}
                className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold text-xs transition-colors"
              >
                {isChangingPass ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          </div>
        </div>

        {/* Right Column: Main Editable Profile Form */}
        <div className="lg:col-span-8 bg-white dark:bg-[#0f172a] rounded-3xl p-6 sm:p-8 border border-slate-200/80 dark:border-slate-800 shadow-xs">
          <form onSubmit={handleSaveProfile} className="space-y-6">
            {/* 2. Personal Information */}
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white text-base mb-4 flex items-center gap-2">
                <User className="w-4 h-4 text-red-500" /> Personal Information
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
                    Full Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/30"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
                    Gender
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/30"
                  >
                    {GENDERS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
                    Date of Birth {derivedAge !== null && <span className="text-red-500 normal-case">(Age: {derivedAge} yrs)</span>}
                  </label>
                  <input
                    type="date"
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/30"
                  />
                </div>

                <div className="flex items-end">
                  <div className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-xs text-slate-500 dark:text-slate-400">
                    Age is derived automatically from your Date of Birth ({derivedAge !== null ? `${derivedAge} years` : 'not set'}) to keep eligibility accurate.
                  </div>
                </div>
              </div>
            </div>

            {/* 3. Account Information */}
            <div className="pt-5 border-t border-slate-100 dark:border-slate-800">
              <h3 className="font-bold text-slate-900 dark:text-white text-base mb-4 flex items-center gap-2">
                <Mail className="w-4 h-4 text-red-500" /> Account Information
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
                    Email Address
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="email"
                      readOnly
                      value={user?.email || ''}
                      className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900/60 text-sm text-slate-600 dark:text-slate-300"
                    />
                    <button
                      type="button"
                      onClick={openChangeEmailWorkflow}
                      className="px-3.5 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-red-600 dark:hover:bg-red-600 text-white text-xs font-bold shrink-0 transition-colors"
                    >
                      Change Email
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
                    Mobile Number
                  </label>
                  <input
                    type="text"
                    placeholder="01711234567"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/30"
                  />
                </div>
              </div>
            </div>

            {/* 5. Donor Information */}
            <div className="pt-5 border-t border-slate-100 dark:border-slate-800">
              <h3 className="font-bold text-slate-900 dark:text-white text-base mb-4 flex items-center gap-2">
                <Droplet className="w-4 h-4 text-red-500" /> Donor Information
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
                    Blood Group
                  </label>
                  <select
                    value={bloodGroup}
                    onChange={(e) => setBloodGroup(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/30"
                  >
                    {BLOOD_GROUPS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
                    Weight (kg)
                  </label>
                  <input
                    type="number"
                    min="40"
                    max="200"
                    step="0.5"
                    placeholder="e.g. 65"
                    value={weightKg}
                    onChange={(e) => setWeightKg(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/30"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
                    Total Donations
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="500"
                    value={totalDonations}
                    onChange={(e) => setTotalDonations(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/30"
                  />
                </div>
              </div>
            </div>

            {/* 6. Present Address */}
            <AddressSection
              title="Present Address"
              subtitle="Used to match nearby hospital requests across all 8 Divisions, 64 Districts, and 503 Upazilas + City Corporations"
              address={presentAddress}
              divisions={divisions}
              districts={districts}
              upazilas={upazilas}
              loadUnions={loadUnions}
              onChange={handlePresentAddressChange}
            />

            {/* 7. Permanent Address */}
            <AddressSection
              title="Permanent Address"
              subtitle="Your permanent home address in Bangladesh"
              address={sameAsPresentAddress ? presentAddress : permanentAddress}
              divisions={divisions}
              districts={districts}
              upazilas={upazilas}
              loadUnions={loadUnions}
              disabled={sameAsPresentAddress}
              onChange={(updated) => setPermanentAddress(updated)}
              headerExtra={
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <input
                    type="checkbox"
                    checked={sameAsPresentAddress}
                    onChange={(e) => handleToggleSameAsPresent(e.target.checked)}
                    className="w-4 h-4 rounded text-red-600 focus:ring-red-500"
                  />
                  Permanent address is the same as present address
                </label>
              }
            />

            {/* 8. Availability & Emergency Readiness */}
            <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
              <h3 className="font-bold text-slate-900 dark:text-white text-base flex items-center gap-2">
                <HeartPulse className="w-4 h-4 text-red-500" /> Availability & Emergency Readiness
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700 flex items-center justify-between cursor-pointer">
                  <div>
                    <h5 className="text-xs font-bold text-slate-800 dark:text-white">Active Availability</h5>
                    <p className="text-[11px] text-slate-400">Available to receive hospital inquiries</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={isAvailable}
                    onChange={(e) => setIsAvailable(e.target.checked)}
                    className="w-5 h-5 rounded text-red-600"
                  />
                </label>

                <label className="p-4 rounded-2xl bg-red-50/60 dark:bg-red-950/30 border border-red-200/60 dark:border-red-900/40 flex items-center justify-between cursor-pointer">
                  <div>
                    <h5 className="text-xs font-bold text-red-900 dark:text-red-200">Emergency Readiness</h5>
                    <p className="text-[11px] text-red-700 dark:text-red-300">Ready for emergency critical broadcasts</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={readyForEmergency}
                    onChange={(e) => setReadyForEmergency(e.target.checked)}
                    className="w-5 h-5 rounded text-red-600"
                  />
                </label>
              </div>
            </div>

            {/* Save Changes & Cancel Actions */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col-reverse sm:flex-row justify-end gap-3">
              <button
                type="button"
                onClick={handleCancelChanges}
                disabled={isUpdating}
                className="px-5 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <RotateCcw className="w-4 h-4" />
                Cancel
              </button>

              <button
                type="submit"
                disabled={isUpdating}
                className="px-6 py-3 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 text-white font-bold text-sm shadow-lg shadow-red-500/20 hover:shadow-red-500/30 transition-all flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {isUpdating ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Saving Changes...
                  </>
                ) : (
                  'Save Changes'
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
