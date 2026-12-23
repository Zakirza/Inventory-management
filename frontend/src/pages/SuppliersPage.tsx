import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DownloadIcon from '@mui/icons-material/Download';
import EditIcon from '@mui/icons-material/Edit';
import { api } from '../api/client';
import type { Supplier } from '../types/inventory';

const EMPTY_SUPPLIER: Supplier = {
  supplier_id: '',
  name: '',
  phone: '',
  gstin: '',
  licence_no: '',
};

export function SuppliersPage() {
  const [rows, setRows] = useState<Supplier[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<Supplier>(EMPTY_SUPPLIER);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [formErr, setFormErr] = useState('');

  const loadSuppliers = async () => {
    setLoading(true);
    setErr('');
    try {
      const data = await api.listSuppliers(search || undefined);
      setRows(data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load suppliers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSuppliers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_SUPPLIER);
    setFormErr('');
    setDialogOpen(true);
  };

  const openEdit = (supplier: Supplier) => {
    setEditingId(supplier.supplier_id);
    setForm({ ...supplier });
    setFormErr('');
    setDialogOpen(true);
  };

  const handleSave = async () => {
    setFormErr('');
    if (!form.name.trim()) {
      setFormErr('Supplier name is required.');
      return;
    }
    setSaving(true);
    try {
      if (editingId) {
        const { supplier_id: _id, ...rest } = form;
        await api.updateSupplier(editingId, rest);
      } else {
        await api.createSupplier({
          supplier_id: form.supplier_id.trim() || undefined,
          name: form.name,
          phone: form.phone,
          gstin: form.gstin,
          licence_no: form.licence_no,
        });
      }
      setDialogOpen(false);
      await loadSuppliers();
    } catch (e) {
      setFormErr(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack spacing={2.5}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
        <TextField
          size="small"
          placeholder="Search name, phone, GSTIN, or licence"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void loadSuppliers();
          }}
          sx={{ flexGrow: 1, maxWidth: { sm: 340 } }}
        />
        <Button variant="outlined" size="small" onClick={() => void loadSuppliers()}>
          Search
        </Button>
        <Box sx={{ flexGrow: 1 }} />
        <Button
          variant="outlined"
          startIcon={<DownloadIcon />}
          disabled={exporting}
          onClick={() => {
            setExporting(true);
            setErr('');
            api
              .downloadReportCsv('suppliers', { search: search || undefined })
              .catch((e) => setErr(e instanceof Error ? e.message : 'Export failed'))
              .finally(() => setExporting(false));
          }}
        >
          {exporting ? 'Exporting...' : 'Export CSV'}
        </Button>
        <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>
          Add Supplier
        </Button>
      </Stack>

      {err && <Alert severity="error">{err}</Alert>}

      <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Supplier ID</TableCell>
                <TableCell>Name</TableCell>
                <TableCell>Phone</TableCell>
                <TableCell>GSTIN</TableCell>
                <TableCell>Licence No</TableCell>
                <TableCell align="right">Edit</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {!loading && rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} align="center" sx={{ py: 4 }}>
                    <Typography color="text.secondary" variant="body2">
                      No suppliers found.
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
              {rows.map((s) => (
                <TableRow key={s.supplier_id} hover>
                  <TableCell sx={{ fontFamily: 'monospace' }}>{s.supplier_id}</TableCell>
                  <TableCell>{s.name}</TableCell>
                  <TableCell>{s.phone || '—'}</TableCell>
                  <TableCell sx={{ fontFamily: 'monospace' }}>{s.gstin || '—'}</TableCell>
                  <TableCell>{s.licence_no || '—'}</TableCell>
                  <TableCell align="right">
                    <IconButton
                      size="small"
                      onClick={() => openEdit(s)}
                      aria-label={`Edit ${s.supplier_id}`}
                    >
                      <EditIcon fontSize="small" />
                    </IconButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>

      <Dialog open={dialogOpen} onClose={saving ? undefined : () => setDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>{editingId ? `Edit Supplier (${editingId})` : 'Add Supplier'}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            {formErr && <Alert severity="error">{formErr}</Alert>}
            <TextField
              label="Supplier ID (optional — auto-generated if blank)"
              fullWidth
              disabled={editingId !== null}
              value={form.supplier_id}
              onChange={(e) => setForm({ ...form, supplier_id: e.target.value })}
            />
            <TextField
              label="Supplier Name"
              fullWidth
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <TextField
              label="Phone"
              fullWidth
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
            <TextField
              label="GSTIN"
              fullWidth
              value={form.gstin}
              onChange={(e) => setForm({ ...form, gstin: e.target.value })}
            />
            <TextField
              label="Agri Licence Number"
              fullWidth
              value={form.licence_no}
              onChange={(e) => setForm({ ...form, licence_no: e.target.value })}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setDialogOpen(false)} disabled={saving}>
            Cancel
          </Button>
          <Button variant="contained" onClick={() => void handleSave()} disabled={saving}>
            {saving ? 'Saving...' : 'Save'}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
