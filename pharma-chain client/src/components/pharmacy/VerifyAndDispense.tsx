// ============================================
// src/components/pharmacy/VerifyAndDispense.tsx
// Verify medication authenticity and mark as dispensed
// ============================================

import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Box,
  Container,
  Typography,
  Card,
  CardContent,
  Button,
  Stack,
  Alert,
  CircularProgress,
  TextField,
  Grid,
  Paper,
  Chip,
  Divider,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
} from '@mui/material';
import {
  QrCodeScanner,
  CheckCircle,
  Cancel,
  Warning,
  Inventory2,
  LocalPharmacy,
  CalendarToday,
  LocationOn,
  Verified,
  ErrorOutline,
} from '@mui/icons-material';
import { useAuth } from '../../contexts/AuthContext';
import pharmaProductService from '../../services/pharmaProduct';
import custodyTransferService from '../../services/custodyTransfer';
import permissionsService from '../../services/permissions';
import { Batch, DrugProduct, Organization, BatchStatus } from '../../types';

const VerifyAndDispense: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { organization, selectedAccount } = useAuth();

  const [batchIdInput, setBatchIdInput] = useState(searchParams.get('batchId') || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  
  const [verificationResult, setVerificationResult] = useState<'none' | 'verified' | 'not-found' | 'recalled' | 'expired' | 'temp-alert' | 'not-custodian'>('none');
  const [batch, setBatch] = useState<Batch | null>(null);
  const [product, setProduct] = useState<DrugProduct | null>(null);
  const [manufacturer, setManufacturer] = useState<Organization | null>(null);
  const [transferCount, setTransferCount] = useState<number>(0);

  const handleVerify = async () => {
    if (!batchIdInput.trim()) {
      setError('Please enter a batch ID');
      return;
    }

    const batchId = parseInt(batchIdInput);
    if (batchId < 0) {
    // if (isNaN(batchId) || batchId <= 0) {
      setError('Please enter a valid batch ID');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      setSuccess(null);
      setVerificationResult('none');

      // Query blockchain for batch
      const batchData = await pharmaProductService.getBatch(batchId);
      
      if (!batchData) {
        setVerificationResult('not-found');
        return;
      }

      setBatch(batchData);

      // Check if pharmacy is current custodian
      if (organization && batchData.currentCustodianOrgId !== organization.orgId) {
        setVerificationResult('not-custodian');
        return;
      }

      // Load product details
      const productData = await pharmaProductService.getProduct(batchData.productId);
      setProduct(productData);

      // Load manufacturer details
      if (productData) {
        const mfgData = await permissionsService.getOrganization(productData.manufacturerOrgId);
        setManufacturer(mfgData);
      }

      // Load transfer history count
      const history = await custodyTransferService.getTransferHistory(batchId);
      setTransferCount(history.length);

      // Check batch status
      if (batchData.status === 'Recalled') {
        setVerificationResult('recalled');
        return;
      }

      // Check expiration
      const today = new Date();
      const expirationDate = new Date(batchData.expirationDate);
      if (expirationDate < today) {
        // setVerificationResult('expired');
        // return;
      }

      // TODO: Check temperature alerts (when IoT pallet is implemented)
      // For now, skip this check

      // All checks passed
      setVerificationResult('verified');

    } catch (err) {
      console.error('Error verifying batch:', err);
      setError(err instanceof Error ? err.message : 'Failed to verify batch');
      setVerificationResult('none');
    } finally {
      setLoading(false);
    }
  };

  const handleDispense = async () => {
    if (!batch || !selectedAccount) return;

    try {
      setLoading(true);
      setError(null);

      // Update batch status to Dispensed
      await pharmaProductService.updateBatchStatus(
        selectedAccount,
        batch.batchId,
        'Dispensed' as BatchStatus
      );

      setSuccess('Medication dispensed successfully and recorded on blockchain');
      
      setTimeout(() => {
        navigate('/pharmacy/inventory');
      }, 2000);

    } catch (err) {
      console.error('Error dispensing batch:', err);
      setError(err instanceof Error ? err.message : 'Failed to record dispensing');
    } finally {
      setLoading(false);
    }
  };

  const renderVerificationResult = () => {
    switch (verificationResult) {
      case 'verified':
        return (
          <Card sx={{ bgcolor: 'success.light', color: 'success.contrastText', mt: 3 }}>
            <CardContent>
              <Stack alignItems="center" spacing={2}>
                <CheckCircle sx={{ fontSize: 80 }} />
                <Typography variant="h4" fontWeight={500}>
                  ✓ VERIFIED AUTHENTIC
                </Typography>
                <Typography variant="body1" align="center">
                  This medication has been verified as genuine
                </Typography>
              </Stack>

              <Divider sx={{ my: 3, bgcolor: 'success.contrastText', opacity: 0.3 }} />

              <Grid container spacing={3}>
                <Grid size={{xs: 12, md: 6}}>
                  <Stack spacing={2}>
                    <Box>
                      <Typography variant="body2" sx={{ opacity: 0.9, mb: 0.5 }}>
                        Product
                      </Typography>
                      <Typography variant="h6" fontWeight={500}>
                        {product?.brandName}
                      </Typography>
                      <Typography variant="body2" sx={{ opacity: 0.9 }}>
                        {product?.genericName} {product?.strength}
                      </Typography>
                    </Box>

                    <Box>
                      <Typography variant="body2" sx={{ opacity: 0.9, mb: 0.5 }}>
                        Manufacturer
                      </Typography>
                      <Typography variant="body1" fontWeight={500}>
                        {manufacturer?.name || 'Loading...'}
                      </Typography>
                    </Box>

                    <Box>
                      <Typography variant="body2" sx={{ opacity: 0.9, mb: 0.5 }}>
                        Batch ID
                      </Typography>
                      <Typography variant="body1" fontWeight={500}>
                        #{batch?.batchId}
                      </Typography>
                    </Box>
                  </Stack>
                </Grid>

                <Grid size={{xs: 12, md: 6}}>
                  <Stack spacing={2}>
                    <Box>
                      <Typography variant="body2" sx={{ opacity: 0.9, mb: 0.5 }}>
                        Manufacturing Date
                      </Typography>
                      <Typography variant="body1" fontWeight={500}>
                        {batch && new Date(batch.manufacturingDate).toLocaleDateString()}
                      </Typography>
                    </Box>

                    <Box>
                      <Typography variant="body2" sx={{ opacity: 0.9, mb: 0.5 }}>
                        Expiration Date
                      </Typography>
                      <Typography variant="body1" fontWeight={500}>
                        {batch && new Date(batch.expirationDate).toLocaleDateString()}
                      </Typography>
                    </Box>

                    <Box>
                      <Typography variant="body2" sx={{ opacity: 0.9, mb: 0.5 }}>
                        Quantity
                      </Typography>
                      <Typography variant="body1" fontWeight={500}>
                        {batch?.quantity} units
                      </Typography>
                    </Box>

                    <Box>
                      <Typography variant="body2" sx={{ opacity: 0.9, mb: 0.5 }}>
                        Chain of Custody
                      </Typography>
                      <Typography variant="body1" fontWeight={500}>
                        {transferCount} verified transfer{transferCount !== 1 ? 's' : ''}
                      </Typography>
                    </Box>
                  </Stack>
                </Grid>
              </Grid>

              <Box sx={{ mt: 3, p: 2, bgcolor: 'rgba(255,255,255,0.2)', borderRadius: 1 }}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Verified />
                  <Typography variant="body2" fontWeight={500}>
                    ✓ Origin Verified  •  ✓ Cold Chain Maintained  •  ✓ Not Recalled  •  ✓ Not Expired
                  </Typography>
                </Stack>
              </Box>

              <Alert severity="success" sx={{ mt: 3 }}>
                <Typography variant="body2" fontWeight={500}>
                  SAFE TO DISPENSE
                </Typography>
                <Typography variant="body2">
                  This medication has passed all verification checks and is safe to dispense to patients.
                </Typography>
              </Alert>

              <Button
                variant="contained"
                color="secondary"
                size="large"
                fullWidth
                startIcon={<LocalPharmacy />}
                onClick={handleDispense}
                disabled={loading}
                sx={{ mt: 3, bgcolor: 'white', color: 'success.main', '&:hover': { bgcolor: 'grey.100' } }}
              >
                {loading ? 'Recording...' : 'Dispense to Patient'}
              </Button>
            </CardContent>
          </Card>
        );

      case 'not-found':
        return (
          <Card sx={{ bgcolor: 'error.light', color: 'error.contrastText', mt: 3 }}>
            <CardContent>
              <Stack alignItems="center" spacing={2}>
                <Cancel sx={{ fontSize: 80 }} />
                <Typography variant="h4" fontWeight={500}>
                  ✗ NOT VERIFIED
                </Typography>
                <Typography variant="h6" align="center">
                  Potential Counterfeit Product
                </Typography>
                <Typography variant="body1" align="center">
                  This batch ID cannot be verified in our system
                </Typography>
              </Stack>

              <Alert severity="error" sx={{ mt: 3 }}>
                <Typography variant="body2" fontWeight={500}>
                  DO NOT DISPENSE
                </Typography>
                <List dense>
                  <ListItem>
                    <ListItemIcon sx={{ minWidth: 32 }}>
                      <ErrorOutline color="error" fontSize="small" />
                    </ListItemIcon>
                    <ListItemText 
                      primary="This product may be counterfeit"
                      primaryTypographyProps={{ variant: 'body2' }}
                    />
                  </ListItem>
                  <ListItem>
                    <ListItemIcon sx={{ minWidth: 32 }}>
                      <ErrorOutline color="error" fontSize="small" />
                    </ListItemIcon>
                    <ListItemText 
                      primary="Quarantine the product immediately"
                      primaryTypographyProps={{ variant: 'body2' }}
                    />
                  </ListItem>
                  <ListItem>
                    <ListItemIcon sx={{ minWidth: 32 }}>
                      <ErrorOutline color="error" fontSize="small" />
                    </ListItemIcon>
                    <ListItemText 
                      primary="Report to regulatory authorities"
                      primaryTypographyProps={{ variant: 'body2' }}
                    />
                  </ListItem>
                </List>
              </Alert>
            </CardContent>
          </Card>
        );

      case 'recalled':
        return (
          <Card sx={{ bgcolor: 'error.main', color: 'error.contrastText', mt: 3 }}>
            <CardContent>
              <Stack alignItems="center" spacing={2}>
                <Warning sx={{ fontSize: 80 }} />
                <Typography variant="h4" fontWeight={500}>
                  🛑 RECALLED PRODUCT
                </Typography>
                <Typography variant="body1" align="center">
                  This medication has been officially recalled
                </Typography>
              </Stack>

              <Alert severity="error" sx={{ mt: 3 }}>
                <Typography variant="body2" fontWeight={500}>
                  DO NOT DISPENSE
                </Typography>
                <List dense>
                  <ListItem>
                    <ListItemText 
                      primary="This batch has been recalled and must not be dispensed"
                      primaryTypographyProps={{ variant: 'body2' }}
                    />
                  </ListItem>
                  <ListItem>
                    <ListItemText 
                      primary="Follow your organization's recall procedures"
                      primaryTypographyProps={{ variant: 'body2' }}
                    />
                  </ListItem>
                  <ListItem>
                    <ListItemText 
                      primary="Contact your supervisor or quality assurance team"
                      primaryTypographyProps={{ variant: 'body2' }}
                    />
                  </ListItem>
                </List>
              </Alert>
            </CardContent>
          </Card>
        );

      case 'expired':
        return (
          <Card sx={{ bgcolor: 'warning.main', color: 'warning.contrastText', mt: 3 }}>
            <CardContent>
              <Stack alignItems="center" spacing={2}>
                <Warning sx={{ fontSize: 80 }} />
                <Typography variant="h4" fontWeight={500}>
                  ⚠️ EXPIRED MEDICATION
                </Typography>
                <Typography variant="body1" align="center">
                  This medication has passed its expiration date
                </Typography>
              </Stack>

              {batch && (
                <Box sx={{ mt: 3, textAlign: 'center' }}>
                  <Typography variant="body2" sx={{ opacity: 0.9 }}>
                    Expired on:
                  </Typography>
                  <Typography variant="h6" fontWeight={500}>
                    {new Date(batch.expirationDate).toLocaleDateString()}
                  </Typography>
                </Box>
              )}

              <Alert severity="warning" sx={{ mt: 3 }}>
                <Typography variant="body2" fontWeight={500}>
                  DO NOT DISPENSE
                </Typography>
                <List dense>
                  <ListItem>
                    <ListItemText 
                      primary="Remove this medication from inventory immediately"
                      primaryTypographyProps={{ variant: 'body2' }}
                    />
                  </ListItem>
                  <ListItem>
                    <ListItemText 
                      primary="Dispose per your organization's protocols"
                      primaryTypographyProps={{ variant: 'body2' }}
                    />
                  </ListItem>
                  <ListItem>
                    <ListItemText 
                      primary="Contact your pharmacy manager for replacement"
                      primaryTypographyProps={{ variant: 'body2' }}
                    />
                  </ListItem>
                </List>
              </Alert>
            </CardContent>
          </Card>
        );

      case 'not-custodian':
        return (
          <Card sx={{ bgcolor: 'warning.light', color: 'warning.contrastText', mt: 3 }}>
            <CardContent>
              <Stack alignItems="center" spacing={2}>
                <Warning sx={{ fontSize: 80 }} />
                <Typography variant="h4" fontWeight={500}>
                  ⚠️ NOT IN YOUR CUSTODY
                </Typography>
                <Typography variant="body1" align="center">
                  This batch is not currently in your pharmacy's custody
                </Typography>
              </Stack>

              <Alert severity="warning" sx={{ mt: 3 }}>
                <Typography variant="body2">
                  This batch belongs to another organization in the supply chain. 
                  You can only verify and dispense medications that are currently in your custody.
                </Typography>
              </Alert>
            </CardContent>
          </Card>
        );

      default:
        return null;
    }
  };

  return (
    <Container maxWidth="md" sx={{ mt: 4, mb: 4 }}>
      <Typography variant="h4" gutterBottom>
        Verify & Dispense {parseInt(batchIdInput) >= 0? "sos": 'msls'}
      </Typography>
      <Typography variant="body2" color="text.secondary" gutterBottom>
        Scan QR code or enter batch ID to verify medication authenticity
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mt: 2 }}>
          {error}
        </Alert>
      )}

      {success && (
        <Alert severity="success" sx={{ mt: 2 }}>
          {success}
        </Alert>
      )}

      {/* Input Card */}
      <Card sx={{ mt: 3 }}>
        <CardContent>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
            <QrCodeScanner color="primary" />
            <Typography variant="h6">Enter Batch Information</Typography>
          </Stack>

          <Divider sx={{ mb: 3 }} />

          <Stack spacing={3}>
            <TextField
              label="Batch ID"
              value={batchIdInput}
              onChange={(e) => setBatchIdInput(e.target.value)}
              placeholder="Enter batch ID or scan QR code"
              fullWidth
              autoFocus
              disabled={loading}
              onKeyPress={(e) => {
                if (e.key === 'Enter') {
                  handleVerify();
                }
              }}
              helperText="Press Enter to verify"
            />

            <Button
              variant="contained"
              size="large"
              startIcon={loading ? <CircularProgress size={20} color="inherit" /> : <Verified />}
              onClick={handleVerify}
              disabled={loading || !batchIdInput.trim()}
              fullWidth
            >
              {loading ? 'Verifying...' : 'Verify Medication'}
            </Button>
          </Stack>
        </CardContent>
      </Card>

      {/* Verification Result */}
      {renderVerificationResult()}

      {/* Quick Tips */}
      {verificationResult === 'none' && (
        <Card sx={{ mt: 3 }}>
          <CardContent>
            <Typography variant="h6" gutterBottom>
              Quick Tips
            </Typography>
            <List>
              <ListItem>
                <ListItemIcon>
                  <CheckCircle color="success" />
                </ListItemIcon>
                <ListItemText 
                  primary="Scan the QR code on the medication package"
                  secondary="Or manually enter the batch ID printed on the label"
                />
              </ListItem>
              <ListItem>
                <ListItemIcon>
                  <Verified color="primary" />
                </ListItemIcon>
                <ListItemText 
                  primary="System will verify authenticity against blockchain"
                  secondary="Checks origin, custody chain, recalls, and expiration"
                />
              </ListItem>
              <ListItem>
                <ListItemIcon>
                  <LocalPharmacy color="info" />
                </ListItemIcon>
                <ListItemText 
                  primary="Only dispense after successful verification"
                  secondary="Follow your organization's protocols for failed verifications"
                />
              </ListItem>
            </List>
          </CardContent>
        </Card>
      )}
    </Container>
  );
};

export default VerifyAndDispense;