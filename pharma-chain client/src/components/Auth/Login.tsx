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