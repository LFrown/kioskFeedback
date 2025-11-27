const os = require('os');

// Function to get local IP address - SIMPLE & RELIABLE
function getLocalIP() {
  try {
    const { networkInterfaces } = os;
    const nets = networkInterfaces();
    
    // Networks to exclude
    const excludedNetworks = [
      '127.', '169.254.', '192.168.192.', '192.168.88.1', '172.17.', '172.18.'
    ];
    
    // Find the first non-excluded IPv4 address
    for (const name of Object.keys(nets)) {
      // Skip virtual interfaces
      if (name.includes('vmnet') || name.includes('vbox') || name.includes('virtual')) {
        continue;
      }
      
      for (const net of nets[name]) {
        if (net.family === 'IPv4' && !net.internal) {
          const ip = net.address;
          
          // Skip excluded networks
          if (!excludedNetworks.some(excluded => ip.startsWith(excluded))) {
            console.log(`✅ Selected IP: ${ip} from interface: ${name}`);
            return ip;
          }
        }
      }
    }
    
    console.log('⚠️ No suitable IP found, using localhost');
    return 'localhost';
    
  } catch (error) {
    console.error('❌ Error getting local IP:', error);
    return 'localhost';
  }
}

// Get all network interfaces information
function getNetworkInterfaces() {
  try {
    const { networkInterfaces } = os;
    const nets = networkInterfaces();
    const interfaces = [];
    
    for (const name of Object.keys(nets)) {
      nets[name].forEach(net => {
        interfaces.push({
          interface: name,
          family: net.family,
          address: net.address,
          internal: net.internal,
          mac: net.mac
        });
      });
    }
    
    return interfaces;
  } catch (error) {
    console.error('❌ Error getting network interfaces:', error);
    return [];
  }
}

// Get preferred network interface (for QR code generation)
function getPreferredInterface() {
  const interfaces = getNetworkInterfaces();
  
  // Priority order for interface selection
  const interfacePriority = ['en0', 'eth0', 'wlan0', 'en1', 'eth1', 'Wi-Fi', 'Ethernet'];
  
  // Find the first available interface in priority order
  for (const ifaceName of interfacePriority) {
    const iface = interfaces.find(i => 
      i.interface.toLowerCase().includes(ifaceName.toLowerCase()) && 
      i.family === 'IPv4' && 
      !i.internal
    );
    
    if (iface) {
      console.log(`✅ Preferred interface found: ${iface.interface} (${iface.address})`);
      return iface;
    }
  }
  
  // Fallback to first available external IPv4 interface
  const fallback = interfaces.find(i => i.family === 'IPv4' && !i.internal);
  if (fallback) {
    console.log(`✅ Fallback interface: ${fallback.interface} (${fallback.address})`);
    return fallback;
  }
  
  console.log('⚠️ No external network interfaces found');
  return null;
}

// Generate server URLs for different protocols
function getServerURLs(port, httpPort = 3001) {
  const localIP = getLocalIP();
  
  return {
    https: `https://${localIP}:${port}`,
    http: `http://${localIP}:${httpPort}`,
    localhost: `http://localhost:${httpPort}`,
    ip: localIP,
    port: port,
    httpPort: httpPort
  };
}

// Check if port is available
function isPortAvailable(port, host = '0.0.0.0') {
  return new Promise((resolve) => {
    const net = require('net');
    const server = net.createServer();
    
    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        resolve(false);
      } else {
        resolve(false);
      }
    });
    
    server.once('listening', () => {
      server.close();
      resolve(true);
    });
    
    server.listen(port, host);
  });
}

// Get system network information
function getNetworkInfo() {
  try {
    const interfaces = getNetworkInterfaces();
    const preferred = getPreferredInterface();
    const localIP = getLocalIP();
    
    return {
      hostname: os.hostname(),
      platform: os.platform(),
      arch: os.arch(),
      localIP: localIP,
      preferredInterface: preferred,
      allInterfaces: interfaces,
      networkStats: {
        totalInterfaces: interfaces.length,
        externalIPv4: interfaces.filter(i => i.family === 'IPv4' && !i.internal).length,
        internalIPv4: interfaces.filter(i => i.family === 'IPv4' && i.internal).length,
        IPv6: interfaces.filter(i => i.family === 'IPv6').length
      }
    };
  } catch (error) {
    console.error('❌ Error getting network info:', error);
    return {
      hostname: 'unknown',
      platform: 'unknown',
      arch: 'unknown',
      localIP: 'localhost',
      error: error.message
    };
  }
}

// Validate IP address format
function isValidIP(ip) {
  const ipv4Regex = /^(\d{1,3}\.){3}\d{1,3}$/;
  const ipv6Regex = /^([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$/;
  
  return ipv4Regex.test(ip) || ipv6Regex.test(ip);
}

// Get network connectivity status
async function getConnectivityStatus() {
  try {
    const dns = require('dns');
    
    return new Promise((resolve) => {
      dns.resolve('google.com', (err) => {
        resolve({
          internet: !err,
          dns: !err,
          timestamp: new Date().toISOString()
        });
      });
    });
  } catch (error) {
    console.error('❌ Error checking connectivity:', error);
    return {
      internet: false,
      dns: false,
      error: error.message,
      timestamp: new Date().toISOString()
    };
  }
}

// Generate QR code data with network information
function generateQRCodeData(port, httpPort = 3001) {
  const urls = getServerURLs(port, httpPort);
  
  return {
    qrCodeUrl: urls.https, // Prefer HTTPS for QR codes
    displayUrl: urls.https,
    fallbackUrl: urls.http,
    serverInfo: {
      ip: urls.ip,
      httpsPort: port,
      httpPort: httpPort,
      hostname: os.hostname()
    },
    instructions: {
      primary: `Scan QR code or visit: ${urls.https}`,
      fallback: `If QR code doesn't work, visit: ${urls.http}`,
      mobile: `Mobile devices: Use HTTPS URL for camera access`
    }
  };
}

// Get network recommendations for server setup
function getNetworkRecommendations() {
  const info = getNetworkInfo();
  const recommendations = [];
  
  if (info.localIP === 'localhost') {
    recommendations.push({
      level: 'warning',
      message: 'No external IP address found. Server will only be accessible locally.',
      suggestion: 'Check network connection or WiFi settings.'
    });
  }
  
  if (info.networkStats.externalIPv4 === 0) {
    recommendations.push({
      level: 'error',
      message: 'No external network interfaces detected.',
      suggestion: 'Connect to a network or check network adapter settings.'
    });
  }
  
  if (info.networkStats.externalIPv4 > 1) {
    recommendations.push({
      level: 'info',
      message: `Multiple network interfaces detected (${info.networkStats.externalIPv4}).`,
      suggestion: 'Using primary interface for QR code generation.'
    });
  }
  
  return recommendations;
}

module.exports = {
  getLocalIP,
  getNetworkInterfaces,
  getPreferredInterface,
  getServerURLs,
  isPortAvailable,
  getNetworkInfo,
  isValidIP,
  getConnectivityStatus,
  generateQRCodeData,
  getNetworkRecommendations
};