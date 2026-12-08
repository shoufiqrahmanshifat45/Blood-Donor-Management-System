import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Menu, Search, Bell, X, Clock, LogIn, Globe, UserCheck, CheckCheck } from 'lucide-react';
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
}

export const Navbar: React.FC<NavbarProps> = ({
  onMenuToggle,
  searchQuery,
  onSearchChange,
  onProfileClick,
  onSearchSubmit,
}) => {
  const { photo: adminPhoto } = useAdminPhoto();
  const { user, isAuthenticated } = useAuth();
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const notifRef = useRef<HTMLDivElement>(null);

  const loadNotifications = useCallback(async () => {
    if (!isAuthenticated) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    const res = await api.getNotifications();
    setNotifications(res.notifications);
    setUnreadCount(res.unreadCount);
  }, [isAuthenticated]);

  useEffect(() => {
    loadNotifications();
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
      await api.markAllNotificationsRead();
      await loadNotifications();
    } catch {
      // ignore silently
    }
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

          {/* Interactive Notifications Panel */}
          {notificationsOpen && (
            <div className="notification-panel absolute right-0 mt-2 w-80 sm:w-96 bg-white dark:bg-[#0f172a] rounded-2xl shadow-xl border border-slate-100 dark:border-slate-800 p-3 z-50 animate-in fade-in zoom-in-95">
              <div className="flex items-center justify-between pb-2.5 mb-2 border-b border-slate-100 dark:border-slate-800/80 px-1">
                <div className="flex items-center gap-2">
                  <h4 className="font-bold text-[13px] text-slate-900 dark:text-white">Notifications</h4>
                  <span className="notification-badge px-1.5 py-0.5 text-[10px] font-bold rounded-md bg-red-100 text-red-600 dark:bg-red-950/60 dark:text-red-400">
                    {unreadCount} Unread
                  </span>
                </div>
                <div className="flex items-center gap-1">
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

              <div className="space-y-2 max-h-80 overflow-y-auto">
                {notifications.length === 0 ? (
                  <p className="text-center text-xs text-slate-400 py-6">
                    No notifications recorded yet.
                  </p>
                ) : (
                  notifications.slice(0, 15).map((notif) => (
                    <button
                      key={notif.id}
                      type="button"
                      onClick={() => {
                        if (!notif.isRead) handleMarkRead(notif.id);
                      }}
                      className={`w-full text-left p-2.5 rounded-xl transition-colors flex items-start gap-2.5 ${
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
                        <p className="text-[12px] font-semibold text-slate-800 dark:text-slate-100 leading-tight truncate">
                          {notif.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                          {notif.message}
                        </p>
                        <div className="flex items-center justify-between gap-2 mt-1 text-[9.5px] text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {new Date(notif.createdAt).toLocaleString()}
                          </span>
                          {notif.recipientLabel && (
                            <span className="truncate max-w-[140px]">{notif.recipientLabel}</span>
                          )}
                        </div>
                      </div>
                    </button>
                  ))
                )}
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
