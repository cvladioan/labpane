import { createContext, useContext } from 'react';

/** The signed-in account. Only the owner account has the AI tutor (it runs on the owner's Claude subscription). */
export interface Me {
  id: number;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  owner: boolean;
  tutor: boolean;
}
export const devMe: Me = { id: 1, username: 'owner', displayName: 'Owner', role: 'admin', owner: true, tutor: true };
export const MeContext = createContext<Me>(devMe);
export const useMe = () => useContext(MeContext);
export const useTutor = () => useContext(MeContext).tutor;

// Browser-stored study state (lesson read marks, the exam in progress, reminders) belongs to an account.
// The owner keeps the original keys, so nothing stored before accounts is lost.
let scope = 1;
export const setStorageUser = (id: number) => (scope = id);
export const userKey = (k: string) => (scope === 1 ? k : `u${scope}:${k}`);
