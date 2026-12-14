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
