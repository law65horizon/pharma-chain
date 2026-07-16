// src/components/regulator/RegulatorDashboard.tsx
//
// Regulator role previously had no UI at all - no dashboard, no
// flag-for-inspection/release-quarantine/terminate-recall/acknowledge
// UI. This gives regulators the read-only "see everything" view plus
// the handful of write actions the chain reserves for them.

import React, { useEffect, useState, useCallback } from 'react';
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
  Tabs,
  Tab,
  Stack,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Avatar,
} from '@mui/material';
import {
  Gavel as GavelIcon,
  Warning as WarningIcon,
  CheckCircle as CheckIcon,
  Inventory as InventoryIcon,
  ReportProblem as ReportProblemIcon,
} from '@mui/icons-material';
import { useAuth } from '../../contexts/AuthContext';
import { useBlockchain } from '../../contexts/BlockChainContext';
import pharmaProductService from '../../services/pharmaProduct';
import recallService from '../../services/recall';
import { Batch, DrugProduct, RecallRecord, RecallNotification, BatchStatus } from '../../types';

const getStatusColor = (status: string) => {
  const colors: Record<string, any> = {
    Active: 'success',
    InTransit: 'info',
    Recalled: 'error',
    Quarantined: 'warning',
    Expired: 'default',
    Dispensed: 'default',
  };
  return colors[status] || 'default';
};

const getRecallStatusColor = (status: string) => {
  const colors: Record<string, any> = {
    Recalled: 'error',
    Completed: 'success',
    Terminated: 'default',
  };
  return colors[status] || 'default';
};

type ActionDialog =
  | { type: 'flag'; batch: Batch }
  | { type: 'release'; batch: Batch }
  | { type: 'terminate'; recall: RecallRecord }
  | null;

