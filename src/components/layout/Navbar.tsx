import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Menu,
  Search,
  Bell,
  X,
  Clock,
  LogIn,
  Globe,
  UserCheck,
  CheckCheck,
  AlertCircle,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import { useAdminPhoto } from '../../utils/avatarStorage';
import { ThemeToggle } from '../common/ThemeToggle';
import { RealTimeClock } from '../common/RealTimeClock';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { NotificationItem } from '../../types/api';

interface NavbarProps {
  onMenuToggle?: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onProfileClick?: () => void;
  onSearchSubmit?: () => void;
  onNavigateTab?: (tab: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  onMenuToggle,
  searchQuery,
  onSearchChange,
  onProfileClick,
  onSearchSubmit,
  onNavigateTab,
}) => {
  const { photo: adminPhoto } = useAdminPhoto();
  const { user, isAuthenticated, isStaffOrAdmin } = useAuth();
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifFilterStatus, setNotifFilterStatus] = useState<'all' | 'unread' | 'read'>('all');
  const [notifCategory, setNotifCategory] = useState<string>('ALL');
  const [notifError, setNotifError] = useState<string | null>(null);
  const [selectedNotif, setSelectedNotif] = useState<NotificationItem | null>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  const loadNotifications = useCallback(async () => {
    if (!isAuthenticated || !isStaffOrAdmin) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    try {
      setNotifError(null);
      const res = await api.getAdminNotifications({
        status: notifFilterStatus,
        category: notifCategory !== 'ALL' ? notifCategory : undefined,
      });
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch (err: any) {
      setNotifError(err?.message || 'Unable to load operational notifications.');
    }
  }, [isAuthenticated, isStaffOrAdmin, notifFilterStatus, notifCategory]);

  useEffect(() => {
    loadNotifications();
    const timer = window.setInterval(loadNotifications, 30000);
    const onFocus = () => loadNotifications();
    const onCustom = () => loadNotifications();
    window.addEventListener('focus', onFocus);
    window.addEventListener('redpulse:notifications-updated', onCustom);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('redpulse:notifications-updated', onCustom);
    };
  }, [loadNotifications]);

  // Close notifications on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotificationsOpen(false);
      }
    };
    if (notificationsOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      loadNotifications();
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [notificationsOpen, loadNotifications]);

  const handleMarkRead = async (id: string) => {
    try {
      await api.markNotificationRead(id);
      await loadNotifications();
    } catch {
      // ignore silently
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api.markAllNotificationsRead('admin');
      await loadNotifications();
    } catch {
      // ignore silently
    }
  };

  const resolveAdminTargetTab = (notif: NotificationItem): string | null => {
    if (notif.category === 'DONOR_REGISTRATION' || notif.category === 'DONOR_AVAILABILITY' || notif.relatedEntityType === 'Donor') {
      return 'donors';
    }
    if (notif.category === 'BLOOD_REQUEST' || notif.category === 'EMERGENCY_ALERT' || notif.category === 'REQUEST_UPDATE' || notif.relatedEntityType === 'BloodRequest') {
      return 'blood-requests';
    }
    if (notif.category === 'APPOINTMENT_UPDATE' || notif.relatedEntityType === 'Appointment') {
      return 'appointments';
    }
    if (notif.category === 'DONATION_UPDATE' || notif.relatedEntityType === 'BloodDonation') {
      return 'donations';
    }
    return null;
  };

  return (
    <header className="notification-bar h-16 bg-white dark:bg-[#0c1527] border-b border-slate-100 dark:border-slate-800/90 px-6 flex items-center justify-between sticky top-0 z-20 transition-colors">
      {/* Left: Hamburger menu toggle + Long Search Field */}
      <div className="flex items-center gap-4 flex-1">
        <button
          onClick={onMenuToggle}
          className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors shrink-0"
          title="Toggle Navigation"
          aria-label="Toggle Navigation"
        >
          <Menu className="w-5 h-5 stroke-[2.2]" />
        </button>

        <div className="relative w-full max-w-lg search-bar-container">
          <Search className="search-bar-icon w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none transition-colors" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onSearchSubmit?.();
            }}
            placeholder="Search donors, blood group, or request ID..."
            className="search-bar-input w-full pl-10 pr-4 py-2 bg-[#f1f5f9]/80 dark:bg-[#131d33] hover:bg-[#edf2f7] dark:hover:bg-[#182542] focus:bg-white dark:focus:bg-[#15213b] border border-slate-200/80 dark:border-slate-800/60 rounded-xl text-xs md:text-sm text-slate-700 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-red-500/20 transition-all"
          />
        </div>
      </div>

      {/* Right: Theme Toggle, Notifications & User Profile */}
      <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
        {/* Quick Portal Switchers */}
        <div className="hidden md:flex items-center gap-1.5 mr-1">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors border border-slate-200/60 dark:border-slate-700/60"
            title="Switch to Public Landing Page"
          >
            <Globe className="w-3.5 h-3.5 text-blue-500" />
            Public Site
          </Link>
          <Link
            to="/member/dashboard"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/40 transition-colors border border-red-200/60 dark:border-red-800/60"
            title="Switch to General Member Portal"
          >
            <UserCheck className="w-3.5 h-3.5" />
            Member View
          </Link>
        </div>

        {/* Real-time Live System Clock */}
        <div className="hidden lg:block">
          <RealTimeClock variant="compact" />
        </div>

        {/* Theme Selector (Light / Dark / System / Custom) */}
        <ThemeToggle />

        {/* Notification Bell with Dropdown Menu */}
        <div className="relative" ref={notifRef}>
          <button
            onClick={() => setNotificationsOpen(!notificationsOpen)}
            className="notification-bell-btn relative p-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors border border-transparent"
            aria-label="Notifications"
            title={`Notifications (${unreadCount} unread)`}
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <span className="notification-badge absolute top-1.5 right-1.5 min-w-4 h-4 px-1 bg-[#ef4444] text-white text-[10px] font-bold rounded-full flex items-center justify-center border-2 border-white dark:border-[#0c1527] shadow-xs">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          {/* Interactive Operational Notifications Panel */}
          {notificationsOpen && (
            <div className="notification-panel absolute right-0 mt-2 w-80 sm:w-[420px] bg-white dark:bg-[#0f172a] rounded-2xl shadow-xl border border-slate-100 dark:border-slate-800 p-3 z-50 animate-in fade-in zoom-in-95">
              <div className="flex items-center justify-between pb-2.5 mb-2 border-b border-slate-100 dark:border-slate-800/80 px-1">
                <div className="flex items-center gap-2">
                  <h4 className="font-bold text-[13px] text-slate-900 dark:text-white">Operational Alerts</h4>
                  <span className="notification-badge px-1.5 py-0.5 text-[10px] font-bold rounded-md bg-red-100 text-red-600 dark:bg-red-950/60 dark:text-red-400">
                    {unreadCount} Unread
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={loadNotifications}
                    className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-md"
                    title="Refresh operational alerts"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  {unreadCount > 0 && (
                    <button
                      onClick={handleMarkAllRead}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md"
                    >
                      <CheckCheck className="w-3 h-3" /> Mark all
                    </button>
                  )}
                  <button
                    onClick={() => setNotificationsOpen(false)}
                    className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-md"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Filter strip */}
              <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-100 dark:border-slate-800/80">
                <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10.5px] font-semibold">
                  {(['all', 'unread', 'read'] as const).map((s) => (
                    <button
                      key={s}
                      onClick={() => setNotifFilterStatus(s)}
                      className={`px-2 py-0.5 rounded-md capitalize ${
                        notifFilterStatus === s
                          ? 'bg-white dark:bg-[#0c1527] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <select
                  value={notifCategory}
                  onChange={(e) => setNotifCategory(e.target.value)}
                  className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All Operations</option>
                  <option value="EMERGENCY_ALERT">Emergency Requests</option>
                  <option value="BLOOD_REQUEST">New Requests</option>
                  <option value="REQUEST_UPDATE">Request Status</option>
                  <option value="DONOR_REGISTRATION">Donor Signups</option>
                  <option value="DONOR_AVAILABILITY">Donor Availability</option>
                  <option value="APPOINTMENT_UPDATE">Appointments</option>
                  <option value="DONATION_UPDATE">Donations</option>
                </select>
              </div>

              {notifError && (
                <div className="mb-2 p-2 rounded-lg bg-red-50 dark:bg-red-950/40 text-[11px] text-red-600 dark:text-red-400 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{notifError}</span>
                </div>
              )}

              <div className="space-y-2 max-h-80 overflow-y-auto">
                {notifications.length === 0 ? (
                  <p className="text-center text-xs text-slate-400 py-6">
                    No administrative alerts match your filter.
                  </p>
                ) : (
                  notifications.slice(0, 20).map((notif) => (
                    <div
                      key={notif.id}
                      onClick={() => {
                        if (!notif.isRead) handleMarkRead(notif.id);
                        setSelectedNotif({ ...notif, isRead: true });
                      }}
                      className={`p-2.5 rounded-xl transition-colors flex items-start gap-2.5 cursor-pointer ${
                        notif.isRead
                          ? 'bg-slate-50/50 dark:bg-[#131d33]/50 opacity-75'
                          : 'bg-slate-50 dark:bg-[#131d33] hover:bg-slate-100 dark:hover:bg-[#182542]'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 mt-1.5 rounded-full shrink-0 ${
                          notif.isRead ? 'bg-slate-300 dark:bg-slate-700' : 'bg-[#ef4444]'
                        }`}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[9.5px] font-bold uppercase text-red-600 dark:text-red-400">
                            {notif.category.replace(/_/g, ' ')}
                          </span>
                          <span className="text-[9.5px] text-slate-400">
                            {new Date(notif.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p className="text-[12px] font-semibold text-slate-800 dark:text-slate-100 leading-tight truncate mt-0.5">
                          {notif.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                          {notif.message}
                        </p>
                        <div className="flex items-center justify-between gap-2 mt-1 text-[9.5px] text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {new Date(notif.createdAt).toLocaleDateString()}
                          </span>
                          {resolveAdminTargetTab(notif) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!notif.isRead) handleMarkRead(notif.id);
                                const targetTab = resolveAdminTargetTab(notif);
                                if (targetTab) {
                                  setNotificationsOpen(false);
                                  onNavigateTab?.(targetTab);
                                }
                              }}
                              className="inline-flex items-center gap-0.5 text-blue-600 dark:text-blue-400 font-semibold hover:underline"
                            >
                              Open <ArrowRight className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Selected Operational Alert Detail Modal */}
          {selectedNotif && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
              <div className="bg-white dark:bg-[#0f172a] w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-3">
                <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-red-600">
                      {selectedNotif.category.replace(/_/g, ' ')}
                    </span>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                      {selectedNotif.title}
                    </h4>
                  </div>
                  <button onClick={() => setSelectedNotif(null)} className="p-1 text-slate-400 hover:text-slate-600">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {selectedNotif.message}
                </p>
                <p className="text-[11px] text-slate-400">
                  Logged: {new Date(selectedNotif.createdAt).toLocaleString()}
                </p>
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    onClick={() => setSelectedNotif(null)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                  >
                    Close
                  </button>
                  {resolveAdminTargetTab(selectedNotif) && (
                    <button
                      onClick={() => {
                        const tab = resolveAdminTargetTab(selectedNotif);
                        setSelectedNotif(null);
                        setNotificationsOpen(false);
                        if (tab) onNavigateTab?.(tab);
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
                    >
                      Go to Admin Section
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* User Profile or Sign-In Button */}
        {isAuthenticated && user ? (
          <button
            onClick={onProfileClick}
            className="flex items-center gap-2.5 cursor-pointer hover:opacity-95 transition-opacity text-left bg-transparent border-none p-0 focus:outline-none focus:ring-2 focus:ring-red-500/20 rounded-full"
            title="Open User Profile & Account Settings"
            aria-label="User Profile"
          >
            <div className="user-avatar-ring w-10 h-10 rounded-full ring-2 ring-slate-200 dark:ring-slate-700 overflow-hidden bg-slate-900 flex items-center justify-center text-white shrink-0 shadow-xs">
              <img
                src={user.avatarUrl || adminPhoto}
                alt={user.name}
                className="w-full h-full object-cover object-center"
              />
            </div>
            <div className="hidden sm:block text-left">
              <p className="text-[13px] font-bold text-[#0f172a] dark:text-white leading-tight">
                {user.name}
              </p>
              <p className="text-[11px] text-slate-400 font-medium leading-none mt-0.5 capitalize">
                {user.role.toLowerCase().replace('_', ' ')}
              </p>
            </div>
          </button>
        ) : (
          <button
            onClick={onProfileClick}
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 text-white text-xs font-semibold shadow-xs hover:shadow-md transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-red-500/30"
            title="Sign In or Register"
            aria-label="Sign In"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Sign In</span>
          </button>
        )}
      </div>
    </header>
  );
};
