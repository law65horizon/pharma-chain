import React, { useEffect, useRef } from 'react';
import {
  Box,
  Card,
  CardContent,
  Typography,
  Grid,
  Chip,
  Alert,
  Paper,
  Divider,
  Button,
} from '@mui/material';
import {
  ThermostatAuto,
  WaterDrop,
  Warning,
  CheckCircle,
  SignalCellularAlt,
  Timeline,
  ArrowBack,
} from '@mui/icons-material';
import { create } from 'zustand';
import { useNavigate, useParams } from 'react-router-dom';
import { SIM_SERVICE_WS_URL, STREAM_AUTH_TOKEN } from '../utils/constants';

interface TemperatureReading {
  deviceId: string;
  batchId: number;
  temperature: number;
  humidity: number | null;
  timestamp: number;
  location: string;
}

interface PredictedReading {
  temperature: number;
  humidity: number | null;
  timestamp: number;
  isPredicted: true;
}

interface ColdChainState {
  batchId: number;
  readings: TemperatureReading[];
  predictedReading: PredictedReading | null;
  lastReceivedAt: number | null;
  isConnected: boolean;
  alerts: Array<{ id: string; message: string; severity: 'warning' | 'error'; timestamp: number }>;
  thresholds: { min: number; max: number };

  addReading: (reading: TemperatureReading) => void;
  updatePrediction: (prediction: PredictedReading | null) => void;
  setConnected: (connected: boolean) => void;
  addAlert: (message: string, severity: 'warning' | 'error') => void;
  clearAlerts: () => void;
}

const useColdChainStore = create<ColdChainState>((set, get) => ({
  batchId: 0,
  readings: [],
  predictedReading: null,
  lastReceivedAt: null,
  isConnected: false,
  alerts: [],
  thresholds: { min: 2, max: 8 },

  addReading: (reading) =>
    set((state) => {
      const newReadings = [...state.readings, reading].slice(-100);
      const now = Date.now();

      if (reading.temperature < state.thresholds.min || reading.temperature > state.thresholds.max) {
        get().addAlert(
          `BREACH: ${reading.temperature.toFixed(1)}°C detected!`,
          'error'
        );
      }

      return {
        readings: newReadings,
        lastReceivedAt: reading.timestamp,
        predictedReading: null,
      };
    }),

  updatePrediction: (prediction) => set({ predictedReading: prediction }),

  setConnected: (connected) => set({ isConnected: connected }),

  addAlert: (message, severity) =>
    set((state) => ({
      alerts: [
        ...state.alerts,
        { id: Math.random().toString(36), message, severity, timestamp: Date.now() },
      ].slice(-5),
    })),

  clearAlerts: () => set({ alerts: [] }),
}));

// ============================================
// WEBSOCKET CONNECTION
// ============================================

// ============================================
// FIXED WEBSOCKET CONNECTION
// ============================================

