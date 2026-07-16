// ============================================
// src/App.tsx (Updated with routing)
// ============================================

import React, { useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import theme from './theme';
import { BlockchainProvider, useBlockchain } from './contexts/BlockChainContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { OrganizationType, WS_URL } from './utils/constants';
import PublicVerificationPage from './pages/PublicVerificationPage';
import ManufacturerDashboard from './components/manufacturer/ManufacturerDashboard'
import {
  Box,
  Container,
  Typography,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Alert,
  Chip,
  Stack,
} from '@mui/material';
import Login from './components/Auth/Login';
import RegisterProduct from './components/manufacturer/RegisterProduct';
import CreateBatch from './components/manufacturer/CreateBatch';
import BatchDetails from './components/manufacturer/BatchDetails';
import DistributorDashboard from './components/distributor/DistributorDashboard';
import PharmacyDashboard from './components/pharmacy/PharmacyDashboard';
import InitiateTransfer from './components/manufacturer/InitiateTransfer';
import IncomingTransfers from './components/distributor/IncomingTransfers';
import AcceptTransfer from './components/distributor/AcceptTransfer';
import DistributorInventory from './components/distributor/DistributorInventory';
import DistributorBatchDetails from './components/distributor/DistributorBatchDetails';
import DistributorTransfer from './components/distributor/DistributorTransfer';
import VerifyAndDispense from './components/pharmacy/VerifyAndDispense';
import PharmacyIncomingTransfers from './components/pharmacy/PharmacyIncomingTransfers';
import PharmacyInventory from './components/pharmacy/PharmacyInventory';
import PharmacyBatchDetails from './components/pharmacy/PharmacyBatchDetails';
import ColdChainMonitor from './pages/Monitor';
import RegulatorDashboard from './components/regulator/RegulatorDashboard';
import InitiateRecall from './components/manufacturer/InitiateRecall';

// Protected Route Component
const ProtectedRoute: React.FC<{ 
  children: React.ReactNode;
  allowedRoles?: OrganizationType[];
}> = ({ children, allowedRoles }) => {
  const { selectedAccount, organization, isLoadingOrg } = useAuth();
  const { isConnected } = useBlockchain();

  // Wait for blockchain connection
  if (!isConnected) {
    return (
      <div style={{ 
        display: 'flex', 
        justifyContent: 'center', 
        alignItems: 'center', 
        minHeight: '100vh',
        flexDirection: 'column',
        gap: '16px'
      }}>
        <div style={{
          width: '48px',
          height: '48px',
          border: '4px solid #f3f4f6',
          borderTopColor: '#667eea',
          borderRadius: '50%',
          animation: 'spin 0.8s linear infinite'
        }}></div>
        <p style={{ color: '#6b7280', fontSize: '16px' }}>Connecting to blockchain...</p>
      </div>
    );
  }

  // Wait for organization loading
  if (isLoadingOrg) {
    return (
      <div style={{ 
        display: 'flex', 
        justifyContent: 'center', 
        alignItems: 'center', 
        minHeight: '100vh',
        flexDirection: 'column',
        gap: '16px'
      }}>
        <div style={{
          width: '48px',
          height: '48px',
          border: '4px solid #f3f4f6',
          borderTopColor: '#667eea',
          borderRadius: '50%',
          animation: 'spin 0.8s linear infinite'
        }}></div>
        <p style={{ color: '#6b7280', fontSize: '16px' }}>Loading organization data...</p>
      </div>
    );
  }

  // Redirect to login if not authenticated
  // if ((!selectedAccount || !organization)) {
  //   console.warn(selectedAccount, organization, isLoadingOrg)
  //   return <Navigate to="/login" replace />;
  // }

  // Check if organization is active
  if (organization?.status !== 'Active') {
    console.log({status: organization})
    return (
      <div style={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        minHeight: '100vh',
        padding: '20px'
      }}>
        <div style={{
          maxWidth: '500px',
          background: '#fef2f2',
          border: '2px solid #fca5a5',
          borderRadius: '12px',
          padding: '32px',
          textAlign: 'center'
        }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>⚠️</div>
          <h2 style={{ color: '#991b1b', marginBottom: '12px' }}>Organization Suspended</h2>
          <p style={{ color: '#7f1d1d', lineHeight: '1.6' }}>
            Your organization has been suspended. Please contact your administrator for more information.
          </p>
          <button
            onClick={() => window.location.href = '/login'}
            style={{
              marginTop: '24px',
              padding: '12px 24px',
              background: '#667eea',
              color: 'white',
              border: 'none',
              borderRadius: '8px',
              fontSize: '14px',
              fontWeight: '600',
              cursor: 'pointer'
            }}
          >
            Back to Login
          </button>
        </div>
      </div>
    );
  }

  // Check role-based access
  if (allowedRoles && !allowedRoles.includes(organization.orgType)) {
    return (
      <div style={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        minHeight: '100vh',
        padding: '20px'
      }}>
        <div style={{
          maxWidth: '500px',
          background: '#fef2f2',
          border: '2px solid #fca5a5',
          borderRadius: '12px',
          padding: '32px',
          textAlign: 'center'
        }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>🚫</div>
          <h2 style={{ color: '#991b1b', marginBottom: '12px' }}>Access Denied</h2>
          <p style={{ color: '#7f1d1d', lineHeight: '1.6' }}>
            You don't have permission to access this page. Your organization type is: <strong>{organization.orgType}</strong>
          </p>
          <button
            onClick={() => window.history.back()}
            style={{
              marginTop: '24px',
              padding: '12px 24px',
              background: '#667eea',
              color: 'white',
              border: 'none',
              borderRadius: '8px',
              fontSize: '14px',
              fontWeight: '600',
              cursor: 'pointer'
            }}
          >
            Go Back
          </button>
        </div>
      </div>
    );
  }

  if (selectedAccount && organization) return <>{children}</>;
};

const AppContent: React.FC = () => {
  const { connect, isConnected, isConnecting } = useBlockchain();

  useEffect(() => {
    if (!isConnected && !isConnecting) {
      connect(WS_URL).catch(console.error);
    }
  }, [isConnected, isConnecting, connect]);

  return (
    <Router>
      <Routes>
        {/* built */}
        <Route path="/login" element={<Login />} />
        <Route path="/verify/:batchId" element={<PublicVerificationPage />} />
        <Route path="/verify" element={<PublicVerificationPage />} />


        <Route path="/manufacturer/dashboard" element={
          <ProtectedRoute allowedRoles={[OrganizationType.Manufacturer]}>
            <ManufacturerDashboard />
          </ProtectedRoute>
        } />

        <Route path="/manufacturer/register-product" element={
          <ProtectedRoute allowedRoles={[OrganizationType.Manufacturer]}>
            <RegisterProduct />
          </ProtectedRoute>
        } />

        <Route path="/manufacturer/create-batch" element={
          <ProtectedRoute allowedRoles={[OrganizationType.Manufacturer]}>
            <CreateBatch />
          </ProtectedRoute>
        } />

        <Route path="/manufacturer/batch/:batchId" element={
          <ProtectedRoute allowedRoles={[OrganizationType.Manufacturer]}>
            <BatchDetails />
          </ProtectedRoute>
        } />

        <Route 
          path="/manufacturer/batch/:batchId/transfer" 
          element={
            <ProtectedRoute allowedRoles={[OrganizationType.Manufacturer]}>
              <InitiateTransfer />
            </ProtectedRoute>
          } 
        />

        {/* haven't built */}

        {/* Distributor Routes */}
        <Route 
          path="/distributor/dashboard" 
          element={
            <ProtectedRoute allowedRoles={[OrganizationType.Distributor]}>
              <DistributorDashboard />
            </ProtectedRoute>
          } 
        />

        <Route 
          path="/distributor/transfers/pending" 
          element={
            <ProtectedRoute allowedRoles={[OrganizationType.Distributor]}>
              <IncomingTransfers />
            </ProtectedRoute>
          } 
        />

        <Route 
          path="/distributor/transfers/:transferId/accept" 
          element={
            <ProtectedRoute allowedRoles={[OrganizationType.Distributor]}>
              <AcceptTransfer />
            </ProtectedRoute>
          } 
        />

        <Route 
          path="/distributor/inventory" 
          element={
            <ProtectedRoute allowedRoles={[OrganizationType.Distributor]}>
              <DistributorInventory />
            </ProtectedRoute>
          } 
        />

        <Route 
          path="/distributor/batch/:batchId" 
          element={
            <ProtectedRoute allowedRoles={[OrganizationType.Distributor]}>
              <DistributorBatchDetails />
            </ProtectedRoute>
          } 
        />

        <Route 
          path="/distributor/batch/:batchId/transfer" 
          element={
            <ProtectedRoute allowedRoles={[OrganizationType.Distributor]}>
              <DistributorTransfer />
            </ProtectedRoute>
          } 
        />

        

        {/* Pharmacy Routes */}
        <Route 
          path="/pharmacy/dashboard" 
          element={
            <ProtectedRoute allowedRoles={[OrganizationType.Pharmacy]}>
              <PharmacyDashboard />
            </ProtectedRoute>
          } 
        />

        <Route 
          path="/pharmacy/verify" 
          element={
            <ProtectedRoute allowedRoles={[OrganizationType.Pharmacy]}>
              <VerifyAndDispense />
            </ProtectedRoute>
          } 
        />

        <Route 
          path="/pharmacy/transfers/pending" 
          element={
            <ProtectedRoute allowedRoles={[OrganizationType.Pharmacy]}>
              <PharmacyIncomingTransfers />
            </ProtectedRoute>
          } 
        />

        <Route 
          path="/pharmacy/transfers/:transferId/accept" 
          element={
            <ProtectedRoute allowedRoles={[OrganizationType.Pharmacy]}>
              <AcceptTransfer />
            </ProtectedRoute>
          } 
        />

        <Route 
          path="/pharmacy/batch/:batchId" 
          element={
            <ProtectedRoute allowedRoles={[OrganizationType.Pharmacy]}>
              <PharmacyBatchDetails />
            </ProtectedRoute>
          } 
        />

        <Route 
          path="/pharmacy/inventory" 
          element={
            <ProtectedRoute allowedRoles={[OrganizationType.Pharmacy]}>
              <PharmacyInventory />
            </ProtectedRoute>
          } 
        />

        <Route
          path="coldchain/batch/:batchId"
          element={
            <ProtectedRoute allowedRoles={[OrganizationType.Pharmacy, OrganizationType.Distributor, OrganizationType.Manufacturer, OrganizationType.Regulator]}>
              <ColdChainMonitor />
            </ProtectedRoute>
          }
        />

        {/* Regulator Routes */}
        <Route
          path="/regulator/dashboard"
          element={
            <ProtectedRoute allowedRoles={[OrganizationType.Regulator]}>
              <RegulatorDashboard />
            </ProtectedRoute>
          }
        />

        {/* Recall initiation - manufacturers (own products) and regulators (any product) */}
        <Route
          path="/recall/initiate/:productId"
          element={
            <ProtectedRoute allowedRoles={[OrganizationType.Manufacturer, OrganizationType.Regulator]}>
              <InitiateRecall />
            </ProtectedRoute>
          }
        />
        
        <Route path="/" element={<Navigate to="/login" replace />} />
        {/* <Route path="*" element={<Navigate to="/login" replace />} /> */}
        {/* Additional routes will go here */}
      </Routes>
    </Router>
  );
};

const ConnectionTest: React.FC = () => {
  const { isConnected, isConnecting, connect, currentBlock, error } = useBlockchain();
  const { enableExtension, accounts, selectedAccount, selectAccount, organization, isLoadingOrg } = useAuth();
  const [hasTriedExtension, setHasTriedExtension] = useState(false);

  useEffect(() => {
    if (!isConnected && !isConnecting) {
      connect(WS_URL).catch(console.error);
    }
  }, [isConnected, isConnecting, connect]);

  useEffect(() => {
    if (!hasTriedExtension) {
      enableExtension().catch(console.error);
      setHasTriedExtension(true);
    }
  }, [hasTriedExtension, enableExtension]);

  return (
    <Container maxWidth="md" sx={{ mt: 4 }}>
      <Typography variant="h3" component="h1" gutterBottom>
        Pharmaceutical Supply Chain
      </Typography>
      <Typography variant="subtitle1" color="text.secondary" gutterBottom>
        Foundation Test - TypeScript Services & Contexts
      </Typography>

      <Stack spacing={3} sx={{ mt: 4 }}>
        <Card>
          <CardContent>
            <Typography variant="h6" gutterBottom>
              Blockchain Connection
            </Typography>
            
            {isConnecting && (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                <CircularProgress size={20} />
                <Typography>Connecting to blockchain...</Typography>
              </Box>
            )}

            {error && (
              <Alert severity="error" sx={{ mt: 2 }}>
                Connection Error: {error}
              </Alert>
            )}

            {isConnected && (
              <>
                <Alert severity="success" sx={{ mb: 2 }}>
                  Connected to blockchain
                </Alert>
                <Stack spacing={1}>
                  <Typography variant="body2">
                    <strong>WebSocket:</strong> {WS_URL}
                  </Typography>
                  <Typography variant="body2">
                    <strong>Current Block:</strong> #{currentBlock}
                  </Typography>
                  <Chip 
                    label="✓ Connected" 
                    color="success" 
                    size="small" 
                    sx={{ alignSelf: 'flex-start', mt: 1 }}
                  />
                </Stack>
              </>
            )}
          </CardContent>
        </Card>

        {isConnected && (
          <Card>
            <CardContent>
              <Typography variant="h6" gutterBottom>
                Account Selection
              </Typography>

              {accounts.length === 0 && (
                <Alert severity="info">
                  No accounts found. Please install Polkadot.js extension and create an account.
                </Alert>
              )}

              {accounts.length > 0 && !selectedAccount && (
                <>
                  <Typography variant="body2" gutterBottom>
                    Select an account to continue:
                  </Typography>
                  <Stack spacing={1} sx={{ mt: 2 }}>
                    {accounts.map((account:any) => (
                      <Button
                        key={account.address}
                        variant="outlined"
                        onClick={() => selectAccount(account)}
                        sx={{ justifyContent: 'flex-start', textAlign: 'left' }}
                      >
                        <Box>
                          <Typography variant="body2" sx={{ fontWeight: 500 }}>
                            {account.meta.name || 'Unnamed Account'}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {account.address.slice(0, 10)}...{account.address.slice(-8)}
                          </Typography>
                        </Box>
                      </Button>
                    ))}
                  </Stack>
                </>
              )}

              {selectedAccount && (
                <>
                  <Alert severity="success" sx={{ mb: 2 }}>
                    Account Selected
                  </Alert>
                  <Stack spacing={1}>
                    <Typography variant="body2">
                      <strong>Name:</strong> {selectedAccount.meta.name || 'Unnamed'}
                    </Typography>
                    <Typography variant="body2">
                      <strong>Address:</strong> {selectedAccount.address}
                    </Typography>
                  </Stack>
                </>
              )}
            </CardContent>
          </Card>
        )}

        {selectedAccount && (
          <Card>
            <CardContent>
              <Typography variant="h6" gutterBottom>
                Organization Information
              </Typography>

              {isLoadingOrg && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <CircularProgress size={20} />
                  <Typography>Loading organization...</Typography>
                </Box>
              )}

              {!isLoadingOrg && !organization && (
                <Alert severity="warning">
                  This account is not registered with any organization.
                </Alert>
              )}

              {organization && (
                <>
                  <Alert severity="success" sx={{ mb: 2 }}>
                    Organization Found
                  </Alert>
                  <Stack spacing={1}>
                    <Typography variant="body2">
                      <strong>Organization:</strong> {organization.name}
                    </Typography>
                    <Typography variant="body2">
                      <strong>Type:</strong> {organization.orgType}
                    </Typography>
                    <Typography variant="body2">
                      <strong>Status:</strong> {organization.status}
                    </Typography>
                    <Chip 
                      label={organization.orgType}
                      color="primary" 
                      size="small" 
                      sx={{ alignSelf: 'flex-start', mt: 1 }}
                    />
                  </Stack>
                </>
              )}
            </CardContent>
          </Card>
        )}

        {isConnected && selectedAccount && organization && (
          <Card sx={{ bgcolor: 'success.main', color: 'success.contrastText' }}>
            <CardContent>
              <Typography variant="h6" gutterBottom>
                ✓ Foundation Setup Complete
              </Typography>
              <Typography variant="body2">
                All services and contexts are working correctly. Ready to build UI components!
              </Typography>
            </CardContent>
          </Card>
        )}
      </Stack>
    </Container>
  );
};


const App: React.FC = () => {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <BlockchainProvider>
        <AuthProvider>
          <AppContent />
        </AuthProvider>
      </BlockchainProvider>
    </ThemeProvider>
  );
};

export default App;

// Add global styles for animations
const globalStyles = `
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
`;

// Inject global styles
if (typeof document !== 'undefined') {
  const styleElement = document.createElement('style');
  styleElement.textContent = globalStyles;
  document.head.appendChild(styleElement);
}