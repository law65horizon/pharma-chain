// ============================================
// API Server for IoT Simulation Control
// Provides REST endpoints to control the simulation
// Using Polkadot API (PAPI) - Modern, non-deprecated API
// ============================================

import express, { Request, Response } from 'express';
import { SimulationService, SensorConfig } from './index';

const app = express();
app.use(express.json());

let simulationService: SimulationService | null = null;

// ============================================
// MIDDLEWARE
// ============================================

// CORS middleware
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  
  next();
});

// Check if service is initialized
const requireService = (req: Request, res: Response, next: Function) => {
  if (!simulationService) {
    return res.status(503).json({
      success: false,
      error: 'Simulation service not initialized',
    });
  }
  next();
};

// ============================================
// HEALTH & STATUS
// ============================================

/**
 * GET /health
 * Check if service is running
 */
app.get('/health', (req: Request, res: Response) => {
  res.json({
    success: true,
    status: 'running',
    timestamp: new Date().toISOString(),
    api: 'PAPI',
  });
});

/**
 * GET /status
 * Get current simulation status
 */
app.get('/status', requireService, (req: Request, res: Response) => {
  try {
    const status = simulationService!.getStatus();
    res.json({
      success: true,
      data: status,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

// ============================================
// SENSOR MANAGEMENT
// ============================================

/**
 * POST /sensors
 * Register and start a new sensor
 * Body: {
 *   deviceId: string,
 *   batchId: number,
 *   tempMin?: number,
 *   tempMax?: number,
 *   breachProbability?: number
 * }
 */
app.post('/sensors', requireService, (req: Request, res: Response) => {
  try {
    const {
      deviceId,
      batchId,
      tempMin = 2,
      tempMax = 8,
      breachProbability = 5,
    } = req.body;

    if (!deviceId || !batchId) {
      return res.status(400).json({
        success: false,
        error: 'deviceId and batchId are required',
      });
    }

    simulationService!.addSensor(
      deviceId,
      batchId,
      tempMin,
      tempMax,
      breachProbability
    );

    res.json({
      success: true,
      message: `Sensor ${deviceId} registered and started for batch ${batchId}`,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * POST /sensors/:deviceId/stop
 * Stop a sensor
 */
app.post('/sensors/:deviceId/stop', requireService, (req: Request, res: Response) => {
  try {
    const { deviceId } = req.params;
    simulationService!.stopMonitoring(deviceId);

    res.json({
      success: true,
      message: `Sensor ${deviceId} stopped`,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * POST /batches/:batchId/monitor
 * Start monitoring a batch (creates sensor automatically)
 * Body: {
 *   tempMin?: number,
 *   tempMax?: number,
 *   breachProbability?: number
 * }
 */
app.post('/batches/:batchId/monitor', requireService, (req: Request, res: Response) => {
  try {
    const batchId = parseInt(req.params.batchId);
    const {
      tempMin = 2,
      tempMax = 8,
      breachProbability = 5,
    } = req.body;

    if (isNaN(batchId)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid batch ID',
      });
    }

    const deviceId = `sensor-${batchId}`;
    simulationService!.addSensor(
      deviceId,
      batchId,
      tempMin,
      tempMax,
      breachProbability
    );

    res.json({
      success: true,
      message: `Monitoring started for batch ${batchId}`,
      deviceId,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * POST /batches/:batchId/stop
 * Stop monitoring a batch
 */
app.post('/batches/:batchId/stop', requireService, (req: Request, res: Response) => {
  try {
    const batchId = parseInt(req.params.batchId);
    if (isNaN(batchId)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid batch ID',
      });
    }

    const deviceId = `sensor-${batchId}`;
    simulationService!.stopMonitoring(deviceId);

    res.json({
      success: true,
      message: `Monitoring stopped for batch ${batchId}`,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

// ============================================
// SCENARIO TESTING
// ============================================

/**
 * POST /scenarios/normal
 * Start a normal scenario (low breach probability)
 * Body: { batchIds: number[] }
 */
app.post('/scenarios/normal', requireService, (req: Request, res: Response) => {
  try {
    const { batchIds } = req.body;
    
    if (!Array.isArray(batchIds) || batchIds.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'batchIds array is required',
      });
    }

    const sensors = batchIds.map(batchId => {
      const deviceId = `sensor-${batchId}`;
      simulationService!.addSensor(deviceId, batchId, 2, 8, 2);
      return deviceId;
    });

    res.json({
      success: true,
      message: 'Normal scenario started',
      sensors,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * POST /scenarios/breach
 * Start a breach scenario (high breach probability)
 * Body: { batchIds: number[] }
 */
app.post('/scenarios/breach', requireService, (req: Request, res: Response) => {
  try {
    const { batchIds } = req.body;
    
    if (!Array.isArray(batchIds) || batchIds.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'batchIds array is required',
      });
    }

    const sensors = batchIds.map(batchId => {
      const deviceId = `sensor-breach-${batchId}`;
      simulationService!.addSensor(deviceId, batchId, 2, 8, 30);
      return deviceId;
    });

    res.json({
      success: true,
      message: 'Breach scenario started (30% breach probability)',
      sensors,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * POST /scenarios/gradual-rise
 * Simulate gradual temperature rise
 * Body: { batchId: number, durationMinutes?: number }
 */
app.post('/scenarios/gradual-rise', requireService, (req: Request, res: Response) => {
  try {
    const { batchId, durationMinutes = 30 } = req.body;
    
    if (!batchId) {
      return res.status(400).json({
        success: false,
        error: 'batchId is required',
      });
    }

    const deviceId = `sensor-rise-${batchId}`;
    simulationService!.addSensor(deviceId, batchId, 8, 15, 50);

    res.json({
      success: true,
      message: `Gradual temperature rise scenario started for batch ${batchId}`,
      deviceId,
      note: 'Temperature will gradually exceed safe limits',
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

// ============================================
// CONTROL
// ============================================

/**
 * POST /control/stop-all
 * Stop all sensors
 */
app.post('/control/stop-all', requireService, (req: Request, res: Response) => {
  try {
    const status = simulationService!.getStatus();
    const activeSensors = status.sensors?.filter(s => s.active) || [];
    
    activeSensors.forEach(sensor => {
      simulationService!.stopMonitoring(sensor.deviceId);
    });

    res.json({
      success: true,
      message: `Stopped ${activeSensors.length} sensors`,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * POST /control/reset
 * Stop all sensors and reset simulation
 */
app.post('/control/reset', requireService, async (req: Request, res: Response) => {
  try {
    await simulationService!.shutdown();
    
    const wsUrl = process.env.WS_URL || 'ws://127.0.0.1:9944';
    const accountSeed = process.env.ACCOUNT_SEED || '//Alice';
    
    simulationService = new SimulationService();
    await simulationService.initialize(wsUrl, accountSeed);

    res.json({
      success: true,
      message: 'Simulation reset successfully',
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

// ============================================
// ERROR HANDLING
// ============================================

app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    error: 'Endpoint not found',
  });
});

app.use((error: Error, req: Request, res: Response, next: Function) => {
  console.error('Server error:', error);
  res.status(500).json({
    success: false,
    error: error.message || 'Internal server error',
  });
});

// ============================================
// SERVER STARTUP
// ============================================

export async function startServer(port: number = 3001) {
  try {
    // Initialize simulation service
    const wsUrl = process.env.WS_URL || 'ws://127.0.0.1:9944';
    const accountSeed = process.env.ACCOUNT_SEED || '//Alice';
    
    simulationService = new SimulationService();
    await simulationService.initialize(wsUrl, accountSeed);

    // Start Express server
    const server = app.listen(port, () => {
      console.log('\n' + '='.repeat(60));
      console.log('IoT SIMULATION API SERVER (PAPI)');
      console.log('='.repeat(60));
      console.log(`Server running on http://localhost:${port}`);
      console.log(`Using Polkadot API (PAPI) - Modern, non-deprecated`);
      console.log(`\nAvailable endpoints:`);
      console.log(`  GET  /health              - Health check`);
      console.log(`  GET  /status              - Simulation status`);
      console.log(`  POST /sensors             - Register new sensor`);
      console.log(`  POST /sensors/:id/stop    - Stop a sensor`);
      console.log(`  POST /batches/:id/monitor - Start monitoring batch`);
      console.log(`  POST /batches/:id/stop    - Stop monitoring batch`);
      console.log(`  POST /scenarios/normal    - Start normal scenario`);
      console.log(`  POST /scenarios/breach    - Start breach scenario`);
      console.log(`  POST /control/stop-all    - Stop all sensors`);
      console.log(`  POST /control/reset       - Reset simulation`);
      console.log('='.repeat(60) + '\n');

      
    })

    await simulationService.addSensor('sensor-001', 0, 2, 8, 8)
    
    // Display status every minute
    setInterval(() => {
      const status = simulationService!.getStatus();
      console.log('\n' + '='.repeat(60));
      console.log('SIMULATION STATUS');
      console.log('='.repeat(60));
      console.log(`Connected: ${status.connected ? '✓' : '✗'}`);
      console.log(`Active Sensors: ${status.sensors?.filter(s => s.active).length || 0}`);
      
      if (status.sensors) {
        for (const sensor of status.sensors) {
          const latest = sensor.latestReading;
          console.log(
            `\n${sensor.deviceId}: ${sensor.active ? 'ACTIVE' : 'STOPPED'}`
          );
          console.log(`  Batch: ${sensor.batchId}`);
          if (latest) {
            console.log(
              `  Latest: ${latest.temperature.toFixed(1)}°C at ${latest.timestamp.toLocaleTimeString()}`
            );
          }
        }
      }
      console.log('='.repeat(60) + '\n');
    }, 60 * 1000);;

    // Graceful shutdown
    process.on('SIGINT', async () => {
      console.log('\n\nShutting down server...');
      
      if (simulationService) {
        await simulationService.shutdown();
      }
      
      server.close(() => {
        console.log('Server closed');
        process.exit(0);
      });
    });

    return server;
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Start server if this is the main module
if (require.main === module) {
  const port = parseInt(process.env.API_PORT || '3001');
  startServer(port);
}

export default app;