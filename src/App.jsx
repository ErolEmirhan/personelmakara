import { useEffect } from 'react';
import { BranchProvider, useBranch } from './context/BranchContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppProvider } from './context/AppContext';
import { BranchSetup } from './components/auth/BranchSetup';
import { LoginScreen } from './components/auth/LoginScreen';
import { SplashScreen } from './components/auth/SplashScreen';
import { MainScreen } from './screens/MainScreen';
import { AppUpdateHost } from './components/ui/AppUpdateHost';

function AppRouter() {
  const { configured, connecting, branchKey } = useBranch();
  const { phase, completeSplash } = useAuth();
  const skipSplash = branchKey === 'bosna';

  // MainScreen already loads the catalog and initializes notifications.
  // Bosna can show the real screen immediately, with its normal loading states.
  useEffect(() => {
    if (configured && skipSplash && phase === 'splash') completeSplash();
  }, [configured, skipSplash, phase, completeSplash]);

  if (!configured) {
    if (connecting) {
      return (
        <div className="min-h-dvh flex items-center justify-center bg-slate-950">
          <div className="w-10 h-10 border-4 border-indigo-300 border-t-indigo-500 rounded-full animate-spin" />
        </div>
      );
    }
    return <BranchSetup />;
  }
  if (phase === 'login') return <LoginScreen />;
  if (phase === 'splash' && !skipSplash) return <SplashScreen />;
  return <MainScreen />;
}

export default function App() {
  return (
    <BranchProvider>
      <AppUpdateHost />
      <AuthProvider>
        <AppProvider>
          <AppRouter />
        </AppProvider>
      </AuthProvider>
    </BranchProvider>
  );
}