const useWebSocketConnection = (batchId: number) => {
  const { addReading, setConnected, addAlert, } = useColdChainStore();
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    const connect = () => {
      // Clean up any existing connection
      if (wsRef.current) {
        wsRef.current.onclose = null; // Prevent double handling
        wsRef.current.close();
      }

      if (!STREAM_AUTH_TOKEN) {
        console.error(
          '[Dashboard] VITE_STREAM_AUTH_TOKEN is not set - cannot authenticate to the sensor gateway. ' +
          'Set it in pharma-chain-client/.env to match a token configured in the simulation service.'
        );
        addAlert('Sensor feed not configured (missing auth token)', 'error');
        return;
      }

      console.log({SIM_SERVICE_WS_URL, STREAM_AUTH_TOKEN})
      const ws = new WebSocket(`${SIM_SERVICE_WS_URL}?token=${encodeURIComponent(STREAM_AUTH_TOKEN)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        console.log('[Dashboard] Connected to sensor gateway');
        setConnected(true);
        // addAlert('Connected to live sensor data', 'warning'); // Optional: clear previous disconnect alert

        // Subscribe to batch 0 (or make dynamic later)
        ws.send(JSON.stringify({ command: 'subscribe', topic: `coldchain/batch/${batchId}` }));
      };

      ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        console.log({data: data.topic}, batchId, JSON.parse(data.payload))
        
        // Only process messages from our subscribed topic
        if (data.topic === `coldchain/batch/${batchId}`) {
          const payload = JSON.parse(data.payload);
          if (payload.type === 'reading') {
            addReading(payload.reading);
          }
        }
      } catch (err) {
        console.error('Failed to parse MQTT message:', err);
      }
    };

      ws.onerror = (err) => {
        console.error('[Dashboard] WebSocket error:', err);
        addAlert('Connection error occurred', 'error');
      };

      ws.onclose = (event) => {
        console.log('[Dashboard] Disconnected from gateway', event.code, event.reason);
        setConnected(false);
        addAlert('Lost connection to sensor gateway', 'error');

        // Auto-reconnect with exponential backoff
        const delay = reconnectTimeoutRef.current ? 10000 : 3000; // 3s first, then 10s
        reconnectTimeoutRef.current = setTimeout(() => {
          console.log('[Dashboard] Attempting to reconnect...');
          connect();
        }, delay);
      };
    };

    connect();

    // Cleanup on unmount
    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
    };
  }, []); // ← Empty dependency array: connect once on mount
};

const usePredictionEngine = () => {
  const { readings, lastReceivedAt, thresholds } = useColdChainStore();

  useEffect(() => {
    if (readings.length < 2 || !lastReceivedAt) return;

    const interval = setInterval(() => {
      const now = Date.now();
      const timeSinceLast = now - lastReceivedAt;

      if (timeSinceLast > 10000) {
        const recent = readings.slice(-5);
        const last = recent[recent.length - 1];

        let trend = 0;
        if (recent.length >= 2) {
          const dt = (recent[recent.length - 1].timestamp - recent[0].timestamp) / 60000;
          const dTemp = recent[recent.length - 1].temperature - recent[0].temperature;
          trend = dt > 0 ? dTemp / dt : 0;
        }

        const minutesAhead = timeSinceLast / 60000;
        let predictedTemp = last.temperature + trend * minutesAhead + (Math.random() - 0.5) * 0.2;
        predictedTemp = Math.max(thresholds.min - 1, Math.min(thresholds.max + 1, predictedTemp));

        const predictedHumidity = last.humidity !== null
          ? Math.round(last.humidity + (Math.random() - 0.5) * 3)
          : null;

        useColdChainStore.getState().updatePrediction({
          temperature: Math.round(predictedTemp * 10) / 10,
          humidity: predictedHumidity,
          timestamp: now,
          isPredicted: true,
        });
      } else {
        useColdChainStore.getState().updatePrediction(null);
      }
    }, 1 * 60 * 1000);

    return () => clearInterval(interval);
  }, [readings, lastReceivedAt, thresholds]);
};

// ============================================
// COMPONENTS (same as before, just using real data)
// ============================================

const ConnectionStatus: React.FC = () => {
  const isConnected = useColdChainStore(s => s.isConnected);
  return (
    <Chip
      icon={<SignalCellularAlt />}
      label={isConnected ? 'Live' : 'Offline'}
      color={isConnected ? 'success' : 'error'}
      size="small"
      sx={{ fontWeight: 600 }}
    />
  );
};

const CurrentReading: React.FC = () => {
  const { readings, predictedReading, thresholds } = useColdChainStore();
  const current = predictedReading || readings[readings.length - 1];

  if (!current) {
    return (
      <Card>
        <CardContent>
          <Typography variant="h6" gutterBottom>Current Conditions</Typography>
          <Alert severity="info">Connecting to sensor gateway...</Alert>
        </CardContent>
      </Card>
    );
  }

  const isPredicted = 'isPredicted' in current;
  const inRange = current.temperature >= thresholds.min && current.temperature <= thresholds.max;
  const tempColor = inRange ? 'success.main' : 'error.main';

  return (
    <Card>
      <CardContent>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
          <Typography variant="h6">Current Conditions</Typography>
          {isPredicted && <Chip label="Predicted" size="small" color="info" variant="outlined" />}
        </Box>

        <Grid container spacing={3}>
          <Grid size={{ xs: 6 }}>
            <Box sx={{ textAlign: 'center' }}>
              <ThermostatAuto sx={{ fontSize: 40, color: tempColor, mb: 1 }} />
              <Typography variant="h3" sx={{ color: tempColor, fontWeight: 600 }}>
                {current.temperature.toFixed(1)}°C
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Range: 2–8°C
              </Typography>
              <Box sx={{ mt: 1 }}>
                {inRange ? (
                  <Chip icon={<CheckCircle />} label="Compliant" color="success" size="small" />
                ) : (
                  <Chip icon={<Warning />} label="BREACH!" color="error" size="small" />
                )}
              </Box>
            </Box>
          </Grid>

          <Grid size={{ xs: 6 }}>
            <Box sx={{ textAlign: 'center' }}>
              <WaterDrop sx={{ fontSize: 40, color: 'info.main', mb: 1 }} />
              <Typography variant="h3" sx={{ color: 'info.main', fontWeight: 600 }}>
                {current.humidity ?? '—'}%
              </Typography>
              <Typography variant="body2" color="text.secondary">Humidity</Typography>
            </Box>
          </Grid>
        </Grid>

        <Divider sx={{ my: 2 }} />
        <Typography variant="body2" color="text.secondary">
          {isPredicted ? 'Predicted' : 'Live'} • {new Date(current.timestamp).toLocaleTimeString()}
        </Typography>
      </CardContent>
    </Card>
  );
};

const TemperatureGraph: React.FC = () => {
  const { readings, predictedReading, thresholds } = useColdChainStore();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * devicePixelRatio;
    canvas.height = rect.height * devicePixelRatio;
    ctx.scale(devicePixelRatio, devicePixelRatio);

    const width = rect.width;
    const height = rect.height;
    ctx.clearRect(0, 0, width, height);

    const allPoints = [...readings];
    if (predictedReading) allPoints.push(predictedReading as any);

    if (allPoints.length === 0) {
      ctx.fillStyle = '#666';
      ctx.font = '16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Waiting for live data...', width / 2, height / 2);
      return;
    }

    const padding = { top: 30, bottom: 40, left: 60, right: 40 };
    const chartW = width - padding.left - padding.right;
    const chartH = height - padding.top - padding.bottom;

    const minTemp = 0;
    const maxTemp = 12;
    const minTime = Math.min(...allPoints.map(p => p.timestamp));
    const maxTime = Math.max(...allPoints.map(p => p.timestamp));

    const xScale = (ts: number) => padding.left + ((ts - minTime) / (maxTime - minTime)) * chartW;
    const yScale = (temp: number) => padding.top + chartH - ((temp - minTemp) / (maxTemp - minTemp)) * chartH;

    // Green compliance zone
    ctx.fillStyle = 'rgba(76, 175, 80, 0.15)';
    ctx.fillRect(padding.left, yScale(thresholds.max), chartW, yScale(thresholds.min) - yScale(thresholds.max));

    ctx.strokeStyle = '#4CAF50';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    [thresholds.min, thresholds.max].forEach(t => {
      ctx.beginPath();
      ctx.moveTo(padding.left, yScale(t));
      ctx.lineTo(width - padding.right, yScale(t));
      ctx.stroke();
    });
    ctx.setLineDash([]);

    // Live data line
    ctx.strokeStyle = '#1976d2';
    ctx.lineWidth = 3;
    ctx.beginPath();
    readings.forEach((r, i) => {
      const x = xScale(r.timestamp);
      const y = yScale(r.temperature);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Prediction
    if (predictedReading && readings.length > 0) {
      const last = readings[readings.length - 1];
      ctx.strokeStyle = '#2196f3';
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      ctx.moveTo(xScale(last.timestamp), yScale(last.temperature));
      ctx.lineTo(xScale(predictedReading.timestamp), yScale(predictedReading.temperature));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Points
    readings.forEach(r => {
      const x = xScale(r.timestamp);
      const y = yScale(r.temperature);
      const breached = r.temperature < thresholds.min || r.temperature > thresholds.max;
      ctx.fillStyle = breached ? '#f44336' : '#1976d2';
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
      if (breached) {
        ctx.strokeStyle = '#f44336';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, 9, 0, Math.PI * 2);
        ctx.stroke();
      }
    });

    if (predictedReading) {
      const x = xScale(predictedReading.timestamp);
      const y = yScale(predictedReading.temperature);
      ctx.fillStyle = '#2196f3';
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#2196f3';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Axes
    ctx.strokeStyle = '#444';
    ctx.beginPath();
    ctx.moveTo(padding.left, padding.top);
    ctx.lineTo(padding.left, height - padding.bottom);
    ctx.lineTo(width - padding.right, height - padding.bottom);
    ctx.stroke();

    // Labels
    ctx.fillStyle = '#666';
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let t = minTemp; t <= maxTemp; t += 2) {
      ctx.fillText(`${t}°C`, padding.left - 10, yScale(t));
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const steps = 5;
    for (let i = 0; i <= steps; i++) {
      const ts = minTime + (i / steps) * (maxTime - minTime);
      ctx.fillText(new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), xScale(ts), height - padding.bottom + 10);
    }
  }, [readings, predictedReading, thresholds]);

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" sx={{ mb: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
          <Timeline /> Live Temperature History
        </Typography>
        <canvas ref={canvasRef} style={{ width: '100%', height: '320px' }} />
      </CardContent>
    </Card>
  );
};

const AlertsList: React.FC = () => {
  const { alerts } = useColdChainStore();
  if (alerts.length === 0) return null;

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" sx={{ mb: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
          <Warning /> Recent Alerts
        </Typography>
        {alerts.map(a => (
          <Alert key={a.id} severity={a.severity} sx={{ mb: 1 }}>
            {a.message}
            <br />
            <Typography variant="caption">{new Date(a.timestamp).toLocaleTimeString()}</Typography>
          </Alert>
        ))}
      </CardContent>
    </Card>
  );
};

// ============================================
// MAIN COMPONENT
// ============================================

const ColdChainMonitor: React.FC = () => {
  const { batchId } = useParams<{ batchId: string }>();
  console.log({batchId})
  useWebSocketConnection(parseInt(batchId!));
  const navigate = useNavigate();

  // usePredictionEngine();

  return (
    <Box sx={{ p: { xs: 2, md: 4 }, maxWidth: 1200, mx: 'auto' }}>
      <Button
            startIcon={<ArrowBack />}
            onClick={() => navigate(`/distributor/batch/${batchId}`)}
            sx={{ mb: 1 }}
          >
            Back to Details
          </Button>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 4 }}>
        <Typography variant="h4" sx={{ fontWeight: 600 }}>
          Cold Chain Monitor
          <Chip label={`Batch ${batchId}`} color="primary" sx={{ ml: 2 }} />
        </Typography>
        <ConnectionStatus />
      </Box>

      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 6 }}>
          <CurrentReading />
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <AlertsList />
        </Grid>
        <Grid size={{ xs: 12 }}>
          <TemperatureGraph />
        </Grid>
      </Grid>

      <Alert severity="success" sx={{ mt: 3 }}>
        <strong>Live Mode Active:</strong> Receiving real-time data from sensor gateway via WebSocket.
      </Alert>
    </Box>
  );
};

export default ColdChainMonitor;