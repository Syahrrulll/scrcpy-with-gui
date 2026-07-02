/**
 * Virtual Camera Abstraction Layer
 * Supports multiple methods: OBS Automation, OBS Driver Only, Preview Only
 */

const { exec } = require('child_process');

class VirtualCamManager {
  constructor() {
    this.method = 'obs-automation'; // default: 'obs-automation', 'obs-driver', 'preview-only'
    this.obsClient = null;
  }

  setMethod(method) {
    this.method = method;
    console.log(`[VCAM] Method switched to: ${method}`);
  }

  getMethod() {
    return this.method;
  }

  /**
   * Start virtual camera based on selected method
   */
  async start(obsClient, config) {
    console.log(`[VCAM] Starting virtual camera (method: ${this.method})`);
    
    switch (this.method) {
      case 'obs-automation':
        return await this._startOBSAutomation(obsClient, config);
      case 'obs-driver':
        return await this._startOBSDriver();
      case 'preview-only':
        return { success: true, method: 'preview-only', message: 'Preview only mode' };
      default:
        return { success: false, error: `Unknown method: ${this.method}` };
    }
  }

  /**
   * Stop virtual camera based on selected method
   */
  async stop(obsClient) {
    console.log(`[VCAM] Stopping virtual camera (method: ${this.method})`);
    
    switch (this.method) {
      case 'obs-automation':
        return await this._stopOBSAutomation(obsClient);
      case 'obs-driver':
        return await this._stopOBSDriver();
      case 'preview-only':
        return { success: true };
      default:
        return { success: false };
    }
  }

  /**
   * OBS Automation: Connect, setup scene, start virtual cam
   */
  async _startOBSAutomation(obsClient, config) {
    try {
      if (!obsClient) return { success: false, error: 'OBS client not initialized' };
      
      // Connection already handled by obs.connect() in main handler
      // Just setup scene and start virtual camera
      
      await obsClient.call('SetCurrentProgramScene', { sceneName: config.sceneName });
      await obsClient.call('StartVirtualCam');
      
      return { success: true, method: 'obs-automation', message: 'OBS Virtual Camera started' };
    } catch (e) {
      return { success: false, method: 'obs-automation', error: e.message };
    }
  }

  /**
   * OBS Automation: Stop virtual camera
   */
  async _stopOBSAutomation(obsClient) {
    try {
      if (obsClient) {
        await obsClient.call('StopVirtualCam');
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  /**
   * OBS Driver Only: Start using obs-virtualcam CLI
   */
  async _startOBSDriver() {
    return new Promise((resolve) => {
      exec('obs-virtualcam --start', (err) => {
        if (err) {
          console.error('[VCAM] Failed to start OBS driver:', err.message);
          resolve({ success: false, method: 'obs-driver', error: err.message });
        } else {
          console.log('[VCAM] OBS Virtual Camera driver started');
          resolve({ success: true, method: 'obs-driver', message: 'OBS Virtual Camera driver started' });
        }
      });
    });
  }

  /**
   * OBS Driver Only: Stop using obs-virtualcam CLI
   */
  async _stopOBSDriver() {
    return new Promise((resolve) => {
      exec('obs-virtualcam --stop', (err) => {
        if (err) {
          console.error('[VCAM] Failed to stop OBS driver:', err.message);
          resolve({ success: false, error: err.message });
        } else {
          console.log('[VCAM] OBS Virtual Camera driver stopped');
          resolve({ success: true });
        }
      });
    });
  }

  /**
   * Check if OBS driver is installed
   */
  async isDriverInstalled() {
    return new Promise((resolve) => {
      exec('obs-virtualcam --version', (err) => {
        resolve(!err); // true if command succeeds
      });
    });
  }
}

module.exports = new VirtualCamManager();
