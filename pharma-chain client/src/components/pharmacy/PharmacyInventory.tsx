// ============================================
// src/components/pharmacy/PharmacyInventory.tsx
// Inventory view for pharmacies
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
  TextField,
  InputAdornment,
  MenuItem,
  Select,
  FormControl,
  InputLabel,
} from '@mui/material';
import {
  Inventory2,
  QrCodeScanner,
  Visibility,
  Search,
  FilterList,
} from '@mui/icons-material';
import { useAuth } from '../../contexts/AuthContext';
import pharmaProductService from '../../services/pharmaProduct';
import { Batch, BatchStatus, DrugProduct } from '../../types';

const PharmacyInventory: React.FC = () => {
  const navigate = useNavigate();
  const { organization } = useAuth();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [products, setProducts] = useState<Map<number, DrugProduct>>(new Map());

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<BatchStatus | 'all'>('all');

  useEffect(() => {
    loadInventory();
  }, [organization]);

  const loadInventory = async () => {
    if (!organization) return;

    try {
      setLoading(true);
      setError(null);

      const batchData = await pharmaProductService.getBatchesByCustodian(organization.orgId);
      setBatches(batchData);

      // Load product details for each batch
      const productMap = new Map<number, DrugProduct>();
      const uniqueProductIds = [...new Set(batchData.map(b => b.productId))];

      await Promise.all(
        uniqueProductIds.map(async (productId) => {
          const product = await pharmaProductService.getProduct(productId);
          if (product) {
            productMap.set(productId, product);
          }
        })
      );

      setProducts(productMap);
    } catch (err) {
      console.error('Error loading inventory:', err);
      setError(err instanceof Error ? err.message : 'Failed to load inventory');
    } finally {
      setLoading(false);
    }
  };

  const getStatusColor = (status: BatchStatus): 'default' | 'warning' | 'error' | 'success' | 'info' => {
    switch (status) {
      case 'Active':
        return 'success';
      case 'InTransit':
        return 'warning';
      case 'Dispensed':
        return 'info';
      case 'Recalled':
      case 'Quarantined':
        return 'error';
      default:
        return 'default';
    }
  };

  const filteredBatches = batches.filter(batch => {
    const product = products.get(batch.productId);
    const matchesSearch =
      !searchQuery ||
      batch.batchId.toString().includes(searchQuery) ||
      product?.genericName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      product?.brandName.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesStatus = statusFilter === 'all' || batch.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  if (loading) {
    return (
      <Container maxWidth="lg" sx={{ mt: 4, textAlign: 'center' }}>
        <CircularProgress />
        <Typography sx={{ mt: 2 }}>Loading inventory...</Typography>
      </Container>
    );
  }

  return (
    <Container maxWidth="lg" sx={{ mt: 4, mb: 4 }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
        <Box>
          <Typography variant="h4" gutterBottom>
            Medication Inventory
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Batches currently in your custody
          </Typography>
        </Box>
        <Button
          variant="outlined"
          startIcon={<Inventory2 />}
          onClick={loadInventory}
        >
          Refresh
        </Button>
      </Stack>

      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}

      {/* Filters */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              placeholder="Search by Batch ID or Product Name"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <Search />
                  </InputAdornment>
                ),
              }}
              sx={{ flexGrow: 1 }}
            />
            <FormControl sx={{ minWidth: 200 }}>
              <InputLabel>Status Filter</InputLabel>
              <Select
                value={statusFilter}
                label="Status Filter"
                onChange={(e) => setStatusFilter(e.target.value as BatchStatus | 'all')}
                startAdornment={
                  <InputAdornment position="start">
                    <FilterList />
                  </InputAdornment>
                }
              >
                <MenuItem value="all">All Statuses</MenuItem>
                <MenuItem value="Active">Active</MenuItem>
                <MenuItem value="InTransit">In Transit</MenuItem>
                <MenuItem value="Dispensed">Dispensed</MenuItem>
                <MenuItem value="Quarantined">Quarantined</MenuItem>
                <MenuItem value="Recalled">Recalled</MenuItem>
              </Select>
            </FormControl>
          </Stack>
        </CardContent>
      </Card>

      {/* Inventory Table */}
      {filteredBatches.length === 0 ? (
        <Card>
          <CardContent sx={{ textAlign: 'center', py: 6 }}>
            <Inventory2 sx={{ fontSize: 60, color: 'text.secondary', mb: 2 }} />
            <Typography variant="h6" gutterBottom>
              No Batches Found
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {batches.length === 0
                ? 'You currently have no batches in your custody.'
                : 'No batches match your search criteria.'}
            </Typography>
          </CardContent>
        </Card>
      ) : (
        <TableContainer component={Paper}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Batch ID</TableCell>
                <TableCell>Product</TableCell>
                <TableCell>Quantity</TableCell>
                <TableCell>Manufacturing Date</TableCell>
                <TableCell>Expiration Date</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {filteredBatches.map((batch) => {
                const product = products.get(batch.productId);
                return (
                  <TableRow key={batch.batchId} hover>
                    <TableCell>
                      <Typography variant="body2" fontWeight={500}>
                        #{batch.batchId}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      {product ? (
                        <Box>
                          <Typography variant="body2" fontWeight={500}>
                            {product.brandName}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {product.genericName} {product.strength}
                          </Typography>
                        </Box>
                      ) : (
                        <Typography variant="body2" color="text.secondary">
                          Loading...
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>{batch.quantity} units</TableCell>
                    <TableCell>
                      Block #{batch.manufacturingDate}
                    </TableCell>
                    <TableCell>
                      Block #{batch.expirationDate}
                    </TableCell>
                    <TableCell>
                      <Chip
                        label={batch.status}
                        color={getStatusColor(batch.status) as any}
                        size="small"
                      />
                    </TableCell>
                    <TableCell align="right">
                      <Stack direction="row" spacing={1} justifyContent="flex-end">
                        <Tooltip title="View Details">
                          <IconButton
                            size="small"
                            onClick={() => navigate(`/pharmacy/batch/${batch.batchId}`)}
                          >
                            <Visibility />
                          </IconButton>
                        </Tooltip>
                        {batch.status === 'Active' && (
                          <Tooltip title="Verify & Dispense">
                            <IconButton
                              size="small"
                              color="success"
                              onClick={() => navigate(`/pharmacy/verify?batchId=${batch.batchId}`)}
                            >
                              <QrCodeScanner />
                            </IconButton>
                          </Tooltip>
                        )}
                      </Stack>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {/* Summary Card */}
      <Card sx={{ mt: 3 }}>
        <CardContent>
          <Typography variant="h6" gutterBottom>
            Inventory Summary
          </Typography>
          <Stack direction="row" spacing={4} flexWrap="wrap" useFlexGap>
            <Box>
              <Typography variant="h4" color="primary.main">
                {batches.length}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Total Batches
              </Typography>
            </Box>
            <Box>
              <Typography variant="h4" color="success.main">
                {batches.filter(b => b.status === 'Active').length}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Active
              </Typography>
            </Box>
            <Box>
              <Typography variant="h4" color="info.main">
                {batches.filter(b => b.status === 'Dispensed').length}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Dispensed
              </Typography>
            </Box>
            <Box>
              <Typography variant="h4" color="warning.main">
                {batches.filter(b => b.status === 'InTransit').length}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                In Transit
              </Typography>
            </Box>
            <Box>
              <Typography variant="h4" color="error.main">
                {batches.filter(b => b.status === 'Quarantined' || b.status === 'Recalled').length}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Issues
              </Typography>
            </Box>
          </Stack>
        </CardContent>
      </Card>
    </Container>
  );
};

export default PharmacyInventory;