// ============================================
// src/utils/constants.ts
// ============================================

export { OrganizationType, BatchStatus, TransferStatus } from '../types';

export const DOSAGE_FORMS = [
  'Tablet',
  'Capsule',
  'Injection',
  'Syrup',
  'Suspension',
  'Cream',
  'Ointment',
  'Drops',
] as const;

export const REJECTION_REASONS = [
  'Damaged packaging',
  'Incorrect quantity',
  'Temperature indicator triggered',
  'Missing documentation',
  'Seals broken',
  'Product mismatch',
  'Expired product',
  'Other',
] as const;

export const WS_URL = 'ws://127.0.0.1:9944';