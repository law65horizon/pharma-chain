// src/components/manufacturer/BatchDetails.tsx

import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useBlockchain } from '../../contexts/BlockChainContext';
import pharmaProductService from '../../services/pharmaProduct';
import custodyTransferService from '../../services/custodyTransfer';
import { Batch, DrugProduct, CustodyTransfer } from '../../types';
import { formatBatchId, formatQuantity, formatBlockNumber, formatTemperature, getStatusColor, getStatusIcon } from '../../utils/formatters';
import QRCode from 'qrcode';
import './BatchDetails.css';

const BatchDetails: React.FC = () => {
  const navigate = useNavigate();
  const { batchId } = useParams<{ batchId: string }>();
  const { organization } = useAuth();
  const { currentBlock } = useBlockchain();

  const [batch, setBatch] = useState<Batch | null>(null);
  const [product, setProduct] = useState<DrugProduct | null>(null);
  const [transferHistory, setTransferHistory] = useState<CustodyTransfer[]>([]);
  const [qrCodeUrl, setQrCodeUrl] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showQRModal, setShowQRModal] = useState(false);

  useEffect(() => {
    if (batchId) {
      loadBatchDetails();
    }
  }, [batchId]);

  const loadBatchDetails = async () => {
    if (!batchId) return;

    setLoading(true);
    setError(null);

    try {
      const batchIdNum = parseInt(batchId);

      // Load batch
      const batchData = await pharmaProductService.getBatch(batchIdNum);
      if (!batchData) {
        setError('Batch not found');
        setLoading(false);
        return;
      }
      setBatch(batchData);

      // Load product
      const productData = await pharmaProductService.getProduct(batchData.productId);
      setProduct(productData);

      // // Load transfer history
      const transfers = await custodyTransferService.getTransferHistory(batchIdNum);
      setTransferHistory(transfers);

      // // Generate QR code
      const verificationUrl = `${window.location.origin}/verify/${batchIdNum}`;
      const qrDataUrl = await QRCode.toDataURL(verificationUrl, {
        width: 300,
        margin: 2,
        color: {
          dark: '#1a1a1a',
          light: '#ffffff',
        },
      });
      setQrCodeUrl(qrDataUrl);

    } catch (err) {
      console.error('Error loading batch details:', err);
      setError(err instanceof Error ? err.message : 'Failed to load batch details');
    } finally {
      setLoading(false);
    }
  };

  const handleInitiateTransfer = () => {
    navigate(`/manufacturer/batch/${batchId}/transfer`);
  };

  const downloadQRCode = () => {
    if (!qrCodeUrl || !batch) return;

    const link = document.createElement('a');
    link.download = `batch-${formatBatchId(batch.batchId)}-qr.png`;
    link.href = qrCodeUrl;
    link.click();
  };

  const printQRCode = () => {
    if (!qrCodeUrl || !batch) return;

    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Batch ${formatBatchId(batch.batchId)} QR Code</title>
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
            h1 {
              margin-bottom: 20px;
              font-size: 24px;
            }
            img {
              border: 2px solid #000;
              padding: 20px;
            }
            p {
              margin-top: 10px;
              font-size: 14px;
            }
            @media print {
              body {
                margin: 0;
              }
            }
          </style>
        </head>
        <body>
          <h1>Batch ${formatBatchId(batch.batchId)}</h1>
          <img src="${qrCodeUrl}" alt="QR Code" />
          <p>Scan to verify authenticity</p>
          <p>${product?.brandName || 'Product'} - ${product?.genericName || ''}</p>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.print();
  };

  const canInitiateTransfer = () => {
    if (!batch || !organization) return false;
    return (
      batch.currentCustodianOrgId === organization.orgId &&
      (batch.status === 'Active' || batch.status === 'InTransit')
    );
  };

  const getPendingTransfer = () => {
    return transferHistory.find(t => t.status === 'Pending');
  };

  if (loading) {
    return (
      <div className="batch-details-loading">
        <div className="loading-content">
          <div className="spinner-large"></div>
          <p>Loading batch details...</p>
        </div>
      </div>
    );
  }

  if (error || !batch) {
    return (
      <div className="batch-details-error">
        <div className="error-content">
          <svg width="64" height="64" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
          </svg>
          <h2>{error || 'Batch not found'}</h2>
          <p>The batch you're looking for doesn't exist or couldn't be loaded, {batchId}</p>
          <button onClick={() => navigate('/manufacturer/dashboard')} className="btn-primary">
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const pendingTransfer = getPendingTransfer();

  return (
    <div className="batch-details-page">
      {/* Header */}
      <header className="details-header">
        <div className="header-content">
          <button onClick={() => navigate('/manufacturer/dashboard')} className="back-button">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/>
            </svg>
            Back to Dashboard
          </button>
          <div className="header-title-section">
            <div className="title-row">
              <h1>Batch {formatBatchId(batch.batchId)}</h1>
              <span className={`status-badge large ${getStatusColor(batch.status)}`}>
                {getStatusIcon(batch.status)} {batch.status}
              </span>
            </div>
            {product && (
              <p className="product-name">{product.brandName} ({product.genericName})</p>
            )}
          </div>
        </div>
      </header>

      <div className="details-container">
        {/* Pending Transfer Alert */}
        {pendingTransfer && (
          <div className="alert alert-warning">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
              <path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/>
            </svg>
            <div>
              <strong>Transfer In Progress</strong>
              <p>This batch is currently being transferred. Awaiting acceptance from recipient.</p>
            </div>
          </div>
        )}

        <div className="details-grid">
          {/* Left Column */}
          <div className="left-column">
            {/* Batch Information Card */}
            <div className="info-card">
              <div className="card-header">
                <h2>Batch Information</h2>
                {canInitiateTransfer() && !pendingTransfer && (
                  <button onClick={handleInitiateTransfer} className="btn-primary-small">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M18 18.5c.83 0 1.5-.67 1.5-1.5s-.67-1.5-1.5-1.5-1.5.67-1.5 1.5.67 1.5 1.5 1.5zm1.5-9H17V12h4.46L19.5 9.5zM6 18.5c.83 0 1.5-.67 1.5-1.5s-.67-1.5-1.5-1.5-1.5.67-1.5 1.5.67 1.5 1.5 1.5zM20 8l3 4v5h-2c0 1.66-1.34 3-3 3s-3-1.34-3-3H9c0 1.66-1.34 3-3 3s-3-1.34-3-3H1V6c0-1.11.89-2 2-2h14v4h3z"/>
                    </svg>
                    Initiate Transfer
                  </button>
                )}
              </div>
              <div className="info-grid">
                <div className="info-item">
                  <span className="label">Batch ID</span>
                  <span className="value monospace">{formatBatchId(batch.batchId)}</span>
                </div>
                <div className="info-item">
                  <span className="label">Quantity</span>
                  <span className="value">{formatQuantity(batch.quantity)} units</span>
                </div>
                <div className="info-item">
                  <span className="label">Manufacturing Block</span>
                  <span className="value">#{batch.manufacturingDate}</span>
                </div>
                <div className="info-item">
                  <span className="label">Expiration Block</span>
                  <span className="value">#{batch.expirationDate}</span>
                </div>
                <div className="info-item">
                  <span className="label">Manufacturing Facility</span>
                  <span className="value">{batch.manufacturingFacility}</span>
                </div>
                <div className="info-item">
                  <span className="label">Created Block</span>
                  <span className="value">
                    #{batch.createdAt} ({formatBlockNumber(batch.createdAt, currentBlock)})
                  </span>
                </div>
                <div className="info-item">
                  <span className="label">Current Custodian</span>
                  <span className="value">
                    {batch.currentCustodianOrgId === organization?.orgId 
                      ? `You (${organization.name})` 
                      : `Organization #${batch.currentCustodianOrgId}`}
                  </span>
                </div>
                <div className="info-item">
                  <span className="label">Status</span>
                  <span className={`status-badge ${getStatusColor(batch.status)}`}>
                    {getStatusIcon(batch.status)} {batch.status}
                  </span>
                </div>
              </div>
            </div>

            {/* Product Information Card */}
            {product && (
              <div className="info-card">
                <div className="card-header">
                  <h2>Product Information</h2>
                </div>
                <div className="info-grid">
                  <div className="info-item">
                    <span className="label">Generic Name</span>
                    <span className="value">{product.genericName}</span>
                  </div>
                  <div className="info-item">
                    <span className="label">Brand Name</span>
                    <span className="value">{product.brandName}</span>
                  </div>
                  <div className="info-item">
                    <span className="label">Dosage Form</span>
                    <span className="value">{product.dosageForm}</span>
                  </div>
                  <div className="info-item">
                    <span className="label">Strength</span>
                    <span className="value">{product.strength}</span>
                  </div>
                  <div className="info-item">
                    <span className="label">NDC Code</span>
                    <span className="value monospace">{product.ndcCode}</span>
                  </div>
                  <div className="info-item">
                    <span className="label">Storage Temperature</span>
                    <span className="value">
                      {formatTemperature(product.storageTempMin)} to {formatTemperature(product.storageTempMax)}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Column */}
          <div className="right-column">
            {/* QR Code Card */}
            <div className="qr-card">
              <div className="card-header">
                <h2>Verification QR Code</h2>
              </div>
              <div className="qr-content">
                <div className="qr-display" onClick={() => setShowQRModal(true)}>
                  <img src={qrCodeUrl} alt="Batch QR Code" />
                  <p className="qr-help">Click to enlarge</p>
                </div>
                <div className="qr-actions">
                  <button onClick={downloadQRCode} className="btn-outline">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M19 12v7H5v-7H3v7c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2v-7h-2zm-6 .67l2.59-2.58L17 11.5l-5 5-5-5 1.41-1.41L11 12.67V3h2z"/>
                    </svg>
                    Download
                  </button>
                  <button onClick={printQRCode} className="btn-outline">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M19 8H5c-1.66 0-3 1.34-3 3v6h4v4h12v-4h4v-6c0-1.66-1.34-3-3-3zm-3 11H8v-5h8v5zm3-7c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm-1-9H6v4h12V3z"/>
                    </svg>
                    Print
                  </button>
                </div>
                <p className="qr-description">
                  Attach this QR code to the physical batch packaging. Anyone can scan it to verify authenticity.
                </p>
              </div>
            </div>

            {/* Transfer History Card */}
            <div className="history-card">
              <div className="card-header">
                <h2>Transfer History</h2>
                <span className="badge">{transferHistory.length} transfer{transferHistory.length !== 1 ? 's' : ''}</span>
              </div>
              {transferHistory.length === 0 ? (
                <div className="empty-history">
                  <svg width="48" height="48" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M13 7h-2v4H7v2h4v4h2v-4h4v-2h-4V7zm-1-5C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z"/>
                  </svg>
                  <p>No transfers yet</p>
                  <span>This batch hasn't been transferred</span>
                </div>
              ) : (
                <div className="timeline">
                  {transferHistory.map((transfer, index) => (
                    <div key={transfer.transferId} className="timeline-item">
                      <div className="timeline-marker">
                        <div className={`marker-dot ${transfer.status.toLowerCase()}`}></div>
                        {index < transferHistory.length - 1 && <div className="marker-line"></div>}
                      </div>
                      <div className="timeline-content">
                        <div style={{padding:20,}} className="transfer-header">
                          <span className={`transfer-status ${transfer.status.toLowerCase()}`}>
                            {transfer.status === 'Pending' && '⏳'}
                            {transfer.status === 'Accepted' && '✓'}
                            {transfer.status === 'Rejected' && '✗'}
                            {transfer.status}
                          </span>
                          <span style={{paddingLeft: 10}} className="transfer-time">
                            Block #{transfer.initiatedAt}
                          </span>
                        </div>
                        <div className="transfer-body">
                          <p className="transfer-route">
                            <strong>From:</strong> Org #{transfer.fromOrgId} 
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                              <path d="M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z"/>
                            </svg>
                            <strong>To:</strong> Org #{transfer.toOrgId}
                          </p>
                          {transfer.notes && (
                            <p className="transfer-notes">
                              <strong>Notes:</strong> {transfer.notes}
                            </p>
                          )}
                          {transfer.rejectionReason && (
                            <p className="transfer-rejection">
                              <strong>Rejection Reason:</strong> {transfer.rejectionReason}
                            </p>
                          )}
                          {transfer.acceptedAt && (
                            <p className="transfer-accepted">
                              <strong>Accepted:</strong> Block #{transfer.acceptedAt}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* QR Code Modal */}
      {showQRModal && (
        <div className="modal-overlay" onClick={() => setShowQRModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowQRModal(false)}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
              </svg>
            </button>
            <img src={qrCodeUrl} alt="Batch QR Code" className="modal-qr" />
            <p className="modal-text">Batch {formatBatchId(batch.batchId)}</p>
          </div>
        </div>
      )}
    </div>
  );
};

export default BatchDetails;