const RegulatorDashboard: React.FC = () => {
  const { organization, selectedAccount, logout } = useAuth();
  const { isConnected } = useBlockchain();

  const [products, setProducts] = useState<DrugProduct[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [recalls, setRecalls] = useState<RecallRecord[]>([]);
  const [notifications, setNotifications] = useState<RecallNotification[]>([]);
  const [tab, setTab] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [dialog, setDialog] = useState<ActionDialog>(null);
  const [dialogText, setDialogText] = useState('');

  const loadData = useCallback(async () => {
    if (!organization) return;
    setLoading(true);
    setError(null);
    try {
      const [productsData, batchesData, recallsData, notificationsData] = await Promise.all([
        pharmaProductService.getAllProducts(),
        pharmaProductService.getAllBatches(),
        recallService.getAllRecalls(),
        recallService.getNotificationsForOrg(organization.orgId, true),
      ]);
      setProducts(productsData);
      setBatches(batchesData);
      setRecalls(recallsData);
      setNotifications(notificationsData);
    } catch (err: any) {
      setError(err.message || 'Failed to load regulator data');
    } finally {
      setLoading(false);
    }
  }, [organization]);

  useEffect(() => {
    if (isConnected && organization) {
      loadData();
    }
  }, [isConnected, organization, loadData]);

  const closeDialog = () => {
    setDialog(null);
    setDialogText('');
    setActionError(null);
  };

  const runAction = async (fn: () => Promise<any>, successMsg: string) => {
    if (!selectedAccount) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await fn();
      setActionSuccess(successMsg);
      closeDialog();
      await loadData();
    } catch (err: any) {
      setActionError(err.message || 'Transaction failed');
    } finally {
      setSubmitting(false);
    }
  };

  const submitDialog = () => {
    if (!dialog || !selectedAccount) return;

    if (dialog.type === 'flag') {
      if (!dialogText.trim()) {
        setActionError('A reason is required to flag a batch for inspection.');
        return;
      }
      runAction(
        () => pharmaProductService.flagBatchForInspection(selectedAccount, dialog.batch.batchId, dialogText.trim()),
        `Batch #${dialog.batch.batchId} flagged for inspection and quarantined.`
      );
    } else if (dialog.type === 'release') {
      if (!dialogText.trim()) {
        setActionError('Investigation notes are required to release a quarantined batch.');
        return;
      }
      runAction(
        () => pharmaProductService.releaseQuarantine(selectedAccount, dialog.batch.batchId, dialogText.trim()),
        `Batch #${dialog.batch.batchId} released back to Active.`
      );
    } else if (dialog.type === 'terminate') {
      if (!dialogText.trim()) {
        setActionError('Termination notes are required.');
        return;
      }
      runAction(
        () => recallService.terminateRecall(selectedAccount, dialog.recall.recallId, dialogText.trim()),
        `Recall #${dialog.recall.recallId} terminated. Affected batches remain permanently Recalled.`
      );
    }
  };

  const acknowledge = (recallId: number) => {
    if (!selectedAccount) return;
    runAction(
      () => recallService.acknowledgeRecallNotification(selectedAccount, recallId),
      `Recall #${recallId} acknowledged.`
    );
  };

  if (!isConnected || loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
        <CircularProgress />
      </Box>
    );
  }

  const quarantined = batches.filter((b) => b.status === BatchStatus.Quarantined);
  const activeRecalls = recalls.filter((r) => r.status === 'Recalled');

  return (
    <Container maxWidth="lg" sx={{ py: 4 }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
        <Box>
          <Typography variant="h4" fontWeight={700}>Regulator Console</Typography>
          <Typography variant="body2" color="text.secondary">
            {organization?.name} · read-only across the supply chain, plus inspection &amp; recall authority
          </Typography>
        </Box>
        <Button variant="outlined" onClick={logout}>Log out</Button>
      </Stack>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {actionSuccess && (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => setActionSuccess(null)}>
          {actionSuccess}
        </Alert>
      )}

      {notifications.length > 0 && (
        <Alert severity="warning" icon={<ReportProblemIcon />} sx={{ mb: 3 }}>
          <strong>{notifications.length}</strong> unacknowledged recall notification{notifications.length > 1 ? 's' : ''} for your org.
          See the Notifications tab.
        </Alert>
      )}

      <Grid container spacing={2} sx={{ mb: 3 }}>
        {[
          { label: 'Products', value: products.length, icon: <InventoryIcon />, color: '#667eea' },
          { label: 'Batches', value: batches.length, icon: <InventoryIcon />, color: '#3b82f6' },
          { label: 'Quarantined', value: quarantined.length, icon: <WarningIcon />, color: '#f59e0b' },
          { label: 'Active Recalls', value: activeRecalls.length, icon: <GavelIcon />, color: '#ef4444' },
        ].map((stat) => (
          <Grid size={{ xs: 6, md: 3 }} key={stat.label}>
            <Card>
              <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                <Avatar sx={{ bgcolor: stat.color }}>{stat.icon}</Avatar>
                <Box>
                  <Typography variant="h5" fontWeight={700}>{stat.value}</Typography>
                  <Typography variant="body2" color="text.secondary">{stat.label}</Typography>
                </Box>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>

      <Paper sx={{ mb: 2 }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ px: 2 }}>
          <Tab label="Batches" />
          <Tab label="Recalls" />
          <Tab label={`Notifications ${notifications.length ? `(${notifications.length})` : ''}`} />
        </Tabs>
      </Paper>

      {tab === 0 && (
        <TableContainer component={Paper}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Batch</TableCell>
                <TableCell>Product</TableCell>
                <TableCell>Custodian Org</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {batches.map((b) => (
                <TableRow key={b.batchId} hover>
                  <TableCell>#{String(b.batchId).padStart(6, '0')}</TableCell>
                  <TableCell>{products.find((p) => p.productId === b.productId)?.brandName || `Product #${b.productId}`}</TableCell>
                  <TableCell>Org #{b.currentCustodianOrgId}</TableCell>
                  <TableCell><Chip size="small" label={b.status} color={getStatusColor(b.status)} /></TableCell>
                  <TableCell align="right">
                    {(b.status === BatchStatus.Active || b.status === BatchStatus.InTransit) && (
                      <Button size="small" color="warning" onClick={() => setDialog({ type: 'flag', batch: b })}>
                        Flag for Inspection
                      </Button>
                    )}
                    {b.status === BatchStatus.Quarantined && (
                      <Button size="small" color="success" onClick={() => setDialog({ type: 'release', batch: b })}>
                        Release Quarantine
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {batches.length === 0 && (
                <TableRow><TableCell colSpan={5} align="center">No batches found.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {tab === 1 && (
        <TableContainer component={Paper}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Recall</TableCell>
                <TableCell>Product</TableCell>
                <TableCell>Class</TableCell>
                <TableCell>Initiator</TableCell>
                <TableCell>Batches</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {recalls.map((r) => (
                <TableRow key={r.recallId} hover>
                  <TableCell>#{r.recallId}</TableCell>
                  <TableCell>{products.find((p) => p.productId === r.productId)?.brandName || `Product #${r.productId}`}</TableCell>
                  <TableCell><Chip size="small" label={r.class} /></TableCell>
                  <TableCell>{r.initiatorType}</TableCell>
                  <TableCell>{r.affectedBatches.length}</TableCell>
                  <TableCell><Chip size="small" label={r.status} color={getRecallStatusColor(r.status)} /></TableCell>
                  <TableCell align="right">
                    {r.status === 'Recalled' && (
                      <Button size="small" color="error" onClick={() => setDialog({ type: 'terminate', recall: r })}>
                        Terminate
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {recalls.length === 0 && (
                <TableRow><TableCell colSpan={7} align="center">No recalls on record.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {tab === 2 && (
        <Stack spacing={2}>
          {notifications.length === 0 && (
            <Alert severity="success" icon={<CheckIcon />}>No unacknowledged recall notifications.</Alert>
          )}
          {notifications.map((n) => (
            <Card key={n.recallId} variant="outlined">
              <CardContent>
                <Stack direction="row" justifyContent="space-between" alignItems="center">
                  <Box>
                    <Typography fontWeight={600}>Recall #{n.recallId} · {n.class}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      Product #{n.productId} · {n.affectedBatchIds.length} of your batches affected
                    </Typography>
                  </Box>
                  <Button variant="contained" onClick={() => acknowledge(n.recallId)} disabled={submitting}>
                    Acknowledge
                  </Button>
                </Stack>
              </CardContent>
            </Card>
          ))}
        </Stack>
      )}

      <Dialog open={!!dialog} onClose={closeDialog} fullWidth maxWidth="sm">
        <DialogTitle>
          {dialog?.type === 'flag' && `Flag Batch #${dialog.batch.batchId} for Inspection`}
          {dialog?.type === 'release' && `Release Quarantine on Batch #${dialog.batch.batchId}`}
          {dialog?.type === 'terminate' && `Terminate Recall #${dialog.recall.recallId}`}
        </DialogTitle>
        <DialogContent>
          {dialog?.type === 'terminate' && (
            <Alert severity="info" sx={{ mb: 2 }}>
              This closes the recall record only. Batches already marked Recalled stay
              permanently Recalled - this action cannot un-recall them.
            </Alert>
          )}
          {actionError && <Alert severity="error" sx={{ mb: 2 }}>{actionError}</Alert>}
          <TextField
            autoFocus
            fullWidth
            multiline
            minRows={3}
            label={
              dialog?.type === 'flag'
                ? 'Reason for inspection (required)'
                : dialog?.type === 'release'
                ? 'Investigation notes (required)'
                : 'Termination notes (required)'
            }
            value={dialogText}
            onChange={(e) => setDialogText(e.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={closeDialog} disabled={submitting}>Cancel</Button>
          <Button variant="contained" onClick={submitDialog} disabled={submitting}>
            {submitting ? <CircularProgress size={20} /> : 'Confirm'}
          </Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
};

export default RegulatorDashboard;
