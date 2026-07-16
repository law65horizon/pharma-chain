// ============================================
// src/types/index.ts
// Type definitions for the entire application
// ============================================

import { ApiPromise } from '@polkadot/api';
import { InjectedAccountWithMeta } from '@polkadot/extension-inject/types';

// Organization types
export enum OrganizationType {
  Manufacturer = 'Manufacturer',
  Distributor = 'Distributor',
  Pharmacy = 'Pharmacy',
  Regulator = 'Regulator',
}

export enum OrganizationStatus {
  Active = 'Active',
  Suspended = 'Suspended',
}

export interface Organization {
  orgId: number;
  name: string;
  orgType: OrganizationType;
  accountId: string;
  status: OrganizationStatus;
  createdAt: number;
}

// Batch types
export enum BatchStatus {
  Active = 'Active',
  InTransit = 'InTransit',
  Recalled = 'Recalled',
  Quarantined = 'Quarantined',
  Expired = 'Expired',
  Dispensed = 'Dispensed',
}

export interface DrugProduct {
  productId: number;
  manufacturerOrgId: number;
  genericName: string;
  brandName: string;
  dosageForm: string;
  strength: string;
  ndcCode: string;
  storageTempMin: number;
  storageTempMax: number;
  createdAt: number;
}

export interface Batch {
  batchId: number;
  productId: number;
  manufacturingDate: number;
  expirationDate: number;
  quantity: number;
  manufacturingFacility: string;
  currentCustodianOrgId: number;
  status: BatchStatus;
  createdAt: number;
}

// Transfer types
export enum TransferStatus {
  Pending = 'Pending',
  Accepted = 'Accepted',
  Rejected = 'Rejected',
}

export interface CustodyTransfer {
  transferId: number;
  batchId: number;
  fromOrgId: number;
  toOrgId: number;
  initiatedAt: number;
  acceptedAt: number | null;
  rejectedAt: number | null;
  status: TransferStatus;
  notes: string;
  rejectionReason: string | null;
  previousBatchStatus: BatchStatus;
}

// Transaction result types
export interface TransactionResult {
  blockHash: string;
  [key: string]: any;
}

export interface ProductResult extends TransactionResult {
  productId: number;
}

export interface BatchResult extends TransactionResult {
  batchId: number;
}

export interface TransferResult extends TransactionResult {
  transferId: number;
}

// Form data types
export interface RegisterProductFormData {
  genericName: string;
  brandName: string;
  dosageForm: string;
  strength: string;
  ndcCode: string;
  storageTempMin: number;
  storageTempMax: number;
}

export interface CreateBatchFormData {
  productId: number;
  manufacturingDate: number;
  expirationDate: number;
  quantity: number;
  manufacturingFacility: string;
}

export interface InitiateTransferFormData {
  batchId: number;
  toOrgId: number;
  notes: string;
}

// Recall types (pallet_recall)
export enum RecallClass {
  ClassI = 'ClassI',
  ClassII = 'ClassII',
  ClassIII = 'ClassIII',
}

export enum RecallStatus {
  Recalled = 'Recalled',
  Completed = 'Completed',
  Terminated = 'Terminated',
}

export enum InitiatorType {
  Manufacturer = 'Manufacturer',
  Regulator = 'Regulator',
}

export interface RecallRecord {
  recallId: number;
  productId: number;
  affectedBatches: number[];
  class: RecallClass;
  reason: string;
  initiatorType: InitiatorType;
  initiatedByAccount: string;
  initiatedByOrg: number;
  status: RecallStatus;
  totalRecalledQuantity: number;
  initiatedAt: number;
  terminatedAt: number | null;
  terminationNotes: string | null;
}

export interface RecallNotification {
  recallId: number;
  productId: number;
  affectedBatchIds: number[];
  class: RecallClass;
  notifiedAt: number;
  acknowledged: boolean;
}

export interface InitiateRecallFormData {
  productId: number;
  affectedBatches: number[];
  recallClass: RecallClass;
  reason: string;
}

export interface RecallResult extends TransactionResult {
  recallId?: number;
}

// Validation types
export interface ValidationResult {
  isValid: boolean;
  errors: Record<string, string>;
}

// Context types
export interface BlockchainContextType {
  api: ApiPromise | null;
  isConnected: boolean;
  isConnecting: boolean;
  currentBlock: number;
  error: string | null;
  connect: (wsUrl?: string) => Promise<any>;
  disconnect: () => Promise<void>;
}

export interface AuthContextType {
  accounts: InjectedAccountWithMeta[];
  selectedAccount: InjectedAccountWithMeta | null;
  organization: Organization | null;
  isLoadingOrg: boolean;
  extensionEnabled: boolean;
  enableExtension: () => Promise<InjectedAccountWithMeta[]>;
  selectAccount: (account: InjectedAccountWithMeta) => Promise<void>;
  logout: () => void;
  getInjector: () => Promise<any>;
  getRole: () => OrganizationType | null;
  hasRole: (role: OrganizationType) => boolean;
}
