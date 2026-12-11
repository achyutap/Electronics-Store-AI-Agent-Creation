import { createContext, useContext } from 'react';

export const StaffDataContext = createContext({ orders: null });
export const useStaffData = () => useContext(StaffDataContext);
