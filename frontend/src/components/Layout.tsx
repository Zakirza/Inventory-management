import { useState, type ReactNode } from 'react';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import AgricultureIcon from '@mui/icons-material/Agriculture';
import AssessmentIcon from '@mui/icons-material/Assessment';
import DashboardIcon from '@mui/icons-material/Dashboard';
import Inventory2Icon from '@mui/icons-material/Inventory2';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import ManageAccountsIcon from '@mui/icons-material/ManageAccounts';
import MenuIcon from '@mui/icons-material/Menu';
import PointOfSaleIcon from '@mui/icons-material/PointOfSale';
import PublicIcon from '@mui/icons-material/Public';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCart';
import TuneIcon from '@mui/icons-material/Tune';
import LayersIcon from '@mui/icons-material/Layers';
import type { AuthUser, HealthResponse, PageId } from '../types/inventory';
import { HelpChatbot } from './HelpChatbot';

const DRAWER_WIDTH = 240;

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: ReactNode }> = [
  { id: 'dashboard', label: 'Dashboard', icon: <DashboardIcon /> },
  { id: 'products', label: 'Products', icon: <Inventory2Icon /> },
  { id: 'suppliers', label: 'Suppliers', icon: <LocalShippingIcon /> },
  { id: 'purchases', label: 'Purchase Entry', icon: <ShoppingCartIcon /> },
  { id: 'sales', label: 'Sales Entry', icon: <PointOfSaleIcon /> },
  { id: 'exports', label: 'Export Products', icon: <PublicIcon /> },
  { id: 'stock', label: 'Stock by Batch', icon: <LayersIcon /> },
  { id: 'adjustments', label: 'Adjustments', icon: <TuneIcon /> },
  { id: 'reports', label: 'Reports & CSV', icon: <AssessmentIcon /> },
];

interface LayoutProps {
  currentPage: PageId;
  onNavigate: (page: PageId) => void;
  health: HealthResponse | null;
  user: AuthUser;
  children: ReactNode;
}

export function Layout({
  currentPage,
  onNavigate,
  health,
  user,
  children,
}: LayoutProps) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const [mobileOpen, setMobileOpen] = useState(false);

  const activeTitle =
    currentPage === 'users'
      ? 'Profile & Users'
      : (NAV_ITEMS.find((item) => item.id === currentPage)?.label ?? 'Dashboard');

  const handleSelect = (page: PageId) => {
    onNavigate(page);
    setMobileOpen(false);
  };

  const drawerContent = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Toolbar sx={{ gap: 1.25, px: 2 }}>
        <AgricultureIcon color="primary" fontSize="large" />
        <Box>
          <Typography variant="subtitle1" fontWeight={700} lineHeight={1.15}>
            AgriStock
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Dealer Inventory
          </Typography>
        </Box>
      </Toolbar>
      <Divider />
      <List sx={{ px: 1, py: 1.5, flexGrow: 1 }}>
        {NAV_ITEMS.map((item) => (
          <ListItemButton
            key={item.id}
            selected={currentPage === item.id}
            onClick={() => handleSelect(item.id)}
            sx={{
              borderRadius: 2,
              mb: 0.5,
              '&.Mui-selected': {
                bgcolor: 'primary.main',
                color: 'primary.contrastText',
                '& .MuiListItemIcon-root': { color: 'primary.contrastText' },
                '&:hover': { bgcolor: 'primary.dark' },
              },
            }}
          >
            <ListItemIcon sx={{ minWidth: 40 }}>{item.icon}</ListItemIcon>
            <ListItemText
              primary={item.label}
              primaryTypographyProps={{ fontSize: 14, fontWeight: 500 }}
            />
          </ListItemButton>
        ))}
      </List>
      <Divider />
      <Box sx={{ p: 1.5 }}>
        <Typography variant="caption" color="text.secondary" display="block" sx={{ px: 1, mb: 0.75 }}>
          IST Date: {health?.today_ist ?? '—'}
        </Typography>
        <ListItemButton
          selected={currentPage === 'users'}
          onClick={() => handleSelect('users')}
          sx={{
            borderRadius: 2,
            px: 1.25,
            py: 1,
            '&.Mui-selected': {
              bgcolor: 'primary.main',
              color: 'primary.contrastText',
              '& .MuiListItemIcon-root': { color: 'primary.contrastText' },
              '&:hover': { bgcolor: 'primary.dark' },
            },
          }}
        >
          <ListItemIcon sx={{ minWidth: 36 }}>
            <ManageAccountsIcon fontSize="small" />
          </ListItemIcon>
          <Box sx={{ minWidth: 0, flexGrow: 1 }}>
            <Typography variant="body2" fontWeight={600} noWrap lineHeight={1.2}>
              {user.name}
            </Typography>
            <Typography
              variant="caption"
              noWrap
              sx={{
                color: currentPage === 'users' ? 'inherit' : 'text.secondary',
                opacity: currentPage === 'users' ? 0.9 : 1,
              }}
            >
              Profile &amp; Users · {user.role}
            </Typography>
          </Box>
        </ListItemButton>
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default' }}>
      <AppBar
        position="fixed"
        color="inherit"
        elevation={0}
        sx={{
          width: { md: `calc(100% - ${DRAWER_WIDTH}px)` },
          ml: { md: `${DRAWER_WIDTH}px` },
          borderBottom: '1px solid',
          borderColor: 'divider',
        }}
      >
        <Toolbar>
          {isMobile && (
            <IconButton
              edge="start"
              onClick={() => setMobileOpen(true)}
              sx={{ mr: 1.5 }}
              aria-label="Open menu"
            >
              <MenuIcon />
            </IconButton>
          )}
          <Typography variant="h6" fontWeight={600} sx={{ flexGrow: 1 }}>
            {activeTitle}
          </Typography>
          {health && (
            <Chip
              size="small"
              color={health.sheets_connected ? 'success' : 'error'}
              variant="outlined"
              label={
                health.storage_backend === 'excel'
                  ? health.sheets_connected
                    ? 'Excel Ready'
                    : 'Excel Error'
                  : health.sheets_connected
                    ? 'Sheets Connected'
                    : 'Sheets Offline'
              }
            />
          )}
        </Toolbar>
      </AppBar>

      <Box component="nav" sx={{ width: { md: DRAWER_WIDTH }, flexShrink: { md: 0 } }}>
        {isMobile ? (
          <Drawer
            variant="temporary"
            open={mobileOpen}
            onClose={() => setMobileOpen(false)}
            ModalProps={{ keepMounted: true }}
            sx={{
              '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box' },
            }}
          >
            {drawerContent}
          </Drawer>
        ) : (
          <Drawer
            variant="permanent"
            open
            sx={{
              '& .MuiDrawer-paper': {
                width: DRAWER_WIDTH,
                boxSizing: 'border-box',
                borderRight: '1px solid',
                borderColor: 'divider',
              },
            }}
          >
            {drawerContent}
          </Drawer>
        )}
      </Box>

      <Box
        component="main"
        sx={{
          flexGrow: 1,
          width: { md: `calc(100% - ${DRAWER_WIDTH}px)` },
          p: { xs: 2, sm: 3 },
          pb: { xs: 10, sm: 10 },
          mt: 8,
        }}
      >
        {children}
      </Box>

      <HelpChatbot onNavigate={onNavigate} />
    </Box>
  );
}
