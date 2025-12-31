// ============================================
// src/utils/formatters.ts
// ============================================

import { BatchStatus, TransferStatus } from '../types';

export const formatTemperature = (temp: number): string => {
  return `${(temp / 10).toFixed(1)}°C`;
};

export const formatBlockNumber = (blockNumber: number, currentBlock?: number): string => {
  if (!currentBlock || blockNumber > currentBlock) {
    return `Block #${blockNumber}`;
  }
  
  const blocksAgo = currentBlock - blockNumber;
  const secondsAgo = blocksAgo * 6;
  
  if (secondsAgo < 60) {
    return `${secondsAgo} seconds ago`;
  } else if (secondsAgo < 3600) {
    return `${Math.floor(secondsAgo / 60)} minutes ago`;
  } else if (secondsAgo < 86400) {
    return `${Math.floor(secondsAgo / 3600)} hours ago`;
  } else {
    return `${Math.floor(secondsAgo / 86400)} days ago`;
  }
};

export const formatAddress = (address: string): string => {
  if (!address) return '';
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
};

export const formatBatchId = (batchId: number): string => {
  return `#${String(batchId).padStart(6, '0')}`;
};

export const formatQuantity = (quantity: number): string => {
  return quantity.toLocaleString();
};

type StatusColorType = 'success' | 'info' | 'error' | 'warning' | 'default';

export const getStatusColor = (status: BatchStatus | TransferStatus): StatusColorType => {
  switch (status) {
    case 'Active':
      return 'success';
    case 'InTransit':
      return 'info';
    case 'Recalled':
      return 'error';
    case 'Quarantined':
      return 'warning';
    case 'Expired':
    case 'Dispensed':
      return 'default';
    case 'Pending':
      return 'warning';
    case 'Accepted':
      return 'success';
    case 'Rejected':
      return 'error';
    default:
      return 'default';
  }
};

export const getStatusIcon = (status: BatchStatus | TransferStatus): string => {
  switch (status) {
    case 'Active':
    case 'Accepted':
    case 'Dispensed':
      return '✓';
    case 'InTransit':
      return '→';
    case 'Recalled':
    case 'Quarantined':
      return '⚠';
    case 'Expired':
      return '⏰';
    case 'Pending':
      return '⋯';
    case 'Rejected':
      return '✗';
    default:
      return '';
  }
};