import { useState, type FormEvent } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  IconButton,
  InputAdornment,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AgricultureIcon from '@mui/icons-material/Agriculture';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import { api } from '../api/client';
import type { AuthUser, HealthResponse } from '../types/inventory';

interface LoginPageProps {
  health: HealthResponse | null;
  onSuccess: (user: AuthUser) => void;
}

export function LoginPage({ health, onSuccess }: LoginPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (!username.trim() || !password) {
      setError('Enter your username (or email) and password.');
      return;
    }
    setSubmitting(true);
    try {
      const user = await api.login(username.trim(), password);
      onSuccess(user);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Box
      sx={{
        minHeight: '100vh',
        bgcolor: 'background.default',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        p: 2,
      }}
    >
      <Paper
        elevation={0}
        variant="outlined"
        sx={{ width: '100%', maxWidth: 400, p: { xs: 3, sm: 4 }, borderRadius: 3 }}
      >
        <Stack spacing={2.5} component="form" onSubmit={handleSubmit}>
          <Stack direction="row" spacing={1.5} alignItems="center">
            <AgricultureIcon color="primary" fontSize="large" />
            <Box sx={{ flexGrow: 1 }}>
              <Typography variant="h6" fontWeight={700} lineHeight={1.15}>
                AgriStock
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Dealer Inventory Management
              </Typography>
            </Box>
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
                      ? 'Sheets OK'
                      : 'Offline'
                }
              />
            )}
          </Stack>

          <Typography variant="body2" color="text.secondary">
            Sign in with your username or email from the <code>Users</code> tab.
          </Typography>

          {error && <Alert severity="error">{error}</Alert>}

          <TextField
            label="Username or Email"
            autoFocus
            autoComplete="username"
            fullWidth
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />

          <TextField
            label="Password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            fullWidth
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            InputProps={{
              endAdornment: (
                <InputAdornment position="end">
                  <IconButton
                    size="small"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    edge="end"
                  >
                    {showPassword ? <VisibilityOffIcon /> : <VisibilityIcon />}
                  </IconButton>
                </InputAdornment>
              ),
            }}
          />

          <Button
            type="submit"
            variant="contained"
            size="large"
            fullWidth
            disabled={submitting}
          >
            {submitting ? 'Signing in...' : 'Sign In'}
          </Button>
        </Stack>
      </Paper>
    </Box>
  );
}
