import { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { api } from './api/client';
import { Layout } from './components/Layout';
import type { AuthUser, HealthResponse, PageId } from './types/inventory';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { ProductsPage } from './pages/ProductsPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { PurchasePage } from './pages/PurchasePage';
import { SalesPage } from './pages/SalesPage';
import { ExportsPage } from './pages/ExportsPage';
import { StockByBatchPage } from './pages/StockByBatchPage';
import { AdjustmentsPage } from './pages/AdjustmentsPage';
import { ReportsPage } from './pages/ReportsPage';
import { UsersPage } from './pages/UsersPage';

const agriTheme = createTheme({
  palette: {
    primary: {
      main: '#1e5c2b',
      dark: '#14401d',
      light: '#478052',
    },
    secondary: {
      main: '#b85c14',
    },
    background: {
      default: '#f3f6f2',
      paper: '#ffffff',
    },
  },
  shape: {
    borderRadius: 10,
  },
  typography: {
    fontFamily: '"Inter", "Roboto", "Helvetica", "Arial", sans-serif',
    button: {
      textTransform: 'none',
      fontWeight: 600,
    },
  },
});

export function App() {
  const [page, setPage] = useState<PageId>('dashboard');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);

  useEffect(() => {
    let active = true;
    api
      .health()
      .then((res) => {
        if (active) setHealth(res);
      })
      .catch(() => {
        if (active) {
          setHealth({
            status: 'offline',
            timezone: 'Asia/Kolkata',
            today_ist: '—',
            sheets_connected: false,
            detail: 'Backend unreachable',
          });
        }
      });
    api
      .authMe()
      .then((me) => {
        if (active) setUser(me);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLogout = () => {
    api
      .logout()
      .catch(() => undefined)
      .finally(() => {
        setUser(null);
        setPage('dashboard');
      });
  };

  const renderPage = () => {
    switch (page) {
      case 'dashboard':
        return <DashboardPage onNavigate={setPage} />;
      case 'analytics':
        return <AnalyticsPage />;
      case 'products':
        return <ProductsPage />;
      case 'suppliers':
        return <SuppliersPage />;
      case 'purchases':
        return <PurchasePage />;
      case 'sales':
        return <SalesPage />;
      case 'exports':
        return <ExportsPage />;
      case 'stock':
        return <StockByBatchPage />;
      case 'adjustments':
        return <AdjustmentsPage />;
      case 'reports':
        return <ReportsPage />;
      case 'users':
        return user ? <UsersPage currentUser={user} onLogout={handleLogout} /> : null;
    }
  };

  return (
    <ThemeProvider theme={agriTheme}>
      <CssBaseline />
      {authChecking ? (
        <Box
          sx={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            bgcolor: 'background.default',
          }}
        >
          <CircularProgress />
        </Box>
      ) : user === null ? (
        <LoginPage
          onSuccess={(loggedInUser) => {
            setUser(loggedInUser);
            setPage('dashboard');
          }}
        />
      ) : (
        <Layout
          currentPage={page}
          onNavigate={setPage}
          health={health}
          user={user}
        >
          {renderPage()}
        </Layout>
      )}
    </ThemeProvider>
  );
}
