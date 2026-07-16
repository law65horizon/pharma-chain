// ============================================
// src/components/distributor/DistributorBatchDetails.tsx
// Detailed batch view for distributors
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
  Divider,
  Chip,
  Grid,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
} from '@mui/material';
import {
  ArrowBack,
  Send,
  QrCode2,
  Inventory2,
  LocalShipping,
  History,
  CheckCircle,
  Timeline,
  Sensors,
} from '@mui/icons-material';
import { useAuth } from '../../contexts/AuthContext';
import pharmaProductService from '../../services/pharmaProduct';
import custodyTransferService from '../../services/custodyTransfer';
import permissionsService from '../../services/permissions';
import { Batch, DrugProduct, CustodyTransfer, Organization, BatchStatus } from '../../types';

const DistributorBatchDetails: React.FC = () => {
  const { batchId } = useParams<{ batchId: string }>();
  const navigate = useNavigate();
  const { organization } = useAuth();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [batch, setBatch] = useState<Batch | null>(null);
  const [product, setProduct] = useState<DrugProduct | null>(null);
  const [transferHistory, setTransferHistory] = useState<CustodyTransfer[]>([]);
  const [organizations, setOrganizations] = useState<Map<number, Organization>>(new Map());

  useEffect(() => {
    loadBatchDetails();
  }, [batchId]);

  const loadBatchDetails = async () => {
    if (!batchId) return;

    try {
      setLoading(true);
      setError(null);

      // Load batch
      const batchData = await pharmaProductService.getBatch(Number(batchId));
      if (!batchData) {
        setError('Batch not found');
        return;
      }
      setBatch(batchData);

      // Load product
      const productData = await pharmaProductService.getProduct(batchData.productId);
      setProduct(productData);

      // Load transfer history
      const history = await custodyTransferService.getTransferHistory(Number(batchId));
      setTransferHistory(history);

      // Load organizations involved in transfers
      const orgIds = new Set<number>();
      orgIds.add(batchData.currentCustodianOrgId);
      history.forEach(transfer => {
        orgIds.add(transfer.fromOrgId);
        orgIds.add(transfer.toOrgId);
      });

      const orgMap = new Map<number, Organization>();
      await Promise.all(
        Array.from(orgIds).map(async (id) => {
          const org = await permissionsService.getOrganization(id);
          if (org) {
            orgMap.set(id, org);
          }
        })
      );
      setOrganizations(orgMap);

    } catch (err) {
      console.error('Error loading batch details:', err);
      setError(err instanceof Error ? err.message : 'Failed to load batch details');
    } finally {
      setLoading(false);
    }
  };

  const getStatusColor = (status: BatchStatus): "default" | "warning" | "error" | "success" => {
    switch (status) {
      case 'Active':
        return 'success';
      case 'InTransit':
        return 'warning';
      case 'Recalled':
      case 'Quarantined':
        return 'error';
      default:
        return 'default';
    }
  };

  const getTransferStatusColor = (status: string): "default" | "warning" | "error" | "success" => {
    switch (status) {
      case 'Accepted':
        return 'success';
      case 'Rejected':
        return 'error';
      case 'Pending':
        return 'warning';
      default:
        return 'default';
    }
  };

  const isCurrentCustodian = batch && organization && batch.currentCustodianOrgId === organization.orgId;
  const canTransfer = isCurrentCustodian && batch?.status === 'Active';

  if (loading) {
    return (
      <Container maxWidth="lg" sx={{ mt: 4, textAlign: 'center' }}>
        <CircularProgress />
        <Typography sx={{ mt: 2 }}>Loading batch details...</Typography>
      </Container>
    );
  }

  if (!batch) {
    return (
      <Container maxWidth="lg" sx={{ mt: 4 }}>
        <Alert severity="error">Batch not found</Alert>
        <Button
          startIcon={<ArrowBack />}
          onClick={() => navigate('/distributor/dashboard')}
          sx={{ mt: 2 }}
        >
          Back to Dashboard
        </Button>
      </Container>
    );
  }

  const currentCustodian = organizations.get(batch.currentCustodianOrgId);

  return (
    <Container maxWidth="lg" sx={{ mt: 4, mb: 4 }}>
      {/* Header */}
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
        <Box>
          <Button
            startIcon={<ArrowBack />}
            onClick={() => navigate('/distributor/inventory')}
            sx={{ mb: 1 }}
          >
            Back to Inventory
          </Button>
          <Typography variant="h4" gutterBottom>
            Batch Details
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Batch #{batch.batchId}
          </Typography>
        </Box>
        <Stack gap={1} direction="row">
          <Button
            variant="outlined"
            startIcon={<Sensors />}
            onClick={() => navigate(`/coldchain/batch/${batch.batchId}`)}
          >
            Monitor
          </Button>
          {canTransfer && (
            <Button
              variant="contained"
              startIcon={<Send />}
              onClick={() => navigate(`/distributor/batch/${batch.batchId}/transfer`)}
            >
              Transfer to Pharmacy
            </Button>
          )}
        </Stack>
      </Stack>

      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}

      {/* Status Alert */}
      {!isCurrentCustodian && (
        <Alert severity="warning" sx={{ mb: 3 }}>
          You are not the current custodian of this batch. View-only mode.
        </Alert>
      )}

      {batch.status === 'InTransit' && (
        <Alert severity="info" sx={{ mb: 3 }}>
          This batch is currently in transit. Transfer pending completion.
        </Alert>
      )}

      {(batch.status === 'Quarantined' || batch.status === 'Recalled') && (
        <Alert severity="error" sx={{ mb: 3 }}>
          This batch is {batch.status.toLowerCase()}. Cannot be transferred.
        </Alert>
      )}

      <Grid container spacing={3}>
        {/* Batch Information */}
        <Grid size={{xs: 12, md: 6}}>
          <Card>
            <CardContent>
              <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
                <Inventory2 color="primary" />
                <Typography variant="h6">Batch Information</Typography>
              </Stack>

              <Divider sx={{ mb: 2 }} />

              <Stack spacing={2}>
                <Box>
                  <Typography variant="body2" color="text.secondary">
                    Batch ID
                  </Typography>
                  <Typography variant="body1" fontWeight={500}>
                    #{batch.batchId}
                  </Typography>
                </Box>

                <Box>
                  <Typography variant="body2" color="text.secondary">
                    Product
                  </Typography>
                  {product ? (
                    <Box>
                      <Typography variant="body1" fontWeight={500}>
                        {product.brandName}
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        {product.genericName} {product.strength}
                      </Typography>
                    </Box>
                  ) : (
                    <Typography variant="body1">Loading...</Typography>
                  )}
                </Box>

                <Box>
                  <Typography variant="body2" color="text.secondary">
                    Quantity
                  </Typography>
                  <Typography variant="body1" fontWeight={500}>
                    {batch.quantity} units
                  </Typography>
                </Box>

                <Box>
                  <Typography variant="body2" color="text.secondary">
                    Manufacturing Date
                  </Typography>
                  <Typography variant="body1">
                    {new Date(batch.manufacturingDate).toLocaleDateString()}
                  </Typography>
                </Box>

                <Box>
                  <Typography variant="body2" color="text.secondary">
                    Expiration Date
                  </Typography>
                  <Typography variant="body1">
                    {new Date(batch.expirationDate).toLocaleDateString()}
                  </Typography>
                </Box>

                <Box>
                  <Typography variant="body2" color="text.secondary">
                    Manufacturing Facility
                  </Typography>
                  <Typography variant="body1">
                    {batch.manufacturingFacility}
                  </Typography>
                </Box>

                <Box>
                  <Typography variant="body2" color="text.secondary">
                    Status
                  </Typography>
                  <Chip
                    label={batch.status}
                    color={getStatusColor(batch.status)}
                    size="small"
                  />
                </Box>
              </Stack>
            </CardContent>
          </Card>
        </Grid>

        {/* Product & Custody Information */}
        <Grid size={{xs: 12, md: 6}}>
          {/* Product Details */}
          {product && (
            <Card sx={{ mb: 3 }}>
              <CardContent>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
                  <QrCode2 color="primary" />
                  <Typography variant="h6">Product Details</Typography>
                </Stack>

                <Divider sx={{ mb: 2 }} />

                <Stack spacing={2}>
                  <Box>
                    <Typography variant="body2" color="text.secondary">
                      NDC Code
                    </Typography>
                    <Typography variant="body1" fontWeight={500}>
                      {product.ndcCode}
                    </Typography>
                  </Box>

                  <Box>
                    <Typography variant="body2" color="text.secondary">
                      Dosage Form
                    </Typography>
                    <Typography variant="body1">
                      {product.dosageForm}
                    </Typography>
                  </Box>

                  <Box>
                    <Typography variant="body2" color="text.secondary">
                      Storage Temperature
                    </Typography>
                    <Typography variant="body1">
                      {product.storageTempMin / 10}°C to {product.storageTempMax / 10}°C
                    </Typography>
                  </Box>
                </Stack>
              </CardContent>
            </Card>
          )}

          {/* Current Custody */}
          <Card>
            <CardContent>
              <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
                <LocalShipping color="primary" />
                <Typography variant="h6">Current Custody</Typography>
              </Stack>

              <Divider sx={{ mb: 2 }} />

              <Stack spacing={2}>
                <Box>
                  <Typography variant="body2" color="text.secondary">
                    Current Custodian
                  </Typography>
                  <Box sx={{ mt: 1 }}>
                    <Typography variant="body1" fontWeight={500}>
                      {currentCustodian?.name || 'Loading...'}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {currentCustodian?.orgType}
                    </Typography>
                  </Box>
                  {isCurrentCustodian && (
                    <Chip
                      label="You are the custodian"
                      color="success"
                      size="small"
                      icon={<CheckCircle />}
                      sx={{ mt: 1 }}
                    />
                  )}
                </Box>

                <Box>
                  <Typography variant="body2" color="text.secondary">
                    Total Transfers
                  </Typography>
                  <Typography variant="body1" fontWeight={500}>
                    {transferHistory.length}
                  </Typography>
                </Box>
              </Stack>
            </CardContent>
          </Card>
        </Grid>

        {/* Transfer History */}
        <Grid size={{xs: 12}}>
          <Card>
            <CardContent>
              <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
                <History color="primary" />
                <Typography variant="h6">Transfer History</Typography>
              </Stack>

              <Divider sx={{ mb: 2 }} />

              {transferHistory.length === 0 ? (
                <Box sx={{ textAlign: 'center', py: 3 }}>
                  <Typography variant="body2" color="text.secondary">
                    No transfer history available
                  </Typography>
                </Box>
              ) : (
                <TableContainer>
                  <Table>
                    <TableHead>
                      <TableRow>
                        <TableCell>Transfer ID</TableCell>
                        <TableCell>From</TableCell>
                        <TableCell>To</TableCell>
                        <TableCell>Initiated</TableCell>
                        <TableCell>Completed</TableCell>
                        <TableCell>Status</TableCell>
                        <TableCell>Notes</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {transferHistory.map((transfer) => {
                        const fromOrg = organizations.get(transfer.fromOrgId);
                        const toOrg = organizations.get(transfer.toOrgId);

                        return (
                          <TableRow key={transfer.transferId} hover>
                            <TableCell>
                              <Typography variant="body2" fontWeight={500}>
                                #{transfer.transferId}
                              </Typography>
                            </TableCell>
                            <TableCell>
                              <Box>
                                <Typography variant="body2" fontWeight={500}>
                                  {fromOrg?.name || 'Loading...'}
                                </Typography>
                                <Typography variant="caption" color="text.secondary">
                                  {fromOrg?.orgType}
                                </Typography>
                              </Box>
                            </TableCell>
                            <TableCell>
                              <Box>
                                <Typography variant="body2" fontWeight={500}>
                                  {toOrg?.name || 'Loading...'}
                                </Typography>
                                <Typography variant="caption" color="text.secondary">
                                  {toOrg?.orgType}
                                </Typography>
                              </Box>
                            </TableCell>
                            <TableCell>
                              <Typography variant="caption" color="text.secondary">
                                Block #{transfer.initiatedAt}
                              </Typography>
                            </TableCell>
                            <TableCell>
                              {transfer.acceptedAt ? (
                                <Typography variant="caption" color="text.secondary">
                                  Block #{transfer.acceptedAt}
                                </Typography>
                              ) : transfer.rejectedAt ? (
                                <Typography variant="caption" color="error">
                                  Block #{transfer.rejectedAt}
                                </Typography>
                              ) : (
                                <Typography variant="caption" color="text.secondary">
                                  Pending
                                </Typography>
                              )}
                            </TableCell>
                            <TableCell>
                              <Chip
                                label={transfer.status}
                                color={getTransferStatusColor(transfer.status)}
                                size="small"
                              />
                            </TableCell>
                            <TableCell>
                              <Tooltip title={transfer.notes || 'No notes'}>
                                <Typography
                                  variant="body2"
                                  color="text.secondary"
                                  sx={{
                                    maxWidth: 150,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {transfer.notes || 'No notes'}
                                </Typography>
                              </Tooltip>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Action Buttons */}
      {isCurrentCustodian && (
        <Paper elevation={3} sx={{ p: 3, mt: 3 }}>
          <Typography variant="h6" gutterBottom>
            Available Actions
          </Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mt: 2 }}>
            {canTransfer && (
              <Button
                variant="contained"
                startIcon={<Send />}
                onClick={() => navigate(`/distributor/batch/${batch.batchId}/transfer`)}
              >
                Transfer to Pharmacy
              </Button>
            )}
            <Button
              variant="outlined"
              onClick={() => navigate('/distributor/inventory')}
            >
              Back to Inventory
            </Button>
          </Stack>
        </Paper>
      )}
    </Container>
  );
};

export default DistributorBatchDetails;