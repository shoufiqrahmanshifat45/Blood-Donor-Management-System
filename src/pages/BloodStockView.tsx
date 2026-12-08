import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw, Plus, Minus, ShieldCheck, AlertTriangle, Droplets } from 'lucide-react';
import { api } from '../services/api';
import { BloodStockItem } from '../types/api';
import { getBloodGroupColor } from '../utils/bloodGroupColors';
import { useNotification } from '../context/NotificationContext';

interface BloodStockViewProps {
  onDataChange?: () => void;
}

export const BloodStockView: React.FC<BloodStockViewProps> = ({ onDataChange }) => {
  const { success, error } = useNotification();
  const [stocks, setStocks] = useState<BloodStockItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingGroup, setUpdatingGroup] = useState<string | null>(null);

  const loadStock = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getBloodStock();
      setStocks(data);
    } catch (err: any) {
      error('Stock Load Error', err?.message || 'Unable to load blood stock from database.');
    } finally {
      setLoading(false);
    }
  }, [error]);

  useEffect(() => {
    loadStock();
  }, [loadStock]);

  const handleAdjust = async (bloodGroup: string, delta: number) => {
    setUpdatingGroup(bloodGroup);
    try {
      await api.updateBloodStock(bloodGroup, delta);
      success(
        'Inventory Updated',
        `${bloodGroup} stock ${delta > 0 ? `increased by ${delta}` : `decreased by ${Math.abs(delta)}`} unit(s).`
      );
      await loadStock();
      onDataChange?.();
    } catch (err: any) {
      error('Adjustment Failed', err?.message || 'Unable to update blood inventory.');
    } finally {
      setUpdatingGroup(null);
    }
  };

  const totalAvailable = stocks.reduce((sum, s) => sum + s.availableUnits, 0);
  const totalReserved = stocks.reduce((sum, s) => sum + s.reservedUnits, 0);
  const criticalOrLow = stocks.filter((s) => s.status !== 'Good').length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0f172a] dark:text-white">Blood Stock Inventory</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Real-time blood bank unit availability across all 8 ABO/Rh blood groups.
          </p>
        </div>

        <button
          onClick={loadStock}
          className="inline-flex items-center gap-2 px-4 py-2 bg-white dark:bg-[#0c1527] border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Inventory
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-[#0c1527] p-4 rounded-2xl border border-slate-100 dark:border-slate-800 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
            <Droplets className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Total Available Units</p>
            <p className="text-xl font-bold text-slate-900 dark:text-white">{totalAvailable}</p>
          </div>
        </div>
        <div className="bg-white dark:bg-[#0c1527] p-4 rounded-2xl border border-slate-100 dark:border-slate-800 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-950/60 flex items-center justify-center text-blue-600 dark:text-blue-400">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Reserved Units</p>
            <p className="text-xl font-bold text-slate-900 dark:text-white">{totalReserved}</p>
          </div>
        </div>
        <div className="bg-white dark:bg-[#0c1527] p-4 rounded-2xl border border-slate-100 dark:border-slate-800 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 flex items-center justify-center text-amber-600 dark:text-amber-400">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Low / Critical Groups</p>
            <p className="text-xl font-bold text-slate-900 dark:text-white">{criticalOrLow}</p>
          </div>
        </div>
      </div>

      {/* 8-group Grid */}
      {loading && stocks.length === 0 ? (
        <div className="bg-white dark:bg-[#0c1527] rounded-2xl p-10 text-center text-xs text-slate-400 border border-slate-100 dark:border-slate-800">
          Loading blood stock inventory...
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {stocks.map((item) => {
            const colorDef = getBloodGroupColor(item.bloodGroup);
            const isBusy = updatingGroup === item.bloodGroup;
            return (
              <div
                key={item.id || item.bloodGroup}
                className="bg-white dark:bg-[#0c1527] rounded-2xl p-5 border border-slate-100 dark:border-slate-800 shadow-xs flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between">
                  <span
                    style={{ backgroundColor: colorDef.hex }}
                    className="px-3 py-1 rounded-lg text-sm font-bold text-white shadow-xs"
                  >
                    {item.bloodGroup}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                      item.status === 'Good'
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                        : item.status === 'Low'
                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400'
                        : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>

                <div>
                  <p className="text-3xl font-extrabold text-[#0f172a] dark:text-white">{item.availableUnits}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Available unit(s) · {item.reservedUnits} reserved
                  </p>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={isBusy || item.availableUnits <= 0}
                    onClick={() => handleAdjust(item.bloodGroup, -1)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-red-50 hover:text-red-600 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40"
                  >
                    <Minus className="w-3.5 h-3.5" /> 1 Unit
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleAdjust(item.bloodGroup, 1)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 text-xs font-semibold text-emerald-700 dark:text-emerald-400 disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" /> 1 Unit
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
