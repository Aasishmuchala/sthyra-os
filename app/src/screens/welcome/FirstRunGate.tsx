import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useGuardQuery } from '../../guard/react';
import { startedBySetUp } from './welcomeText';

/**
 * Until set-up is complete every route lands on `/welcome`. Otherwise, and while the Guard has not answered
 * or did not answer, the children render untouched.
 */
export function FirstRunGate({ children }: { children: ReactNode }) {
  const location = useLocation();
  const status = useGuardQuery((g) => g.setup.status(), [], ['setup']);
  const incomplete = status.data !== undefined && !status.data.complete;
  if (incomplete && location.pathname !== '/welcome' && !startedBySetUp(location.state)) {
    return <Navigate to="/welcome" replace />;
  }
  return <>{children}</>;
}
