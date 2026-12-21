import Chip from '@mui/material/Chip';
import type { ExpiryStatus, ProductCategory } from '../types/inventory';

export function ExpiryChip({
  status,
  daysToExpiry,
}: {
  status: ExpiryStatus;
  daysToExpiry?: number | null;
}) {
  if (status === 'expired') {
    const label =
      daysToExpiry !== undefined && daysToExpiry !== null
        ? `Expired (${Math.abs(daysToExpiry)}d ago)`
        : 'Expired';
    return <Chip size="small" color="error" label={label} />;
  }
  if (status === 'expiring_soon') {
    const label =
      daysToExpiry !== undefined && daysToExpiry !== null
        ? daysToExpiry === 0
          ? 'Expires today'
          : `Expiring in ${daysToExpiry}d`
        : 'Expiring ≤90d';
    return <Chip size="small" color="warning" label={label} />;
  }
  if (status === 'no_expiry') {
    return <Chip size="small" variant="outlined" label="No expiry" />;
  }
  return <Chip size="small" color="success" variant="outlined" label="OK" />;
}

export function CategoryChip({ category }: { category: ProductCategory }) {
  const labels: Record<ProductCategory, string> = {
    seed: 'Seed',
    fertiliser: 'Fertiliser',
    pesticide: 'Pesticide',
  };
  const colors: Record<ProductCategory, 'success' | 'info' | 'secondary'> = {
    seed: 'success',
    fertiliser: 'info',
    pesticide: 'secondary',
  };
  return (
    <Chip
      size="small"
      variant="outlined"
      color={colors[category]}
      label={labels[category]}
    />
  );
}
