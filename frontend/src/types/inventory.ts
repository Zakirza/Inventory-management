export type ProductCategory =
  | 'spices'
  | 'herbs'
  | 'pulses'
  | 'grains'
  | 'oils'
  | 'other';
export type MovementType = 'purchase' | 'sale' | 'adjustment';
export type ExpiryStatus = 'ok' | 'expiring_soon' | 'expired' | 'no_expiry';
export type ReportType =
  | 'stock_summary'
  | 'batch_stock'
  | 'movements'
  | 'low_stock'
  | 'expiry'
  | 'suppliers'
  | 'exports';

export type PageId =
  | 'dashboard'
  | 'analytics'
  | 'products'
  | 'suppliers'
  | 'purchases'
  | 'sales'
  | 'exports'
  | 'stock'
  | 'adjustments'
  | 'reports'
  | 'users';

export interface Product {
  sku: string;
  name: string;
  category: ProductCategory;
  unit: string;
  pack_size: string;
  hsn_code: string;
  gst_rate: string | number;
  selling_price: string | number;
  reorder_level: string | number;
}

export interface Supplier {
  supplier_id: string;
  name: string;
  phone: string;
  gstin: string;
  licence_no: string;
}

export interface Batch {
  batch_id: string;
  sku: string;
  batch_no: string;
  mfg_date: string | null;
  expiry_date: string | null;
  supplier_id: string;
  cost_price: string | number;
}

export interface Movement {
  movement_id: string;
  timestamp: string;
  batch_id: string;
  type: MovementType;
  qty: string | number;
  unit_price: string | number;
  user_email: string;
}

export interface BatchStockView {
  batch_id: string;
  sku: string;
  product_name: string;
  category: ProductCategory;
  unit: string;
  pack_size: string;
  batch_no: string;
  supplier_id: string;
  supplier_name: string;
  mfg_date: string | null;
  expiry_date: string | null;
  cost_price: string | number;
  selling_price: string | number;
  current_qty: string | number;
  days_to_expiry: number | null;
  expiry_status: ExpiryStatus;
}

export interface ProductStockSummary {
  sku: string;
  name: string;
  category: ProductCategory;
  unit: string;
  pack_size: string;
  hsn_code: string;
  gst_rate: string | number;
  selling_price: string | number;
  reorder_level: string | number;
  total_qty: string | number;
  sellable_qty: string | number;
  expired_qty: string | number;
  expiring_soon_qty: string | number;
  batch_count: number;
  low_stock: boolean;
}

export interface DashboardSummary {
  as_of_date: string;
  total_products: number;
  total_suppliers: number;
  low_stock_count: number;
  expired_batch_count: number;
  expiring_soon_count: number;
  low_stock_items: ProductStockSummary[];
  expired_batches: BatchStockView[];
  expiring_soon_batches: BatchStockView[];
}

export interface PurchaseLinePayload {
  sku: string;
  batch_no: string;
  mfg_date: string | null;
  expiry_date: string | null;
  cost_price: string | number;
  qty: string | number;
}

export interface PurchaseResult {
  request_id: string;
  duplicate: boolean;
  recovered: boolean;
  batches: Batch[];
  movements: Movement[];
}

export interface SaleLinePayload {
  sku: string;
  qty: string | number;
  unit_price?: string | number | null;
}

export interface SaleAllocation {
  line_index: number;
  sku: string;
  product_name: string;
  batch_id: string;
  batch_no: string;
  expiry_date: string | null;
  qty: string | number;
  unit_price: string | number;
  line_total: string | number;
}

export interface SalePreviewResult {
  allocations: SaleAllocation[];
  total_qty: string | number;
  total_amount: string | number;
}

export interface SaleResult extends SalePreviewResult {
  request_id: string;
  duplicate: boolean;
  movements: Movement[];
}

export interface ExportLinePayload {
  sku: string;
  qty: string | number;
  unit_price_usd?: string | number | null;
}

export interface ExportBatchAllocation {
  line_index: number;
  sku: string;
  product_name: string;
  batch_id: string;
  batch_no: string;
  expiry_date: string | null;
  qty: string | number;
  unit_price_usd: string | number;
  amount_usd: string | number;
}

export interface ExportPreviewResult {
  fx_rate_inr_per_usd: string | number;
  allocations: ExportBatchAllocation[];
  total_qty: string | number;
  total_amount_usd: string | number;
}

export interface ExportResult extends ExportPreviewResult {
  request_id: string;
  shipment_no: string;
  ship_to_country: string;
  customer_name: string;
  duplicate: boolean;
  recovered: boolean;
}

export interface AdjustmentResult {
  request_id: string;
  duplicate: boolean;
  movement: Movement;
  previous_qty: string | number;
  new_qty: string | number;
  reason: string;
  reason_persisted: boolean;
}

export type UserRole = 'admin' | 'staff' | 'viewer';

export interface AuthUser {
  email: string;
  name: string;
  role: UserRole;
  auth_enabled: boolean;
}

export interface ManagedUser {
  email: string;
  name: string;
  role: UserRole;
  active: boolean;
}

export interface HealthResponse {
  status: string;
  timezone: string;
  today_ist: string;
  sheets_connected: boolean;
  storage_backend?: string;
  detail: string | null;
}
