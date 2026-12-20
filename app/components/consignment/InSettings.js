import { createContext } from 'react';

// True for a page shown inside Settings (Plan, Store menu, Social media),
// so it leaves out its own page title and back button.
export const InSettings = createContext(false);
