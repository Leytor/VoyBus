import {usePreferences} from '../contexts/PreferencesContext';
export const colors = {
  primary: '#C62828', primaryDark: '#8E1B1B', blue: '#1565C0',
  white: '#FFFFFF', surface: '#E9ECEF', background: '#F8FAFC',
  ink: '#212121', textMuted: '#59636D', amber: '#F9A825',
  border: '#CBD5E1', danger: '#B3261E', success: '#0F766E',
};

export const darkColors={...colors,white:'#20252B',surface:'#303840',background:'#15191D',ink:'#F3F4F6',textMuted:'#C0C8D0',border:'#45515D',blue:'#478CE2',danger:'#EF8079',success:'#6DD6BA',primary:'#C62828'};
export function usePalette(){return usePreferences().dark?darkColors:colors;}
