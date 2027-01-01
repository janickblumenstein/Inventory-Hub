"use client";

import { usePathname } from 'next/navigation';
import { useWorkspace } from '../context/WorkspaceContext';
import WorkspaceEntry from './WorkspaceEntry';

// Wer einen QR-Code mit der Handykamera scannt, landet im Browser und damit oft
// ohne Werkstatt. Dann hier danach fragen, statt endlos zu laden.
export default function WorkspaceGate({ children }: { children: React.ReactNode }) {
  const { workspaceId, isLoading } = useWorkspace();
  const pathname = usePathname();
  if (!isLoading && !workspaceId && pathname !== '/') return <WorkspaceEntry scanned />;
  return children;
}
