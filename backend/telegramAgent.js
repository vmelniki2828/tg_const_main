const https = require('node:https');
const { lookupWithPublicFallback } = require('./providerDns');

module.exports = new https.Agent({ keepAlive: true, lookup: lookupWithPublicFallback });
