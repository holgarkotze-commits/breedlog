import { createContext, useContext } from "react";

// Read the authenticated plan without starting another device registration.
export const FreePlanContext = createContext(true);
export const useFreePlan = () => useContext(FreePlanContext);
