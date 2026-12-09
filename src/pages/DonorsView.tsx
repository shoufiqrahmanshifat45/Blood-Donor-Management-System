import React, { useState, useEffect } from 'react';
import {
  Search,
  Filter,
  UserPlus,
  Phone,
  Mail,
  MapPin,
  ChevronLeft,
  ChevronRight,
  Eye,
  Calendar,
  CheckCircle2,
  Clock,
  AlertCircle,
  ArrowUpDown,
  RotateCcw,
  Edit3,
  Trash2,
  MessageSquare,
  Megaphone,
} from 'lucide-react';
import { api } from '../services/api';
import { DetailedDonor, BANGLADESH_DISTRICTS } from '../data/mockData';
import { DonorProfileModal } from './DonorProfileModal';
import { DonorRegistrationModal } from './DonorRegistrationModal';
import { useNotification } from '../context/NotificationContext';
import { NotificationItem } from '../types/api';
import { getBloodGroupColor, getBloodGroupFilterClasses } from '../utils/bloodGroupColors';

interface DonorsViewProps {
  onBookAppointment?: (donor: DetailedDonor) => void;
  onRequestBlood?: (donor: DetailedDonor) => void;
  initialSearchQuery?: string;
  onDataChange?: () => void;
}

export const DonorsView: React.FC<DonorsViewProps> = ({
  onBookAppointment,
  onRequestBlood,
  initialSearchQuery = '',
  onDataChange,
}) => {
  const { success, error } = useNotification();
  const [donors, setDonors] = useState<DetailedDonor[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & Search
  const [search, setSearch] = useState(initialSearchQuery);
  const [selectedBloodGroup, setSelectedBloodGroup] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [selectedDistrict, setSelectedDistrict] = useState<string>('ALL');
  const [availabilityFilter, setAvailabilityFilter] = useState<'ALL' | 'AVAILABLE' | 'UNAVAILABLE'>('ALL');
  const [sortBy, setSortBy] = useState<'donations' | 'name' | 'age'>('donations');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 8;

  // Modals
  const [selectedDonor, setSelectedDonor] = useState<DetailedDonor | null>(null);
  const [isRegisterOpen, setIsRegisterOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DetailedDonor | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Direct Message Modal
  const [messageTarget, setMessageTarget] = useState<DetailedDonor | null>(null);
  const [messageTitle, setMessageTitle] = useState('');
  const [messageBody, setMessageBody] = useState('');
  const [messageChannel, setMessageChannel] = useState<'IN_APP' | 'EMAIL'>('IN_APP');
  const [isSendingMsg, setIsSendingMsg] = useState(false);

  // Targeted Announcement & Outbound Message History Modal
  const [isCommsOpen, setIsCommsOpen] = useState(false);
  const [commsTab, setCommsTab] = useState<'compose' | 'history'>('compose');
  const [commsMode, setCommsMode] = useState<'ELIGIBLE_DONOR_GROUP' | 'ALL_MEMBERS'>('ELIGIBLE_DONOR_GROUP');
  const [commsBloodGroup, setCommsBloodGroup] = useState('ALL');
  const [commsDistrict, setCommsDistrict] = useState('ALL');
  const [commsTitle, setCommsTitle] = useState('');
  const [commsBody, setCommsBody] = useState('');
  const [msgHistory, setMsgHistory] = useState<NotificationItem[]>([]);

  const bloodGroups = ['ALL', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

  const loadDonors = async () => {
    setLoading(true);
    try {
      const res = await api.searchDonors({ limit: 100 });
      setDonors(res?.donors || []);
    } catch (err) {
      console.warn('⚠️ Could not load donors from API:', err);
      setDonors([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDonors();
  }, []);

  useEffect(() => {
    if (initialSearchQuery) {
      setSearch(initialSearchQuery);
    }
  }, [initialSearchQuery]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const res = await api.deleteDonor(deleteTarget.id);
      success(
        res.softDeleted ? 'Donor Archived Safely' : 'Donor Deleted',
        res.message
      );
      setDonors((prev) => prev.filter((d) => d.id !== deleteTarget.id));
      if (selectedDonor?.id === deleteTarget.id) setSelectedDonor(null);
      setDeleteTarget(null);
      onDataChange?.();
    } catch (err: any) {
      error('Delete Failed', err?.message || 'Unable to delete donor record.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSendDonorMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!messageTarget || !messageTitle.trim() || !messageBody.trim()) return;
    setIsSendingMsg(true);
    try {
      const res = await api.sendDonorMessage({
        donorId: messageTarget.id,
        title: messageTitle.trim(),
        message: messageBody.trim(),
        channel: messageChannel,
      });
      success('Message Recorded', res.message);
      setMessageTarget(null);
      setMessageTitle('');
      setMessageBody('');
    } catch (err: any) {
      error('Message Failed', err?.message || 'Unable to send donor message.');
    } finally {
      setIsSendingMsg(false);
    }
  };

  // Filter & Sort Logic
  const filteredDonors = donors.filter((d) => {
    const s = (search || '').toLowerCase().trim();
    const matchesSearch =
      !s ||
      Boolean(d.name && d.name.toLowerCase().includes(s)) ||
      Boolean(d.phone && d.phone.includes(s)) ||
      Boolean(d.email && d.email.toLowerCase().includes(s)) ||
      Boolean(d.district && d.district.toLowerCase().includes(s)) ||
      Boolean(d.thana && d.thana.toLowerCase().includes(s)) ||
      Boolean(d.bloodGroup && d.bloodGroup.toLowerCase().includes(s));

    const matchesBg = selectedBloodGroup === 'ALL' || d.bloodGroup === selectedBloodGroup;
    const matchesStatus = selectedStatus === 'ALL' || d.status === selectedStatus;
    const matchesDistrict =
      selectedDistrict === 'ALL' ||
      (d.district && d.district.toLowerCase() === selectedDistrict.toLowerCase());
    const matchesAvailability =
      availabilityFilter === 'ALL' ||
      (availabilityFilter === 'AVAILABLE' ? d.isAvailable !== false : d.isAvailable === false);

    return Boolean(matchesSearch && matchesBg && matchesStatus && matchesDistrict && matchesAvailability);
  });

  const sortedDonors = [...filteredDonors].sort((a, b) => {
    if (sortBy === 'donations') return (b.totalDonations || 0) - (a.totalDonations || 0);
    if (sortBy === 'name') return (a.name || '').localeCompare(b.name || '');
    if (sortBy === 'age') return (a.age || 0) - (b.age || 0);
    return 0;
  });

  // Pagination Slice
  const totalPages = Math.ceil(sortedDonors.length / pageSize) || 1;
  const paginatedDonors = sortedDonors.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const resetFilters = () => {
    setSearch('');
    setSelectedBloodGroup('ALL');
    setSelectedStatus('ALL');
    setSelectedDistrict('ALL');
    setSortBy('donations');
    setCurrentPage(1);
  };

  // Metrics summary
  const totalEligible = donors.filter((d) => d.status === 'Eligible').length;
  const totalEmergency = donors.filter((d) => Boolean(d.readyForEmergency)).length;

  return (
    <div className="space-y-4">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Donor Directory
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Verified blood donors database supporting all 8 blood groups across Bangladesh
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            onClick={async () => {
              setIsCommsOpen(true);
              const hist = await api.getNotificationMessageHistory().catch(() => ({ notifications: [], unreadCount: 0 }));
              setMsgHistory(hist.notifications);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 hover:bg-indigo-100 transition-colors"
          >
            <Megaphone className="w-4 h-4" />
            <span>Announcements & History</span>
          </button>
          <button
            onClick={() => setIsRegisterOpen(true)}
            className="custom-accent-btn inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#ef4444] text-white shadow-md shadow-red-500/25 hover:bg-red-600 transition-colors"
          >
            <UserPlus className="w-4 h-4 stroke-[2.2]" />
            <span>Register New Donor</span>
          </button>
        </div>
      </div>

      {/* KPI Stat Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3.5 bg-white dark:bg-[#0c1527] rounded-2xl border border-slate-100 dark:border-slate-800 shadow-2xs">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Total Registered</p>
          <p className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">{donors.length}</p>
          <span className="text-[10px] text-blue-500 font-semibold">Active in System</span>
        </div>
        <div className="p-3.5 bg-white dark:bg-[#0c1527] rounded-2xl border border-slate-100 dark:border-slate-800 shadow-2xs">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Eligible Now</p>
          <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">{totalEligible}</p>
          <span className="text-[10px] text-emerald-600 font-semibold">Ready to Donate</span>
        </div>
        <div className="p-3.5 bg-white dark:bg-[#0c1527] rounded-2xl border border-slate-100 dark:border-slate-800 shadow-2xs">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">24/7 Emergency SOS</p>
          <p className="text-xl font-bold text-red-500 mt-0.5">{totalEmergency}</p>
          <span className="text-[10px] text-red-500 font-semibold">Rapid Response</span>
        </div>
        <div className="p-3.5 bg-white dark:bg-[#0c1527] rounded-2xl border border-slate-100 dark:border-slate-800 shadow-2xs">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Universal Donors (O-)</p>
          <p className="text-xl font-bold text-purple-600 dark:text-purple-400 mt-0.5">
            {donors.filter((d) => d.bloodGroup === 'O-').length}
          </p>
          <span className="text-[10px] text-purple-500 font-semibold">Golden Rarity</span>
        </div>
      </div>

      {/* Main Filter & Control Panel */}
      <div className="p-4 bg-white dark:bg-[#0c1527] rounded-2xl border border-slate-100 dark:border-slate-800 space-y-3.5 shadow-2xs">
        {/* Search Bar + Controls */}
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1 search-bar-container">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none search-bar-icon" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search donor name, phone, district, thana..."
              className="search-bar-input w-full pl-10 pr-4 py-2 text-xs md:text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 rounded-xl text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-red-500 transition-all"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* District Select */}
            <select
              value={selectedDistrict}
              onChange={(e) => {
                setSelectedDistrict(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 rounded-xl text-xs text-slate-700 dark:text-slate-200 focus:outline-none font-medium"
            >
              <option value="ALL">All Districts</option>
              {BANGLADESH_DISTRICTS.map((dist) => (
                <option key={dist} value={dist}>
                  {dist}
                </option>
              ))}
            </select>

            {/* Status Select */}
            <select
              value={selectedStatus}
              onChange={(e) => {
                setSelectedStatus(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 rounded-xl text-xs text-slate-700 dark:text-slate-200 focus:outline-none font-medium"
            >
              <option value="ALL">All Status</option>
              <option value="Eligible">Eligible Only</option>
              <option value="Ineligible">Ineligible</option>
              <option value="Pending">Pending</option>
            </select>

            {/* Availability Filter */}
            <select
              value={availabilityFilter}
              onChange={(e) => {
                setAvailabilityFilter(e.target.value as any);
                setCurrentPage(1);
              }}
              className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 rounded-xl text-xs text-slate-700 dark:text-slate-200 focus:outline-none font-medium"
            >
              <option value="ALL">All Availability</option>
              <option value="AVAILABLE">Available</option>
              <option value="UNAVAILABLE">Unavailable</option>
            </select>

            {/* Sort Select */}
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 rounded-xl text-xs text-slate-700 dark:text-slate-200 focus:outline-none font-medium"
            >
              <option value="donations">Sort by Donations</option>
              <option value="name">Sort by Name (A-Z)</option>
              <option value="age">Sort by Age</option>
            </select>

            {/* Clear Button */}
            {(search || selectedBloodGroup !== 'ALL' || selectedStatus !== 'ALL' || selectedDistrict !== 'ALL' || availabilityFilter !== 'ALL') && (
              <button
                onClick={() => {
                  setAvailabilityFilter('ALL');
                  resetFilters();
                }}
                className="p-2 text-slate-500 hover:text-slate-800 dark:hover:text-white rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                title="Reset Filters"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* 8 Blood Group Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-0.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mr-1 shrink-0">
            Group:
          </span>
          {bloodGroups.map((bg) => {
            const isSelected = selectedBloodGroup === bg;
            return (
              <button
                key={bg}
                onClick={() => {
                  setSelectedBloodGroup(bg);
                  setCurrentPage(1);
                }}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all shrink-0 ${getBloodGroupFilterClasses(bg, isSelected)}`}
              >
                {bg}
              </button>
            );
          })}
        </div>
      </div>

      {/* Donors Table */}
      <div className="bg-white dark:bg-[#0c1527] rounded-2xl border border-slate-100 dark:border-slate-800 overflow-hidden shadow-2xs">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading donor database...</div>
        ) : paginatedDonors.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto text-slate-400">
              <Search className="w-6 h-6" />
            </div>
            <h4 className="font-bold text-sm text-slate-800 dark:text-slate-200">No matching donors found</h4>
            <p className="text-xs text-slate-400 max-w-sm mx-auto">
              We couldn't find any donors matching your filter criteria. Try searching a different blood group or area.
            </p>
            <button
              onClick={resetFilters}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 transition-colors"
            >
              Reset All Filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/75 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider text-[10.5px]">
                <tr>
                  <th className="py-3.5 px-4">Blood Group</th>
                  <th className="py-3.5 px-4">Donor Name & Info</th>
                  <th className="py-3.5 px-4">Location</th>
                  <th className="py-3.5 px-4">Contact</th>
                  <th className="py-3.5 px-4 text-center">Donations</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 text-slate-700 dark:text-slate-200">
                {paginatedDonors.map((d) => {
                  const isEligible = d.status === 'Eligible';
                  return (
                    <tr
                      key={d.id}
                      className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors cursor-pointer"
                      onClick={() => setSelectedDonor(d)}
                    >
                      {/* Blood Group Badge */}
                      <td className="py-3 px-4">
                        <div
                          className={`w-9 h-9 rounded-xl font-black flex items-center justify-center text-sm shadow-2xs border ${getBloodGroupColor(d.bloodGroup).badge}`}
                        >
                          {d.bloodGroup}
                        </div>
                      </td>

                      {/* Name & ID */}
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-white leading-tight">
                          {d.name}
                        </div>
                        <div className="text-[10.5px] text-slate-400 mt-0.5">
                          {d.id?.startsWith('DNR-') ? d.id : `DNR-${d.id?.slice(0, 8).toUpperCase()}`} • {d.gender}, {d.age} yrs
                        </div>
                      </td>

                      {/* Location */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {d.thana ? `${d.thana}, ` : ''}{d.district}
                          </span>
                        </div>
                      </td>

                      {/* Contact */}
                      <td className="py-3 px-4">
                        <div className="font-medium">{d.phone}</div>
                        <div className="text-[10px] text-slate-400 truncate max-w-[140px]">
                          {d.email || 'No email provided'}
                        </div>
                      </td>

                      {/* Donations count */}
                      <td className="py-3 px-4 text-center">
                        <span className="inline-block px-2 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-bold rounded-lg text-xs">
                          {d.totalDonations}
                        </span>
                      </td>

                      {/* Status */}
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                            isEligible
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                              : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${isEligible ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                          {d.status}
                        </span>
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setSelectedDonor(d)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            title="View Full Profile"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setSelectedDonor(d)}
                            className="p-1.5 rounded-lg text-blue-500 hover:text-blue-700 dark:hover:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                            title="Edit Donor Record"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => {
                              setMessageTarget(d);
                              setMessageTitle(`RedPulse Notice for ${d.name}`);
                              setMessageBody('');
                            }}
                            className="p-1.5 rounded-lg text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors"
                            title={`Message ${d.name}`}
                          >
                            <MessageSquare className="w-4 h-4" />
                          </button>
                          <a
                            href={`tel:${d.phone}`}
                            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors"
                            title={`Call ${d.name}`}
                          >
                            <Phone className="w-4 h-4" />
                          </a>
                          <button
                            onClick={() => setDeleteTarget(d)}
                            className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                            title={`Delete ${d.name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        {sortedDonors.length > pageSize && (
          <div className="px-4 py-3 bg-slate-50/60 dark:bg-slate-800/30 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
            <div>
              Showing <span className="font-semibold text-slate-800 dark:text-white">{(currentPage - 1) * pageSize + 1}</span> to{' '}
              <span className="font-semibold text-slate-800 dark:text-white">
                {Math.min(currentPage * pageSize, sortedDonors.length)}
              </span>{' '}
              of <span className="font-semibold text-slate-800 dark:text-white">{sortedDonors.length}</span> donors
            </div>

            <div className="flex items-center gap-1.5">
              <button
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 font-medium">
                Page {currentPage} of {totalPages}
              </span>
              <button
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Profile Modal */}
      {selectedDonor && (
        <DonorProfileModal
          donor={selectedDonor}
          onClose={() => setSelectedDonor(null)}
          onBookAppointment={onBookAppointment}
          onRequestBlood={onRequestBlood}
          onDonorUpdated={(updated) => {
            setSelectedDonor(updated);
            setDonors((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
            onDataChange?.();
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#0f172a] rounded-2xl border border-slate-100 dark:border-slate-800 shadow-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Confirm Donor Removal</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Are you sure you want to remove <strong>{deleteTarget.name}</strong>{' '}
              <span
                className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[11px] font-bold border align-middle ${getBloodGroupColor(deleteTarget.bloodGroup).badge}`}
              >
                {deleteTarget.bloodGroup}
              </span>{' '}
              from the active donor directory? If this donor has historical donations or appointments, RedPulse will safely archive (soft-delete) the profile while preserving historical medical records.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-700 text-white disabled:opacity-60"
              >
                {isDeleting ? 'Removing...' : 'Confirm Remove'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Message Donor Modal */}
      {messageTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#0f172a] rounded-2xl border border-slate-100 dark:border-slate-800 shadow-xl w-full max-w-md p-6">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Message Donor: {messageTarget.name}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5 flex items-center gap-2">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border ${getBloodGroupColor(messageTarget.bloodGroup).badge}`}
              >
                {messageTarget.bloodGroup}
              </span>
              <span>{messageTarget.phone}</span>
            </p>
            <form onSubmit={handleSendDonorMessage} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Channel</label>
                <select
                  value={messageChannel}
                  onChange={(e) => setMessageChannel(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                >
                  <option value="IN_APP">In-App Notification Portal</option>
                  <option value="EMAIL">Email (if provider & donor email configured)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Subject</label>
                <input
                  type="text"
                  required
                  value={messageTitle}
                  onChange={(e) => setMessageTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Message</label>
                <textarea
                  rows={3}
                  required
                  value={messageBody}
                  onChange={(e) => setMessageBody(e.target.value)}
                  placeholder="Write your coordination or urgent donation message..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 resize-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMessageTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSendingMsg}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold disabled:opacity-60"
                >
                  {isSendingMsg ? 'Sending...' : 'Send Message'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Announcements & Separate Communication History Modal */}
      {isCommsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#0f172a] rounded-2xl border border-slate-100 dark:border-slate-800 shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Donor Announcements & Message History
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Send targeted donor alerts or view private member communication logs (kept separate from Admin operational bell).
                </p>
              </div>
              <button
                onClick={() => setIsCommsOpen(false)}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Close
              </button>
            </div>

            <div className="px-5 pt-3 flex gap-2 border-b border-slate-100 dark:border-slate-800 text-xs font-semibold">
              <button
                onClick={() => setCommsTab('compose')}
                className={`pb-2.5 px-2 border-b-2 transition-colors ${
                  commsTab === 'compose'
                    ? 'border-red-600 text-red-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Compose Broadcast / Target Group
              </button>
              <button
                onClick={async () => {
                  setCommsTab('history');
                  const hist = await api.getNotificationMessageHistory().catch(() => ({ notifications: [], unreadCount: 0 }));
                  setMsgHistory(hist.notifications);
                }}
                className={`pb-2.5 px-2 border-b-2 transition-colors ${
                  commsTab === 'history'
                    ? 'border-red-600 text-red-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Communication History ({msgHistory.length})
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 text-xs">
              {commsTab === 'compose' ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setIsSendingMsg(true);
                    try {
                      const res = await api.sendMemberOrAnnouncement({
                        mode: commsMode,
                        bloodGroup: commsMode === 'ELIGIBLE_DONOR_GROUP' ? commsBloodGroup : undefined,
                        district: commsMode === 'ELIGIBLE_DONOR_GROUP' ? commsDistrict : undefined,
                        title: commsTitle.trim(),
                        message: commsBody.trim(),
                      });
                      success('Announcement Sent', res.message);
                      setCommsTitle('');
                      setCommsBody('');
                      const hist = await api.getNotificationMessageHistory().catch(() => ({ notifications: [], unreadCount: 0 }));
                      setMsgHistory(hist.notifications);
                    } catch (err: any) {
                      error('Send Failed', err?.message || 'Unable to dispatch announcement.');
                    } finally {
                      setIsSendingMsg(false);
                    }
                  }}
                  className="space-y-3"
                >
                  <div>
                    <label className="block font-semibold mb-1">Target Audience</label>
                    <select
                      value={commsMode}
                      onChange={(e) => setCommsMode(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700"
                    >
                      <option value="ELIGIBLE_DONOR_GROUP">Eligible Donors by Blood Group & District</option>
                      <option value="ALL_MEMBERS">All Active Website Members (Admin Announcement)</option>
                    </select>
                  </div>

                  {commsMode === 'ELIGIBLE_DONOR_GROUP' && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold mb-1">Blood Group</label>
                        <select
                          value={commsBloodGroup}
                          onChange={(e) => setCommsBloodGroup(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700"
                        >
                          <option value="ALL">All Blood Groups</option>
                          {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                            <option key={bg} value={bg}>{bg}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">District</label>
                        <select
                          value={commsDistrict}
                          onChange={(e) => setCommsDistrict(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700"
                        >
                          <option value="ALL">All Districts</option>
                          {BANGLADESH_DISTRICTS.map((dist) => (
                            <option key={dist} value={dist}>{dist}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block font-semibold mb-1">Title</label>
                    <input
                      type="text"
                      required
                      value={commsTitle}
                      onChange={(e) => setCommsTitle(e.target.value)}
                      placeholder="e.g. Dhaka Voluntary Blood Donation Camp Notice"
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Message</label>
                    <textarea
                      rows={4}
                      required
                      value={commsBody}
                      onChange={(e) => setCommsBody(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#131d33] border border-slate-200 dark:border-slate-700 resize-none"
                    />
                  </div>
                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={isSendingMsg}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold disabled:opacity-60"
                    >
                      {isSendingMsg ? 'Dispatching...' : 'Send Targeted Notification'}
                    </button>
                  </div>
                </form>
              ) : msgHistory.length === 0 ? (
                <p className="text-center text-slate-400 py-8">No outbound member communications recorded yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {msgHistory.map((m) => (
                    <div key={m.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#131d33] border border-slate-100 dark:border-slate-800">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-800 dark:text-white">{m.title}</span>
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-400">
                          {m.deliveryStatus} {m.isRead ? '· Read' : '· Unread'}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 mt-1">{m.message}</p>
                      <div className="flex items-center justify-between text-[10.5px] text-slate-400 mt-1.5">
                        <span>To: {m.recipientLabel || 'Member'}</span>
                        <span>{new Date(m.createdAt).toLocaleString()}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Registration Modal */}
      <DonorRegistrationModal
        isOpen={isRegisterOpen}
        onClose={() => setIsRegisterOpen(false)}
        onSuccess={() => {
          loadDonors();
          onDataChange?.();
        }}
      />
    </div>
  );
};
