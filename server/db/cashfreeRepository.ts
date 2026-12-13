import type { PoolClient } from 'pg';
import { pgQuery, withPgTransaction } from './postgres.ts';
import { runPostgresMigrations } from './migrations.ts';

export type CashfreePurpose =
  | 'rc_report'
  | 'dl_report'
  | 'echallan_report'
  | 'echallan_fetch'
  | 'echallan_payment'
  | 'fastag_payment'
  | 'partner_registration';

export type CashfreeEnvironmentMode = 'SANDBOX' | 'PRODUCTION';

export type CashfreePaymentStatus =
  | 'CREATED'
  | 'PENDING'
  | 'PAID'
  | 'PAYMENT_RECEIVED'
  | 'FAILED'
  | 'EXPIRED'
  | 'USER_DROPPED'
  | 'MISMATCH_BLOCKED';

export type FirestoreSyncStatus =
  | 'NOT_SUBMITTED'
  | 'SUBMITTED_PENDING_ADMIN'
  | 'ADMIN_APPROVED'
  | 'ADMIN_REJECTED';

export type ReconciliationStatus =
  | 'PENDING_PAYMENT'
  | 'PENDING_ADMIN_APPROVAL'
  | 'ADMIN_APPROVED'
  | 'SERVICE_FULFILLED'
  | 'ADMIN_REJECTED'
  | 'MISMATCH_REVIEW';

export type TransactionVerificationStatus =
  | 'VERIFIED_PAID'
  | 'VERIFIED_PAYMENT_RECEIVED'
  | 'PENDING'
  | 'FAILED'
  | 'USER_DROPPED'
  | 'EXPIRED'
  | 'AMOUNT_MISMATCH'
  | 'CURRENCY_MISMATCH'
  | 'ORDER_MISMATCH';

export type WebhookProcessingStatus =
  | 'RECEIVED'
  | 'PROCESSED'
  | 'DUPLICATE_IGNORED'
  | 'INVALID_SIGNATURE'
  | 'MAPPING_MISSING'
  | 'MISMATCH_BLOCKED'
  | 'FAILED';

