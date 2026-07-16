import React, { useEffect, useState } from 'react';
import {
  Box,
  Container,
  Grid,
  Card,
  CardContent,
  Typography,
  Button,
  Alert,
  CircularProgress,
  Chip,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  IconButton,
  Avatar,
  Stack,
} from '@mui/material';
import {
  Add as AddIcon,
  Inventory as InventoryIcon,
  LocalShipping as ShippingIcon,
  CheckCircle as CheckIcon,
  Warning as WarningIcon,
  Visibility as ViewIcon,
  TrendingUp as TrendingUpIcon,
  Business as BusinessIcon,
} from '@mui/icons-material';
import { useAuth } from '../../contexts/AuthContext';
import pharmaProductService from '../../services/pharmaProduct';
import custodyTransferService from '../../services/custodyTransfer';
import { useBlockchain } from '../../contexts/BlockChainContext';
import { Batch, CustodyTransfer, DrugProduct } from '../../types';
import { useNavigate } from 'react-router-dom';
import './ManufacturerDashboard.css';

const formatBatchId = (id:any) => `#${String(id).padStart(6, '0')}`;
const formatQuantity = (qty:any) => qty.toLocaleString();

const getStatusColor = (status:any) => {
  const colors:any = {
    Active: 'success',
    InTransit: 'info',
    Recalled: 'error',
    Quarantined: 'warning',
    Expired: 'default',
  };
  return colors[status] || 'default';
};

