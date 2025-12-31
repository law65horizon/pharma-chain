// ============================================
// src/components/distributor/IncomingTransfers.tsx
// List view of all pending transfers for distributor
// ============================================

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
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
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Chip,
  IconButton,
  Tooltip,
  Grid,
} from '@mui/material';
import {
  LocalShipping,
  CheckCircle,
  Visibility,
  Refresh,
} from '@mui/icons-material';
import { useAuth } from '../../contexts/AuthContext';
import custodyTransferService from '../../services/custodyTransfer';
import pharmaProductService from '../../services/pharmaProduct';
import permissionsService from '../../services/permissions';
import { CustodyTransfer, Batch, Organization } from '../../types';

const IncomingTransfers: React.FC = () => {
  const navigate = useNavigate();
  const { organization } = useAuth();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [transfers, setTransfers] = useState<CustodyTransfer[]>([]);
  const [batches, setBatches] = useState<Map<number, Batch>>(new Map());
  const [organizations, setOrganizations] = useState<Map<number, Organization>>(new Map());

  useEffect(() => {
    loadTransfers();
  }, [organization]);

  const loadTransfers = async () => {
    if (!organization) return;

    try {
      setLoading(true);
      setError(null);

      // Load pending transfers
      const transferData = await custodyTransferService.getPendingTransfers(organization.orgId);
      setTransfers(transferData);

      // Load batch details for each transfer
      const batchMap = new Map<number, Batch>();
      const orgIds = new Set<number>();

      await Promise.all(
        transferData.map(async (transfer) => {
          const batch = await pharmaProductService.getBatch(transfer.batchId);
          if (batch) {
            batchMap.set(batch.batchId, batch);
          }
          orgIds.add(transfer.fromOrgId);
          orgIds.add(transfer.toOrgId);
        })
      );

      setBatches(batchMap);

      // Load organization details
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
      console.error('Error loading transfers:', err);
      setError(err instanceof Error ? err.message : 'Failed to load transfers');
    } finally {
      setLoading(false);
    }
  };

//   const formatDate = (blockNumber: number): string => {
//     // Approximate block time: 6 seconds per block
//     // This is a simplified calculation - in production you'd query actual timestamps
//     const approxTime = new Date(Date.now() - (blockNumber * 6000));
//     return approxTime.toLocaleString();
//   };

  if (loading) {
    return (
      <Container maxWidth="lg" sx={{ mt: 4, textAlign: 'center' }}>
        <CircularProgress />
        <Typography sx={{ mt: 2 }}>Loading transfers...</Typography>
      </Container>
    );
  }

  return (
    <Container maxWidth="lg" sx={{ mt: 4, mb: 4 }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
        <Box>
          <Typography variant="h4" gutterBottom>
            Incoming Transfers
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Review and accept custody of shipments
          </Typography>
        </Box>
        <Stack direction="row" spacing={2}>
          <Button
            variant="outlined"
            startIcon={<Refresh />}
            onClick={loadTransfers}
          >
            Refresh
          </Button>
          <Button
            variant="outlined"
            onClick={() => navigate('/distributor/dashboard')}
          >
            Back to Dashboard
          </Button>
        </Stack>
      </Stack>

      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}

      {/* Summary Cards */}
      <Grid container spacing={3} sx={{ mb: 3 }}>
        <Grid size={{xs: 12, md: 4}}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography variant="body2" color="text.secondary" gutterBottom>
                    Pending Transfers
                  </Typography>
                  <Typography variant="h3" color="warning.main">
                    {transfers.length}
                  </Typography>
                </Box>
                <LocalShipping sx={{ fontSize: 48, color: 'warning.main' }} />
              </Stack>
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{xs: 12, md: 4}}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography variant="body2" color="text.secondary" gutterBottom>
                    Total Units
                  </Typography>
                  <Typography variant="h3" color="primary.main">
                    {transfers.reduce((sum, t) => {
                      const batch = batches.get(t.batchId);
                      return sum + (batch?.quantity || 0);
                    }, 0)}
                  </Typography>
                </Box>
                <CheckCircle sx={{ fontSize: 48, color: 'primary.main' }} />
              </Stack>
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{xs: 12, md: 4}}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography variant="body2" color="text.secondary" gutterBottom>
                    Unique Senders
                  </Typography>
                  <Typography variant="h3" color="info.main">
                    {new Set(transfers.map(t => t.fromOrgId)).size}
                  </Typography>
                </Box>
                <LocalShipping sx={{ fontSize: 48, color: 'info.main' }} />
              </Stack>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Transfers Table */}
      {transfers.length === 0 ? (
        <Card>
          <CardContent sx={{ textAlign: 'center', py: 6 }}>
            <CheckCircle sx={{ fontSize: 80, color: 'success.main', mb: 2 }} />
            <Typography variant="h5" gutterBottom>
              All Caught Up!
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
              You have no pending transfers at this time.
            </Typography>
            <Button
              variant="contained"
              onClick={() => navigate('/distributor/dashboard')}
            >
              Back to Dashboard
            </Button>
          </CardContent>
        </Card>
      ) : (
        <TableContainer component={Paper}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Transfer ID</TableCell>
                <TableCell>Batch ID</TableCell>
                <TableCell>From Organization</TableCell>
                <TableCell>Quantity</TableCell>
                <TableCell>Initiated</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Notes</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {transfers.map((transfer) => {
                const batch = batches.get(transfer.batchId);
                const fromOrg = organizations.get(transfer.fromOrgId);
                
                return (
                  <TableRow key={transfer.transferId} hover>
                    <TableCell>
                      <Typography variant="body2" fontWeight={500}>
                        #{transfer.transferId}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2">
                        #{transfer.batchId}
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
                      <Typography variant="body2">
                        {batch?.quantity || '...'} units
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Typography variant="caption" color="text.secondary">
                        Block #{transfer.initiatedAt}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Chip 
                        label={transfer.status}
                        color="warning"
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
                            whiteSpace: 'nowrap'
                          }}
                        >
                          {transfer.notes || 'No notes'}
                        </Typography>
                      </Tooltip>
                    </TableCell>
                    <TableCell align="right">
                      <Stack direction="row" spacing={1} justifyContent="flex-end">
                        <Tooltip title="View Details">
                          <IconButton
                            size="small"
                            onClick={() => navigate(`/distributor/transfers/${transfer.transferId}/accept`)}
                          >
                            <Visibility />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Accept Transfer">
                          <IconButton
                            size="small"
                            color="success"
                            onClick={() => navigate(`/distributor/transfers/${transfer.transferId}/accept`)}
                          >
                            <CheckCircle />
                          </IconButton>
                        </Tooltip>
                      </Stack>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {/* Action Tips */}
      {transfers.length > 0 && (
        <Alert severity="info" sx={{ mt: 3 }}>
          <Typography variant="body2" gutterBottom>
            <strong>Next Steps:</strong>
          </Typography>
          <Typography variant="body2" component="ul" sx={{ pl: 2, mb: 0 }}>
            <li>Review each transfer details by clicking the view icon</li>
            <li>Perform physical inspection when goods arrive</li>
            <li>Check packaging, seals, temperature indicators, and quantity</li>
            <li>Accept transfer if all checks pass, or reject with reason if issues found</li>
          </Typography>
        </Alert>
      )}
    </Container>
  );
};

export default IncomingTransfers;