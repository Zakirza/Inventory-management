import { useEffect, useState } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import LockResetIcon from '@mui/icons-material/LockReset';
import LogoutIcon from '@mui/icons-material/Logout';
import ManageAccountsIcon from '@mui/icons-material/ManageAccounts';
import { api } from '../api/client';
import type { AuthUser, ManagedUser, UserRole } from '../types/inventory';

const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  admin: 'Full access — manage users, products, suppliers, and all stock operations',
  staff: 'Operations — record purchases, sales, export shipments, and adjustments',
  viewer: 'Read-only — view dashboard, stock, sales preview, and reports',
};

export function UsersPage({
  currentUser,
  onLogout,
}: {
  currentUser: AuthUser;
  onLogout: () => void;
}) {
  const isAdmin = currentUser.role === 'admin';

  // Change own password state
  const [pwOpen, setPwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMsg, setPwMsg] = useState('');
  const [pwErr, setPwErr] = useState('');

  // Admin user list state
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [listErr, setListErr] = useState('');
  const [listMsg, setListMsg] = useState('');

  // Add user dialog
  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState({
    name: '',
    email: '',
    role: 'staff' as UserRole,
    password: '',
  });
  const [addSaving, setAddSaving] = useState(false);
  const [addErr, setAddErr] = useState('');

  // Reset password dialog
  const [resetTarget, setResetTarget] = useState<ManagedUser | null>(null);
  const [resetPw, setResetPw] = useState('');
  const [resetSaving, setResetSaving] = useState(false);
  const [resetErr, setResetErr] = useState('');

  const loadUsers = async () => {
    if (!isAdmin) return;
    setListErr('');
    try {
      const data = await api.listUsers();
      setUsers(data);
    } catch (e) {
      setListErr(e instanceof Error ? e.message : 'Unable to load users');
    }
  };

  useEffect(() => {
    void loadUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const handleChangeOwnPassword = async () => {
    setPwErr('');
    setPwMsg('');
    if (!currentPassword || newPassword.length < 4) {
      setPwErr('Enter your current password and a new password (at least 4 characters).');
      return;
    }
    setPwSaving(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setPwOpen(false);
      setPwMsg('Your password has been updated.');
    } catch (e) {
      setPwErr(e instanceof Error ? e.message : 'Failed to update password');
    } finally {
      setPwSaving(false);
    }
  };

  const handleAddUser = async () => {
    setAddErr('');
    if (!addForm.name.trim() || !addForm.email.trim() || addForm.password.length < 4) {
      setAddErr('Name, email, and password (at least 4 characters) are required.');
      return;
    }
    setAddSaving(true);
    try {
      await api.createUser({
        name: addForm.name.trim(),
        email: addForm.email.trim(),
        role: addForm.role,
        active: true,
        password: addForm.password,
      });
      setAddOpen(false);
      setAddForm({ name: '', email: '', role: 'staff', password: '' });
      setListMsg('New user added successfully.');
      await loadUsers();
    } catch (e) {
      setAddErr(e instanceof Error ? e.message : 'Could not create user');
    } finally {
      setAddSaving(false);
    }
  };

  const handleRoleChange = async (user: ManagedUser, role: UserRole) => {
    setListErr('');
    setListMsg('');
    try {
      await api.updateUser(user.email, { role });
      setListMsg(`Updated ${user.name}'s permission to ${role}.`);
      await loadUsers();
    } catch (e) {
      setListErr(e instanceof Error ? e.message : 'Failed to update permission');
    }
  };

  const handleActiveToggle = async (user: ManagedUser, active: boolean) => {
    setListErr('');
    setListMsg('');
    try {
      await api.updateUser(user.email, { active });
      setListMsg(`${user.name} is now ${active ? 'active' : 'deactivated'}.`);
      await loadUsers();
    } catch (e) {
      setListErr(e instanceof Error ? e.message : 'Failed to update status');
    }
  };

  const handleResetPassword = async () => {
    if (!resetTarget) return;
    setResetErr('');
    if (resetPw.length < 4) {
      setResetErr('New password must be at least 4 characters.');
      return;
    }
    setResetSaving(true);
    try {
      await api.resetUserPassword(resetTarget.email, resetPw);
      setListMsg(`Password reset for ${resetTarget.name}.`);
      setResetTarget(null);
      setResetPw('');
    } catch (e) {
      setResetErr(e instanceof Error ? e.message : 'Failed to reset password');
    } finally {
      setResetSaving(false);
    }
  };

  return (
    <Stack spacing={3}>
      {/* My Profile Card */}
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }} sx={{ mb: 2.5 }}>
          <Avatar sx={{ bgcolor: 'primary.main', width: 48, height: 48 }}>
            <ManageAccountsIcon />
          </Avatar>
          <Box sx={{ flexGrow: 1 }}>
            <Typography variant="h6" fontWeight={700} lineHeight={1.2}>
              {currentUser.name}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {currentUser.email}
            </Typography>
          </Box>
          <Stack direction="row" spacing={1.25} alignItems="center">
            <Chip
              color={
                currentUser.role === 'admin'
                  ? 'primary'
                  : currentUser.role === 'staff'
                    ? 'info'
                    : 'default'
              }
              label={`Role: ${currentUser.role}`}
              sx={{ fontWeight: 600 }}
            />
            {currentUser.auth_enabled && (
              <Button
                variant="outlined"
                color="error"
                size="small"
                startIcon={<LogoutIcon fontSize="small" />}
                onClick={onLogout}
              >
                Logout
              </Button>
            )}
          </Stack>
        </Stack>

        <Typography variant="caption" color="text.secondary" display="block">
          {ROLE_DESCRIPTIONS[currentUser.role]}
        </Typography>

        {pwMsg && (
          <Alert severity="success" sx={{ mt: 2 }} onClose={() => setPwMsg('')}>
            {pwMsg}
          </Alert>
        )}

        <Box sx={{ mt: 2 }}>
          <Button
            variant="outlined"
            size="small"
            startIcon={<LockResetIcon fontSize="small" />}
            disabled={!currentUser.auth_enabled}
            onClick={() => {
              setPwErr('');
              setCurrentPassword('');
              setNewPassword('');
              setPwOpen(true);
            }}
          >
            Change Password
          </Button>
        </Box>
      </Paper>

      {/* Admin Manage Users Section */}
      {isAdmin && (
        <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
          <Box
            sx={{
              p: 2,
              borderBottom: '1px solid',
              borderColor: 'divider',
              display: 'flex',
              flexWrap: 'wrap',
              gap: 1.5,
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Box>
              <Typography variant="subtitle1" fontWeight={600}>
                Manage Users &amp; Permissions
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Add accounts, change roles, reset passwords, or deactivate access instantly.
              </Typography>
            </Box>
            <Button
              variant="contained"
              startIcon={<AddIcon />}
              onClick={() => {
                setAddErr('');
                setAddOpen(true);
              }}
            >
              Add New User
            </Button>
          </Box>

          {listMsg && (
            <Alert severity="success" sx={{ m: 2 }} onClose={() => setListMsg('')}>
              {listMsg}
            </Alert>
          )}
          {listErr && (
            <Alert severity="error" sx={{ m: 2 }} onClose={() => setListErr('')}>
              {listErr}
            </Alert>
          )}

          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Username</TableCell>
                  <TableCell>Email</TableCell>
                  <TableCell>Permission (Role)</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell align="right">Reset Password</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {users.map((u) => {
                  const isSelf = u.email.toLowerCase() === currentUser.email.toLowerCase();
                  return (
                    <TableRow key={u.email} hover>
                      <TableCell>
                        <Typography variant="body2" fontWeight={600}>
                          {u.name}
                          {isSelf && (
                            <Chip
                              size="small"
                              label="You"
                              variant="outlined"
                              sx={{ ml: 1, height: 20, fontSize: 11 }}
                            />
                          )}
                        </Typography>
                      </TableCell>
                      <TableCell>{u.email}</TableCell>
                      <TableCell sx={{ minWidth: 150 }}>
                        <TextField
                          select
                          size="small"
                          value={u.role}
                          disabled={isSelf}
                          onChange={(e) =>
                            void handleRoleChange(u, e.target.value as UserRole)
                          }
                          sx={{ minWidth: 120 }}
                        >
                          <MenuItem value="admin">admin</MenuItem>
                          <MenuItem value="staff">staff</MenuItem>
                          <MenuItem value="viewer">viewer</MenuItem>
                        </TextField>
                      </TableCell>
                      <TableCell>
                        <Stack direction="row" spacing={1} alignItems="center">
                          <Switch
                            size="small"
                            checked={u.active}
                            disabled={isSelf}
                            onChange={(e) => void handleActiveToggle(u, e.target.checked)}
                          />
                          <Typography
                            variant="caption"
                            color={u.active ? 'success.main' : 'text.secondary'}
                            fontWeight={600}
                          >
                            {u.active ? 'Active' : 'Inactive'}
                          </Typography>
                        </Stack>
                      </TableCell>
                      <TableCell align="right">
                        <Tooltip title="Reset password">
                          <IconButton
                            size="small"
                            onClick={() => {
                              setResetTarget(u);
                              setResetPw('');
                              setResetErr('');
                            }}
                          >
                            <LockResetIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>

          <Box sx={{ p: 2, bgcolor: 'grey.50', borderTop: '1px solid', borderColor: 'divider' }}>
            <Typography variant="caption" color="text.secondary" display="block">
              <strong>admin:</strong> {ROLE_DESCRIPTIONS.admin}
            </Typography>
            <Typography variant="caption" color="text.secondary" display="block">
              <strong>staff:</strong> {ROLE_DESCRIPTIONS.staff}
            </Typography>
            <Typography variant="caption" color="text.secondary" display="block">
              <strong>viewer:</strong> {ROLE_DESCRIPTIONS.viewer}
            </Typography>
          </Box>
        </Paper>
      )}

      {/* Change Own Password Dialog */}
      <Dialog
        open={pwOpen}
        onClose={pwSaving ? undefined : () => setPwOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Change My Password</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            {pwErr && <Alert severity="error">{pwErr}</Alert>}
            <TextField
              label="Current Password"
              type="password"
              fullWidth
              required
              size="small"
              autoFocus
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
            <TextField
              label="New Password"
              type="password"
              fullWidth
              required
              size="small"
              helperText="Minimum 4 characters"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setPwOpen(false)} disabled={pwSaving}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={() => void handleChangeOwnPassword()}
            disabled={pwSaving}
          >
            {pwSaving ? 'Updating...' : 'Update Password'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Add User Dialog */}
      <Dialog
        open={addOpen}
        onClose={addSaving ? undefined : () => setAddOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Add New User</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            {addErr && <Alert severity="error">{addErr}</Alert>}
            <TextField
              label="Username (display name)"
              fullWidth
              required
              size="small"
              value={addForm.name}
              onChange={(e) => setAddForm({ ...addForm, name: e.target.value })}
            />
            <TextField
              label="Email"
              type="email"
              fullWidth
              required
              size="small"
              placeholder="e.g. ravi@local"
              value={addForm.email}
              onChange={(e) => setAddForm({ ...addForm, email: e.target.value })}
            />
            <TextField
              select
              label="Permission (Role)"
              fullWidth
              size="small"
              value={addForm.role}
              onChange={(e) =>
                setAddForm({ ...addForm, role: e.target.value as UserRole })
              }
            >
              <MenuItem value="admin">admin (full access)</MenuItem>
              <MenuItem value="staff">staff (operations)</MenuItem>
              <MenuItem value="viewer">viewer (read-only)</MenuItem>
            </TextField>
            <TextField
              label="Initial Password"
              type="password"
              fullWidth
              required
              size="small"
              helperText="Minimum 4 characters"
              value={addForm.password}
              onChange={(e) => setAddForm({ ...addForm, password: e.target.value })}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setAddOpen(false)} disabled={addSaving}>
            Cancel
          </Button>
          <Button variant="contained" onClick={() => void handleAddUser()} disabled={addSaving}>
            {addSaving ? 'Adding...' : 'Create User'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Reset Password Dialog */}
      <Dialog
        open={resetTarget !== null}
        onClose={resetSaving ? undefined : () => setResetTarget(null)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Reset Password — {resetTarget?.name}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            {resetErr && <Alert severity="error">{resetErr}</Alert>}
            <Typography variant="body2" color="text.secondary">
              Set a new password for <strong>{resetTarget?.email}</strong>.
            </Typography>
            <TextField
              label="New Password"
              type="password"
              fullWidth
              required
              size="small"
              autoFocus
              helperText="Minimum 4 characters"
              value={resetPw}
              onChange={(e) => setResetPw(e.target.value)}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setResetTarget(null)} disabled={resetSaving}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={() => void handleResetPassword()}
            disabled={resetSaving}
          >
            {resetSaving ? 'Saving...' : 'Reset Password'}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
