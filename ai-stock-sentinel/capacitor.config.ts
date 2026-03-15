import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.aistocksentinel.app',
  appName: 'AI Stock Sentinel',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  }
};

export default config;
