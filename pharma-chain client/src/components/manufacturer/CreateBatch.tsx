// src/components/manufacturer/CreateBatch.tsx

import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useBlockchain } from '../../contexts/BlockChainContext';
import pharmaProductService from '../../services/pharmaProduct';
import { validateBatch } from '../../utils/validators';
import { CreateBatchFormData, DrugProduct } from '../../types';
import QRCode from 'qrcode';
import './CreateBatch.css';

// Helper: date string (YYYY-MM-DD) → Unix timestamp in seconds (u64-safe)
const dateToUnixSecs = (dateStr: string): number => {
  return Math.floor(new Date(dateStr).getTime() / 1000);
};

// Helper: Unix seconds → YYYY-MM-DD string for <input type="date">
const unixSecsToDateStr = (secs: number): string => {
  return new Date(secs * 1000).toISOString().split('T')[0];
};

// One year from now as a default expiration
const oneYearFromNowSecs = (): number =>
  Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60;

const nowSecs = (): number => Math.floor(Date.now() / 1000);

const CreateBatch: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { selectedAccount, organization } = useAuth();
  const { currentBlock } = useBlockchain();

  const preselectedProductId = location.state?.productId;

  const [products, setProducts] = useState<DrugProduct[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);

  // UI state: keep dates as YYYY-MM-DD strings for the date inputs
  const [formData, setFormData] = useState({
    productId: preselectedProductId || 0,
    manufacturingDate: unixSecsToDateStr(nowSecs()),
    expirationDate: unixSecsToDateStr(oneYearFromNowSecs()),
    quantity: 0,
    manufacturingFacility: '',
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successData, setSuccessData] = useState<{
    batchId: number;
    qrCode: string;
  } | null>(null);

  useEffect(() => {
    const loadProducts = async () => {
      if (!organization) return;
      try {
        const productsData = await pharmaProductService.getProductsByManufacturer(organization.orgId);
        setProducts(productsData);
      } catch (error) {
        console.error('Error loading products:', error);
      } finally {
        setLoadingProducts(false);
      }
    };
    loadProducts();
  }, [organization]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;

    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: '' }));
    }

    // productId and quantity are numeric; dates stay as strings in UI state
    if (name === 'productId' || name === 'quantity') {
      setFormData(prev => ({ ...prev, [name]: Number(value) }));
    } else {
      setFormData(prev => ({ ...prev, [name]: value }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    // Convert date strings → Unix seconds (u64) for on-chain submission
    const manufacturingDateUnix = dateToUnixSecs(formData.manufacturingDate);
    const expirationDateUnix = dateToUnixSecs(formData.expirationDate);

    // Build the payload that matches CreateBatchFormData (u64 timestamps)
    const submitPayload: CreateBatchFormData = {
      productId: formData.productId,
      manufacturingDate: manufacturingDateUnix,
      expirationDate: expirationDateUnix,
      quantity: formData.quantity,
      manufacturingFacility: formData.manufacturingFacility,
    };

    const validation = validateBatch(submitPayload);
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    if (!selectedAccount) {
      setSubmitError('No account selected');
      return;
    }

    setIsSubmitting(true);

    try {
      const result = await pharmaProductService.createBatch(
        selectedAccount,
        submitPayload
      );

      console.log('Batch created successfully:', result);

      const verificationUrl = `${window.location.origin}/verify/${result.batchId}`;
      const qrCodeDataUrl = await QRCode.toDataURL(verificationUrl, {
        width: 300,
        margin: 2,
        color: {
          dark: '#1a1a1a',
          light: '#ffffff',
        },
      });

      setSuccessData({
        batchId: result.batchId,
        qrCode: qrCodeDataUrl,
      });

      // Reset form
      setFormData({
        productId: 0,
        manufacturingDate: unixSecsToDateStr(nowSecs()),
        expirationDate: unixSecsToDateStr(oneYearFromNowSecs()),
        quantity: 0,
        manufacturingFacility: '',
      });
      setErrors({});
    } catch (error) {
      console.error('Error creating batch:', error);
      setSubmitError(error instanceof Error ? error.message : 'Failed to create batch');
    } finally {
      setIsSubmitting(false);
    }
  };

  const downloadQRCode = () => {
    if (!successData) return;
    const link = document.createElement('a');
    link.download = `batch-${successData.batchId}-qr.png`;
    link.href = successData.qrCode;
    link.click();
  };

  const printQRCode = () => {
    if (!successData) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Batch #${successData.batchId} QR Code</title>
          <style>
            body {
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              min-height: 100vh;
              margin: 0;
              font-family: Arial, sans-serif;
            }
            h1 { margin-bottom: 20px; }
            img { border: 2px solid #000; padding: 20px; }
            @media print { body { margin: 0; } }
          </style>
        </head>
        <body>
          <h1>Batch #${successData.batchId}</h1>
          <img src="${successData.qrCode}" alt="QR Code" />
          <p>Scan to verify authenticity</p>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.print();
  };

  const selectedProduct = products.find(p => p.productId === formData.productId);

  // Compute human-readable day difference for the help text
  const daysBetween =
    formData.manufacturingDate && formData.expirationDate
      ? Math.round(
          (dateToUnixSecs(formData.expirationDate) - dateToUnixSecs(formData.manufacturingDate)) /
            86400
        )
      : 0;

  // Success screen
  if (successData) {
    return (
      <div className="create-batch-page">
        <div className="create-batch-container">
          <div className="success-section">
            <div className="success-icon">
              <svg viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2"/>
                <path d="M8 12l3 3 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <h1>Batch Created Successfully!</h1>
            <p className="success-message">
              Your batch has been recorded on the blockchain and is ready for tracking.
            </p>

            <div className="batch-id-display">
              <span className="label">Batch ID</span>
              <span className="batch-id">#{String(successData.batchId).padStart(6, '0')}</span>
            </div>

            <div className="qr-section">
              <h3>QR Code for Verification</h3>
              <p className="qr-help">
                Attach this QR code to the physical batch packaging. Anyone can scan it to verify authenticity.
              </p>
              <div className="qr-code-display">
                <img src={successData.qrCode} alt="Batch QR Code" />
              </div>
              <div className="qr-actions">
                <button onClick={downloadQRCode} className="btn-outline">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M19 12v7H5v-7H3v7c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2v-7h-2zm-6 .67l2.59-2.58L17 11.5l-5 5-5-5 1.41-1.41L11 12.67V3h2z"/>
                  </svg>
                  Download QR Code
                </button>
                <button onClick={printQRCode} className="btn-outline">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M19 8H5c-1.66 0-3 1.34-3 3v6h4v4h12v-4h4v-6c0-1.66-1.34-3-3-3zm-3 11H8v-5h8v5zm3-7c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm-1-9H6v4h12V3z"/>
                  </svg>
                  Print Labels
                </button>
              </div>
            </div>

            <div className="success-navigation">
              <button
                onClick={() => navigate(`/manufacturer/batch/${successData.batchId}`)}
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
              <button
                onClick={() => setSuccessData(null)}
                className="btn-text"
              >
                Create Another Batch
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="register-product-page">
      <div className="register-product-container">
        {/* Header */}
        <div className="page-header">
          <button onClick={() => navigate('/manufacturer/dashboard')} className="back-button">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/>
            </svg>
            Back to Dashboard
          </button>
          <h1>Create New Batch</h1>
          <p className="page-subtitle">Register a new production batch for tracking</p>
        </div>

        {/* Organization Info */}
        <div className="org-badge">
          <span className="org-icon">🏭</span>
          <span className="org-name">{organization?.name}</span>
        </div>

        {/* Error Alert */}
        {submitError && (
          <div className="alert alert-error">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
            </svg>
            <span>{submitError}</span>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="product-form">
          <div className="form-section">
            <h2 className="section-title">Product Selection</h2>

            {loadingProducts ? (
              <div className="loading-state">
                <div className="spinner"></div>
                <span>Loading products...</span>
              </div>
            ) : products.length === 0 ? (
              <div className="empty-state">
                <svg width="64" height="64" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M20 2H4c-1 0-2 .9-2 2v3.01c0 .72.43 1.34 1 1.69V20c0 1.1 1.1 2 2 2h14c.9 0 2-.9 2-2V8.7c.57-.35 1-.97 1-1.69V4c0-1.1-1-2-2-2zm-5 12H9v-2h6v2zm5-7H4V4h16v3z"/>
                </svg>
                <h3>No Products Available</h3>
                <p>You need to register a product before creating batches.</p>
                <button
                  type="button"
                  onClick={() => navigate('/manufacturer/register-product')}
                  className="btn-primary"
                >
                  Register Product
                </button>
              </div>
            ) : (
              <>
                <div className="form-group">
                  <label htmlFor="productId">
                    Select Product <span className="required">*</span>
                  </label>
                  <select
                    id="productId"
                    name="productId"
                    value={formData.productId}
                    onChange={handleInputChange}
                    className={errors.productId ? 'error' : ''}
                    disabled={isSubmitting}
                  >
                    <option value={0}>-- Select a product --</option>
                    {products.map(product => (
                      <option key={product.productId} value={product.productId}>
                        {product.brandName} ({product.genericName}) - {product.strength}
                      </option>
                    ))}
                  </select>
                  {errors.productId && (
                    <span className="error-message">{errors.productId}</span>
                  )}
                </div>

                {selectedProduct && (
                  <div className="product-details-card">
                    <h4>Selected Product Details</h4>
                    <div className="product-info-grid">
                      <div className="info-item">
                        <span className="info-label">Generic Name</span>
                        <span className="info-value">{selectedProduct.genericName}</span>
                      </div>
                      <div className="info-item">
                        <span className="info-label">Brand Name</span>
                        <span className="info-value">{selectedProduct.brandName}</span>
                      </div>
                      <div className="info-item">
                        <span className="info-label">Dosage Form</span>
                        <span className="info-value">{selectedProduct.dosageForm}</span>
                      </div>
                      <div className="info-item">
                        <span className="info-label">Strength</span>
                        <span className="info-value">{selectedProduct.strength}</span>
                      </div>
                      <div className="info-item">
                        <span className="info-label">Storage Temp</span>
                        <span className="info-value">
                          {(selectedProduct.storageTempMin / 10).toFixed(1)}°C to {(selectedProduct.storageTempMax / 10).toFixed(1)}°C
                        </span>
                      </div>
                      <div className="info-item">
                        <span className="info-label">NDC Code</span>
                        <span className="info-value">{selectedProduct.ndcCode}</span>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {products.length > 0 && (
            <>
              <div className="form-section">
                <h2 className="section-title">Batch Information</h2>

                <div className="form-row">
                  <div className="form-group">
                    <label htmlFor="manufacturingDate">
                      Manufacturing Date <span className="required">*</span>
                    </label>
                    <input
                      type="date"
                      id="manufacturingDate"
                      name="manufacturingDate"
                      value={formData.manufacturingDate}
                      onChange={handleInputChange}
                      className={errors.manufacturingDate ? 'error' : ''}
                      disabled={isSubmitting}
                    />
                    <span className="help-text">
                      Stored on-chain as Unix timestamp: {dateToUnixSecs(formData.manufacturingDate)}
                    </span>
                    {errors.manufacturingDate && (
                      <span className="error-message">{errors.manufacturingDate}</span>
                    )}
                  </div>

                  <div className="form-group">
                    <label htmlFor="expirationDate">
                      Expiration Date <span className="required">*</span>
                    </label>
                    <input
                      type="date"
                      id="expirationDate"
                      name="expirationDate"
                      value={formData.expirationDate}
                      onChange={handleInputChange}
                      className={errors.expirationDate ? 'error' : ''}
                      disabled={isSubmitting}
                    />
                    <span className="help-text">
                      {daysBetween > 0 ? `${daysBetween} days from manufacturing date` : ''}
                    </span>
                    {errors.expirationDate && (
                      <span className="error-message">{errors.expirationDate}</span>
                    )}
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label htmlFor="quantity">
                      Quantity (units) <span className="required">*</span>
                    </label>
                    <input
                      type="number"
                      id="quantity"
                      name="quantity"
                      value={formData.quantity}
                      onChange={handleInputChange}
                      placeholder="e.g., 10000"
                      min="1"
                      className={errors.quantity ? 'error' : ''}
                      disabled={isSubmitting}
                    />
                    {errors.quantity && (
                      <span className="error-message">{errors.quantity}</span>
                    )}
                  </div>

                  <div className="form-group">
                    <label htmlFor="manufacturingFacility">
                      Manufacturing Facility <span className="required">*</span>
                    </label>
                    <input
                      type="text"
                      id="manufacturingFacility"
                      name="manufacturingFacility"
                      value={formData.manufacturingFacility}
                      onChange={handleInputChange}
                      placeholder="e.g., Plant A - New York"
                      className={errors.manufacturingFacility ? 'error' : ''}
                      disabled={isSubmitting}
                    />
                    {errors.manufacturingFacility && (
                      <span className="error-message">{errors.manufacturingFacility}</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Submit Button */}
              <div className="form-actions">
                <button
                  type="button"
                  onClick={() => navigate('/manufacturer/dashboard')}
                  className="btn-outline"
                  disabled={isSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={isSubmitting || !selectedProduct}
                >
                  {isSubmitting ? (
                    <>
                      <span className="spinner"></span>
                      Creating Batch...
                    </>
                  ) : (
                    <>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>
                      </svg>
                      Create Batch
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
};

export default CreateBatch;