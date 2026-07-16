// ============================================
// src/components/Auth/Login.tsx
// Updated to handle session restoration and auto-redirect
// ============================================

import React, { useEffect, useState } from 'react';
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
  Divider,
} from '@mui/material';
import {
  AccountCircle,
  LocalPharmacy,
  Business,
  LocalShipping,
  Gavel,
} from '@mui/icons-material';
import { useAuth } from '../../contexts/AuthContext';
import { useBlockchain } from '../../contexts/BlockChainContext';
import { OrganizationType } from '../../types';

const Login: React.FC = () => {
  const navigate = useNavigate();
  const { isConnected } = useBlockchain();
  const { 
    accounts, 
    selectedAccount, 
    organization, 
    isLoadingOrg, 
    enableExtension, 
    selectAccount 
  } = useAuth();

  console.log({accounts})

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Auto-redirect if already logged in
  useEffect(() => {
    if (selectedAccount && organization && !isLoadingOrg) {
      const route = getRouteForRole(organization.orgType);
      navigate(route, { replace: true });
    }
  }, [selectedAccount, organization, isLoadingOrg, navigate]);

  // Load accounts on mount
  useEffect(() => {
    if (isConnected && accounts.length === 0) {
      handleLoadAccounts();
    }
  }, [isConnected]);

  const handleLoadAccounts = async () => {
    try {
      setLoading(true);
      setError(null);
      await enableExtension();
    } catch (err) {
      console.error('Error loading accounts:', err);
      setError(
        err instanceof Error 
          ? err.message 
          : 'Failed to load accounts. Please install Polkadot.js extension.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSelectAccount = async (account: any) => {
    try {
      setLoading(true);
      setError(null);
      await selectAccount(account);
      // Navigation will be handled by the useEffect above after organization loads
    } catch (err) {
      console.error('Error selecting account:', err);
      setError(err instanceof Error ? err.message : 'Failed to select account');
      setLoading(false);
    }
  };

  const getRouteForRole = (role: OrganizationType): string => {
    switch (role) {
      case OrganizationType.Manufacturer:
        return '/manufacturer/dashboard';
      case OrganizationType.Distributor:
        return '/distributor/dashboard';
      case OrganizationType.Pharmacy:
        return '/pharmacy/dashboard';
      case OrganizationType.Regulator:
        return '/regulator/dashboard';
      default:
        return '/';
    }
  };

  const getRoleIcon = (role: OrganizationType) => {
    switch (role) {
      case OrganizationType.Manufacturer:
        return <Business sx={{ fontSize: 40, color: 'primary.main' }} />;
      case OrganizationType.Distributor:
        return <LocalShipping sx={{ fontSize: 40, color: 'warning.main' }} />;
      case OrganizationType.Pharmacy:
        return <LocalPharmacy sx={{ fontSize: 40, color: 'success.main' }} />;
      case OrganizationType.Regulator:
        return <Gavel sx={{ fontSize: 40, color: 'error.main' }} />;
      default:
        return <AccountCircle sx={{ fontSize: 40 }} />;
    }
  };

  const getRoleColor = (role: OrganizationType): string => {
    switch (role) {
      case OrganizationType.Manufacturer:
        return 'primary.light';
      case OrganizationType.Distributor:
        return 'warning.light';
      case OrganizationType.Pharmacy:
        return 'success.light';
      case OrganizationType.Regulator:
        return 'error.light';
      default:
        return 'grey.100';
    }
  };

  // Show loading state during session restoration
  if (isLoadingOrg && selectedAccount) {
    return (
      <Container maxWidth="sm" sx={{ mt: 8 }}>
        <Card>
          <CardContent sx={{ textAlign: 'center', py: 6 }}>
            <CircularProgress size={60} sx={{ mb: 3 }} />
            <Typography variant="h5" gutterBottom>
              Restoring Session
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Loading your account information...
            </Typography>
          </CardContent>
        </Card>
      </Container>
    );
  }

  if (!isConnected) {
    return (
      <Container maxWidth="sm" sx={{ mt: 8 }}>
        <Card>
          <CardContent sx={{ textAlign: 'center', py: 6 }}>
            <CircularProgress size={60} sx={{ mb: 3 }} />
            <Typography variant="h5" gutterBottom>
              Connecting to Blockchain
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Please wait while we establish connection...
            </Typography>
          </CardContent>
        </Card>
      </Container>
    );
  }

  return (
    <Container maxWidth="sm" sx={{ mt: 8 }}>
      {/* Header */}
      <Box sx={{ textAlign: 'center', mb: 4 }}>
        <LocalPharmacy sx={{ fontSize: 80, color: 'primary.main', mb: 2 }} />
        <Typography variant="h3" gutterBottom>
          Pharmaceutical Supply Chain
        </Typography>
        <Typography variant="body1" color="text.secondary">
          Blockchain-powered medication tracking
        </Typography>
      </Box>

      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}

      <Card>
        <CardContent sx={{ p: 4 }}>
          <Typography variant="h5" gutterBottom>
            Sign In
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            Select your account to continue
          </Typography>

          <Divider sx={{ mb: 3 }} />

          {/* Load Accounts Button */}
          {accounts.length === 0 && (
            <Button
              variant="contained"
              size="large"
              fullWidth
              onClick={handleLoadAccounts}
              disabled={loading}
              startIcon={loading ? <CircularProgress size={20} color="inherit" /> : <AccountCircle />}
            >
              {loading ? 'Loading Accounts...' : 'Connect Wallet'}
            </Button>
          )}

          {/* Account Selection */}
          {accounts.length > 0 && (
            <Stack spacing={2}>
              {accounts.map((account) => (
                <Card
                  key={account.address}
                  variant="outlined"
                  sx={{
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                    '&:hover': {
                      borderColor: 'primary.main',
                      boxShadow: 2,
                    },
                  }}
                  onClick={() => handleSelectAccount(account)}
                >
                  <CardContent>
                    <Stack direction="row" spacing={2} alignItems="center">
                      <AccountCircle sx={{ fontSize: 40, color: 'primary.main' }} />
                      <Box sx={{ flexGrow: 1 }}>
                        <Typography variant="body1" fontWeight={500}>
                          {account.meta.name || 'Unnamed Account'}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {account.address.slice(0, 10)}...{account.address.slice(-8)}
                        </Typography>
                      </Box>
                    </Stack>
                  </CardContent>
                </Card>
              ))}
            </Stack>
          )}

          {/* Info Message */}
          {accounts.length === 0 && !loading && (
            <Alert severity="info" sx={{ mt: 3 }}>
              <Typography variant="body2">
                <strong>First time here?</strong>
                <br />
                Install the Polkadot.js browser extension and create an account to get started.
              </Typography>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* Features */}
      <Box sx={{ mt: 4, textAlign: 'center' }}>
        <Typography variant="h6" gutterBottom>
          Supported Roles
        </Typography>
        <Stack direction="row" spacing={2} justifyContent="center" sx={{ mt: 2 }}>
          <Box>
            <Business color="primary" sx={{ fontSize: 32 }} />
            <Typography variant="caption" display="block">
              Manufacturer
            </Typography>
          </Box>
          <Box>
            <LocalShipping color="warning" sx={{ fontSize: 32 }} />
            <Typography variant="caption" display="block">
              Distributor
            </Typography>
          </Box>
          <Box>
            <LocalPharmacy color="success" sx={{ fontSize: 32 }} />
            <Typography variant="caption" display="block">
              Pharmacy
            </Typography>
          </Box>
          <Box>
            <Gavel color="error" sx={{ fontSize: 32 }} />
            <Typography variant="caption" display="block">
              Regulator
            </Typography>
          </Box>
        </Stack>
      </Box>
    </Container>
  );
};

export default Login;

// src/components/auth/Login.tsx

// import React, { useEffect, useState } from 'react';
// import { useNavigate } from 'react-router-dom';
// import { useAuth } from '../../contexts/AuthContext';
// import { useBlockchain } from '../../contexts/BlockChainContext';
// import { InjectedAccountWithMeta } from '@polkadot/extension-inject/types';
// import { OrganizationType } from '../../types';
// import './Login.css';

// const Login: React.FC = () => {
//   const navigate = useNavigate();
//   const { 
//     accounts, 
//     selectedAccount, 
//     organization, 
//     isLoadingOrg,
//     extensionEnabled,
//     enableExtension,
//     selectAccount,
//   } = useAuth();
  
//   const { isConnected, connect, error: blockchainError } = useBlockchain();

//   const [selectedAccountAddress, setSelectedAccountAddress] = useState<string>('');
//   const [error, setError] = useState<string | null>(null);
//   const [isConnecting, setIsConnecting] = useState(false);
//   const [showInfo, setShowInfo] = useState(false);

//   // Connect to blockchain on mount
//   useEffect(() => {
//     const connectToBlockchain = async () => {
//       if (!isConnected) {
//         setIsConnecting(true);
//         try {
//           await connect();
//         } catch (err) {
//           console.error('Failed to connect to blockchain:', err);
//           setError('Failed to connect to blockchain. Make sure your node is running on ws://127.0.0.1:9944');
//         } finally {
//           setIsConnecting(false);
//         }
//       }
//     };

//     connectToBlockchain();
//   }, []);

//   // Handle wallet connection
//   const handleConnectWallet = async () => {
//     setError(null);
//     setShowInfo(false);

//     try {
//       const allAccounts = await enableExtension();
      
//       if (allAccounts.length === 0) {
//         setShowInfo(true);
//         setError('No accounts found. Please create an account in Polkadot.js extension.');
//         return;
//       }
//     } catch (err) {
//       console.error('Error enabling extension:', err);
//       setShowInfo(true);
//       setError('Failed to connect to Polkadot.js extension. Please install it first.');
//     }
//   };

//   // Handle account selection
//   const handleAccountChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
//     const address = e.target.value;
//     setSelectedAccountAddress(address);
//     setError(null);

//     if (!address) return;

//     const account = accounts.find(acc => acc.address === address);
//     if (account) {
//       try {
//         await selectAccount(account);
//       } catch (err) {
//         console.error('Error selecting account:', err);
//         setError('Failed to load organization data');
//       }
//     }
//   };

//   // Handle login
//   const handleLogin = async (e: React.FormEvent) => {
//     e.preventDefault();
//     setError(null);

//     if (!selectedAccount) {
//       setError('Please select an account');
//       return;
//     }

//     if (!organization) {
//       setError('No organization found for this account. Please register your organization first.');
//       return;
//     }

//     // Navigate to appropriate dashboard based on organization type
//     switch (organization.orgType) {
//       case OrganizationType.Manufacturer:
//         navigate('/manufacturer/dashboard');
//         break;
//       case OrganizationType.Distributor:
//         navigate('/distributor/dashboard');
//         break;
//       case OrganizationType.Pharmacy:
//         navigate('/pharmacy/dashboard');
//         break;
//       case OrganizationType.Regulator:
//         navigate('/regulator/dashboard');
//         break;
//       default:
//         setError('Unknown organization type');
//     }
//   };

//   const getOrgTypeLabel = (orgType: OrganizationType): string => {
//     const labels = {
//       [OrganizationType.Manufacturer]: '🏭 Manufacturer',
//       [OrganizationType.Distributor]: '🚚 Distributor',
//       [OrganizationType.Pharmacy]: '💊 Pharmacy',
//       [OrganizationType.Regulator]: '🏛️ Regulator',
//     };
//     return labels[orgType] || orgType;
//   };

//   const getStatusColor = (status: string): string => {
//     return status === 'Active' ? '#22c55e' : '#ef4444';
//   };

//   return (
//     <div className="login-page">
//       <div className="login-container">
//         {/* Logo Section */}
//         <div className="logo-section">
//           <div className="logo-icon">
//             <svg viewBox="0 0 24 24">
//               <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-5 14h-4v-2h4v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z"/>
//             </svg>
//           </div>
//           <h1>Pharma Supply Chain</h1>
//           <p className="subtitle">Secure blockchain-powered pharmaceutical tracking</p>
//         </div>

//         {/* Connection Status */}
//         <div className={`connection-status ${isConnected ? 'connected' : 'disconnected'}`}>
//           <span className={`status-dot ${isConnected ? 'connected' : 'disconnected'}`}></span>
//           <span className={`status-text ${isConnected ? 'connected' : 'disconnected'}`}>
//             {isConnecting 
//               ? 'Connecting to blockchain...' 
//               : isConnected 
//                 ? 'Connected to blockchain' 
//                 : 'Not connected to blockchain'}
//           </span>
//         </div>

//         {/* Error Alert */}
//         {error && (
//           <div className="alert alert-error">
//             <strong>⚠️ Error:</strong> {error}
//           </div>
//         )}

//         {/* Info Alert */}
//         {showInfo && (
//           <div className="alert alert-info">
//             <strong>ℹ️ Info:</strong> Please install Polkadot.js extension and create/import an account.
//             <a 
//               href="https://polkadot.js.org/extension/" 
//               target="_blank" 
//               rel="noopener noreferrer"
//               style={{ color: '#1e40af', textDecoration: 'underline', marginLeft: '8px' }}
//             >
//               Get Extension
//             </a>
//           </div>
//         )}

//         {/* Blockchain Error */}
//         {blockchainError && (
//           <div className="alert alert-error">
//             <strong>⚠️ Blockchain Error:</strong> {blockchainError}
//           </div>
//         )}

//         {/* Login Form */}
//         <form onSubmit={handleLogin}>
//           {/* Step 1: Connect Wallet */}
//           {!extensionEnabled && (
//             <div className="form-section">
//               <button
//                 type="button"
//                 onClick={handleConnectWallet}
//                 className="btn-primary"
//                 disabled={!isConnected || isConnecting}
//               >
//                 {!isConnected 
//                   ? 'Waiting for blockchain connection...' 
//                   : '🔌 Connect Polkadot Wallet'}
//               </button>
//               <p className="help-text">
//                 Connect your Polkadot.js wallet to continue
//               </p>
//             </div>
//           )}

//           {/* Step 2: Select Account */}
//           {extensionEnabled && accounts.length > 0 && (
//             <div className="form-group">
//               <label htmlFor="accountSelect">
//                 Select Your Account
//                 <span className="required">*</span>
//               </label>
//               <select
//                 id="accountSelect"
//                 value={selectedAccountAddress}
//                 onChange={handleAccountChange}
//                 required
//                 disabled={isLoadingOrg}
//                 className="form-control"
//               >
//                 <option value="">-- Select an account --</option>
//                 {accounts.map((account) => (
//                   <option key={account.address} value={account.address}>
//                     {account.meta.name || 'Unnamed Account'} ({account.address.slice(0, 6)}...{account.address.slice(-4)})
//                   </option>
//                 ))}
//               </select>
//               <p className="help-text">
//                 {accounts.length} account{accounts.length !== 1 ? 's' : ''} found in your wallet
//               </p>
//             </div>
//           )}

//           {/* Step 3: Show Organization Info */}
//           {selectedAccount && (
//             <div className="form-group">
//               <label>Organization Information</label>
//               {isLoadingOrg ? (
//                 <div className="loading-org">
//                   <div className="spinner"></div>
//                   <span>Loading organization data...</span>
//                 </div>
//               ) : organization ? (
//                 <div className="org-info-card">
//                   <div className="org-info-header">
//                     <div className="org-icon">
//                       {organization.orgType === OrganizationType.Manufacturer && '🏭'}
//                       {organization.orgType === OrganizationType.Distributor && '🚚'}
//                       {organization.orgType === OrganizationType.Pharmacy && '💊'}
//                       {organization.orgType === OrganizationType.Regulator && '🏛️'}
//                     </div>
//                     <div className="org-details">
//                       <h3>{organization.name}</h3>
//                       <p className="org-type">{getOrgTypeLabel(organization.orgType)}</p>
//                     </div>
//                   </div>
//                   <div className="org-meta">
//                     <div className="org-meta-item">
//                       <span className="label">Org ID:</span>
//                       <span className="value">#{organization.orgId}</span>
//                     </div>
//                     <div className="org-meta-item">
//                       <span className="label">Status:</span>
//                       <span 
//                         className="value status-badge"
//                         style={{ 
//                           color: getStatusColor(organization.status),
//                           fontWeight: 'bold'
//                         }}
//                       >
//                         ● {organization.status}
//                       </span>
//                     </div>
//                   </div>
//                 </div>
//               ) : (
//                 <div className="no-org-card">
//                   <div className="no-org-icon">⚠️</div>
//                   <h4>No Organization Found</h4>
//                   <p>This account is not registered with any organization.</p>
//                   <p className="help-text">
//                     Please contact your system administrator to register your organization.
//                   </p>
//                 </div>
//               )}
//             </div>
//           )}

//           {/* Step 4: Login Button */}
//           {selectedAccount && organization && (
//             <button
//               type="submit"
//               className="btn-primary"
//               disabled={isLoadingOrg || organization.status !== 'Active'}
//             >
//               {organization.status !== 'Active' 
//                 ? '❌ Organization Suspended' 
//                 : '✅ Login to Dashboard'}
//             </button>
//           )}
//         </form>

//         {/* Help Section */}
//         {extensionEnabled && accounts.length === 0 && (
//           <div className="help-section">
//             <h4>No Accounts Found</h4>
//             <p>You need to create or import an account in Polkadot.js extension.</p>
//             <ol>
//               <li>Click the Polkadot.js extension icon in your browser</li>
//               <li>Click the "+" button to create a new account</li>
//               <li>Follow the setup instructions</li>
//               <li>Refresh this page</li>
//             </ol>
//           </div>
//         )}

//         {/* Footer */}
//         <div className="login-footer">
//           <p>Need help? <a href="/docs">View Documentation</a></p>
//         </div>
//       </div>
//     </div>
//   );
// };

// export default Login;