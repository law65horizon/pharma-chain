// src/components/manufacturer/InitiateRecall.tsx
//
// pallet_recall had zero frontend surface before this. Manufacturers can
// recall their own products; regulators can recall any product. There is
// no `initiate_product_recall` extrinsic on chain - a full product recall
// is enumerated client-side and submitted in chunks of <= 50 batch IDs
// (see recallService.initiateProductRecall).

import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Box,
  Container,
  Paper,
  Typography,
  Button,
  Alert,
  CircularProgress,
  TextField,
  MenuItem,
  Checkbox,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Chip,
  Stack,
} from '@mui/material';
import { useAuth } from '../../contexts/AuthContext';
import pharmaProductService from '../../services/pharmaProduct';
import recallService from '../../services/recall';
import { Batch, DrugProduct, RecallClass } from '../../types';

const InitiateRecall: React.FC = () => {
  const { productId } = useParams<{ productId: string }>();
  const navigate = useNavigate();
  const { organization, selectedAccount } = useAuth();

  const [product, setProduct] = useState<DrugProduct | null>(null);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedBatchIds, setSelectedBatchIds] = useState<Set<number>>(new Set());
  const [recallClass, setRecallClass] = useState<RecallClass>(RecallClass.ClassII);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const pid = Number(productId);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [p, b] = await Promise.all([
          pharmaProductService.getProduct(pid),
          pharmaProductService.getBatchesByProduct(pid),
        ]);
        setProduct(p);
        // Only non-terminal batches are meaningful recall targets - a batch
        // already Recalled, Expired, or Dispensed can't be re-recalled.
        const recallable = b.filter((batch) =>
          !['Recalled', 'Expired', 'Dispensed'].includes(batch.status)
        );
        setBatches(recallable);
      } catch (err: any) {
        setError(err.message || 'Failed to load product/batches');
      } finally {
        setLoading(false);
      }
    };
    if (!Number.isNaN(pid)) load();
  }, [pid]);

  const toggleBatch = (batchId: number) => {
    setSelectedBatchIds((prev) => {
      const next = new Set(prev);
      if (next.has(batchId)) next.delete(batchId);
      else next.add(batchId);
      return next;
    });
  };

  const selectAll = () => setSelectedBatchIds(new Set(batches.map((b) => b.batchId)));
  const selectNone = () => setSelectedBatchIds(new Set());

  const handleSubmit = async () => {
    if (!selectedAccount) return;
    if (selectedBatchIds.size === 0) {
      setError('Select at least one batch to recall.');
      return;
    }
    if (!reason.trim()) {
      setError('A reason is required.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const batchIds = Array.from(selectedBatchIds);
      const results = await recallService.initiateProductRecall(
        selectedAccount,
        pid,
        batchIds,
        recallClass,
        reason.trim()
      );
      const ids = results.map((r) => r.recallId).filter((x) => x !== undefined).join(', ');
      setSuccess(
        results.length > 1
          ? `Recall submitted in ${results.length} chunks (batch limit is 50 per call). Recall IDs: ${ids}`
          : `Recall #${ids} initiated for ${batchIds.length} batch(es).`
      );
      setSelectedBatchIds(new Set());
    } catch (err: any) {
      setError(err.message || 'Failed to initiate recall');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  const isOwnProduct = organization && product && organization.orgId === product.manufacturerOrgId;
  const isRegulator = organization?.orgType === 'Regulator';

  return (
    <Container maxWidth="md" sx={{ py: 4 }}>
      <Button onClick={() => navigate(-1)} sx={{ mb: 2 }}>← Back</Button>
      <Typography variant="h4" fontWeight={700} gutterBottom>Initiate Recall</Typography>

      {product && (
        <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
          {product.brandName} ({product.genericName}) · NDC {product.ndcCode}
        </Typography>
      )}

      {!isOwnProduct && !isRegulator && (
        <Alert severity="error" sx={{ mb: 2 }}>
          Only the manufacturer of this product, or a regulator, may initiate a recall.
        </Alert>
      )}

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {success && <Alert severity="success" sx={{ mb: 2 }}>{success}</Alert>}

      <Paper sx={{ p: 3, mb: 3 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
          <Typography variant="h6">Affected Batches</Typography>
          <Stack direction="row" spacing={1}>
            <Button size="small" onClick={selectAll}>Select all ({batches.length})</Button>
            <Button size="small" onClick={selectNone}>Clear</Button>
          </Stack>
        </Stack>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox" />
                <TableCell>Batch</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Custodian Org</TableCell>
                <TableCell>Quantity</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {batches.map((b) => (
                <TableRow key={b.batchId} hover onClick={() => toggleBatch(b.batchId)} sx={{ cursor: 'pointer' }}>
                  <TableCell padding="checkbox">
                    <Checkbox checked={selectedBatchIds.has(b.batchId)} />
                  </TableCell>
                  <TableCell>#{String(b.batchId).padStart(6, '0')}</TableCell>
                  <TableCell><Chip size="small" label={b.status} /></TableCell>
                  <TableCell>Org #{b.currentCustodianOrgId}</TableCell>
                  <TableCell>{b.quantity.toLocaleString()}</TableCell>
                </TableRow>
              ))}
              {batches.length === 0 && (
                <TableRow><TableCell colSpan={5} align="center">No recallable batches for this product.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>

      <Paper sx={{ p: 3 }}>
        <Typography variant="h6" gutterBottom>Recall Details</Typography>
        <Stack spacing={2}>
          <TextField
            select
            label="Recall Class"
            value={recallClass}
            onChange={(e) => setRecallClass(e.target.value as RecallClass)}
            helperText="Class I: reasonable probability of serious harm. Class II: may cause temporary/reversible harm. Class III: unlikely to cause harm."
          >
            <MenuItem value={RecallClass.ClassI}>Class I</MenuItem>
            <MenuItem value={RecallClass.ClassII}>Class II</MenuItem>
            <MenuItem value={RecallClass.ClassIII}>Class III</MenuItem>
          </TextField>
          <TextField
            label="Reason (required)"
            multiline
            minRows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button
            variant="contained"
            color="error"
            size="large"
            disabled={submitting || (!isOwnProduct && !isRegulator)}
            onClick={handleSubmit}
          >
            {submitting ? <CircularProgress size={20} /> : `Initiate Recall (${selectedBatchIds.size} batches)`}
          </Button>
        </Stack>
      </Paper>
    </Container>
  );
};

export default InitiateRecall;
