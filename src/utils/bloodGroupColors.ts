// Centralized unique, accessible colors and styling for every blood group across RedPulse.
// Explicit color spec:
//   A+  : Red          (#EF4444)
//   A-  : Orange       (#F97316)
//   B+  : Blue         (#3B82F6)
//   B-  : Cyan         (#06B6D4)
//   AB+ : Purple       (#A855F7)
//   AB- : Magenta      (#D946EF)
//   O+  : Green        (#10B981)
//   O-  : Yellow/Amber (#EAB308)

export interface BloodGroupColorDef {
  bg: string;
  text: string;
  hex: string;
  name: string;
  badge: string;
  filterIdle: string;
  filterActive: string;
  dot: string;
}

export const ALL_BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

export const BLOOD_GROUP_COLORS: Record<string, BloodGroupColorDef> = {
  'A+': {
    bg: 'bg-[#EF4444]',
    text: 'text-white',
    hex: '#EF4444',
    name: 'Red',
    badge:
      'bg-red-500/15 dark:bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/35 dark:border-red-400/40',
    filterIdle:
      'bg-red-500/10 text-red-700 dark:text-red-300 border border-red-500/25 hover:bg-red-500/20',
    filterActive:
      'bg-[#EF4444] text-white border border-[#EF4444] shadow-xs ring-2 ring-[#EF4444]/30',
    dot: 'bg-[#EF4444]',
  },
  'A-': {
    bg: 'bg-[#F97316]',
    text: 'text-slate-950',
    hex: '#F97316',
    name: 'Orange',
    badge:
      'bg-orange-500/15 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/35 dark:border-orange-400/40',
    filterIdle:
      'bg-orange-500/10 text-orange-700 dark:text-orange-300 border border-orange-500/25 hover:bg-orange-500/20',
    filterActive:
      'bg-[#F97316] text-slate-950 border border-[#F97316] shadow-xs ring-2 ring-[#F97316]/30',
    dot: 'bg-[#F97316]',
  },
  'B+': {
    bg: 'bg-[#3B82F6]',
    text: 'text-white',
    hex: '#3B82F6',
    name: 'Blue',
    badge:
      'bg-blue-500/15 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/35 dark:border-blue-400/40',
    filterIdle:
      'bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/25 hover:bg-blue-500/20',
    filterActive:
      'bg-[#3B82F6] text-white border border-[#3B82F6] shadow-xs ring-2 ring-[#3B82F6]/30',
    dot: 'bg-[#3B82F6]',
  },
  'B-': {
    bg: 'bg-[#06B6D4]',
    text: 'text-slate-950',
    hex: '#06B6D4',
    name: 'Cyan',
    badge:
      'bg-cyan-500/15 dark:bg-cyan-500/15 text-cyan-800 dark:text-cyan-300 border-cyan-500/35 dark:border-cyan-400/40',
    filterIdle:
      'bg-cyan-500/10 text-cyan-800 dark:text-cyan-300 border border-cyan-500/25 hover:bg-cyan-500/20',
    filterActive:
      'bg-[#06B6D4] text-slate-950 border border-[#06B6D4] shadow-xs ring-2 ring-[#06B6D4]/30',
    dot: 'bg-[#06B6D4]',
  },
  'AB+': {
    bg: 'bg-[#A855F7]',
    text: 'text-white',
    hex: '#A855F7',
    name: 'Purple',
    badge:
      'bg-purple-500/15 dark:bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/35 dark:border-purple-400/40',
    filterIdle:
      'bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/25 hover:bg-purple-500/20',
    filterActive:
      'bg-[#A855F7] text-white border border-[#A855F7] shadow-xs ring-2 ring-[#A855F7]/30',
    dot: 'bg-[#A855F7]',
  },
  'AB-': {
    bg: 'bg-[#D946EF]',
    text: 'text-slate-950',
    hex: '#D946EF',
    name: 'Magenta',
    badge:
      'bg-fuchsia-500/15 dark:bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300 border-fuchsia-500/35 dark:border-fuchsia-400/40',
    filterIdle:
      'bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-300 border border-fuchsia-500/25 hover:bg-fuchsia-500/20',
    filterActive:
      'bg-[#D946EF] text-slate-950 border border-[#D946EF] shadow-xs ring-2 ring-[#D946EF]/30',
    dot: 'bg-[#D946EF]',
  },
  'O+': {
    bg: 'bg-[#10B981]',
    text: 'text-slate-950',
    hex: '#10B981',
    name: 'Green',
    badge:
      'bg-emerald-500/15 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35 dark:border-emerald-400/40',
    filterIdle:
      'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 hover:bg-emerald-500/20',
    filterActive:
      'bg-[#10B981] text-slate-950 border border-[#10B981] shadow-xs ring-2 ring-[#10B981]/30',
    dot: 'bg-[#10B981]',
  },
  'O-': {
    bg: 'bg-[#EAB308]',
    text: 'text-slate-950',
    hex: '#EAB308',
    name: 'Yellow/Amber',
    badge:
      'bg-yellow-500/15 dark:bg-yellow-500/15 text-amber-800 dark:text-yellow-300 border-yellow-500/40 dark:border-yellow-400/40',
    filterIdle:
      'bg-yellow-500/10 text-amber-800 dark:text-yellow-300 border border-yellow-500/30 hover:bg-yellow-500/20',
    filterActive:
      'bg-[#EAB308] text-slate-950 border border-[#EAB308] shadow-xs ring-2 ring-[#EAB308]/35',
    dot: 'bg-[#EAB308]',
  },
};

export const getBloodGroupColor = (group: string): BloodGroupColorDef => {
  const normalized = group?.trim().toUpperCase();
  return BLOOD_GROUP_COLORS[normalized] || BLOOD_GROUP_COLORS['A+'];
};

export const getBloodGroupFilterClasses = (group: string, isSelected: boolean): string => {
  const normalized = group?.trim().toUpperCase();
  if (normalized === 'ALL') {
    return isSelected
      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border border-slate-900 dark:border-white shadow-xs'
      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700';
  }
  const def = getBloodGroupColor(normalized);
  return isSelected ? def.filterActive : def.filterIdle;
};
