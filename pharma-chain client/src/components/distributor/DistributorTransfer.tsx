// ============================================
// src/components/distributor/DistributorTransfer.tsx
// Transfer batch from distributor to pharmacy
// ============================================

import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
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
  MenuItem,
  Grid,
  Paper,
  Divider,
  Chip,
  FormControlLabel,
  Checkbox,
  FormHelperText,
} from '@mui/material';
import {
  ArrowBack,
  Send,
  Inventory2,
  LocalPharmacy,
  Warning,
} from '@mui/icons-material';
import { useAuth } from '../../contexts/AuthContext';
import custodyTransferService from '../../services/custodyTransfer';
import pharmaProductService from '../../services/pharmaProduct';
import permissionsService from '../../services/permissions';
import { Batch, DrugProduct, Organization, OrganizationType } from '../../types';

const DistributorTransfer: React.FC = () => {
  const { batchId } = useParams<{ batchId: string }>();
  const navigate = useNavigate();
  const { selectedAccount, organization } = useAuth();

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [batch, setBatch] = useState<Batch | null>(null);
  const [product, setProduct] = useState<DrugProduct | null>(null);
  const [pharmacies, setPharmacies] = useState<Organization[]>([]);

  // Form state
  const [recipientOrgId, setRecipientOrgId] = useState<number>(0);
  const [shippingMethod, setShippingMethod] = useState('');
  const [expectedDelivery, setExpectedDelivery] = useState('');
  const [notes, setNotes] = useState('');
  const [conditionConfirmed, setConditionConfirmed] = useState(false);

  // Validation
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    loadTransferData();
  }, [batchId]);

  const loadTransferData = async () => {
    if (!batchId) return;

    try {
      setLoading(true);
      setError(null);

      // Load batch details
      const batchData = await pharmaProductService.getBatch(Number(batchId));
      if (!batchData) {
        setError('Batch not found');
        return;
      }

      // Verify current custodian
      if (organization && batchData.currentCustodianOrgId !== organization.orgId) {
        setError('You are not the current custodian of this batch');
        return;
      }

      // Check if batch can be transferred
      if (batchData.status !== 'Active') {
        setError(`Cannot transfer batch with status: ${batchData.status}`);
        return;
      }

      setBatch(batchData);

      // Load product details
      const productData = await pharmaProductService.getProduct(batchData.productId);
      setProduct(productData);

      // Load all pharmacies
      const pharmacyData = await permissionsService.getOrgsByType(OrganizationType.Pharmacy);
      setPharmacies(pharmacyData);

    } catch (err) {
      console.error('Error loading transfer data:', err);
      setError(err instanceof Error ? err.message : 'Failed to load data');
    } finally {
      setLoading(false);
    }
  };

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};

    if (!recipientOrgId || recipientOrgId === 0) {
      errors.recipient = 'Please select a pharmacy';
    }

    if (!shippingMethod.trim()) {
      errors.shippingMethod = 'Shipping method is required';
    }

    if (!expectedDelivery) {
      errors.expectedDelivery = 'Expected delivery date is required';
    } else {
      const deliveryDate = new Date(expectedDelivery);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      
      if (deliveryDate < today) {
        errors.expectedDelivery = 'Expected delivery date cannot be in the past';
      }
    }

    if (!conditionConfirmed) {
      errors.condition = 'Please confirm the batch condition';
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async () => {
    if (!selectedAccount || !batch || !organization) return;

    if (!validateForm()) {
      setError('Please fix the form errors before submitting');
      return;
    }

    try {
      setSubmitting(true);
      setError(null);

      const transferNotes = [
        `Shipping Method: ${shippingMethod}`,
        `Expected Delivery: ${expectedDelivery}`,
        notes ? `Notes: ${notes}` : '',
      ]
        .filter(Boolean)
        .join(' | ');

      const result = await custodyTransferService.initiateTransfer(
        selectedAccount,
        batch.batchId,
        recipientOrgId,
        transferNotes
      );

      setSuccess(
        `Transfer initiated successfully! Transfer ID: ${result.transferId}. The pharmacy will be notified.`
      );

      setTimeout(() => {
        navigate('/distributor/inventory');
      }, 2000);
    } catch (err) {
      console.error('Error initiating transfer:', err);
      setError(err instanceof Error ? err.message : 'Failed to initiate transfer');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <Container maxWidth="md" sx={{ mt: 4, textAlign: 'center' }}>
        <CircularProgress />
        <Typography sx={{ mt: 2 }}>Loading transfer details...</Typography>
      </Container>
    );
  }

  if (!batch || !product) {
    return (
      <Container maxWidth="md" sx={{ mt: 4 }}>
        <Alert severity="error">{error || 'Batch or product not found'}</Alert>
        <Button
          startIcon={<ArrowBack />}
          onClick={() => navigate('/distributor/inventory')}
          sx={{ mt: 2 }}
        >
          Back to Inventory
        </Button>
      </Container>
    );
  }

  const selectedPharmacy = pharmacies.find(p => p.orgId === recipientOrgId);

  return (
    <Container maxWidth="md" sx={{ mt: 4, mb: 4 }}>
      {/* Header */}
      <Button
        startIcon={<ArrowBack />}
        onClick={() => navigate(`/distributor/batch/${batch.batchId}`)}
        sx={{ mb: 2 }}
      >
        Back to Batch Details
      </Button>

      <Typography variant="h4" gutterBottom>
        Transfer to Pharmacy
      </Typography>
      <Typography variant="body2" color="text.secondary" gutterBottom>
        Initiate transfer of custody to a pharmacy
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

      {/* Batch Information */}
      <Card sx={{ mt: 3 }}>
        <CardContent>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
            <Inventory2 color="primary" />
            <Typography variant="h6">Batch Information</Typography>
          </Stack>

          <Divider sx={{ mb: 2 }} />

          <Grid container spacing={2}>
            <Grid size={{xs: 6}}>
              <Typography variant="body2" color="text.secondary">
                Batch ID
              </Typography>
              <Typography variant="body1" fontWeight={500}>
                #{batch.batchId}
              </Typography>
            </Grid>
            <Grid size={{xs: 6}}>
              <Typography variant="body2" color="text.secondary">
                Status
              </Typography>
              <Chip label={batch.status} color="success" size="small" />
            </Grid>
            <Grid size={{xs: 12}}>
              <Typography variant="body2" color="text.secondary">
                Product
              </Typography>
              <Typography variant="body1" fontWeight={500}>
                {product.brandName}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {product.genericName} {product.strength}
              </Typography>
            </Grid>
            <Grid size={{xs: 6}}>
              <Typography variant="body2" color="text.secondary">
                Quantity
              </Typography>
              <Typography variant="body1">{batch.quantity} units</Typography>
            </Grid>
            <Grid size={{xs: 6}}>
              <Typography variant="body2" color="text.secondary">
                Expiration Date
              </Typography>
              <Typography variant="body1">
                {new Date(batch.expirationDate).toLocaleDateString()}
              </Typography>
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      {/* Transfer Form */}
      <Card sx={{ mt: 3 }}>
        <CardContent>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
            <LocalPharmacy color="primary" />
            <Typography variant="h6">Transfer Details</Typography>
          </Stack>

          <Divider sx={{ mb: 3 }} />

          <Stack spacing={3}>
            {/* Recipient Pharmacy */}
            <TextField
              select
              label="Recipient Pharmacy *"
              value={recipientOrgId}
              onChange={(e) => setRecipientOrgId(Number(e.target.value))}
              error={!!formErrors.recipient}
              helperText={formErrors.recipient || 'Select the pharmacy to receive this batch'}
              fullWidth
            >
              <MenuItem value={0}>
                <em>Select a pharmacy</em>
              </MenuItem>
              {pharmacies.map((pharmacy) => (
                <MenuItem key={pharmacy.orgId} value={pharmacy.orgId}>
                  {pharmacy.name}
                </MenuItem>
              ))}
            </TextField>

            {pharmacies.length === 0 && (
              <Alert severity="warning">
                No pharmacies found in the system. Please contact administrator.
              </Alert>
            )}

            {/* Shipping Method */}
            <TextField
              select
              label="Shipping Method *"
              value={shippingMethod}
              onChange={(e) => setShippingMethod(e.target.value)}
              error={!!formErrors.shippingMethod}
              helperText={formErrors.shippingMethod || 'Select how the batch will be shipped'}
              fullWidth
            >
              <MenuItem value="">
                <em>Select method</em>
              </MenuItem>
              <MenuItem value="Refrigerated Truck">Refrigerated Truck</MenuItem>
              <MenuItem value="Express Courier">Express Courier</MenuItem>
              <MenuItem value="Standard Courier">Standard Courier</MenuItem>
              <MenuItem value="Internal Transfer">Internal Transfer</MenuItem>
              <MenuItem value="Direct Delivery">Direct Delivery</MenuItem>
            </TextField>

            {/* Expected Delivery */}
            <TextField
              type="date"
              label="Expected Delivery Date *"
              value={expectedDelivery}
              onChange={(e) => setExpectedDelivery(e.target.value)}
              error={!!formErrors.expectedDelivery}
              helperText={formErrors.expectedDelivery || 'When do you expect the batch to arrive?'}
              InputLabelProps={{ shrink: true }}
              fullWidth
            />

            {/* Additional Notes */}
            <TextField
              label="Additional Notes (Optional)"
              multiline
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Include any special instructions, handling requirements, or other relevant information..."
              helperText="Provide any additional information for the pharmacy"
              fullWidth
            />

            {/* Condition Confirmation */}
            <Box>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={conditionConfirmed}
                    onChange={(e) => setConditionConfirmed(e.target.checked)}
                  />
                }
                label={
                  <Box>
                    <Typography variant="body2">
                      I confirm that this batch is in good condition for transfer *
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      • Packaging is intact and properly sealed
                      <br />
                      • Temperature has been maintained within acceptable range
                      <br />
                      • No signs of damage or contamination
                      <br />• Product is within expiration date
                    </Typography>
                  </Box>
                }
              />
              {formErrors.condition && (
                <FormHelperText error>{formErrors.condition}</FormHelperText>
              )}
            </Box>
          </Stack>
        </CardContent>
      </Card>

      {/* Transfer Summary */}
      {selectedPharmacy && (
        <Card sx={{ mt: 3, bgcolor: 'primary.light', color: 'primary.contrastText' }}>
          <CardContent>
            <Typography variant="h6" gutterBottom>
              Transfer Summary
            </Typography>
            <Grid container spacing={2}>
              <Grid size={{xs: 6}}>
                <Typography variant="body2" sx={{ opacity: 0.9 }}>
                  From (You)
                </Typography>
                <Typography variant="body1" fontWeight={500}>
                  {organization?.name}
                </Typography>
              </Grid>
              <Grid size={{xs: 6}}>
                <Typography variant="body2" sx={{ opacity: 0.9 }}>
                  To
                </Typography>
                <Typography variant="body1" fontWeight={500}>
                  {selectedPharmacy.name}
                </Typography>
              </Grid>
              <Grid size={{xs: 12}}>
                <Typography variant="body2" sx={{ opacity: 0.9 }}>
                  Batch
                </Typography>
                <Typography variant="body1" fontWeight={500}>
                  #{batch.batchId} - {product.brandName} ({batch.quantity} units)
                </Typography>
              </Grid>
              {expectedDelivery && (
                <Grid size={{xs: 12}}>
                  <Typography variant="body2" sx={{ opacity: 0.9 }}>
                    Expected Delivery
                  </Typography>
                  <Typography variant="body1" fontWeight={500}>
                    {new Date(expectedDelivery).toLocaleDateString()}
                  </Typography>
                </Grid>
              )}
            </Grid>
          </CardContent>
        </Card>
      )}

      {/* Important Notice */}
      <Alert severity="warning" icon={<Warning />} sx={{ mt: 3 }}>
        <Typography variant="body2" gutterBottom>
          <strong>Important:</strong>
        </Typography>
        <Typography variant="body2" component="ul" sx={{ pl: 2, mb: 0 }}>
          <li>Once initiated, the transfer cannot be cancelled</li>
          <li>The batch status will change to "In Transit"</li>
          <li>The pharmacy will be notified and can accept or reject the transfer</li>
          <li>You will maintain custody until the pharmacy accepts the transfer</li>
          <li>Ensure proper packaging and temperature control during shipping</li>
        </Typography>
      </Alert>

      {/* Action Buttons */}
      <Paper elevation={3} sx={{ p: 3, mt: 3 }}>
        <Stack direction="row" spacing={2} justifyContent="flex-end">
          <Button
            variant="outlined"
            onClick={() => navigate(`/distributor/batch/${batch.batchId}`)}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            startIcon={<Send />}
            onClick={handleSubmit}
            disabled={submitting || !conditionConfirmed}
          >
            {submitting ? 'Initiating Transfer...' : 'Initiate Transfer'}
          </Button>
        </Stack>
      </Paper>
    </Container>
  );
};

export default DistributorTransfer;