export interface CashfreeOrderRecord {
  id: number;
  vahanOrderId: string;
  cashfreeOrderId: string;
  cfOrderId: string;
  paymentSessionId: string;
  customerUid: string;
  customerEmail: string;
  customerPhone: string;
  customerName: string;
  partnerId: string;
  paymentPurpose: CashfreePurpose;
  environment: CashfreeEnvironmentMode;
  expectedAmount: number;
  currency: 'INR';
  paymentStatus: CashfreePaymentStatus;
  gatewayOrderStatus: string;
  firestoreSyncStatus: FirestoreSyncStatus;
  reconciliationStatus: ReconciliationStatus;
  failureReason: string;
  metadata: Record<string, unknown>;
  expiresAtIso: string | null;
  verifiedAtIso: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface CashfreeTransactionRecord {
  id: number;
  cashfreeOrderId: string;
  vahanOrderId: string;
  cfPaymentId: string;
  bankReference: string;
  paymentMethod: string;
  paidAmount: number;
  currency: string;
  gatewayStatus: string;
  verificationStatus: TransactionVerificationStatus;
  gatewayMessage: string;
  paymentTimeIso: string | null;
  verifiedAtIso: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface CashfreeWebhookEventRecord {
  id: number;
  eventKey: string;
  cashfreeOrderId: string;
  cfPaymentId: string;
  eventType: string;
  webhookTimestamp: string;
  signatureVerified: boolean;
  processingStatus: WebhookProcessingStatus;
  processingNote: string;
  payloadSummary: Record<string, unknown>;
  receivedAtIso: string;
  processedAtIso: string | null;
}

export interface CashfreeAuditRecord {
  id: number;
  vahanOrderId: string;
  cashfreeOrderId: string;
  actorUid: string;
  actorEmail: string;
  actorRole: 'system' | 'customer' | 'admin' | 'webhook';
  action: string;
  previousStatus: string;
  newStatus: string;
  reason: string;
  details: Record<string, unknown>;
  createdAtIso: string;
}

export interface CashfreeOrderWithDetails {
  order: CashfreeOrderRecord;
  latestTransaction: CashfreeTransactionRecord | null;
  transactions: CashfreeTransactionRecord[];
  webhookEvents: CashfreeWebhookEventRecord[];
  auditLogs: CashfreeAuditRecord[];
}

export interface AdminCashfreeListFilters {
  search?: string;
  paymentStatus?: string;
  reconciliationStatus?: string;
  purpose?: string;
  environment?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  offset?: number;
}

export interface AdminCashfreeListResult {
  items: Array<{
    order: CashfreeOrderRecord;
    latestTransaction: CashfreeTransactionRecord | null;
    latestWebhookStatus: WebhookProcessingStatus | 'NONE';
  }>;
  total: number;
  summary: {
    totalOrders: number;
    verifiedPaidCount: number;
    pendingCount: number;
    failedCount: number;
    expiredCount: number;
    pendingReconciliationCount: number;
    adminApprovedCount: number;
    verifiedVolumeInr: number;
  };
}

export interface CreateCashfreeOrderInput {
  vahanOrderId: string;
  cashfreeOrderId: string;
  cfOrderId: string;
  paymentSessionId: string;
  customerUid: string;
  customerEmail: string;
  customerPhone: string;
  customerName: string;
  partnerId: string;
  paymentPurpose: CashfreePurpose;
  environment: CashfreeEnvironmentMode;
  expectedAmount: number;
  currency: 'INR';
  expiresAtIso: string | null;
  metadata: Record<string, unknown>;
}

export interface UpsertTransactionAndOrderInput {
  cashfreeOrderId: string;
  gatewayOrderStatus: string;
  nextPaymentStatus: CashfreePaymentStatus;
  nextReconciliationStatus?: ReconciliationStatus;
  failureReason?: string;
  verifiedAtIso?: string | null;
  transaction?: {
    cfPaymentId: string;
    bankReference: string;
    paymentMethod: string;
    paidAmount: number;
    currency: string;
    gatewayStatus: string;
    verificationStatus: TransactionVerificationStatus;
    gatewayMessage: string;
    paymentTimeIso: string | null;
  };
  audit: {
    actorUid: string;
    actorEmail: string;
    actorRole: 'system' | 'customer' | 'admin' | 'webhook';
    action: string;
    reason: string;
    details?: Record<string, unknown>;
  };
}

export interface CashfreeRepository {
  ensureReady(): Promise<void>;
  createOrder(input: CreateCashfreeOrderInput): Promise<CashfreeOrderRecord>;
  findOrderByCashfreeId(cashfreeOrderId: string): Promise<CashfreeOrderRecord | null>;
  findLatestOrderByVahanId(vahanOrderId: string): Promise<CashfreeOrderRecord | null>;
  findOrdersByVahanId(vahanOrderId: string): Promise<CashfreeOrderRecord[]>;
  findOrderDetails(cashfreeOrderId: string): Promise<CashfreeOrderWithDetails | null>;
  findOrderDetailsByVahanId(vahanOrderId: string): Promise<CashfreeOrderWithDetails | null>;
  applyVerificationOutcome(
    input: UpsertTransactionAndOrderInput,
  ): Promise<{ order: CashfreeOrderRecord; transaction: CashfreeTransactionRecord | null }>;
  markFirestoreSyncSubmitted(params: {
    cashfreeOrderId: string;
    customerUid: string;
    customerEmail: string;
    firestorePaymentId: string;
  }): Promise<CashfreeOrderRecord>;
  applyAdminReconciliation(params: {
    cashfreeOrderId: string;
    action: 'ADMIN_APPROVED' | 'ADMIN_REJECTED' | 'SERVICE_FULFILLED';
    actorUid: string;
    actorEmail: string;
    note: string;
  }): Promise<CashfreeOrderRecord>;
  recordWebhookEvent(input: {
    eventKey: string;
    cashfreeOrderId: string;
    cfPaymentId: string;
    eventType: string;
    webhookTimestamp: string;
    signatureVerified: boolean;
    processingStatus: WebhookProcessingStatus;
    processingNote: string;
    payloadSummary: Record<string, unknown>;
  }): Promise<{ inserted: boolean; reprocessed?: boolean; event: CashfreeWebhookEventRecord }>;
  updateWebhookEventStatus(params: {
    eventKey: string;
    processingStatus: WebhookProcessingStatus;
    processingNote: string;
  }): Promise<void>;
  appendAudit(input: {
    vahanOrderId: string;
    cashfreeOrderId: string;
    actorUid: string;
    actorEmail: string;
    actorRole: 'system' | 'customer' | 'admin' | 'webhook';
    action: string;
    previousStatus: string;
    newStatus: string;
    reason: string;
    details?: Record<string, unknown>;
  }): Promise<CashfreeAuditRecord>;
  listAdminOrders(filters: AdminCashfreeListFilters): Promise<AdminCashfreeListResult>;
  findUnlockedReportByVahanOrderId(vahanOrderId: string): Promise<CashfreeUnlockedReportRecord | null>;
  findUnlockedReportById(reportId: string): Promise<CashfreeUnlockedReportRecord | null>;
  listUnlockedReportsByCustomerUid(customerUid: string, limit?: number): Promise<CashfreeUnlockedReportRecord[]>;
  saveUnlockedReportAndMarkFulfilled(input: {
    reportId: string;
    vahanOrderId: string;
    cashfreeOrderId: string;
    customerUid: string;
    customerEmail: string;
    serviceType: 'vehicle' | 'dl' | 'echallan' | 'fastag';
    queryNumber: string;
    dob: string;
    mode: 'demo' | 'production';
    paymentReference: string;
    providerRequestId: string;
    reportData: Record<string, unknown>;
  }): Promise<{ report: CashfreeUnlockedReportRecord; order: CashfreeOrderRecord }>;
  incrementUnlockedReportDownloadCount(reportId: string, requesterUid: string, isAdmin: boolean): Promise<CashfreeUnlockedReportRecord | null>;
}

export interface CashfreeUnlockedReportRecord {
  reportId: string;
  vahanOrderId: string;
  cashfreeOrderId: string;
  customerUid: string;
  serviceType: 'vehicle' | 'dl' | 'echallan' | 'fastag';
  queryNumber: string;
  dob: string;
  mode: 'demo' | 'production';
  paymentReference: string;
  providerRequestId: string;
  reportData: Record<string, unknown>;
  downloadCount: number;
  createdAtIso: string;
  updatedAtIso: string;
}

function mapUnlockedReportRow(row: Record<string, unknown>): CashfreeUnlockedReportRecord {
  return {
    reportId: String(row.report_id),
    vahanOrderId: String(row.vahan_order_id),
    cashfreeOrderId: String(row.cashfree_order_id),
    customerUid: String(row.customer_uid),
    serviceType: String(row.service_type) as CashfreeUnlockedReportRecord['serviceType'],
    queryNumber: String(row.query_number),
    dob: String(row.dob || ''),
    mode: (String(row.mode || 'production') === 'demo' ? 'demo' : 'production'),
    paymentReference: String(row.payment_reference || ''),
    providerRequestId: String(row.provider_request_id || ''),
    reportData:
      row.report_data && typeof row.report_data === 'object'
        ? (row.report_data as Record<string, unknown>)
        : {},
    downloadCount: Number(row.download_count || 0),
    createdAtIso: toIso(row.created_at),
    updatedAtIso: toIso(row.updated_at),
  };
}

function toIso(value: unknown): string {
  if (!value) return new Date().toISOString();
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function toNullableIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function mapOrderRow(row: Record<string, unknown>): CashfreeOrderRecord {
  return {
    id: Number(row.id),
    vahanOrderId: String(row.vahan_order_id),
    cashfreeOrderId: String(row.cashfree_order_id),
    cfOrderId: String(row.cf_order_id || ''),
    paymentSessionId: String(row.payment_session_id || ''),
    customerUid: String(row.customer_uid),
    customerEmail: String(row.customer_email || ''),
    customerPhone: String(row.customer_phone || ''),
    customerName: String(row.customer_name || ''),
    partnerId: String(row.partner_id || ''),
    paymentPurpose: String(row.payment_purpose) as CashfreePurpose,
    environment: String(row.environment) as CashfreeEnvironmentMode,
    expectedAmount: Number(row.expected_amount),
    currency: 'INR',
    paymentStatus: String(row.payment_status) as CashfreePaymentStatus,
    gatewayOrderStatus: String(row.gateway_order_status || 'ACTIVE'),
    firestoreSyncStatus: String(row.firestore_sync_status) as FirestoreSyncStatus,
    reconciliationStatus: String(row.reconciliation_status) as ReconciliationStatus,
    failureReason: String(row.failure_reason || ''),
    metadata:
      row.metadata_json && typeof row.metadata_json === 'object'
        ? (row.metadata_json as Record<string, unknown>)
        : {},
    expiresAtIso: toNullableIso(row.expires_at),
    verifiedAtIso: toNullableIso(row.verified_at),
    createdAtIso: toIso(row.created_at),
    updatedAtIso: toIso(row.updated_at),
  };
}

function mapTxRow(row: Record<string, unknown>): CashfreeTransactionRecord {
  return {
    id: Number(row.id),
    cashfreeOrderId: String(row.cashfree_order_id),
    vahanOrderId: String(row.vahan_order_id),
    cfPaymentId: String(row.cf_payment_id),
    bankReference: String(row.bank_reference || ''),
    paymentMethod: String(row.payment_method || ''),
    paidAmount: Number(row.paid_amount),
    currency: String(row.currency || 'INR').trim(),
    gatewayStatus: String(row.gateway_status),
    verificationStatus: String(row.verification_status) as TransactionVerificationStatus,
    gatewayMessage: String(row.gateway_message || ''),
    paymentTimeIso: toNullableIso(row.payment_time),
    verifiedAtIso: toIso(row.verified_at),
    createdAtIso: toIso(row.created_at),
    updatedAtIso: toIso(row.updated_at),
  };
}

function mapWebhookRow(row: Record<string, unknown>): CashfreeWebhookEventRecord {
  return {
    id: Number(row.id),
    eventKey: String(row.event_key),
    cashfreeOrderId: String(row.cashfree_order_id || ''),
    cfPaymentId: String(row.cf_payment_id || ''),
    eventType: String(row.event_type || ''),
    webhookTimestamp: String(row.webhook_timestamp || ''),
    signatureVerified: Boolean(row.signature_verified),
    processingStatus: String(row.processing_status) as WebhookProcessingStatus,
    processingNote: String(row.processing_note || ''),
    payloadSummary:
      row.payload_summary && typeof row.payload_summary === 'object'
        ? (row.payload_summary as Record<string, unknown>)
        : {},
    receivedAtIso: toIso(row.received_at),
    processedAtIso: toNullableIso(row.processed_at),
  };
}

function mapAuditRow(row: Record<string, unknown>): CashfreeAuditRecord {
  return {
    id: Number(row.id),
    vahanOrderId: String(row.vahan_order_id),
    cashfreeOrderId: String(row.cashfree_order_id || ''),
    actorUid: String(row.actor_uid),
    actorEmail: String(row.actor_email || ''),
    actorRole: String(row.actor_role) as CashfreeAuditRecord['actorRole'],
    action: String(row.action),
    previousStatus: String(row.previous_status || ''),
    newStatus: String(row.new_status || ''),
    reason: String(row.reason || ''),
    details:
      row.details_json && typeof row.details_json === 'object'
        ? (row.details_json as Record<string, unknown>)
        : {},
    createdAtIso: toIso(row.created_at),
  };
}

function isTerminalPaidStatus(status: CashfreePaymentStatus): boolean {
  return status === 'PAID' || status === 'PAYMENT_RECEIVED';
}

export class PostgresCashfreeRepository implements CashfreeRepository {
  async ensureReady(): Promise<void> {
    await runPostgresMigrations();
  }

  async createOrder(input: CreateCashfreeOrderInput): Promise<CashfreeOrderRecord> {
    await this.ensureReady();
    return withPgTransaction(async (client: PoolClient) => {
      const res = await client.query(
        `
        INSERT INTO cashfree_payment_orders (
          vahan_order_id, cashfree_order_id, cf_order_id, payment_session_id,
          customer_uid, customer_email, customer_phone, customer_name, partner_id,
          payment_purpose, environment, expected_amount, currency,
          payment_status, gateway_order_status, firestore_sync_status, reconciliation_status,
          metadata_json, expires_at
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'CREATED','ACTIVE','NOT_SUBMITTED','PENDING_PAYMENT',$14,$15)
        RETURNING *
        `,
        [
          input.vahanOrderId,
          input.cashfreeOrderId,
          input.cfOrderId,
          input.paymentSessionId,
          input.customerUid,
          input.customerEmail,
          input.customerPhone,
          input.customerName,
          input.partnerId,
          input.paymentPurpose,
          input.environment,
          input.expectedAmount.toFixed(2),
          input.currency,
          JSON.stringify(input.metadata || {}),
          input.expiresAtIso,
        ],
      );
      const order = mapOrderRow(res.rows[0]);

      await client.query(
        `
        INSERT INTO cashfree_reconciliation_audit (
          vahan_order_id, cashfree_order_id, actor_uid, actor_email, actor_role,
          action, previous_status, new_status, reason, details_json
        )
        VALUES ($1,$2,$3,$4,'customer','ORDER_CREATED','','CREATED',$5,$6)
        `,
        [
          order.vahanOrderId,
          order.cashfreeOrderId,
          order.customerUid,
          order.customerEmail,
          `Created Cashfree ${order.environment} order for ₹${order.expectedAmount.toFixed(2)} (${order.paymentPurpose})`,
          JSON.stringify({
            expectedAmount: order.expectedAmount,
            currency: order.currency,
            purpose: order.paymentPurpose,
            environment: order.environment,
          }),
        ],
      );

      return order;
    });
  }

  async findOrderByCashfreeId(cashfreeOrderId: string): Promise<CashfreeOrderRecord | null> {
    await this.ensureReady();
    const res = await pgQuery(
      'SELECT * FROM cashfree_payment_orders WHERE cashfree_order_id = $1 LIMIT 1',
      [cashfreeOrderId],
    );
    return res.rows[0] ? mapOrderRow(res.rows[0]) : null;
  }

  async findLatestOrderByVahanId(vahanOrderId: string): Promise<CashfreeOrderRecord | null> {
    await this.ensureReady();
    const res = await pgQuery(
      `
      SELECT * FROM cashfree_payment_orders
      WHERE vahan_order_id = $1
      ORDER BY
        CASE WHEN payment_status IN ('PAID', 'PAYMENT_RECEIVED') THEN 0 ELSE 1 END ASC,
        created_at DESC
      LIMIT 1
      `,
      [vahanOrderId],
    );
    return res.rows[0] ? mapOrderRow(res.rows[0]) : null;
  }

  async findOrdersByVahanId(vahanOrderId: string): Promise<CashfreeOrderRecord[]> {
    await this.ensureReady();
    const res = await pgQuery(
      'SELECT * FROM cashfree_payment_orders WHERE vahan_order_id = $1 ORDER BY created_at DESC',
      [vahanOrderId],
    );
    return res.rows.map(mapOrderRow);
  }

  async findOrderDetails(cashfreeOrderId: string): Promise<CashfreeOrderWithDetails | null> {
    await this.ensureReady();
    const order = await this.findOrderByCashfreeId(cashfreeOrderId);
    if (!order) return null;

    const [txRes, whRes, auditRes] = await Promise.all([
      pgQuery(
        'SELECT * FROM cashfree_payment_transactions WHERE cashfree_order_id = $1 ORDER BY created_at DESC',
        [cashfreeOrderId],
      ),
      pgQuery(
        'SELECT * FROM cashfree_webhook_events WHERE cashfree_order_id = $1 ORDER BY received_at DESC LIMIT 30',
        [cashfreeOrderId],
      ),
      pgQuery(
        'SELECT * FROM cashfree_reconciliation_audit WHERE cashfree_order_id = $1 OR vahan_order_id = $2 ORDER BY created_at DESC LIMIT 50',
        [cashfreeOrderId, order.vahanOrderId],
      ),
    ]);

    const transactions = txRes.rows.map(mapTxRow);
    return {
      order,
      latestTransaction: transactions[0] || null,
      transactions,
      webhookEvents: whRes.rows.map(mapWebhookRow),
      auditLogs: auditRes.rows.map(mapAuditRow),
    };
  }

  async findOrderDetailsByVahanId(vahanOrderId: string): Promise<CashfreeOrderWithDetails | null> {
    const latest = await this.findLatestOrderByVahanId(vahanOrderId);
    if (!latest) return null;
    return this.findOrderDetails(latest.cashfreeOrderId);
  }

  async applyVerificationOutcome(
    input: UpsertTransactionAndOrderInput,
  ): Promise<{ order: CashfreeOrderRecord; transaction: CashfreeTransactionRecord | null }> {
    await this.ensureReady();
    return withPgTransaction(async (client: PoolClient) => {
      const lockRes = await client.query(
        'SELECT * FROM cashfree_payment_orders WHERE cashfree_order_id = $1 FOR UPDATE',
        [input.cashfreeOrderId],
      );
      if (!lockRes.rows[0]) {
        const err = new Error('Cashfree order mapping not found in persistent database.') as Error & {
          code?: string;
          statusCode?: number;
        };
        err.code = 'MAPPING_MISSING';
        err.statusCode = 404;
        throw err;
      }

      const existing = mapOrderRow(lockRes.rows[0]);
      // Never downgrade an already verified PAID / PAYMENT_RECEIVED order on delayed/stale non-paid events
      const finalPaymentStatus =
        isTerminalPaidStatus(existing.paymentStatus) && !isTerminalPaidStatus(input.nextPaymentStatus)
          ? existing.paymentStatus
          : input.nextPaymentStatus;

      const finalReconciliationStatus =
        existing.reconciliationStatus === 'ADMIN_APPROVED' ||
        existing.reconciliationStatus === 'SERVICE_FULFILLED'
          ? existing.reconciliationStatus
          : input.nextReconciliationStatus || existing.reconciliationStatus;

      const updatedRes = await client.query(
        `
        UPDATE cashfree_payment_orders
        SET
          payment_status = $2,
          gateway_order_status = $3,
          reconciliation_status = $4,
          failure_reason = $5,
          verified_at = COALESCE(verified_at, $6),
          updated_at = NOW()
        WHERE cashfree_order_id = $1
        RETURNING *
        `,
        [
          input.cashfreeOrderId,
          finalPaymentStatus,
          input.gatewayOrderStatus,
          finalReconciliationStatus,
          input.failureReason ?? existing.failureReason,
          input.verifiedAtIso ?? null,
        ],
      );
      const updatedOrder = mapOrderRow(updatedRes.rows[0]);

      let savedTx: CashfreeTransactionRecord | null = null;
      if (input.transaction) {
        const txRes = await client.query(
          `
          INSERT INTO cashfree_payment_transactions (
            cashfree_order_id, vahan_order_id, cf_payment_id, bank_reference,
            payment_method, paid_amount, currency, gateway_status,
            verification_status, gateway_message, payment_time, verified_at
          )
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW())
          ON CONFLICT (cf_payment_id) DO UPDATE SET
            bank_reference = EXCLUDED.bank_reference,
            payment_method = EXCLUDED.payment_method,
            paid_amount = EXCLUDED.paid_amount,
            gateway_status = EXCLUDED.gateway_status,
            verification_status = EXCLUDED.verification_status,
            gateway_message = EXCLUDED.gateway_message,
            payment_time = COALESCE(EXCLUDED.payment_time, cashfree_payment_transactions.payment_time),
            verified_at = NOW(),
            updated_at = NOW()
          RETURNING *
          `,
          [
            updatedOrder.cashfreeOrderId,
            updatedOrder.vahanOrderId,
            input.transaction.cfPaymentId,
            input.transaction.bankReference,
            input.transaction.paymentMethod,
            input.transaction.paidAmount.toFixed(2),
            input.transaction.currency,
            input.transaction.gatewayStatus,
            input.transaction.verificationStatus,
            input.transaction.gatewayMessage,
            input.transaction.paymentTimeIso,
          ],
        );
        savedTx = mapTxRow(txRes.rows[0]);
      }

      await client.query(
        `
        INSERT INTO cashfree_reconciliation_audit (
          vahan_order_id, cashfree_order_id, actor_uid, actor_email, actor_role,
          action, previous_status, new_status, reason, details_json
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        `,
        [
          updatedOrder.vahanOrderId,
          updatedOrder.cashfreeOrderId,
          input.audit.actorUid,
          input.audit.actorEmail,
          input.audit.actorRole,
          input.audit.action,
          existing.paymentStatus,
          updatedOrder.paymentStatus,
          input.audit.reason,
          JSON.stringify(input.audit.details || {}),
        ],
      );

      return { order: updatedOrder, transaction: savedTx };
    });
  }

  async markFirestoreSyncSubmitted(params: {
    cashfreeOrderId: string;
    customerUid: string;
    customerEmail: string;
    firestorePaymentId: string;
  }): Promise<CashfreeOrderRecord> {
    await this.ensureReady();
    return withPgTransaction(async (client: PoolClient) => {
      const lockRes = await client.query(
        'SELECT * FROM cashfree_payment_orders WHERE cashfree_order_id = $1 FOR UPDATE',
        [params.cashfreeOrderId],
      );
      if (!lockRes.rows[0]) {
        const err = new Error('Order mapping not found.') as Error & { statusCode?: number; code?: string };
        err.statusCode = 404;
        err.code = 'MAPPING_MISSING';
        throw err;
      }
      const existing = mapOrderRow(lockRes.rows[0]);
      if (existing.customerUid !== params.customerUid) {
        const err = new Error('Forbidden: You do not own this payment order.') as Error & {
          statusCode?: number;
          code?: string;
        };
        err.statusCode = 403;
        err.code = 'FORBIDDEN';
        throw err;
      }
      if (!isTerminalPaidStatus(existing.paymentStatus)) {
        const err = new Error(
          'Cannot record Firestore ledger submission before server-side Cashfree verification succeeds.',
        ) as Error & { statusCode?: number; code?: string };
        err.statusCode = 409;
        err.code = 'PAYMENT_NOT_VERIFIED';
        throw err;
      }

      const nextSync: FirestoreSyncStatus =
        existing.firestoreSyncStatus === 'ADMIN_APPROVED'
          ? 'ADMIN_APPROVED'
          : 'SUBMITTED_PENDING_ADMIN';

      const res = await client.query(
        `
        UPDATE cashfree_payment_orders
        SET
          firestore_sync_status = $2,
          metadata_json = metadata_json || $3::jsonb,
          updated_at = NOW()
        WHERE cashfree_order_id = $1
        RETURNING *
        `,
        [
          params.cashfreeOrderId,
          nextSync,
          JSON.stringify({ firestorePaymentId: params.firestorePaymentId || '' }),
        ],
      );
      const updated = mapOrderRow(res.rows[0]);

      await client.query(
        `
        INSERT INTO cashfree_reconciliation_audit (
          vahan_order_id, cashfree_order_id, actor_uid, actor_email, actor_role,
          action, previous_status, new_status, reason, details_json
        )
        VALUES ($1,$2,$3,$4,'customer','FIRESTORE_LEDGER_SUBMITTED',$5,$6,$7,$8)
        `,
        [
          updated.vahanOrderId,
          updated.cashfreeOrderId,
          params.customerUid,
          params.customerEmail,
          existing.firestoreSyncStatus,
          updated.firestoreSyncStatus,
          'Customer submitted rule-compliant payment_pending entry to Firestore ledger for Admin reconciliation.',
          JSON.stringify({ firestorePaymentId: params.firestorePaymentId || '' }),
        ],
      );

      return updated;
    });
  }

  async applyAdminReconciliation(params: {
    cashfreeOrderId: string;
    action: 'ADMIN_APPROVED' | 'ADMIN_REJECTED' | 'SERVICE_FULFILLED';
    actorUid: string;
    actorEmail: string;
    note: string;
  }): Promise<CashfreeOrderRecord> {
    await this.ensureReady();
    return withPgTransaction(async (client: PoolClient) => {
      const lockRes = await client.query(
        'SELECT * FROM cashfree_payment_orders WHERE cashfree_order_id = $1 FOR UPDATE',
        [params.cashfreeOrderId],
      );
      if (!lockRes.rows[0]) {
        const err = new Error('Cashfree order not found.') as Error & { statusCode?: number; code?: string };
        err.statusCode = 404;
        err.code = 'ORDER_NOT_FOUND';
        throw err;
      }
      const existing = mapOrderRow(lockRes.rows[0]);
      // Strict guard: Admin UI can NEVER mark an unverified/unpaid payment as approved or fulfilled
      if (
        (params.action === 'ADMIN_APPROVED' || params.action === 'SERVICE_FULFILLED') &&
        !isTerminalPaidStatus(existing.paymentStatus)
      ) {
        const err = new Error(
          'Cannot approve or fulfill an order without server-side Cashfree payment verification.',
        ) as Error & { statusCode?: number; code?: string };
        err.statusCode = 409;
        err.code = 'SERVER_VERIFICATION_REQUIRED';
        throw err;
      }

      const nextFirestoreSync: FirestoreSyncStatus =
        params.action === 'ADMIN_REJECTED' ? 'ADMIN_REJECTED' : 'ADMIN_APPROVED';

      const res = await client.query(
        `
        UPDATE cashfree_payment_orders
        SET
          reconciliation_status = $2,
          firestore_sync_status = $3,
          updated_at = NOW()
        WHERE cashfree_order_id = $1
        RETURNING *
        `,
        [params.cashfreeOrderId, params.action, nextFirestoreSync],
      );
      const updated = mapOrderRow(res.rows[0]);

      await client.query(
        `
        INSERT INTO cashfree_reconciliation_audit (
          vahan_order_id, cashfree_order_id, actor_uid, actor_email, actor_role,
          action, previous_status, new_status, reason, details_json
        )
        VALUES ($1,$2,$3,$4,'admin',$5,$6,$7,$8,$9)
        `,
        [
          updated.vahanOrderId,
          updated.cashfreeOrderId,
          params.actorUid,
          params.actorEmail,
          params.action,
          existing.reconciliationStatus,
          updated.reconciliationStatus,
          params.note || `Admin marked order ${params.action}`,
          JSON.stringify({ paymentStatus: updated.paymentStatus }),
        ],
      );

      return updated;
    });
  }

  async recordWebhookEvent(input: {
    eventKey: string;
    cashfreeOrderId: string;
    cfPaymentId: string;
    eventType: string;
    webhookTimestamp: string;
    signatureVerified: boolean;
    processingStatus: WebhookProcessingStatus;
    processingNote: string;
    payloadSummary: Record<string, unknown>;
  }): Promise<{ inserted: boolean; reprocessed?: boolean; event: CashfreeWebhookEventRecord }> {
    await this.ensureReady();
    const insertRes = await pgQuery(
      `
      INSERT INTO cashfree_webhook_events (
        event_key, cashfree_order_id, cf_payment_id, event_type,
        webhook_timestamp, signature_verified, processing_status,
        processing_note, payload_summary, processed_at
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, CASE WHEN $7 <> 'RECEIVED' THEN NOW() ELSE NULL END)
      ON CONFLICT (event_key) DO NOTHING
      RETURNING *
      `,
      [
        input.eventKey,
        input.cashfreeOrderId,
        input.cfPaymentId,
        input.eventType,
        input.webhookTimestamp,
        input.signatureVerified,
        input.processingStatus,
        input.processingNote,
        JSON.stringify(input.payloadSummary || {}),
      ],
    );

    if (insertRes.rows[0]) {
      return { inserted: true, reprocessed: false, event: mapWebhookRow(insertRes.rows[0]) };
    }

    // Atomically reclaim a previously FAILED webhook delivery (or a stale stuck RECEIVED claim > 2 min)
    // while keeping PROCESSED / MISMATCH_BLOCKED / MAPPING_MISSING / active in-flight deliveries strictly idempotent.
    if (input.signatureVerified && input.processingStatus === 'RECEIVED') {
      const reclaimRes = await pgQuery(
        `
        UPDATE cashfree_webhook_events
        SET
          webhook_timestamp = $2,
          processing_status = 'RECEIVED',
          processing_note = $3,
          payload_summary = $4,
          received_at = NOW(),
          processed_at = NULL
        WHERE event_key = $1
          AND (
            processing_status = 'FAILED'
            OR (processing_status = 'RECEIVED' AND received_at < NOW() - INTERVAL '2 minutes')
          )
        RETURNING *
        `,
        [
          input.eventKey,
          input.webhookTimestamp,
          `Retry claimed: ${input.processingNote}`,
          JSON.stringify(input.payloadSummary || {}),
        ],
      );
      if (reclaimRes.rows[0]) {
        return { inserted: true, reprocessed: true, event: mapWebhookRow(reclaimRes.rows[0]) };
      }
    }

    const existingRes = await pgQuery(
      'SELECT * FROM cashfree_webhook_events WHERE event_key = $1 LIMIT 1',
      [input.eventKey],
    );
    return { inserted: false, reprocessed: false, event: mapWebhookRow(existingRes.rows[0]) };
  }

  async updateWebhookEventStatus(params: {
    eventKey: string;
    processingStatus: WebhookProcessingStatus;
    processingNote: string;
  }): Promise<void> {
    await this.ensureReady();
    await pgQuery(
      `
      UPDATE cashfree_webhook_events
      SET processing_status = $2, processing_note = $3, processed_at = NOW()
      WHERE event_key = $1
      `,
      [params.eventKey, params.processingStatus, params.processingNote],
    );
  }

  async appendAudit(input: {
    vahanOrderId: string;
    cashfreeOrderId: string;
    actorUid: string;
    actorEmail: string;
    actorRole: 'system' | 'customer' | 'admin' | 'webhook';
    action: string;
    previousStatus: string;
    newStatus: string;
    reason: string;
    details?: Record<string, unknown>;
  }): Promise<CashfreeAuditRecord> {
    await this.ensureReady();
    const res = await pgQuery(
      `
      INSERT INTO cashfree_reconciliation_audit (
        vahan_order_id, cashfree_order_id, actor_uid, actor_email, actor_role,
        action, previous_status, new_status, reason, details_json
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      RETURNING *
      `,
      [
        input.vahanOrderId,
        input.cashfreeOrderId,
        input.actorUid,
        input.actorEmail,
        input.actorRole,
        input.action,
        input.previousStatus,
        input.newStatus,
        input.reason,
        JSON.stringify(input.details || {}),
      ],
    );
    return mapAuditRow(res.rows[0]);
  }

  async listAdminOrders(filters: AdminCashfreeListFilters): Promise<AdminCashfreeListResult> {
    await this.ensureReady();
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters.paymentStatus && filters.paymentStatus !== 'ALL') {
      if (filters.paymentStatus === 'VERIFIED_PAID') {
        conditions.push(`o.payment_status IN ('PAID', 'PAYMENT_RECEIVED')`);
      } else {
        params.push(filters.paymentStatus);
        conditions.push(`o.payment_status = $${params.length}`);
      }
    }
    if (filters.reconciliationStatus && filters.reconciliationStatus !== 'ALL') {
      params.push(filters.reconciliationStatus);
      conditions.push(`o.reconciliation_status = $${params.length}`);
    }
    if (filters.purpose && filters.purpose !== 'ALL') {
      params.push(filters.purpose);
      conditions.push(`o.payment_purpose = $${params.length}`);
    }
    if (filters.environment && filters.environment !== 'ALL') {
      params.push(filters.environment);
      conditions.push(`o.environment = $${params.length}`);
    }
    if (filters.dateFrom) {
      params.push(filters.dateFrom);
      conditions.push(`o.created_at >= $${params.length}::timestamptz`);
    }
    if (filters.dateTo) {
      params.push(filters.dateTo);
      conditions.push(`o.created_at <= ($${params.length}::timestamptz + INTERVAL '1 day')`);
    }
    if (filters.search && filters.search.trim()) {
      params.push(`%${filters.search.trim()}%`);
      const idx = params.length;
      conditions.push(
        `(o.vahan_order_id ILIKE $${idx} OR o.cashfree_order_id ILIKE $${idx} OR o.customer_uid ILIKE $${idx} OR o.customer_email ILIKE $${idx} OR o.customer_phone ILIKE $${idx} OR COALESCE(lt.cf_payment_id, '') ILIKE $${idx})`,
      );
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limitVal = Math.min(200, Math.max(1, Number(filters.limit) || 50));
    const offsetVal = Math.max(0, Number(filters.offset) || 0);

    const listParams = [...params, limitVal, offsetVal];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const [rowsRes, countRes, summaryRes] = await Promise.all([
      pgQuery(
        `
        SELECT
          o.*,
          lt.id AS tx_id,
          lt.cf_payment_id AS tx_cf_payment_id,
          lt.bank_reference AS tx_bank_reference,
          lt.payment_method AS tx_payment_method,
          lt.paid_amount AS tx_paid_amount,
          lt.currency AS tx_currency,
          lt.gateway_status AS tx_gateway_status,
          lt.verification_status AS tx_verification_status,
          lt.gateway_message AS tx_gateway_message,
          lt.payment_time AS tx_payment_time,
          lt.verified_at AS tx_verified_at,
          lt.created_at AS tx_created_at,
          lt.updated_at AS tx_updated_at,
          lw.processing_status AS latest_webhook_status
        FROM cashfree_payment_orders o
        LEFT JOIN LATERAL (
          SELECT * FROM cashfree_payment_transactions t
          WHERE t.cashfree_order_id = o.cashfree_order_id
          ORDER BY t.created_at DESC
          LIMIT 1
        ) lt ON TRUE
        LEFT JOIN LATERAL (
          SELECT processing_status FROM cashfree_webhook_events w
          WHERE w.cashfree_order_id = o.cashfree_order_id
          ORDER BY w.received_at DESC
          LIMIT 1
        ) lw ON TRUE
        ${whereSql}
        ORDER BY o.created_at DESC
        LIMIT $${limitIdx} OFFSET $${offsetIdx}
        `,
        listParams,
      ),
      pgQuery(
        `
        SELECT COUNT(*)::int AS total
        FROM cashfree_payment_orders o
        LEFT JOIN LATERAL (
          SELECT cf_payment_id FROM cashfree_payment_transactions t
          WHERE t.cashfree_order_id = o.cashfree_order_id
          ORDER BY t.created_at DESC
          LIMIT 1
        ) lt ON TRUE
        ${whereSql}
        `,
        params,
      ),
      pgQuery(`
        SELECT
          COUNT(*)::int AS total_orders,
          COUNT(*) FILTER (WHERE payment_status IN ('PAID', 'PAYMENT_RECEIVED'))::int AS verified_paid_count,
          COUNT(*) FILTER (WHERE payment_status IN ('CREATED', 'PENDING', 'USER_DROPPED'))::int AS pending_count,
          COUNT(*) FILTER (WHERE payment_status IN ('FAILED', 'MISMATCH_BLOCKED'))::int AS failed_count,
          COUNT(*) FILTER (WHERE payment_status = 'EXPIRED')::int AS expired_count,
          COUNT(*) FILTER (WHERE reconciliation_status = 'PENDING_ADMIN_APPROVAL')::int AS pending_reconciliation_count,
          COUNT(*) FILTER (WHERE reconciliation_status IN ('ADMIN_APPROVED', 'SERVICE_FULFILLED'))::int AS admin_approved_count,
          COALESCE(SUM(expected_amount) FILTER (WHERE payment_status IN ('PAID', 'PAYMENT_RECEIVED')), 0)::numeric AS verified_volume_inr
        FROM cashfree_payment_orders
      `),
    ]);

    const items = rowsRes.rows.map((r) => {
      const order = mapOrderRow(r);
      const latestTransaction: CashfreeTransactionRecord | null = r.tx_cf_payment_id
        ? {
            id: Number(r.tx_id),
            cashfreeOrderId: order.cashfreeOrderId,
            vahanOrderId: order.vahanOrderId,
            cfPaymentId: String(r.tx_cf_payment_id),
            bankReference: String(r.tx_bank_reference || ''),
            paymentMethod: String(r.tx_payment_method || ''),
            paidAmount: Number(r.tx_paid_amount || 0),
            currency: String(r.tx_currency || 'INR').trim(),
            gatewayStatus: String(r.tx_gateway_status || ''),
            verificationStatus: String(r.tx_verification_status) as TransactionVerificationStatus,
            gatewayMessage: String(r.tx_gateway_message || ''),
            paymentTimeIso: toNullableIso(r.tx_payment_time),
            verifiedAtIso: toIso(r.tx_verified_at),
            createdAtIso: toIso(r.tx_created_at),
            updatedAtIso: toIso(r.tx_updated_at),
          }
        : null;
      return {
        order,
        latestTransaction,
        latestWebhookStatus: (r.latest_webhook_status as WebhookProcessingStatus) || 'NONE',
      };
    });

    const s = summaryRes.rows[0] || {};
    return {
      items,
      total: Number(countRes.rows[0]?.total || 0),
      summary: {
        totalOrders: Number(s.total_orders || 0),
        verifiedPaidCount: Number(s.verified_paid_count || 0),
        pendingCount: Number(s.pending_count || 0),
        failedCount: Number(s.failed_count || 0),
        expiredCount: Number(s.expired_count || 0),
        pendingReconciliationCount: Number(s.pending_reconciliation_count || 0),
        adminApprovedCount: Number(s.admin_approved_count || 0),
        verifiedVolumeInr: Number(s.verified_volume_inr || 0),
      },
    };
  }

  async findUnlockedReportByVahanOrderId(
    vahanOrderId: string,
  ): Promise<CashfreeUnlockedReportRecord | null> {
    await this.ensureReady();
    const res = await pgQuery(
      'SELECT * FROM cashfree_unlocked_reports WHERE vahan_order_id = $1 LIMIT 1',
      [vahanOrderId],
    );
    return res.rows[0] ? mapUnlockedReportRow(res.rows[0]) : null;
  }

  async findUnlockedReportById(reportId: string): Promise<CashfreeUnlockedReportRecord | null> {
    await this.ensureReady();
    const res = await pgQuery(
      'SELECT * FROM cashfree_unlocked_reports WHERE report_id = $1 LIMIT 1',
      [reportId],
    );
    return res.rows[0] ? mapUnlockedReportRow(res.rows[0]) : null;
  }

  async listUnlockedReportsByCustomerUid(
    customerUid: string,
    limit = 100,
  ): Promise<CashfreeUnlockedReportRecord[]> {
    await this.ensureReady();
    const safeLimit = Math.min(200, Math.max(1, Number(limit) || 100));
    const res = await pgQuery(
      `
      SELECT * FROM cashfree_unlocked_reports
      WHERE customer_uid = $1
      ORDER BY created_at DESC
      LIMIT $2
      `,
      [customerUid, safeLimit],
    );
    return res.rows.map(mapUnlockedReportRow);
  }

  async saveUnlockedReportAndMarkFulfilled(input: {
    reportId: string;
    vahanOrderId: string;
    cashfreeOrderId: string;
    customerUid: string;
    customerEmail: string;
    serviceType: 'vehicle' | 'dl' | 'echallan' | 'fastag';
    queryNumber: string;
    dob: string;
    mode: 'demo' | 'production';
    paymentReference: string;
    providerRequestId: string;
    reportData: Record<string, unknown>;
  }): Promise<{ report: CashfreeUnlockedReportRecord; order: CashfreeOrderRecord }> {
    await this.ensureReady();
    return withPgTransaction(async (client) => {
      const orderRes = await client.query(
        'SELECT * FROM cashfree_payment_orders WHERE cashfree_order_id = $1 FOR UPDATE',
        [input.cashfreeOrderId],
      );
      if (!orderRes.rows[0]) {
        const err = new Error('Cashfree order mapping not found.') as Error & {
          statusCode?: number;
          code?: string;
        };
        err.statusCode = 404;
        err.code = 'MAPPING_MISSING';
        throw err;
      }
      const existingOrder = mapOrderRow(orderRes.rows[0]);

      const insertRes = await client.query(
        `
        INSERT INTO cashfree_unlocked_reports (
          report_id, vahan_order_id, cashfree_order_id, customer_uid,
          service_type, query_number, dob, mode, payment_reference,
          provider_request_id, report_data
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT (vahan_order_id) DO NOTHING
        RETURNING *
        `,
        [
          input.reportId,
          input.vahanOrderId,
          input.cashfreeOrderId,
          input.customerUid,
          input.serviceType,
          input.queryNumber,
          input.dob,
          input.mode,
          input.paymentReference,
          input.providerRequestId,
          JSON.stringify(input.reportData || {}),
        ],
      );

      let savedReport: CashfreeUnlockedReportRecord;
      if (insertRes.rows[0]) {
        savedReport = mapUnlockedReportRow(insertRes.rows[0]);
      } else {
        const existingRep = await client.query(
          'SELECT * FROM cashfree_unlocked_reports WHERE vahan_order_id = $1 LIMIT 1',
          [input.vahanOrderId],
        );
        savedReport = mapUnlockedReportRow(existingRep.rows[0]);
      }

      const prevRecon = existingOrder.reconciliationStatus;
      let updatedOrder = existingOrder;
      if (prevRecon !== 'SERVICE_FULFILLED') {
        const updRes = await client.query(
          `
          UPDATE cashfree_payment_orders
          SET reconciliation_status = 'SERVICE_FULFILLED',
              updated_at = NOW()
          WHERE cashfree_order_id = $1
          RETURNING *
          `,
          [input.cashfreeOrderId],
        );
        updatedOrder = mapOrderRow(updRes.rows[0]);

        await client.query(
          `
          INSERT INTO cashfree_reconciliation_audit (
            vahan_order_id, cashfree_order_id, actor_uid, actor_email, actor_role,
            action, previous_status, new_status, reason, details_json
          )
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
          `,
          [
            existingOrder.vahanOrderId,
            existingOrder.cashfreeOrderId,
            input.customerUid,
            input.customerEmail,
            'system',
            'AUTO_FULFILLED_AFTER_GATEWAY_VERIFY',
            prevRecon,
            'SERVICE_FULFILLED',
            `Report ${savedReport.reportId} (${input.serviceType}) automatically fetched and unlocked after server-side Cashfree verification.`,
            JSON.stringify({
              reportId: savedReport.reportId,
              serviceType: input.serviceType,
              queryNumber: input.queryNumber,
              paymentReference: input.paymentReference,
            }),
          ],
        );
      }

      return { report: savedReport, order: updatedOrder };
    });
  }

  async incrementUnlockedReportDownloadCount(
    reportId: string,
    requesterUid: string,
    isAdmin: boolean,
  ): Promise<CashfreeUnlockedReportRecord | null> {
    await this.ensureReady();
    const existing = await this.findUnlockedReportById(reportId);
    if (!existing) return null;
    if (!isAdmin && existing.customerUid !== requesterUid) {
      const err = new Error('Forbidden: You cannot access another user’s report.') as Error & {
        statusCode?: number;
        code?: string;
      };
      err.statusCode = 403;
      err.code = 'FORBIDDEN';
      throw err;
    }
    const res = await pgQuery(
      `
      UPDATE cashfree_unlocked_reports
      SET download_count = download_count + 1, updated_at = NOW()
      WHERE report_id = $1
      RETURNING *
      `,
      [reportId],
    );
    return res.rows[0] ? mapUnlockedReportRow(res.rows[0]) : null;
  }
}

/**
 * Isolated in-memory repository used ONLY inside automated test scripts
 * (NEVER instantiated by production or dev Express server).
 */
export class InMemoryCashfreeRepository implements CashfreeRepository {
  private seq = 1;
  private orders = new Map<string, CashfreeOrderRecord>();
  private transactions = new Map<string, CashfreeTransactionRecord>();
  private webhooks = new Map<string, CashfreeWebhookEventRecord>();
  private audits: CashfreeAuditRecord[] = [];
  private unlockedReports = new Map<string, CashfreeUnlockedReportRecord>();

  async ensureReady(): Promise<void> {}

  async createOrder(input: CreateCashfreeOrderInput): Promise<CashfreeOrderRecord> {
    const now = new Date().toISOString();
    const record: CashfreeOrderRecord = {
      id: this.seq++,
      vahanOrderId: input.vahanOrderId,
      cashfreeOrderId: input.cashfreeOrderId,
      cfOrderId: input.cfOrderId,
      paymentSessionId: input.paymentSessionId,
      customerUid: input.customerUid,
      customerEmail: input.customerEmail,
      customerPhone: input.customerPhone,
      customerName: input.customerName,
      partnerId: input.partnerId,
      paymentPurpose: input.paymentPurpose,
      environment: input.environment,
      expectedAmount: Number(input.expectedAmount.toFixed(2)),
      currency: 'INR',
      paymentStatus: 'CREATED',
      gatewayOrderStatus: 'ACTIVE',
      firestoreSyncStatus: 'NOT_SUBMITTED',
      reconciliationStatus: 'PENDING_PAYMENT',
      failureReason: '',
      metadata: { ...(input.metadata || {}) },
      expiresAtIso: input.expiresAtIso,
      verifiedAtIso: null,
      createdAtIso: now,
      updatedAtIso: now,
    };
    this.orders.set(record.cashfreeOrderId, record);
    await this.appendAudit({
      vahanOrderId: record.vahanOrderId,
      cashfreeOrderId: record.cashfreeOrderId,
      actorUid: record.customerUid,
      actorEmail: record.customerEmail,
      actorRole: 'customer',
      action: 'ORDER_CREATED',
      previousStatus: '',
      newStatus: 'CREATED',
      reason: `Created Cashfree ${record.environment} order`,
    });
    return { ...record };
  }

  async findOrderByCashfreeId(cashfreeOrderId: string): Promise<CashfreeOrderRecord | null> {
    const row = this.orders.get(cashfreeOrderId);
    return row ? { ...row } : null;
  }

  async findLatestOrderByVahanId(vahanOrderId: string): Promise<CashfreeOrderRecord | null> {
    const list = await this.findOrdersByVahanId(vahanOrderId);
    const paid = list.find((o) => isTerminalPaidStatus(o.paymentStatus));
    return paid || list[0] || null;
  }

  async findOrdersByVahanId(vahanOrderId: string): Promise<CashfreeOrderRecord[]> {
    return Array.from(this.orders.values())
      .filter((o) => o.vahanOrderId === vahanOrderId)
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
      .map((o) => ({ ...o }));
  }

  async findOrderDetails(cashfreeOrderId: string): Promise<CashfreeOrderWithDetails | null> {
    const order = await this.findOrderByCashfreeId(cashfreeOrderId);
    if (!order) return null;
    const transactions = Array.from(this.transactions.values())
      .filter((t) => t.cashfreeOrderId === cashfreeOrderId)
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
    const webhookEvents = Array.from(this.webhooks.values())
      .filter((w) => w.cashfreeOrderId === cashfreeOrderId)
      .sort((a, b) => b.receivedAtIso.localeCompare(a.receivedAtIso));
    const auditLogs = this.audits
      .filter((a) => a.cashfreeOrderId === cashfreeOrderId || a.vahanOrderId === order.vahanOrderId)
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
    return {
      order,
      latestTransaction: transactions[0] || null,
      transactions,
      webhookEvents,
      auditLogs,
    };
  }

  async findOrderDetailsByVahanId(vahanOrderId: string): Promise<CashfreeOrderWithDetails | null> {
    const latest = await this.findLatestOrderByVahanId(vahanOrderId);
    return latest ? this.findOrderDetails(latest.cashfreeOrderId) : null;
  }

  async applyVerificationOutcome(
    input: UpsertTransactionAndOrderInput,
  ): Promise<{ order: CashfreeOrderRecord; transaction: CashfreeTransactionRecord | null }> {
    const existing = this.orders.get(input.cashfreeOrderId);
    if (!existing) {
      const err = new Error('Cashfree order mapping not found in persistent database.') as Error & {
        code?: string;
        statusCode?: number;
      };
      err.code = 'MAPPING_MISSING';
      err.statusCode = 404;
      throw err;
    }

    const now = new Date().toISOString();
    const finalPaymentStatus =
      isTerminalPaidStatus(existing.paymentStatus) && !isTerminalPaidStatus(input.nextPaymentStatus)
        ? existing.paymentStatus
        : input.nextPaymentStatus;

    const finalReconciliationStatus =
      existing.reconciliationStatus === 'ADMIN_APPROVED' ||
      existing.reconciliationStatus === 'SERVICE_FULFILLED'
        ? existing.reconciliationStatus
        : input.nextReconciliationStatus || existing.reconciliationStatus;

    const updated: CashfreeOrderRecord = {
      ...existing,
      paymentStatus: finalPaymentStatus,
      gatewayOrderStatus: input.gatewayOrderStatus,
      reconciliationStatus: finalReconciliationStatus,
      failureReason: input.failureReason ?? existing.failureReason,
      verifiedAtIso: existing.verifiedAtIso || input.verifiedAtIso || null,
      updatedAtIso: now,
    };
    this.orders.set(updated.cashfreeOrderId, updated);

    let savedTx: CashfreeTransactionRecord | null = null;
    if (input.transaction) {
      const prevTx = this.transactions.get(input.transaction.cfPaymentId);
      savedTx = {
        id: prevTx?.id ?? this.seq++,
        cashfreeOrderId: updated.cashfreeOrderId,
        vahanOrderId: updated.vahanOrderId,
        cfPaymentId: input.transaction.cfPaymentId,
        bankReference: input.transaction.bankReference,
        paymentMethod: input.transaction.paymentMethod,
        paidAmount: Number(input.transaction.paidAmount.toFixed(2)),
        currency: input.transaction.currency,
        gatewayStatus: input.transaction.gatewayStatus,
        verificationStatus: input.transaction.verificationStatus,
        gatewayMessage: input.transaction.gatewayMessage,
        paymentTimeIso: input.transaction.paymentTimeIso || prevTx?.paymentTimeIso || null,
        verifiedAtIso: now,
        createdAtIso: prevTx?.createdAtIso || now,
        updatedAtIso: now,
      };
      this.transactions.set(savedTx.cfPaymentId, savedTx);
    }

    await this.appendAudit({
      vahanOrderId: updated.vahanOrderId,
      cashfreeOrderId: updated.cashfreeOrderId,
      actorUid: input.audit.actorUid,
      actorEmail: input.audit.actorEmail,
      actorRole: input.audit.actorRole,
      action: input.audit.action,
      previousStatus: existing.paymentStatus,
      newStatus: updated.paymentStatus,
      reason: input.audit.reason,
      details: input.audit.details,
    });

    return { order: { ...updated }, transaction: savedTx ? { ...savedTx } : null };
  }

  async markFirestoreSyncSubmitted(params: {
    cashfreeOrderId: string;
    customerUid: string;
    customerEmail: string;
    firestorePaymentId: string;
  }): Promise<CashfreeOrderRecord> {
    const existing = this.orders.get(params.cashfreeOrderId);
    if (!existing) {
      const err = new Error('Order mapping not found.') as Error & { statusCode?: number; code?: string };
      err.statusCode = 404;
      err.code = 'MAPPING_MISSING';
      throw err;
    }
    if (existing.customerUid !== params.customerUid) {
      const err = new Error('Forbidden') as Error & { statusCode?: number; code?: string };
      err.statusCode = 403;
      err.code = 'FORBIDDEN';
      throw err;
    }
    if (!isTerminalPaidStatus(existing.paymentStatus)) {
      const err = new Error('Payment not verified') as Error & { statusCode?: number; code?: string };
      err.statusCode = 409;
      err.code = 'PAYMENT_NOT_VERIFIED';
      throw err;
    }
    const updated: CashfreeOrderRecord = {
      ...existing,
      firestoreSyncStatus:
        existing.firestoreSyncStatus === 'ADMIN_APPROVED'
          ? 'ADMIN_APPROVED'
          : 'SUBMITTED_PENDING_ADMIN',
      metadata: { ...existing.metadata, firestorePaymentId: params.firestorePaymentId },
      updatedAtIso: new Date().toISOString(),
    };
    this.orders.set(updated.cashfreeOrderId, updated);
    return { ...updated };
  }

  async applyAdminReconciliation(params: {
    cashfreeOrderId: string;
    action: 'ADMIN_APPROVED' | 'ADMIN_REJECTED' | 'SERVICE_FULFILLED';
    actorUid: string;
    actorEmail: string;
    note: string;
  }): Promise<CashfreeOrderRecord> {
    const existing = this.orders.get(params.cashfreeOrderId);
    if (!existing) {
      const err = new Error('Order not found') as Error & { statusCode?: number; code?: string };
      err.statusCode = 404;
      err.code = 'ORDER_NOT_FOUND';
      throw err;
    }
    if (
      (params.action === 'ADMIN_APPROVED' || params.action === 'SERVICE_FULFILLED') &&
      !isTerminalPaidStatus(existing.paymentStatus)
    ) {
      const err = new Error('Server-side Cashfree verification required') as Error & {
        statusCode?: number;
        code?: string;
      };
      err.statusCode = 409;
      err.code = 'SERVER_VERIFICATION_REQUIRED';
      throw err;
    }
    const updated: CashfreeOrderRecord = {
      ...existing,
      reconciliationStatus: params.action,
      firestoreSyncStatus: params.action === 'ADMIN_REJECTED' ? 'ADMIN_REJECTED' : 'ADMIN_APPROVED',
      updatedAtIso: new Date().toISOString(),
    };
    this.orders.set(updated.cashfreeOrderId, updated);
    await this.appendAudit({
      vahanOrderId: updated.vahanOrderId,
      cashfreeOrderId: updated.cashfreeOrderId,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      actorRole: 'admin',
      action: params.action,
      previousStatus: existing.reconciliationStatus,
      newStatus: updated.reconciliationStatus,
      reason: params.note,
    });
    return { ...updated };
  }

  async recordWebhookEvent(input: {
    eventKey: string;
    cashfreeOrderId: string;
    cfPaymentId: string;
    eventType: string;
    webhookTimestamp: string;
    signatureVerified: boolean;
    processingStatus: WebhookProcessingStatus;
    processingNote: string;
    payloadSummary: Record<string, unknown>;
  }): Promise<{ inserted: boolean; reprocessed?: boolean; event: CashfreeWebhookEventRecord }> {
    const existing = this.webhooks.get(input.eventKey);
    if (existing) {
      const staleReceived =
        existing.processingStatus === 'RECEIVED' &&
        Date.now() - new Date(existing.receivedAtIso).getTime() > 2 * 60 * 1000;
      if (
        input.signatureVerified &&
        input.processingStatus === 'RECEIVED' &&
        (existing.processingStatus === 'FAILED' || staleReceived)
      ) {
        const now = new Date().toISOString();
        const reclaimed: CashfreeWebhookEventRecord = {
          ...existing,
          webhookTimestamp: input.webhookTimestamp,
          processingStatus: 'RECEIVED',
          processingNote: `Retry claimed: ${input.processingNote}`,
          payloadSummary: input.payloadSummary,
          receivedAtIso: now,
          processedAtIso: null,
        };
        this.webhooks.set(input.eventKey, reclaimed);
        return { inserted: true, reprocessed: true, event: { ...reclaimed } };
      }
      return { inserted: false, reprocessed: false, event: { ...existing } };
    }
    const now = new Date().toISOString();
    const record: CashfreeWebhookEventRecord = {
      id: this.seq++,
      ...input,
      receivedAtIso: now,
      processedAtIso: input.processingStatus === 'RECEIVED' ? null : now,
    };
    this.webhooks.set(record.eventKey, record);
    return { inserted: true, reprocessed: false, event: { ...record } };
  }

  async updateWebhookEventStatus(params: {
    eventKey: string;
    processingStatus: WebhookProcessingStatus;
    processingNote: string;
  }): Promise<void> {
    const existing = this.webhooks.get(params.eventKey);
    if (!existing) return;
    this.webhooks.set(params.eventKey, {
      ...existing,
      processingStatus: params.processingStatus,
      processingNote: params.processingNote,
      processedAtIso: new Date().toISOString(),
    });
  }

  async appendAudit(input: {
    vahanOrderId: string;
    cashfreeOrderId: string;
    actorUid: string;
    actorEmail: string;
    actorRole: 'system' | 'customer' | 'admin' | 'webhook';
    action: string;
    previousStatus: string;
    newStatus: string;
    reason: string;
    details?: Record<string, unknown>;
  }): Promise<CashfreeAuditRecord> {
    const rec: CashfreeAuditRecord = {
      id: this.seq++,
      vahanOrderId: input.vahanOrderId,
      cashfreeOrderId: input.cashfreeOrderId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      actorRole: input.actorRole,
      action: input.action,
      previousStatus: input.previousStatus,
      newStatus: input.newStatus,
      reason: input.reason,
      details: input.details || {},
      createdAtIso: new Date().toISOString(),
    };
    this.audits.push(rec);
    return rec;
  }

  async listAdminOrders(filters: AdminCashfreeListFilters): Promise<AdminCashfreeListResult> {
    const all = Array.from(this.orders.values()).sort((a, b) =>
      b.createdAtIso.localeCompare(a.createdAtIso),
    );
    const filtered = all.filter((o) => {
      if (filters.paymentStatus && filters.paymentStatus !== 'ALL') {
        if (filters.paymentStatus === 'VERIFIED_PAID') {
          if (!isTerminalPaidStatus(o.paymentStatus)) return false;
        } else if (o.paymentStatus !== filters.paymentStatus) {
          return false;
        }
      }
      if (filters.purpose && filters.purpose !== 'ALL' && o.paymentPurpose !== filters.purpose) {
        return false;
      }
      if (filters.search && filters.search.trim()) {
        const q = filters.search.trim().toLowerCase();
        if (
          !o.vahanOrderId.toLowerCase().includes(q) &&
          !o.cashfreeOrderId.toLowerCase().includes(q) &&
          !o.customerUid.toLowerCase().includes(q) &&
          !o.customerEmail.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });

    const items = filtered.slice(filters.offset || 0, (filters.offset || 0) + (filters.limit || 50)).map((order) => {
      const txs = Array.from(this.transactions.values())
        .filter((t) => t.cashfreeOrderId === order.cashfreeOrderId)
        .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
      const whs = Array.from(this.webhooks.values())
        .filter((w) => w.cashfreeOrderId === order.cashfreeOrderId)
        .sort((a, b) => b.receivedAtIso.localeCompare(a.receivedAtIso));
      return {
        order,
        latestTransaction: txs[0] || null,
        latestWebhookStatus: whs[0]?.processingStatus || 'NONE',
      };
    });

    return {
      items,
      total: filtered.length,
      summary: {
        totalOrders: all.length,
        verifiedPaidCount: all.filter((o) => isTerminalPaidStatus(o.paymentStatus)).length,
        pendingCount: all.filter((o) => ['CREATED', 'PENDING', 'USER_DROPPED'].includes(o.paymentStatus)).length,
        failedCount: all.filter((o) => ['FAILED', 'MISMATCH_BLOCKED'].includes(o.paymentStatus)).length,
        expiredCount: all.filter((o) => o.paymentStatus === 'EXPIRED').length,
        pendingReconciliationCount: all.filter((o) => o.reconciliationStatus === 'PENDING_ADMIN_APPROVAL').length,
        adminApprovedCount: all.filter((o) => ['ADMIN_APPROVED', 'SERVICE_FULFILLED'].includes(o.reconciliationStatus)).length,
        verifiedVolumeInr: all
          .filter((o) => isTerminalPaidStatus(o.paymentStatus))
          .reduce((acc, o) => acc + o.expectedAmount, 0),
      },
    };
  }

  async findUnlockedReportByVahanOrderId(
    vahanOrderId: string,
  ): Promise<CashfreeUnlockedReportRecord | null> {
    const found = this.unlockedReports.get(vahanOrderId);
    return found ? { ...found } : null;
  }

  async findUnlockedReportById(reportId: string): Promise<CashfreeUnlockedReportRecord | null> {
    const found = Array.from(this.unlockedReports.values()).find((r) => r.reportId === reportId);
    return found ? { ...found } : null;
  }

  async listUnlockedReportsByCustomerUid(
    customerUid: string,
    limit = 100,
  ): Promise<CashfreeUnlockedReportRecord[]> {
    return Array.from(this.unlockedReports.values())
      .filter((r) => r.customerUid === customerUid)
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
      .slice(0, limit);
  }

  async saveUnlockedReportAndMarkFulfilled(input: {
    reportId: string;
    vahanOrderId: string;
    cashfreeOrderId: string;
    customerUid: string;
    customerEmail: string;
    serviceType: 'vehicle' | 'dl' | 'echallan' | 'fastag';
    queryNumber: string;
    dob: string;
    mode: 'demo' | 'production';
    paymentReference: string;
    providerRequestId: string;
    reportData: Record<string, unknown>;
  }): Promise<{ report: CashfreeUnlockedReportRecord; order: CashfreeOrderRecord }> {
    const order = this.orders.get(input.cashfreeOrderId);
    if (!order) {
      const err = new Error('Cashfree order mapping not found.') as Error & {
        statusCode?: number;
        code?: string;
      };
      err.statusCode = 404;
      err.code = 'MAPPING_MISSING';
      throw err;
    }
    const now = new Date().toISOString();
    let report = this.unlockedReports.get(input.vahanOrderId);
    if (!report) {
      report = {
        reportId: input.reportId,
        vahanOrderId: input.vahanOrderId,
        cashfreeOrderId: input.cashfreeOrderId,
        customerUid: input.customerUid,
        serviceType: input.serviceType,
        queryNumber: input.queryNumber,
        dob: input.dob,
        mode: input.mode,
        paymentReference: input.paymentReference,
        providerRequestId: input.providerRequestId,
        reportData: input.reportData,
        downloadCount: 0,
        createdAtIso: now,
        updatedAtIso: now,
      };
      this.unlockedReports.set(input.vahanOrderId, report);
    }
    if (order.reconciliationStatus !== 'SERVICE_FULFILLED') {
      const prev = order.reconciliationStatus;
      order.reconciliationStatus = 'SERVICE_FULFILLED';
      order.updatedAtIso = now;
      this.audits.push({
        id: this.seq++,
        vahanOrderId: order.vahanOrderId,
        cashfreeOrderId: order.cashfreeOrderId,
        actorUid: input.customerUid,
        actorEmail: input.customerEmail,
        actorRole: 'system',
        action: 'AUTO_FULFILLED_AFTER_GATEWAY_VERIFY',
        previousStatus: prev,
        newStatus: 'SERVICE_FULFILLED',
        reason: `Report ${report.reportId} unlocked automatically after gateway verification.`,
        details: { reportId: report.reportId, serviceType: input.serviceType },
        createdAtIso: now,
      });
    }
    return { report: { ...report }, order: { ...order } };
  }

  async incrementUnlockedReportDownloadCount(
    reportId: string,
    requesterUid: string,
    isAdmin: boolean,
  ): Promise<CashfreeUnlockedReportRecord | null> {
    const found = Array.from(this.unlockedReports.values()).find((r) => r.reportId === reportId);
    if (!found) return null;
    if (!isAdmin && found.customerUid !== requesterUid) {
      const err = new Error('Forbidden: You cannot access another user’s report.') as Error & {
        statusCode?: number;
        code?: string;
      };
      err.statusCode = 403;
      err.code = 'FORBIDDEN';
      throw err;
    }
    found.downloadCount += 1;
    found.updatedAtIso = new Date().toISOString();
    return { ...found };
  }
}

export const postgresCashfreeRepository = new PostgresCashfreeRepository();
