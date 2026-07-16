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

// Simulation service's live sensor WebSocket feed (separate from the chain's
// own WS endpoint above - see PharmaChain handoff doc §4 "Real-time
// streaming to frontend clients"). The feed now requires a bearer token
// (STREAM_AUTH_TOKENS on the simulation-service side). Set
// VITE_STREAM_AUTH_TOKEN in pharma-chain-client/.env to match one of the
// tokens configured there.
export const SIM_SERVICE_WS_URL = 'ws://localhost:3001';
export const STREAM_AUTH_TOKEN = import.meta.env.VITE_STREAM_AUTH_TOKEN || '';