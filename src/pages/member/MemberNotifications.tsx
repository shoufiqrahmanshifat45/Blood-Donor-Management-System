import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  Check,
  CheckCheck,
  Clock,
  AlertTriangle,
  Droplet,
  Calendar,
  Mail,
  Megaphone,
  HeartHandshake,
  RefreshCw,
  ArrowRight,
  X,
  AlertCircle,
} from 'lucide-react';
import { api } from '../../services/api';
import { NotificationCategory, NotificationItem } from '../../types/api';
import { useNotification } from '../../context/NotificationContext';

const CATEGORY_LABELS: Record<'ALL' | NotificationCategory, string> = {
  ALL: 'All Categories',
  EMERGENCY_ALERT: 'Emergency Alerts',
  DONOR_OPPORTUNITY: 'Donor Opportunities',
  REQUEST_UPDATE: 'Blood Requests',
  APPOINTMENT_UPDATE: 'Appointments',
  ADMIN_MESSAGE: 'Admin Messages',
  DONATION_UPDATE: 'Donations',
  SYSTEM_ANNOUNCEMENT: 'Announcements',
  DONOR_REGISTRATION: 'Donor Account',
  BLOOD_REQUEST: 'Blood Requests',
  DONOR_AVAILABILITY: 'Availability',
};

