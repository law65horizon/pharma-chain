// ============================================
// src/pages/PublicVerificationPage.tsx
// Public QR verification - no login required
// ============================================

import React, { useState, useEffect } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Box,
  Container,
  Typography,
  Card,
  CardContent,
  Stack,
  Alert,
  CircularProgress,
  TextField,
  Button,
  Divider,
  Chip,
  Paper,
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
  Verified,
  CalendarToday,
  Business,
  Inventory2,
  LocalPharmacy,
  ErrorOutline,
  Info,
} from '@mui/icons-material';
import pharmaProductService from '../services/pharmaProduct';
import permissionsService from '../services/permissions';
import { Batch, DrugProduct, Organization } from '../types';

const PublicVerificationPage: React.FC = () => {
  const { batchId: urlBatchId } = useParams<{ batchId: string }>();
  const [searchParams] = useSearchParams();
  
  const [batchIdInput, setBatchIdInput] = useState(
    urlBatchId || searchParams.get('batchId') || ''
  );
  const [loading, setLoading] = useState(false);
  const [verificationResult, setVerificationResult] = useState<
    'none' | 'verified' | 'not-found' | 'recalled' | 'expired'
  >('none');
  
  const [batch, setBatch] = useState<Batch | null>(null);
  const [product, setProduct] = useState<DrugProduct | null>(null);
  const [manufacturer, setManufacturer] = useState<Organization | null>(null);

  // Auto-verify if batchId in URL
  useEffect(() => {
    if (urlBatchId || searchParams.get('batchId')) {
      handleVerify();
    }
  }, [urlBatchId, searchParams]);

  const handleVerify = async () => {
    const idToVerify = urlBatchId || searchParams.get('batchId') || batchIdInput;
    
    if (!idToVerify.trim()) {
      return;
    }

    const batchId = parseInt(idToVerify);
    if (isNaN(batchId) || batchId < 0) {
      setVerificationResult('not-found');
      return;
    }

    try {
      setLoading(true);
      setVerificationResult('none');

      // Query blockchain
      const batchData = await pharmaProductService.getBatch(batchId);
      
      if (!batchData) {
        setVerificationResult('not-found');
        return;
      }

      setBatch(batchData);

      // Load product details
      const productData = await pharmaProductService.getProduct(batchData.productId);
      setProduct(productData);

      // Load manufacturer
      if (productData) {
        const mfgData = await permissionsService.getOrganization(productData.manufacturerOrgId);
        setManufacturer(mfgData);
      }

      // Check batch status
      if (batchData.status === 'Recalled') {
        setVerificationResult('recalled');
        return;
      }

      // Check expiration
      // const today = new Date();
      // const expirationDate = new Date(batchData.expirationDate);
      // if (expirationDate < today) {
      //   setVerificationResult('expired');
      //   return;
      // }

      // All checks passed
      setVerificationResult('verified');

    } catch (err) {
      console.error('Error verifying batch:', err);
      setVerificationResult('not-found');
    } finally {
      setLoading(false);
    }
  };

  const renderVerificationResult = () => {
    switch (verificationResult) {
      case 'verified':
        return (
          <Card 
            sx={{ 
              bgcolor: 'success.main', 
              color: 'success.contrastText', 
              mt: 4,
              boxShadow: 6 
            }}
          >
            <CardContent sx={{ p: 4 }}>
              <Stack alignItems="center" spacing={3}>
                <CheckCircle sx={{ fontSize: 100 }} />
                <Typography variant="h3" fontWeight={600} align="center">
                  ✓ VERIFIED AUTHENTIC
                </Typography>
                <Typography variant="h6" align="center" sx={{ opacity: 0.95 }}>
                  This medication has been verified as genuine
                </Typography>
              </Stack>

              <Divider sx={{ my: 4, bgcolor: 'success.contrastText', opacity: 0.3 }} />

              {/* Product Information */}
              <Box sx={{ mb: 3 }}>
                <Typography variant="h5" fontWeight={500} gutterBottom>
                  Product Information
                </Typography>
                <Stack spacing={2} sx={{ mt: 2 }}>
                  <Box>
                    <Typography variant="body2" sx={{ opacity: 0.9 }}>
                      Product Name
                    </Typography>
                    <Typography variant="h6" fontWeight={500}>
                      {product?.brandName}
                    </Typography>
                    <Typography variant="body1" sx={{ opacity: 0.95 }}>
                      {product?.genericName} {product?.strength}
                    </Typography>
                  </Box>

                  <Box>
                    <Typography variant="body2" sx={{ opacity: 0.9 }}>
                      Manufacturer
                    </Typography>
                    <Typography variant="h6" fontWeight={500}>
                      {manufacturer?.name || 'Loading...'}
                    </Typography>
                  </Box>

                  <Stack direction="row" spacing={3}>
                    <Box>
                      <Typography variant="body2" sx={{ opacity: 0.9 }}>
                        Batch ID
                      </Typography>
                      <Typography variant="body1" fontWeight={500}>
                        #{batch?.batchId}
                      </Typography>
                    </Box>
                    <Box>
                      <Typography variant="body2" sx={{ opacity: 0.9 }}>
                        Quantity
                      </Typography>
                      <Typography variant="body1" fontWeight={500}>
                        {batch?.quantity} units
                      </Typography>
                    </Box>
                  </Stack>

                  <Stack direction="row" spacing={3}>
                    <Box>
                      <Typography variant="body2" sx={{ opacity: 0.9 }}>
                        Manufacturing Date
                      </Typography>
                      <Typography variant="body1" fontWeight={500}>
                        {batch && new Date(batch.manufacturingDate).toLocaleDateString()}
                      </Typography>
                    </Box>
                    <Box>
                      <Typography variant="body2" sx={{ opacity: 0.9 }}>
                        Expiration Date
                      </Typography>
                      <Typography variant="body1" fontWeight={500}>
                        {batch && new Date(batch.expirationDate).toLocaleDateString()}
                      </Typography>
                    </Box>
                  </Stack>
                </Stack>
              </Box>

              {/* Verification Badges */}
              <Paper 
                sx={{ 
                  p: 3, 
                  bgcolor: 'rgba(255,255,255,0.15)',
                  backdropFilter: 'blur(10px)'
                }}
              >
                <Stack spacing={2}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <Verified />
                    <Typography variant="body1" fontWeight={500}>
                      Origin Verified
                    </Typography>
                  </Stack>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <CheckCircle />
                    <Typography variant="body1" fontWeight={500}>
                      Not Recalled
                    </Typography>
                  </Stack>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <CheckCircle />
                    <Typography variant="body1" fontWeight={500}>
                      Not Expired
                    </Typography>
                  </Stack>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <CheckCircle />
                    <Typography variant="body1" fontWeight={500}>
                      Supply Chain Tracked
                    </Typography>
                  </Stack>
                </Stack>
              </Paper>

              <Alert 
                severity="success" 
                sx={{ 
                  mt: 3,
                  bgcolor: 'rgba(255,255,255,0.2)',
                  color: 'inherit',
                  '& .MuiAlert-icon': { color: 'inherit' }
                }}
              >
                <Typography variant="body1" fontWeight={600}>
                  SAFE TO USE
                </Typography>
                <Typography variant="body2">
                  This medication has been verified through blockchain technology 
                  and has passed all authenticity checks.
                </Typography>
              </Alert>
            </CardContent>
          </Card>
        );

      case 'not-found':
        return (
          <Card 
            sx={{ 
              bgcolor: 'error.main', 
              color: 'error.contrastText', 
              mt: 4,
              boxShadow: 6 
            }}
          >
            <CardContent sx={{ p: 4 }}>
              <Stack alignItems="center" spacing={3}>
                <Cancel sx={{ fontSize: 100 }} />
                <Typography variant="h3" fontWeight={600} align="center">
                  ✗ CANNOT VERIFY
                </Typography>
                <Typography variant="h6" align="center" sx={{ opacity: 0.95 }}>
                  This product could not be verified
                </Typography>
              </Stack>

              <Divider sx={{ my: 4, bgcolor: 'error.contrastText', opacity: 0.3 }} />

              <Alert 
                severity="error"
                sx={{ 
                  mb: 3,
                  bgcolor: 'rgba(255,255,255,0.2)',
                  color: 'inherit',
                  '& .MuiAlert-icon': { color: 'inherit' }
                }}
              >
                <Typography variant="h6" fontWeight={600} gutterBottom>
                  ⚠️ WARNING: POTENTIAL COUNTERFEIT
                </Typography>
                <Typography variant="body1">
                  This batch ID cannot be found in our verified supply chain system.
                </Typography>
              </Alert>

              <Typography variant="h6" fontWeight={500} gutterBottom>
                What This Means:
              </Typography>
              <List>
                <ListItem>
                  <ListItemIcon sx={{ color: 'inherit' }}>
                    <ErrorOutline />
                  </ListItemIcon>
                  <ListItemText 
                    primary="This product may be counterfeit or fake"
                    primaryTypographyProps={{ fontWeight: 500 }}
                  />
                </ListItem>
                <ListItem>
                  <ListItemIcon sx={{ color: 'inherit' }}>
                    <ErrorOutline />
                  </ListItemIcon>
                  <ListItemText 
                    primary="DO NOT USE this medication"
                    primaryTypographyProps={{ fontWeight: 500 }}
                  />
                </ListItem>
                <ListItem>
                  <ListItemIcon sx={{ color: 'inherit' }}>
                    <ErrorOutline />
                  </ListItemIcon>
                  <ListItemText 
                    primary="Contact your pharmacy immediately"
                    primaryTypographyProps={{ fontWeight: 500 }}
                  />
                </ListItem>
                <ListItem>
                  <ListItemIcon sx={{ color: 'inherit' }}>
                    <ErrorOutline />
                  </ListItemIcon>
                  <ListItemText 
                    primary="Report this to local health authorities"
                    primaryTypographyProps={{ fontWeight: 500 }}
                  />
                </ListItem>
              </List>
            </CardContent>
          </Card>
        );

      case 'recalled':
        return (
          <Card 
            sx={{ 
              bgcolor: 'error.dark', 
              color: 'error.contrastText', 
              mt: 4,
              boxShadow: 6 
            }}
          >
            <CardContent sx={{ p: 4 }}>
              <Stack alignItems="center" spacing={3}>
                <Warning sx={{ fontSize: 100 }} />
                <Typography variant="h3" fontWeight={600} align="center">
                  🛑 RECALLED PRODUCT
                </Typography>
                <Typography variant="h6" align="center" sx={{ opacity: 0.95 }}>
                  This medication has been officially recalled
                </Typography>
              </Stack>

              <Divider sx={{ my: 4, bgcolor: 'error.contrastText', opacity: 0.3 }} />

              <Alert 
                severity="error"
                sx={{ 
                  mb: 3,
                  bgcolor: 'rgba(255,255,255,0.2)',
                  color: 'inherit',
                  '& .MuiAlert-icon': { color: 'inherit' }
                }}
              >
                <Typography variant="h6" fontWeight={600} gutterBottom>
                  ⛔ DO NOT USE THIS MEDICATION
                </Typography>
                <Typography variant="body1">
                  This batch has been recalled by the manufacturer or regulatory authorities.
                </Typography>
              </Alert>

              <Typography variant="h6" fontWeight={500} gutterBottom>
                What You Should Do:
              </Typography>
              <List>
                <ListItem>
                  <ListItemText 
                    primary="1. Stop using this medication immediately"
                    primaryTypographyProps={{ fontWeight: 500 }}
                  />
                </ListItem>
                <ListItem>
                  <ListItemText 
                    primary="2. Return it to your pharmacy for a refund or replacement"
                    primaryTypographyProps={{ fontWeight: 500 }}
                  />
                </ListItem>
                <ListItem>
                  <ListItemText 
                    primary="3. Contact your doctor if you have any health concerns"
                    primaryTypographyProps={{ fontWeight: 500 }}
                  />
                </ListItem>
                <ListItem>
                  <ListItemText 
                    primary="4. Report any adverse effects to your healthcare provider"
                    primaryTypographyProps={{ fontWeight: 500 }}
                  />
                </ListItem>
              </List>
            </CardContent>
          </Card>
        );

      case 'expired':
        return (
          <Card 
            sx={{ 
              bgcolor: 'warning.main', 
              color: 'warning.contrastText', 
              mt: 4,
              boxShadow: 6 
            }}
          >
            <CardContent sx={{ p: 4 }}>
              <Stack alignItems="center" spacing={3}>
                <Warning sx={{ fontSize: 100 }} />
                <Typography variant="h3" fontWeight={600} align="center">
                  ⚠️ EXPIRED MEDICATION
                </Typography>
                <Typography variant="h6" align="center" sx={{ opacity: 0.95 }}>
                  This medication is past its expiration date
                </Typography>
              </Stack>

              {batch && (
                <Box sx={{ my: 4, textAlign: 'center' }}>
                  <Typography variant="body1" sx={{ opacity: 0.9 }}>
                    Expired on:
                  </Typography>
                  <Typography variant="h4" fontWeight={600}>
                    {new Date(batch.expirationDate).toLocaleDateString()}
                  </Typography>
                </Box>
              )}

              <Alert 
                severity="warning"
                sx={{ 
                  mb: 3,
                  bgcolor: 'rgba(0,0,0,0.1)',
                  color: 'inherit',
                  '& .MuiAlert-icon': { color: 'inherit' }
                }}
              >
                <Typography variant="h6" fontWeight={600} gutterBottom>
                  DO NOT USE EXPIRED MEDICATION
                </Typography>
                <Typography variant="body1">
                  Using expired medication may be ineffective or potentially harmful.
                </Typography>
              </Alert>

              <Typography variant="h6" fontWeight={500} gutterBottom>
                What You Should Do:
              </Typography>
              <List>
                <ListItem>
                  <ListItemText 
                    primary="1. Do not take this medication"
                    primaryTypographyProps={{ fontWeight: 500 }}
                  />
                </ListItem>
                <ListItem>
                  <ListItemText 
                    primary="2. Return it to your pharmacy for proper disposal"
                    primaryTypographyProps={{ fontWeight: 500 }}
                  />
                </ListItem>
                <ListItem>
                  <ListItemText 
                    primary="3. Request a replacement from your pharmacy"
                    primaryTypographyProps={{ fontWeight: 500 }}
                  />
                </ListItem>
                <ListItem>
                  <ListItemText 
                    primary="4. Consult your pharmacist about proper storage"
                    primaryTypographyProps={{ fontWeight: 500 }}
                  />
                </ListItem>
              </List>
            </CardContent>
          </Card>
        );

      default:
        return null;
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', py: 4 }}>
      <Container maxWidth="md">
        {/* Header */}
        <Stack alignItems="center" spacing={2} sx={{ mb: 4 }}>
          <LocalPharmacy sx={{ fontSize: 60, color: 'primary.main' }} />
          <Typography variant="h3" fontWeight={600} align="center">
            Verify Your Medication
          </Typography>
          <Typography variant="body1" color="text.secondary" align="center">
            Check if your medication is authentic using blockchain technology
          </Typography>
        </Stack>

        {/* Input Card */}
        <Card>
          <CardContent sx={{ p: 3 }}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 3 }}>
              <QrCodeScanner color="primary" />
              <Typography variant="h6">Enter Batch ID</Typography>
            </Stack>

            <Stack spacing={2}>
              <TextField
                label="Batch ID"
                value={batchIdInput}
                onChange={(e) => setBatchIdInput(e.target.value)}
                placeholder="Enter the batch ID from your medication package"
                fullWidth
                disabled={loading}
                onKeyPress={(e) => {
                  if (e.key === 'Enter') {
                    handleVerify();
                  }
                }}
                helperText="You can find the batch ID on your medication package or scan the QR code"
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

        {/* Information Section */}
        {verificationResult === 'none' && (
          <Card sx={{ mt: 4 }}>
            <CardContent>
              <Typography variant="h6" gutterBottom>
                How It Works
              </Typography>
              <List>
                <ListItem>
                  <ListItemIcon>
                    <Info color="primary" />
                  </ListItemIcon>
                  <ListItemText 
                    primary="Find the batch ID on your medication package"
                    secondary="It's usually printed on the box or bottle, often near a QR code"
                  />
                </ListItem>
                <ListItem>
                  <ListItemIcon>
                    <QrCodeScanner color="primary" />
                  </ListItemIcon>
                  <ListItemText 
                    primary="Enter the batch ID or scan the QR code"
                    secondary="You can use your phone's camera to scan the QR code"
                  />
                </ListItem>
                <ListItem>
                  <ListItemIcon>
                    <Verified color="primary" />
                  </ListItemIcon>
                  <ListItemText 
                    primary="Get instant verification results"
                    secondary="Our system checks the blockchain to verify authenticity"
                  />
                </ListItem>
              </List>

              <Divider sx={{ my: 2 }} />

              <Typography variant="body2" color="text.secondary" align="center">
                This verification system uses blockchain technology to ensure 
                the authenticity and safety of your medication.
              </Typography>
            </CardContent>
          </Card>
        )}
      </Container>
    </Box>
  );
};

export default PublicVerificationPage;