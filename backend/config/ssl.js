const fs = require('fs');
const path = require('path');
const selfsigned = require('selfsigned');

function generateSSLCertificates() {
    console.log('🔐 Generating SSL certificates...');
    
    try {
        const sslDir = path.join(__dirname, '..', 'ssl');
        
        // Create ssl directory if it doesn't exist
        if (!fs.existsSync(sslDir)) {
            fs.mkdirSync(sslDir, { recursive: true });
        }
        
        const keyPath = path.join(sslDir, 'server.key');
        const certPath = path.join(sslDir, 'server.cert');
        
        // If certificates already exist, use them
        if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
            console.log('✅ Using existing SSL certificates');
            return {
                key: fs.readFileSync(keyPath, 'utf8'),
                cert: fs.readFileSync(certPath, 'utf8')
            };
        }
        
        console.log('📝 Creating new SSL certificates...');
        
        // Generate certificate attributes
        const attrs = [
            { name: 'commonName', value: 'esg-kiosk' },
            { name: 'organizationName', value: 'Republic Polytechnic' },
            { name: 'organizationalUnitName', value: 'ESG Centre' }
        ];
        
        // Certificate options
        const options = {
            days: 365,
            keySize: 2048,
            algorithm: 'sha256',
            extensions: [
                {
                    name: 'basicConstraints',
                    cA: true
                },
                {
                    name: 'keyUsage',
                    keyCertSign: true,
                    digitalSignature: true,
                    nonRepudiation: true,
                    keyEncipherment: true,
                    dataEncipherment: true
                },
                {
                    name: 'subjectAltName',
                    altNames: [
                        { type: 2, value: 'localhost' }, // DNS
                        { type: 2, value: 'esg-kiosk.local' },
                        { type: 7, ip: '127.0.0.1' }, // IP
                        { type: 7, ip: '::1' } // IPv6
                    ]
                }
            ]
        };
        
        // Generate the certificate
        const pems = selfsigned.generate(attrs, options);
        
        // Save certificates to files for future use
        fs.writeFileSync(keyPath, pems.private);
        fs.writeFileSync(certPath, pems.cert);
        
        console.log('✅ SSL certificates generated successfully');
        console.log('   Key saved: ssl/server.key');
        console.log('   Cert saved: ssl/server.cert');
        
        return {
            key: pems.private,
            cert: pems.cert
        };
        
    } catch (error) {
        console.error('❌ Error generating SSL certificates:', error);
        throw error;
    }
}

// Optional: Function to check if SSL certificates exist
function checkSSLCertificates() {
    const sslDir = path.join(__dirname, '..', 'ssl');
    const keyPath = path.join(sslDir, 'server.key');
    const certPath = path.join(sslDir, 'server.cert');
    
    return fs.existsSync(keyPath) && fs.existsSync(certPath);
}

// Optional: Function to get SSL certificate paths
function getSSLCertificatePaths() {
    const sslDir = path.join(__dirname, '..', 'ssl');
    return {
        keyPath: path.join(sslDir, 'server.key'),
        certPath: path.join(sslDir, 'server.cert'),
        sslDir: sslDir
    };
}

module.exports = { 
    generateSSLCertificates,
    checkSSLCertificates,
    getSSLCertificatePaths
};