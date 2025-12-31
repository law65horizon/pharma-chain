// ============================================
// src/components/distributor/AcceptTransfer.tsx
// Accept custody transfer component for distributors
// ============================================

import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Container,
  Typography,
  Card,
  CardContent,
  Button,
  Stack,
  Alert,
  CircularProgress,
  Divider,
  Chip,
  TextField,
  FormControlLabel,
  Checkbox,
  Grid,
  Paper,
} from '@mui/material';
import {
  CheckCircle,
  Cancel,
  LocalShipping,
  Inventory,
  Warning,
} from '@mui/icons-material';
import { useAuth } from '../../contexts/AuthContext';
import custodyTransferService from '../../services/custodyTransfer';
import pharmaProductService from '../../services/pharmaProduct';
import permissionsService from '../../services/permissions';
import { CustodyTransfer, Batch, Organization } from '../../types';

const AcceptTransfer: React.FC = () => {
  const { transferId } = useParams<{ transferId: string }>();
  const navigate = useNavigate();
  const { selectedAccount,  } = useAuth();

  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [transfer, setTransfer] = useState<CustodyTransfer | null>(null);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [fromOrg, setFromOrg] = useState<Organization | null>(null);

  // Inspection checklist
  const [packagingIntact, setPackagingIntact] = useState(false);
  const [sealsUnbroken, setSealsUnbroken] = useState(false);
  const [tempIndicatorOk, setTempIndicatorOk] = useState(false);
  const [quantityMatches, setQuantityMatches] = useState(false);
  const [notes, setNotes] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');

  useEffect(() => {
    loadTransferDetails();
  }, [transferId]);

  const loadTransferDetails = async () => {
    if (!transferId) return;

    try {
      setLoading(true);
      setError(null);

      const transferData = await custodyTransferService.getTransfer(Number(transferId));
      if (!transferData) {
        setError('Transfer not found');
        return;
      }

      const batchData = await pharmaProductService.getBatch(transferData.batchId);
      const fromOrgData = await permissionsService.getOrganization(transferData.fromOrgId);

      setTransfer(transferData);
      setBatch(batchData);
      setFromOrg(fromOrgData);
    } catch (err) {
      console.error('Error loading transfer:', err);
      setError(err instanceof Error ? err.message : 'Failed to load transfer details');
    } finally {
      setLoading(false);
    }
  };

  const handleAccept = async () => {
    if (!selectedAccount || !transfer) return;

    // Validate inspection checklist
    if (!packagingIntact || !sealsUnbroken || !tempIndicatorOk || !quantityMatches) {
      setError('Please complete all inspection checklist items before accepting');
      return;
    }

    try {
      setProcessing(true);
      setError(null);

      await custodyTransferService.acceptTransfer(
        selectedAccount,
        transfer.transferId
      );

      setSuccess('Transfer accepted successfully! You are now the custodian.');
      setTimeout(() => {
        navigate('/distributor/dashboard');
      }, 2000);
    } catch (err) {
      console.error('Error accepting transfer:', err);
      setError(err instanceof Error ? err.message : 'Failed to accept transfer');
    } finally {
      setProcessing(false);
    }
  };

  const handleReject = async () => {
    if (!selectedAccount || !transfer || !fromOrg) return;

    if (!rejectionReason.trim()) {
      setError('Please provide a reason for rejection');
      return;
    }

    try {
      setProcessing(true);
      setError(null);

      await custodyTransferService.rejectTransfer(
        selectedAccount,
        transfer.transferId,
        fromOrg.accountId,
        rejectionReason
      );

      setSuccess('Transfer rejected. Custody remains with sender.');
      setTimeout(() => {
        navigate('/distributor/dashboard');
      }, 2000);
    } catch (err) {
      console.error('Error rejecting transfer:', err);
      setError(err instanceof Error ? err.message : 'Failed to reject transfer');
    } finally {
      setProcessing(false);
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

  if (!transfer || !batch) {
    return (
      <Container maxWidth="md" sx={{ mt: 4 }}>
        <Alert severity="error">Transfer or batch not found</Alert>
        <Button onClick={() => navigate('/distributor/dashboard')} sx={{ mt: 2 }}>
          Back to Dashboard
        </Button>
      </Container>
    );
  }

  const allChecksPassed = packagingIntact && sealsUnbroken && tempIndicatorOk && quantityMatches;

  return (
    <Container maxWidth="md" sx={{ mt: 4, mb: 4 }}>
      <Typography variant="h4" gutterBottom>
        Accept Custody Transfer
      </Typography>
      <Typography variant="body2" color="text.secondary" gutterBottom>
        Review and inspect the shipment before accepting custody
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

      {/* Transfer Information */}
      <Card sx={{ mt: 3 }}>
        <CardContent>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
            <LocalShipping color="primary" />
            <Typography variant="h6">Transfer Details</Typography>
          </Stack>

          <Grid container spacing={2}>
            <Grid size={{xs: 6}}>
              <Typography variant="body2" color="text.secondary">
                Transfer ID
              </Typography>
              <Typography variant="body1" fontWeight={500}>
                #{transfer.transferId}
              </Typography>
            </Grid>
            <Grid size={{xs: 6}}>
              <Typography variant="body2" color="text.secondary">
                From Organization
              </Typography>
              <Typography variant="body1" fontWeight={500}>
                {fromOrg?.name || 'Unknown'}
              </Typography>
            </Grid>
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
                Quantity
              </Typography>
              <Typography variant="body1" fontWeight={500}>
                {batch.quantity} units
              </Typography>
            </Grid>
            <Grid size={{xs: 12}}>
              <Typography variant="body2" color="text.secondary">
                Transfer Notes
              </Typography>
              <Typography variant="body1">
                {transfer.notes || 'No notes provided'}
              </Typography>
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      {/* Batch Information */}
      <Card sx={{ mt: 3 }}>
        <CardContent>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
            <Inventory color="primary" />
            <Typography variant="h6">Batch Information</Typography>
          </Stack>

          <Grid container spacing={2}>
            <Grid size={{xs: 6}}>
              <Typography variant="body2" color="text.secondary">
                Manufacturing Date
              </Typography>
              <Typography variant="body1">
                {new Date(batch.manufacturingDate).toLocaleDateString()}
              </Typography>
            </Grid>
            <Grid size={{xs: 6}}>
              <Typography variant="body2" color="text.secondary">
                Expiration Date
              </Typography>
              <Typography variant="body1">
                {new Date(batch.expirationDate).toLocaleDateString()}
              </Typography>
            </Grid>
            <Grid size={{xs: 12}}>
              <Typography variant="body2" color="text.secondary">
                Manufacturing Facility
              </Typography>
              <Typography variant="body1">
                {batch.manufacturingFacility}
              </Typography>
            </Grid>
            <Grid size={{xs: 12}}>
              <Typography variant="body2" color="text.secondary">
                Current Status
              </Typography>
              <Chip 
                label={batch.status} 
                color={batch.status === 'InTransit' ? 'warning' : 'default'}
                size="small"
              />
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      {/* Inspection Checklist */}
      <Card sx={{ mt: 3 }}>
        <CardContent>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
            <Warning color="warning" />
            <Typography variant="h6">Physical Inspection Checklist</Typography>
          </Stack>

          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Please verify all items before accepting custody:
          </Typography>

          <Stack spacing={2}>
            <FormControlLabel
              control={
                <Checkbox
                  checked={packagingIntact}
                  onChange={(e) => setPackagingIntact(e.target.checked)}
                />
              }
              label="Packaging is intact and undamaged"
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={sealsUnbroken}
                  onChange={(e) => setSealsUnbroken(e.target.checked)}
                />
              }
              label="Security seals are unbroken"
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={tempIndicatorOk}
                  onChange={(e) => setTempIndicatorOk(e.target.checked)}
                />
              }
              label="Temperature indicator shows acceptable range"
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={quantityMatches}
                  onChange={(e) => setQuantityMatches(e.target.checked)}
                />
              }
              label={`Quantity matches expected (${batch.quantity} units)`}
            />
          </Stack>

          <Divider sx={{ my: 3 }} />

          <TextField
            label="Inspection Notes (Optional)"
            multiline
            rows={3}
            fullWidth
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Any observations or comments about the shipment condition..."
          />
        </CardContent>
      </Card>

      {/* Rejection Reason (shown if any check fails) */}
      {!allChecksPassed && (
        <Card sx={{ mt: 3, borderColor: "error.light", borderWidth: 2 }}>
          <CardContent>
            <Typography variant="h6" gutterBottom>
              Rejection Reason
            </Typography>
            <Typography variant="body2" sx={{ mb: 2 }}>
              If you need to reject this transfer due to inspection failures, please provide a detailed reason:
            </Typography>
            <TextField
              label="Rejection Reason *"
              multiline
              rows={4}
              fullWidth
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="e.g., Packaging damaged, temperature breach detected, quantity mismatch..."
              required
            />
          </CardContent>
        </Card>
      )}

      {/* Action Buttons */}
      <Paper elevation={3} sx={{ p: 3, mt: 3 }}>
        <Stack direction="row" spacing={2} justifyContent="flex-end">
          <Button
            variant="outlined"
            onClick={() => navigate('/distributor/dashboard')}
            disabled={processing}
          >
            Cancel
          </Button>
          
          {!allChecksPassed ? (
            <Button
              variant="contained"
              color="error"
              startIcon={<Cancel />}
              onClick={handleReject}
              disabled={processing || !rejectionReason.trim()}
            >
              {processing ? 'Rejecting...' : 'Reject Transfer'}
            </Button>
          ) : (
            <Button
              variant="contained"
              color="success"
              startIcon={<CheckCircle />}
              onClick={handleAccept}
              disabled={processing}
            >
              {processing ? 'Accepting...' : 'Accept Transfer'}
            </Button>
          )}
        </Stack>
      </Paper>
    </Container>
  );
};

export default AcceptTransfer;