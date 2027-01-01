"use client";

import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import type { User } from 'firebase/auth';
import SignIn from '../components/SignIn';
import { watchUser } from '../lib/auth';
import { LOGIN_REQUIRED } from '../lib/login';
import { myWorkspaces, type Workspace } from '../lib/workspaces';

type WorkspaceContextType = {
  workspaceId: string | null;
  setWorkspaceId: (id: string) => void;
  isLoading: boolean;
  // Nur mit Google-Anmeldung gefüllt
  user: User | null;
  workspace: Workspace | null;
  workspaces: Workspace[];
  reloadWorkspaces: () => Promise<void>;
};

const WorkspaceContext = createContext<WorkspaceContextType | undefined>(undefined);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [savedId, setSavedId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (current: User) => {
    try {
      setWorkspaces(await myWorkspaces(current));
      setFailed(false);
    } catch (error) {
      console.error('Werkstätten laden:', error);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    // Kugelsicherer Block: Egal was passiert, er lädt weiter!
    try {
      const savedWorkspace = localStorage.getItem('shedsync_workspace');
      if (savedWorkspace) {
        setSavedId(savedWorkspace);
      }
    } catch (error) {
      console.warn("Konnte den Workspace nicht aus dem Speicher lesen:", error);
    }
    if (!LOGIN_REQUIRED) {
      setIsLoading(false);
      return;
    }
    return watchUser(async (current) => {
      setIsLoading(true);
      setWorkspaces([]);
      setUser(current);
      if (current) await load(current);
      setIsLoading(false);
    });
  }, [load]);

  const setWorkspaceId = (id: string) => {
    try {
      localStorage.setItem('shedsync_workspace', id);
    } catch (error) {
      console.warn("Konnte den Workspace nicht speichern:", error);
    }
    setSavedId(id);
  };

  const workspace = workspaces.find((w) => w.id === savedId) || null;
  const workspaceId = LOGIN_REQUIRED ? workspace?.id || null : savedId;
  const reloadWorkspaces = async () => { if (user) await load(user); };

  return (
    <WorkspaceContext.Provider value={{ workspaceId, setWorkspaceId, isLoading, user, workspace, workspaces, reloadWorkspaces }}>
      {LOGIN_REQUIRED && !workspaceId
        ? <SignIn loading={isLoading} user={user} workspaces={workspaces} failed={failed} onOpen={setWorkspaceId} onReload={reloadWorkspaces} />
        : children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (context === undefined) {
    throw new Error('useWorkspace muss innerhalb eines WorkspaceProviders verwendet werden');
  }
  return context;
}
