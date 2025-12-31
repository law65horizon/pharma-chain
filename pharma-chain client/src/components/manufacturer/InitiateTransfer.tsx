// src/components/manufacturer/InitiateTransfer.tsx

import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useBlockchain } from '../../contexts/BlockChainContext';
import pharmaProductService from '../../services/pharmaProduct';
import permissionsService from '../../services/permissions';
import custodyTransferService from '../../services/custodyTransfer';
import { validateTransfer } from '../../utils/validators';
import { Batch, DrugProduct, Organization, OrganizationType } from '../../types';
import { formatBatchId, formatQuantity } from '../../utils/formatters';
import './InitiateTransfer.css';

interface TransferFormData {
  toOrgId: number;
  notes: string;
  expectedDelivery: string;
  shippingMethod: string;
  carrierInfo: string;
}

const InitiateTransfer: React.FC = () => {
  const navigate = useNavigate();
  const { batchId } = useParams<{ batchId: string }>();
  const { selectedAccount, organization } = useAuth();
  const { currentBlock } = useBlockchain();

  const [batch, setBatch] = useState<Batch | null>(null);
  const [product, setProduct] = useState<DrugProduct | null>(null);
  const [recipients, setRecipients] = useState<Organization[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [loadingRecipients, setLoadingRecipients] = useState(true);

  const [formData, setFormData] = useState<TransferFormData>({
    toOrgId: 0,
    notes: '',
    expectedDelivery: '',
    shippingMethod: '',
    carrierInfo: '',
  });

  const [conditionChecks, setConditionChecks] = useState({
    packagingIntact: false,
    sealsPresent: false,
    correctQuantity: false,
    temperatureIndicator: false,
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [successTransferId, setSuccessTransferId] = useState<number | null>(null);

  useEffect(() => {
    if (batchId) {
      loadBatchData();
      loadRecipients();
    }
  }, [batchId]);

  const loadBatchData = async () => {
    if (!batchId) return;

    setLoadingData(true);
    try {
      const batchIdNum = parseInt(batchId);
      const batchData = await pharmaProductService.getBatch(batchIdNum);
      
      if (!batchData) {
        throw new Error('Batch not found');
      }

      // Verify user is current custodian
      if (organization && batchData.currentCustodianOrgId !== organization.orgId) {
        throw new Error('You are not the current custodian of this batch');
      }

      setBatch(batchData);

      // Load product
      const productData = await pharmaProductService.getProduct(batchData.productId);
      setProduct(productData);
    } catch (error) {
      console.error('Error loading batch:', error);
      setSubmitError(error instanceof Error ? error.message : 'Failed to load batch');
    } finally {
      setLoadingData(false);
    }
  };

  const loadRecipients = async () => {
    setLoadingRecipients(true);
    try {
      // Load distributors and pharmacies as potential recipients
      const [distributors, pharmacies] = await Promise.all([
        permissionsService.getOrgsByType(OrganizationType.Distributor),
        permissionsService.getOrgsByType(OrganizationType.Pharmacy),
      ]);

      const allRecipients = [...distributors, ...pharmacies].filter(
        org => org.status === 'Active' && org.orgId !== organization?.orgId
      );

      setRecipients(allRecipients);
    } catch (error) {
      console.error('Error loading recipients:', error);
    } finally {
      setLoadingRecipients(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: '' }));
    }

    const parsedValue = name === 'toOrgId' ? Number(value) : value;
    setFormData(prev => ({ ...prev, [name]: parsedValue }));
  };

  const handleCheckboxChange = (field: keyof typeof conditionChecks) => {
    setConditionChecks(prev => ({ ...prev, [field]: !prev[field] }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    // Validate form
    const validation = validateTransfer(formData);
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    // Check condition assessments
    const allChecked = Object.values(conditionChecks).every(check => check);
    if (!allChecked) {
      setSubmitError('Please complete all condition assessments before transferring');
      return;
    }

    // Show confirmation modal
    setShowConfirmModal(true);
  };

  const handleConfirmTransfer = async () => {
    if (!selectedAccount || !batch) return;

    setShowConfirmModal(false);
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      // Build notes with all transfer details
      const transferNotes = `
        Expected Delivery: ${formData.expectedDelivery || 'Not specified'}
        Shipping Method: ${formData.shippingMethod || 'Not specified'}
        Carrier: ${formData.carrierInfo || 'Not specified'}
        Condition Assessment: All checks passed
        ${formData.notes ? `\nAdditional Notes: ${formData.notes}` : ''}
      `.trim();

      const result = await custodyTransferService.initiateTransfer(
        selectedAccount,
        batch.batchId,
        formData.toOrgId,
        transferNotes
      );

      console.log('Transfer initiated successfully:', result);
      setSuccessTransferId(result.transferId);
    } catch (error) {
      console.error('Error initiating transfer:', error);
      setSubmitError(error instanceof Error ? error.message : 'Failed to initiate transfer');
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedRecipient = recipients.find(r => r.orgId === formData.toOrgId);

  // Success screen
  if (successTransferId !== null && batch) {
    return (
      <div className="transfer-page">
        <div className="transfer-container">
          <div className="success-section">
            <div className="success-icon">
              <svg viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2"/>
                <path d="M8 12l3 3 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <h1>Transfer Initiated Successfully!</h1>
            <p className="success-message">
              Your custody transfer request has been recorded on the blockchain.
            </p>
            
            <div className="transfer-summary">
              <div className="summary-item">
                <span className="label">Transfer ID</span>
                <span className="value">#{successTransferId}</span>
              </div>
              <div className="summary-item">
                <span className="label">Batch ID</span>
                <span className="value">{formatBatchId(batch.batchId)}</span>
              </div>
              <div className="summary-item">
                <span className="label">Recipient</span>
                <span className="value">{selectedRecipient?.name || `Org #${formData.toOrgId}`}</span>
              </div>
            </div>

            <div className="info-box">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/>
              </svg>
              <p>The recipient has been notified and will need to accept the transfer upon receipt of the physical goods.</p>
            </div>

            <div className="success-actions">
              <button 
                onClick={() => navigate(`/manufacturer/batch/${batch.batchId}`)}
                className="btn-primary"
              >
                View Batch Details
              </button>
              <button 
                onClick={() => navigate('/manufacturer/dashboard')}
                className="btn-outline"
              >
                Back to Dashboard
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (loadingData) {
    return (
      <div className="transfer-loading">
        <div className="loading-content">
          <div className="spinner-large"></div>
          <p>Loading batch information...</p>
        </div>
      </div>
    );
  }

  if (submitError && !batch) {
    return (
      <div className="transfer-error">
        <div className="error-content">
          <svg width="64" height="64" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
          </svg>
          <h2>Error</h2>
          <p>{submitError}</p>
          <button onClick={() => navigate('/manufacturer/dashboard')} className="btn-primary">
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="transfer-page">
      {/* Header */}
      <header className="transfer-header">
        <div className="header-content">
          <button onClick={() => navigate(`/manufacturer/batch/${batchId}`)} className="back-button">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/>
            </svg>
            Back to Batch Details
          </button>
          <h2 style={{flex: 1, textAlign: 'center'}}>Initiate Custody Transfer</h2>
          {/* <p className="subtitle">Transfer batch {batch && formatBatchId(batch.batchId)} to another organization</p> */}
        </div>
      </header>

      <div className="transfer-container">
        {/* Error Alert */}
        {submitError && (
          <div className="alert alert-error">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
            </svg>
            <span>{submitError}</span>
          </div>
        )}

        {/* Batch Summary */}
        {batch && product && (
          <div className="batch-summary-card">
            <h3>Batch Summary</h3>
            <div className="summary-grid">
              <div className="summary-item">
                <span className="label">Batch ID</span>
                <span className="value">{formatBatchId(batch.batchId)}</span>
              </div>
              <div className="summary-item">
                <span className="label">Product</span>
                <span className="value">{product.brandName}</span>
              </div>
              <div className="summary-item">
                <span className="label">Quantity</span>
                <span className="value">{formatQuantity(batch.quantity)} units</span>
              </div>
              <div className="summary-item">
                <span className="label">Current Location</span>
                <span className="value">{batch.manufacturingFacility}</span>
              </div>
            </div>
          </div>
        )}

        {/* Transfer Form */}
        <form onSubmit={handleSubmit} className="transfer-form">
          {/* Recipient Selection */}
          <div className="form-section">
            <h2>Recipient Information</h2>
            
            <div className="form-group">
              <label htmlFor="toOrgId">
                Select Recipient <span className="required">*</span>
              </label>
              {loadingRecipients ? (
                <div className="loading-select">
                  <div className="spinner-small"></div>
                  <span>Loading organizations...</span>
                </div>
              ) : recipients.length === 0 ? (
                <div className="empty-select">
                  <p>No active recipients available</p>
                </div>
              ) : (
                <>
                  <select
                    id="toOrgId"
                    name="toOrgId"
                    value={formData.toOrgId}
                    onChange={handleInputChange}
                    className={errors.toOrgId ? 'error' : ''}
                    disabled={isSubmitting}
                  >
                    <option value={0}>-- Select recipient organization --</option>
                    <optgroup label="Distributors">
                      {recipients
                        .filter(r => r.orgType === OrganizationType.Distributor)
                        .map(org => (
                          <option key={org.orgId} value={org.orgId}>
                            {org.name} (Distributor #{org.orgId})
                          </option>
                        ))}
                    </optgroup>
                    <optgroup label="Pharmacies">
                      {recipients
                        .filter(r => r.orgType === OrganizationType.Pharmacy)
                        .map(org => (
                          <option key={org.orgId} value={org.orgId}>
                            {org.name} (Pharmacy #{org.orgId})
                          </option>
                        ))}
                    </optgroup>
                  </select>
                  {errors.toOrgId && (
                    <span className="error-message">{errors.toOrgId}</span>
                  )}
                  <span className="help-text">
                    {recipients.length} organization{recipients.length !== 1 ? 's' : ''} available
                  </span>
                </>
              )}
            </div>

            {selectedRecipient && (
              <div className="recipient-preview">
                <div className="recipient-icon">
                  {selectedRecipient.orgType === OrganizationType.Distributor ? '🚚' : '💊'}
                </div>
                <div className="recipient-info">
                  <h4>{selectedRecipient.name}</h4>
                  <p>{selectedRecipient.orgType} • Organization #{selectedRecipient.orgId}</p>
                </div>
              </div>
            )}
          </div>

          {/* Shipping Information */}
          <div className="form-section">
            <h2>Shipping Information</h2>
            
            <div className="form-row">
              <div className="form-group">
                <label htmlFor="expectedDelivery">Expected Delivery Date</label>
                <input
                  type="date"
                  id="expectedDelivery"
                  name="expectedDelivery"
                  value={formData.expectedDelivery}
                  onChange={handleInputChange}
                  min={new Date().toISOString().split('T')[0]}
                  disabled={isSubmitting}
                />
                <span className="help-text">Estimated arrival date</span>
              </div>

              <div className="form-group">
                <label htmlFor="shippingMethod">Shipping Method</label>
                <select
                  id="shippingMethod"
                  name="shippingMethod"
                  value={formData.shippingMethod}
                  onChange={handleInputChange}
                  disabled={isSubmitting}
                >
                  <option value="">-- Select method --</option>
                  <option value="Ground">Ground</option>
                  <option value="Air">Air</option>
                  <option value="Express">Express</option>
                  <option value="Refrigerated">Refrigerated Transport</option>
                  <option value="Custom">Custom</option>
                </select>
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="carrierInfo">Carrier Information</label>
              <input
                type="text"
                id="carrierInfo"
                name="carrierInfo"
                value={formData.carrierInfo}
                onChange={handleInputChange}
                placeholder="e.g., FedEx, UPS, DHL, etc."
                disabled={isSubmitting}
              />
              <span className="help-text">Carrier name and tracking number (if available)</span>
            </div>
          </div>

          {/* Condition Assessment */}
          <div className="form-section">
            <h2>Condition Assessment</h2>
            <p className="section-description">
              Confirm the current condition of the batch before transfer
            </p>
            
            <div className="checkbox-group">
              <label className="checkbox-item">
                <input
                  type="checkbox"
                  checked={conditionChecks.packagingIntact}
                  onChange={() => handleCheckboxChange('packagingIntact')}
                  disabled={isSubmitting}
                />
                <div className="checkbox-content">
                  <span className="checkbox-label">Packaging Intact</span>
                  <span className="checkbox-desc">No visible damage to packaging</span>
                </div>
              </label>

              <label className="checkbox-item">
                <input
                  type="checkbox"
                  checked={conditionChecks.sealsPresent}
                  onChange={() => handleCheckboxChange('sealsPresent')}
                  disabled={isSubmitting}
                />
                <div className="checkbox-content">
                  <span className="checkbox-label">Seals Present & Unbroken</span>
                  <span className="checkbox-desc">All security seals are intact</span>
                </div>
              </label>

              <label className="checkbox-item">
                <input
                  type="checkbox"
                  checked={conditionChecks.correctQuantity}
                  onChange={() => handleCheckboxChange('correctQuantity')}
                  disabled={isSubmitting}
                />
                <div className="checkbox-content">
                  <span className="checkbox-label">Correct Quantity</span>
                  <span className="checkbox-desc">Quantity matches batch records</span>
                </div>
              </label>

              <label className="checkbox-item">
                <input
                  type="checkbox"
                  checked={conditionChecks.temperatureIndicator}
                  onChange={() => handleCheckboxChange('temperatureIndicator')}
                  disabled={isSubmitting}
                />
                <div className="checkbox-content">
                  <span className="checkbox-label">Temperature Indicator Normal</span>
                  <span className="checkbox-desc">Storage conditions maintained</span>
                </div>
              </label>
            </div>
          </div>

          {/* Additional Notes */}
          <div className="form-section">
            <h2>Additional Notes</h2>
            
            <div className="form-group">
              <label htmlFor="notes">Transfer Notes (Optional)</label>
              <textarea
                id="notes"
                name="notes"
                value={formData.notes}
                onChange={handleInputChange}
                rows={4}
                placeholder="Add any special instructions or notes about this transfer..."
                maxLength={256}
                disabled={isSubmitting}
              />
              <span className="help-text">
                {formData.notes.length}/256 characters
              </span>
            </div>
          </div>

          {/* Submit Buttons */}
          <div className="form-actions">
            <button
              type="button"
              onClick={() => navigate(`/manufacturer/batch/${batchId}`)}
              className="btn-outline"
              disabled={isSubmitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={isSubmitting || recipients.length === 0}
            >
              {isSubmitting ? (
                <>
                  <span className="spinner-small"></span>
                  Processing...
                </>
              ) : (
                <>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>
                  </svg>
                  Review Transfer
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* Confirmation Modal */}
      {showConfirmModal && batch && selectedRecipient && (
        <div className="modal-overlay" onClick={() => setShowConfirmModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h2>Confirm Transfer</h2>
            <p className="modal-description">
              Please review the transfer details before submitting to the blockchain.
            </p>
            
            <div className="modal-details">
              <div className="detail-row">
                <span className="detail-label">Batch ID:</span>
                <span className="detail-value">{formatBatchId(batch.batchId)}</span>
              </div>
              <div className="detail-row">
                <span className="detail-label">Product:</span>
                <span className="detail-value">{product?.brandName}</span>
              </div>
              <div className="detail-row">
                <span className="detail-label">Quantity:</span>
                <span className="detail-value">{formatQuantity(batch.quantity)} units</span>
              </div>
              <div className="detail-row">
                <span className="detail-label">Recipient:</span>
                <span className="detail-value">{selectedRecipient.name}</span>
              </div>
              {formData.expectedDelivery && (
                <div className="detail-row">
                  <span className="detail-label">Expected Delivery:</span>
                  <span className="detail-value">{formData.expectedDelivery}</span>
                </div>
              )}
              {formData.shippingMethod && (
                <div className="detail-row">
                  <span className="detail-label">Shipping Method:</span>
                  <span className="detail-value">{formData.shippingMethod}</span>
                </div>
              )}
            </div>

            <div className="modal-actions">
              <button
                onClick={() => setShowConfirmModal(false)}
                className="btn-outline"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmTransfer}
                className="btn-primary"
              >
                Confirm & Sign
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InitiateTransfer;