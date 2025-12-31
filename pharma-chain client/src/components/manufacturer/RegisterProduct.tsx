// src/components/manufacturer/RegisterProduct.tsx

import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import pharmaProductService from '../../services/pharmaProduct';
import { validateProduct } from '../../utils/validators';
import { DOSAGE_FORMS } from '../../utils/constants';
import { RegisterProductFormData } from '../../types';
import './RegisterProduct.css';

const RegisterProduct: React.FC = () => {
  const navigate = useNavigate();
  const { selectedAccount, organization } = useAuth();

  const [formData, setFormData] = useState<RegisterProductFormData>({
    genericName: '',
    brandName: '',
    dosageForm: '',
    strength: '',
    ndcCode: '',
    storageTempMin: 20, // 2.0°C (stored as 2.0 * 10)
    storageTempMax: 80, // 8.0°C
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successProductId, setSuccessProductId] = useState<number | null>(null);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    
    // Clear error for this field when user types
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: '' }));
    }

    // Special handling for temperature (convert from display value)
    if (name === 'storageTempMin' || name === 'storageTempMax') {
      const numValue = parseFloat(value) * 10; // Convert to storage format
      setFormData(prev => ({ ...prev, [name]: numValue }));
    } else {
      setFormData(prev => ({ ...prev, [name]: value }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    // Validate form
    const validation = validateProduct(formData);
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
      const result = await pharmaProductService.registerProduct(
        selectedAccount,
        formData
      );

      console.log('Product registered successfully:', result);
      setSuccessProductId(result.productId);

      // Reset form
      setFormData({
        genericName: '',
        brandName: '',
        dosageForm: '',
        strength: '',
        ndcCode: '',
        storageTempMin: 20,
        storageTempMax: 80,
      });
      setErrors({});

    } catch (error) {
      console.error('Error registering product:', error);
      setSubmitError(error instanceof Error ? error.message : 'Failed to register product');
    } finally {
      setIsSubmitting(false);
    }
  };

  console.log(submitError)
  const handleCreateBatch = () => {
    if (successProductId !== null) {
      navigate('/manufacturer/create-batch', { state: { productId: successProductId } });
    }
  };

  const handleViewProducts = () => {
    navigate('/manufacturer/dashboard');
  };

  // Success screen
  if (successProductId !== null) {
    return (
      <div className="register-product-page">
        <div className="register-product-container">
          <div className="success-section">
            <div className="success-icon">
              <svg viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2"/>
                <path d="M8 12l3 3 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            <h1>Product Registered Successfully!</h1>
            <p className="success-message">
              Your product has been recorded on the blockchain.
            </p>
            
            <div className="product-id-display">
              <span className="label">Product ID</span>
              <span className="product-id">#{successProductId}</span>
            </div>

            <div className="success-actions">
              <button 
                onClick={handleCreateBatch}
                className="btn-primary"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/>
                </svg>
                Create Batch for This Product
              </button>
              <button 
                onClick={handleViewProducts}
                className="btn-outline"
              >
                View All Products
              </button>
              <button 
                onClick={() => setSuccessProductId(null)}
                className="btn-text"
              >
                Register Another Product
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
          <h1>Register New Product</h1>
          <p className="page-subtitle">Add a new pharmaceutical product to the blockchain</p>
        </div>

        {/* Organization Info */}
        <div className="org-badge">
          <span className="org-icon">🏭</span>
          <span className="org-name">{organization?.name}, </span>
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
            <h2 className="section-title">Product Information</h2>
            
            <div className="form-row">
              <div className="form-group">
                <label htmlFor="genericName">
                  Generic Name <span className="required">*</span>
                </label>
                <input
                  type="text"
                  id="genericName"
                  name="genericName"
                  value={formData.genericName}
                  onChange={handleInputChange}
                  placeholder="e.g., Aspirin"
                  className={errors.genericName ? 'error' : ''}
                  disabled={isSubmitting}
                />
                {errors.genericName && (
                  <span className="error-message">{errors.genericName}</span>
                )}
              </div>

              <div className="form-group">
                <label htmlFor="brandName">
                  Brand Name <span className="required">*</span>
                </label>
                <input
                  type="text"
                  id="brandName"
                  name="brandName"
                  value={formData.brandName}
                  onChange={handleInputChange}
                  placeholder="e.g., Bayer Aspirin"
                  className={errors.brandName ? 'error' : ''}
                  disabled={isSubmitting}
                />
                {errors.brandName && (
                  <span className="error-message">{errors.brandName}</span>
                )}
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label htmlFor="dosageForm">
                  Dosage Form <span className="required">*</span>
                </label>
                <select
                  id="dosageForm"
                  name="dosageForm"
                  value={formData.dosageForm}
                  onChange={handleInputChange}
                  className={errors.dosageForm ? 'error' : ''}
                  disabled={isSubmitting}
                >
                  <option value="">-- Select dosage form --</option>
                  {DOSAGE_FORMS.map(form => (
                    <option key={form} value={form}>{form}</option>
                  ))}
                </select>
                {errors.dosageForm && (
                  <span className="error-message">{errors.dosageForm}</span>
                )}
              </div>

              <div className="form-group">
                <label htmlFor="strength">
                  Strength <span className="required">*</span>
                </label>
                <input
                  type="text"
                  id="strength"
                  name="strength"
                  value={formData.strength}
                  onChange={handleInputChange}
                  placeholder="e.g., 500mg"
                  className={errors.strength ? 'error' : ''}
                  disabled={isSubmitting}
                />
                {errors.strength && (
                  <span className="error-message">{errors.strength}</span>
                )}
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="ndcCode">
                NDC Code <span className="required">*</span>
              </label>
              <input
                type="text"
                id="ndcCode"
                name="ndcCode"
                value={formData.ndcCode}
                onChange={handleInputChange}
                placeholder="e.g., 12345-678-90"
                className={errors.ndcCode ? 'error' : ''}
                disabled={isSubmitting}
              />
              {errors.ndcCode && (
                <span className="error-message">{errors.ndcCode}</span>
              )}
              <span className="help-text">
                National Drug Code - unique product identifier
              </span>
            </div>
          </div>

          <div className="form-section">
            <h2 className="section-title">Storage Requirements</h2>
            
            <div className="storage-info-banner">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/>
              </svg>
              <span>Temperature ranges will be used for cold chain monitoring during transport</span>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label htmlFor="storageTempMin">
                  Minimum Temperature (°C) <span className="required">*</span>
                </label>
                <input
                  type="number"
                  id="storageTempMin"
                  name="storageTempMin"
                  value={formData.storageTempMin / 10}
                  onChange={handleInputChange}
                  step="0.1"
                  placeholder="e.g., 2.0"
                  className={errors.storageTempMin ? 'error' : ''}
                  disabled={isSubmitting}
                />
                {errors.storageTempMin && (
                  <span className="error-message">{errors.storageTempMin}</span>
                )}
              </div>

              <div className="form-group">
                <label htmlFor="storageTempMax">
                  Maximum Temperature (°C) <span className="required">*</span>
                </label>
                <input
                  type="number"
                  id="storageTempMax"
                  name="storageTempMax"
                  value={formData.storageTempMax / 10}
                  onChange={handleInputChange}
                  step="0.1"
                  placeholder="e.g., 8.0"
                  className={errors.storageTempMax ? 'error' : ''}
                  disabled={isSubmitting}
                />
                {errors.storageTempMax && (
                  <span className="error-message">{errors.storageTempMax}</span>
                )}
              </div>
            </div>

            <div className="temp-range-display">
              <div className="temp-range-bar">
                <div className="temp-marker min">
                  <span className="temp-value">{(formData.storageTempMin / 10).toFixed(1)}°C</span>
                  <span className="temp-label">Min</span>
                </div>
                <div className="temp-range-fill"></div>
                <div className="temp-marker max">
                  <span className="temp-value">{(formData.storageTempMax / 10).toFixed(1)}°C</span>
                  <span className="temp-label">Max</span>
                </div>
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
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <span className="spinner"></span>
                  Registering Product...
                </>
              ) : (
                <>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>
                  </svg>
                  Register Product
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default RegisterProduct;