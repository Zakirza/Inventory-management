import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid2,
  IconButton,
  MenuItem,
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
import EditIcon from '@mui/icons-material/Edit';
import { api, fmtCurrency, fmtQty } from '../api/client';
import { CategoryChip } from '../components/StatusChip';
import type { Product, ProductCategory } from '../types/inventory';

const EMPTY_PRODUCT: Product = {
  sku: '',
  name: '',
  category: 'spices',
  unit: 'bag',
  pack_size: '',
  hsn_code: '',
  gst_rate: '5',
  selling_price: '',
  reorder_level: '0',
};

export function ProductsPage() {
  const [rows, setRows] = useState<Product[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingSku, setEditingSku] = useState<string | null>(null);
  const [form, setForm] = useState<Product>(EMPTY_PRODUCT);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  const loadProducts = async () => {
    setLoading(true);
    setErr('');
    try {
      const data = await api.listProducts({
        category: categoryFilter || undefined,
        search: search || undefined,
      });
      setRows(data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load products');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProducts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryFilter]);

  const openCreate = () => {
    setEditingSku(null);
    setForm(EMPTY_PRODUCT);
    setFormErr('');
    setDialogOpen(true);
  };

  const openEdit = (product: Product) => {
    setEditingSku(product.sku);
    setForm({
      ...product,
      gst_rate: String(product.gst_rate),
      selling_price: String(product.selling_price),
      reorder_level: String(product.reorder_level),
    });
    setFormErr('');
    setDialogOpen(true);
  };

  const handleSave = async () => {
    setFormErr('');
    if (!form.sku.trim() || !form.name.trim() || !form.unit.trim() || !form.pack_size.trim()) {
      setFormErr('SKU, Name, Unit, and Pack Size are required.');
      return;
    }
    if (form.selling_price === '' || Number(form.selling_price) < 0) {
      setFormErr('Enter a valid non-negative selling price.');
      return;
    }
    setSaving(true);
    try {
      if (editingSku) {
        const { sku: _sku, ...rest } = form;
        await api.updateProduct(editingSku, rest);
      } else {
        await api.createProduct(form);
      }
      setDialogOpen(false);
      await loadProducts();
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
          placeholder="Search SKU, name, or HSN"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void loadProducts();
          }}
          sx={{ flexGrow: 1, maxWidth: { sm: 320 } }}
        />
        <TextField
          size="small"
          select
          label="Category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          sx={{ minWidth: 160 }}
        >
          <MenuItem value="">All categories</MenuItem>
          <MenuItem value="spices">Spices</MenuItem>
          <MenuItem value="herbs">Herbs</MenuItem>
          <MenuItem value="pulses">Pulses</MenuItem>
          <MenuItem value="grains">Grains</MenuItem>
          <MenuItem value="oils">Oils</MenuItem>
          <MenuItem value="other">Other</MenuItem>
        </TextField>
        <Button variant="outlined" size="small" onClick={() => void loadProducts()}>
          Search
        </Button>
        <Box sx={{ flexGrow: 1 }} />
        <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>
          Add Product
        </Button>
      </Stack>

      {err && <Alert severity="error">{err}</Alert>}

      <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>SKU</TableCell>
                <TableCell>Name</TableCell>
                <TableCell>Category</TableCell>
                <TableCell>Pack</TableCell>
                <TableCell>HSN</TableCell>
                <TableCell align="right">GST %</TableCell>
                <TableCell align="right">Selling Price</TableCell>
                <TableCell align="right">Reorder</TableCell>
                <TableCell align="right">Edit</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {!loading && rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9} align="center" sx={{ py: 4 }}>
                    <Typography color="text.secondary" variant="body2">
                      No products found.
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
              {rows.map((p) => (
                <TableRow key={p.sku} hover>
                  <TableCell sx={{ fontFamily: 'monospace' }}>{p.sku}</TableCell>
                  <TableCell>{p.name}</TableCell>
                  <TableCell>
                    <CategoryChip category={p.category} />
                  </TableCell>
                  <TableCell>
                    {p.pack_size} / {p.unit}
                  </TableCell>
                  <TableCell>{p.hsn_code || '—'}</TableCell>
                  <TableCell align="right">{fmtQty(p.gst_rate)}%</TableCell>
                  <TableCell align="right">{fmtCurrency(p.selling_price)}</TableCell>
                  <TableCell align="right">{fmtQty(p.reorder_level)}</TableCell>
                  <TableCell align="right">
                    <IconButton size="small" onClick={() => openEdit(p)} aria-label={`Edit ${p.sku}`}>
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
        <DialogTitle>{editingSku ? `Edit Product (${editingSku})` : 'Add Product'}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            {formErr && <Alert severity="error">{formErr}</Alert>}
            <Grid2 container spacing={2}>
              <Grid2 size={{ xs: 12, sm: 6 }}>
                <TextField
                  label="SKU"
                  fullWidth
                  required
                  disabled={editingSku !== null}
                  value={form.sku}
                  onChange={(e) => setForm({ ...form, sku: e.target.value })}
                />
              </Grid2>
              <Grid2 size={{ xs: 12, sm: 6 }}>
                <TextField
                  label="Category"
                  select
                  fullWidth
                  required
                  value={form.category}
                  onChange={(e) =>
                    setForm({ ...form, category: e.target.value as ProductCategory })
                  }
                >
                  <MenuItem value="spices">Spices</MenuItem>
                  <MenuItem value="herbs">Herbs</MenuItem>
                  <MenuItem value="pulses">Pulses</MenuItem>
                  <MenuItem value="grains">Grains</MenuItem>
                  <MenuItem value="oils">Oils</MenuItem>
                  <MenuItem value="other">Other</MenuItem>
                </TextField>
              </Grid2>
              <Grid2 size={{ xs: 12 }}>
                <TextField
                  label="Product Name"
                  fullWidth
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </Grid2>
              <Grid2 size={{ xs: 6 }}>
                <TextField
                  label="Unit (bag, bottle, packet)"
                  fullWidth
                  required
                  value={form.unit}
                  onChange={(e) => setForm({ ...form, unit: e.target.value })}
                />
              </Grid2>
              <Grid2 size={{ xs: 6 }}>
                <TextField
                  label="Pack Size (e.g. 45kg, 250ml)"
                  fullWidth
                  required
                  value={form.pack_size}
                  onChange={(e) => setForm({ ...form, pack_size: e.target.value })}
                />
              </Grid2>
              <Grid2 size={{ xs: 6 }}>
                <TextField
                  label="HSN Code"
                  fullWidth
                  value={form.hsn_code}
                  onChange={(e) => setForm({ ...form, hsn_code: e.target.value })}
                />
              </Grid2>
              <Grid2 size={{ xs: 6 }}>
                <TextField
                  label="GST Rate (%)"
                  type="number"
                  fullWidth
                  inputProps={{ min: 0, max: 100, step: '0.01' }}
                  value={form.gst_rate}
                  onChange={(e) => setForm({ ...form, gst_rate: e.target.value })}
                />
              </Grid2>
              <Grid2 size={{ xs: 6 }}>
                <TextField
                  label="Selling Price (₹)"
                  type="number"
                  fullWidth
                  required
                  inputProps={{ min: 0, step: '0.01' }}
                  value={form.selling_price}
                  onChange={(e) => setForm({ ...form, selling_price: e.target.value })}
                />
              </Grid2>
              <Grid2 size={{ xs: 6 }}>
                <TextField
                  label="Reorder Level"
                  type="number"
                  fullWidth
                  inputProps={{ min: 0, step: '0.001' }}
                  value={form.reorder_level}
                  onChange={(e) => setForm({ ...form, reorder_level: e.target.value })}
                />
              </Grid2>
            </Grid2>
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