const ManufacturerDashboard = () => {
  const navigate = useNavigate()
  const { organization, logout } = useAuth();
  const { isConnected, currentBlock } = useBlockchain();
  
  const [products, setProducts] = useState<DrugProduct[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [pendingTransfers, setPendingTransfers] = useState<CustodyTransfer[]>([])
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Simulate data loading
    if (isConnected && organization) {
      loadDashboardData()
    }
  }, [isConnected, organization]);

  const loadDashboardData = async (isRefresh = false) => {
    if (!organization) return;
  
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
  
    try {
      // Load products
      const productsData = await pharmaProductService.getProductsByManufacturer(organization.orgId);
      setProducts(productsData);
  
      // Load batches
      const batchesData = await pharmaProductService.getBatchesByCustodian(organization.orgId);
      setBatches(batchesData);
  
      // Load transfer history for all batches to find pending ones
      const transferPromises = batchesData.map(batch =>
        custodyTransferService.getTransferHistory(batch.batchId)
      );
      const transferHistories = await Promise.all(transferPromises);
      
      const pending = transferHistories
        .flat()
        .filter(transfer => transfer.status === 'Pending' && transfer.fromOrgId === organization.orgId);
      setPendingTransfers(pending);
  
    } catch (err) {
      console.error('Error loading dashboard data:', err);
      setError(err instanceof Error ? err.message : 'Failed to load data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };
  
  const handleRefresh = () => {
    loadDashboardData(true);
  };

  if (!isConnected) {
    return (
      <Container maxWidth="md" sx={{ mt: 8 }}>
        <Paper elevation={3} sx={{ p: 4, textAlign: 'center' }}>
          <WarningIcon sx={{ fontSize: 60, color: 'warning.main', mb: 2 }} />
          <Typography variant="h5" gutterBottom>
            Not Connected to Blockchain
          </Typography>
          <Typography color="text.secondary" paragraph>
            Please connect to the blockchain network to continue
          </Typography>
          <Button variant="contained" size="large">
            Connect to Network
          </Button>
        </Paper>
      </Container>
    );
  }

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
        <Box sx={{ textAlign: 'center' }}>
          <CircularProgress size={60} />
          <Typography variant="h6" sx={{ mt: 2 }} color="text.secondary">
            Loading dashboard...
          </Typography>
        </Box>
      </Box>
    );
  }

  if (!organization) {
    return (
      <div className="dashboard-error">
        <div className="error-content">
          <svg width="64" height="64" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
          </svg>
          <h2>No Organization Found</h2>
          <p>Please login with a valid manufacturer account</p>
          <button onClick={() => navigate('/login')} className="btn-primary">
            Back to Login
          </button>
        </div>
      </div>
    );
  }

  const activeBatches = batches.filter((b:any) => b.status === 'Active');
  const inTransitBatches = batches.filter((b:any) => b.status === 'InTransit');
  const totalUnits = batches.reduce((sum:any, b:any) => sum + b.quantity, 0);

  const stats = [
    {
      title: 'Total Products',
      value: products.length,
      icon: <InventoryIcon />,
      color: '#1976d2',
      bgColor: '#e3f2fd',
    },
    {
      title: 'Active Batches',
      value: activeBatches.length,
      icon: <CheckIcon />,
      color: '#2e7d32',
      bgColor: '#e8f5e9',
    },
    {
      title: 'In Transit',
      value: inTransitBatches.length,
      icon: <ShippingIcon />,
      color: '#ed6c02',
      bgColor: '#fff3e0',
    },
    {
      title: 'Total Units',
      value: formatQuantity(totalUnits),
      icon: <TrendingUpIcon />,
      color: '#9c27b0',
      bgColor: '#f3e5f5',
    },
  ];


  return (
    <Box sx={{ bgcolor: '#f5f5f5', minHeight: '100vh', pb: 4, }}>
      {/* Header */}
      <Box sx={{ bgcolor: 'white', borderBottom: '1px solid #e0e0e0', mb: 3 }}>
        <Container maxWidth="xl">
          <Box sx={{ py: 3 }}>
            <Stack direction="row" spacing={2} alignItems="center" justifyContent={"space-between"}>
              <Stack direction="row" spacing={2} alignItems="center">
                <Avatar sx={{ bgcolor: '#1976d2', width: 56, height: 56 }}>
                  <BusinessIcon fontSize="large" />
                </Avatar>
                <Box>
                  <Typography variant="h4" fontWeight="bold" color="text.primary">
                    Manufacturer Dashboard
                  </Typography>
                  <Typography variant="body1" color="text.secondary">
                    {organization.name}
                  </Typography>
                </Box>
              </Stack>
              <Stack direction="row" spacing={2} alignItems="center">
                <button onClick={handleRefresh} className="btn-refresh" disabled={refreshing}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" className={refreshing ? 'spinning' : ''}>
                <path d="M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/>
              </svg>
              Refresh
            </button>
            <button onClick={logout} className="btn-logout">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z"/>
              </svg>
              Logout
            </button>
              </Stack>
            </Stack>
          </Box>
        </Container>
      </Box>

      <Container maxWidth="xl">
        {/* Stats Cards */}
        <Grid container spacing={3} sx={{ mb: 3 }}>
          {stats.map((stat, index) => (
            <Grid size={{xs: 12, sm: 6, md: 3}} key={index}>
              <Card elevation={2} sx={{ height: '100%', transition: 'transform 0.2s', '&:hover': { transform: 'translateY(-4px)' } }}>
                <CardContent>
                  <Stack direction="row" justifyContent="space-between" alignItems="flex-start" gap={1}>
                    <Box>
                      <Typography variant="body2" color="text.secondary" gutterBottom>
                        {stat.title}
                      </Typography>
                      <Typography variant="h4" fontWeight="bold" sx={{ mt: 1 }}>
                        {stat.value}
                      </Typography>
                    </Box>
                    <Avatar sx={{ bgcolor: stat.bgColor, width: 56, height: 56, marginTop:1 }}>
                      {React.cloneElement(stat.icon, { sx: { color: stat.color, fontSize: 28 } })}
                    </Avatar>
                  </Stack>
                </CardContent>
              </Card>
            </Grid>
          ))}
        </Grid>

        {/* Quick Actions */}
        <Card elevation={2} sx={{ mb: 3 }}>
          <CardContent>
            <Typography variant="h6" fontWeight="bold" gutterBottom>
              Quick Actions
            </Typography>
            <Grid container spacing={2} sx={{ mt: 1 }}>
              <Grid size={{xs: 12, sm: 4}}>
                <Button
                  fullWidth
                  variant="contained"
                  size="large"
                  startIcon={<AddIcon />}
                  sx={{ py: 1.5 }}
                  onClick={() => navigate('/manufacturer/register-product')}
                >
                  Register Product
                </Button>
              </Grid>
              <Grid size={{xs: 12, sm: 4}}>
                <Button
                  fullWidth
                  variant="contained"
                  color="success"
                  size="large"
                  startIcon={<InventoryIcon />}
                  sx={{ py: 1.5 }}
                  onClick={() => navigate('/manufacturer/create-batch')}
                >
                  Create Batch
                </Button>
              </Grid>
              <Grid size={{xs: 12, sm: 4}}>
                <Button
                  fullWidth
                  variant="outlined"
                  size="large"
                  startIcon={<ViewIcon />}
                  sx={{ py: 1.5 }}
                  onClick={() => navigate('/manufacturer/batches')}
                >
                  View All Batches
                </Button>
              </Grid>
            </Grid>
          </CardContent>
        </Card>

        {/* Pending Transfers Alert */}
        {pendingTransfers.length > 0 && (
          <Alert
            severity="warning"
            icon={<WarningIcon />}
            sx={{ mb: 3 }}
          >
            <Typography variant="body1" fontWeight="medium">
              You have {pendingTransfers.length} batch{pendingTransfers.length !== 1 ? 'es' : ''} awaiting acceptance from recipients
            </Typography>
          </Alert>
        )}

        {inTransitBatches.length > 0 && (
          <Alert
            severity="warning"
            icon={<WarningIcon />}
            sx={{ mb: 3 }}
          >
            <Typography variant="body1" fontWeight="medium">
              You have {inTransitBatches.length} batch{inTransitBatches.length !== 1 ? 'es' : ''} in transit
            </Typography>
            <Typography variant="body2">
              Awaiting acceptance from recipients
            </Typography>
          </Alert>
        )}

        {/* Recent Batches */}
        <Card elevation={2} style={{marginBottom: 20}}>
          <CardContent>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Typography variant="h6" fontWeight="bold">
                Recent Batches
              </Typography>
              <Button size="small" endIcon={<ViewIcon />} onClick={() => navigate('/manufacturer/batches')} >
                View All
              </Button>
            </Box>
            
            {batches.length === 0 ? (
              <Box sx={{ textAlign: 'center', py: 6 }}>
                <InventoryIcon sx={{ fontSize: 60, color: 'text.secondary', mb: 2 }} />
                <Typography variant="h6" color="text.secondary" gutterBottom>
                  No batches created yet
                </Typography>
                <Button variant="contained" sx={{ mt: 2 }} startIcon={<AddIcon />} onClick={() => navigate('/manufacturer/create-batch')}>
                  Create your first batch
                </Button>
              </Box>
            ) : (
              <TableContainer>
                <Table>
                  <TableHead>
                    <TableRow>
                      <TableCell><strong>Batch ID</strong></TableCell>
                      <TableCell><strong>Status</strong></TableCell>
                      <TableCell><strong>Quantity</strong></TableCell>
                      <TableCell><strong>Facility</strong></TableCell>
                      <TableCell align="right"><strong>Actions</strong></TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {batches.slice(0, 10).map((batch) => (
                      <TableRow
                        key={batch.batchId}
                        hover
                        sx={{ '&:last-child td, &:last-child th': { border: 0 } }}
                      >
                        <TableCell>
                          <Typography variant="body1" fontWeight="bold" fontFamily="monospace">
                            {formatBatchId(batch.batchId)}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <Chip
                            label={batch.status}
                            color={getStatusColor(batch.status)}
                            size="small"
                          />
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2">
                            {formatQuantity(batch.quantity)} units
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2" color="text.secondary">
                            {batch.manufacturingFacility}
                          </Typography>
                        </TableCell>
                        <TableCell align="right">
                          <IconButton size="small" color="primary" onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/manufacturer/batch/${batch.batchId}`);
                          }}>
                            <ViewIcon />
                          </IconButton>
                          {!['Recalled', 'Expired', 'Dispensed'].includes(batch.status) && (
                            <IconButton size="small" color="error" title="Initiate recall" onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/recall/initiate/${batch.productId}`);
                            }}>
                              <WarningIcon />
                            </IconButton>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        {/* Blockchain Info */}
        <div className="blockchain-info">
          <div className="info-item">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>
            </svg>
            <span>Connected to Blockchain</span>
          </div>
          <div className="info-item">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z"/>
            </svg>
            <span>Current Block: #{currentBlock}</span>
          </div>
        </div>
      </Container>
    </Box>
  );
};

export default ManufacturerDashboard;

