import type {
  AdjustmentResult,
  AuthUser,
  BatchStockView,
  DashboardSummary,
  ExpiryStatus,
  ExportLinePayload,
  ExportPreviewResult,
  ExportResult,
  HealthResponse,
  ManagedUser,
  MovementType,
  Product,
  ProductStockSummary,
  PurchaseLinePayload,
  PurchaseResult,
  ReportType,
  SaleLinePayload,
  SalePreviewResult,
  SaleResult,
  Supplier,
  UserRole,
} from '../types/inventory';

export class ApiError extends Error {
  status: number;
  retryableWithSameRequestId: boolean;
  requestId?: string;

  constructor(
    message: string,
    status: number,
    options?: { retryableWithSameRequestId?: boolean; requestId?: string },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryableWithSameRequestId = options?.retryableWithSameRequestId ?? false;
    this.requestId = options?.requestId;
  }
}

export function generateRequestId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function fmtQty(value: string | number | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return String(value ?? '0');
  return num.toLocaleString('en-IN', { maximumFractionDigits: 3 });
}

export function fmtCurrency(value: string | number | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return `₹${value ?? '0'}`;
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function fmtUsd(value: string | number | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return `$${value ?? '0'}`;
  return `$${num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function buildQuery(params: Record<string, string | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  });
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (init?.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(`/api${path}`, {
    credentials: 'same-origin',
    ...init,
    headers,
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    let retryable = false;
    let requestId: string | undefined;
    try {
      const data = await response.json();
      if (typeof data?.detail === 'string') {
        message = data.detail;
      } else if (Array.isArray(data?.detail)) {
        message = data.detail.map((e: { msg?: string }) => e.msg ?? JSON.stringify(e)).join('; ');
      }
      if (data?.retryable_with_same_request_id) {
        retryable = true;
      }
      if (typeof data?.request_id === 'string') {
        requestId = data.request_id;
      }
    } catch {
      const text = await response.text().catch(() => '');
      if (text) message = text;
    }
    throw new ApiError(message, response.status, {
      retryableWithSameRequestId: retryable,
      requestId,
    });
  }
  return (await response.json()) as T;
}

export const api = {
  health: () => request<HealthResponse>('/health'),
  authMe: () => request<AuthUser>('/auth/me'),
  login: (username: string, password: string) =>
    request<AuthUser>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
      }),
    }),
  listUsers: () => request<ManagedUser[]>('/users'),
  createUser: (payload: {
    email: string;
    name: string;
    role: UserRole;
    active: boolean;
    password: string;
  }) =>
    request<ManagedUser>('/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateUser: (
    email: string,
    payload: { name?: string; role?: UserRole; active?: boolean },
  ) =>
    request<ManagedUser>(`/users/${encodeURIComponent(email)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  resetUserPassword: (email: string, newPassword: string) =>
    request<{ ok: boolean }>(`/users/${encodeURIComponent(email)}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ new_password: newPassword }),
    }),
  dashboard: () => request<DashboardSummary>('/dashboard'),

  // Products
  listProducts: (params?: { category?: string; search?: string }) =>
    request<Product[]>(`/products${buildQuery(params ?? {})}`),
  createProduct: (product: Product) =>
    request<Product>('/products', { method: 'POST', body: JSON.stringify(product) }),
  updateProduct: (sku: string, product: Omit<Product, 'sku'>) =>
    request<Product>(`/products/${encodeURIComponent(sku)}`, {
      method: 'PUT',
      body: JSON.stringify(product),
    }),

  // Suppliers
  listSuppliers: (search?: string) =>
    request<Supplier[]>(`/suppliers${buildQuery({ search })}`),
  createSupplier: (supplier: Partial<Supplier> & { name: string }) =>
    request<Supplier>('/suppliers', { method: 'POST', body: JSON.stringify(supplier) }),
  updateSupplier: (supplierId: string, supplier: Omit<Supplier, 'supplier_id'>) =>
    request<Supplier>(`/suppliers/${encodeURIComponent(supplierId)}`, {
      method: 'PUT',
      body: JSON.stringify(supplier),
    }),

  // Stock
  stockSummary: (params?: { category?: string; search?: string }) =>
    request<ProductStockSummary[]>(`/stock${buildQuery(params ?? {})}`),
  batchStock: (params?: {
    sku?: string;
    category?: string;
    supplier_id?: string;
    status?: ExpiryStatus | '';
    include_zero?: boolean;
  }) => request<BatchStockView[]>(`/stock/batches${buildQuery(params ?? {})}`),

  // Purchases
  createPurchase: (payload: {
    request_id: string;
    supplier_id: string;
    lines: PurchaseLinePayload[];
  }) =>
    request<PurchaseResult>('/purchases', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Sales
  previewSale: (lines: SaleLinePayload[]) =>
    request<SalePreviewResult>('/sales/preview', {
      method: 'POST',
      body: JSON.stringify({ lines }),
    }),
  createSale: (payload: { request_id: string; lines: SaleLinePayload[] }) =>
    request<SaleResult>('/sales', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Export Products (outbound shipments in USD)
  listExports: (params?: { search?: string; country?: string; sku?: string }) =>
    request<Array<Record<string, string>>>(`/exports${buildQuery(params ?? {})}`),
  previewExport: (fxRate: string | number, lines: ExportLinePayload[]) =>
    request<ExportPreviewResult>('/exports/preview', {
      method: 'POST',
      body: JSON.stringify({ fx_rate_inr_per_usd: fxRate, lines }),
    }),
  createExport: (payload: {
    request_id: string;
    shipment_no: string;
    ship_to_country: string;
    customer_name: string;
    fx_rate_inr_per_usd: string | number;
    lines: ExportLinePayload[];
  }) =>
    request<ExportResult>('/exports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Adjustments
  createAdjustment: (payload: {
    request_id: string;
    batch_id: string;
    qty: string | number;
    unit_price?: string | number | null;
    reason: string;
  }) =>
    request<AdjustmentResult>('/adjustments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Reports
  getReport: (
    reportType: ReportType,
    params?: {
      category?: string;
      search?: string;
      sku?: string;
      supplier_id?: string;
      status?: ExpiryStatus | '';
      type?: MovementType | '';
      date_from?: string;
      date_to?: string;
      include_zero?: boolean;
    },
  ) => request<Array<Record<string, string>>>(`/reports/${reportType}${buildQuery(params ?? {})}`),

  downloadReportCsv: async (
    reportType: ReportType,
    params?: {
      category?: string;
      search?: string;
      sku?: string;
      supplier_id?: string;
      status?: ExpiryStatus | '';
      type?: MovementType | '';
      date_from?: string;
      date_to?: string;
      include_zero?: boolean;
    },
  ) => {
    const response = await fetch(`/api/reports/${reportType}/csv${buildQuery(params ?? {})}`);
    if (!response.ok) {
      throw new ApiError(`CSV export failed (${response.status})`, response.status);
    }
    const blob = await response.blob();
    const disposition = response.headers.get('Content-Disposition') ?? '';
    const match = /filename="?([^"]+)"?/.exec(disposition);
    const filename = match?.[1] ?? `${reportType}.csv`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },
};
