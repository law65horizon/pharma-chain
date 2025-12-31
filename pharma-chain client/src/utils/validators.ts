// ============================================
// src/utils/validators.ts
// ============================================

import {
  RegisterProductFormData,
  CreateBatchFormData,
  InitiateTransferFormData,
  ValidationResult,
} from '../types';

export const validateProduct = (formData: Partial<RegisterProductFormData>): ValidationResult => {
  const errors: Record<string, string> = {};

  if (!formData.genericName || formData.genericName.trim().length === 0) {
    errors.genericName = 'Generic name is required';
  } else if (formData.genericName.length > 128) {
    errors.genericName = 'Generic name must be 128 characters or less';
  }

  if (!formData.brandName || formData.brandName.trim().length === 0) {
    errors.brandName = 'Brand name is required';
  } else if (formData.brandName.length > 128) {
    errors.brandName = 'Brand name must be 128 characters or less';
  }

  if (!formData.dosageForm || formData.dosageForm.trim().length === 0) {
    errors.dosageForm = 'Dosage form is required';
  }

  if (!formData.strength || formData.strength.trim().length === 0) {
    errors.strength = 'Strength is required';
  } else if (formData.strength.length > 32) {
    errors.strength = 'Strength must be 32 characters or less';
  }

  if (!formData.ndcCode || formData.ndcCode.trim().length === 0) {
    errors.ndcCode = 'NDC code is required';
  } else if (formData.ndcCode.length > 32) {
    errors.ndcCode = 'NDC code must be 32 characters or less';
  }

  const tempMin = formData.storageTempMin;
  const tempMax = formData.storageTempMax;

  if (tempMin === undefined || tempMin === null) {
    errors.storageTempMin = 'Minimum temperature is required';
  }

  if (tempMax === undefined || tempMax === null) {
    errors.storageTempMax = 'Maximum temperature is required';
  }

  if (tempMin !== undefined && tempMax !== undefined && tempMin >= tempMax) {
    errors.storageTempMax = 'Maximum must be greater than minimum';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
};

export const validateBatch = (formData: Partial<CreateBatchFormData>): ValidationResult => {
  const errors: Record<string, string> = {};

  if (formData.productId === undefined || formData.productId === null) {
    errors.productId = 'Product is required';
  }

  if (!formData.manufacturingDate) {
    errors.manufacturingDate = 'Manufacturing date is required';
  }

  if (!formData.expirationDate) {
    errors.expirationDate = 'Expiration date is required';
  }

  if (formData.manufacturingDate && formData.expirationDate) {
    if (formData.expirationDate <= formData.manufacturingDate) {
      errors.expirationDate = 'Expiration date must be after manufacturing date';
    }
  }

  if (!formData.quantity || formData.quantity <= 0) {
    errors.quantity = 'Quantity must be greater than 0';
  }

  if (!formData.manufacturingFacility || formData.manufacturingFacility.trim().length === 0) {
    errors.manufacturingFacility = 'Manufacturing facility is required';
  } else if (formData.manufacturingFacility.length > 128) {
    errors.manufacturingFacility = 'Facility name must be 128 characters or less';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
};

export const validateTransfer = (formData: Partial<InitiateTransferFormData>): ValidationResult => {
  const errors: Record<string, string> = {};

  if (formData.toOrgId === undefined || formData.toOrgId === null) {
    errors.toOrgId = 'Recipient organization is required';
  }

  if (formData.notes && formData.notes.length > 256) {
    errors.notes = 'Notes must be 256 characters or less';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
};

export const validateRejection = (reason: string): ValidationResult => {
  const errors: Record<string, string> = {};

  if (!reason || reason.trim().length === 0) {
    errors.reason = 'Rejection reason is required';
  } else if (reason.length > 256) {
    errors.reason = 'Reason must be 256 characters or less';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
};