export const MemberNotifications: React.FC = () => {
  const navigate = useNavigate();
  const { success, error: notifyError } = useNotification();

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [selectedItem, setSelectedItem] = useState<NotificationItem | null>(null);

  const fetchNotifications = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setLoadError(null);
    try {
      const res = await api.getMemberNotifications({
        category: categoryFilter !== 'ALL' ? categoryFilter : undefined,
        status: statusFilter,
      });
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to load your notifications. Please try again.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [categoryFilter, statusFilter]);

  useEffect(() => {
    fetchNotifications();
    const interval = window.setInterval(() => {
      fetchNotifications(true);
    }, 30000);
    const onFocus = () => fetchNotifications(true);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [fetchNotifications]);

  const handleMarkAsRead = async (item: NotificationItem, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (item.isRead) return;
    try {
      await api.markNotificationRead(item.id);
      await fetchNotifications(true);
      window.dispatchEvent(new CustomEvent('redpulse:notifications-updated'));
    } catch (err: any) {
      notifyError('Action Failed', err?.message || 'Could not mark notification as read.');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api.markAllNotificationsRead('member');
      success('Updated', 'All member notifications marked as read.');
      await fetchNotifications(true);
      window.dispatchEvent(new CustomEvent('redpulse:notifications-updated'));
    } catch (err: any) {
      notifyError('Action Failed', err?.message || 'Could not mark all notifications as read.');
    }
  };

  const handleOpenNotification = async (item: NotificationItem) => {
    if (!item.isRead) {
      await api.markNotificationRead(item.id).catch(() => {});
      await fetchNotifications(true);
      window.dispatchEvent(new CustomEvent('redpulse:notifications-updated'));
    }

    if (item.category === 'ADMIN_MESSAGE' || item.category === 'SYSTEM_ANNOUNCEMENT') {
      setSelectedItem({ ...item, isRead: true });
      return;
    }

    if (item.bloodRequestId || item.relatedEntityType === 'BloodRequest') {
      const targetId = item.bloodRequestId || item.relatedEntityId;
      navigate(targetId ? `/member/requests?requestId=${encodeURIComponent(targetId)}` : '/member/requests');
      return;
    }

    if (item.appointmentId || item.relatedEntityType === 'Appointment') {
      navigate('/member/appointments');
      return;
    }

    if (item.category === 'DONATION_UPDATE' || item.relatedEntityType === 'BloodDonation') {
      navigate('/member/donation-history');
      return;
    }

    if (item.relatedEntityType === 'Donor') {
      navigate('/member/profile');
      return;
    }

    setSelectedItem({ ...item, isRead: true });
  };

  const getCategoryMeta = (cat: string) => {
    switch (cat) {
      case 'EMERGENCY_ALERT':
        return {
          icon: AlertTriangle,
          badge: 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400',
          iconWrap: 'bg-red-600 text-white',
        };
      case 'DONOR_OPPORTUNITY':
        return {
          icon: HeartHandshake,
          badge: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400',
          iconWrap: 'bg-rose-500 text-white',
        };
      case 'REQUEST_UPDATE':
        return {
          icon: Droplet,
          badge: 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400',
          iconWrap: 'bg-blue-600 text-white',
        };
      case 'APPOINTMENT_UPDATE':
        return {
          icon: Calendar,
          badge: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400',
          iconWrap: 'bg-amber-500 text-white',
        };
      case 'ADMIN_MESSAGE':
        return {
          icon: Mail,
          badge: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-400',
          iconWrap: 'bg-indigo-600 text-white',
        };
      case 'DONATION_UPDATE':
        return {
          icon: Check,
          badge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400',
          iconWrap: 'bg-emerald-600 text-white',
        };
      case 'SYSTEM_ANNOUNCEMENT':
      default:
        return {
          icon: Megaphone,
          badge: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
          iconWrap: 'bg-slate-700 text-white',
        };
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2.5">
            <Bell className="w-6 h-6 text-[#ef4444]" />
            <span>Member Notification Center</span>
            <span className="px-2.5 py-0.5 text-xs font-bold rounded-full bg-red-100 text-red-600 dark:bg-red-950/60 dark:text-red-400">
              {unreadCount} Unread
            </span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Targeted emergency blood requests, donation opportunities, appointment alerts, and administrator messages.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => fetchNotifications()}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {unreadCount > 0 && (
            <button
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark All as Read
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-[#0f172a] p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl">
            {(['all', 'unread', 'read'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setStatusFilter(tab)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize transition-all ${
                  statusFilter === tab
                    ? 'bg-white dark:bg-[#0c1527] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab === 'all' ? 'All Notifications' : tab === 'unread' ? `Unread (${unreadCount})` : 'Read'}
              </button>
            ))}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">All Categories</option>
            <option value="EMERGENCY_ALERT">Emergency Alerts</option>
            <option value="DONOR_OPPORTUNITY">Donor Opportunities</option>
            <option value="REQUEST_UPDATE">Blood Request Updates</option>
            <option value="APPOINTMENT_UPDATE">Appointments</option>
            <option value="ADMIN_MESSAGE">Admin Messages</option>
            <option value="DONATION_UPDATE">Verified Donations</option>
            <option value="SYSTEM_ANNOUNCEMENT">Website Announcements</option>
          </select>
        </div>
      </div>

      {loadError && (
        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 flex items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            onClick={() => fetchNotifications()}
            className="px-3 py-1 rounded-lg bg-red-600 text-white font-semibold hover:bg-red-700"
          >
            Retry
          </button>
        </div>
      )}

      {/* List */}
      <div className="space-y-2.5">
        {loading ? (
          <div className="bg-white dark:bg-[#0f172a] rounded-2xl p-10 text-center text-xs text-slate-400 border border-slate-200/80 dark:border-slate-800">
            Loading notifications from database...
          </div>
        ) : notifications.length === 0 ? (
          <div className="bg-white dark:bg-[#0f172a] rounded-2xl p-12 text-center border border-slate-200/80 dark:border-slate-800 space-y-2.5">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
              <Bell className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
              No Notifications Here
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              {statusFilter === 'unread'
                ? 'You are all caught up! All relevant alerts and messages have been read.'
                : 'No notifications or messages match the selected category right now.'}
            </p>
          </div>
        ) : (
          notifications.map((item) => {
            const meta = getCategoryMeta(item.category);
            const Icon = meta.icon;
            const catLabel = CATEGORY_LABELS[item.category] || item.category;
            return (
              <div
                key={item.id}
                onClick={() => handleOpenNotification(item)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleOpenNotification(item);
                  }
                }}
                className={`group p-4 rounded-2xl border transition-all cursor-pointer flex items-start gap-3.5 ${
                  item.isRead
                    ? 'bg-white/80 dark:bg-[#0f172a]/70 border-slate-200/70 dark:border-slate-800/80 opacity-85 hover:opacity-100'
                    : 'bg-white dark:bg-[#0f172a] border-red-200/80 dark:border-red-900/50 shadow-xs hover:shadow-md'
                }`}
              >
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${meta.iconWrap}`}>
                  <Icon className="w-5 h-5" />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${meta.badge}`}>
                        {catLabel}
                      </span>
                      {!item.isRead && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-red-600 dark:text-red-400">
                          <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                          New
                        </span>
                      )}
                      {item.relatedEntityType && (
                        <span className="text-[10.5px] font-medium text-slate-400">
                          Ref: {item.relatedEntityType}
                          {item.relatedEntityId ? ` #${item.relatedEntityId.slice(0, 6).toUpperCase()}` : ''}
                        </span>
                      )}
                    </div>

                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 shrink-0">
                      <Clock className="w-3 h-3" />
                      {new Date(item.createdAt).toLocaleString()}
                    </span>
                  </div>

                  <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-1.5 leading-snug">
                    {item.title}
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    {item.message}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 text-xs">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 dark:text-red-400 group-hover:underline">
                      {item.category === 'ADMIN_MESSAGE' || item.category === 'SYSTEM_ANNOUNCEMENT'
                        ? 'Open Message Details'
                        : 'Open Related Section'}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>

                    <div className="flex items-center gap-2">
                      {!item.isRead ? (
                        <button
                          type="button"
                          onClick={(e) => handleMarkAsRead(item, e)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:text-emerald-700"
                        >
                          <Check className="w-3 h-3" /> Mark as Read
                        </button>
                      ) : (
                        <span className="text-[10.5px] text-slate-400">
                          Read {item.readAt ? `on ${new Date(item.readAt).toLocaleDateString()}` : ''}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Message / Announcement Details Modal */}
      {selectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#0f172a] w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-400">
                  {CATEGORY_LABELS[selectedItem.category] || selectedItem.category}
                </span>
                <h3 className="text-base font-bold text-slate-900 dark:text-white mt-2">
                  {selectedItem.title}
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Received {new Date(selectedItem.createdAt).toLocaleString()}
                </p>
              </div>
              <button
                onClick={() => setSelectedItem(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
              {selectedItem.message}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
              {(selectedItem.bloodRequestId || selectedItem.appointmentId) && (
                <button
                  type="button"
                  onClick={() => {
                    const target = selectedItem;
                    setSelectedItem(null);
                    if (target.bloodRequestId) {
                      navigate(`/member/requests?requestId=${encodeURIComponent(target.bloodRequestId)}`);
                    } else if (target.appointmentId) {
                      navigate('/member/appointments');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-600 text-white font-semibold hover:bg-red-700"
                >
                  Open Linked {selectedItem.bloodRequestId ? 'Blood Request' : 'Appointment'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                className="ml-auto px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-slate-600 dark:text-slate-300"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
