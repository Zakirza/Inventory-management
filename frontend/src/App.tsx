import { useEffect, useState } from 'react';
import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { api } from './api/client';
import { Layout } from './components/Layout';
import type { HealthResponse, PageId } from './types/inventory';
import { DashboardPage } from './pages/DashboardPage';
import { ProductsPage } from './pages/ProductsPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { PurchasePage } from './pages/PurchasePage';
import { SalesPage } from './pages/SalesPage';
import { StockByBatchPage } from './pages/StockByBatchPage';
import { AdjustmentsPage } from './pages/AdjustmentsPage';
import { ReportsPage } from './pages/ReportsPage';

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
    return () => {
      active = false;
    };
  }, []);

  const renderPage = () => {
    switch (page) {
      case 'dashboard':
        return <DashboardPage onNavigate={setPage} />;
      case 'products':
        return <ProductsPage />;
      case 'suppliers':
        return <SuppliersPage />;
      case 'purchases':
        return <PurchasePage />;
      case 'sales':
        return <SalesPage />;
      case 'stock':
        return <StockByBatchPage />;
      case 'adjustments':
        return <AdjustmentsPage />;
      case 'reports':
        return <ReportsPage />;
    }
  };

  return (
    <ThemeProvider theme={agriTheme}>
      <CssBaseline />
      <Layout currentPage={page} onNavigate={setPage} health={health}>
        {renderPage()}
      </Layout>
    </ThemeProvider>
  );
}
