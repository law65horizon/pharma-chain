// ============================================
// src/components/distributor/DistributorDashboard.tsx
// Main dashboard for distributor role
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
  Grid,
  Chip,
  IconButton,
  Badge,
  Divider,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Avatar,
} from '@mui/material';
import {
  Inventory2,
  LocalShipping,
  Notifications,
  CheckCircle,
  Warning,
  Send,
  Visibility,
  Refresh,
  Dashboard,
  Logout,
} from '@mui/icons-material';
import { useAuth } from '../../contexts/AuthContext';
import custodyTransferService from '../../services/custodyTransfer';
import pharmaProductService from '../../services/pharmaProduct';
import permissionsService from '../../services/permissions';
import { CustodyTransfer, Batch, BatchStatus, Organization } from '../../types';

const DistributorDashboard: React.FC = () => {
  const navigate = useNavigate();
  const { organization, logout } = useAuth();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Data states
  const [pendingTransfers, setPendingTransfers] = useState<CustodyTransfer[]>([]);
  const [inventory, setInventory] = useState<Batch[]>([]);
  const [recentTransfers, setRecentTransfers] = useState<CustodyTransfer[]>([]);

  // Cache for organizations
  const [organizations, setOrganizations] = useState<Map<number, Organization>>(new Map());

  useEffect(() => {
    loadDashboardData();
  }, [organization]);

  const loadDashboardData = async () => {
    if (!organization) return;

    try {
      setLoading(true);
      setError(null);

      // Load pending incoming transfers
      const pending = await custodyTransferService.getPendingTransfers(organization.orgId);
      setPendingTransfers(pending);

      // Load current inventory
      const batches = await pharmaProductService.getBatchesByCustodian(organization.orgId);
      setInventory(batches);

      // Load recent transfers (from all batches in inventory)
      const allTransferIds = new Set<number>();
      await Promise.all(
        batches.slice(0, 5).map(async (batch) => {
          const history = await custodyTransferService.getTransferHistory(batch.batchId);
          history.slice(-3).forEach(transfer => {
            allTransferIds.add(transfer.transferId);
          });
        })
      );

      const recentTransfersList = await Promise.all(
        Array.from(allTransferIds).map(id => custodyTransferService.getTransfer(id))
      );
      setRecentTransfers(recentTransfersList.filter(t => t !== null) as CustodyTransfer[]);

      // Load organization details for display
      const orgIds = new Set<number>();
      pending.forEach(t => {
        orgIds.add(t.fromOrgId);
        orgIds.add(t.toOrgId);
      });
      recentTransfersList.forEach(t => {
        if (t) {
          orgIds.add(t.fromOrgId);
          orgIds.add(t.toOrgId);
        }
      });

      const orgMap = new Map<number, Organization>();
      await Promise.all(
        Array.from(orgIds).map(async (id) => {
          const org = await permissionsService.getOrganization(id);
          if (org) orgMap.set(id, org);
        })
      );
      setOrganizations(orgMap);

    } catch (err) {
      console.error('Error loading dashboard:', err);
      setError(err instanceof Error ? err.message : 'Failed to load dashboard data');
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

  if (loading) {
    return (
      <Container maxWidth="lg" sx={{ mt: 4, textAlign: 'center' }}>
        <CircularProgress />
        <Typography sx={{ mt: 2 }}>Loading dashboard...</Typography>
      </Container>
    );
  }

  const activeBatches = inventory.filter(b => b.status === 'Active').length;
  const inTransitBatches = inventory.filter(b => b.status === 'InTransit').length;
  const issueBatches = inventory.filter(b => 
    b.status === 'Quarantined' || b.status === 'Recalled'
  ).length;

  return (
    <Container maxWidth="lg" sx={{ mt: 4, mb: 4, }}>
      {/* Header */}
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
        <Stack direction="row" spacing={2} alignItems="center">
          <Avatar sx={{ bgcolor: '#1976d2', width: 56, height: 56 }}>
            <Dashboard fontSize="large" />
          </Avatar>
          <Box>
            <Typography variant="h4" gutterBottom>
              Distributor Dashboard
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Welcome back, {organization?.name}
            </Typography>
          </Box>
          
        </Stack>
        <Stack direction={"row"} gap={2}>
                  <Button
                  variant="outlined"
                  startIcon={<Refresh />}
                  onClick={loadDashboardData}
                >
                  Refresh
                </Button>
                <Button
                  style={{borderColor: 'red', color: 'red'}}
                  variant="outlined"
                  startIcon={<Logout color={'error'} />}
                  onClick={logout}
                >
                  Logout
                </Button>
                </Stack>
      </Stack>

      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}

      {/* Key Metrics */}
      <Grid container spacing={3} sx={{ mb: 3 }}>
        <Grid size={{xs: 12, sm: 6, md: 3}}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography variant="body2" color="text.secondary" gutterBottom>
                    Pending Transfers
                  </Typography>
                  <Typography variant="h3" color="warning.main">
                    {pendingTransfers.length}
                  </Typography>
                </Box>
                <Badge badgeContent={pendingTransfers.length} color="warning">
                  <LocalShipping sx={{ fontSize: 40, color: 'warning.main' }} />
                </Badge>
              </Stack>
              <Button
                size="small"
                fullWidth
                style={{fontSize: 12.5, fontWeight: 500}}
                sx={{ mt: 2 }}
                onClick={() => navigate('/distributor/transfers/pending')}
              >
                Review Transfer
              </Button>
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{xs: 12, sm: 6, md: 3}}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography variant="body2" color="text.secondary" gutterBottom>
                    Active Inventory
                  </Typography>
                  <Typography variant="h3" color="success.main">
                    {activeBatches}
                  </Typography>
                </Box>
                <Inventory2 sx={{ fontSize: 40, color: 'success.main' }} />
              </Stack>
              <Button
                size="small"
                fullWidth
                sx={{ mt: 2 }}
                onClick={() => navigate('/distributor/inventory')}
              >
                View Inventory
              </Button>
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{xs: 12, sm: 6, md: 3}}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography variant="body2" color="text.secondary" gutterBottom>
                    In Transit
                  </Typography>
                  <Typography variant="h3" color="info.main">
                    {inTransitBatches}
                  </Typography>
                </Box>
                <LocalShipping sx={{ fontSize: 40, color: 'info.main' }} />
              </Stack>
              <Typography variant="caption" color="text.secondary" sx={{ mt: 1 }}>
                Batches being transferred
              </Typography>
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{xs: 12, sm: 6, md: 3}}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography variant="body2" color="text.secondary" gutterBottom>
                    Issues
                  </Typography>
                  <Typography variant="h3" color="error.main">
                    {issueBatches}
                  </Typography>
                </Box>
                <Warning sx={{ fontSize: 40, color: 'error.main' }} />
              </Stack>
              <Typography variant="caption" color="text.secondary" sx={{ mt: 1 }}>
                Quarantined or recalled
              </Typography>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Pending Transfers Alert */}
      {pendingTransfers.length > 0 && (
        <Alert 
          severity="warning" 
          sx={{ mb: 3 }}
          action={
            <Button 
              color="inherit" 
              size="small"
              onClick={() => navigate('/distributor/transfers/pending')}
            >
              REVIEW NOW
            </Button>
          }
        >
          You have {pendingTransfers.length} pending transfer{pendingTransfers.length > 1 ? 's' : ''} awaiting your acceptance
        </Alert>
      )}

      <Grid container spacing={3}>
        {/* Pending Incoming Transfers */}
        <Grid size={{xs: 12, md: 6}} >
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <LocalShipping color="warning" />
                  <Typography variant="h6">
                    Incoming Transfers
                  </Typography>
                  {pendingTransfers.length > 0 && (
                    <Chip 
                      label={pendingTransfers.length} 
                      size="small" 
                      color="warning"
                    />
                  )}
                </Stack>
                <IconButton 
                  size="small"
                  onClick={() => navigate('/distributor/transfers/pending')}
                >
                  <Visibility />
                </IconButton>
              </Stack>

              <Divider sx={{ mb: 2 }} />

              {pendingTransfers.length === 0 ? (
                <Box sx={{ textAlign: 'center', py: 3 }}>
                  <CheckCircle sx={{ fontSize: 48, color: 'success.main', mb: 1 }} />
                  <Typography variant="body2" color="text.secondary">
                    No pending transfers
                  </Typography>
                </Box>
              ) : (
                <Stack spacing={2}>
                  {pendingTransfers.slice(0, 3).map((transfer) => (
                    <Paper 
                      key={transfer.transferId}
                      variant="outlined"
                      sx={{ p: 2 }}
                    >
                      <Stack spacing={1}>
                        <Stack direction="row" justifyContent="space-between" alignItems="start">
                          <Box>
                            <Typography variant="body2" fontWeight={500}>
                              Transfer #{transfer.transferId}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              From: {organizations.get(transfer.fromOrgId)?.name || 'Loading...'}
                            </Typography>
                          </Box>
                          <Chip 
                            label="Pending"
                            size="small"
                            color="warning"
                          />
                        </Stack>
                        <Typography variant="caption" color="text.secondary">
                          Batch #{transfer.batchId}
                        </Typography>
                        <Button
                          size="small"
                          variant="contained"
                          onClick={() => navigate(`/distributor/transfers/${transfer.transferId}/accept`)}
                        >
                          Review & Accept
                        </Button>
                      </Stack>
                    </Paper>
                  ))}
                  {pendingTransfers.length > 3 && (
                    <Button
                      size="small"
                      onClick={() => navigate('/distributor/transfers/pending')}
                    >
                      View All ({pendingTransfers.length})
                    </Button>
                  )}
                </Stack>
              )}
            </CardContent>
          </Card>
        </Grid>

        {/* Recent Activity */}
        <Grid size={{xs:12, md:6}}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Notifications color="primary" />
                  <Typography variant="h6">
                    Recent Activity
                  </Typography>
                </Stack>
              </Stack>

              <Divider sx={{ mb: 2 }} />

              {recentTransfers.length === 0 ? (
                <Box sx={{ textAlign: 'center', py: 3 }}>
                  <Typography variant="body2" color="text.secondary">
                    No recent activity
                  </Typography>
                </Box>
              ) : (
                <Stack spacing={2}>
                  {recentTransfers.slice(0, 5).map((transfer) => {
                    const fromOrg = organizations.get(transfer.fromOrgId);
                    const toOrg = organizations.get(transfer.toOrgId);
                    const statusColor = transfer.status === 'Accepted' ? 'success' : 
                                       transfer.status === 'Rejected' ? 'error' : 'warning';
                    
                    return (
                      <Paper 
                        key={transfer.transferId}
                        variant="outlined"
                        sx={{ p: 2 }}
                      >
                        <Stack spacing={1}>
                          <Stack direction="row" gap={2} justifyContent="space-between">
                            <Typography variant="body2" fontWeight={500}>
                              Transfer #{transfer.transferId}
                            </Typography>
                            <Chip 
                              label={transfer.status}
                              size="small"
                              color={statusColor}
                            />
                          </Stack>
                          <Typography variant="caption" color="text.secondary">
                            {fromOrg?.name} → {toOrg?.name}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            Batch #{transfer.batchId}
                          </Typography>
                        </Stack>
                      </Paper>
                    );
                  })}
                </Stack>
              )}
            </CardContent>
          </Card>
        </Grid>

        {/* Current Inventory Preview */}
        <Grid size={{xs:12}}>
          <Card>
            <CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Inventory2 color="primary" />
                  <Typography variant="h6">
                    Current Inventory
                  </Typography>
                </Stack>
                <Button
                  variant="outlined"
                  size="small"
                  onClick={() => navigate('/distributor/inventory')}
                >
                  View All
                </Button>
              </Stack>

              <Divider sx={{ mb: 2 }} />

              {inventory.length === 0 ? (
                <Box sx={{ textAlign: 'center', py: 3 }}>
                  <Inventory2 sx={{ fontSize: 48, color: 'text.secondary', mb: 1 }} />
                  <Typography variant="body2" color="text.secondary">
                    No batches in inventory
                  </Typography>
                </Box>
              ) : (
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Batch ID</TableCell>
                        <TableCell>Product ID</TableCell>
                        <TableCell>Quantity</TableCell>
                        <TableCell>Status</TableCell>
                        <TableCell align="right">Actions</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {inventory.slice(0, 5).map((batch) => (
                        <TableRow key={batch.batchId} hover>
                          <TableCell>#{batch.batchId}</TableCell>
                          <TableCell>#{batch.productId}</TableCell>
                          <TableCell>{batch.quantity} units</TableCell>
                          <TableCell>
                            <Chip 
                              label={batch.status}
                              size="small"
                              color={getStatusColor(batch.status)}
                            />
                          </TableCell>
                          <TableCell align="right">
                            <Stack direction="row" spacing={1} justifyContent="flex-end">
                              <IconButton
                                size="small"
                                onClick={() => navigate(`/distributor/batch/${batch.batchId}`)}
                              >
                                <Visibility fontSize="small" />
                              </IconButton>
                              {batch.status === 'Active' && (
                                <IconButton
                                  size="small"
                                  color="primary"
                                  onClick={() => navigate(`/distributor/batch/${batch.batchId}/transfer`)}
                                >
                                  <Send fontSize="small" />
                                </IconButton>
                              )}
                            </Stack>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Quick Actions */}
      <Card sx={{ mt: 3 }}>
        <CardContent>
          <Typography variant="h6" gutterBottom>
            Quick Actions
          </Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mt: 2 }}>
            <Button
              variant="outlined"
              startIcon={<LocalShipping />}
              onClick={() => navigate('/distributor/transfers/pending')}
              fullWidth
            >
              View Pending Transfers ({pendingTransfers.length})
            </Button>
            <Button
              variant="outlined"
              startIcon={<Inventory2 />}
              onClick={() => navigate('/distributor/inventory')}
              fullWidth
            >
              View Full Inventory ({inventory.length})
            </Button>
            <Button
              variant="outlined"
              startIcon={<Send />}
              onClick={() => navigate('/distributor/inventory')}
              fullWidth
            >
              Transfer to Pharmacy
            </Button>
          </Stack>
        </CardContent>
      </Card>
    </Container>
  );
};

export default DistributorDashboard;