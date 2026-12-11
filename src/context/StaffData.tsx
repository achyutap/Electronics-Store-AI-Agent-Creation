import { createContext, useContext } from 'react';

export const StaffDataContext = createContext<{ orders: any[] | null; storeConfig: any; assistantEnabled: boolean }>({
  orders: null,
  storeConfig: null,
  assistantEnabled: false,
});
export const useStaffData = () => useContext(StaffDataContext);
